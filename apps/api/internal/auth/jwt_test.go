package auth

import (
	"context"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const testSecret = "rahasia-uji-yang-cukup-panjang-1234567890"

func sign(t *testing.T, secret, aud, iss string, exp time.Time) string {
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": "8f6b2c4e-0000-4000-8000-000000000001", "aud": aud, "iss": iss, "exp": exp.Unix()})
	s, err := tok.SignedString([]byte(secret))
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestVerifier(t *testing.T) {
	v := NewVerifier(testSecret)
	ctx := context.Background()
	later := time.Now().Add(time.Minute)
	if c, err := v.Verify(ctx, sign(t, testSecret, "authenticated", Issuer, later)); err != nil || c.Subject == "" {
		t.Fatalf("token valid ditolak: %v", err)
	}
	cases := map[string]string{
		"tanda tangan salah": sign(t, "secret-lain-xxxxxxxxxxxxxxxxxxxxxxxxxxxx", "authenticated", Issuer, later),
		"kedaluwarsa":        sign(t, testSecret, "authenticated", Issuer, time.Now().Add(-time.Hour)),
		"token reset":        sign(t, testSecret, "recovery", Issuer, later),
		"issuer lain":        sign(t, testSecret, "authenticated", "supabase", later),
	}
	for name, tok := range cases {
		if _, err := v.Verify(ctx, tok); err == nil {
			t.Errorf("%s diterima", name)
		}
	}
	none := jwt.NewWithClaims(jwt.SigningMethodNone, jwt.MapClaims{"sub": "x", "aud": "authenticated", "iss": Issuer, "exp": later.Unix()})
	s, _ := none.SignedString(jwt.UnsafeAllowNoneSignatureType)
	if _, err := v.Verify(ctx, s); err == nil {
		t.Error("alg none diterima")
	}
}
