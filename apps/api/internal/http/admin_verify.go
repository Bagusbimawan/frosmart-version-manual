package httpapi

import (
	"context"
	"fmt"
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

func (s *Server) verify() *service.Verify {
	return &service.Verify{Shop: s.shop(), WebOrigin: s.cfg.WebOrigin}
}

func adminOf(r *http.Request) store.Admin {
	a, _ := AdminFrom(r.Context())
	return a
}

type proofListItem struct {
	ID          uuid.UUID  `json:"id"`
	OrderNo     string     `json:"order_no"`
	BuyerName   string     `json:"buyer_name"`
	Total       int64      `json:"total"`
	Amount      int64      `json:"amount"`
	Diff        int64      `json:"diff"` // dari pembeli − tagihan
	WaitMinutes int        `json:"wait_minutes"`
	Stale       bool       `json:"stale"` // menunggu > 30 menit
	CreatedAt   time.Time  `json:"created_at"`
	ReviewedAt  *time.Time `json:"reviewed_at,omitempty"`
	ShipCount   int32      `json:"ship_count"`
	DestBank    string     `json:"dest_bank,omitempty"`
}

// GET /admin/payment-proofs?status=menunggu|diterima|ditolak&q=&bank=&sort=oldest|newest
func (s *Server) adminListProofs(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	qs := r.URL.Query()
	status := qs.Get("status")
	if status != "diterima" && status != "ditolak" {
		status = "menunggu"
	}
	var bank *int64
	if b, err := strconv.ParseInt(qs.Get("bank"), 10, 64); err == nil {
		bank = &b
	}
	rows, err := s.q.ListProofsAdmin(ctx, store.ListProofsAdminParams{
		Status: status, Q: strings.TrimSpace(qs.Get("q")), BankID: bank, Newest: qs.Get("sort") == "newest",
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	stale := settingInt(ctx, s.q, "proof_reminder_minutes", 30)
	items := make([]proofListItem, len(rows))
	for i, p := range rows {
		wait := int(time.Since(p.CreatedAt).Minutes())
		items[i] = proofListItem{
			ID: p.ID, OrderNo: p.OrderNo, BuyerName: p.BuyerName, Total: p.TotalTransfer, Amount: p.AmountClaimed,
			Diff: p.AmountClaimed - p.TotalTransfer, WaitMinutes: wait, Stale: status == "menunggu" && wait > stale,
			CreatedAt: p.CreatedAt, ReviewedAt: p.ReviewedAt, ShipCount: p.ShipCount, DestBank: deref(p.DestBank),
		}
	}
	waiting, err := s.q.CountWaitingProofs(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	banks, err := s.q.ListActiveBanks(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"items": items, "waiting": waiting.N, "banks": banks, "reject_reasons": service.RejectReasons})
}

func settingInt(ctx context.Context, q *store.Queries, key string, def int) int {
	raw, err := q.GetSetting(ctx, key)
	if err != nil {
		return def
	}
	n, err := strconv.Atoi(strings.TrimSpace(string(raw)))
	if err != nil {
		return def
	}
	return n
}

// GET /admin/verifications/{no} — bukti terbaru untuk pesanan (antrean & detail mobile).
func (s *Server) adminProofDetail(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	no, err := orderNoParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	id, err := s.q.LatestProofIDForOrder(ctx, no)
	if err != nil {
		writeErr(w, r, orNotFound(err))
		return
	}
	p, err := s.q.GetProofAdmin(ctx, id)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	url := ""
	if up, err := s.q.GetUpload(ctx, p.UploadID); err == nil {
		url, _ = s.storage.PresignGet(ctx, up.Bucket, up.ObjectKey, 10*time.Minute)
	}
	banks, err := s.q.ListActiveBanks(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	a := adminOf(r)
	viewers := s.touchPresence(ctx, "order:"+no, a)
	verifier := s.verify()
	remaining := time.Until(p.PayDeadline)
	ok(w, map[string]any{
		"proof": map[string]any{
			"id": p.ID, "status": p.Status, "sender_bank": p.SenderBank, "sender_name": p.SenderName, "amount": p.AmountClaimed,
			"created_at": p.CreatedAt, "reviewed_at": p.ReviewedAt, "reviewed_by": p.ReviewedByName, "reject_reason": p.RejectReason,
			"reject_note": p.RejectNote, "mutation_checked": p.MutationChecked, "url": url, "is_pdf": p.Mime == "application/pdf",
			"dest_bank": p.DestBank, "wait_minutes": int(time.Since(p.CreatedAt).Minutes()),
		},
		"order": map[string]any{
			"order_no": p.OrderNo, "total": p.TotalTransfer, "subtotal": p.Subtotal, "shipping_total": p.ShippingTotal,
			"unique_code": p.UniqueCode, "payment_status": p.PaymentStatus, "pay_deadline": p.PayDeadline,
			"deadline_text": domain.ShortDeadline(p.PayDeadline), "remaining_text": remainingText(remaining),
			"created_at": p.OrderCreatedAt, "paid_at": p.PaidAt, "ship_count": p.ShipCount,
			"buyer_name": p.BuyerName, "buyer_phone": p.BuyerPhone,
		},
		"banks": banks, "reject_reasons": service.RejectReasons, "viewers": viewers,
		"wa": map[string]any{
			"diterima": verifier.WaDraftFor(ctx, s.q, "pembayaran_diterima", p.BuyerName, p.BuyerPhone, p.OrderNo, map[string]string{"nominal": domain.Rupiah(p.TotalTransfer)}),
			"ditolak": verifier.WaDraftFor(ctx, s.q, "bukti_ditolak", p.BuyerName, p.BuyerPhone, p.OrderNo, map[string]string{
				"alasan": deref(p.RejectNote), "batas_waktu": domain.DateTimeWIB(p.PayDeadline), "link_pesanan": s.cfg.WebOrigin + "/bayar/" + p.OrderNo}),
		},
	})
}

func remainingText(d time.Duration) string {
	if d <= 0 {
		return "lewat batas"
	}
	if d < time.Hour {
		return fmt.Sprintf("sisa %d mnt", int(d.Minutes()))
	}
	return fmt.Sprintf("sisa %d jam", int(d.Hours()))
}

// touchPresence mencatat admin yang sedang membuka entitas (Redis, 90 detik) dan mengembalikan admin lain.
func (s *Server) touchPresence(ctx context.Context, key string, a store.Admin) []map[string]any {
	if s.redis == nil {
		return []map[string]any{}
	}
	rk := "presence:" + key
	now := time.Now()
	_ = s.redis.HSet(ctx, rk, a.ID.String(), a.Name+"|"+strconv.FormatInt(now.Unix(), 10)).Err()
	_ = s.redis.Expire(ctx, rk, 10*time.Minute).Err()
	all, err := s.redis.HGetAll(ctx, rk).Result()
	out := []map[string]any{}
	if err != nil {
		return out
	}
	for id, v := range all {
		name, ts, _ := strings.Cut(v, "|")
		sec, _ := strconv.ParseInt(ts, 10, 64)
		if id == a.ID.String() || now.Sub(time.Unix(sec, 0)) > 90*time.Second {
			continue
		}
		out = append(out, map[string]any{"name": name, "since": time.Unix(sec, 0)})
	}
	return out
}

func proofIDParam(r *http.Request) (uuid.UUID, error) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		return uuid.Nil, ErrNotFound
	}
	return id, nil
}

type acceptReq struct {
	MutationChecked bool `json:"mutation_checked"`
}

// POST /admin/payment-proofs/{id}/accept
func (s *Server) adminAcceptProof(w http.ResponseWriter, r *http.Request) {
	id, err := proofIDParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in acceptReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	res, err := s.verify().Accept(r.Context(), adminOf(r).ID, id, in.MutationChecked, clientIP(r))
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, res)
}

// POST /admin/payment-proofs/{id}/undo — "Batalkan (8)" setelah menerima.
func (s *Server) adminUndoAccept(w http.ResponseWriter, r *http.Request) {
	id, err := proofIDParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if err := s.verify().UndoAccept(r.Context(), adminOf(r).ID, id, clientIP(r)); err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, map[string]any{"ok": true})
}

type rejectReq struct {
	Reason string `json:"reason"`
	Note   string `json:"note"`
}

// POST /admin/payment-proofs/{id}/reject — alasan wajib.
func (s *Server) adminRejectProof(w http.ResponseWriter, r *http.Request) {
	id, err := proofIDParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in rejectReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	in.Note = strings.TrimSpace(in.Note)
	if utf8.RuneCountInString(in.Note) > 500 {
		writeErr(w, r, Validation(map[string]string{"note": "Catatan maksimal 500 karakter."}))
		return
	}
	if in.Reason == "" {
		writeErr(w, r, Validation(map[string]string{"reason": "Pilih alasan supaya pembeli tahu apa yang harus diperbaiki."}))
		return
	}
	if in.Reason == "Lainnya" && in.Note == "" {
		writeErr(w, r, Validation(map[string]string{"note": "Tulis catatan untuk pembeli."}))
		return
	}
	res, err := s.verify().Reject(r.Context(), adminOf(r).ID, id, in.Reason, in.Note, clientIP(r))
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, res)
}

type waLogReq struct {
	TemplateKey string `json:"template_key"`
	Phone       string `json:"phone"`
	Text        string `json:"text"`
	Entity      string `json:"entity"`
	EntityID    string `json:"entity_id"`
}

// POST /admin/wa-logs — dicatat sebagai "WA dibuka" (sistem tidak tahu apakah pesan terkirim).
func (s *Server) adminWaLog(w http.ResponseWriter, r *http.Request) {
	var in waLogReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	phone, okP := domain.NormalizePhone(in.Phone)
	if !okP || in.TemplateKey == "" || in.Entity == "" || in.EntityID == "" || utf8.RuneCountInString(in.Text) > 4000 {
		writeErr(w, r, Validation(map[string]string{"phone": "Data WA tidak lengkap."}))
		return
	}
	row, err := s.q.InsertWaLog(r.Context(), store.InsertWaLogParams{
		AdminID: adminOf(r).ID, TemplateKey: in.TemplateKey, ToPhone: phone, Text: in.Text, Entity: in.Entity, EntityID: in.EntityID,
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"id": row.ID, "opened_at": row.OpenedAt, "label": "WA dibuka"})
}

/* ---------- Dashboard ---------- */

func dayStartWIB(now time.Time) time.Time {
	n := now.In(domain.WIB)
	return time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, domain.WIB)
}

// GET /admin/dashboard
func (s *Server) adminDashboard(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	now := time.Now()
	ds := dayStartWIB(now)
	c, err := s.q.DashboardCounts(ctx, &ds)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	waiting, err := s.q.CountWaitingProofs(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	queue, err := s.q.DashboardQueue(ctx, 8)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	pickups, err := s.q.PickupsToday(ctx, int16(domain.TodayWeekdayWIB(now)))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	firstPickup := ""
	for _, p := range pickups {
		if p.NotBooked > 0 {
			firstPickup = hhmm(p.PickupAt)
			break
		}
	}
	type qItem struct {
		store.DashboardQueueRow
		Wa *service.WaDraft `json:"wa,omitempty"`
	}
	items := make([]qItem, len(queue))
	v := s.verify()
	for i, q := range queue {
		items[i] = qItem{DashboardQueueRow: q}
		if q.Kind == "ingatkan_bayar" {
			d := v.WaDraftFor(ctx, s.q, "pengingat_bayar", q.BuyerName, q.BuyerPhone, q.OrderNo, map[string]string{
				"nominal": domain.Rupiah(q.TotalTransfer), "batas_waktu": domain.DateTimeWIB(q.PayDeadline), "link_pesanan": s.cfg.WebOrigin + "/bayar/" + q.OrderNo})
			items[i].Wa = &d
		}
	}
	type pick struct {
		store.PickupsTodayRow
		Time string `json:"time"`
	}
	pk := make([]pick, len(pickups))
	for i, p := range pickups {
		pk[i] = pick{PickupsTodayRow: p, Time: hhmm(p.PickupAt)}
	}
	var complaintDue *time.Time
	if c.ComplaintDue.Year() > 1970 {
		complaintDue = &c.ComplaintDue
	}
	oldest := 0
	if waiting.N > 0 {
		oldest = int(time.Since(waiting.Oldest).Minutes())
	}
	ok(w, map[string]any{
		"today": now, "verify_waiting": waiting.N, "verify_oldest_minutes": oldest,
		"need_courier": c.NeedCourier, "first_pickup": firstPickup,
		"in_transit": c.InTransit, "in_transit_no_temp": c.InTransitNoTemp,
		"paid_today_sum": c.PaidTodaySum, "paid_today_count": c.PaidTodayCount,
		"new_orders_today": c.NewOrdersToday, "avg_verify_minutes": int(c.AvgVerifyMinutes + 0.5),
		"open_complaints": c.OpenComplaints, "complaint_due": complaintDue, "new_applications": c.NewApplications,
		"queue": items, "pickups": pk,
	})
}

func hhmm(t string) string {
	if len(t) >= 5 {
		return strings.Replace(t[:5], ":", ".", 1)
	}
	return t
}

// GET /admin/badges — angka di sidebar & bottom nav.
func (s *Server) adminBadges(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	b, err := s.q.AdminBadges(ctx, int32(settingInt(ctx, s.q, "proof_reminder_minutes", 30)))
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, b)
}
