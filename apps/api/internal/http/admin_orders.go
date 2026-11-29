package httpapi

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

var adminShipTabs = []string{"perlu_kurir", "dikemas", "dikirim", "diterima", "selesai", "dibatalkan"}

// GET /admin/orders?tab=&kitchen=&date=today|tomorrow|all&q=&sort=terdekat|terlama
func (s *Server) adminOrders(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	qs := r.URL.Query()
	tab := qs.Get("tab")
	if !contains(adminShipTabs, tab) {
		tab = "perlu_kurir"
	}
	now := time.Now()
	day := dayStartWIB(now)
	// Filter tanggal jemput: today | tomorrow | all (default).
	only := qs.Get("date") == "today" || qs.Get("date") == "tomorrow"
	if qs.Get("date") == "tomorrow" {
		day = day.AddDate(0, 0, 1)
	}
	wd := int(day.Weekday())
	if wd == 0 {
		wd = 7
	}
	var kitchen *uuid.UUID
	if k, err := uuid.Parse(qs.Get("kitchen")); err == nil {
		kitchen = &k
	}
	sort := qs.Get("sort")
	if sort != "terlama" {
		sort = "terdekat"
	}
	rows, err := s.q.AdminShipmentList(ctx, store.AdminShipmentListParams{
		Weekday: int16(wd), Tab: tab, KitchenID: kitchen, Q: strings.TrimSpace(qs.Get("q")), OnlyDay: only, Day: day, Sort: sort,
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	counts, err := s.q.AdminShipmentTabCounts(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type item struct {
		store.AdminShipmentListRow
		Slot string `json:"slot"`
	}
	items := make([]item, len(rows))
	for i, row := range rows {
		slot := hhmm(row.SlotTime)
		if row.PickupAt != nil {
			slot = row.PickupAt.In(domain.WIB).Format("15.04")
		}
		items[i] = item{AdminShipmentListRow: row, Slot: slot}
	}
	kitchens, err := s.q.ListKitchensPublic(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	opts := make([]map[string]any, len(kitchens))
	for i, k := range kitchens {
		opts[i] = map[string]any{"id": k.ID, "name": k.Name}
	}
	ok(w, map[string]any{"items": items, "counts": counts, "kitchens": opts})
}

// GET /admin/orders/{no} — detail pesanan (A7) + data form kiriman (A3/AM3).
func (s *Server) adminOrderDetail(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	no, err := orderNoParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	o, err := s.q.GetOrderAdmin(ctx, no)
	if err != nil {
		writeErr(w, r, orNotFound(err))
		return
	}
	ships, err := s.fulfillment().ShipmentViews(ctx, s.q, o.ID, true)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	events, err := s.q.ListOrderEventsAdmin(ctx, o.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	notes, err := s.q.ListOrderNotes(ctx, o.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	refunds, err := s.q.ListRefundsForOrder(ctx, o.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var proof map[string]any
	if id, err := s.q.LatestProofIDForOrder(ctx, no); err == nil {
		if p, err := s.q.GetProofAdmin(ctx, id); err == nil {
			url := ""
			size := int64(0)
			if up, err := s.q.GetUpload(ctx, p.UploadID); err == nil {
				url, _ = s.storage.PresignGet(ctx, up.Bucket, up.ObjectKey, 10*time.Minute)
				size = up.SizeBytes
			}
			proof = map[string]any{"id": p.ID, "status": p.Status, "amount": p.AmountClaimed, "sender_bank": p.SenderBank, "sender_name": p.SenderName,
				"dest_bank": p.DestBank, "created_at": p.CreatedAt, "reviewed_at": p.ReviewedAt, "reviewed_by": p.ReviewedByName, "url": url,
				"is_pdf": p.Mime == "application/pdf", "size_bytes": size, "reject_reason": p.RejectReason, "reject_note": p.RejectNote}
		}
	}
	var addr service.AddressSnapshot
	_ = json.Unmarshal(o.AddressSnapshot, &addr)
	var courierActual int64
	for _, sh := range ships {
		if sh.CourierCostActual != nil {
			courierActual += *sh.CourierCostActual
		}
	}
	statuses := make([]string, len(ships))
	for i, sh := range ships {
		statuses[i] = sh.Status
	}
	v := s.verify()
	waUpdate := v.WaDraftFor(ctx, s.q, "pembayaran_diterima", o.BuyerName, o.BuyerPhone, o.OrderNo, map[string]string{"nominal": domain.Rupiah(o.TotalTransfer)})
	waUpdate.TemplateKey = "update_pesanan"
	waUpdate.Text = "Halo " + o.BuyerName + ", update pesanan " + o.OrderNo + ": " + statusSentence(domain.DeriveDisplayStatus(o.PaymentStatus, statuses)) + " Detail: " + s.cfg.WebOrigin + "/pesanan/" + o.OrderNo
	waShip := map[int16]service.WaDraft{}
	for _, sh := range ships {
		if sh.Status == domain.ShipShipped || sh.Status == domain.ShipDelivered {
			hp := ""
			if sh.CourierPhone != nil {
				hp = "0" + strings.TrimPrefix(*sh.CourierPhone, "62")
			}
			waShip[sh.Seq] = v.WaDraftFor(ctx, s.q, "dikirim", o.BuyerName, o.BuyerPhone, o.OrderNo, map[string]string{
				"kurir": deref(sh.CourierName), "hp_kurir": hp, "resi": deref(sh.TrackingNo), "eta": service.LowerFirst(sh.EtaText)})
		}
	}
	cancelReasons := make([]string, 0, len(service.CancelReasons))
	for _, k := range []string{"Stok dapur habis", "Dapur berhalangan", "Alamat di luar jangkauan", "Permintaan pembeli", "Pembayaran tidak bisa dicocokkan", "Lainnya"} {
		cancelReasons = append(cancelReasons, k)
	}
	ok(w, map[string]any{
		"order": map[string]any{
			"order_no": o.OrderNo, "payment_status": o.PaymentStatus, "display": domain.DeriveDisplayStatus(o.PaymentStatus, statuses),
			"subtotal": o.Subtotal, "shipping_total": o.ShippingTotal, "unique_code": o.UniqueCode, "total_transfer": o.TotalTransfer,
			"pay_deadline": o.PayDeadline, "paid_at": o.PaidAt, "verified_by": o.VerifiedByName, "created_at": o.CreatedAt,
			"cancelled_reason": o.CancelledReason, "completed_at": o.CompletedAt, "courier_cost_actual": courierActual,
		},
		"buyer": map[string]any{
			"name": o.BuyerName, "phone": o.BuyerPhone, "phone_masked": domain.MaskPhone(o.BuyerPhone), "email": o.BuyerEmail,
			"since": domain.MonthYear(o.BuyerSince, false), "orders": o.BuyerOrders, "cancelled": o.BuyerCancelled,
			"refund_bank": o.RefundBankName, "refund_account_no": o.RefundAccountNo, "refund_account_name": o.RefundAccountName,
		},
		"address": addr, "shipments": ships, "events": events, "notes": notes, "refunds": refunds, "proof": proof,
		"cancel_reasons": cancelReasons, "wa_update": waUpdate, "wa_shipped": waShip,
	})
}

func statusSentence(d domain.DisplayStatus) string {
	switch d.Key {
	case "bayar":
		return "menunggu pembayaran."
	case "verifikasi":
		return "bukti transfer sedang dicek."
	case "ditolak":
		return "bukti transfer perlu diganti."
	case "diterima":
		return "pembayaran diterima, pesanan diteruskan ke dapur."
	case "dikemas":
		return "dapur sedang mengemas pesananmu."
	case "dikirim":
		return "kiriman sedang diantar."
	case "sampai":
		return "kiriman sudah sampai, mohon dicek."
	case "selesai":
		return "pesanan selesai. Terima kasih!"
	}
	return "pesanan dibatalkan."
}

// PATCH /admin/orders/{no}/shipments/{n}
func (s *Server) adminUpdateShipment(w http.ResponseWriter, r *http.Request) {
	no, err := orderNoParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	n, err := strconv.Atoi(chi.URLParam(r, "n"))
	if err != nil || n < 1 {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in service.ShipmentUpdate
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	res, err := s.fulfillment().UpdateShipment(r.Context(), adminOf(r).ID, no, int16(n), in, clientIP(r))
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, res)
}

type adminCancelReq struct {
	Reason    string `json:"reason"`
	RefundAck bool   `json:"refund_ack"`
}

// POST /admin/orders/{no}/cancel — wajib lewat dialog konfirmasi (dana dikembalikan kalau sudah dibayar).
func (s *Server) adminCancelOrder(w http.ResponseWriter, r *http.Request) {
	no, err := orderNoParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in adminCancelReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	res, err := s.fulfillment().AdminCancel(r.Context(), adminOf(r).ID, no, in.Reason, in.RefundAck, clientIP(r))
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, res)
}

type noteReq struct {
	Body string `json:"body"`
}

// POST /admin/orders/{no}/notes
func (s *Server) adminAddNote(w http.ResponseWriter, r *http.Request) {
	no, err := orderNoParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in noteReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if err := s.fulfillment().AddNote(r.Context(), adminOf(r).ID, no, in.Body, clientIP(r)); err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, map[string]any{"ok": true})
}

func contains(xs []string, x string) bool {
	for _, v := range xs {
		if v == x {
			return true
		}
	}
	return false
}
