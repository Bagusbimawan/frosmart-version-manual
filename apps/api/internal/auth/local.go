// Package auth: autentikasi sendiri di API Go.
//
//   - Akun di tabel auth_accounts (email dan/atau nomor HP), sandi di-hash bcrypt.
//   - Access token: JWT HS256 berumur 15 menit (AUTH_JWT_SECRET), disimpan API di cookie HttpOnly.
//   - Refresh token: acak 256-bit, berotasi setiap dipakai, yang disimpan di DB hanya hash SHA-256.
//     Token lama yang dipakai ulang (tanda dicuri) mencabut seluruh sesi itu.
//   - Reset sandi & undangan admin: JWT sekali pakai (aud "recovery") lewat email SMTP,
//     dengan format tautan yang sama seperti sebelumnya (#access_token=…&type=recovery).
package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"log/slog"
	"strings"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/crypto/bcrypt"
)

type Session struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	ExpiresIn    int    `json:"expires_in"`
	User         User   `json:"user"`
}

type User struct {
	ID    string `json:"id"`
	Email string `json:"email"`
	Phone string `json:"phone"`
}

var (
	// ErrInvalidCredentials: email/HP atau sandi salah.
	ErrInvalidCredentials = errors.New("kredensial salah")
	// ErrAlreadyRegistered: email/HP sudah dipakai akun lain.
	ErrAlreadyRegistered = errors.New("sudah terdaftar")
	// ErrSessionInvalid: refresh token tidak berlaku / sudah dicabut.
	ErrSessionInvalid = errors.New("sesi tidak berlaku")
)

// Mailer: pengirim email (notify.SMTPMailer).
type Mailer interface {
	Configured() bool
	Send(ctx context.Context, to, subject, text, htmlBody string) error
}

const (
	Issuer          = "frosmart"
	AccessTTL       = 15 * time.Minute
	RefreshTTL      = 30 * 24 * time.Hour
	RecoveryTTL     = 30 * time.Minute
	InviteTTL       = 72 * time.Hour
	reuseGrace      = 10 * time.Second // dua tab memutar token yang sama hampir bersamaan
	bcryptCost      = 12
	audAccess       = "authenticated"
	audRecovery     = "recovery"
	PurposeReset    = "reset"
	PurposeInvite   = "invite"
	minSecretLength = 32
)

type Local struct {
	Q      *store.Queries
	Secret []byte
	Mailer Mailer
	Now    func() time.Time
}

func NewLocal(q *store.Queries, secret string, mailer Mailer) (*Local, error) {
	if len(secret) < minSecretLength {
		return nil, fmt.Errorf("AUTH_JWT_SECRET minimal %d karakter", minSecretLength)
	}
	return &Local{Q: q, Secret: []byte(secret), Mailer: mailer}, nil
}

func (l *Local) now() time.Time {
	if l.Now != nil {
		return l.Now()
	}
	return time.Now()
}

// Verifier untuk access token yang diterbitkan Local.
func (l *Local) Verifier() *Verifier { return &Verifier{secret: l.Secret} }

/* ---------- Sandi ---------- */

// prehash: bcrypt hanya membaca 72 byte pertama; SHA-256 + base64 membuat sandi panjang tetap utuh.
func prehash(pw string) []byte {
	h := sha256.Sum256([]byte(pw))
	return []byte(base64.StdEncoding.EncodeToString(h[:]))
}

func hashPassword(pw string) (string, error) {
	b, err := bcrypt.GenerateFromPassword(prehash(pw), bcryptCost)
	return string(b), err
}

// dummyHash: dipakai saat akun tidak ada, supaya waktu respons sama (tidak bocorkan akun terdaftar).
var dummyHash, _ = bcrypt.GenerateFromPassword(prehash("frosmart-dummy-password"), bcryptCost)

func checkPassword(hash, pw string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), prehash(pw)) == nil
}

/* ---------- Akun ---------- */

func nilIfEmpty(s string) *string {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	return &s
}

func isUnique(err error) bool {
	var pg *pgconn.PgError
	return errors.As(err, &pg) && pg.Code == "23505"
}

func (l *Local) CreateUser(ctx context.Context, email, phone, password string, meta map[string]any) (User, error) {
	h, err := hashPassword(password)
	if err != nil {
		return User{}, err
	}
	m, _ := json.Marshal(meta)
	if meta == nil {
		m = []byte("{}")
	}
	row, err := l.Q.CreateAuthAccount(ctx, store.CreateAuthAccountParams{Email: nilIfEmpty(strings.ToLower(email)), Phone: nilIfEmpty(phone), PasswordHash: h, Meta: m})
	if isUnique(err) {
		// Kembalikan id akun yang sudah ada (dipakai seed & undangan admin untuk menautkan).
		if e := nilIfEmpty(email); e != nil {
			if a, gerr := l.Q.GetAuthAccountByEmail(ctx, e); gerr == nil {
				return User{ID: a.ID.String(), Email: deref(a.Email), Phone: deref(a.Phone)}, ErrAlreadyRegistered
			}
		}
		if p := nilIfEmpty(phone); p != nil {
			if a, gerr := l.Q.GetAuthAccountByPhone(ctx, p); gerr == nil {
				return User{ID: a.ID.String(), Email: deref(a.Email), Phone: deref(a.Phone)}, ErrAlreadyRegistered
			}
		}
		return User{}, ErrAlreadyRegistered
	}
	if err != nil {
		return User{}, err
	}
	return User{ID: row.ID.String(), Email: deref(row.Email), Phone: deref(row.Phone)}, nil
}

func deref(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func (l *Local) account(ctx context.Context, email, phone string) (store.AuthAccount, error) {
	if e := nilIfEmpty(email); e != nil {
		return l.Q.GetAuthAccountByEmail(ctx, e)
	}
	return l.Q.GetAuthAccountByPhone(ctx, nilIfEmpty(phone))
}

// SignInPassword: email ATAU nomor HP + sandi → sesi baru.
func (l *Local) SignInPassword(ctx context.Context, email, phone, password string) (Session, error) {
	a, err := l.account(ctx, email, phone)
	if errors.Is(err, pgx.ErrNoRows) {
		_ = bcrypt.CompareHashAndPassword(dummyHash, prehash(password))
		return Session{}, ErrInvalidCredentials
	} else if err != nil {
		return Session{}, err
	}
	if !checkPassword(a.PasswordHash, password) {
		return Session{}, ErrInvalidCredentials
	}
	return l.newSession(ctx, a)
}

// SignInAccount: sesi baru untuk akun yang identitasnya sudah diverifikasi pihak lain (mis. Google).
func (l *Local) SignInAccount(ctx context.Context, accountID uuid.UUID) (Session, error) {
	a, err := l.Q.GetAuthAccount(ctx, accountID)
	if err != nil {
		return Session{}, err
	}
	return l.newSession(ctx, a)
}

func randomToken() (string, []byte) {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	t := base64.RawURLEncoding.EncodeToString(b)
	h := sha256.Sum256([]byte(t))
	return t, h[:]
}

func (l *Local) newSession(ctx context.Context, a store.AuthAccount) (Session, error) {
	rt, h := randomToken()
	sid, err := l.Q.CreateAuthSession(ctx, store.CreateAuthSessionParams{AccountID: a.ID, RefreshHash: h, ExpiresAt: l.now().Add(RefreshTTL)})
	if err != nil {
		return Session{}, err
	}
	at, err := l.sign(a.ID, sid, audAccess, AccessTTL, deref(a.Email), deref(a.Phone))
	if err != nil {
		return Session{}, err
	}
	return Session{AccessToken: at, RefreshToken: rt, ExpiresIn: int(AccessTTL.Seconds()),
		User: User{ID: a.ID.String(), Email: deref(a.Email), Phone: deref(a.Phone)}}, nil
}

func (l *Local) sign(sub, jti uuid.UUID, aud string, ttl time.Duration, email, phone string) (string, error) {
	now := l.now()
	c := Claims{
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer: Issuer, Subject: sub.String(), Audience: jwt.ClaimStrings{aud}, ID: jti.String(),
			IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(ttl)),
		},
		Email: email, Phone: phone, Role: "authenticated",
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, c).SignedString(l.Secret)
}

// Refresh memutar refresh token: token lama tidak berlaku lagi.
func (l *Local) Refresh(ctx context.Context, refreshToken string) (Session, error) {
	oldH := sha256.Sum256([]byte(refreshToken))
	newRT, newH := randomToken()
	row, err := l.Q.RotateAuthSession(ctx, store.RotateAuthSessionParams{NewHash: newH, ExpiresAt: l.now().Add(RefreshTTL), OldHash: oldH[:]})
	if errors.Is(err, pgx.ErrNoRows) {
		// Token lama dipakai lagi setelah diputar: kalau bukan balapan dua tab, anggap dicuri → cabut sesi.
		if s, perr := l.Q.GetAuthSessionByPrevHash(ctx, oldH[:]); perr == nil {
			if s.RotatedAt == nil || l.now().Sub(*s.RotatedAt) > reuseGrace {
				_ = l.Q.RevokeAuthSession(ctx, s.ID)
				slog.WarnContext(ctx, "refresh token lama dipakai ulang, sesi dicabut", "session", s.ID)
			}
		}
		return Session{}, ErrSessionInvalid
	} else if err != nil {
		return Session{}, err
	}
	a, err := l.Q.GetAuthAccount(ctx, row.AccountID)
	if err != nil {
		return Session{}, ErrSessionInvalid
	}
	at, err := l.sign(a.ID, row.ID, audAccess, AccessTTL, deref(a.Email), deref(a.Phone))
	if err != nil {
		return Session{}, err
	}
	return Session{AccessToken: at, RefreshToken: newRT, ExpiresIn: int(AccessTTL.Seconds()),
		User: User{ID: a.ID.String(), Email: deref(a.Email), Phone: deref(a.Phone)}}, nil
}

// SignOut mencabut sesi dari access token (boleh sudah kedaluwarsa) dan/atau refresh token.
func (l *Local) SignOut(ctx context.Context, accessToken, refreshToken string) error {
	if accessToken != "" {
		c := &Claims{}
		if _, err := jwt.ParseWithClaims(accessToken, c, func(*jwt.Token) (any, error) { return l.Secret, nil },
			jwt.WithValidMethods([]string{"HS256"}), jwt.WithoutClaimsValidation()); err == nil {
			if sid, err := uuid.Parse(c.ID); err == nil {
				_ = l.Q.RevokeAuthSession(ctx, sid)
			}
		}
	}
	if refreshToken != "" {
		h := sha256.Sum256([]byte(refreshToken))
		_, newH := randomToken()
		// Putar ke token acak yang tidak diketahui siapa pun, lalu cabut.
		if row, err := l.Q.RotateAuthSession(ctx, store.RotateAuthSessionParams{NewHash: newH, ExpiresAt: l.now(), OldHash: h[:]}); err == nil {
			_ = l.Q.RevokeAuthSession(ctx, row.ID)
		}
	}
	return nil
}

func (l *Local) UpdatePassword(ctx context.Context, authUserID, password string) error {
	id, err := uuid.Parse(authUserID)
	if err != nil {
		return err
	}
	h, err := hashPassword(password)
	if err != nil {
		return err
	}
	return l.Q.UpdateAuthPassword(ctx, store.UpdateAuthPasswordParams{ID: id, PasswordHash: h})
}

// RevokeAll mencabut semua sesi akun (setelah reset sandi).
func (l *Local) RevokeAll(ctx context.Context, authUserID string) error {
	id, err := uuid.Parse(authUserID)
	if err != nil {
		return err
	}
	return l.Q.RevokeAuthSessionsForAccount(ctx, id)
}

// UpdateIdentity mengganti email dan/atau nomor HP login ("" = tidak diubah).
func (l *Local) UpdateIdentity(ctx context.Context, authUserID, email, phone string) error {
	id, err := uuid.Parse(authUserID)
	if err != nil {
		return err
	}
	err = l.Q.UpdateAuthIdentity(ctx, store.UpdateAuthIdentityParams{ID: id, Email: nilIfEmpty(strings.ToLower(email)), Phone: nilIfEmpty(phone)})
	if isUnique(err) {
		return ErrAlreadyRegistered
	}
	return err
}

func (l *Local) DeleteUser(ctx context.Context, authUserID string) error {
	id, err := uuid.Parse(authUserID)
	if err != nil {
		return err
	}
	return l.Q.DeleteAuthAccount(ctx, id)
}

/* ---------- Reset sandi & undangan ---------- */

// SendRecovery mengirim tautan atur sandi ke email akun (diam saja kalau email tidak terdaftar).
// redirectTo: halaman /reset-sandi di web atau admin. purpose: PurposeReset | PurposeInvite.
func (l *Local) SendRecovery(ctx context.Context, email, redirectTo, purpose string) error {
	a, err := l.Q.GetAuthAccountByEmail(ctx, &email)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	} else if err != nil {
		return err
	}
	link, err := l.RecoveryLink(ctx, a.ID, redirectTo, purpose)
	if err != nil {
		return err
	}
	if l.Mailer == nil || !l.Mailer.Configured() {
		return errors.New("SMTP belum diatur: email atur sandi tidak bisa dikirim")
	}
	subject, title, body, button := "Atur ulang kata sandi Frosmart", "Atur ulang kata sandi", "Kami menerima permintaan atur ulang kata sandi akunmu. Tautan ini berlaku 30 menit dan hanya bisa dipakai sekali. Abaikan email ini kalau kamu tidak memintanya.", "Atur kata sandi baru"
	if purpose == PurposeInvite {
		subject, title, body, button = "Undangan admin Frosmart", "Kamu diundang menjadi admin Frosmart", "Buat kata sandimu untuk mulai memakai panel admin Frosmart. Tautan ini berlaku 72 jam dan hanya bisa dipakai sekali.", "Buat kata sandi"
	}
	text := fmt.Sprintf("%s\n\n%s\n\n%s: %s\n", title, body, button, link)
	return l.Mailer.Send(ctx, email, subject, text, recoveryHTML(title, body, button, link))
}

// RecoveryLink membuat tautan sekali pakai (dipakai juga oleh tes).
func (l *Local) RecoveryLink(ctx context.Context, accountID uuid.UUID, redirectTo, purpose string) (string, error) {
	ttl := RecoveryTTL
	if purpose == PurposeInvite {
		ttl = InviteTTL
	}
	jti := uuid.New()
	if err := l.Q.CreateAuthRecovery(ctx, store.CreateAuthRecoveryParams{Jti: jti, AccountID: accountID, ExpiresAt: l.now().Add(ttl)}); err != nil {
		return "", err
	}
	tok, err := l.sign(accountID, jti, audRecovery, ttl, "", "")
	if err != nil {
		return "", err
	}
	return redirectTo + "#access_token=" + tok + "&type=recovery", nil
}

// ConsumeRecovery memeriksa token reset dan menandainya terpakai. Mengembalikan id akun.
func (l *Local) ConsumeRecovery(ctx context.Context, token string) (string, error) {
	c, err := l.Verifier().verify(token, audRecovery)
	if err != nil {
		return "", ErrInvalidToken
	}
	jti, err := uuid.Parse(c.ID)
	if err != nil {
		return "", ErrInvalidToken
	}
	acc, err := l.Q.UseAuthRecovery(ctx, jti)
	if err != nil || acc.String() != c.Subject {
		return "", ErrInvalidToken
	}
	return c.Subject, nil
}

func recoveryHTML(title, body, button, link string) string {
	e := html.EscapeString
	return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>` + e(title) + `</title></head>
<body style="margin:0;background:#F8F7F4;font-family:Figtree,Helvetica,Arial,sans-serif;color:#1C1A27">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border:1px solid #E8E5EE;border-radius:16px">
<tr><td style="padding:20px 24px;border-bottom:1px solid #E8E5EE;font-weight:800;font-size:20px;color:#6D28D9">frosmart</td></tr>
<tr><td style="padding:24px"><h1 style="margin:0 0 8px;font-size:22px">` + e(title) + `</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:1.55;color:#3A3648">` + e(body) + `</p>
<a href="` + e(link) + `" style="display:inline-block;background:#6D28D9;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:15px;padding:12px 20px;border-radius:11px">` + e(button) + `</a>
</td></tr></table></td></tr></table></body></html>`
}
