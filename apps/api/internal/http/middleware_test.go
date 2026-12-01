package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
)

func TestRequirePerm(t *testing.T) {
	h := requirePerm(domain.PermVerifyPayment)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	for role, want := range map[string]int{"owner": 204, "ops": 204, "catalog": 403} {
		r := httptest.NewRequest("POST", "/api/v1/admin/payment-proofs/x/accept", nil)
		r = r.WithContext(context.WithValue(r.Context(), ctxAdmin, store.Admin{Role: role}))
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Errorf("%s: %d, mau %d", role, w.Code, want)
		}
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("GET", "/", nil))
	if w.Code != 403 {
		t.Errorf("tanpa admin: %d", w.Code)
	}
}

func TestCSRF(t *testing.T) {
	h := csrf(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	cases := []struct {
		method, xrw string
		want        int
	}{{"GET", "", 204}, {"POST", "", 403}, {"POST", "fetch", 204}, {"DELETE", "", 403}}
	for _, c := range cases {
		r := httptest.NewRequest(c.method, "/", nil)
		if c.xrw != "" {
			r.Header.Set("X-Requested-With", c.xrw)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != c.want {
			t.Errorf("%s xrw=%q: %d, mau %d", c.method, c.xrw, w.Code, c.want)
		}
	}
}

func TestRequirePermPerRole(t *testing.T) {
	h := requirePerm(domain.PermVerifyPayment)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(200) }))
	for role, want := range map[string]int{"owner": 200, "ops": 200, "catalog": 403} {
		r := httptest.NewRequest(http.MethodGet, "/api/v1/admin/payment-proofs", nil)
		r = r.WithContext(context.WithValue(r.Context(), ctxAdmin, store.Admin{Role: role}))
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Errorf("%s: %d, mau %d", role, w.Code, want)
		}
	}
	// Tanpa admin di context → 403.
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/", nil))
	if w.Code != 403 {
		t.Errorf("tanpa admin: %d", w.Code)
	}
}

// Header IP palsu tidak boleh dipakai melewati rate limit; hanya X-Real-IP dari Caddy yang dipercaya.
func TestTrustedRealIPIgnoresSpoofedHeaders(t *testing.T) {
	h := trustedRealIP(rateLimit("tes-ip", 60, 2)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) })))
	codes := []int{}
	for i := range 4 {
		req := httptest.NewRequest("POST", "/", nil)
		req.RemoteAddr = "127.0.0.1:5000"
		req.Header.Set("X-Real-IP", "203.0.113.7")
		req.Header.Set("True-Client-IP", fmt.Sprintf("198.51.100.%d", i))
		req.Header.Set("X-Forwarded-For", fmt.Sprintf("198.51.100.%d", i))
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		codes = append(codes, rec.Code)
	}
	if codes[2] != http.StatusTooManyRequests || codes[3] != http.StatusTooManyRequests {
		t.Fatalf("header palsu melewati rate limit: %v", codes)
	}
	req := httptest.NewRequest("POST", "/", nil)
	req.Header.Set("X-Real-IP", "203.0.113.8") // IP lain → bucket sendiri
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 204 {
		t.Fatalf("IP lain ikut terblokir: %d", rec.Code)
	}
}

func TestLimiterEvictsIdleBuckets(t *testing.T) {
	l := &limiter{buckets: map[string]*bucket{}, every: 1, burst: 1, lastSweep: time.Now()}
	for i := range 1000 {
		l.get(fmt.Sprint(i))
	}
	for _, b := range l.buckets {
		b.seen = time.Now().Add(-11 * time.Minute)
	}
	l.lastSweep = time.Now().Add(-2 * time.Minute)
	l.get("baru")
	if len(l.buckets) != 1 {
		t.Fatalf("bucket menganggur tidak dibuang: %d", len(l.buckets))
	}
}
