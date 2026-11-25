// Package seed mengisi data contoh: bucket storage, data SQL, akun Supabase Auth demo, dan foto produk.
package seed

import (
	"context"
	_ "embed"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/config"
	"github.com/frosmart/frosmart-manual/apps/api/internal/storage"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed seed.sql
var seedSQL string

//go:embed seed_history.sql
var seedHistorySQL string

type Seeder struct {
	Cfg       config.Config
	Pool      *pgxpool.Pool
	Storage   storage.ObjectStorage
	Supa      *auth.Supabase
	AssetsDir string // folder assets/img/landing
}

var privateMimes = []string{"image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"}

// EnsureBuckets membuat bucket private & publik. Supabase: lewat Storage REST (bisa menandai publik).
func (s *Seeder) EnsureBuckets(ctx context.Context) error {
	if s.Supa != nil && s.Cfg.SupabaseServiceRoleKey != "" {
		if err := s.Supa.EnsureStorageBucket(ctx, s.Cfg.S3BucketPrivate, false, s.Cfg.UploadMaxBytes, privateMimes); err != nil {
			return fmt.Errorf("bucket private: %w", err)
		}
		return s.Supa.EnsureStorageBucket(ctx, s.Cfg.S3BucketPublic, true, s.Cfg.UploadMaxBytes, privateMimes[:4])
	}
	for _, b := range []string{s.Cfg.S3BucketPrivate, s.Cfg.S3BucketPublic} {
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
	if _, err := s.Pool.Exec(ctx, seedSQL); err != nil {
		return fmt.Errorf("seed.sql: %w", err)
	}
	if _, err := s.Pool.Exec(ctx, seedHistorySQL); err != nil {
		return fmt.Errorf("seed_history.sql: %w", err)
	}
	if err := s.seedOwner(ctx); err != nil {
		return err
	}
	if err := s.seedAuthUsers(ctx); err != nil {
		return err
	}
	if err := s.seedImages(ctx); err != nil {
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

// seedAuthUsers membuat akun Supabase Auth untuk admin & pembeli demo yang belum tertaut.
// Sandi dari env (tidak pernah disimpan di repo).
func (s *Seeder) seedAuthUsers(ctx context.Context) error {
	if s.Supa == nil || s.Cfg.SupabaseServiceRoleKey == "" {
		slog.Warn("SUPABASE_SERVICE_ROLE_KEY kosong: akun login demo tidak dibuat")
		return nil
	}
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
		u, err := s.Supa.CreateUser(ctx, a.email, a.phone, a.pw, map[string]any{"name": a.name, "kind": a.table})
		if errors.Is(err, auth.ErrAlreadyRegistered) {
			sess, lerr := s.Supa.SignInPassword(ctx, a.email, a.phone, a.pw)
			if lerr != nil {
				slog.Warn("akun sudah ada di Supabase Auth tapi sandi berbeda; tautkan manual", "email", a.email)
				continue
			}
			u = sess.User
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
