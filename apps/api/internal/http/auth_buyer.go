package httpapi

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const refreshTTL = 30 * 24 * time.Hour

func (s *Server) setSessionCookies(w http.ResponseWriter, sess auth.Session) {
	s.setCookie(w, cookieAccess, sess.AccessToken, s.cfg.CookieDomainWeb, time.Duration(sess.ExpiresIn)*time.Second)
	s.setCookie(w, cookieRefresh, sess.RefreshToken, s.cfg.CookieDomainWeb, refreshTTL)
}

func (s *Server) clearSessionCookies(w http.ResponseWriter) {
	s.clearCookie(w, cookieAccess, s.cfg.CookieDomainWeb)
	s.clearCookie(w, cookieRefresh, s.cfg.CookieDomainWeb)
}

// optionalUser: pembeli yang sedang login (tanpa refresh), untuk endpoint publik.
func (s *Server) optionalUser(r *http.Request) (store.User, bool) {
	c, err := r.Cookie(cookieAccess)
	if err != nil {
		return store.User{}, false
	}
	claims, err := s.verifier.Verify(r.Context(), c.Value)
	if err != nil {
		return store.User{}, false
	}
	id, err := uuid.Parse(claims.Subject)
	if err != nil {
		return store.User{}, false
	}
	u, err := s.q.GetUserByAuthID(r.Context(), &id)
	if err != nil || u.Status != "aktif" {
		return store.User{}, false
	}
	return u, true
}

type registerReq struct {
	Name     string `json:"name"`
	Phone    string `json:"phone"`
	Email    string `json:"email"`
	Password string `json:"password"`
	Agree    bool   `json:"agree"`
}

// POST /auth/register
func (s *Server) register(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in registerReq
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
	var email *string
	if strings.TrimSpace(in.Email) != "" {
		if e, ok := domain.NormalizeEmail(in.Email); ok {
			email = &e
		} else {
			fields["email"] = "Format email tidak valid."
		}
	}
	if utf8.RuneCountInString(in.Password) < 8 {
		fields["password"] = "Kata sandi minimal 8 karakter."
	}
	if !in.Agree {
		fields["agree"] = "Centang persetujuan Syarat & Ketentuan dulu."
	}
	if len(fields) > 0 {
		writeErr(w, r, Validation(fields))
		return
	}
	if _, err := s.q.GetUserByPhone(ctx, phone); err == nil {
		writeErr(w, r, Validation(map[string]string{"phone": "Nomor ini sudah terdaftar. Silakan masuk."}))
		return
	}
	if email != nil {
		if _, err := s.q.GetUserByEmail(ctx, email); err == nil {
			writeErr(w, r, Validation(map[string]string{"email": "Email ini sudah terdaftar. Silakan masuk."}))
			return
		}
	}

	au, err := s.idp.CreateUser(ctx, deref(email), phone, in.Password, map[string]any{"name": name, "kind": "users"})
	if errors.Is(err, auth.ErrAlreadyRegistered) {
		writeErr(w, r, Validation(map[string]string{"phone": "Nomor atau email ini sudah terdaftar. Silakan masuk."}))
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	authID := uuid.MustParse(au.ID)
	if _, err := s.q.CreateUser(ctx, store.CreateUserParams{AuthUserID: &authID, Name: name, Phone: phone, Email: email}); err != nil {
		_ = s.idp.DeleteUser(context.WithoutCancel(ctx), au.ID)
		writeErr(w, r, err)
		return
	}
	sess, err := s.idp.SignInPassword(ctx, "", phone, in.Password)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.setSessionCookies(w, sess)
	writeJSON(w, http.StatusCreated, map[string]any{"ok": true})
}

type loginReq struct {
	Identifier string `json:"identifier"`
	Password   string `json:"password"`
}

var errWrongLogin = NewError(http.StatusUnauthorized, "wrong_credentials", "Nomor/email atau kata sandi salah.")

// POST /auth/login — nomor WhatsApp atau email + kata sandi.
func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in loginReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	id := strings.TrimSpace(in.Identifier)
	if id == "" || in.Password == "" {
		writeErr(w, r, Validation(map[string]string{"identifier": "Isi nomor WhatsApp atau email, dan kata sandi."}))
		return
	}
	var u store.User
	var err error
	email, phone := "", ""
	if strings.Contains(id, "@") {
		e, ok := domain.NormalizeEmail(id)
		if !ok {
			writeErr(w, r, errWrongLogin)
			return
		}
		email = e
		u, err = s.q.GetUserByEmail(ctx, &e)
	} else {
		p, ok := domain.NormalizePhone(id)
		if !ok {
			writeErr(w, r, errWrongLogin)
			return
		}
		phone = p
		u, err = s.q.GetUserByPhone(ctx, p)
	}
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && u.AuthUserID == nil) {
		writeErr(w, r, errWrongLogin)
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	if u.Status == "diblokir" {
		writeErr(w, r, NewError(http.StatusForbidden, "blocked", "Akunmu diblokir. Hubungi WhatsApp Frosmart 0838-7935-7540."))
		return
	}
	sess, err := s.idp.SignInPassword(ctx, email, phone, in.Password)
	if errors.Is(err, auth.ErrInvalidCredentials) {
		writeErr(w, r, errWrongLogin)
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	if sess.User.ID != u.AuthUserID.String() {
		slog.WarnContext(ctx, "auth_user_id tidak cocok", "user", u.ID)
		writeErr(w, r, errWrongLogin)
		return
	}
	s.setSessionCookies(w, sess)
	ok(w, map[string]any{"ok": true})
}

// POST /auth/logout
func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	var at, rt string
	if c, err := r.Cookie(cookieAccess); err == nil {
		at = c.Value
	}
	if c, err := r.Cookie(cookieRefresh); err == nil {
		rt = c.Value
	}
	_ = s.idp.SignOut(r.Context(), at, rt)
	s.clearSessionCookies(w)
	ok(w, map[string]any{"ok": true})
}

// POST /auth/refresh — dipanggil middleware Next.js saat access token habis.
func (s *Server) refresh(w http.ResponseWriter, r *http.Request) {
	c, err := r.Cookie(cookieRefresh)
	if err != nil {
		writeErr(w, r, ErrUnauthorized)
		return
	}
	sess, err := s.idp.Refresh(r.Context(), c.Value)
	if err != nil {
		s.clearSessionCookies(w)
		writeErr(w, r, ErrSessionEnded)
		return
	}
	s.setSessionCookies(w, sess)
	ok(w, map[string]any{"ok": true, "expires_in": sess.ExpiresIn})
}

// POST /auth/forgot {identifier}
// Email: tautan reset sekali pakai lewat SMTP. Nomor WhatsApp: tautan dikirim ke email akun kalau ada;
// kalau akun tidak punya email, pembeli diarahkan ke admin (tidak ada pengiriman WA otomatis).
func (s *Server) forgot(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in struct {
		Identifier string `json:"identifier"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	id := strings.TrimSpace(in.Identifier)
	redirect := s.cfg.WebOrigin + "/reset-sandi"
	if strings.Contains(id, "@") {
		e, valid := domain.NormalizeEmail(id)
		if !valid {
			writeErr(w, r, Validation(map[string]string{"identifier": "Format email tidak valid."}))
			return
		}
		if u, err := s.q.GetUserByEmail(ctx, &e); err == nil && u.Status == "aktif" {
			if err := s.idp.SendRecovery(ctx, e, redirect, auth.PurposeReset); err != nil {
				slog.ErrorContext(ctx, "recover email gagal", "err", err)
			}
		}
		// Jawaban sama walau email tidak terdaftar (cegah enumerasi akun).
		ok(w, map[string]any{"channel": "email", "sent_to": e, "valid_minutes": 30})
		return
	}
	p, okp := domain.NormalizePhone(id)
	if !okp {
		writeErr(w, r, Validation(map[string]string{"identifier": "Isi nomor WhatsApp atau email yang terdaftar."}))
		return
	}
	if u, err := s.q.GetUserByPhone(ctx, p); err == nil && u.Status == "aktif" && u.Email != nil {
		if err := s.idp.SendRecovery(ctx, *u.Email, redirect, auth.PurposeReset); err != nil {
			slog.ErrorContext(ctx, "recover email gagal", "err", err)
		}
		ok(w, map[string]any{"channel": "email", "sent_to": domain.MaskEmail(*u.Email), "valid_minutes": 30})
		return
	}
	ok(w, map[string]any{"channel": "admin", "admin_wa": s.cfg.FrosmartWA})
}

// POST /auth/reset {access_token, password} — dari tautan pemulihan (sekali pakai).
func (s *Server) resetPassword(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in struct {
		AccessToken string `json:"access_token"`
		Password    string `json:"password"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if utf8.RuneCountInString(in.Password) < 8 {
		writeErr(w, r, Validation(map[string]string{"password": "Kata sandi minimal 8 karakter."}))
		return
	}
	sub, err := s.idp.ConsumeRecovery(ctx, in.AccessToken)
	if err != nil {
		writeErr(w, r, NewError(http.StatusBadRequest, "link_expired", "Tautan reset sudah kedaluwarsa atau sudah dipakai. Minta tautan baru."))
		return
	}
	authID, _ := uuid.Parse(sub)
	u, err := s.q.GetUserByAuthID(ctx, &authID)
	if err != nil {
		writeErr(w, r, NewError(http.StatusBadRequest, "link_expired", "Tautan reset tidak valid. Minta tautan baru."))
		return
	}
	if err := s.idp.UpdatePassword(ctx, sub, in.Password); err != nil {
		writeErr(w, r, err)
		return
	}
	_ = s.idp.RevokeAll(ctx, sub) // keluarkan semua perangkat lain
	_ = s.q.TouchPasswordChanged(ctx, u.ID)
	ok(w, map[string]any{"ok": true})
}

func deref(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}
