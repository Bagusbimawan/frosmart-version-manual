package auth

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// Claims dari access token Supabase.
type Claims struct {
	jwt.RegisteredClaims
	Email string `json:"email"`
	Phone string `json:"phone"`
	Role  string `json:"role"`
}

// Verifier memeriksa access token Supabase: HS256 dengan JWT secret (lokal/proyek lama),
// atau ES256/RS256 lewat JWKS (proyek dengan signing key asimetris).
type Verifier struct {
	secret  []byte
	jwksURL string
	http    *http.Client

	mu      sync.RWMutex
	keys    map[string]any
	fetched time.Time
}

func NewVerifier(supabaseURL, jwtSecret string) *Verifier {
	v := &Verifier{jwksURL: supabaseURL + "/auth/v1/.well-known/jwks.json", http: &http.Client{Timeout: 5 * time.Second}}
	if jwtSecret != "" {
		v.secret = []byte(jwtSecret)
	}
	return v
}

var ErrInvalidToken = errors.New("token tidak valid")

func (v *Verifier) Verify(ctx context.Context, token string) (*Claims, error) {
	claims := &Claims{}
	_, err := jwt.ParseWithClaims(token, claims, func(t *jwt.Token) (any, error) {
		switch t.Method.(type) {
		case *jwt.SigningMethodHMAC:
			if v.secret == nil {
				return nil, errors.New("HS256 tanpa SUPABASE_JWT_SECRET")
			}
			return v.secret, nil
		case *jwt.SigningMethodECDSA, *jwt.SigningMethodRSA:
			kid, _ := t.Header["kid"].(string)
			return v.key(ctx, kid)
		}
		return nil, fmt.Errorf("algoritma %v tidak didukung", t.Header["alg"])
	}, jwt.WithValidMethods([]string{"HS256", "ES256", "RS256"}), jwt.WithAudience("authenticated"), jwt.WithLeeway(30*time.Second))
	if err != nil || claims.Subject == "" {
		return nil, ErrInvalidToken
	}
	return claims, nil
}

func (v *Verifier) key(ctx context.Context, kid string) (any, error) {
	v.mu.RLock()
	k, ok := v.keys[kid]
	stale := time.Since(v.fetched) > 10*time.Minute
	v.mu.RUnlock()
	if ok && !stale {
		return k, nil
	}
	if err := v.refresh(ctx); err != nil {
		if ok {
			return k, nil
		}
		return nil, err
	}
	v.mu.RLock()
	defer v.mu.RUnlock()
	if k, ok := v.keys[kid]; ok {
		return k, nil
	}
	return nil, fmt.Errorf("kid %q tidak dikenal", kid)
}

func (v *Verifier) refresh(ctx context.Context) error {
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, v.jwksURL, nil)
	res, err := v.http.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	var set struct {
		Keys []struct {
			Kid, Kty, Crv, X, Y, N, E string
		} `json:"keys"`
	}
	if err := json.NewDecoder(res.Body).Decode(&set); err != nil {
		return err
	}
	keys := map[string]any{}
	for _, k := range set.Keys {
		switch k.Kty {
		case "EC":
			if k.Crv != "P-256" {
				continue
			}
			x, y := b64int(k.X), b64int(k.Y)
			if x == nil || y == nil {
				continue
			}
			keys[k.Kid] = &ecdsa.PublicKey{Curve: elliptic.P256(), X: x, Y: y}
		case "RSA":
			n, e := b64int(k.N), b64int(k.E)
			if n == nil || e == nil {
				continue
			}
			keys[k.Kid] = &rsa.PublicKey{N: n, E: int(e.Int64())}
		}
	}
	v.mu.Lock()
	v.keys, v.fetched = keys, time.Now()
	v.mu.Unlock()
	return nil
}

func b64int(s string) *big.Int {
	b, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return nil
	}
	return new(big.Int).SetBytes(b)
}
