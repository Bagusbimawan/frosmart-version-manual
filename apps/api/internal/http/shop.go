package httpapi

import (
	"context"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func (s *Server) shop() *service.Shop {
	return &service.Shop{
		Pool: s.pool, Q: s.q, Img: s.img,
		ProofURL: func(ctx context.Context, id uuid.UUID) (string, error) {
			rec, err := s.q.GetUpload(ctx, id)
			if err != nil {
				return "", err
			}
			return s.storage.PresignGet(ctx, rec.Bucket, rec.ObjectKey, 10*time.Minute)
		},
	}
}

type cartReq struct {
	Items []service.CartLineIn `json:"items"`
}

func decodeCart(r *http.Request) ([]service.CartLineIn, error) {
	var in cartReq
	if err := decode(r, &in); err != nil {
		return nil, err
	}
	if len(in.Items) > 200 {
		return nil, NewError(http.StatusUnprocessableEntity, "too_many", "Keranjang terlalu banyak barang.")
	}
	return in.Items, nil
}

// POST /cart/resolve (publik): data terkini untuk keranjang tamu.
func (s *Server) resolveCart(w http.ResponseWriter, r *http.Request) {
	lines, err := decodeCart(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	v, err := s.shop().Resolve(r.Context(), s.q, lines)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, v)
}

// GET /cart
func (s *Server) getCart(w http.ResponseWriter, r *http.Request) {
	v, err := s.shop().GetCart(r.Context(), me(r).ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, v)
}

// PUT /cart: ganti seluruh isi keranjang.
func (s *Server) putCart(w http.ResponseWriter, r *http.Request) {
	lines, err := decodeCart(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	v, err := s.shop().ReplaceCart(r.Context(), me(r).ID, lines)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, v)
}

// POST /cart/merge: keranjang tamu digabung setelah login.
func (s *Server) mergeCart(w http.ResponseWriter, r *http.Request) {
	lines, err := decodeCart(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	v, err := s.shop().MergeCart(r.Context(), me(r).ID, lines)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, v)
}

type quoteReq struct {
	AddressID uuid.UUID `json:"address_id"`
}

// POST /checkout/quote
func (s *Server) checkoutQuote(w http.ResponseWriter, r *http.Request) {
	var in quoteReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	q, err := s.shop().Quote(r.Context(), me(r).ID, in.AddressID)
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, q)
}

type orderReq struct {
	AddressID     uuid.UUID `json:"address_id"`
	ExpectedTotal int64     `json:"expected_total"`
}

// POST /orders — 409 kalau stok atau harga berubah sejak ringkasan dilihat.
func (s *Server) createOrder(w http.ResponseWriter, r *http.Request) {
	var in orderReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	key := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if key != "" && !idemKeyRe.MatchString(key) {
		writeErr(w, r, NewError(http.StatusBadRequest, "bad_idempotency_key", "Idempotency-Key harus 8–64 karakter huruf, angka, atau tanda hubung."))
		return
	}
	// Gerbang war: batasi checkout bersamaan per produk sebelum masuk transaksi DB.
	ids, err := s.shop().SelectedProductIDs(r.Context(), me(r).ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	release, admitted := s.gate.Enter(r.Context(), ids)
	defer release()
	if !admitted {
		w.Header().Set("Retry-After", "2")
		writeErr(w, r, NewError(http.StatusTooManyRequests, "checkout_busy", "Lagi banyak yang checkout produk ini. Pesananmu dicoba lagi otomatis."))
		return
	}
	res, err := s.shop().CreateOrder(r.Context(), me(r).ID, in.AddressID, in.ExpectedTotal, key)
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	writeJSON(w, http.StatusCreated, res)
}

var idemKeyRe = regexp.MustCompile(`^[A-Za-z0-9_-]{8,64}$`)

var orderNoRe = regexp.MustCompile(`^ORD-[0-9]{6}-[0-9]{4}$`)

func orderNoParam(r *http.Request) (string, error) {
	no := strings.ToUpper(chi.URLParam(r, "no"))
	if !orderNoRe.MatchString(no) {
		return "", ErrNotFound
	}
	return no, nil
}

// GET /orders/{no}/payment
func (s *Server) orderPayment(w http.ResponseWriter, r *http.Request) {
	no, err := orderNoParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	p, err := s.shop().Payment(r.Context(), me(r).ID, no)
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, p)
}

// POST /orders/{no}/payment-proofs
func (s *Server) submitProof(w http.ResponseWriter, r *http.Request) {
	no, err := orderNoParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in service.ProofIn
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	in.SenderBank = strings.TrimSpace(in.SenderBank)
	in.SenderName = strings.TrimSpace(in.SenderName)
	fields := map[string]string{}
	if in.UploadID == uuid.Nil {
		fields["upload_id"] = "Pilih file bukti transfer."
	}
	if in.SenderBank == "" || utf8.RuneCountInString(in.SenderBank) > 40 {
		fields["sender_bank"] = "Pilih bank pengirim."
	}
	if n := utf8.RuneCountInString(in.SenderName); n < 2 || n > 80 {
		fields["sender_name"] = "Tulis nama pemilik rekening pengirim."
	}
	if in.Amount <= 0 || in.Amount > 1_000_000_000 {
		fields["amount"] = "Tulis nominal yang kamu transfer."
	}
	if len(fields) > 0 {
		writeErr(w, r, Validation(fields))
		return
	}
	if err := s.shop().SubmitProof(r.Context(), me(r).ID, no, in); err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, map[string]any{"status": "menunggu_verifikasi"})
}
