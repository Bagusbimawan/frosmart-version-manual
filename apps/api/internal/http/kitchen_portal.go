package httpapi

// Portal penjual (dapur mitra) di web pembeli: /penjual. Login & cookie sendiri (fmk_*),
// semua data dibatasi ke dapur milik akun (kitchen_members.kitchen_id) — cegah IDOR.
// Perubahan produk dari dapur masuk ke product_submissions dan baru tayang setelah disetujui admin.

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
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
			writeErr(w, r, NewError(http.StatusForbidden, "inactive", "Akun penjual ini dinonaktifkan. Hubungi admin Frosmart."))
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
		writeErr(w, r, NewError(http.StatusForbidden, "inactive", "Akun penjual ini dinonaktifkan. Hubungi admin Frosmart."))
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
	member := map[string]any{"id": m.ID, "name": m.Name, "phone": m.Phone, "email": m.Email, "must_change_password": m.MustChangePassword}
	kitchen := map[string]any{"id": k.ID, "name": k.Name, "slug": k.Slug, "status": k.Status, "city": k.City, "pic_name": k.PicName, "pic_phone": k.PicPhone,
		"pickup_address": k.PickupAddress, "image": s.img(k.Image), "payout_bank": k.PayoutBank, "payout_account_no": maskAccount(k.PayoutAccountNo),
		"payout_account_name": k.PayoutAccountName}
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
	ok(w, map[string]any{"member": member, "kitchen": kitchen, "pickup_days": days, "summary": sum})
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

/* ---------- Pesanan ---------- */

// GET /kitchen/orders?tab=siapkan|dikirim|selesai
func (s *Server) kitchenOrders(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	tab := r.URL.Query().Get("tab")
	if tab != "dikirim" && tab != "selesai" {
		tab = "siapkan"
	}
	rows, err := s.q.KitchenShipments(ctx, store.KitchenShipmentsParams{KitchenID: m.KitchenID, Tab: tab})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ids := make([]uuid.UUID, len(rows))
	for i, x := range rows {
		ids[i] = x.ID
	}
	items, err := s.q.KitchenShipmentItems(ctx, ids)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	by := map[uuid.UUID][]store.KitchenShipmentItemsRow{}
	for _, it := range items {
		by[it.ShipmentID] = append(by[it.ShipmentID], it)
	}
	type row struct {
		store.KitchenShipmentsRow
		Items []store.KitchenShipmentItemsRow `json:"items"`
	}
	out := make([]row, len(rows))
	for i, x := range rows {
		its := by[x.ID]
		if its == nil {
			its = []store.KitchenShipmentItemsRow{}
		}
		out[i] = row{KitchenShipmentsRow: x, Items: its}
	}
	ok(w, map[string]any{"tab": tab, "items": out})
}

// POST /kitchen/shipments/{id}/ready {ready} — dapur menandai kiriman sudah dikemas & siap dijemput (atau membatalkan tanda).
func (s *Server) kitchenShipmentReady(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in struct {
		Ready bool `json:"ready"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	res, err := s.q.SetShipmentKitchenReady(ctx, store.SetShipmentKitchenReadyParams{ID: id, KitchenID: m.KitchenID, Ready: in.Ready})
	if errors.Is(err, pgx.ErrNoRows) {
		writeErr(w, r, NewError(http.StatusConflict, "not_ready_state", "Kiriman ini sudah dijemput atau tidak bisa diubah lagi. Muat ulang halaman."))
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	msg := fmt.Sprintf("Dapur menandai kiriman %d siap dijemput", res.Seq)
	typ := "dapur_siap"
	if !in.Ready {
		msg, typ = fmt.Sprintf("Dapur membatalkan tanda siap dijemput kiriman %d", res.Seq), "dapur_belum_siap"
	}
	_ = s.q.AddOrderEventKitchen(ctx, store.AddOrderEventKitchenParams{OrderID: res.OrderID, ShipmentID: &id, Type: typ, Message: msg + " (" + m.Name + ")"})
	ok(w, map[string]any{"kitchen_ready_at": res.KitchenReadyAt})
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
		news = append(news, newSub{ID: sb.ID, Name: p.Name, Price: p.Price, Image: img, Status: sb.Status, RejectReason: sb.RejectReason, CreatedAt: sb.CreatedAt, ReviewedAt: sb.ReviewedAt})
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
	in.Stock = cur.Stock // stok diubah langsung lewat daftar produk, bukan lewat pengajuan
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

// PATCH /kitchen/products/{id}/stock {stock} — langsung berlaku (tanpa persetujuan).
func (s *Server) kitchenProductStock(w http.ResponseWriter, r *http.Request) {
	m := kmember(r)
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in struct {
		Stock int32 `json:"stock"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if in.Stock < 0 || in.Stock > 100000 {
		writeErr(w, r, Validation(map[string]string{"stock": "Stok 0–100.000."}))
		return
	}
	res, err := s.q.SetKitchenProductStock(r.Context(), store.SetKitchenProductStockParams{ID: id, KitchenID: m.KitchenID, Stock: in.Stock})
	if err != nil {
		writeErr(w, r, noRows404(err))
		return
	}
	ok(w, res)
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

// POST /kitchen/uploads/presign — hanya foto produk.
func (s *Server) kitchenPresign(w http.ResponseWriter, r *http.Request) {
	var in presignReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if in.Purpose != "product_image" {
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

/* ---------- Pencairan ---------- */

// GET /kitchen/payouts — 8 periode mingguan terakhir untuk dapur ini.
func (s *Server) kitchenPayouts(w http.ResponseWriter, r *http.Request) {
	m := kmember(r)
	cur := weekStart(time.Now())
	type period struct {
		Period  string    `json:"period"`
		Label   string    `json:"label"`
		Running bool      `json:"running"`
		PayDay  time.Time `json:"pay_day"`
		payoutRow
	}
	out := []period{}
	for i := 0; i < 8; i++ {
		p := cur.AddDate(0, 0, -7*i)
		rows, err := s.payoutRows(r, p)
		if err != nil {
			writeErr(w, r, err)
			return
		}
		for _, row := range rows {
			if row.KitchenID == m.KitchenID {
				// Data kontak/rekening sudah ada di profil; tidak perlu diulang per periode.
				row.PicPhone, row.PayoutAccountNo = "", maskAccount(row.PayoutAccountNo)
				// Harga jual & margin Frosmart adalah data internal; dapur hanya melihat nilai harga distributor.
				row.ProductValue, row.FrosmartMargin = 0, nil
				out = append(out, period{Period: p.Format("2006-01-02"), Label: periodLabel(p), Running: i == 0, PayDay: p.AddDate(0, 0, 7), payoutRow: row})
			}
		}
	}
	ok(w, map[string]any{"items": out, "placeholder": "[HARGA DISTRIBUTOR]"})
}

// GET /kitchen/payouts/orders?period=
func (s *Server) kitchenPayoutOrders(w http.ResponseWriter, r *http.Request) {
	m := kmember(r)
	p := periodParam(r)
	to := p.AddDate(0, 0, 7)
	rows, err := s.q.PayoutOrders(r.Context(), store.PayoutOrdersParams{KitchenID: m.KitchenID, FromTs: &p, ToTs: &to})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type item struct {
		OrderNo      string    `json:"order_no"`
		CompletedAt  time.Time `json:"completed_at"`
		Cost         int64     `json:"cost"`
		CostComplete bool      `json:"cost_complete"`
		Items        int32     `json:"items"`
	}
	out := make([]item, len(rows))
	for i, x := range rows {
		out[i] = item{OrderNo: x.OrderNo, CompletedAt: x.CompletedAt, Cost: x.Cost, CostComplete: x.CostComplete, Items: x.Items}
	}
	ok(w, map[string]any{"items": out})
}

/* ---------- Admin: akun penjual ---------- */

const tempAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"

// tempPassword: 10 karakter acak tanpa huruf yang mirip (0/O, 1/l/I).
func tempPassword() string {
	b := make([]byte, 10)
	for i := range b {
		n, _ := rand.Int(rand.Reader, big.NewInt(int64(len(tempAlphabet))))
		b[i] = tempAlphabet[n.Int64()]
	}
	return string(b)
}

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
}

func viewMember(m store.KitchenMember) memberView {
	return memberView{ID: m.ID, Name: m.Name, Phone: m.Phone, Email: m.Email, Status: m.Status, MustChangePassword: m.MustChangePassword,
		Locked: m.LockedUntil != nil && m.LockedUntil.After(time.Now()), LastLoginAt: m.LastLoginAt, CreatedAt: m.CreatedAt}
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
	}
	ok(w, map[string]any{"items": out, "login_url": s.cfg.WebOrigin + "/penjual/masuk"})
}

// POST /admin/kitchens/{id}/members {name, phone, email} — buat akun penjual dengan sandi sementara (dikirim admin lewat WA).
// Kalau nomor/email sudah punya akun pembeli Frosmart, akun itu ditautkan dan sandinya tidak diubah.
func (s *Server) adminCreateKitchenMember(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	kid, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	if _, err := s.q.KitchenPortalInfo(ctx, kid); err != nil {
		writeErr(w, r, noRows404(err))
		return
	}
	var in struct {
		Name  string `json:"name"`
		Phone string `json:"phone"`
		Email string `json:"email"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	fe := map[string]string{}
	name := strings.TrimSpace(in.Name)
	if n := utf8.RuneCountInString(name); n < 2 || n > 80 {
		fe["name"] = "Isi nama pemegang akun (2–80 huruf)."
	}
	phone, okP := domain.NormalizePhone(in.Phone)
	if !okP {
		fe["phone"] = "Nomor WhatsApp tidak valid."
	}
	var email *string
	if strings.TrimSpace(in.Email) != "" {
		if e, okE := domain.NormalizeEmail(in.Email); okE {
			email = &e
		} else {
			fe["email"] = "Format email tidak valid."
		}
	}
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	temp := tempPassword()
	linked := false
	au, err := s.idp.CreateUser(ctx, deref(email), phone, temp, map[string]any{"name": name, "kind": "kitchen_members"})
	if errors.Is(err, auth.ErrAlreadyRegistered) && au.ID != "" {
		authID := uuid.MustParse(au.ID)
		if _, aerr := s.q.GetAdminByAuthID(ctx, &authID); aerr == nil {
			writeErr(w, r, Validation(map[string]string{"phone": "Nomor/email ini dipakai akun admin. Pakai nomor lain untuk akun penjual."}))
			return
		}
		if _, merr := s.q.GetKitchenMemberByAuthID(ctx, authID); merr == nil {
			writeErr(w, r, Validation(map[string]string{"phone": "Nomor/email ini sudah terdaftar sebagai akun penjual."}))
			return
		}
		linked = true
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	authID := uuid.MustParse(au.ID)
	a := adminOf(r)
	m, err := s.q.CreateKitchenMember(ctx, store.CreateKitchenMemberParams{KitchenID: kid, AuthUserID: authID, Name: name, Phone: phone, Email: email,
		MustChangePassword: !linked, CreatedBy: &a.ID})
	if err != nil {
		if !linked {
			_ = s.idp.DeleteUser(context.WithoutCancel(ctx), au.ID)
		}
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "kitchen_member.create", "kitchen", kid.String(), map[string]any{"member_id": m.ID, "name": name, "phone": phone, "linked_existing": linked})
	res := map[string]any{"member": viewMember(m), "linked_existing": linked, "login_url": s.cfg.WebOrigin + "/penjual/masuk", "login_id": phone}
	if !linked {
		res["temp_password"] = temp
	}
	writeJSON(w, http.StatusCreated, res)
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

// POST /admin/kitchens/{id}/members/{mid}/reset — sandi sementara baru, semua sesi dicabut, kunci dibuka.
func (s *Server) adminResetKitchenMember(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m, err := s.kitchenMemberParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	temp := tempPassword()
	if err := s.idp.UpdatePassword(ctx, m.AuthUserID.String(), temp); err != nil {
		writeErr(w, r, err)
		return
	}
	_ = s.idp.RevokeAll(ctx, m.AuthUserID.String())
	_ = s.q.SetKitchenMemberMustChange(ctx, store.SetKitchenMemberMustChangeParams{ID: m.ID, MustChangePassword: true})
	s.logAct(r, "kitchen_member.reset_password", "kitchen", m.KitchenID.String(), map[string]any{"member_id": m.ID})
	ok(w, map[string]any{"temp_password": temp, "login_url": s.cfg.WebOrigin + "/penjual/masuk", "login_id": m.Phone})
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
	ok(w, map[string]any{"ok": true})
}
