package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type AddressSnapshot struct {
	ID          uuid.UUID `json:"id"`
	Label       string    `json:"label"`
	Recipient   string    `json:"recipient"`
	Phone       string    `json:"phone"`
	PhoneMasked string    `json:"phone_masked"`
	CityID      int64     `json:"city_id"`
	City        string    `json:"city"`
	District    string    `json:"district"`
	PostalCode  string    `json:"postal_code"`
	Address     string    `json:"address"`
	CourierNote string    `json:"courier_note"`
}

type QuoteShipment struct {
	Seq          int         `json:"seq"`
	Kitchen      CartKitchen `json:"kitchen"`
	WeightGrams  int         `json:"weight_grams"`
	Fee          int64       `json:"fee"`
	Duration     int32       `json:"duration_minutes"`
	IceGelPacks  int         `json:"ice_gel_packs"`
	PickupAt     *time.Time  `json:"pickup_at,omitempty"`
	ShipDayLabel string      `json:"ship_day_label"` // "besok", "hari ini", "Senin"
}

type Quote struct {
	Address       AddressSnapshot `json:"address"`
	Shipments     []QuoteShipment `json:"shipments"`
	ItemCount     int             `json:"item_count"`
	Subtotal      int64           `json:"subtotal"`
	ShippingTotal int64           `json:"shipping_total"`
	Total         int64           `json:"total"` // sebelum kode unik
	UniqueCode    bool            `json:"unique_code_enabled"`
	DeadlineHours int             `json:"deadline_hours"`
	Banks         []string        `json:"banks"`
}

func snapshot(a store.GetAddressRow) AddressSnapshot {
	return AddressSnapshot{
		ID: a.ID, Label: a.Label, Recipient: a.Recipient, Phone: a.Phone, PhoneMasked: domain.MaskPhone(a.Phone),
		CityID: a.CityID, City: a.City, District: a.District, PostalCode: a.PostalCode, Address: a.Address, CourierNote: a.CourierNote,
	}
}

// plan menghitung kiriman per dapur dari barang yang dicentang. Dipakai quote dan pembuatan pesanan.
func (s *Shop) plan(ctx context.Context, q *store.Queries, userID, addressID uuid.UUID, cart CartView, now time.Time) (Quote, error) {
	addr, err := q.GetAddress(ctx, store.GetAddressParams{ID: addressID, UserID: userID})
	if isNoRows(err) {
		return Quote{}, userErr(404, "address_not_found", "Alamat tidak ditemukan. Pilih alamat lain.")
	} else if err != nil {
		return Quote{}, err
	}
	if !addr.CityActive || !addr.InServiceArea {
		return Quote{}, userErr(422, "out_of_area", fmt.Sprintf("%s belum terjangkau pengiriman berpendingin. Pilih alamat di Jabodetabek.", addr.City))
	}
	if cart.SelectedQty == 0 {
		return Quote{}, userErr(422, "cart_empty", "Belum ada barang yang dipilih untuk checkout.")
	}
	rules := settingJSON(ctx, q, "shipping_rules", domain.ShippingRules{BaseWeightKg: 3, ExtraPerKg: 5000, MaxDurationMinutes: 180, IceGelThresholdMins: 120, IceGelMany: 3, IceGelFew: 2})
	w := now.In(domain.WIB)
	from := time.Date(w.Year(), w.Month(), w.Day(), 0, 0, 0, 0, time.UTC)
	hols, err := q.ListHolidaysFrom(ctx, &from)
	if err != nil {
		return Quote{}, err
	}
	// Libur per dapur (kitchen_id kosong = semua dapur), satu hari atau rentang.
	holidaysFor := func(kitchen uuid.UUID) map[string]bool {
		m := map[string]bool{}
		for _, h := range hols {
			if h.KitchenID != nil && *h.KitchenID != kitchen {
				continue
			}
			for d := h.Day; !d.After(h.EndDay); d = d.AddDate(0, 0, 1) {
				m[d.Format("2006-01-02")] = true
			}
		}
		return m
	}

	out := Quote{
		Address: snapshot(addr), Shipments: []QuoteShipment{},
		UniqueCode:    settingJSON(ctx, q, "unique_code_enabled", true),
		DeadlineHours: settingJSON(ctx, q, "payment_deadline_hours", 24),
	}
	for _, k := range cart.Kitchens {
		var items []CartItem
		weight := 0
		for _, it := range k.Items {
			if it.Selected {
				items = append(items, it)
				weight += int(it.shipWeight) * it.Qty
				out.ItemCount += it.Qty
				out.Subtotal += it.LineTotal
			}
		}
		if len(items) == 0 {
			continue
		}
		rate, err := q.GetRate(ctx, store.GetRateParams{OriginCityID: k.cityID, DestCityID: addr.CityID})
		if isNoRows(err) || (err == nil && int(rate.DurationMinutes) > rules.MaxDurationMinutes) {
			return Quote{}, userErr(422, "no_rate", fmt.Sprintf("Pengiriman dari %s (%s) ke %s belum tersedia.", k.Name, k.City, addr.City))
		} else if err != nil {
			return Quote{}, err
		}
		kk := k
		kk.Items = items
		sh := QuoteShipment{
			Seq: len(out.Shipments) + 1, Kitchen: kk, WeightGrams: weight,
			Fee: domain.ShippingFee(rate.Price, weight, rules), Duration: rate.DurationMinutes,
			IceGelPacks: domain.IceGelPacks(int(rate.DurationMinutes), rules.IceGelThresholdMins, rules.IceGelMany, rules.IceGelFew),
		}
		sched, err := q.ListPickupSchedules(ctx, k.ID)
		if err != nil {
			return Quote{}, err
		}
		slots := map[int]string{}
		for _, r := range sched {
			slots[int(r.Weekday)] = r.PickupAt
		}
		buffer := time.Duration(settingJSON(ctx, q, "pickup_buffer_minutes", int(domain.VerifyBuffer.Minutes()))) * time.Minute
		if at, ok := domain.NextPickup(now.Add(buffer), slots, holidaysFor(k.ID)); ok {
			sh.PickupAt = &at
			sh.ShipDayLabel = domain.RelativeDay(now, at)
		}
		out.ShippingTotal += sh.Fee
		out.Shipments = append(out.Shipments, sh)
	}
	out.Total = out.Subtotal + out.ShippingTotal
	banks, err := q.ListActiveBanks(ctx)
	if err != nil {
		return Quote{}, err
	}
	out.Banks = make([]string, len(banks))
	for i, b := range banks {
		out.Banks[i] = b.Bank
	}
	return out, nil
}

// Quote: POST /checkout/quote.
func (s *Shop) Quote(ctx context.Context, userID, addressID uuid.UUID) (Quote, error) {
	cart, err := s.GetCart(ctx, userID)
	if err != nil {
		return Quote{}, err
	}
	return s.plan(ctx, s.Q, userID, addressID, cart, time.Now())
}

type CreatedOrder struct {
	OrderNo string `json:"order_no"`
}

// CreateOrder: kunci stok (FOR UPDATE), hitung ulang, simpan pesanan + kiriman + item, kurangi stok,
// buat kode unik yang belum dipakai pesanan lain yang belum dibayar, kosongkan barang terpilih di keranjang.
// requestKey (Idempotency-Key, boleh kosong): request ulang dengan kunci sama mengembalikan pesanan yang sama.
func (s *Shop) CreateOrder(ctx context.Context, userID, addressID uuid.UUID, expectedTotal int64, requestKey string) (CreatedOrder, error) {
	var res CreatedOrder
	err := s.inTx(ctx, func(q *store.Queries, tx pgx.Tx) error {
		now := time.Now()
		// Kunci keranjang dulu: klik ganda / request paralel dari pembeli yang sama menunggu di sini,
		// lalu membaca keranjang yang sudah dikosongkan request pertama.
		cartID, err := q.LockCart(ctx, userID)
		if err != nil {
			return err
		}
		if requestKey != "" {
			if no, err := q.GetOrderByRequestKey(ctx, store.GetOrderByRequestKeyParams{UserID: userID, Key: requestKey}); err == nil {
				res.OrderNo = no
				return nil
			} else if !isNoRows(err) {
				return err
			}
		}
		lines, err := s.serverLines(ctx, q, userID)
		if err != nil {
			return err
		}
		var ids []uuid.UUID
		for _, l := range lines {
			if l.isSelected() {
				ids = append(ids, l.ProductID)
			}
		}
		if len(ids) == 0 {
			return userErr(422, "cart_empty", "Belum ada barang yang dipilih untuk checkout.")
		}
		if _, err := q.LockProducts(ctx, ids); err != nil {
			return err
		}
		cart, err := s.Resolve(ctx, q, lines)
		if err != nil {
			return err
		}
		// Semua barang terpilih habis direbut pembeli lain (war) → katakan "stok habis", bukan "keranjang kosong".
		if cart.SelectedQty == 0 {
			for _, k := range cart.Kitchens {
				for _, it := range k.Items {
					if !it.Available && it.Reason == "habis" {
						return userErr(409, "sold_out", fmt.Sprintf("Yah, stok %s baru saja habis dipesan pembeli lain.", it.Name))
					}
				}
			}
		}
		// Barang yang tidak tersedia memang tidak ikut checkout (sama seperti di ringkasan).
		// Barang tersedia yang qty-nya harus diturunkan karena stok berkurang → minta pembeli cek ulang.
		for _, k := range cart.Kitchens {
			for _, it := range k.Items {
				if it.Selected && it.Adjusted {
					return userErr(409, "stock_changed", fmt.Sprintf("Stok %s berubah. Cek lagi keranjangmu.", it.Name))
				}
			}
		}
		qt, err := s.plan(ctx, q, userID, addressID, cart, now)
		if err != nil {
			return err
		}
		if expectedTotal != qt.Total {
			return userErr(409, "price_changed", "Harga, stok, atau ongkir berubah. Cek ringkasan terbaru sebelum membuat pesanan.")
		}

		seq, err := q.NextOrderSeq(ctx)
		if err != nil {
			return err
		}
		orderNo := domain.OrderNo(now.In(domain.WIB).Format("060102"), seq)
		addrJSON, _ := json.Marshal(qt.Address)
		deadline := now.Add(time.Duration(qt.DeadlineHours) * time.Hour)

		var order store.CreateOrderRow
		for attempt := 0; ; attempt++ {
			code := 0
			if qt.UniqueCode {
				code = domain.UniqueCode()
			}
			sp, err := tx.Begin(ctx) // savepoint: bentrok nominal tidak membatalkan transaksi
			if err != nil {
				return err
			}
			order, err = q.WithTx(sp).CreateOrder(ctx, store.CreateOrderParams{
				OrderNo: orderNo, UserID: userID, AddressSnapshot: addrJSON, Subtotal: qt.Subtotal,
				ShippingTotal: qt.ShippingTotal, UniqueCode: int32(code), TotalTransfer: qt.Total + int64(code), PayDeadline: deadline,
			})
			var pgErr *pgconn.PgError
			if err != nil && errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "orders_unpaid_total_uniq" && attempt < 20 {
				_ = sp.Rollback(ctx)
				continue
			}
			if err != nil {
				_ = sp.Rollback(ctx)
				return err
			}
			if err := sp.Commit(ctx); err != nil {
				return err
			}
			break
		}

		pos := int32(0)
		for _, sh := range qt.Shipments {
			shipID, err := q.CreateShipment(ctx, store.CreateShipmentParams{
				OrderID: order.ID, KitchenID: sh.Kitchen.ID, Seq: int16(sh.Seq), ShippingCharged: sh.Fee,
				ShipWeightGrams: int32(sh.WeightGrams), DurationMinutes: sh.Duration, IceGelPacks: int16(sh.IceGelPacks),
			})
			if err != nil {
				return err
			}
			hasPreorder := false
			for _, it := range sh.Kitchen.Items {
				var preDays *int16
				if it.Preorder {
					d := it.PreorderDays
					preDays, hasPreorder = &d, true
				}
				if err := q.CreateOrderItem(ctx, store.CreateOrderItemParams{
					OrderID: order.ID, ShipmentID: shipID, ProductID: it.ProductID, ProductName: it.Name,
					VariantLabel: it.NetWeight, UnitPrice: it.Price, Qty: int32(it.Qty), ShipWeightGrams: it.shipWeight * int32(it.Qty), Position: pos,
					PreorderDays: preDays,
				}); err != nil {
					return err
				}
				pos++
				if it.Preorder {
					continue // pre-order tidak mengurangi stok
				}
				st, err := q.DecrementStock(ctx, store.DecrementStockParams{ID: it.ProductID, Qty: int32(it.Qty)})
				if err != nil {
					return err
				}
				if err := StockChanged(ctx, q, it.ProductID, st.KitchenID, st.Name, st.StockBefore, st.Stock, "sistem", "", "pesanan"); err != nil {
					return err
				}
			}
			if hasPreorder {
				if err := q.MarkShipmentPreorder(ctx, shipID); err != nil {
					return err
				}
			}
		}
		if requestKey != "" {
			if err := q.SaveOrderRequestKey(ctx, store.SaveOrderRequestKeyParams{UserID: userID, Key: requestKey, OrderID: order.ID}); err != nil {
				return err
			}
		}
		var ordered []uuid.UUID
		for _, sh := range qt.Shipments {
			for _, it := range sh.Kitchen.Items {
				ordered = append(ordered, it.ProductID)
			}
		}
		if err := q.DeleteCartProducts(ctx, store.DeleteCartProductsParams{CartID: cartID, ProductIds: ordered}); err != nil {
			return err
		}
		total := qt.Total
		if o, err := q.GetOrderForUser(ctx, store.GetOrderForUserParams{OrderNo: order.OrderNo, UserID: userID}); err == nil {
			total = o.TotalTransfer
		}
		link := "/bayar/" + order.OrderNo
		if err := addEvent(ctx, q, eventIn{
			OrderID: order.ID, UserID: userID, Actor: "pembeli", ActorID: &userID, Type: "dibuat",
			Message: fmt.Sprintf("Pesanan dibuat. Menunggu transfer %s.", domain.Rupiah(total)),
			Notify:  &notifyIn{Kind: "pembayaran", Title: "Pesanan dibuat, menunggu transfer", Body: fmt.Sprintf("Transfer %s sebelum %s.", domain.Rupiah(total), domain.DateTimeWIB(deadline)), Link: link},
		}); err != nil {
			return err
		}
		res.OrderNo = order.OrderNo
		return nil
	})
	return res, err
}

type notifyIn struct{ Kind, Title, Body, Link string }

type eventIn struct {
	OrderID    uuid.UUID
	ShipmentID *uuid.UUID
	UserID     uuid.UUID // penerima notifikasi
	Actor      string    // sistem | pembeli | admin
	ActorID    *uuid.UUID
	Type       string
	Message    string
	Notify     *notifyIn
}

// addEvent menulis order_events dan (opsional) notifikasi in-app pembeli.
func addEvent(ctx context.Context, q *store.Queries, e eventIn) error {
	id, err := q.AddOrderEvent(ctx, store.AddOrderEventParams{
		OrderID: e.OrderID, ShipmentID: e.ShipmentID, ActorType: e.Actor, ActorID: e.ActorID, Type: e.Type, Message: e.Message,
	})
	if err != nil || e.Notify == nil {
		return err
	}
	link := e.Notify.Link
	return q.AddNotification(ctx, store.AddNotificationParams{
		UserID: e.UserID, OrderEventID: &id, Kind: e.Notify.Kind, Title: e.Notify.Title, Body: e.Notify.Body, Link: &link,
	})
}

/* ---------- Halaman transfer & status verifikasi ---------- */

type PayItem struct {
	ProductID uuid.UUID `json:"product_id"`
	Name      string    `json:"name"`
	Slug      string    `json:"slug"`
	Image     string    `json:"image"`
	UnitPrice int64     `json:"unit_price"`
	Qty       int32     `json:"qty"`
	Variant   string    `json:"variant"`
}

type PayShipment struct {
	Seq         int16  `json:"seq"`
	KitchenName string `json:"kitchen_name"`
	KitchenCity string `json:"kitchen_city"`
	Fee         int64  `json:"fee"`
	Status      string `json:"status"`
}

type PayBank struct {
	ID          int64  `json:"id"`
	Bank        string `json:"bank"`
	AccountNo   string `json:"account_no"`
	AccountName string `json:"account_name"`
}

type PayProof struct {
	ID           uuid.UUID  `json:"id"`
	Status       string     `json:"status"`
	FileName     string     `json:"file_name"`
	IsPDF        bool       `json:"is_pdf"`
	URL          string     `json:"url,omitempty"`
	SenderBank   string     `json:"sender_bank"`
	SenderName   string     `json:"sender_name"`
	Amount       int64      `json:"amount"`
	RejectReason string     `json:"reject_reason,omitempty"`
	RejectNote   string     `json:"reject_note,omitempty"`
	CreatedAt    time.Time  `json:"created_at"`
	ReviewedAt   *time.Time `json:"reviewed_at,omitempty"`
}

type PayEvent struct {
	Type    string    `json:"type"`
	Message string    `json:"message"`
	At      time.Time `json:"at"`
}

type Payment struct {
	OrderNo           string               `json:"order_no"`
	PaymentStatus     string               `json:"payment_status"`
	Display           domain.DisplayStatus `json:"display"`
	Subtotal          int64                `json:"subtotal"`
	ShippingTotal     int64                `json:"shipping_total"`
	UniqueCode        int32                `json:"unique_code"`
	TotalTransfer     int64                `json:"total_transfer"`
	PayDeadline       time.Time            `json:"pay_deadline"`
	CreatedAt         time.Time            `json:"created_at"`
	PaidAt            *time.Time           `json:"paid_at,omitempty"`
	CancelledReason   string               `json:"cancelled_reason,omitempty"`
	VerificationHours string               `json:"verification_hours"`
	Items             []PayItem            `json:"items"`
	Shipments         []PayShipment        `json:"shipments"`
	Banks             []PayBank            `json:"banks"`
	Proof             *PayProof            `json:"proof"` // bukti terbaru (bukan yang diganti)
	Events            []PayEvent           `json:"events"`
	Address           AddressSnapshot      `json:"address"`
}

// Payment: GET /orders/{no}/payment. Pesanan milik orang lain → 404 (cegah IDOR).
func (s *Shop) Payment(ctx context.Context, userID uuid.UUID, orderNo string) (Payment, error) {
	o, err := s.Q.GetOrderForUser(ctx, store.GetOrderForUserParams{OrderNo: orderNo, UserID: userID})
	if isNoRows(err) {
		return Payment{}, userErr(404, "not_found", "Pesanan tidak ditemukan.")
	} else if err != nil {
		return Payment{}, err
	}
	p := Payment{
		OrderNo: o.OrderNo, PaymentStatus: o.PaymentStatus, Subtotal: o.Subtotal, ShippingTotal: o.ShippingTotal,
		UniqueCode: o.UniqueCode, TotalTransfer: o.TotalTransfer, PayDeadline: o.PayDeadline, CreatedAt: o.CreatedAt, PaidAt: o.PaidAt,
		VerificationHours: settingJSON(ctx, s.Q, "verification_hours", "08.00 – 20.00 WIB"),
		Items:             []PayItem{}, Shipments: []PayShipment{}, Banks: []PayBank{}, Events: []PayEvent{},
	}
	if o.CancelledReason != nil {
		p.CancelledReason = *o.CancelledReason
	}
	_ = json.Unmarshal(o.AddressSnapshot, &p.Address)
	items, err := s.Q.ListOrderItems(ctx, o.ID)
	if err != nil {
		return p, err
	}
	for _, it := range items {
		p.Items = append(p.Items, PayItem{ProductID: it.ProductID, Name: it.ProductName, Slug: it.ProductSlug, Image: s.Img(it.Image), UnitPrice: it.UnitPrice, Qty: it.Qty, Variant: it.VariantLabel})
	}
	ships, err := s.Q.ListOrderShipments(ctx, o.ID)
	if err != nil {
		return p, err
	}
	statuses := make([]string, len(ships))
	for i, sh := range ships {
		statuses[i] = sh.Status
		p.Shipments = append(p.Shipments, PayShipment{Seq: sh.Seq, KitchenName: sh.KitchenName, KitchenCity: sh.KitchenCity, Fee: sh.ShippingCharged, Status: sh.Status})
	}
	p.Display = domain.DeriveDisplayStatus(o.PaymentStatus, statuses)
	banks, err := s.Q.ListActiveBanks(ctx)
	if err != nil {
		return p, err
	}
	for _, b := range banks {
		p.Banks = append(p.Banks, PayBank{ID: b.ID, Bank: b.Bank, AccountNo: b.AccountNo, AccountName: b.AccountName})
	}
	proofs, err := s.Q.ListOrderProofs(ctx, o.ID)
	if err != nil {
		return p, err
	}
	for _, pr := range proofs {
		if pr.Status == "diganti" {
			continue
		}
		pp := &PayProof{
			ID: pr.ID, Status: pr.Status, FileName: proofFileName(pr.ObjectKey, pr.Mime), IsPDF: pr.Mime == "application/pdf",
			SenderBank: pr.SenderBank, SenderName: pr.SenderName, Amount: pr.AmountClaimed, CreatedAt: pr.CreatedAt, ReviewedAt: pr.ReviewedAt,
		}
		if pr.RejectReason != nil {
			pp.RejectReason = *pr.RejectReason
		}
		if pr.RejectNote != nil {
			pp.RejectNote = *pr.RejectNote
		}
		if s.ProofURL != nil {
			if u, err := s.ProofURL(ctx, pr.UploadID); err == nil {
				pp.URL = u
			}
		}
		p.Proof = pp
		break
	}
	evs, err := s.Q.ListOrderEvents(ctx, o.ID)
	if err != nil {
		return p, err
	}
	for _, e := range evs {
		p.Events = append(p.Events, PayEvent{Type: e.Type, Message: e.Message, At: e.At})
	}
	return p, nil
}

// proofFileName: nama tampilan bukti. Nama asli file tidak disimpan (privasi), jadi pakai "bukti-transfer.<ext>".
func proofFileName(key, mime string) string {
	ext := extByMime[mime]
	if ext == "" {
		if i := strings.LastIndex(key, "."); i >= 0 {
			ext = key[i+1:]
		}
	}
	return "bukti-transfer." + ext
}

type ProofIn struct {
	UploadID   uuid.UUID `json:"upload_id"`
	SenderBank string    `json:"sender_bank"`
	SenderName string    `json:"sender_name"`
	Amount     int64     `json:"amount"`
	// Rekening tujuan yang dipilih pembeli (opsional).
	DestBankAccountID *int64 `json:"dest_bank_account_id,omitempty"`
}

// SubmitProof: POST /orders/{no}/payment-proofs. Bukti yang menunggu dicek boleh diganti;
// setelah ditolak, batas waktu TIDAK diperpanjang.
func (s *Shop) SubmitProof(ctx context.Context, userID uuid.UUID, orderNo string, in ProofIn) error {
	return s.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		o, err := q.GetOrderForUpdate(ctx, store.GetOrderForUpdateParams{OrderNo: orderNo, UserID: userID})
		if isNoRows(err) {
			return userErr(404, "not_found", "Pesanan tidak ditemukan.")
		} else if err != nil {
			return err
		}
		replacing := o.PaymentStatus == domain.PayVerifying
		switch o.PaymentStatus {
		case domain.PayWaiting, domain.PayRejected, domain.PayVerifying:
		default:
			return userErr(409, "not_payable", "Pesanan ini tidak sedang menunggu pembayaran.")
		}
		if !replacing && time.Now().After(o.PayDeadline) {
			return userErr(409, "deadline_passed", "Batas transfer sudah lewat. Hubungi WhatsApp Frosmart kalau kamu sudah transfer.")
		}
		up, err := q.GetUpload(ctx, in.UploadID)
		if isNoRows(err) || (err == nil && (up.OwnerType != "user" || up.OwnerID == nil || *up.OwnerID != userID || up.Purpose != "payment_proof")) {
			return userErr(422, "upload_invalid", "File bukti tidak ditemukan. Unggah ulang buktinya.")
		} else if err != nil {
			return err
		}
		if up.Status != "confirmed" {
			return userErr(422, "upload_invalid", "File bukti belum selesai terunggah. Coba lagi.")
		}
		used, err := q.ProofUploadUsed(ctx, in.UploadID)
		if err != nil {
			return err
		}
		if used {
			return userErr(409, "upload_used", "File ini sudah dipakai sebagai bukti. Pilih file lain.")
		}
		if err := q.SupersedeProofs(ctx, o.ID); err != nil {
			return err
		}
		if _, err := q.CreatePaymentProof(ctx, store.CreatePaymentProofParams{
			OrderID: o.ID, UploadID: in.UploadID, SenderBank: in.SenderBank, SenderName: in.SenderName, AmountClaimed: in.Amount, DestBankAccountID: in.DestBankAccountID,
		}); err != nil {
			return err
		}
		if err := q.SetPaymentStatus(ctx, store.SetPaymentStatusParams{ID: o.ID, PaymentStatus: domain.PayVerifying}); err != nil {
			return err
		}
		msg := fmt.Sprintf("Bukti transfer dikirim: %s dari %s (%s).", domain.Rupiah(in.Amount), in.SenderName, in.SenderBank)
		if replacing {
			msg = fmt.Sprintf("Bukti transfer diganti: %s dari %s (%s).", domain.Rupiah(in.Amount), in.SenderName, in.SenderBank)
		}
		return addEvent(ctx, q, eventIn{
			OrderID: o.ID, UserID: userID, Actor: "pembeli", ActorID: &userID, Type: "bukti_dikirim", Message: msg,
			Notify: &notifyIn{Kind: "pembayaran", Title: "Bukti transfer sedang dicek", Body: "Tim Frosmart mencocokkan bukti dengan mutasi rekening.", Link: "/bayar/" + o.OrderNo + "/status"},
		})
	})
}

// ExpireDue membatalkan pesanan yang lewat batas transfer dan mengembalikan stok. Dipanggil job tiap menit.
func (s *Shop) ExpireDue(ctx context.Context, now time.Time) (int, error) {
	n := 0
	err := s.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		rows, err := q.LockExpiredOrders(ctx, now)
		if err != nil {
			return err
		}
		for _, o := range rows {
			if err := q.ExpireOrder(ctx, o.ID); err != nil {
				return err
			}
			if err := q.RestoreOrderStock(ctx, o.ID); err != nil {
				return err
			}
			if err := q.CancelOrderShipments(ctx, o.ID); err != nil {
				return err
			}
			if err := addEvent(ctx, q, eventIn{
				OrderID: o.ID, UserID: o.UserID, Actor: "sistem", Type: "kadaluarsa",
				Message: "Pesanan dibatalkan otomatis karena lewat batas transfer. Stok dikembalikan.",
				Notify:  &notifyIn{Kind: "pesanan", Title: "Pesanan dibatalkan", Body: "Batas transfer " + o.OrderNo + " sudah lewat, pesanan dibatalkan otomatis.", Link: "/pesanan/" + o.OrderNo},
			}); err != nil {
				return err
			}
			n++
		}
		return nil
	})
	return n, err
}
