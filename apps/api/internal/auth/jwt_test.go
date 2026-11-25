package auth

import (
	"context"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func sign(t *testing.T, secret string, aud string, exp time.Time) string {
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": "8f6b2c4e-0000-4000-8000-000000000001", "aud": aud, "exp": exp.Unix(), "role": "authenticated"})
	s, err := tok.SignedString([]byte(secret))
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestVerifierHS256(t *testing.T) {
	v := NewVerifier("http://127.0.0.1:1", "rahasia-uji-yang-cukup-panjang-123456")
	ctx := context.Background()
	if c, err := v.Verify(ctx, sign(t, "rahasia-uji-yang-cukup-panjang-123456", "authenticated", time.Now().Add(time.Minute))); err != nil || c.Subject == "" {
		t.Fatalf("token valid ditolak: %v", err)
	}
	if _, err := v.Verify(ctx, sign(t, "secret-lain-xxxxxxxxxxxxxxxxxxxxxxxx", "authenticated", time.Now().Add(time.Minute))); err == nil {
		t.Error("tanda tangan salah diterima")
	}
	if _, err := v.Verify(ctx, sign(t, "rahasia-uji-yang-cukup-panjang-123456", "authenticated", time.Now().Add(-time.Hour))); err == nil {
		t.Error("token kedaluwarsa diterima")
	}
	if _, err := v.Verify(ctx, sign(t, "rahasia-uji-yang-cukup-panjang-123456", "anon", time.Now().Add(time.Minute))); err == nil {
		t.Error("aud anon diterima")
	}
}
