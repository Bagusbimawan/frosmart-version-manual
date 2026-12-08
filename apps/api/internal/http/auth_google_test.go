package httpapi

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/config"
	"github.com/frosmart/frosmart-manual/apps/api/internal/db"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
)

func TestSealCookie(t *testing.T) {
	s := &Server{cfg: config.Config{AuthJWTSecret: strings.Repeat("k", 40)}}
	v := s.sealCookie(googleState{State: "abc", Next: "/x"})
	r := httptest.NewRequest("GET", "/", nil)
	r.AddCookie(&http.Cookie{Name: "c", Value: v})
	var got googleState
	if !s.openCookie(r, "c", &got) || got.State != "abc" || got.Next != "/x" {
		t.Fatalf("cookie bertanda tangan harus terbaca: %+v", got)
	}
	r2 := httptest.NewRequest("GET", "/", nil)
	r2.AddCookie(&http.Cookie{Name: "c", Value: "eyJzIjoieCJ9." + strings.Split(v, ".")[1]})
	if s.openCookie(r2, "c", &got) {
		t.Fatal("cookie yang diubah harus ditolak")
	}
	for in, want := range map[string]string{"/checkout": "/checkout", "//evil.com": "/", "https://evil.com": "/", "/\\evil": "/", "": "/"} {
		if got := safeNextPath(in); got != want {
			t.Errorf("safeNextPath(%q) = %q, mau %q", in, got, want)
		}
	}
}

// Server Google tiruan: setiap code mengembalikan id_token untuk sub/email yang didaftarkan tes.
type fakeGoogle struct {
	clientID string
	codes    map[string]googleClaims
}

func (f *fakeGoogle) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	_ = r.ParseForm()
	c, found := f.codes[r.Form.Get("code")]
	if !found || r.Form.Get("client_id") != f.clientID || r.Form.Get("code_verifier") == "" {
		http.Error(w, `{"error":"invalid_grant"}`, http.StatusBadRequest)
		return
	}
	c.Nonce = r.Form.Get("code") // tes menaruh nonce = code
	b, _ := json.Marshal(c)
	tok := "eyJhbGciOiJSUzI1NiJ9." + base64.RawURLEncoding.EncodeToString(b) + ".sig"
	_ = json.NewEncoder(w).Encode(map[string]string{"id_token": tok, "access_token": "x"})
}

func cookieOf(res *http.Response, name string) *http.Cookie {
	for _, c := range res.Cookies() {
		if c.Name == name && c.MaxAge >= 0 && c.Value != "" {
			return c
		}
	}
	return nil
}

func TestGoogleLoginFlow(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL belum diatur")
	}
	if err := db.Migrate(dsn); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	pool, err := db.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	secret := strings.Repeat("s", 40)
	idp, err := auth.NewLocal(store.New(pool), secret, nil)
	if err != nil {
		t.Fatal(err)
	}
	cfg := config.Config{AuthJWTSecret: secret, GoogleClientID: "cid", GoogleClientSecret: "csecret", WebOrigin: "https://frosmart.test"}
	s := New(Deps{Config: cfg, Pool: pool, Auth: idp, Verifier: idp.Verifier()})

	fg := &fakeGoogle{clientID: "cid", codes: map[string]googleClaims{}}
	ts := httptest.NewServer(fg)
	defer ts.Close()
	old := googleTokenURL
	googleTokenURL = ts.URL
	defer func() { googleTokenURL = old }()

	n := rand.IntN(1e8)
	callback := func(sub, email, next string) *http.Response {
		code := fmt.Sprintf("code-%s-%d", sub, rand.IntN(1e9))
		fg.codes[code] = googleClaims{Iss: "https://accounts.google.com", Aud: "cid", Exp: time.Now().Add(time.Hour).Unix(),
			Sub: sub, Email: email, EmailVerified: json.RawMessage("true"), Name: "Uji Google"}
		st := googleState{State: "st", Verifier: "ver", Nonce: code, Next: next, Exp: time.Now().Add(time.Minute).Unix()}
		r := httptest.NewRequest("GET", "/api/v1/auth/google/callback?state=st&code="+url.QueryEscape(code), nil)
		r.AddCookie(&http.Cookie{Name: cookieGoogleState, Value: s.sealCookie(st)})
		w := httptest.NewRecorder()
		s.googleCallback(w, r)
		return w.Result()
	}
	post := func(h http.HandlerFunc, pending *http.Cookie, body any) (*http.Response, map[string]any) {
		b, _ := json.Marshal(body)
		r := httptest.NewRequest("POST", "/", strings.NewReader(string(b)))
		r.Header.Set("Content-Type", "application/json")
		r.AddCookie(pending)
		w := httptest.NewRecorder()
		h(w, r)
		var out map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &out)
		return w.Result(), out
	}

	// State salah → kembali ke /masuk dengan kode error.
	r := httptest.NewRequest("GET", "/cb?state=lain&code=x", nil)
	r.AddCookie(&http.Cookie{Name: cookieGoogleState, Value: s.sealCookie(googleState{State: "st", Exp: time.Now().Add(time.Minute).Unix()})})
	w := httptest.NewRecorder()
	s.googleCallback(w, r)
	if loc := w.Result().Header.Get("Location"); !strings.Contains(loc, "google=kedaluwarsa") {
		t.Fatalf("state salah harus ditolak, dapat %q", loc)
	}

	// 1) Akun baru: callback → /masuk/google, lalu lengkapi nomor WA.
	sub, email, phone := fmt.Sprintf("g%d", n), fmt.Sprintf("baru%d@gmail.test", n), fmt.Sprintf("62856%08d", n)
	res := callback(sub, email, "/checkout")
	if loc := res.Header.Get("Location"); loc != "/masuk/google?next=%2Fcheckout" {
		t.Fatalf("akun baru harus ke /masuk/google, dapat %q", loc)
	}
	pend := cookieOf(res, cookieGooglePending)
	if pend == nil {
		t.Fatal("cookie pending tidak dipasang")
	}
	if res, out := post(s.googleComplete, pend, map[string]any{"name": "Uji Google", "phone": phone, "agree": false}); res.StatusCode != 422 {
		t.Fatalf("tanpa setuju harus 422, dapat %d %v", res.StatusCode, out)
	}
	res2, out := post(s.googleComplete, pend, map[string]any{"name": "Uji Google", "phone": phone, "agree": true})
	if res2.StatusCode != 200 || out["next"] != "/checkout" || cookieOf(res2, cookieAccess) == nil {
		t.Fatalf("lengkapi akun gagal: %d %v", res2.StatusCode, out)
	}
	u, err := s.q.GetUserByPhone(ctx, phone)
	if err != nil || u.Email == nil || *u.Email != email {
		t.Fatalf("data pembeli harus tersimpan dengan email Google: %+v %v", u, err)
	}

	// 2) Masuk lagi dengan Google yang sama → langsung masuk.
	res = callback(sub, email, "/pesanan")
	if res.Header.Get("Location") != "/pesanan" || cookieOf(res, cookieAccess) == nil {
		t.Fatalf("login ulang harus langsung masuk, dapat %q", res.Header.Get("Location"))
	}

	// 3) Nomor WA sudah dipakai → 409 phone_registered, lalu tautkan dengan kata sandi.
	sub2, email2 := fmt.Sprintf("h%d", n), fmt.Sprintf("lain%d@gmail.test", n)
	phone2 := fmt.Sprintf("62857%08d", n)
	au, err := idp.CreateUser(ctx, "", phone2, "sandi-lama-123", nil)
	if err != nil {
		t.Fatal(err)
	}
	aid := mustUUID(t, au.ID)
	if _, err := s.q.CreateUser(ctx, store.CreateUserParams{AuthUserID: &aid, Name: "Lama", Phone: phone2}); err != nil {
		t.Fatal(err)
	}
	pend = cookieOf(callback(sub2, email2, "/"), cookieGooglePending)
	if res, out := post(s.googleComplete, pend, map[string]any{"name": "X Y", "phone": phone2, "agree": true}); res.StatusCode != 409 {
		t.Fatalf("nomor terpakai harus 409, dapat %d %v", res.StatusCode, out)
	}
	if res, _ := post(s.googleLink, pend, map[string]any{"phone": phone2, "password": "salah-sandi"}); res.StatusCode != 422 {
		t.Fatalf("sandi salah harus 422, dapat %d", res.StatusCode)
	}
	if res, out := post(s.googleLink, pend, map[string]any{"phone": phone2, "password": "sandi-lama-123"}); res.StatusCode != 200 {
		t.Fatalf("tautkan lewat nomor gagal: %d %v", res.StatusCode, out)
	}
	if res = callback(sub2, email2, "/"); res.Header.Get("Location") != "/" || cookieOf(res, cookieAccess) == nil {
		t.Fatal("setelah ditautkan, Google harus langsung masuk ke akun lama")
	}

	// 4) Email Google sama dengan akun lama → mode link (wajib kata sandi, tidak bisa buat akun baru).
	email3, phone3 := fmt.Sprintf("punya%d@gmail.test", n), fmt.Sprintf("62858%08d", n)
	au3, err := idp.CreateUser(ctx, email3, phone3, "sandi-email-123", nil)
	if err != nil {
		t.Fatal(err)
	}
	aid3 := mustUUID(t, au3.ID)
	if _, err := s.q.CreateUser(ctx, store.CreateUserParams{AuthUserID: &aid3, Name: "Punya Email", Phone: phone3, Email: &email3}); err != nil {
		t.Fatal(err)
	}
	pend = cookieOf(callback(fmt.Sprintf("i%d", n), email3, "/"), cookieGooglePending)
	if res, _ := post(s.googleComplete, pend, map[string]any{"name": "X Y", "phone": fmt.Sprintf("62859%08d", n), "agree": true}); res.StatusCode != 409 {
		t.Fatalf("email terdaftar tidak boleh membuat akun baru, dapat %d", res.StatusCode)
	}
	if res, out := post(s.googleLink, pend, map[string]any{"password": "sandi-email-123"}); res.StatusCode != 200 {
		t.Fatalf("tautkan lewat email gagal: %d %v", res.StatusCode, out)
	}
}

func mustUUID(t *testing.T, s string) uuid.UUID {
	t.Helper()
	id, err := uuid.Parse(s)
	if err != nil {
		t.Fatal(err)
	}
	return id
}
