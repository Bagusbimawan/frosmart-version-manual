// Package seed mengisi data contoh: bucket storage, data SQL, akun login demo, dan foto produk.
package seed

import (
	"bytes"
	"context"
	_ "embed"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"log/slog"
	"os"
	"path/filepath"
	"strings"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/config"
	"github.com/frosmart/frosmart-manual/apps/api/internal/storage"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed seed_base.sql
var seedBaseSQL string

//go:embed seed.sql
var seedSQL string

//go:embed seed_history.sql
var seedHistorySQL string

//go:embed seed_demo.sql
var seedDemoSQL string

//go:embed seed_seller.sql
var seedSellerSQL string

type Seeder struct {
	Cfg       config.Config
	Pool      *pgxpool.Pool
	Storage   storage.ObjectStorage
	Auth      *auth.Local
	AssetsDir string // folder assets/img/landing
}

// EnsureBuckets memastikan bucket ada (boleh satu bucket untuk privat & publik, mis. R2).
// Semua bucket tetap privat: foto produk disajikan lewat GET /api/v1/media.
func (s *Seeder) EnsureBuckets(ctx context.Context) error {
	buckets := []string{s.Cfg.S3BucketPrivate}
	if s.Cfg.S3BucketPublic != s.Cfg.S3BucketPrivate {
		buckets = append(buckets, s.Cfg.S3BucketPublic)
	}
	for _, b := range buckets {
		if err := s.Storage.EnsureBucket(ctx, b); err != nil {
			return err
		}
	}
	return nil
}

func (s *Seeder) Run(ctx context.Context) error {
	if err := s.EnsureBuckets(ctx); err != nil {
		return err
	}
	if _, err := s.Pool.Exec(ctx, seedBaseSQL); err != nil {
		return fmt.Errorf("seed_base.sql: %w", err)
	}
	if s.Cfg.Env == "production" {
		// Produksi: hanya data dasar + akun Pemilik. Tanpa dapur, produk, pembeli, atau pesanan contoh.
		if err := s.seedOwner(ctx); err != nil {
			return err
		}
		if err := s.seedAuthUsers(ctx); err != nil {
			return err
		}
		slog.Info("seed produksi selesai (data dasar + Pemilik)")
		return nil
	}
	if _, err := s.Pool.Exec(ctx, seedSQL); err != nil {
		return fmt.Errorf("seed.sql: %w", err)
	}
	if _, err := s.Pool.Exec(ctx, seedHistorySQL); err != nil {
		return fmt.Errorf("seed_history.sql: %w", err)
	}
	if _, err := s.Pool.Exec(ctx, seedDemoSQL); err != nil {
		return fmt.Errorf("seed_demo.sql: %w", err)
	}
	if err := s.seedOwner(ctx); err != nil {
		return err
	}
	if err := s.seedAuthUsers(ctx); err != nil {
		return err
	}
	if err := s.seedKitchenMember(ctx); err != nil {
		return err
	}
	if _, err := s.Pool.Exec(ctx, seedSellerSQL); err != nil {
		return fmt.Errorf("seed_seller.sql: %w", err)
	}
	if err := s.seedImages(ctx); err != nil {
		return err
	}
	if err := s.seedDemoFiles(ctx); err != nil {
		return err
	}
	slog.Info("seed selesai")
	return nil
}

func (s *Seeder) seedOwner(ctx context.Context) error {
	email := os.Getenv("SEED_ADMIN_OWNER_EMAIL")
	if email == "" {
		slog.Warn("SEED_ADMIN_OWNER_EMAIL kosong: akun Pemilik tidak dibuat")
		return nil
	}
	_, err := s.Pool.Exec(ctx, `INSERT INTO admins (id, name, email, role) VALUES ($1, 'Pemilik', $2, 'owner')
		ON CONFLICT (email) DO NOTHING`, uuid.MustParse("66666666-0000-4000-8000-000000000001"), email)
	return err
}

// seedAuthUsers membuat akun login (auth_accounts) untuk admin & pembeli demo yang belum tertaut.
// Sandi dari env (tidak pernah disimpan di repo).
func (s *Seeder) seedAuthUsers(ctx context.Context) error {
	ownerPw, demoPw := os.Getenv("SEED_ADMIN_OWNER_PASSWORD"), os.Getenv("SEED_DEMO_PASSWORD")

	type acct struct{ table, id, email, phone, name, pw string }
	var accts []acct
	rows, err := s.Pool.Query(ctx, `SELECT id::text, email::text, name, role FROM admins WHERE auth_user_id IS NULL`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var a acct
		var role string
		if err := rows.Scan(&a.id, &a.email, &a.name, &role); err != nil {
			return err
		}
		a.table, a.pw = "admins", demoPw
		if role == "owner" {
			a.pw = ownerPw
		}
		accts = append(accts, a)
	}
	rows.Close()
	rows, err = s.Pool.Query(ctx, `SELECT id::text, coalesce(email::text, ''), phone, name FROM users WHERE auth_user_id IS NULL AND email LIKE '%@frosmart.test'`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var a acct
		if err := rows.Scan(&a.id, &a.email, &a.phone, &a.name); err != nil {
			return err
		}
		a.table, a.pw = "users", demoPw
		accts = append(accts, a)
	}
	rows.Close()

	for _, a := range accts {
		if len(a.pw) < 8 {
			slog.Warn("sandi seed kosong/terlalu pendek (min 8): akun dilewati", "email", a.email)
			continue
		}
		u, err := s.Auth.CreateUser(ctx, a.email, a.phone, a.pw, map[string]any{"name": a.name, "kind": a.table})
		if errors.Is(err, auth.ErrAlreadyRegistered) && u.ID != "" {
			slog.Info("akun login sudah ada, ditautkan", "email", a.email)
		} else if err != nil {
			return fmt.Errorf("buat akun %s: %w", a.email, err)
		}
		if _, err := s.Pool.Exec(ctx, fmt.Sprintf(`UPDATE %s SET auth_user_id = $1 WHERE id = $2`, a.table), u.ID, a.id); err != nil {
			return err
		}
		slog.Info("akun demo siap", "email", a.email, "tabel", a.table)
	}
	return nil
}

// Foto sementara (assets/CREDITS.md). Diunggah ke bucket publik sekali saja.
var productImages = map[string][]string{
	"33333333-0000-4000-8000-000000000001": {"p-dimsum.jpg", "cat-dimsum.jpg", "proof-box.jpg", "proof-paket.jpg"},
	"33333333-0000-4000-8000-000000000002": {"cat-bakso.jpg"},
	"33333333-0000-4000-8000-000000000003": {"p-siomay.jpg"},
	"33333333-0000-4000-8000-000000000004": {"cat-ayam.jpg"},
	"33333333-0000-4000-8000-000000000005": {"cat-dimsum.jpg"},
	"33333333-0000-4000-8000-000000000006": {"cat-siapmasak.jpg"},
	"33333333-0000-4000-8000-000000000007": {"cat-seafood.jpg"},
	"33333333-0000-4000-8000-000000000008": {"cat-seafood.jpg"},
}

var categoryImages = map[int]string{1: "cat-dimsum.jpg", 2: "cat-bakso.jpg", 3: "cat-ayam.jpg", 4: "cat-seafood.jpg", 5: "cat-siapmasak.jpg"}

var kitchenImages = map[string]string{
	"11111111-0000-4000-8000-000000000001": "p-dimsum.jpg",
	"11111111-0000-4000-8000-000000000002": "p-siomay.jpg",
	"11111111-0000-4000-8000-000000000003": "cat-seafood.jpg",
}

func (s *Seeder) seedImages(ctx context.Context) error {
	if s.AssetsDir == "" {
		return nil
	}
	ids := map[string]uuid.UUID{}
	upload := func(file string) (uuid.UUID, error) {
		if id, ok := ids[file]; ok {
			return id, nil
		}
		key := "seed/" + file
		var id uuid.UUID
		err := s.Pool.QueryRow(ctx, `SELECT id FROM uploads WHERE object_key = $1`, key).Scan(&id)
		if err == nil {
			ids[file] = id
			// Catatan ada tapi file hilang (bucket direset): unggah ulang.
			if _, herr := s.Storage.Head(ctx, s.Cfg.S3BucketPublic, key); herr != nil {
				b, rerr := os.ReadFile(filepath.Join(s.AssetsDir, file))
				if rerr != nil {
					return uuid.Nil, rerr
				}
				if perr := s.Storage.Put(ctx, s.Cfg.S3BucketPublic, key, "image/jpeg", bytes.NewReader(b), int64(len(b))); perr != nil {
					return uuid.Nil, fmt.Errorf("unggah ulang %s: %w", file, perr)
				}
			}
			return id, nil
		}
		f, err := os.Open(filepath.Join(s.AssetsDir, file))
		if err != nil {
			return uuid.Nil, err
		}
		defer f.Close()
		st, _ := f.Stat()
		if err := s.Storage.Put(ctx, s.Cfg.S3BucketPublic, key, "image/jpeg", f, st.Size()); err != nil {
			return uuid.Nil, fmt.Errorf("unggah %s: %w", file, err)
		}
		err = s.Pool.QueryRow(ctx, `INSERT INTO uploads (bucket, object_key, purpose, mime, size_bytes, owner_type, is_private, status, confirmed_at)
			VALUES ($1, $2, 'product_image', 'image/jpeg', $3, 'system', false, 'confirmed', now()) RETURNING id`,
			s.Cfg.S3BucketPublic, key, st.Size()).Scan(&id)
		ids[file] = id
		return id, err
	}

	for pid, files := range productImages {
		var n int
		if err := s.Pool.QueryRow(ctx, `SELECT count(*) FROM product_images WHERE product_id = $1`, pid).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			for _, f := range files { // pastikan filenya masih ada di storage
				if _, err := upload(f); err != nil {
					return err
				}
			}
			continue
		}
		for i, f := range files {
			id, err := upload(f)
			if err != nil {
				return err
			}
			if _, err := s.Pool.Exec(ctx, `INSERT INTO product_images (product_id, upload_id, sort_order) VALUES ($1, $2, $3)`, pid, id, i); err != nil {
				return err
			}
		}
	}
	for cid, f := range categoryImages {
		id, err := upload(f)
		if err != nil {
			return err
		}
		if _, err := s.Pool.Exec(ctx, `UPDATE categories SET image_upload_id = $1 WHERE id = $2 AND image_upload_id IS NULL`, id, cid); err != nil {
			return err
		}
	}
	for kid, f := range kitchenImages {
		id, err := upload(f)
		if err != nil {
			return err
		}
		if _, err := s.Pool.Exec(ctx, `UPDATE kitchens SET cover_upload_id = $1 WHERE id = $2 AND cover_upload_id IS NULL`, id, kid); err != nil {
			return err
		}
	}
	return nil
}

// seedDemoFiles mengunggah bukti transfer contoh (gambar struk sederhana) dan foto kiriman ke bucket private.
func (s *Seeder) seedDemoFiles(ctx context.Context) error {
	if _, err := s.Pool.Exec(ctx, `UPDATE uploads SET bucket = $1 WHERE object_key LIKE 'seed/demo/%' AND bucket <> $1`, s.Cfg.S3BucketPrivate); err != nil {
		return err
	}
	rows, err := s.Pool.Query(ctx, `SELECT object_key, mime FROM uploads WHERE object_key LIKE 'seed/demo/%'`)
	if err != nil {
		return err
	}
	type obj struct{ key, mime string }
	var objs []obj
	for rows.Next() {
		var o obj
		if err := rows.Scan(&o.key, &o.mime); err != nil {
			rows.Close()
			return err
		}
		objs = append(objs, o)
	}
	rows.Close()
	for _, o := range objs {
		if _, err := s.Storage.Head(ctx, s.Cfg.S3BucketPrivate, o.key); err == nil {
			continue
		}
		var data []byte
		if strings.HasSuffix(o.key, ".png") {
			data = receiptPNG()
		} else {
			if s.AssetsDir == "" {
				continue
			}
			b, err := os.ReadFile(filepath.Join(s.AssetsDir, filepath.Base(o.key)))
			if err != nil {
				return err
			}
			data = b
		}
		if err := s.Storage.Put(ctx, s.Cfg.S3BucketPrivate, o.key, o.mime, bytes.NewReader(data), int64(len(data))); err != nil {
			return fmt.Errorf("unggah %s: %w", o.key, err)
		}
		if _, err := s.Pool.Exec(ctx, `UPDATE uploads SET size_bytes = $2 WHERE object_key = $1`, o.key, len(data)); err != nil {
			return err
		}
	}
	return nil
}

// receiptPNG: ilustrasi struk transfer (kertas putih + garis abu-abu), tanpa data asli.
func receiptPNG() []byte {
	w, h := 360, 560
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(img, img.Bounds(), &image.Uniform{color.RGBA{0xf4, 0xf3, 0xf7, 0xff}}, image.Point{}, draw.Src)
	paper := image.Rect(30, 30, w-30, h-30)
	draw.Draw(img, paper, &image.Uniform{color.White}, image.Point{}, draw.Src)
	bar := func(y, x2 int, c color.RGBA) {
		draw.Draw(img, image.Rect(56, y, x2, y+12), &image.Uniform{c}, image.Point{}, draw.Src)
	}
	gray, dark, green := color.RGBA{0xd9, 0xd6, 0xe0, 0xff}, color.RGBA{0x6b, 0x67, 0x7c, 0xff}, color.RGBA{0x0b, 0x7a, 0x43, 0xff}
	draw.Draw(img, image.Rect(w/2-22, 60, w/2+22, 104), &image.Uniform{green}, image.Point{}, draw.Src)
	bar(130, 250, dark)
	bar(156, 200, gray)
	for i, x := range []int{290, 240, 270, 220} {
		bar(210+i*34, x, gray)
	}
	draw.Draw(img, image.Rect(56, 370, 260, 398), &image.Uniform{dark}, image.Point{}, draw.Src)
	bar(430, 230, gray)
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

// seedKitchenMember: akun portal penjual demo untuk Bu Ratna (Dapur Beku Nusantara), sandi dari SEED_DEMO_PASSWORD.
// Login di /penjual/masuk dengan nomor PIC dapur atau ratna@frosmart.test.
func (s *Seeder) seedKitchenMember(ctx context.Context) error {
	const kitchen, email = "11111111-0000-4000-8000-000000000001", "ratna@frosmart.test"
	var n int
	if err := s.Pool.QueryRow(ctx, `SELECT count(*) FROM kitchen_members WHERE email = $1`, email).Scan(&n); err != nil || n > 0 {
		return err
	}
	pw := os.Getenv("SEED_DEMO_PASSWORD")
	if len(pw) < 8 {
		slog.Warn("SEED_DEMO_PASSWORD kosong/terlalu pendek: akun penjual demo dilewati")
		return nil
	}
	var phone string
	if err := s.Pool.QueryRow(ctx, `SELECT pic_phone FROM kitchens WHERE id = $1`, kitchen).Scan(&phone); err != nil {
		return err
	}
	u, err := s.Auth.CreateUser(ctx, email, phone, pw, map[string]any{"name": "Bu Ratna", "kind": "kitchen_members"})
	if err != nil && !(errors.Is(err, auth.ErrAlreadyRegistered) && u.ID != "") {
		return fmt.Errorf("buat akun penjual demo: %w", err)
	}
	_, err = s.Pool.Exec(ctx, `INSERT INTO kitchen_members (kitchen_id, auth_user_id, name, phone, email, status, must_change_password, agreed_at, last_login_ua)
		VALUES ($1, $2, 'Bu Ratna', $3, $4, 'aktif', false, now(), '')`, kitchen, u.ID, phone, email)
	if err == nil {
		slog.Info("akun penjual demo siap", "email", email)
	}
	return err
}
