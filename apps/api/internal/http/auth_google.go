package httpapi

// Login dengan Google untuk pembeli (OAuth 2.0 authorization code + PKCE, sisi server).
//
// Alur:
//  1. GET /auth/google/start?next=…  → cookie state (bertanda tangan) → redirect ke Google.
//  2. GET /auth/google/callback      → tukar code di endpoint token Google (TLS, langsung dari server),
//     baca klaim id_token (iss, aud, exp, nonce, email_verified).
//     - identitas Google sudah tertaut  → langsung masuk.
//     - belum tertaut                   → cookie "pending" lalu ke /masuk/google:
//     · email sudah dipakai akun pembeli → minta kata sandi akun itu sekali untuk menautkan
//     (mencegah pengambilalihan lewat akun yang didaftarkan orang lain dengan email korban);
//     · akun baru                         → minta nomor WhatsApp (wajib untuk kabar pesanan).
//  3. POST /auth/google/complete | /auth/google/link → akun/tautan dibuat, sesi dipasang.

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	cookieGoogleState   = "fm_gs"
	cookieGooglePending = "fm_gp"
	googleAuthURL       = "https://accounts.google.com/o/oauth2/v2/auth"
	providerGoogle      = "google"
)

var (
	googleHTTP     = &http.Client{Timeout: 10 * time.Second}
	googleTokenURL = "https://oauth2.googleapis.com/token" // var: diganti server tiruan di tes
)

func (s *Server) googleEnabled() bool {
	return s.cfg.GoogleClientID != "" && s.cfg.GoogleClientSecret != ""
}

func (s *Server) googleRedirectURI() string {
	return strings.TrimRight(s.cfg.WebOrigin, "/") + "/api/v1/auth/google/callback"
}

func safeNextPath(n string) string {
	if strings.HasPrefix(n, "/") && !strings.HasPrefix(n, "//") && !strings.HasPrefix(n, "/\\") && len(n) < 512 {
		return n
	}
	return "/"
}

func randB64(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

/* ---------- cookie bertanda tangan (HMAC-SHA256) ---------- */

func (s *Server) googleKey() []byte {
	k := sha256.Sum256([]byte("frosmart-google-oauth|" + s.cfg.AuthJWTSecret))
	return k[:]
}

func (s *Server) sealCookie(v any) string {
	b, _ := json.Marshal(v)
	p := base64.RawURLEncoding.EncodeToString(b)
	m := hmac.New(sha256.New, s.googleKey())
	m.Write([]byte(p))
	return p + "." + base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

func (s *Server) openCookie(r *http.Request, name string, v any) bool {
	c, err := r.Cookie(name)
	if err != nil {
		return false
	}
	p, sig, found := strings.Cut(c.Value, ".")
	if !found {
		return false
	}
	m := hmac.New(sha256.New, s.googleKey())
	m.Write([]byte(p))
	want := m.Sum(nil)
	got, err := base64.RawURLEncoding.DecodeString(sig)
	if err != nil || !hmac.Equal(got, want) {
		return false
	}
	b, err := base64.RawURLEncoding.DecodeString(p)
	if err != nil {
		return false
	}
	return json.Unmarshal(b, v) == nil
}

type googleState struct {
	State    string `json:"s"`
	Verifier string `json:"v"`
	Nonce    string `json:"n"`
	Next     string `json:"x"`
	Exp      int64  `json:"e"`
}

type googlePending struct {
	Sub     string `json:"sub"`
	Email   string `json:"email"`
	Name    string `json:"name"`
	Next    string `json:"x"`
	Mode    string `json:"m"` // new | link
	Account string `json:"a"` // akun yang akan ditautkan (mode link)
	Exp     int64  `json:"e"`
}

/* ---------- handler ---------- */

// GET /auth/providers — metode masuk yang tersedia (tombol Google hanya tampil kalau dikonfigurasi).
func (s *Server) authProviders(w http.ResponseWriter, r *http.Request) {
	ok(w, map[string]any{"google": s.googleEnabled()})
}

// GET /auth/google/start?next=/checkout
func (s *Server) googleStart(w http.ResponseWriter, r *http.Request) {
	if !s.googleEnabled() {
		http.Redirect(w, r, "/masuk?google=nonaktif", http.StatusFound)
		return
	}
	st := googleState{State: randB64(24), Verifier: randB64(48), Nonce: randB64(24),
		Next: safeNextPath(r.URL.Query().Get("next")), Exp: time.Now().Add(10 * time.Minute).Unix()}
	s.setCookie(w, cookieGoogleState, s.sealCookie(st), s.cfg.CookieDomainWeb, 10*time.Minute)
	ch := sha256.Sum256([]byte(st.Verifier))
	q := url.Values{
		"client_id":             {s.cfg.GoogleClientID},
		"redirect_uri":          {s.googleRedirectURI()},
		"response_type":         {"code"},
		"scope":                 {"openid email profile"},
		"state":                 {st.State},
		"nonce":                 {st.Nonce},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(ch[:])},
		"code_challenge_method": {"S256"},
		"prompt":                {"select_account"},
	}
	http.Redirect(w, r, googleAuthURL+"?"+q.Encode(), http.StatusFound)
}

type googleClaims struct {
	Iss           string          `json:"iss"`
	Aud           string          `json:"aud"`
	Exp           int64           `json:"exp"`
	Sub           string          `json:"sub"`
	Email         string          `json:"email"`
	EmailVerified json.RawMessage `json:"email_verified"` // bool atau "true"
	Name          string          `json:"name"`
	Nonce         string          `json:"nonce"`
}

// exchangeGoogleCode menukar code di endpoint token Google. id_token diterima langsung dari Google
// lewat TLS, jadi klaimnya boleh dipakai tanpa memeriksa tanda tangan (OpenID Connect Core §3.1.3.7),
// tetapi iss, aud, exp, dan nonce tetap dicek.
func (s *Server) exchangeGoogleCode(ctx context.Context, code, verifier, nonce string) (googleClaims, error) {
	form := url.Values{
		"code": {code}, "client_id": {s.cfg.GoogleClientID}, "client_secret": {s.cfg.GoogleClientSecret},
		"redirect_uri": {s.googleRedirectURI()}, "grant_type": {"authorization_code"}, "code_verifier": {verifier},
	}
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, googleTokenURL, strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, err := googleHTTP.Do(req)
	if err != nil {
		return googleClaims{}, err
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(res.Body, 64<<10))
	if res.StatusCode != http.StatusOK {
		return googleClaims{}, fmt.Errorf("token google %d: %s", res.StatusCode, strings.TrimSpace(string(body)))
	}
	var tok struct {
		IDToken string `json:"id_token"`
	}
	if err := json.Unmarshal(body, &tok); err != nil || tok.IDToken == "" {
		return googleClaims{}, errors.New("id_token kosong")
	}
	parts := strings.Split(tok.IDToken, ".")
	if len(parts) != 3 {
		return googleClaims{}, errors.New("id_token tidak valid")
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return googleClaims{}, err
	}
	var c googleClaims
	if err := json.Unmarshal(raw, &c); err != nil {
		return googleClaims{}, err
	}
	if c.Iss != "https://accounts.google.com" && c.Iss != "accounts.google.com" {
		return googleClaims{}, errors.New("iss salah")
	}
	if c.Aud != s.cfg.GoogleClientID || c.Exp < time.Now().Unix() || c.Sub == "" {
		return googleClaims{}, errors.New("aud/exp/sub salah")
	}
	if !hmac.Equal([]byte(c.Nonce), []byte(nonce)) {
		return googleClaims{}, errors.New("nonce salah")
	}
	return c, nil
}

func (c googleClaims) verified() bool {
	v := strings.Trim(string(c.EmailVerified), `"`)
	return v == "true"
}

func googleFail(w http.ResponseWriter, r *http.Request, code, next string) {
	q := url.Values{"google": {code}}
	if next != "" && next != "/" {
		q.Set("next", next)
	}
	http.Redirect(w, r, "/masuk?"+q.Encode(), http.StatusFound)
}

// GET /auth/google/callback?code=…&state=…
func (s *Server) googleCallback(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var st googleState
	okState := s.openCookie(r, cookieGoogleState, &st)
	s.clearCookie(w, cookieGoogleState, s.cfg.CookieDomainWeb)
	next := safeNextPath(st.Next)
	if !s.googleEnabled() {
		googleFail(w, r, "nonaktif", next)
		return
	}
	q := r.URL.Query()
	if !okState || st.Exp < time.Now().Unix() || q.Get("state") == "" || !hmac.Equal([]byte(q.Get("state")), []byte(st.State)) {
		googleFail(w, r, "kedaluwarsa", next)
		return
	}
	if q.Get("error") != "" || q.Get("code") == "" {
		googleFail(w, r, "batal", next)
		return
	}
	c, err := s.exchangeGoogleCode(ctx, q.Get("code"), st.Verifier, st.Nonce)
	if err != nil {
		slog.WarnContext(ctx, "login google gagal", "err", err)
		googleFail(w, r, "gagal", next)
		return
	}
	email, okEmail := domain.NormalizeEmail(c.Email)
	if !okEmail || !c.verified() {
		googleFail(w, r, "email", next)
		return
	}
	name := strings.TrimSpace(c.Name)

	// 1) Sudah tertaut → masuk.
	if idn, err := s.q.GetAuthIdentity(ctx, store.GetAuthIdentityParams{Provider: providerGoogle, Subject: c.Sub}); err == nil {
		u, err := s.q.GetUserByAuthID(ctx, &idn.AccountID)
		if err != nil {
			googleFail(w, r, "gagal", next)
			return
		}
		if u.Status == "diblokir" {
			googleFail(w, r, "diblokir", next)
			return
		}
		sess, err := s.idp.SignInAccount(ctx, idn.AccountID)
		if err != nil {
			googleFail(w, r, "gagal", next)
			return
		}
		_ = s.q.TouchAuthIdentity(ctx, store.TouchAuthIdentityParams{Provider: providerGoogle, Subject: c.Sub, Email: &email, Name: name})
		s.setSessionCookies(w, sess)
		http.Redirect(w, r, next, http.StatusFound)
		return
	} else if !errors.Is(err, pgx.ErrNoRows) {
		googleFail(w, r, "gagal", next)
		return
	}

	// 2) Belum tertaut: akun baru atau tautkan ke akun pembeli dengan email yang sama.
	p := googlePending{Sub: c.Sub, Email: email, Name: name, Next: next, Mode: "new", Exp: time.Now().Add(20 * time.Minute).Unix()}
	if u, err := s.q.GetUserByEmail(ctx, &email); err == nil && u.AuthUserID != nil {
		if u.Status == "diblokir" {
			googleFail(w, r, "diblokir", next)
			return
		}
		p.Mode, p.Account = "link", u.AuthUserID.String()
	}
	s.setCookie(w, cookieGooglePending, s.sealCookie(p), s.cfg.CookieDomainWeb, 20*time.Minute)
	dest := "/masuk/google"
	if next != "/" {
		dest += "?next=" + url.QueryEscape(next)
	}
	http.Redirect(w, r, dest, http.StatusFound)
}

func (s *Server) pending(r *http.Request) (googlePending, bool) {
	var p googlePending
	if !s.openCookie(r, cookieGooglePending, &p) || p.Exp < time.Now().Unix() || p.Sub == "" {
		return googlePending{}, false
	}
	return p, true
}

var errGooglePending = NewError(http.StatusGone, "google_expired", "Sesi masuk dengan Google sudah habis. Ulangi dari halaman Masuk.")

// GET /auth/google/pending — data dari Google untuk halaman lengkapi/tautkan.
func (s *Server) googlePendingInfo(w http.ResponseWriter, r *http.Request) {
	p, found := s.pending(r)
	if !found {
		writeErr(w, r, errGooglePending)
		return
	}
	ok(w, map[string]any{"mode": p.Mode, "email": p.Email, "name": p.Name, "next": p.Next})
}

func (s *Server) finishGoogle(w http.ResponseWriter, r *http.Request, p googlePending, accountID uuid.UUID, sess auth.Session) {
	ctx := r.Context()
	if err := s.q.CreateAuthIdentity(ctx, store.CreateAuthIdentityParams{
		Provider: providerGoogle, Subject: p.Sub, AccountID: accountID, Email: &p.Email, Name: p.Name,
	}); err != nil {
		writeErr(w, r, err)
		return
	}
	s.clearCookie(w, cookieGooglePending, s.cfg.CookieDomainWeb)
	s.setSessionCookies(w, sess)
	ok(w, map[string]any{"ok": true, "next": p.Next})
}

type googleCompleteReq struct {
	Name  string `json:"name"`
	Phone string `json:"phone"`
	Agree bool   `json:"agree"`
}

// POST /auth/google/complete — akun pembeli baru dari Google + nomor WhatsApp.
func (s *Server) googleComplete(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	p, found := s.pending(r)
	if !found {
		writeErr(w, r, errGooglePending)
		return
	}
	if p.Mode != "new" {
		writeErr(w, r, NewError(http.StatusConflict, "link_required", "Email ini sudah terdaftar. Masukkan kata sandi akunmu untuk menautkan Google."))
		return
	}
	var in googleCompleteReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	fields := map[string]string{}
	name := strings.TrimSpace(in.Name)
	if n := utf8.RuneCountInString(name); n < 2 || n > 80 {
		fields["name"] = "Tulis nama lengkap (2–80 huruf)."
	}
	phone, okPhone := domain.NormalizePhone(in.Phone)
	if !okPhone {
		fields["phone"] = "Nomor WhatsApp tidak valid. Contoh: 812 3456 7890."
	}
	if !in.Agree {
		fields["agree"] = "Centang persetujuan Syarat & Ketentuan dulu."
	}
	if len(fields) > 0 {
		writeErr(w, r, Validation(fields))
		return
	}
	phoneTaken := NewError(http.StatusConflict, "phone_registered", "Nomor ini sudah punya akun Frosmart. Masukkan kata sandi akun itu untuk menautkan Google.")
	if _, err := s.q.GetUserByPhone(ctx, phone); err == nil {
		writeErr(w, r, phoneTaken)
		return
	}
	// Email Google dipakai di akun login kalau belum dipakai akun lain (mis. akun admin).
	loginEmail := p.Email
	if _, err := s.q.GetAuthAccountByEmail(ctx, &loginEmail); err == nil {
		loginEmail = ""
	}
	// Sandi acak yang tidak diketahui siapa pun: akun ini masuk lewat Google (atau atur sandi lewat Lupa sandi).
	au, err := s.idp.CreateUser(ctx, loginEmail, phone, randB64(32), map[string]any{"name": name, "kind": "users", "signup": "google"})
	if errors.Is(err, auth.ErrAlreadyRegistered) {
		writeErr(w, r, phoneTaken)
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	authID := uuid.MustParse(au.ID)
	email := p.Email
	if _, err := s.q.CreateUser(ctx, store.CreateUserParams{AuthUserID: &authID, Name: name, Phone: phone, Email: &email}); err != nil {
		_ = s.idp.DeleteUser(context.WithoutCancel(ctx), au.ID)
		writeErr(w, r, err)
		return
	}
	sess, err := s.idp.SignInAccount(ctx, authID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.finishGoogle(w, r, p, authID, sess)
}

type googleLinkReq struct {
	Phone    string `json:"phone"`
	Password string `json:"password"`
}

// POST /auth/google/link — tautkan Google ke akun yang sudah ada setelah kata sandinya dibuktikan.
// Mode link: akun ber-email sama. Mode new + phone: nomor yang diisi ternyata sudah punya akun.
func (s *Server) googleLink(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	p, found := s.pending(r)
	if !found {
		writeErr(w, r, errGooglePending)
		return
	}
	var in googleLinkReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if in.Password == "" {
		writeErr(w, r, Validation(map[string]string{"password": "Isi kata sandi akun Frosmart-mu."}))
		return
	}
	wrong := Validation(map[string]string{"password": "Kata sandi salah."})
	var acct store.AuthAccount
	var err error
	if p.Mode == "link" {
		id, perr := uuid.Parse(p.Account)
		if perr != nil {
			writeErr(w, r, errGooglePending)
			return
		}
		acct, err = s.q.GetAuthAccount(ctx, id)
	} else {
		phone, okPhone := domain.NormalizePhone(in.Phone)
		if !okPhone {
			writeErr(w, r, Validation(map[string]string{"phone": "Nomor WhatsApp tidak valid."}))
			return
		}
		acct, err = s.q.GetAuthAccountByPhone(ctx, &phone)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		writeErr(w, r, wrong)
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	sess, err := s.idp.SignInPassword(ctx, deref(acct.Email), deref(acct.Phone), in.Password)
	if errors.Is(err, auth.ErrInvalidCredentials) {
		writeErr(w, r, wrong)
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	// Akun login tanpa profil pembeli (mis. akun dapur): buatkan profil pembelinya.
	u, err := s.q.GetUserByAuthID(ctx, &acct.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		name := p.Name
		if utf8.RuneCountInString(name) < 2 {
			name = "Pembeli Frosmart"
		}
		email := p.Email
		var emailPtr *string
		if _, e := s.q.GetUserByEmail(ctx, &email); errors.Is(e, pgx.ErrNoRows) {
			emailPtr = &email
		}
		if acct.Phone == nil {
			writeErr(w, r, NewError(http.StatusConflict, "no_phone", "Akun ini belum punya nomor WhatsApp. Hubungi WhatsApp Frosmart 0838-7935-7540."))
			return
		}
		if u, err = s.q.CreateUser(ctx, store.CreateUserParams{AuthUserID: &acct.ID, Name: name, Phone: *acct.Phone, Email: emailPtr}); err != nil {
			writeErr(w, r, err)
			return
		}
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	if u.Status == "diblokir" {
		_ = s.idp.SignOut(ctx, sess.AccessToken, sess.RefreshToken)
		writeErr(w, r, NewError(http.StatusForbidden, "blocked", "Akunmu diblokir. Hubungi WhatsApp Frosmart 0838-7935-7540."))
		return
	}
	s.finishGoogle(w, r, p, acct.ID, sess)
}
