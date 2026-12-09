package httpapi

// Portal penjual (dapur mitra) di web pembeli: /penjual. Login & cookie sendiri (fmk_*),
// semua data dibatasi ke dapur milik akun (kitchen_members.kitchen_id) — cegah IDOR.
// Perubahan produk dari dapur masuk ke product_submissions dan baru tayang setelah disetujui admin.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	cookieKitchenAccess         = "fmk_at"
	cookieKitchenRefresh        = "fmk_rt"
	kitchenRefreshTTL           = 30 * 24 * time.Hour
	ctxKitchen           ctxKey = 100
)

func KitchenMemberFrom(ctx context.Context) (store.KitchenMember, bool) {
	m, ok := ctx.Value(ctxKitchen).(store.KitchenMember)
	return m, ok
}

func kmember(r *http.Request) store.KitchenMember {
	m, _ := KitchenMemberFrom(r.Context())
	return m
}

// noRows404: data tidak ada / bukan milik dapur ini → 404 (bukan 500).
func noRows404(err error) error {
	if err == nil || errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

// errKitchenStatus: akun belum diaktifkan (undangan) atau dinonaktifkan admin.
func errKitchenStatus(status string) error {
	if status == "diundang" {
		return NewError(http.StatusForbidden, "not_activated", "Akun dapur belum diaktifkan. Buka tautan aktivasi yang dikirim admin Frosmart lewat WhatsApp.")
	}
	return NewError(http.StatusForbidden, "inactive", "Akun penjual ini dinonaktifkan. Hubungi admin Frosmart.")
}

var errKitchenMustChange = NewError(http.StatusForbidden, "password_change_required", "Ganti kata sandi sementara dulu sebelum memakai portal penjual.")

// requireKitchen: cookie penjual + akun aktif. Selama sandi masih sementara, hanya /kitchen/me,
// ganti sandi, dan keluar yang boleh.
func (s *Server) requireKitchen(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		claims, err := s.verifyOrRefresh(w, r, cookieKitchenAccess, cookieKitchenRefresh, s.cfg.CookieDomainWeb)
		if err != nil {
			writeErr(w, r, err)
			return
		}
		id, err := uuid.Parse(claims.Subject)
		if err != nil {
			writeErr(w, r, ErrUnauthorized)
			return
		}
		m, err := s.q.GetKitchenMemberByAuthID(r.Context(), id)
		if errors.Is(err, pgx.ErrNoRows) {
			s.clearKitchenCookies(w)
			writeErr(w, r, ErrUnauthorized)
			return
		} else if err != nil {
			writeErr(w, r, err)
			return
		}
		if m.Status != "aktif" {
			s.clearKitchenCookies(w)
			writeErr(w, r, errKitchenStatus(m.Status))
			return
		}
		if m.MustChangePassword {
			p := r.URL.Path
			if !(p == "/api/v1/kitchen/me" && r.Method == http.MethodGet) && p != "/api/v1/kitchen/auth/password" {
				writeErr(w, r, errKitchenMustChange)
				return
			}
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKitchen, m)))
	})
}

func (s *Server) setKitchenCookies(w http.ResponseWriter, sess auth.Session) {
	d := s.cfg.CookieDomainWeb
	s.setCookie(w, cookieKitchenAccess, sess.AccessToken, d, time.Duration(sess.ExpiresIn)*time.Second)
	s.setCookie(w, cookieKitchenRefresh, sess.RefreshToken, d, kitchenRefreshTTL)
}

func (s *Server) clearKitchenCookies(w http.ResponseWriter) {
	s.clearCookie(w, cookieKitchenAccess, s.cfg.CookieDomainWeb)
	s.clearCookie(w, cookieKitchenRefresh, s.cfg.CookieDomainWeb)
}

/* ---------- Auth penjual ---------- */

var errKitchenWrongLogin = NewError(http.StatusUnauthorized, "wrong_credentials", "Nomor/email atau kata sandi salah.")

// splitIdentifier: email kalau ada "@", selain itu nomor WhatsApp.
func splitIdentifier(id string) (email, phone string, ok bool) {
	id = strings.TrimSpace(id)
	if strings.Contains(id, "@") {
		e, okE := domain.NormalizeEmail(id)
		return e, "", okE
	}
	p, okP := domain.NormalizePhone(id)
	return "", p, okP
}

// POST /kitchen/auth/login {identifier, password} — kunci 15 menit setelah 5 kali salah.
func (s *Server) kitchenLogin(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in struct {
		Identifier string `json:"identifier"`
		Password   string `json:"password"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	email, phone, okID := splitIdentifier(in.Identifier)
	if !okID || in.Password == "" {
		writeErr(w, r, errKitchenWrongLogin)
		return
	}
	var acct store.AuthAccount
	var err error
	if email != "" {
		acct, err = s.q.GetAuthAccountByEmail(ctx, &email)
	} else {
		acct, err = s.q.GetAuthAccountByPhone(ctx, &phone)
	}
	if err != nil {
		writeErr(w, r, errKitchenWrongLogin)
		return
	}
	m, err := s.q.GetKitchenMemberByAuthID(ctx, acct.ID)
	if err != nil {
		writeErr(w, r, errKitchenWrongLogin)
		return
	}
	if m.LockedUntil != nil && m.LockedUntil.After(time.Now()) {
		e := NewError(http.StatusLocked, "locked", "Terlalu banyak percobaan. Akun dikunci sampai pukul "+lockText(*m.LockedUntil)+" WIB.")
		writeJSON(w, http.StatusLocked, map[string]any{"error": e, "locked_until_text": lockText(*m.LockedUntil)})
		return
	}
	if m.Status != "aktif" {
		writeErr(w, r, errKitchenStatus(m.Status))
		return
	}
	sess, err := s.idp.SignInPassword(ctx, email, phone, in.Password)
	if errors.Is(err, auth.ErrInvalidCredentials) {
		attempts := m.FailedAttempts + 1
		var lock *time.Time
		if int(attempts) >= s.cfg.AdminMaxAttempts {
			t := time.Now().Add(s.cfg.AdminLockFor)
			lock, attempts = &t, 0
		}
		_ = s.q.SetKitchenMemberLogin(ctx, store.SetKitchenMemberLoginParams{ID: m.ID, FailedAttempts: attempts, LockedUntil: lock, Success: false})
		if lock != nil {
			e := NewError(http.StatusLocked, "locked", "Terlalu banyak percobaan. Akun dikunci sampai pukul "+lockText(*lock)+" WIB.")
			writeJSON(w, http.StatusLocked, map[string]any{"error": e, "locked_until_text": lockText(*lock)})
			return
		}
		rem := s.cfg.AdminMaxAttempts - int(attempts)
		e := NewError(http.StatusUnauthorized, "wrong_credentials", fmt.Sprintf("Nomor/email atau kata sandi salah. Sisa %d percobaan.", rem))
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": e, "remaining": rem})
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	_ = s.q.SetKitchenMemberLogin(ctx, store.SetKitchenMemberLoginParams{ID: m.ID, FailedAttempts: 0, LockedUntil: nil, Success: true})
	_ = s.q.SetKitchenMemberUA(ctx, store.SetKitchenMemberUAParams{ID: m.ID, LastLoginUa: uaLabel(r.UserAgent())})
	s.setKitchenCookies(w, sess)
	ok(w, map[string]any{"name": m.Name, "must_change_password": m.MustChangePassword})
}

// POST /kitchen/auth/refresh — dipanggil middleware web sebelum render halaman /penjual.
func (s *Server) kitchenRefresh(w http.ResponseWriter, r *http.Request) {
	c, err := r.Cookie(cookieKitchenRefresh)
	if err != nil {
		writeErr(w, r, ErrUnauthorized)
		return
	}
	sess, err := s.idp.Refresh(r.Context(), c.Value)
	if err != nil {
		s.clearKitchenCookies(w)
		writeErr(w, r, ErrSessionEnded)
		return
	}
	s.setKitchenCookies(w, sess)
	ok(w, map[string]any{"ok": true, "expires_in": sess.ExpiresIn})
}

// POST /kitchen/auth/logout
func (s *Server) kitchenLogout(w http.ResponseWriter, r *http.Request) {
	var at, rt string
	if c, err := r.Cookie(cookieKitchenAccess); err == nil {
		at = c.Value
	}
	if c, err := r.Cookie(cookieKitchenRefresh); err == nil {
		rt = c.Value
	}
	_ = s.idp.SignOut(r.Context(), at, rt)
	s.clearKitchenCookies(w)
	ok(w, map[string]any{"ok": true})
}

// POST /kitchen/auth/password {current, new} — wajib setelah login pertama dengan sandi sementara.
// Semua sesi lama dicabut, lalu sesi baru dipasang.
func (s *Server) kitchenChangePassword(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	var in struct {
		Current string `json:"current"`
		New     string `json:"new"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if utf8.RuneCountInString(in.New) < 8 {
		writeErr(w, r, Validation(map[string]string{"new": "Kata sandi baru minimal 8 karakter."}))
		return
	}
	if in.New == in.Current {
		writeErr(w, r, Validation(map[string]string{"new": "Pakai kata sandi yang berbeda dari sandi sementara."}))
		return
	}
	acct, err := s.q.GetAuthAccount(ctx, m.AuthUserID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	email, phone := deref(acct.Email), deref(acct.Phone)
	if email != "" {
		phone = ""
	}
	if _, err := s.idp.SignInPassword(ctx, email, phone, in.Current); err != nil {
		writeErr(w, r, Validation(map[string]string{"current": "Kata sandi lama salah."}))
		return
	}
	if err := s.idp.UpdatePassword(ctx, m.AuthUserID.String(), in.New); err != nil {
		writeErr(w, r, err)
		return
	}
	_ = s.idp.RevokeAll(ctx, m.AuthUserID.String())
	_ = s.q.SetKitchenMemberMustChange(ctx, store.SetKitchenMemberMustChangeParams{ID: m.ID, MustChangePassword: false})
	sess, err := s.idp.SignInPassword(ctx, email, phone, in.New)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.setKitchenCookies(w, sess)
	ok(w, map[string]any{"ok": true})
}

/* ---------- Beranda & profil ---------- */

var weekdayID = []string{"", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"}

// GET /kitchen/me
func (s *Server) kitchenMe(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	k, err := s.q.KitchenPortalInfo(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	member := map[string]any{"id": m.ID, "name": m.Name, "phone": m.Phone, "email": m.Email, "must_change_password": m.MustChangePassword,
		"last_login_at": m.LastLoginAt, "last_login_ua": m.LastLoginUa}
	kitchen := map[string]any{"id": k.ID, "name": k.Name, "slug": k.Slug, "status": k.Status, "city": k.City, "pic_name": k.PicName, "pic_phone": k.PicPhone,
		"pickup_address": k.PickupAddress, "image": s.img(k.Image), "payout_bank": k.PayoutBank, "payout_account_no": maskAccount(k.PayoutAccountNo),
		"payout_account_name": k.PayoutAccountName, "story": k.Story, "since": k.Since, "pirt_no": k.PirtNo, "halal_no": k.HalalNo,
		"accepting_orders": k.AcceptingOrders, "closed_from": k.ClosedFrom, "closed_until": k.ClosedUntil, "closed_reason": k.ClosedReason,
		"low_stock_threshold": k.LowStockThreshold, "notify_prefs": service.ParseKitchenPrefs(k.NotifyPrefs).Resolved(),
		"pending_story": k.PendingStory, "pending_image": s.img(k.PendingImage), "profile_submitted_at": k.ProfileSubmittedAt,
		"profile_reject_reason": k.ProfileRejectReason}
	if m.MustChangePassword {
		ok(w, map[string]any{"member": member, "kitchen": kitchen})
		return
	}
	sched, err := s.q.KitchenPickupSchedule(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	days := make([]map[string]any, len(sched))
	for i, d := range sched {
		days[i] = map[string]any{"weekday": d.Weekday, "day": weekdayID[d.Weekday], "time": strings.Replace(trimSeconds(d.PickupAt), ":", ".", 1)}
	}
	sum, err := s.q.KitchenSummary(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	counts, err := s.q.KitchenTabCounts(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	dash, err := s.q.KitchenDashboard(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	// Badge sidebar: pesanan masuk (perlu dikemas + pre-order), produk (menunggu/ditolak), komplain perlu tanggapan.
	badges := map[string]int32{"orders": counts.Kemas + counts.Preorder, "products": dash.PendingSubmissions + dash.RejectedRecent, "complaints": dash.ComplaintsNeedReply}
	ok(w, map[string]any{"member": member, "kitchen": kitchen, "pickup_days": days, "summary": sum, "badges": badges})
}

func trimSeconds(t string) string {
	if len(t) >= 5 {
		return t[:5]
	}
	return t
}

// maskAccount: nomor rekening hanya 4 digit terakhir di portal.
func maskAccount(p *string) *string {
	if p == nil {
		return nil
	}
	v := strings.TrimSpace(*p)
	if len(v) > 4 {
		v = "•••• " + v[len(v)-4:]
	}
	return &v
}

/* ---------- Produk ---------- */

type kitchenImage struct {
	UploadID uuid.UUID `json:"upload_id"`
	URL      string    `json:"url"`
}

// GET /kitchen/products
func (s *Server) kitchenProducts(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	rows, err := s.q.KitchenProducts(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type item struct {
		store.KitchenProductsRow
		Image string `json:"image"`
	}
	items := make([]item, len(rows))
	for i, p := range rows {
		items[i] = item{KitchenProductsRow: p, Image: s.img(p.Image)}
	}
	subs, err := s.q.KitchenNewSubmissions(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type newSub struct {
		ID           uuid.UUID  `json:"id"`
		Name         string     `json:"name"`
		Price        int64      `json:"price"`
		DistPrice    *int64     `json:"distributor_price"`
		NetWeight    string     `json:"net_weight"`
		StorageTemp  string     `json:"storage_temp"`
		Image        string     `json:"image"`
		Status       string     `json:"status"`
		RejectReason *string    `json:"reject_reason"`
		CreatedAt    time.Time  `json:"created_at"`
		ReviewedAt   *time.Time `json:"reviewed_at"`
	}
	news := make([]newSub, 0, len(subs))
	for _, sb := range subs {
		var p productReq
		_ = json.Unmarshal(sb.Payload, &p)
		img := ""
		if len(p.ImageUploadIDs) > 0 {
			img = s.uploadImageURL(ctx, p.ImageUploadIDs[0])
		}
		news = append(news, newSub{ID: sb.ID, Name: p.Name, Price: p.Price, DistPrice: p.DistributorPrice, NetWeight: p.NetWeight, StorageTemp: p.StorageTemp, Image: img, Status: sb.Status, RejectReason: sb.RejectReason, CreatedAt: sb.CreatedAt, ReviewedAt: sb.ReviewedAt})
	}
	cats, err := s.q.ListCategoriesAdmin(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"items": items, "new_submissions": news, "categories": cats})
}

func (s *Server) uploadImageURL(ctx context.Context, id uuid.UUID) string {
	rows, err := s.q.UploadImageKeys(ctx, []uuid.UUID{id})
	if err != nil || len(rows) == 0 {
		return ""
	}
	return s.img(rows[0].Image)
}

func (s *Server) imagesFor(ctx context.Context, ids []uuid.UUID) []kitchenImage {
	out := make([]kitchenImage, 0, len(ids))
	if len(ids) == 0 {
		return out
	}
	rows, err := s.q.UploadImageKeys(ctx, ids)
	if err != nil {
		return out
	}
	m := map[uuid.UUID]string{}
	for _, r := range rows {
		m[r.ID] = r.Image
	}
	for _, id := range ids {
		if k, ok := m[id]; ok {
			out = append(out, kitchenImage{UploadID: id, URL: s.img(k)})
		}
	}
	return out
}

// GET /kitchen/products/{id} — data produk tayang + pengajuan yang sedang menunggu (kalau ada) untuk form.
func (s *Server) kitchenProduct(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	p, err := s.q.KitchenGetProduct(ctx, store.KitchenGetProductParams{ID: id, KitchenID: m.KitchenID})
	if err != nil {
		writeErr(w, r, noRows404(err))
		return
	}
	imgs, err := s.q.AdminProductImages(ctx, id)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	images := make([]kitchenImage, len(imgs))
	for i, im := range imgs {
		images[i] = kitchenImage{UploadID: im.UploadID, URL: s.img(im.Image)}
	}
	res := map[string]any{"product": p, "images": images, "pending": nil}
	if sb, err := s.q.PendingSubmissionFor(ctx, &id); err == nil {
		var pl productReq
		_ = json.Unmarshal(sb.Payload, &pl)
		res["pending"] = map[string]any{"id": sb.ID, "created_at": sb.CreatedAt, "payload": pl, "images": s.imagesFor(ctx, pl.ImageUploadIDs)}
	}
	ok(w, res)
}

// GET /kitchen/submissions/{id} — pengajuan produk baru (untuk diubah selagi menunggu / diajukan ulang setelah ditolak).
func (s *Server) kitchenSubmission(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	sb, err := s.q.GetKitchenSubmission(ctx, store.GetKitchenSubmissionParams{ID: id, KitchenID: m.KitchenID})
	if err != nil {
		writeErr(w, r, noRows404(err))
		return
	}
	var pl productReq
	_ = json.Unmarshal(sb.Payload, &pl)
	ok(w, map[string]any{"id": sb.ID, "status": sb.Status, "reject_reason": sb.RejectReason, "product_id": sb.ProductID, "created_at": sb.CreatedAt,
		"payload": pl, "images": s.imagesFor(ctx, pl.ImageUploadIDs)})
}

// validateKitchenProduct: aturan sama dengan form admin + foto harus milik dapur ini.
func (s *Server) validateKitchenProduct(ctx context.Context, m store.KitchenMember, in *productReq) error {
	in.KitchenID = m.KitchenID
	if in.Status != "tayang" {
		in.Status = "draf"
	}
	fe := validateProduct(in)
	// Harga jual ditentukan admin saat menyetujui (Penjual-AjukanProduk.jpg); dapur cukup mengisi harga distributor.
	if in.Price == 0 {
		delete(fe, "price")
		if fe["distributor_price"] == "Harga distributor tidak boleh melebihi harga jual." {
			delete(fe, "distributor_price")
		}
	}
	if in.DistributorPrice == nil && fe["distributor_price"] == "" {
		fe["distributor_price"] = "Isi harga distributor (harga jual dapur ke Frosmart)."
	}
	for _, up := range in.ImageUploadIDs {
		owned, err := s.q.UploadOwnedByKitchen(ctx, store.UploadOwnedByKitchenParams{UploadID: up, KitchenID: m.KitchenID})
		if err != nil {
			return err
		}
		if !owned {
			fe["images"] = "Foto belum selesai terunggah. Unggah ulang."
			break
		}
	}
	if len(fe) > 0 {
		return Validation(fe)
	}
	return nil
}

// POST /kitchen/products — ajukan produk baru. PUT /kitchen/submissions/{id} — ubah pengajuan produk baru yang masih menunggu
// (atau ajukan ulang yang ditolak: dibuat pengajuan baru).
func (s *Server) kitchenSubmitNew(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	var in productReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if err := s.validateKitchenProduct(ctx, m, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	payload, _ := json.Marshal(in)
	if sid := chi.URLParam(r, "id"); sid != "" {
		id, err := uuid.Parse(sid)
		if err != nil {
			writeErr(w, r, ErrNotFound)
			return
		}
		sb, err := s.q.GetKitchenSubmission(ctx, store.GetKitchenSubmissionParams{ID: id, KitchenID: m.KitchenID})
		if err != nil {
			writeErr(w, r, noRows404(err))
			return
		}
		if sb.Status == "menunggu" && sb.ProductID == nil {
			if _, err := s.q.UpdatePendingSubmission(ctx, store.UpdatePendingSubmissionParams{ID: id, KitchenID: m.KitchenID, Payload: payload, SubmittedBy: m.ID}); err != nil {
				writeErr(w, r, err)
				return
			}
			ok(w, map[string]any{"id": id, "status": "menunggu"})
			return
		}
	}
	id, err := s.q.CreateProductSubmission(ctx, store.CreateProductSubmissionParams{KitchenID: m.KitchenID, Payload: payload, SubmittedBy: m.ID})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if sid := chi.URLParam(r, "id"); sid != "" {
		if old, err := uuid.Parse(sid); err == nil {
			_ = s.q.SupersedeRejectedSubmission(ctx, store.SupersedeRejectedSubmissionParams{ID: old, KitchenID: m.KitchenID})
		}
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "status": "menunggu"})
}

// PUT /kitchen/products/{id} — ajukan perubahan produk yang sudah ada. Pengajuan yang masih menunggu ditimpa.
func (s *Server) kitchenSubmitChange(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	pid, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	cur, err := s.q.KitchenGetProduct(ctx, store.KitchenGetProductParams{ID: pid, KitchenID: m.KitchenID})
	if err != nil {
		writeErr(w, r, noRows404(err))
		return
	}
	if cur.Status == "arsip" {
		writeErr(w, r, NewError(http.StatusConflict, "archived", "Produk ini sudah diarsipkan admin."))
		return
	}
	var in productReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	in.Stock = cur.Stock // stok & pre-order diubah langsung lewat daftar produk, bukan lewat pengajuan
	if in.Price == 0 {
		in.Price = cur.Price // harga jual tetap; admin bisa mengubahnya saat menyetujui
	}
	in.Preorder = nil
	if err := s.validateKitchenProduct(ctx, m, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	payload, _ := json.Marshal(in)
	base := cur.Version
	if sb, err := s.q.PendingSubmissionFor(ctx, &pid); err == nil {
		if _, err := s.q.UpdatePendingSubmission(ctx, store.UpdatePendingSubmissionParams{ID: sb.ID, KitchenID: m.KitchenID, Payload: payload, BaseVersion: &base, SubmittedBy: m.ID}); err != nil {
			writeErr(w, r, err)
			return
		}
		ok(w, map[string]any{"id": sb.ID, "status": "menunggu"})
		return
	}
	id, err := s.q.CreateProductSubmission(ctx, store.CreateProductSubmissionParams{KitchenID: m.KitchenID, ProductID: &pid, BaseVersion: &base, Payload: payload, SubmittedBy: m.ID})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "status": "menunggu"})
}

// DELETE /kitchen/submissions/{id} — batalkan pengajuan yang masih menunggu.
func (s *Server) kitchenCancelSubmission(w http.ResponseWriter, r *http.Request) {
	m := kmember(r)
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	n, err := s.q.CancelKitchenSubmission(r.Context(), store.CancelKitchenSubmissionParams{ID: id, KitchenID: m.KitchenID})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if n == 0 {
		writeErr(w, r, NewError(http.StatusConflict, "not_pending", "Pengajuan ini sudah diproses admin."))
		return
	}
	ok(w, map[string]any{"ok": true})
}

// PATCH /kitchen/products/{id}/visible {visible} — berhenti jual langsung; jual lagi hanya untuk produk yang sudah lengkap
// (foto + PIRT) dan sudah pernah disetujui (bukan pengajuan baru).
func (s *Server) kitchenProductVisible(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in visibleReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	p, err := s.q.KitchenGetProduct(ctx, store.KitchenGetProductParams{ID: id, KitchenID: m.KitchenID})
	if err != nil {
		writeErr(w, r, noRows404(err))
		return
	}
	status := "draf"
	if in.Visible {
		status = "tayang"
		imgs, _ := s.q.AdminProductImages(ctx, id)
		if p.PirtNo == nil || len(imgs) == 0 || utf8.RuneCountInString(strings.TrimSpace(p.Description)) < 20 {
			writeErr(w, r, NewError(http.StatusUnprocessableEntity, "incomplete", "Produk belum lengkap (foto, nomor PIRT, deskripsi). Ubah produk lalu ajukan ke admin."))
			return
		}
	}
	v, err := s.q.SetKitchenProductStatus(ctx, store.SetKitchenProductStatusParams{ID: id, KitchenID: m.KitchenID, Status: status})
	if err != nil {
		writeErr(w, r, noRows404(err))
		return
	}
	ok(w, map[string]any{"status": status, "version": v})
}

func (s *Server) kitchenOwner(r *http.Request) service.Owner {
	return service.Owner{Type: "kitchen", ID: kmember(r).ID}
}

// POST /kitchen/uploads/presign — foto produk, foto paket tersegel, foto tanggapan komplain, foto sampul.
func (s *Server) kitchenPresign(w http.ResponseWriter, r *http.Request) {
	var in presignReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if !contains([]string{"product_image", "sealed_photo", "kitchen_response_photo", "kitchen_cover"}, in.Purpose) {
		writeErr(w, r, ErrForbidden)
		return
	}
	res, err := s.uploads.Presign(r.Context(), s.kitchenOwner(r), in.Purpose, in.Mime, in.Size)
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, res)
}

func (s *Server) kitchenConfirm(w http.ResponseWriter, r *http.Request) {
	s.confirm(w, r, s.kitchenOwner(r))
}

/* ---------- Admin: akun penjual ---------- */

type memberView struct {
	ID                 uuid.UUID  `json:"id"`
	Name               string     `json:"name"`
	Phone              string     `json:"phone"`
	Email              *string    `json:"email"`
	Status             string     `json:"status"`
	MustChangePassword bool       `json:"must_change_password"`
	Locked             bool       `json:"locked"`
	LastLoginAt        *time.Time `json:"last_login_at"`
	CreatedAt          time.Time  `json:"created_at"`
	LinkedAccount      bool       `json:"linked_account"`
	AgreedAt           *time.Time `json:"agreed_at"`
	// Tautan terakhir: aktivasi/reset, kedaluwarsa kapan, sudah dipakai atau belum.
	Invite *inviteState `json:"invite"`
}

type inviteState struct {
	Purpose   string     `json:"purpose"`
	ExpiresAt time.Time  `json:"expires_at"`
	UsedAt    *time.Time `json:"used_at"`
}

func viewMember(m store.KitchenMember) memberView {
	return memberView{ID: m.ID, Name: m.Name, Phone: m.Phone, Email: m.Email, Status: m.Status, MustChangePassword: m.MustChangePassword,
		Locked: m.LockedUntil != nil && m.LockedUntil.After(time.Now()), LastLoginAt: m.LastLoginAt, CreatedAt: m.CreatedAt,
		LinkedAccount: m.LinkedAccount, AgreedAt: m.AgreedAt}
}

// GET /admin/kitchens/{id}/members
func (s *Server) adminKitchenMembers(w http.ResponseWriter, r *http.Request) {
	kid, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	rows, err := s.q.ListKitchenMembers(r.Context(), kid)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	out := make([]memberView, len(rows))
	for i, m := range rows {
		out[i] = viewMember(m)
		if inv, err := s.q.LatestMemberInvite(r.Context(), m.ID); err == nil {
			out[i].Invite = &inviteState{Purpose: inv.Purpose, ExpiresAt: inv.ExpiresAt, UsedAt: inv.UsedAt}
		}
	}
	ok(w, map[string]any{"items": out, "login_url": s.cfg.WebOrigin + "/penjual/masuk"})
}

func (s *Server) kitchenMemberParam(r *http.Request) (store.KitchenMember, error) {
	kid, err1 := uuid.Parse(chi.URLParam(r, "id"))
	mid, err2 := uuid.Parse(chi.URLParam(r, "mid"))
	if err1 != nil || err2 != nil {
		return store.KitchenMember{}, ErrNotFound
	}
	m, err := s.q.GetKitchenMember(r.Context(), mid)
	if err != nil || m.KitchenID != kid {
		return store.KitchenMember{}, ErrNotFound
	}
	return m, nil
}

// PATCH /admin/kitchens/{id}/members/{mid} {status}
func (s *Server) adminPatchKitchenMember(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m, err := s.kitchenMemberParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in struct {
		Status string `json:"status"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if in.Status != "aktif" && in.Status != "nonaktif" {
		writeErr(w, r, Validation(map[string]string{"status": "Status tidak dikenal."}))
		return
	}
	if _, err := s.q.SetKitchenMemberStatus(ctx, store.SetKitchenMemberStatusParams{ID: m.ID, KitchenID: m.KitchenID, Status: in.Status}); err != nil {
		writeErr(w, r, err)
		return
	}
	if in.Status == "nonaktif" {
		_ = s.idp.RevokeAll(ctx, m.AuthUserID.String())
	}
	s.logAct(r, "kitchen_member.status", "kitchen", m.KitchenID.String(), map[string]any{"member_id": m.ID, "status": in.Status})
	ok(w, map[string]any{"ok": true})
}

/* ---------- Admin: persetujuan produk dari dapur ---------- */

// GET /admin/product-submissions?status=|riwayat
func (s *Server) adminSubmissions(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	st := r.URL.Query().Get("status")
	if st != "riwayat" {
		st = ""
	}
	rows, err := s.q.AdminListSubmissions(ctx, st)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type item struct {
		ID            uuid.UUID  `json:"id"`
		KitchenName   string     `json:"kitchen_name"`
		SubmittedBy   string     `json:"submitted_by"`
		IsNew         bool       `json:"is_new"`
		Name          string     `json:"name"`
		CurrentName   string     `json:"current_name"`
		Price         int64      `json:"price"`
		Image         string     `json:"image"`
		Status        string     `json:"status"`
		RequestStatus string     `json:"request_status"`
		RejectReason  *string    `json:"reject_reason"`
		CreatedAt     time.Time  `json:"created_at"`
		ReviewedAt    *time.Time `json:"reviewed_at"`
	}
	out := make([]item, len(rows))
	for i, x := range rows {
		var p productReq
		_ = json.Unmarshal(x.Payload, &p)
		img := ""
		if len(p.ImageUploadIDs) > 0 {
			img = s.uploadImageURL(ctx, p.ImageUploadIDs[0])
		}
		out[i] = item{ID: x.ID, KitchenName: x.KitchenName, SubmittedBy: x.SubmittedByName, IsNew: x.ProductID == nil, Name: p.Name, CurrentName: x.CurrentName,
			Price: p.Price, Image: img, Status: x.Status, RequestStatus: p.Status, RejectReason: x.RejectReason, CreatedAt: x.CreatedAt, ReviewedAt: x.ReviewedAt}
	}
	ok(w, map[string]any{"items": out})
}

// GET /admin/product-submissions/{id} — isian baru + produk saat ini (untuk perbandingan).
func (s *Server) adminSubmission(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	sb, err := s.q.AdminGetSubmission(ctx, id)
	if err != nil {
		writeErr(w, r, noRows404(err))
		return
	}
	var pl productReq
	_ = json.Unmarshal(sb.Payload, &pl)
	res := map[string]any{"id": sb.ID, "status": sb.Status, "reject_reason": sb.RejectReason, "created_at": sb.CreatedAt, "reviewed_at": sb.ReviewedAt,
		"kitchen_id": sb.KitchenID, "kitchen_name": sb.KitchenName, "kitchen_phone": sb.PicPhone, "submitted_by": sb.SubmittedByName, "submitted_by_phone": sb.SubmittedByPhone,
		"payload": pl, "images": s.imagesFor(ctx, pl.ImageUploadIDs), "current": nil, "current_images": []kitchenImage{}, "changed_since": false}
	if sb.ProductID != nil {
		if cur, err := s.q.AdminGetProduct(ctx, *sb.ProductID); err == nil {
			res["current"] = cur
			imgs, _ := s.q.AdminProductImages(ctx, cur.ID)
			ci := make([]kitchenImage, len(imgs))
			for i, im := range imgs {
				ci[i] = kitchenImage{UploadID: im.UploadID, URL: s.img(im.Image)}
			}
			res["current_images"] = ci
			res["changed_since"] = sb.BaseVersion != nil && *sb.BaseVersion != cur.Version
		}
	}
	cats, _ := s.q.ListCategoriesAdmin(ctx)
	res["categories"] = cats
	ok(w, res)
}

// POST /admin/product-submissions/{id}/approve {status} — terapkan ke produk (baru/ubah). Status tayang/draf boleh diubah admin.
func (s *Server) adminApproveSubmission(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in struct {
		Status string `json:"status"`
		Price  int64  `json:"price"` // opsional: harga jual ditetapkan Frosmart (0 = pakai usulan dapur)
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	sb, err := s.q.AdminGetSubmission(ctx, id)
	if err != nil {
		writeErr(w, r, noRows404(err))
		return
	}
	if sb.Status != "menunggu" {
		writeErr(w, r, NewError(http.StatusConflict, "not_pending", "Pengajuan ini sudah diproses."))
		return
	}
	var p productReq
	if err := json.Unmarshal(sb.Payload, &p); err != nil {
		writeErr(w, r, err)
		return
	}
	p.KitchenID = sb.KitchenID
	if in.Status == "tayang" || in.Status == "draf" {
		p.Status = in.Status
	}
	if in.Price > 0 {
		p.Price = in.Price
	}
	pid := uuid.Nil
	if sb.ProductID != nil {
		pid = *sb.ProductID
		cur, err := s.q.AdminGetProduct(ctx, pid)
		if err != nil {
			writeErr(w, r, noRows404(err))
			return
		}
		p.Version = cur.Version
	}
	if fe := validateProduct(&p); len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	newID, _, _, err := s.saveProduct(ctx, pid, p, pid != uuid.Nil)
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	a := adminOf(r)
	if n, err := s.q.ReviewSubmission(ctx, store.ReviewSubmissionParams{ID: id, Status: "disetujui", ReviewedBy: &a.ID, ProductID: &newID}); err != nil || n == 0 {
		writeErr(w, r, NewError(http.StatusConflict, "not_pending", "Pengajuan ini sudah diproses."))
		return
	}
	s.logAct(r, "product_submission.approve", "product", newID.String(), map[string]any{"submission_id": id, "name": p.Name, "status": p.Status, "price": p.Price, "distributor_price": p.DistributorPrice})
	s.kitchenProductNews(ctx, sb.KitchenID, &newID, a.Name, p.Name, p.Status == "tayang", "")
	ok(w, map[string]any{"product_id": newID, "status": p.Status})
}

// POST /admin/product-submissions/{id}/reject {reason}
func (s *Server) adminRejectSubmission(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in struct {
		Reason string `json:"reason"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	reason := strings.TrimSpace(in.Reason)
	if n := utf8.RuneCountInString(reason); n < 5 || n > 500 {
		writeErr(w, r, Validation(map[string]string{"reason": "Tulis alasan penolakan (5–500 karakter) supaya dapur tahu apa yang perlu diperbaiki."}))
		return
	}
	a := adminOf(r)
	n, err := s.q.ReviewSubmission(ctx, store.ReviewSubmissionParams{ID: id, Status: "ditolak", RejectReason: &reason, ReviewedBy: &a.ID})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if n == 0 {
		writeErr(w, r, NewError(http.StatusConflict, "not_pending", "Pengajuan ini sudah diproses."))
		return
	}
	s.logAct(r, "product_submission.reject", "product_submission", id.String(), map[string]any{"reason": reason})
	if sb, err := s.q.AdminGetSubmission(ctx, id); err == nil {
		var pl productReq
		_ = json.Unmarshal(sb.Payload, &pl)
		s.kitchenProductNews(ctx, sb.KitchenID, sb.ProductID, a.Name, pl.Name, false, reason)
	}
	ok(w, map[string]any{"ok": true})
}

// kitchenProductNews: hasil persetujuan produk → Riwayat perubahan + Kabar dari admin di portal penjual.
func (s *Server) kitchenProductNews(ctx context.Context, kitchenID uuid.UUID, productID *uuid.UUID, adminName, name string, live bool, rejectReason string) {
	msg, title, body := name+" disetujui", name+" disetujui", "Tersimpan sebagai draf. Admin akan menayangkannya."
	switch {
	case rejectReason != "":
		msg, title, body = name+" perlu revisi", name+" perlu revisi", rejectReason
	case live:
		msg, title, body = name+" disetujui & tayang", name+" disetujui", "Sudah tayang di toko."
	}
	_ = s.q.AddKitchenActivity(ctx, store.AddKitchenActivityParams{KitchenID: kitchenID, ProductID: productID, ActorType: "admin", ActorName: "Admin " + firstWord(adminName), Message: msg})
	_ = service.NotifyKitchen(ctx, s.q, kitchenID, "produk", title, body, "/penjual/produk")
}

func firstWord(s string) string {
	if f := strings.Fields(s); len(f) > 0 {
		return f[0]
	}
	return s
}
