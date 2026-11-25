package service

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/db"
	"github.com/frosmart/frosmart-manual/apps/api/internal/storage"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
)

// Butuh Postgres + S3 sungguhan: TEST_DATABASE_URL dan TEST_S3_ENDPOINT (mis. adobe/s3mock).
func setupUploads(t *testing.T) *Uploads {
	t.Helper()
	dbURL, s3URL := os.Getenv("TEST_DATABASE_URL"), os.Getenv("TEST_S3_ENDPOINT")
	if dbURL == "" || s3URL == "" {
		t.Skip("TEST_DATABASE_URL / TEST_S3_ENDPOINT belum diatur")
	}
	ctx := context.Background()
	if err := db.Migrate(dbURL); err != nil {
		t.Fatal(err)
	}
	pool, err := db.Connect(ctx, dbURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	s3, err := storage.NewS3(storage.S3Config{Endpoint: s3URL, Region: "us-east-1", AccessKey: "x", SecretKey: "y", UsePathStyle: true})
	if err != nil {
		t.Fatal(err)
	}
	for _, b := range []string{"t-private", "t-public"} {
		if err := s3.EnsureBucket(ctx, b); err != nil {
			t.Fatal(err)
		}
	}
	return &Uploads{Q: store.New(pool), Store: s3, PrivateBucket: "t-private", PublicBucket: "t-public", MaxBytes: 5 << 20, TTL: time.Minute}
}

func put(t *testing.T, url, mime string, body []byte) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodPut, url, bytes.NewReader(body))
	req.Header.Set("Content-Type", mime)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode >= 300 {
		t.Fatalf("PUT %d", res.StatusCode)
	}
}

func TestUploadFlow(t *testing.T) {
	u := setupUploads(t)
	ctx := context.Background()
	buyer := Owner{Type: "user", ID: uuid.New()}
	other := Owner{Type: "user", ID: uuid.New()}

	// Tipe & ukuran ditolak sebelum presign.
	if _, err := u.Presign(ctx, buyer, "payment_proof", "application/zip", 100); err == nil {
		t.Error("zip harus ditolak")
	}
	if _, err := u.Presign(ctx, buyer, "payment_proof", "image/jpeg", 6<<20); err == nil {
		t.Error("> 5 MB harus ditolak")
	}
	if _, err := u.Presign(ctx, buyer, "shipment_photo", "image/jpeg", 100); err == nil {
		t.Error("pembeli tidak boleh unggah foto kiriman")
	}

	// Alur normal.
	res, err := u.Presign(ctx, buyer, "payment_proof", "image/jpeg", 1024)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := u.Confirm(ctx, buyer, res.Key); err == nil {
		t.Error("confirm sebelum PUT harus gagal")
	}
	body := bytes.Repeat([]byte{0xff}, 1024)
	put(t, res.URL, "image/jpeg", body)
	if _, err := u.Confirm(ctx, other, res.Key); err == nil {
		t.Error("orang lain tidak boleh mengonfirmasi")
	}
	rec, err := u.Confirm(ctx, buyer, res.Key)
	if err != nil || rec.Status != "confirmed" || !rec.IsPrivate {
		t.Fatalf("confirm: %v %+v", err, rec)
	}

	// Baca: pemilik & admin boleh, orang lain tidak.
	if _, err := u.ReadURL(ctx, rec, other, time.Minute); err == nil {
		t.Error("IDOR: orang lain bisa membaca bukti transfer")
	}
	url, err := u.ReadURL(ctx, rec, Owner{Type: "admin", ID: uuid.New()}, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	res2, err := http.Get(url)
	if err != nil {
		t.Fatal(err)
	}
	got, _ := io.ReadAll(res2.Body)
	res2.Body.Close()
	if !bytes.Equal(got, body) {
		t.Errorf("isi file berbeda (%d byte)", len(got))
	}

	// Confirm idempoten.
	if again, err := u.Confirm(ctx, buyer, res.Key); err != nil || again.ID != rec.ID {
		t.Errorf("confirm ulang: %v", err)
	}
	if !strings.HasPrefix(rec.ObjectKey, "payment_proof/") {
		t.Errorf("key tak terduga: %s", rec.ObjectKey)
	}
}
