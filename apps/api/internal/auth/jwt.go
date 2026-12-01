package auth

import (
	"context"
	"errors"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// Claims access token / token reset.
type Claims struct {
	jwt.RegisteredClaims
	Email string `json:"email"`
	Phone string `json:"phone"`
	Role  string `json:"role"`
}

// Verifier memeriksa JWT HS256 yang diterbitkan Local (issuer "frosmart").
type Verifier struct {
	secret []byte
}

// NewVerifier untuk tes/klien yang hanya perlu memverifikasi.
func NewVerifier(secret string) *Verifier { return &Verifier{secret: []byte(secret)} }

var ErrInvalidToken = errors.New("token tidak valid")

// Verify: access token login (aud "authenticated"). Token reset sandi ditolak.
func (v *Verifier) Verify(_ context.Context, token string) (*Claims, error) {
	return v.verify(token, audAccess)
}

func (v *Verifier) verify(token, aud string) (*Claims, error) {
	if len(v.secret) == 0 {
		return nil, ErrInvalidToken
	}
	claims := &Claims{}
	_, err := jwt.ParseWithClaims(token, claims, func(*jwt.Token) (any, error) { return v.secret, nil },
		jwt.WithValidMethods([]string{"HS256"}), jwt.WithAudience(aud), jwt.WithIssuer(Issuer),
		jwt.WithExpirationRequired(), jwt.WithLeeway(30*time.Second))
	if err != nil || claims.Subject == "" {
		return nil, ErrInvalidToken
	}
	return claims, nil
}
