package httpapi

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func me(r *http.Request) store.User {
	u, _ := UserFrom(r.Context())
	return u
}

// GET /me — profil + hitungan untuk menu Akun mobile.
func (s *Server) getMe(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	u := me(r)
	counts, err := s.q.OrderTabCounts(ctx, u.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	pending, err := s.q.CountPendingReviews(ctx, u.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	unread, err := s.q.CountUnreadNotifications(ctx, u.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{
		"id": u.ID, "name": u.Name, "phone": u.Phone, "phone_masked": domain.MaskPhone(u.Phone), "email": u.Email,
		"refund_bank_name": u.RefundBankName, "refund_account_no": u.RefundAccountNo, "refund_account_name": u.RefundAccountName,
		"member_since": domain.MonthYear(u.CreatedAt, false), "password_changed_at": u.PasswordChangedAt,
		"counts": map[string]int32{
			"belum_bayar": counts.BelumBayar, "dicek_admin": counts.DicekAdmin, "dikirim": counts.Dikirim, "ulasan": pending, "notifikasi": unread,
		},
	})
}

type profileReq struct {
	Name              string `json:"name"`
	Phone             string `json:"phone"`
	Email             string `json:"email"`
	RefundBankName    string `json:"refund_bank_name"`
	RefundAccountNo   string `json:"refund_account_no"`
	RefundAccountName string `json:"refund_account_name"`
}

func optStr(s string) *string {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	return &s
}

var digitsOnly = regexp.MustCompile(`^[0-9]{6,20}$`)

// PUT /me
func (s *Server) updateMe(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	u := me(r)
	var in profileReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	fields := map[string]string{}
	name := strings.TrimSpace(in.Name)
	if n := utf8.RuneCountInString(name); n < 2 || n > 80 {
		fields["name"] = "Tulis nama lengkap (2–80 huruf)."
	}
	phone, okp := domain.NormalizePhone(in.Phone)
	if !okp {
		fields["phone"] = "Nomor WhatsApp tidak valid."
	}
	var email *string
	if strings.TrimSpace(in.Email) != "" {
		if e, ok := domain.NormalizeEmail(in.Email); ok {
			email = &e
		} else {
			fields["email"] = "Format email tidak valid."
		}
	}
	bank, accNo, accName := optStr(in.RefundBankName), optStr(in.RefundAccountNo), optStr(in.RefundAccountName)
	if bank != nil || accNo != nil || accName != nil {
		if bank == nil || accNo == nil || accName == nil {
			fields["refund"] = "Lengkapi bank, nomor rekening, dan nama pemilik — atau kosongkan semuanya."
		} else if !digitsOnly.MatchString(strings.ReplaceAll(*accNo, " ", "")) {
			fields["refund"] = "Nomor rekening hanya angka."
		}
	}
	if len(fields) > 0 {
		writeErr(w, r, Validation(fields))
		return
	}
	if phone != u.Phone {
		if other, err := s.q.GetUserByPhone(ctx, phone); err == nil && other.ID != u.ID {
			writeErr(w, r, Validation(map[string]string{"phone": "Nomor ini sudah dipakai akun lain."}))
			return
		}
	}
	if email != nil && deref(u.Email) != *email {
		if other, err := s.q.GetUserByEmail(ctx, email); err == nil && other.ID != u.ID {
			writeErr(w, r, Validation(map[string]string{"email": "Email ini sudah dipakai akun lain."}))
			return
		}
	}
	// Samakan identitas login di Supabase Auth dulu, baru simpan profil.
	authFields := map[string]any{}
	if phone != u.Phone {
		authFields["phone"], authFields["phone_confirm"] = phone, true
	}
	if deref(email) != deref(u.Email) && email != nil {
		authFields["email"], authFields["email_confirm"] = *email, true
	}
	if len(authFields) > 0 && u.AuthUserID != nil {
		if err := s.supa.UpdateUser(ctx, u.AuthUserID.String(), authFields); errors.Is(err, auth.ErrAlreadyRegistered) {
			writeErr(w, r, Validation(map[string]string{"email": "Nomor atau email sudah dipakai akun lain."}))
			return
		} else if err != nil {
			writeErr(w, r, err)
			return
		}
	}
	if phone != u.Phone {
		if err := s.q.UpdateUserPhone(ctx, store.UpdateUserPhoneParams{ID: u.ID, Phone: phone}); err != nil {
			writeErr(w, r, err)
			return
		}
	}
	if _, err := s.q.UpdateUserProfile(ctx, store.UpdateUserProfileParams{
		ID: u.ID, Name: name, Email: email, RefundBankName: bank, RefundAccountNo: accNo, RefundAccountName: accName,
	}); err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"ok": true})
}

// POST /me/password {current, new}
func (s *Server) changePassword(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	u := me(r)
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
	if _, err := s.supa.SignInPassword(ctx, "", u.Phone, in.Current); err != nil {
		writeErr(w, r, Validation(map[string]string{"current": "Kata sandi lama salah."}))
		return
	}
	if err := s.supa.UpdatePassword(ctx, u.AuthUserID.String(), in.New); err != nil {
		writeErr(w, r, err)
		return
	}
	_ = s.q.TouchPasswordChanged(ctx, u.ID)
	ok(w, map[string]any{"ok": true})
}

// DELETE /me — hapus akun. Riwayat pesanan tetap untuk pembukuan.
func (s *Server) deleteMe(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	u := me(r)
	n, err := s.q.CountActiveOrders(ctx, u.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if n > 0 {
		writeErr(w, r, NewError(http.StatusConflict, "active_orders", "Masih ada pesanan yang berjalan. Akun bisa dihapus setelah semua pesanan selesai."))
		return
	}
	if u.AuthUserID != nil {
		if err := s.supa.DeleteUser(ctx, u.AuthUserID.String()); err != nil {
			writeErr(w, r, err)
			return
		}
	}
	if err := s.q.DeleteUserAccount(ctx, u.ID); err != nil {
		writeErr(w, r, err)
		return
	}
	s.clearSessionCookies(w)
	ok(w, map[string]any{"ok": true})
}

/* ---------- Alamat ---------- */

type addressReq struct {
	Label       string `json:"label"`
	Recipient   string `json:"recipient"`
	Phone       string `json:"phone"`
	CityID      int64  `json:"city_id"`
	District    string `json:"district"`
	PostalCode  string `json:"postal_code"`
	Address     string `json:"address"`
	CourierNote string `json:"courier_note"`
	MakeDefault bool   `json:"make_default"`
}

var postalRe = regexp.MustCompile(`^[0-9]{5}$`)

func (s *Server) validateAddress(ctx context.Context, in *addressReq) (store.GetCityRow, map[string]string) {
	f := map[string]string{}
	in.Label, in.Recipient = strings.TrimSpace(in.Label), strings.TrimSpace(in.Recipient)
	in.Address, in.CourierNote, in.District = strings.TrimSpace(in.Address), strings.TrimSpace(in.CourierNote), strings.TrimSpace(in.District)
	if n := utf8.RuneCountInString(in.Label); n < 1 || n > 30 {
		f["label"] = "Isi label, mis. Rumah atau Kantor."
	}
	if n := utf8.RuneCountInString(in.Recipient); n < 2 || n > 80 {
		f["recipient"] = "Isi nama penerima."
	}
	if p, ok := domain.NormalizePhone(in.Phone); ok {
		in.Phone = p
	} else {
		f["phone"] = "Nomor HP penerima tidak valid."
	}
	if !postalRe.MatchString(strings.TrimSpace(in.PostalCode)) {
		f["postal_code"] = "Kode pos 5 angka."
	}
	in.PostalCode = strings.TrimSpace(in.PostalCode)
	if n := utf8.RuneCountInString(in.Address); n < 10 || n > 300 {
		f["address"] = "Tulis alamat lengkap: jalan, nomor, RT/RW, kelurahan, kecamatan."
	}
	if utf8.RuneCountInString(in.CourierNote) > 200 {
		f["courier_note"] = "Catatan maksimal 200 huruf."
	}
	city, err := s.q.GetCity(ctx, in.CityID)
	if err != nil {
		f["city_id"] = "Pilih kota/kabupaten."
	}
	return city, f
}

func (s *Server) addressList(ctx context.Context, userID uuid.UUID) ([]store.ListAddressesRow, error) {
	return s.q.ListAddresses(ctx, userID)
}

// GET /me/addresses
func (s *Server) listAddresses(w http.ResponseWriter, r *http.Request) {
	rows, err := s.addressList(r.Context(), me(r).ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"items": rows})
}

func cityWarning(c store.GetCityRow) map[string]any {
	if c.InServiceArea && c.Active {
		return nil
	}
	return map[string]any{"city": c.Name, "message": c.Name + " belum terjangkau. Alamat tetap tersimpan, tapi belum bisa dipakai checkout."}
}

// POST /me/addresses
func (s *Server) createAddress(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	u := me(r)
	var in addressReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	city, f := s.validateAddress(ctx, &in)
	if len(f) > 0 {
		writeErr(w, r, Validation(f))
		return
	}
	n, err := s.q.CountAddresses(ctx, u.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if n >= 10 {
		writeErr(w, r, NewError(http.StatusConflict, "limit", "Maksimal 10 alamat. Hapus alamat lama dulu."))
		return
	}
	makeDefault := in.MakeDefault || n == 0
	var id uuid.UUID
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if makeDefault {
			if err := q.ClearDefaultAddress(ctx, u.ID); err != nil {
				return err
			}
		}
		var err error
		id, err = q.CreateAddress(ctx, store.CreateAddressParams{
			UserID: u.ID, Label: in.Label, Recipient: in.Recipient, Phone: in.Phone, CityID: in.CityID,
			District: in.District, PostalCode: in.PostalCode, Address: in.Address, CourierNote: in.CourierNote, IsDefault: makeDefault,
		})
		return err
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "warning": cityWarning(city)})
}

// PUT /me/addresses/{id}
func (s *Server) updateAddress(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	u := me(r)
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in addressReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	city, f := s.validateAddress(ctx, &in)
	if len(f) > 0 {
		writeErr(w, r, Validation(f))
		return
	}
	n, err := s.q.UpdateAddress(ctx, store.UpdateAddressParams{
		ID: id, UserID: u.ID, Label: in.Label, Recipient: in.Recipient, Phone: in.Phone, CityID: in.CityID,
		District: in.District, PostalCode: in.PostalCode, Address: in.Address, CourierNote: in.CourierNote,
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if n == 0 { // bukan milik pengguna ini → 404 (cegah IDOR)
		writeErr(w, r, ErrNotFound)
		return
	}
	ok(w, map[string]any{"id": id, "warning": cityWarning(city)})
}

// POST /me/addresses/{id}/default
func (s *Server) setDefaultAddress(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	u := me(r)
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var found int64
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		if _, err := q.GetAddress(ctx, store.GetAddressParams{ID: id, UserID: u.ID}); err != nil {
			return err
		}
		if err := q.ClearDefaultAddress(ctx, u.ID); err != nil {
			return err
		}
		found, err = q.SetDefaultAddress(ctx, store.SetDefaultAddressParams{ID: id, UserID: u.ID})
		return err
	})
	if err != nil || found == 0 {
		writeErr(w, r, mapServiceErr(orNotFound(err)))
		return
	}
	ok(w, map[string]any{"ok": true})
}

// DELETE /me/addresses/{id}
func (s *Server) deleteAddress(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	u := me(r)
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		wasDefault, err := q.DeleteAddress(ctx, store.DeleteAddressParams{ID: id, UserID: u.ID})
		if err != nil {
			return err
		}
		if wasDefault {
			return q.PromoteOldestAddress(ctx, u.ID)
		}
		return nil
	})
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, map[string]any{"ok": true})
}

func orNotFound(err error) error {
	if err == nil {
		return pgx.ErrNoRows
	}
	return err
}

/* ---------- Ulasan ---------- */

// GET /me/reviews — menunggu ulasan + ulasan terkirim.
func (s *Server) myReviews(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	u := me(r)
	pending, err := s.q.ListPendingReviews(ctx, u.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	sent, err := s.q.ListMyReviews(ctx, u.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type pend struct {
		store.ListPendingReviewsRow
		ImageURL string `json:"image_url"`
	}
	type sentRow struct {
		store.ListMyReviewsRow
		ImageURL string `json:"image_url"`
	}
	ps := make([]pend, 0, len(pending))
	for _, p := range pending {
		ps = append(ps, pend{p, s.img(p.Image)})
	}
	ss := make([]sentRow, 0, len(sent))
	for _, x := range sent {
		ss = append(ss, sentRow{x, s.img(x.Image)})
	}
	ok(w, map[string]any{"pending": ps, "sent": ss, "tags": reviewTags})
}

var reviewTags = []string{"Tiba masih beku", "Rasa enak", "Kemasan rapi", "Porsi pas"}

// POST /reviews {order_item_id, rating, tags, body, photo_upload_ids}
func (s *Server) createReview(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	u := me(r)
	var in struct {
		OrderItemID    uuid.UUID   `json:"order_item_id"`
		Rating         int16       `json:"rating"`
		Tags           []string    `json:"tags"`
		Body           string      `json:"body"`
		PhotoUploadIDs []uuid.UUID `json:"photo_upload_ids"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	f := map[string]string{}
	if in.Rating < 1 || in.Rating > 5 {
		f["rating"] = "Pilih bintang 1–5."
	}
	allowed := map[string]bool{}
	for _, t := range reviewTags {
		allowed[t] = true
	}
	tags := []string{}
	for _, t := range in.Tags {
		if allowed[t] {
			tags = append(tags, t)
		}
	}
	body := strings.TrimSpace(in.Body)
	if utf8.RuneCountInString(body) > 1000 {
		f["body"] = "Ulasan maksimal 1.000 huruf."
	}
	if len(in.PhotoUploadIDs) > 3 {
		f["photos"] = "Maksimal 3 foto."
	}
	if len(f) > 0 {
		writeErr(w, r, Validation(f))
		return
	}
	if in.PhotoUploadIDs == nil {
		in.PhotoUploadIDs = []uuid.UUID{}
	}
	if len(in.PhotoUploadIDs) > 0 {
		n, err := s.q.CountConfirmedUploadsOwned(ctx, store.CountConfirmedUploadsOwnedParams{Ids: in.PhotoUploadIDs, Owner: u.ID, Purpose: "review_photo"})
		if err != nil || int(n) != len(in.PhotoUploadIDs) {
			writeErr(w, r, Validation(map[string]string{"photos": "Foto belum terunggah. Coba unggah ulang."}))
			return
		}
	}
	item, err := s.q.GetReviewableItem(ctx, store.GetReviewableItemParams{ID: in.OrderItemID, UserID: u.ID})
	if err != nil {
		writeErr(w, r, NewError(http.StatusNotFound, "not_reviewable", "Produk ini tidak bisa diulas (belum diterima atau sudah diulas)."))
		return
	}
	res, err := s.q.CreateReview(ctx, store.CreateReviewParams{
		OrderItemID: item.ID, ProductID: item.ProductID, UserID: u.ID, Rating: in.Rating, Tags: tags, Body: body, PhotoUploadIds: in.PhotoUploadIDs,
		FlagReason: flagPtr(service.ReviewFlag(body)),
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": res.ID, "status": res.Status,
		"message": "Terima kasih! Ulasanmu tampil setelah dicek tim Frosmart."})
}

func flagPtr(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
