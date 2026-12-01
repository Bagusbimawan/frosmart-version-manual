package auth

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/db"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
)

type fakeMail struct{ to, text string }

func (f *fakeMail) Configured() bool { return true }
func (f *fakeMail) Send(_ context.Context, to, _, text, _ string) error {
	f.to, f.text = to, text
	return nil
}

func setup(t *testing.T) (*Local, *fakeMail) {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL belum diatur")
	}
	if err := db.Migrate(dsn); err != nil {
		t.Fatal(err)
	}
	pool, err := db.Connect(context.Background(), dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	m := &fakeMail{}
	l, err := NewLocal(store.New(pool), testSecret, m)
	if err != nil {
		t.Fatal(err)
	}
	return l, m
}

func TestLocalAuthFlow(t *testing.T) {
	l, mail := setup(t)
	ctx := context.Background()
	n := rand.IntN(1e8)
	email, phone := fmt.Sprintf("Rina%d@Frosmart.test", n), fmt.Sprintf("62855%08d", n)

	u, err := l.CreateUser(ctx, email, phone, "sandi-rahasia-1", nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := l.CreateUser(ctx, strings.ToUpper(email), "", "x-sandi-lain", nil); !errors.Is(err, ErrAlreadyRegistered) {
		t.Fatalf("email ganda (beda huruf besar) harus ditolak: %v", err)
	}

	// Login lewat email (huruf besar-kecil bebas) dan lewat nomor HP.
	s1, err := l.SignInPassword(ctx, strings.ToUpper(email), "", "sandi-rahasia-1")
	if err != nil || s1.User.ID != u.ID {
		t.Fatalf("login email: %v", err)
	}
	if _, err := l.SignInPassword(ctx, "", phone, "sandi-rahasia-1"); err != nil {
		t.Fatalf("login HP: %v", err)
	}
	if _, err := l.SignInPassword(ctx, email, "", "salah"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("sandi salah: %v", err)
	}
	if _, err := l.SignInPassword(ctx, "tidakada@frosmart.test", "", "apa saja"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("akun tidak ada: %v", err)
	}
	if c, err := l.Verifier().Verify(ctx, s1.AccessToken); err != nil || c.Subject != u.ID {
		t.Fatalf("access token: %v", err)
	}

	// Rotasi refresh token: token lama tidak berlaku; dipakai ulang di luar jeda → sesi dicabut.
	s2, err := l.Refresh(ctx, s1.RefreshToken)
	if err != nil || s2.RefreshToken == s1.RefreshToken {
		t.Fatalf("refresh: %v", err)
	}
	if _, err := l.Refresh(ctx, s1.RefreshToken); !errors.Is(err, ErrSessionInvalid) {
		t.Fatalf("token lama masih berlaku: %v", err)
	}
	s3, err := l.Refresh(ctx, s2.RefreshToken) // masih dalam jeda 10 dtk: sesi tetap hidup
	if err != nil {
		t.Fatalf("refresh kedua: %v", err)
	}
	l.Now = func() time.Time { return time.Now().Add(time.Minute) }
	if _, err := l.Refresh(ctx, s2.RefreshToken); !errors.Is(err, ErrSessionInvalid) {
		t.Fatal("pemakaian ulang token lama harus ditolak")
	}
	if _, err := l.Refresh(ctx, s3.RefreshToken); !errors.Is(err, ErrSessionInvalid) {
		t.Fatal("setelah token dicuri terdeteksi, seluruh sesi harus dicabut")
	}
	l.Now = nil

	// Keluar: refresh token tidak berlaku lagi.
	s4, _ := l.SignInPassword(ctx, email, "", "sandi-rahasia-1")
	_ = l.SignOut(ctx, s4.AccessToken, "")
	if _, err := l.Refresh(ctx, s4.RefreshToken); !errors.Is(err, ErrSessionInvalid) {
		t.Fatal("setelah keluar refresh masih bisa")
	}

	// Reset sandi: tautan sekali pakai, tidak bisa dipakai sebagai token login, dan sebaliknya.
	s5, _ := l.SignInPassword(ctx, email, "", "sandi-rahasia-1")
	if err := l.SendRecovery(ctx, strings.ToLower(email), "https://frosmart.test/reset-sandi", PurposeReset); err != nil {
		t.Fatal(err)
	}
	i := strings.Index(mail.text, "https://frosmart.test/reset-sandi#")
	if i < 0 {
		t.Fatalf("tautan tidak ada di email: %q", mail.text)
	}
	link := strings.Fields(mail.text[i:])[0]
	frag, _ := url.ParseQuery(strings.SplitN(link, "#", 2)[1])
	tok := frag.Get("access_token")
	if frag.Get("type") != "recovery" || tok == "" {
		t.Fatalf("format tautan: %s", link)
	}
	if _, err := l.Verifier().Verify(ctx, tok); err == nil {
		t.Fatal("token reset tidak boleh berlaku sebagai token login")
	}
	if _, err := l.ConsumeRecovery(ctx, s5.AccessToken); err == nil {
		t.Fatal("token login tidak boleh dipakai untuk reset sandi")
	}
	sub, err := l.ConsumeRecovery(ctx, tok)
	if err != nil || sub != u.ID {
		t.Fatalf("reset: %v", err)
	}
	if _, err := l.ConsumeRecovery(ctx, tok); err == nil {
		t.Fatal("tautan reset harus sekali pakai")
	}
	if err := l.UpdatePassword(ctx, sub, "sandi-baru-yang-panjang-sekali-lebih-dari-72-byte-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"); err != nil {
		t.Fatal(err)
	}
	_ = l.RevokeAll(ctx, sub)
	if _, err := l.Refresh(ctx, s5.RefreshToken); !errors.Is(err, ErrSessionInvalid) {
		t.Fatal("setelah reset, sesi lain harus dicabut")
	}
	if _, err := l.SignInPassword(ctx, email, "", "sandi-rahasia-1"); err == nil {
		t.Fatal("sandi lama masih bisa")
	}
	// Sandi > 72 byte: bagian setelah byte ke-72 tetap diperiksa.
	if _, err := l.SignInPassword(ctx, email, "", "sandi-baru-yang-panjang-sekali-lebih-dari-72-byte-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxY"); err == nil {
		t.Fatal("sandi panjang terpotong")
	}
	if _, err := l.SignInPassword(ctx, email, "", "sandi-baru-yang-panjang-sekali-lebih-dari-72-byte-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"); err != nil {
		t.Fatalf("sandi baru: %v", err)
	}

	// Email tak terdaftar: diam (tidak bocorkan), tidak ada email.
	mail.to = ""
	if err := l.SendRecovery(ctx, "tidakada@frosmart.test", "https://x", PurposeReset); err != nil || mail.to != "" {
		t.Fatal("email tak terdaftar tidak boleh dikirimi")
	}

	// Ganti identitas: bentrok dengan akun lain ditolak.
	other, _ := l.CreateUser(ctx, fmt.Sprintf("lain%d@frosmart.test", n), "", "sandi-rahasia-2", nil)
	if err := l.UpdateIdentity(ctx, other.ID, email, ""); !errors.Is(err, ErrAlreadyRegistered) {
		t.Fatalf("identitas bentrok: %v", err)
	}
	if err := l.DeleteUser(ctx, other.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := uuid.Parse(u.ID); err != nil {
		t.Fatal(err)
	}
}
