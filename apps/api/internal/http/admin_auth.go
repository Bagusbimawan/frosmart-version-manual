package httpapi

import (
	"errors"
	"net/http"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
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
	svc := &service.AdminAuth{Q: s.q, Auth: s.supa, MaxAttempts: s.cfg.AdminMaxAttempts, LockFor: s.cfg.AdminLockFor}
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
	if c, err := r.Cookie(cookieAdminAccess); err == nil {
		_ = s.supa.SignOut(ctx, c.Value)
	}
	if a, okA := AdminFrom(ctx); okA {
		_ = service.RecordActivity(ctx, s.q, service.ActivityEntry{AdminID: a.ID, Action: "auth.logout", Entity: "admin", EntityID: a.ID.String(), IP: clientIP(r)})
	}
	s.clearAdminCookies(w)
	ok(w, map[string]any{"ok": true})
}

type adminForgotReq struct {
	Email string `json:"email"`
}

// POST /admin/auth/forgot — kirim tautan reset dari Supabase Auth ke email admin. Respons selalu sama.
func (s *Server) adminForgot(w http.ResponseWriter, r *http.Request) {
	var in adminForgotReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if e, okE := domain.NormalizeEmail(in.Email); okE {
		if a, err := s.q.GetAdminByEmail(r.Context(), e); err == nil && a.Status == "aktif" {
			_ = s.supa.RecoverEmail(r.Context(), e, s.cfg.AdminOrigin+"/reset-sandi")
		}
	}
	ok(w, map[string]any{"message": "Kalau email terdaftar sebagai admin, tautan atur ulang kata sandi sudah dikirim. Atau minta pemilik mereset kata sandimu."})
}
