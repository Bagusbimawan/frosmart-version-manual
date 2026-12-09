package httpapi

// Admin untuk portal penjual v2 (docs/flow.md §7, §8a): pengajuan pencairan dari dapur, permintaan kronologi
// komplain ke dapur, perubahan profil dapur, kendala kiriman dari dapur, catatan untuk dapur.

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

/* ---------- Pengajuan pencairan ---------- */

// GET /admin/payout-requests?status=|riwayat
func (s *Server) adminPayoutRequests(w http.ResponseWriter, r *http.Request) {
	st := r.URL.Query().Get("status")
	if st != "riwayat" {
		st = ""
	}
	rows, err := s.q.AdminPayoutRequests(r.Context(), st)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"items": rows})
}

// POST /admin/payout-requests/{id}/pay {proof_upload_id, mutation_checked} — transfer manual sudah dilakukan.
func (s *Server) adminPayPayoutRequest(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in struct {
		ProofUploadID   string `json:"proof_upload_id"`
		MutationChecked bool   `json:"mutation_checked"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if !in.MutationChecked {
		writeErr(w, r, Validation(map[string]string{"mutation_checked": "Centang dulu bahwa mutasi keluar sudah dicek."}))
		return
	}
	proofID, err := uuid.Parse(in.ProofUploadID)
	if err != nil {
		writeErr(w, r, Validation(map[string]string{"proof": "Unggah bukti transfer dulu."}))
		return
	}
	up, err := s.q.GetUpload(ctx, proofID)
	if err != nil || up.Purpose != "payout_proof" || up.Status != "confirmed" {
		writeErr(w, r, Validation(map[string]string{"proof": "Bukti transfer belum selesai terunggah. Unggah ulang."}))
		return
	}
	a := adminOf(r)
	var pr store.LockPayoutRequestRow
	err = s.shop().Tx(ctx, func(q *store.Queries) error {
		var err error
		pr, err = q.LockPayoutRequest(ctx, id)
		if err != nil {
			return noRows404(err)
		}
		if pr.Status != "diajukan" {
			return NewError(http.StatusConflict, "not_pending", "Pengajuan ini sudah diproses.")
		}
		if err := q.MarkPayoutRequestPaid(ctx, store.MarkPayoutRequestPaidParams{ID: id, ProofUploadID: &proofID, PaidBy: &a.ID}); err != nil {
			return err
		}
		return service.NotifyKitchen(ctx, q, pr.KitchenID, "pencairan", "Pencairan "+pr.RequestNo+" dibayar",
			fmt.Sprintf("%s sudah ditransfer ke rekening terdaftar. Bukti transfer ada di Pencairan & laporan.", domain.Rupiah(pr.Amount)), "/penjual/pencairan")
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "payout_request.pay", "kitchen", pr.KitchenID.String(), map[string]any{"request_no": pr.RequestNo, "amount": pr.Amount, "proof_upload_id": proofID})
	pic := strings.Fields(pr.PicName)
	name := pr.PicName
	if len(pic) > 0 {
		name = pic[0]
	}
	acct := ""
	if pr.PayoutAccountNo != nil {
		acct = deref(maskAccount(pr.PayoutAccountNo))
	}
	text := fmt.Sprintf("Halo %s, pencairan %s sebesar %s untuk %s sudah kami transfer ke %s %s. Bukti transfer bisa dilihat di portal penjual › Pencairan & laporan. Terima kasih. — Admin Frosmart",
		name, pr.RequestNo, domain.Rupiah(pr.Amount), pr.KitchenName, deref(pr.PayoutBank), acct)
	ok(w, map[string]any{"ok": true, "wa": map[string]string{"phone": pr.PicPhone, "text": text}})
}

// POST /admin/payout-requests/{id}/reject {reason} — saldo kembali bisa dicairkan.
func (s *Server) adminRejectPayoutRequest(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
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
	if n := utf8.RuneCountInString(reason); n < 5 || n > 300 {
		writeErr(w, r, Validation(map[string]string{"reason": "Tulis alasan (5–300 karakter) supaya dapur tahu apa yang harus dilakukan."}))
		return
	}
	a := adminOf(r)
	var pr store.LockPayoutRequestRow
	err = s.shop().Tx(ctx, func(q *store.Queries) error {
		var err error
		pr, err = q.LockPayoutRequest(ctx, id)
		if err != nil {
			return noRows404(err)
		}
		if pr.Status != "diajukan" {
			return NewError(http.StatusConflict, "not_pending", "Pengajuan ini sudah diproses.")
		}
		if err := q.RejectPayoutRequest(ctx, store.RejectPayoutRequestParams{ID: id, RejectReason: &reason, RejectedBy: &a.ID}); err != nil {
			return err
		}
		return service.NotifyKitchen(ctx, q, pr.KitchenID, "pencairan", "Pengajuan "+pr.RequestNo+" ditolak", reason+" Saldo kembali bisa diajukan.", "/penjual/pencairan")
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "payout_request.reject", "kitchen", pr.KitchenID.String(), map[string]any{"request_no": pr.RequestNo, "reason": reason})
	ok(w, map[string]any{"ok": true})
}

// GET /admin/payout-requests/{id}/proof
func (s *Server) adminPayoutRequestProof(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	u, err := s.q.AdminPayoutRequestProof(ctx, id)
	if err != nil {
		writeErr(w, r, noRows404(err))
		return
	}
	url, err := s.storage.PresignGet(ctx, u.Bucket, u.ObjectKey, 5*time.Minute)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"url": url})
}

/* ---------- Komplain: minta kronologi dari dapur ---------- */

// POST /admin/complaints/{no}/kitchen-request {note, due_hours}
func (s *Server) adminRequestChronology(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	c, err := s.q.GetComplaintAdmin(ctx, strings.ToUpper(chi.URLParam(r, "no")))
	if err != nil {
		writeErr(w, r, orNotFound(err))
		return
	}
	id := c.ID
	var in struct {
		Note     string `json:"note"`
		DueHours int    `json:"due_hours"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	note := strings.TrimSpace(in.Note)
	fe := map[string]string{}
	if n := utf8.RuneCountInString(note); n < 10 || n > 500 {
		fe["note"] = "Tulis apa yang perlu diceritakan dapur (10–500 karakter)."
	}
	if in.DueHours < 1 || in.DueHours > 72 {
		fe["due_hours"] = "Batas tanggapan 1–72 jam."
	}
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	a := adminOf(r)
	due := time.Now().Add(time.Duration(in.DueHours) * time.Hour)
	var res store.RequestKitchenChronologyRow
	err = s.shop().Tx(ctx, func(q *store.Queries) error {
		var err error
		res, err = q.RequestKitchenChronology(ctx, store.RequestKitchenChronologyParams{ID: id, KitchenRequest: &note, AdminID: &a.ID, KitchenDueAt: &due})
		if errors.Is(err, pgx.ErrNoRows) {
			return NewError(http.StatusConflict, "closed", "Komplain ini sudah selesai.")
		} else if err != nil {
			return err
		}
		return service.NotifyKitchen(ctx, q, res.KitchenID, "komplain", "Admin meminta kronologi "+res.ComplaintNo,
			note+" Tanggapi sebelum "+domain.ShortDeadline(due)+".", "/penjual/komplain?id="+res.ID.String())
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "complaint.kitchen_request", "complaint", id.String(), map[string]any{"note": note, "due_at": due})
	ok(w, map[string]any{"ok": true, "kitchen_due_at": due})
}

/* ---------- Profil dapur dari portal ---------- */

// POST /admin/kitchens/{id}/profile/approve
func (s *Server) adminApproveKitchenProfile(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	err = s.shop().Tx(ctx, func(q *store.Queries) error {
		if _, err := q.ApplyKitchenProfile(ctx, id); errors.Is(err, pgx.ErrNoRows) {
			return NewError(http.StatusConflict, "no_pending", "Tidak ada perubahan profil yang menunggu.")
		} else if err != nil {
			return err
		}
		return service.NotifyKitchen(ctx, q, id, "info", "Perubahan profil disetujui", "Cerita & foto sampul baru sudah tayang di toko.", "/penjual/profil")
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "kitchen.profile_approve", "kitchen", id.String(), nil)
	ok(w, map[string]any{"ok": true})
}

// POST /admin/kitchens/{id}/profile/reject {reason}
func (s *Server) adminRejectKitchenProfile(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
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
	if n := utf8.RuneCountInString(reason); n < 5 || n > 300 {
		writeErr(w, r, Validation(map[string]string{"reason": "Tulis alasan (5–300 karakter)."}))
		return
	}
	err = s.shop().Tx(ctx, func(q *store.Queries) error {
		if _, err := q.RejectKitchenProfile(ctx, store.RejectKitchenProfileParams{ID: id, Reason: &reason}); errors.Is(err, pgx.ErrNoRows) {
			return NewError(http.StatusConflict, "no_pending", "Tidak ada perubahan profil yang menunggu.")
		} else if err != nil {
			return err
		}
		return service.NotifyKitchen(ctx, q, id, "info", "Perubahan profil belum disetujui", reason, "/penjual/profil")
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "kitchen.profile_reject", "kitchen", id.String(), map[string]any{"reason": reason})
	ok(w, map[string]any{"ok": true})
}

/* ---------- Kiriman: kendala & catatan untuk dapur ---------- */

// POST /admin/shipments/{id}/issue/resolve — kendala dari dapur sudah ditangani; kiriman kembali ke Perlu dikemas.
func (s *Server) adminResolveShipmentIssue(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	res, err := s.q.ResolveShipmentIssue(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		writeErr(w, r, NewError(http.StatusConflict, "no_issue", "Tidak ada kendala terbuka di kiriman ini."))
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	a := adminOf(r)
	_, _ = s.q.AddOrderEvent(ctx, store.AddOrderEventParams{OrderID: res.OrderID, ShipmentID: &id, ActorType: "admin", ActorID: &a.ID, Type: "kendala_selesai",
		Message: fmt.Sprintf("Kendala dapur kiriman %d ditangani admin", res.Seq)})
	_ = service.NotifyKitchen(ctx, s.q, res.KitchenID, "info", fmt.Sprintf("Kendala kiriman %d sudah ditangani", res.Seq), "Lanjutkan kemas sesuai arahan admin.", "/penjual/pesanan")
	s.logAct(r, "shipment.issue_resolve", "shipment", id.String(), nil)
	ok(w, map[string]any{"ok": true})
}

// PUT /admin/shipments/{id}/kitchen-note {note} — catatan untuk dapur (tampil di Pesanan masuk).
func (s *Server) adminShipmentKitchenNote(w http.ResponseWriter, r *http.Request) {
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in struct {
		Note string `json:"note"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	note := strings.TrimSpace(in.Note)
	if utf8.RuneCountInString(note) > 300 {
		writeErr(w, r, Validation(map[string]string{"note": "Catatan maksimal 300 karakter."}))
		return
	}
	if err := s.q.SetShipmentKitchenNote(r.Context(), store.SetShipmentKitchenNoteParams{ID: id, KitchenNote: note}); err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "shipment.kitchen_note", "shipment", id.String(), map[string]any{"note": note})
	ok(w, map[string]any{"ok": true})
}
