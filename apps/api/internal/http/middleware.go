package httpapi

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"golang.org/x/time/rate"
)

// Nama cookie. Admin memakai cookie sendiri di domain admin.
const (
	cookieAccess       = "fm_at"
	cookieRefresh      = "fm_rt"
	cookieAdminAccess  = "fma_at"
	cookieAdminRefresh = "fma_rt"
	cookieAdminSession = "fma_sid"
	cookieAdminKeep    = "fma_keep"
)

type ctxKey int

const (
	ctxUser ctxKey = iota
	ctxAdmin
	ctxAdminSession
)

func UserFrom(ctx context.Context) (store.User, bool) {
	u, ok := ctx.Value(ctxUser).(store.User)
	return u, ok
}

func AdminFrom(ctx context.Context) (store.Admin, bool) {
	a, ok := ctx.Value(ctxAdmin).(store.Admin)
	return a, ok
}

// requestLogger: slog satu baris per request.
func requestLogger(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		next.ServeHTTP(ww, r)
		slog.InfoContext(r.Context(), "http", "method", r.Method, "path", r.URL.Path, "status", ww.Status(),
			"dur_ms", time.Since(start).Milliseconds(), "req_id", middleware.GetReqID(r.Context()))
	})
}

// cors mengizinkan origin web & admin dengan credentials (cookie).
func cors(origins ...string) func(http.Handler) http.Handler {
	allowed := map[string]bool{}
	for _, o := range origins {
		allowed[o] = true
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if o := r.Header.Get("Origin"); allowed[o] {
				h := w.Header()
				h.Set("Access-Control-Allow-Origin", o)
				h.Set("Access-Control-Allow-Credentials", "true")
				h.Set("Access-Control-Allow-Headers", "Content-Type, X-Requested-With, Idempotency-Key")
				h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
				h.Add("Vary", "Origin")
				if r.Method == http.MethodOptions {
					w.WriteHeader(http.StatusNoContent)
					return
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}

// csrf: semua request yang mengubah data wajib membawa X-Requested-With (browser tidak bisa
// menambahkannya lintas-origin tanpa preflight CORS), ditambah cookie SameSite=Lax.
func csrf(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
		default:
			if r.Header.Get("X-Requested-With") == "" {
				writeErr(w, r, ErrCSRF)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		h.Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r)
	})
}

// clientIP: RemoteAddr sudah ditimpa trustedRealIP dari X-Real-IP (di belakang Caddy).
func clientIP(r *http.Request) *netip.Addr {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	a, err := netip.ParseAddr(host)
	if err != nil {
		return nil
	}
	return &a
}

// trustedRealIP: IP klien HANYA dari X-Real-IP, yang selalu ditimpa Caddy dengan {client_ip}
// (IP asli dari Cloudflare kalau lewat Cloudflare). Header lain (True-Client-IP, X-Forwarded-For)
// bisa dipalsukan pengirim dan dipakai untuk melewati rate limit, jadi diabaikan.
// Web/admin/API tidak terbuka ke internet selain lewat Caddy, jadi X-Real-IP selalu dari Caddy.
func trustedRealIP(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if v := strings.TrimSpace(r.Header.Get("X-Real-IP")); v != "" {
			if a, err := netip.ParseAddr(v); err == nil {
				r.RemoteAddr = net.JoinHostPort(a.String(), "0")
			}
		}
		next.ServeHTTP(w, r)
	})
}

// rateLimit: token bucket per IP (atau per akun) per grup. In-memory per instance.
// Bucket yang lama tidak dipakai dibuang, supaya banjir IP acak tidak menghabiskan memori.
type limiter struct {
	mu        sync.Mutex
	buckets   map[string]*bucket
	every     rate.Limit
	burst     int
	lastSweep time.Time
}

type bucket struct {
	lim  *rate.Limiter
	seen time.Time
}

func (l *limiter) get(key string) *rate.Limiter {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if now.Sub(l.lastSweep) > time.Minute {
		for k, b := range l.buckets {
			if now.Sub(b.seen) > 10*time.Minute {
				delete(l.buckets, k)
			}
		}
		l.lastSweep = now
	}
	b, ok := l.buckets[key]
	if !ok {
		b = &bucket{lim: rate.NewLimiter(l.every, l.burst)}
		l.buckets[key] = b
	}
	b.seen = now
	return b.lim
}

func rateLimit(name string, perMinute, burst int) func(http.Handler) http.Handler {
	return rateLimitBy(name, perMinute, burst, false)
}

// rateLimitUser: per akun pembeli (bukan per IP). Banyak pengguna seluler berbagi satu IP (CGNAT),
// jadi batas per IP bisa memblokir pembeli sungguhan saat ramai.
func rateLimitUser(name string, perMinute, burst int) func(http.Handler) http.Handler {
	return rateLimitBy(name, perMinute, burst, true)
}

func rateLimitBy(name string, perMinute, burst int, perUser bool) func(http.Handler) http.Handler {
	l := &limiter{buckets: map[string]*bucket{}, every: rate.Limit(float64(perMinute) / 60), burst: burst, lastSweep: time.Now()}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			key := name + "|" + r.RemoteAddr
			if ip := clientIP(r); ip != nil {
				key = name + "|" + ip.String()
			}
			if u, ok := UserFrom(r.Context()); perUser && ok {
				key = name + "|u|" + u.ID.String()
			}
			if !l.get(key).Allow() {
				w.Header().Set("Retry-After", "60")
				writeErr(w, r, ErrRateLimited)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func (s *Server) setCookie(w http.ResponseWriter, name, value, domain string, maxAge time.Duration) {
	http.SetCookie(w, &http.Cookie{
		Name: name, Value: value, Path: "/", Domain: domain,
		MaxAge: int(maxAge.Seconds()), HttpOnly: true, Secure: s.cfg.CookieSecure, SameSite: http.SameSiteLaxMode,
	})
}

func (s *Server) clearCookie(w http.ResponseWriter, name, domain string) {
	http.SetCookie(w, &http.Cookie{Name: name, Value: "", Path: "/", Domain: domain, MaxAge: -1,
		HttpOnly: true, Secure: s.cfg.CookieSecure, SameSite: http.SameSiteLaxMode})
}

// verifyOrRefresh memverifikasi access token di cookie; kalau kedaluwarsa dan ada refresh token,
// token diputar lewat Supabase dan cookie baru dipasang.
func (s *Server) verifyOrRefresh(w http.ResponseWriter, r *http.Request, atName, rtName, domain string) (*auth.Claims, error) {
	if c, err := r.Cookie(atName); err == nil {
		if claims, err := s.verifier.Verify(r.Context(), c.Value); err == nil {
			return claims, nil
		}
	}
	rt, err := r.Cookie(rtName)
	if err != nil {
		return nil, ErrUnauthorized
	}
	sess, err := s.supa.Refresh(r.Context(), rt.Value)
	if err != nil {
		s.clearCookie(w, atName, domain)
		s.clearCookie(w, rtName, domain)
		return nil, ErrSessionEnded
	}
	s.setCookie(w, atName, sess.AccessToken, domain, time.Duration(sess.ExpiresIn)*time.Second)
	if rtName == cookieAdminRefresh {
		s.setSessionCookie(w, rtName, sess.RefreshToken, domain, adminKeep(r))
	} else {
		s.setCookie(w, rtName, sess.RefreshToken, domain, 30*24*time.Hour)
	}
	return s.verifier.Verify(r.Context(), sess.AccessToken)
}

// requireUser: pembeli wajib login.
func (s *Server) requireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		claims, err := s.verifyOrRefresh(w, r, cookieAccess, cookieRefresh, s.cfg.CookieDomainWeb)
		if err != nil {
			writeErr(w, r, err)
			return
		}
		id, err := uuid.Parse(claims.Subject)
		if err != nil {
			writeErr(w, r, ErrUnauthorized)
			return
		}
		u, err := s.q.GetUserByAuthID(r.Context(), &id)
		if errors.Is(err, pgx.ErrNoRows) {
			writeErr(w, r, ErrUnauthorized)
			return
		} else if err != nil {
			writeErr(w, r, err)
			return
		}
		if u.Status != "aktif" {
			writeErr(w, r, NewError(http.StatusForbidden, "blocked", "Akunmu diblokir. Hubungi WhatsApp Frosmart 0838-7935-7540."))
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxUser, u)))
	})
}

// requireAdmin: cookie admin + sesi aktif (keluar otomatis setelah 8 jam tidak aktif).
func (s *Server) requireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		sidC, err := r.Cookie(cookieAdminSession)
		if err != nil {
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
			if err == nil && sess.RevokedAt == nil {
				_ = s.q.RevokeAdminSession(ctx, sid)
			}
			s.clearAdminCookies(w)
			writeErr(w, r, ErrSessionEnded)
			return
		}
		claims, err := s.verifyOrRefresh(w, r, cookieAdminAccess, cookieAdminRefresh, s.cfg.CookieDomainAdmin)
		if err != nil {
			writeErr(w, r, err)
			return
		}
		authID, _ := uuid.Parse(claims.Subject)
		a, err := s.q.GetAdminByAuthID(ctx, &authID)
		if err != nil || a.ID != sess.AdminID || a.Status != "aktif" {
			s.clearAdminCookies(w)
			writeErr(w, r, ErrUnauthorized)
			return
		}
		_ = s.q.TouchAdminSession(ctx, sid)
		ctx = context.WithValue(ctx, ctxAdmin, a)
		ctx = context.WithValue(ctx, ctxAdminSession, sid)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (s *Server) clearAdminCookies(w http.ResponseWriter) {
	for _, n := range []string{cookieAdminAccess, cookieAdminRefresh, cookieAdminSession, cookieAdminKeep} {
		s.clearCookie(w, n, s.cfg.CookieDomainAdmin)
	}
}

// requirePerm: cek izin peran di API (bukan hanya menyembunyikan menu). 403 kalau tidak boleh.
func requirePerm(p domain.Permission) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			a, ok := AdminFrom(r.Context())
			if !ok || !domain.Role(a.Role).Can(p) {
				writeErr(w, r, ErrForbidden)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func isAdminPath(r *http.Request) bool { return strings.HasPrefix(r.URL.Path, "/api/v1/admin/") }
