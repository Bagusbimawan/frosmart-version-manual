package notify

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"strings"
	"sync"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib" // driver database/sql "pgx" untuk penyimpanan sesi
	"github.com/redis/go-redis/v9"
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	waLog "go.mau.fi/whatsmeow/util/log"
	"google.golang.org/protobuf/proto"
)

// Kesalahan pengiriman WA.
var (
	ErrWANotConnected = errors.New("WhatsApp belum terhubung")
	ErrNotOnWhatsApp  = errors.New("nomor tidak terdaftar di WhatsApp")
)

// WASender: dipakai Dispatcher (tes memakai tiruan).
type WASender interface {
	Ready() bool
	OwnPhone() string
	Send(ctx context.Context, phone628, text string) error
}

// WhatsApp memegang satu sesi WhatsApp Web (multi-device) lewat whatsmeow.
// Ini BUKAN API resmi WhatsApp Business: nomor bisa dibatasi/diblokir kalau dianggap spam.
// Hanya boleh berjalan di SATU proses worker (sesi tidak boleh dipakai dua koneksi).
type WhatsApp struct {
	DatabaseURL string
	Redis       *redis.Client
	MinGap      time.Duration // jeda minimum antarpesan (anti-spam)

	mu        sync.Mutex
	db        *sql.DB
	container *sqlstore.Container
	cli       *whatsmeow.Client
	state     WAState
	lastSend  time.Time
	pairing   context.CancelFunc
}

type slogWA struct{ mod string }

func (l slogWA) Warnf(m string, a ...any) {
	slog.Warn("whatsapp: "+fmt.Sprintf(m, a...), "modul", l.mod)
}
func (l slogWA) Errorf(m string, a ...any) {
	slog.Error("whatsapp: "+fmt.Sprintf(m, a...), "modul", l.mod)
}
func (slogWA) Infof(string, ...any)        {}
func (slogWA) Debugf(string, ...any)       {}
func (l slogWA) Sub(m string) waLog.Logger { return slogWA{mod: l.mod + "/" + m} }

// Start: buka penyimpanan sesi (tabel whatsmeow_* di Postgres), sambungkan kalau sudah pernah tertaut,
// lalu jalankan detak status & pembaca perintah sampai ctx selesai.
func (w *WhatsApp) Start(ctx context.Context) error {
	if w.MinGap == 0 {
		w.MinGap = 4 * time.Second
	}
	store.SetOSInfo("Frosmart", [3]uint32{1, 0, 0})
	store.DeviceProps.PlatformType = nil
	db, err := sql.Open("pgx", w.DatabaseURL)
	if err != nil {
		return err
	}
	db.SetMaxOpenConns(4)
	w.db = db
	w.container = sqlstore.NewWithDB(db, "postgres", slogWA{mod: "db"})
	if err := w.container.Upgrade(ctx); err != nil {
		return fmt.Errorf("tabel sesi WhatsApp: %w", err)
	}
	if err := lockDownTables(ctx, db); err != nil {
		return err
	}
	dev, err := w.container.GetFirstDevice(ctx)
	if err != nil {
		return err
	}
	w.mu.Lock()
	w.newClient(dev)
	linked := dev.ID != nil
	w.mu.Unlock()
	if linked {
		w.setState(WAState{Status: WADisconnected, Phone: dev.ID.User})
		if err := w.cli.ConnectContext(ctx); err != nil {
			w.setState(WAState{Status: WADisconnected, Phone: dev.ID.User, Error: "Gagal menyambung: " + err.Error()})
		}
	} else {
		w.setState(WAState{Status: WANotLinked})
	}
	go w.heartbeat(ctx)
	go w.commands(ctx)
	go func() {
		<-ctx.Done()
		w.mu.Lock()
		if w.cli != nil {
			w.cli.Disconnect()
		}
		w.mu.Unlock()
		_ = db.Close()
	}()
	return nil
}

// lockDownTables: tabel sesi berisi kunci enkripsi. RLS aktif + cabut akses peran anon (kalau ada).
func lockDownTables(ctx context.Context, db *sql.DB) error {
	_, err := db.ExecContext(ctx, `DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'whatsmeow%' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t.tablename);
    END IF;
  END LOOP;
END $$`)
	return err
}

// newClient: panggil dengan w.mu terkunci.
func (w *WhatsApp) newClient(dev *store.Device) {
	cli := whatsmeow.NewClient(dev, slogWA{mod: "client"})
	cli.EnableAutoReconnect = true
	cli.AddEventHandler(w.onEvent)
	w.cli = cli
}

func (w *WhatsApp) onEvent(evt any) {
	switch e := evt.(type) {
	case *events.Connected:
		if p := w.OwnPhone(); p != "" {
			w.setState(WAState{Status: WAConnected, Phone: p})
		}
	case *events.Disconnected, *events.KeepAliveTimeout:
		if p := w.OwnPhone(); p != "" {
			w.setState(WAState{Status: WADisconnected, Phone: p, Error: "Koneksi terputus, menyambung ulang…"})
		}
	case *events.PairSuccess:
		w.setState(WAState{Status: WAConnected, Phone: e.ID.User})
	case *events.LoggedOut:
		slog.Warn("whatsapp: perangkat dikeluarkan", "alasan", e.Reason.String())
		go w.reset("Perangkat dikeluarkan dari WhatsApp di HP. Tautkan lagi untuk melanjutkan.")
	case *events.StreamReplaced:
		w.setState(WAState{Status: WADisconnected, Phone: w.OwnPhone(), Error: "Sesi dipakai di proses lain. Pastikan hanya satu worker berjalan."})
	case *events.TemporaryBan:
		w.setState(WAState{Status: WADisconnected, Phone: w.OwnPhone(), Error: "Nomor dibatasi sementara oleh WhatsApp: " + e.String()})
	case *events.ClientOutdated:
		w.setState(WAState{Status: WADisconnected, Phone: w.OwnPhone(), Error: "Versi pustaka WhatsApp kedaluwarsa. Perbarui whatsmeow lalu deploy ulang."})
	}
}

// reset: buang sesi lama, siapkan perangkat baru (belum tertaut).
func (w *WhatsApp) reset(msg string) {
	w.mu.Lock()
	if w.cli != nil {
		w.cli.Disconnect()
	}
	w.newClient(w.container.NewDevice())
	w.mu.Unlock()
	w.setState(WAState{Status: WANotLinked, Error: msg})
}

func (w *WhatsApp) setState(s WAState) {
	s.UpdatedAt = time.Now()
	w.mu.Lock()
	w.state = s
	w.mu.Unlock()
	w.publish(context.Background())
}

func (w *WhatsApp) publish(ctx context.Context) {
	if w.Redis == nil {
		return
	}
	w.mu.Lock()
	b, _ := json.Marshal(w.state)
	w.mu.Unlock()
	_ = w.Redis.Set(ctx, RedisWAState, b, 45*time.Second).Err()
}

func (w *WhatsApp) heartbeat(ctx context.Context) {
	t := time.NewTicker(15 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			w.publish(ctx)
		}
	}
}

func (w *WhatsApp) commands(ctx context.Context) {
	if w.Redis == nil {
		return
	}
	for ctx.Err() == nil {
		res, err := w.Redis.BRPop(ctx, 5*time.Second, RedisWACmd).Result()
		if err != nil || len(res) < 2 {
			continue
		}
		cmd := res[1]
		switch {
		case cmd == "pair":
			w.pair(ctx)
		case cmd == "logout":
			w.logout(ctx)
		case strings.HasPrefix(cmd, "test:"):
			phone := strings.TrimPrefix(cmd, "test:")
			text := "Tes notifikasi WhatsApp otomatis Frosmart berhasil. Pesan status pesanan akan dikirim dari nomor ini."
			cctx, cancel := context.WithTimeout(ctx, 30*time.Second)
			if err := w.Send(cctx, phone, text); err != nil {
				w.mu.Lock()
				s := w.state
				w.mu.Unlock()
				s.Error = "Pesan tes gagal: " + err.Error()
				w.setState(s)
			}
			cancel()
		}
	}
}

func (w *WhatsApp) pair(ctx context.Context) {
	w.mu.Lock()
	if w.cli.Store.ID != nil {
		w.mu.Unlock()
		return // sudah tertaut
	}
	if w.pairing != nil {
		w.pairing()
	}
	w.cli.Disconnect()
	pctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	w.pairing = cancel
	cli := w.cli
	w.mu.Unlock()

	qr, err := cli.GetQRChannel(pctx)
	if err != nil {
		cancel()
		w.setState(WAState{Status: WANotLinked, Error: "Gagal menyiapkan kode QR: " + err.Error()})
		return
	}
	if err := cli.ConnectContext(pctx); err != nil {
		cancel()
		w.setState(WAState{Status: WANotLinked, Error: "Gagal tersambung ke WhatsApp: " + err.Error()})
		return
	}
	go func() {
		defer cancel()
		for item := range qr {
			switch item.Event {
			case whatsmeow.QRChannelEventCode:
				exp := time.Now().Add(item.Timeout)
				w.setState(WAState{Status: WAWaitingScan, QR: item.Code, QRExpires: &exp})
			case whatsmeow.QRChannelSuccess.Event:
				w.setState(WAState{Status: WAConnected, Phone: w.OwnPhone()})
				return
			case whatsmeow.QRChannelTimeout.Event:
				cli.Disconnect()
				w.setState(WAState{Status: WANotLinked, Error: "Kode QR kedaluwarsa. Tekan Hubungkan WhatsApp lagi."})
				return
			default:
				cli.Disconnect()
				msg := item.Event
				if item.Error != nil {
					msg = item.Error.Error()
				}
				w.setState(WAState{Status: WANotLinked, Error: "Penautan gagal: " + msg})
				return
			}
		}
	}()
}

func (w *WhatsApp) logout(ctx context.Context) {
	w.mu.Lock()
	cli := w.cli
	w.mu.Unlock()
	if cli.Store.ID != nil {
		lctx, cancel := context.WithTimeout(ctx, 20*time.Second)
		if err := cli.Logout(lctx); err != nil {
			cli.Disconnect()
			_ = cli.Store.Delete(lctx)
		}
		cancel()
	}
	w.reset("")
}

func (w *WhatsApp) OwnPhone() string {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.cli == nil || w.cli.Store.ID == nil {
		return ""
	}
	return w.cli.Store.ID.User
}

func (w *WhatsApp) Ready() bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.cli != nil && w.cli.Store.ID != nil && w.cli.IsConnected() && w.cli.IsLoggedIn()
}

// Send: kirim teks ke nomor 628…; dijeda MinGap + acak supaya tidak terlihat seperti blast.
func (w *WhatsApp) Send(ctx context.Context, phone628, text string) error {
	if !w.Ready() {
		return ErrWANotConnected
	}
	w.mu.Lock()
	wait := time.Until(w.lastSend.Add(w.MinGap + time.Duration(rand.IntN(2000))*time.Millisecond))
	w.lastSend = time.Now().Add(max(wait, 0))
	cli := w.cli
	w.mu.Unlock()
	if wait > 0 {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(wait):
		}
	}
	res, err := cli.IsOnWhatsApp(ctx, []string{"+" + phone628})
	if err != nil {
		return err
	}
	if len(res) == 0 || !res[0].IsIn {
		return ErrNotOnWhatsApp
	}
	to := res[0].JID
	if to.IsEmpty() {
		to = types.NewJID(phone628, types.DefaultUserServer)
	}
	_, err = cli.SendMessage(ctx, to, &waE2E.Message{Conversation: proto.String(text)})
	return err
}
