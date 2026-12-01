package httpapi

import (
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
)

type adminLoginReq struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Remember bool   `json:"remember"`
}

// POST /admin/auth/login — 401 (sisa percobaan) / 423 (terkunci sampai jam X).
func (s *Server) adminLogin(w http.ResponseWriter, r *http.Request) {
	var in adminLoginReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	svc := &service.AdminAuth{Q: s.q, Auth: s.idp, MaxAttempts: s.cfg.AdminMaxAttempts, LockFor: s.cfg.AdminLockFor}
	res, err := svc.Login(r.Context(), in.Email, in.Password, clientIP(r), r.UserAgent())
	var le *service.AdminLoginError
	if errors.As(err, &le) {
		status := http.StatusUnauthorized
		if le.Code == "locked" {
			status = http.StatusLocked
		} else if le.Code == "inactive" {
			status = http.StatusForbidden
		}
		e := NewError(status, le.Code, le.Error())
		writeJSON(w, status, map[string]any{"error": e, "remaining": le.Remaining, "locked_until": nullTime(le.LockedUntil),
			"locked_until_text": lockText(le.LockedUntil)})
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	// "Ingat perangkat ini 7 hari": cookie bertahan 7 hari; tanpa itu, cookie sesi browser.
	// Keluar otomatis 8 jam tidak aktif tetap berlaku (dicek di requireAdmin).
	keep := time.Duration(0)
	if in.Remember {
		keep = 7 * 24 * time.Hour
	}
	d := s.cfg.CookieDomainAdmin
	s.setCookie(w, cookieAdminAccess, res.Session.AccessToken, d, time.Duration(res.Session.ExpiresIn)*time.Second)
	s.setSessionCookie(w, cookieAdminRefresh, res.Session.RefreshToken, d, keep)
	s.setSessionCookie(w, cookieAdminSession, res.SID.String(), d, keep)
	if in.Remember {
		s.setCookie(w, cookieAdminKeep, "1", d, keep)
	} else {
		s.clearCookie(w, cookieAdminKeep, d)
	}
	role := domain.Role(res.Admin.Role)
	ok(w, map[string]any{"name": res.Admin.Name, "role": res.Admin.Role, "role_label": role.Label()})
}

func nullTime(t time.Time) *time.Time {
	if t.IsZero() {
		return nil
	}
	return &t
}

func lockText(t time.Time) string {
	if t.IsZero() {
		return ""
	}
	return t.In(domain.WIB).Format("15.04")
}

// setSessionCookie: maxAge 0 = cookie sesi browser.
func (s *Server) setSessionCookie(w http.ResponseWriter, name, value, domainName string, maxAge time.Duration) {
	c := &http.Cookie{Name: name, Value: value, Path: "/", Domain: domainName, HttpOnly: true, Secure: s.cfg.CookieSecure, SameSite: http.SameSiteLaxMode}
	if maxAge > 0 {
		c.MaxAge = int(maxAge.Seconds())
	}
	http.SetCookie(w, c)
}

// POST /admin/auth/logout
func (s *Server) adminLogout(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if c, err := r.Cookie(cookieAdminSession); err == nil {
		if sid, err := uuid.Parse(c.Value); err == nil {
			_ = s.q.RevokeAdminSession(ctx, sid)
		}
	}
	var at, rt string
	if c, err := r.Cookie(cookieAdminAccess); err == nil {
		at = c.Value
	}
	if c, err := r.Cookie(cookieAdminRefresh); err == nil {
		rt = c.Value
	}
	_ = s.idp.SignOut(ctx, at, rt)
	if a, okA := AdminFrom(ctx); okA {
		_ = service.RecordActivity(ctx, s.q, service.ActivityEntry{AdminID: a.ID, Action: "auth.logout", Entity: "admin", EntityID: a.ID.String(), IP: clientIP(r)})
	}
	s.clearAdminCookies(w)
	ok(w, map[string]any{"ok": true})
}

type adminForgotReq struct {
	Email string `json:"email"`
}

// POST /admin/auth/forgot — kirim tautan atur ulang sandi ke email admin. Respons selalu sama.
func (s *Server) adminForgot(w http.ResponseWriter, r *http.Request) {
	var in adminForgotReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if e, okE := domain.NormalizeEmail(in.Email); okE {
		if a, err := s.q.GetAdminByEmail(r.Context(), e); err == nil && (a.Status == "aktif" || a.Status == "diundang") {
			if err := s.idp.SendRecovery(r.Context(), e, s.cfg.AdminOrigin+"/reset-sandi", auth.PurposeReset); err != nil {
				slog.ErrorContext(r.Context(), "email reset admin gagal", "err", err)
			}
		}
	}
	ok(w, map[string]any{"message": "Kalau email terdaftar sebagai admin, tautan atur ulang kata sandi sudah dikirim. Atau minta pemilik mereset kata sandimu."})
}

// POST /admin/auth/refresh — dipanggil middleware panel admin sebelum render server.
// Sesi (fma_sid) tetap wajib aktif; refresh token diputar (auth.Local).
func (s *Server) adminRefresh(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	sidC, err1 := r.Cookie(cookieAdminSession)
	rt, err2 := r.Cookie(cookieAdminRefresh)
	if err1 != nil || err2 != nil {
		writeErr(w, r, ErrUnauthorized)
		return
	}
	sid, err := uuid.Parse(sidC.Value)
	if err != nil {
		writeErr(w, r, ErrUnauthorized)
		return
	}
	sess, err := s.q.GetAdminSession(ctx, sid)
	if err != nil || sess.RevokedAt != nil || time.Since(sess.LastSeenAt) > s.cfg.AdminIdleTimeout {
		s.clearAdminCookies(w)
		writeErr(w, r, ErrSessionEnded)
		return
	}
	tok, err := s.idp.Refresh(ctx, rt.Value)
	if err != nil {
		s.clearAdminCookies(w)
		writeErr(w, r, ErrSessionEnded)
		return
	}
	d := s.cfg.CookieDomainAdmin
	s.setCookie(w, cookieAdminAccess, tok.AccessToken, d, time.Duration(tok.ExpiresIn)*time.Second)
	s.setSessionCookie(w, cookieAdminRefresh, tok.RefreshToken, d, adminKeep(r))
	ok(w, map[string]any{"ok": true, "expires_in": tok.ExpiresIn})
}

// adminKeep: "Ingat perangkat ini 7 hari" → cookie bertahan 7 hari; selain itu cookie sesi browser.
func adminKeep(r *http.Request) time.Duration {
	if _, err := r.Cookie(cookieAdminKeep); err == nil {
		return 7 * 24 * time.Hour
	}
	return 0
}

// POST /admin/auth/reset — tautan pemulihan sekali pakai (access_token type=recovery) → sandi baru. Kunci akun dibuka.
func (s *Server) adminResetPassword(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in struct {
		AccessToken string `json:"access_token"`
		Password    string `json:"password"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if len([]rune(in.Password)) < 10 {
		writeErr(w, r, Validation(map[string]string{"password": "Kata sandi admin minimal 10 karakter."}))
		return
	}
	sub, err := s.idp.ConsumeRecovery(ctx, in.AccessToken)
	if err != nil {
		writeErr(w, r, NewError(http.StatusBadRequest, "link_expired", "Tautan sudah kedaluwarsa atau sudah dipakai. Minta tautan baru."))
		return
	}
	authID, _ := uuid.Parse(sub)
	a, err := s.q.GetAdminByAuthID(ctx, &authID)
	if err != nil || (a.Status != "aktif" && a.Status != "diundang") {
		writeErr(w, r, NewError(http.StatusBadRequest, "link_expired", "Tautan tidak valid untuk akun admin."))
		return
	}
	if err := s.idp.UpdatePassword(ctx, sub, in.Password); err != nil {
		writeErr(w, r, err)
		return
	}
	_ = s.q.SetAdminLoginState(ctx, store.SetAdminLoginStateParams{ID: a.ID})
	_ = s.q.RevokeAdminSessionsFor(ctx, a.ID)
	_ = s.idp.RevokeAll(ctx, sub)
	_ = service.RecordActivity(ctx, s.q, service.ActivityEntry{AdminID: a.ID, Action: "auth.password_reset", Entity: "admin", EntityID: a.ID.String(), IP: clientIP(r)})
	ok(w, map[string]any{"ok": true})
}
