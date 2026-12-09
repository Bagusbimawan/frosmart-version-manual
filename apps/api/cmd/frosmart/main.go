// Biner tunggal Frosmart API. Mode: serve (default) | worker | migrate | seed | demo-seller | healthcheck.
//
//	frosmart demo-seller -phone 0812xxxxxxxx -name "Nama"
//	  → dapur uji "Dapur Demo Portal" (NONAKTIF, tidak tampil ke pembeli) + akun penjual + tautan aktivasi.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/config"
	"github.com/frosmart/frosmart-manual/apps/api/internal/db"
	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	httpapi "github.com/frosmart/frosmart-manual/apps/api/internal/http"
	"github.com/frosmart/frosmart-manual/apps/api/internal/jobs"
	"github.com/frosmart/frosmart-manual/apps/api/internal/notify"
	"github.com/frosmart/frosmart-manual/apps/api/internal/seed"
	"github.com/frosmart/frosmart-manual/apps/api/internal/storage"
	storedb "github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/hibiken/asynq"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})))
	mode := "serve"
	if len(os.Args) > 1 {
		mode = os.Args[1]
	}
	if mode == "healthcheck" { // untuk HEALTHCHECK docker (image distroless tanpa curl)
		addr := os.Getenv("HTTP_ADDR")
		if addr == "" || addr[0] == ':' {
			addr = "127.0.0.1" + map[bool]string{true: addr, false: ":8080"}[addr != ""]
		}
		c := http.Client{Timeout: 3 * time.Second}
		res, err := c.Get("http://" + addr + "/healthz")
		if err != nil || res.StatusCode != http.StatusOK {
			os.Exit(1)
		}
		return
	}
	fs := flag.NewFlagSet(mode, flag.ExitOnError)
	assets := fs.String("assets", "../../assets/img/landing", "folder foto contoh untuk seed")
	demoPhone := fs.String("phone", "", "demo-seller: nomor WhatsApp untuk login portal penjual")
	demoName := fs.String("name", "Penjual Demo", "demo-seller: nama pemegang akun")
	_ = fs.Parse(os.Args[min(2, len(os.Args)):])
	demo = demoArgs{phone: *demoPhone, name: *demoName}

	if err := run(mode, *assets); err != nil {
		slog.Error("gagal", "mode", mode, "err", err)
		os.Exit(1)
	}
}

type demoArgs struct{ phone, name string }

var demo demoArgs

func run(mode, assets string) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	if mode == "migrate" {
		return db.Migrate(cfg.DatabaseURL)
	}

	// Worker cukup 4 koneksi (+ ±4 untuk sesi WhatsApp); sisanya untuk API saat ramai.
	// Total semua proses harus di bawah max_connections Postgres.
	maxConns := cfg.DBMaxConns
	if mode != "serve" {
		maxConns = min(maxConns, 4)
	}
	pool, err := db.Connect(ctx, cfg.DatabaseURL, maxConns)
	if err != nil {
		return err
	}
	defer pool.Close()

	store, err := storage.NewS3(storage.S3Config{
		Endpoint: cfg.S3Endpoint, Region: cfg.S3Region, AccessKey: cfg.S3AccessKey, SecretKey: cfg.S3SecretKey,
		UsePathStyle: cfg.S3UsePathStyle, PublicBaseURL: cfg.S3PublicBaseURL, PresignEndpoint: cfg.S3PresignEndpoint,
		BrowserProxyURL: cfg.S3BrowserProxyURL,
	})
	if err != nil {
		return err
	}
	mailer := &notify.SMTPMailer{Cfg: notify.SMTPConfig{Host: cfg.SMTPHost, Port: cfg.SMTPPort, Username: cfg.SMTPUsername, Password: cfg.SMTPPassword, From: cfg.SMTPFrom}}
	idp, err := auth.NewLocal(storedb.New(pool), cfg.AuthJWTSecret, mailer)
	if err != nil {
		return err
	}

	switch mode {
	case "demo-seller":
		if demo.phone == "" {
			return errors.New("isi -phone (nomor WhatsApp untuk login portal penjual)")
		}
		if err := db.Migrate(cfg.DatabaseURL); err != nil {
			return err
		}
		res, err := httpapi.CreateDemoSeller(ctx, httpapi.Deps{Config: cfg, Pool: pool, Storage: store, Auth: idp, Verifier: idp.Verifier()}, demo.name, demo.phone)
		if err != nil {
			return err
		}
		fmt.Printf("\nDapur uji : %s (status NONAKTIF, tidak tampil ke pembeli)\n", res.KitchenName)
		if res.Linked {
			fmt.Println("Catatan   : nomor ini sudah punya akun Frosmart; saat aktivasi masukkan kata sandi akun tersebut.")
		}
		fmt.Printf("Aktivasi  : %s\nBerlaku   : sampai %s, sekali pakai\nSetelah itu masuk di %s/penjual/masuk\n\n",
			res.InviteURL, domain.DateTimeWIB(res.ExpiresAt), cfg.WebOrigin)
		return nil

	case "seed":
		if err := db.Migrate(cfg.DatabaseURL); err != nil {
			return err
		}
		return (&seed.Seeder{Cfg: cfg, Pool: pool, Storage: store, Auth: idp, AssetsDir: assets}).Run(ctx)

	case "worker":
		redisOpt, err := asynq.ParseRedisURI(cfg.RedisURL)
		if err != nil {
			return err
		}
		w := &jobs.Worker{Pool: pool, Storage: store}
		srv := asynq.NewServer(redisOpt, asynq.Config{Concurrency: 5})
		sched := asynq.NewScheduler(redisOpt, &asynq.SchedulerOpts{Location: domain.WIB})
		for task, spec := range jobs.Schedules() {
			if _, err := sched.Register(spec, asynq.NewTask(task, nil), asynq.Unique(55*time.Second)); err != nil {
				return err
			}
		}
		if err := sched.Start(); err != nil {
			return err
		}
		defer sched.Shutdown()
		if err := srv.Start(w.Mux()); err != nil {
			return err
		}
		startAutoNotify(ctx, cfg, pool)
		<-ctx.Done()
		srv.Shutdown()
		return nil

	case "serve":
		if err := db.Migrate(cfg.DatabaseURL); err != nil {
			return fmt.Errorf("migrasi: %w", err)
		}
		var rdb *redis.Client
		if opt, err := redis.ParseURL(cfg.RedisURL); err == nil {
			rdb = redis.NewClient(opt)
			defer rdb.Close()
		}
		srv := httpapi.New(httpapi.Deps{
			Config: cfg, Pool: pool, Redis: rdb, Storage: store, Auth: idp,
			Verifier: idp.Verifier(),
		}).HTTPServer()
		go func() {
			<-ctx.Done()
			sctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			_ = srv.Shutdown(sctx)
		}()
		slog.Info("API berjalan", "addr", cfg.HTTPAddr)
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			return err
		}
		return nil
	}
	return fmt.Errorf("mode tidak dikenal: %s (serve|worker|migrate|seed)", mode)
}

// startAutoNotify: sesi WhatsApp (kalau WA_AUTO_ENABLED) + pengirim antrean email/WA tiap 10 detik.
// Jalankan worker hanya SATU instance: sesi WhatsApp tidak boleh dipakai dua proses.
func startAutoNotify(ctx context.Context, cfg config.Config, pool *pgxpool.Pool) {
	d := &notify.Dispatcher{
		Q: storedb.New(pool), WebOrigin: cfg.WebOrigin, OfficialWA: cfg.FrosmartWA,
		Mailer: &notify.SMTPMailer{Cfg: notify.SMTPConfig{Host: cfg.SMTPHost, Port: cfg.SMTPPort, Username: cfg.SMTPUsername, Password: cfg.SMTPPassword, From: cfg.SMTPFrom}},
	}
	if cfg.WAAutoEnabled {
		var rdb *redis.Client
		if opt, err := redis.ParseURL(cfg.RedisURL); err == nil {
			rdb = redis.NewClient(opt)
		}
		wa := &notify.WhatsApp{DatabaseURL: cfg.DatabaseURL, Redis: rdb}
		if err := wa.Start(ctx); err != nil {
			slog.Error("WhatsApp otomatis tidak bisa dimulai", "err", err)
		} else {
			d.WA = wa
		}
	}
	go d.Run(ctx, 10*time.Second)
}
