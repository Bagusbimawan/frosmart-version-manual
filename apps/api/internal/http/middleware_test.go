package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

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
