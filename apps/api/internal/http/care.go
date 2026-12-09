package httpapi

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func (s *Server) care() *service.Care {
	return &service.Care{Shop: s.shop(), WebOrigin: s.cfg.WebOrigin}
}

/* ---------- Pembeli: lapor masalah ---------- */

// GET /orders/{no}/complaint-form
func (s *Server) complaintForm(w http.ResponseWriter, r *http.Request) {
	no, err := orderNoParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ships, cats, err := s.care().ComplaintForm(r.Context(), me(r).ID, no)
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, map[string]any{"order_no": no, "shipments": ships, "categories": cats,
		"window_hours": settingInt(r.Context(), s.q, "complaint_window_hours", 48), "response_hours": settingInt(r.Context(), s.q, "complaint_response_hours", 24)})
}

// POST /orders/{no}/complaints
func (s *Server) createComplaint(w http.ResponseWriter, r *http.Request) {
	no, err := orderNoParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in service.ComplaintIn
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	cno, err := s.care().CreateComplaint(r.Context(), me(r).ID, no, in)
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"complaint_no": cno})
}

/* ---------- Admin: komplain & refund ---------- */

// GET /admin/complaints?status=baru|diproses|selesai|ditolak&q=&cause=
func (s *Server) adminComplaints(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	qs := r.URL.Query()
	status := qs.Get("status")
	if !contains([]string{"baru", "diproses", "selesai", "ditolak"}, status) {
		status = "baru"
	}
	rows, err := s.q.AdminListComplaints(ctx, store.AdminListComplaintsParams{Status: status, Q: strings.TrimSpace(qs.Get("q")), Cause: qs.Get("cause")})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	counts, err := s.q.AdminComplaintCounts(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	refunds, err := s.q.AdminListCancelRefunds(ctx, "menunggu")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"items": rows, "counts": counts, "causes": service.ComplaintCauses, "cancel_refunds": refunds})
}

// GET /admin/complaints/{no}
func (s *Server) adminComplaintDetail(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	no := strings.ToUpper(chi.URLParam(r, "no"))
	c, err := s.q.GetComplaintAdmin(ctx, no)
	if err != nil {
		writeErr(w, r, orNotFound(err))
		return
	}
	photos, err := s.q.ListComplaintPhotos(ctx, c.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	urls := []string{}
	for _, p := range photos {
		if u, err := s.storage.PresignGet(ctx, p.Bucket, p.ObjectKey, 15*time.Minute); err == nil {
			urls = append(urls, u)
		}
	}
	temps, err := s.q.ListShipmentTemps(ctx, c.ShipmentID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type tv struct {
		Stage string    `json:"stage"`
		Text  string    `json:"text"`
		TempC float64   `json:"temp_c"`
		Safe  bool      `json:"safe"`
		At    time.Time `json:"at"`
	}
	tl := []tv{}
	hot := false
	for _, t := range temps {
		tl = append(tl, tv{Stage: t.Stage, Text: domain.Temp(t.TempC), TempC: t.TempC, Safe: domain.TempSafe(t.TempC), At: t.At})
		if t.Stage != "tiba" && !domain.TempSafe(t.TempC) {
			hot = true
		}
	}
	items, err := s.q.ListOrderItemsByShipment(ctx, c.OrderID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type iv struct {
		ID        uuid.UUID `json:"id"`
		Name      string    `json:"name"`
		Qty       int32     `json:"qty"`
		UnitPrice int64     `json:"unit_price"`
		Affected  bool      `json:"affected"`
	}
	its := []iv{}
	for _, it := range items {
		if it.ShipmentID != c.ShipmentID {
			continue
		}
		aff := len(c.AffectedItemIds) == 0
		for _, a := range c.AffectedItemIds {
			aff = aff || a == it.ID
		}
		its = append(its, iv{ID: it.ID, Name: it.ProductName, Qty: it.Qty, UnitPrice: it.UnitPrice, Affected: aff})
	}
	var actual *int
	if c.ShippedAt != nil && c.DeliveredAt != nil {
		m := int(c.DeliveredAt.Sub(*c.ShippedAt).Minutes())
		actual = &m
	}
	rules := domain.ShippingRules{IceGelThresholdMins: 120, IceGelMany: 3, IceGelFew: 2}
	if raw, err := s.q.GetSetting(ctx, "shipping_rules"); err == nil {
		_ = json.Unmarshal(raw, &rules)
	}
	var refund any
	cid := c.ID
	if rf, err := s.q.GetComplaintRefund(ctx, &cid); err == nil {
		refund = map[string]any{"id": rf.ID, "amount": rf.Amount, "status": rf.Status, "liable_party": rf.LiableParty, "transferred_at": rf.TransferredAt}
	}
	banks, err := s.q.ListActiveBanks(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	full := service.AffectedTotal(items, c.ShipmentID, c.AffectedItemIds)
	firstName := strings.Split(c.BuyerName, " ")[0]
	// Kronologi dari dapur (portal penjual) — diminta admin, dijawab dapur.
	kphotos := []string{}
	if rows, err := s.q.UploadImageKeys(ctx, c.KitchenResponsePhotoIds); err == nil {
		for _, x := range rows {
			if u := s.privURL(ctx, x.Image); u != "" {
				kphotos = append(kphotos, u)
			}
		}
	}
	kitchenChronology := map[string]any{"request": c.KitchenRequest, "requested_at": c.KitchenRequestedAt, "due_at": c.KitchenDueAt,
		"response": c.KitchenResponse, "responded_at": c.KitchenRespondedAt, "photos": kphotos}
	ok(w, map[string]any{
		"kitchen_chronology": kitchenChronology,
		"complaint": map[string]any{
			"no": c.ComplaintNo, "status": c.Status, "category": c.Category, "message": c.Message, "temp_reported": c.TempReportedC,
			"created_at": c.CreatedAt, "due_at": c.DueAt, "decision": c.Decision, "liable_party": c.LiableParty, "cause": c.Cause,
			"decision_note": c.DecisionNote, "reply_message": c.ReplyMessage, "refund_amount": c.RefundAmount,
			"decided_by": c.DecidedByName, "decided_at": c.DecidedAt, "closed_at": c.ClosedAt, "photos": urls,
		},
		"order": map[string]any{"order_no": c.OrderNo, "seq": c.Seq},
		"buyer": map[string]any{"name": c.BuyerName, "phone": c.BuyerPhone, "phone_masked": domain.MaskPhone(c.BuyerPhone), "refund_bank": c.RefundBankName, "refund_account_no": c.RefundAccountNo, "refund_account_name": c.RefundAccountName},
		"shipment": map[string]any{"kitchen_name": c.KitchenName, "courier_name": c.CourierName, "courier_phone_masked": domain.MaskPhone(deref(c.CourierPhone)),
			"duration_minutes": c.DurationMinutes, "actual_minutes": actual, "ice_gel_packs": c.IceGelPacks,
			"ice_gel_standard": domain.IceGelPacks(int(c.DurationMinutes), rules.IceGelThresholdMins, rules.IceGelMany, rules.IceGelFew), "temps": tl, "hot_in_transit": hot},
		"items": its, "full_amount": full, "refund": refund, "banks": banks,
		"causes": service.ComplaintCauses, "liable_parties": service.LiableParties,
		"suggest_message": "Halo " + firstName + ", mohon maaf atas kendala pesanan " + c.OrderNo + ". Kami proses refund " + domain.Rupiah(full) + " ke rekeningmu paling lambat 1×24 jam kerja.",
	})
}

// POST /admin/complaints/{no}/decide
func (s *Server) adminDecideComplaint(w http.ResponseWriter, r *http.Request) {
	var in service.DecisionIn
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	res, err := s.care().Decide(r.Context(), adminOf(r).ID, strings.ToUpper(chi.URLParam(r, "no")), in, clientIP(r))
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, res)
}

// POST /admin/complaints/{no}/close · /reopen
func (s *Server) adminCloseComplaint(w http.ResponseWriter, r *http.Request) {
	s.setComplaintOpen(w, r, false)
}
func (s *Server) adminReopenComplaint(w http.ResponseWriter, r *http.Request) {
	s.setComplaintOpen(w, r, true)
}
func (s *Server) setComplaintOpen(w http.ResponseWriter, r *http.Request, open bool) {
	if err := s.care().SetComplaintOpen(r.Context(), adminOf(r).ID, strings.ToUpper(chi.URLParam(r, "no")), open, clientIP(r)); err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, map[string]any{"ok": true})
}

// GET /admin/refunds/{id} — refund pembatalan (tanpa komplain).
func (s *Server) adminRefundDetail(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	rf, err := s.q.GetRefundAdmin(r.Context(), id)
	if err != nil {
		writeErr(w, r, orNotFound(err))
		return
	}
	banks, err := s.q.ListActiveBanks(r.Context())
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var acct map[string]string
	_ = json.Unmarshal(rf.ToAccount, &acct)
	ok(w, map[string]any{"id": rf.ID, "amount": rf.Amount, "status": rf.Status, "order_no": rf.OrderNo, "buyer_name": rf.BuyerName,
		"to_account": acct, "banks": banks, "created_at": rf.CreatedAt, "liable_party": rf.LiableParty})
}

// POST /admin/refunds/{id}/transfer
func (s *Server) adminTransferRefund(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in service.RefundTransferIn
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	wa, err := s.care().TransferRefund(r.Context(), adminOf(r).ID, id, in, clientIP(r))
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, map[string]any{"wa": wa})
}

/* ---------- Admin: pembeli ---------- */

// GET /admin/buyers?q=&status=&sort=
func (s *Server) adminBuyers(w http.ResponseWriter, r *http.Request) {
	qs := r.URL.Query()
	rows, err := s.q.AdminListBuyers(r.Context(), store.AdminListBuyersParams{Q: strings.TrimSpace(qs.Get("q")), Status: qs.Get("status"), Sort: qs.Get("sort")})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type item struct {
		store.AdminListBuyersRow
		PhoneMasked string     `json:"phone_masked"`
		LastOrderAt *time.Time `json:"last_order_at"`
	}
	items := make([]item, len(rows))
	for i, b := range rows {
		items[i] = item{AdminListBuyersRow: b, PhoneMasked: domain.MaskPhone(b.Phone), LastOrderAt: epochNil(b.LastOrder)}
	}
	ok(w, map[string]any{"items": items})
}

// GET /admin/buyers/{id}
func (s *Server) adminBuyerDetail(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	b, err := s.q.AdminBuyerDetail(ctx, id)
	if err != nil {
		writeErr(w, r, orNotFound(err))
		return
	}
	orders, err := s.q.AdminBuyerRecentOrders(ctx, id)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type ov struct {
		OrderNo string               `json:"order_no"`
		Total   int64                `json:"total"`
		At      time.Time            `json:"at"`
		Display domain.DisplayStatus `json:"display"`
	}
	ovs := make([]ov, len(orders))
	for i, o := range orders {
		ovs[i] = ov{OrderNo: o.OrderNo, Total: o.TotalTransfer, At: o.CreatedAt, Display: domain.DeriveDisplayStatus(o.PaymentStatus, o.ShipStatuses)}
	}
	ok(w, map[string]any{
		"id": b.ID, "name": b.Name, "phone": b.Phone, "phone_masked": domain.MaskPhone(b.Phone), "email": b.Email, "status": b.Status,
		"blocked_reason": b.BlockedReason, "since": b.CreatedAt, "address_count": b.AddressCount, "default_city": b.DefaultCity,
		"orders": b.Orders, "expired": b.Expired, "cancelled": b.Cancelled, "complaints": b.Complaints, "avg_pay_minutes": int(b.AvgPayMinutes + 0.5),
		"admin_note": b.AdminNote, "recent_orders": ovs,
	})
}

type buyerNoteReq struct {
	Note string `json:"note"`
}

// PUT /admin/buyers/{id}/note
func (s *Server) adminBuyerNote(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in buyerNoteReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if utf8.RuneCountInString(in.Note) > 1000 {
		writeErr(w, r, Validation(map[string]string{"note": "Catatan maksimal 1000 karakter."}))
		return
	}
	if err := s.q.UpdateBuyerNote(r.Context(), store.UpdateBuyerNoteParams{ID: id, AdminNote: strings.TrimSpace(in.Note)}); err != nil {
		writeErr(w, r, err)
		return
	}
	_ = service.RecordActivity(r.Context(), s.q, service.ActivityEntry{AdminID: adminOf(r).ID, Action: "buyer.note", Entity: "user", EntityID: id.String(), IP: clientIP(r)})
	ok(w, map[string]any{"ok": true})
}

type blockReq struct {
	Blocked bool   `json:"blocked"`
	Reason  string `json:"reason"`
}

// POST /admin/buyers/{id}/block — blokir sementara / buka blokir (dengan dialog konfirmasi di UI).
func (s *Server) adminBlockBuyer(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in blockReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	status, reason := "aktif", (*string)(nil)
	if in.Blocked {
		in.Reason = strings.TrimSpace(in.Reason)
		if in.Reason == "" {
			writeErr(w, r, Validation(map[string]string{"reason": "Tulis alasan blokir."}))
			return
		}
		status, reason = "diblokir", &in.Reason
	}
	if err := s.q.SetBuyerBlocked(r.Context(), store.SetBuyerBlockedParams{ID: id, Status: status, BlockedReason: reason}); err != nil {
		writeErr(w, r, err)
		return
	}
	_ = service.RecordActivity(r.Context(), s.q, service.ActivityEntry{AdminID: adminOf(r).ID, Action: "buyer." + map[bool]string{true: "block", false: "unblock"}[in.Blocked],
		Entity: "user", EntityID: id.String(), After: map[string]any{"reason": in.Reason}, IP: clientIP(r)})
	ok(w, map[string]any{"status": status})
}

/* ---------- Admin: ulasan ---------- */

// GET /admin/reviews?status=tinjau|tayang|disembunyikan&rating=&kitchen=
func (s *Server) adminReviews(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	qs := r.URL.Query()
	status := qs.Get("status")
	if !contains([]string{"tinjau", "tayang", "disembunyikan"}, status) {
		status = "tinjau"
	}
	rating, _ := strconv.Atoi(qs.Get("rating"))
	var kitchen *uuid.UUID
	if k, err := uuid.Parse(qs.Get("kitchen")); err == nil {
		kitchen = &k
	}
	rows, err := s.q.AdminListReviews(ctx, store.AdminListReviewsParams{Status: status, Rating: int32(rating), KitchenID: kitchen})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	counts, err := s.q.AdminReviewCounts(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type item struct {
		store.AdminListReviewsRow
		ProductImage string   `json:"product_image"`
		Photos       []string `json:"photos"`
	}
	items := make([]item, len(rows))
	for i, rv := range rows {
		it := item{AdminListReviewsRow: rv, ProductImage: s.img(rv.ProductImage), Photos: []string{}}
		if len(rv.PhotoUploadIds) > 0 {
			if ups, err := s.q.GetUploadsByIDs(ctx, rv.PhotoUploadIds); err == nil {
				for _, u := range ups {
					if url, err := s.storage.PresignGet(ctx, u.Bucket, u.ObjectKey, 15*time.Minute); err == nil {
						it.Photos = append(it.Photos, url)
					}
				}
			}
		}
		items[i] = it
	}
	kitchens, err := s.q.ListKitchensPublic(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ks := make([]map[string]any, len(kitchens))
	for i, k := range kitchens {
		ks[i] = map[string]any{"id": k.ID, "name": k.Name}
	}
	ok(w, map[string]any{"items": items, "counts": counts, "kitchens": ks})
}

// POST /admin/reviews/{id}/publish · /hide
func (s *Server) adminPublishReview(w http.ResponseWriter, r *http.Request) {
	s.moderate(w, r, "tayang")
}
func (s *Server) adminHideReview(w http.ResponseWriter, r *http.Request) {
	s.moderate(w, r, "disembunyikan")
}
func (s *Server) moderate(w http.ResponseWriter, r *http.Request, status string) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	if err := s.care().ModerateReview(r.Context(), adminOf(r).ID, id, status, clientIP(r)); err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, map[string]any{"status": status})
}

type replyReq struct {
	Text string `json:"text"`
}

// POST /admin/reviews/{id}/reply — "Balas sebagai Frosmart" (tayang di bawah ulasan).
func (s *Server) adminReplyReview(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in replyReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	in.Text = strings.TrimSpace(in.Text)
	if n := utf8.RuneCountInString(in.Text); n < 2 || n > 500 {
		writeErr(w, r, Validation(map[string]string{"text": "Tulis balasan (2–500 karakter)."}))
		return
	}
	a := adminOf(r)
	if err := s.q.ReplyReview(r.Context(), store.ReplyReviewParams{ID: id, AdminReply: &in.Text, RepliedBy: &a.ID}); err != nil {
		writeErr(w, r, err)
		return
	}
	_ = service.RecordActivity(r.Context(), s.q, service.ActivityEntry{AdminID: a.ID, Action: "review.reply", Entity: "review", EntityID: id.String(), IP: clientIP(r)})
	ok(w, map[string]any{"ok": true})
}
