package service

import (
	"context"
	"fmt"
	"net/netip"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// RejectReasons: pilihan alasan penolakan bukti (wajib salah satu).
var RejectReasons = []string{
	"Nominal kurang dari tagihan",
	"Dana belum masuk di mutasi",
	"Bukti buram atau terpotong",
	"Rekening tujuan bukan milik Frosmart",
	"Bukti bukan untuk pesanan ini",
	"Lainnya",
}

// UndoWindow: "Batalkan (8)" di toast setelah menerima pembayaran.
const UndoWindow = 15 * time.Second

type WaDraft struct {
	TemplateKey string `json:"template_key"`
	Phone       string `json:"phone"`
	Text        string `json:"text"`
	Entity      string `json:"entity"`
	EntityID    string `json:"entity_id"`
}

// Verify: keputusan admin atas bukti transfer.
type Verify struct {
	Shop      *Shop
	WebOrigin string
}

func (v *Verify) q() *store.Queries { return v.Shop.Q }

// WaDraftFor mengisi template WA (settings.wa_templates) untuk pembeli suatu pesanan.
func (v *Verify) WaDraftFor(ctx context.Context, q *store.Queries, key, name, phone, orderNo string, extra map[string]string) WaDraft {
	tpls := settingJSON(ctx, q, "wa_templates", map[string]string{})
	vars := map[string]string{"nama": name, "no_pesanan": orderNo, "link_pesanan": v.WebOrigin + "/pesanan/" + orderNo}
	for k, val := range extra {
		vars[k] = val
	}
	return WaDraft{TemplateKey: key, Phone: phone, Text: domain.FillTemplate(tpls[key], vars), Entity: "order", EntityID: orderNo}
}

type AcceptResult struct {
	OrderNo      string    `json:"order_no"`
	KitchenCount int       `json:"kitchen_count"`
	BuyerName    string    `json:"buyer_name"`
	UndoUntil    time.Time `json:"undo_until"`
	Wa           WaDraft   `json:"wa"`
}

func (v *Verify) lockPending(ctx context.Context, q *store.Queries, proofID uuid.UUID) (store.Order, error) {
	p, err := q.LockProof(ctx, proofID)
	if isNoRows(err) {
		return store.Order{}, userErr(404, "not_found", "Bukti tidak ditemukan.")
	} else if err != nil {
		return store.Order{}, err
	}
	o, err := q.LockOrderByID(ctx, p.OrderID)
	if err != nil {
		return store.Order{}, err
	}
	if p.Status != "menunggu" || o.PaymentStatus != domain.PayVerifying {
		return store.Order{}, userErr(409, "already_processed", "Bukti ini sudah diproses admin lain. Muat ulang untuk melihat status terbaru.")
	}
	return o, nil
}

// Accept: status jadi "Pembayaran diterima", pesanan diteruskan ke dapur, pembeli dapat notifikasi.
func (v *Verify) Accept(ctx context.Context, adminID, proofID uuid.UUID, mutationChecked bool, ip *netip.Addr) (AcceptResult, error) {
	if !mutationChecked {
		return AcceptResult{}, userErr(422, "mutation_unchecked", "Centang dulu bahwa dana sudah masuk di mutasi rekening.")
	}
	var res AcceptResult
	err := v.Shop.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		o, err := v.lockPending(ctx, q, proofID)
		if err != nil {
			return err
		}
		if err := q.AcceptProof(ctx, store.AcceptProofParams{ID: proofID, ReviewedBy: &adminID}); err != nil {
			return err
		}
		ships, err := q.ListOrderShipments(ctx, o.ID)
		if err != nil {
			return err
		}
		evID, err := q.AddOrderEvent(ctx, store.AddOrderEventParams{
			OrderID: o.ID, ActorType: "admin", ActorID: &adminID, Type: "dibayar",
			Message: fmt.Sprintf("Pembayaran %s diterima. Pesanan diteruskan ke %d dapur.", domain.Rupiah(o.TotalTransfer), len(ships)),
		})
		if err != nil {
			return err
		}
		link := "/pesanan/" + o.OrderNo
		if err := q.AddNotification(ctx, store.AddNotificationParams{
			UserID: o.UserID, OrderEventID: &evID, Kind: "pembayaran", Title: "Pembayaran diterima",
			Body: fmt.Sprintf("Pembayaran %s untuk %s sudah kami terima. Pesanan diteruskan ke dapur.", domain.Rupiah(o.TotalTransfer), o.OrderNo), Link: &link,
		}); err != nil {
			return err
		}
		if err := q.MarkOrderPaid(ctx, store.MarkOrderPaidParams{ID: o.ID, VerifiedBy: &adminID, AcceptedEventID: &evID}); err != nil {
			return err
		}
		// Kabar WA ke dapur menunggu jendela undo lewat supaya tidak terkirim kalau admin membatalkan.
		if err := NotifyKitchensOrderPaid(ctx, q, o.ID, time.Now().Add(UndoWindow)); err != nil {
			return err
		}
		if err := RecordActivity(ctx, q, ActivityEntry{AdminID: adminID, Action: "payment.accept", Entity: "order", EntityID: o.OrderNo,
			Before: map[string]any{"payment_status": o.PaymentStatus}, After: map[string]any{"payment_status": domain.PayPaid, "proof_id": proofID}, IP: ip}); err != nil {
			return err
		}
		u, err := q.GetUser(ctx, o.UserID)
		if err != nil {
			return err
		}
		res = AcceptResult{
			OrderNo: o.OrderNo, KitchenCount: len(ships), BuyerName: u.Name, UndoUntil: time.Now().Add(UndoWindow),
			Wa: v.WaDraftFor(ctx, q, "pembayaran_diterima", u.Name, u.Phone, o.OrderNo, map[string]string{"nominal": domain.Rupiah(o.TotalTransfer)}),
		}
		return nil
	})
	return res, err
}

// UndoAccept: "Batalkan" di toast. Hanya admin yang menerima, dalam UndoWindow, dan belum ada kiriman yang diproses.
func (v *Verify) UndoAccept(ctx context.Context, adminID, proofID uuid.UUID, ip *netip.Addr) error {
	return v.Shop.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		p, err := q.LockProof(ctx, proofID)
		if isNoRows(err) {
			return userErr(404, "not_found", "Bukti tidak ditemukan.")
		} else if err != nil {
			return err
		}
		o, err := q.LockOrderByID(ctx, p.OrderID)
		if err != nil {
			return err
		}
		if p.Status != "diterima" || o.PaymentStatus != domain.PayPaid || o.VerifiedBy == nil || *o.VerifiedBy != adminID ||
			o.PaidAt == nil || time.Since(*o.PaidAt) > UndoWindow+5*time.Second {
			return userErr(409, "undo_expired", "Waktu membatalkan sudah lewat.")
		}
		moved, err := q.CountShipmentsMoved(ctx, o.ID)
		if err != nil {
			return err
		}
		if moved > 0 {
			return userErr(409, "undo_expired", "Kiriman sudah diproses, penerimaan tidak bisa dibatalkan.")
		}
		if o.AcceptedEventID != nil {
			if err := q.DeleteEventNotifications(ctx, o.AcceptedEventID); err != nil {
				return err
			}
		}
		if err := q.ReopenProof(ctx, proofID); err != nil {
			return err
		}
		if err := q.UnmarkOrderPaid(ctx, o.ID); err != nil {
			return err
		}
		if err := q.SkipKitchenWAByLink(ctx, store.SkipKitchenWAByLinkParams{Link: ptrStr(OrderPaidLink(o.OrderNo)), Reason: ptrStr("Pembayaran dibatalkan admin")}); err != nil {
			return err
		}
		if _, err := q.AddOrderEvent(ctx, store.AddOrderEventParams{
			OrderID: o.ID, ActorType: "admin", ActorID: &adminID, Type: "dibayar_dibatalkan",
			Message: "Penerimaan pembayaran dibatalkan admin, bukti kembali dicek.",
		}); err != nil {
			return err
		}
		return RecordActivity(ctx, q, ActivityEntry{AdminID: adminID, Action: "payment.accept_undo", Entity: "order", EntityID: o.OrderNo, IP: ip})
	})
}

type RejectResult struct {
	OrderNo string  `json:"order_no"`
	Wa      WaDraft `json:"wa"`
}

// Reject: alasan wajib. Pembeli unggah ulang sampai batas bayar (tidak diperpanjang), stok tetap ditahan.
func (v *Verify) Reject(ctx context.Context, adminID, proofID uuid.UUID, reason, note string, ip *netip.Addr) (RejectResult, error) {
	valid := false
	for _, r := range RejectReasons {
		valid = valid || r == reason
	}
	if !valid {
		return RejectResult{}, userErr(422, "reason_required", "Pilih alasan supaya pembeli tahu apa yang harus diperbaiki.")
	}
	var res RejectResult
	err := v.Shop.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		o, err := v.lockPending(ctx, q, proofID)
		if err != nil {
			return err
		}
		var notePtr *string
		if note != "" {
			notePtr = &note
		}
		if err := q.RejectProof(ctx, store.RejectProofParams{ID: proofID, RejectReason: &reason, RejectNote: notePtr, ReviewedBy: &adminID}); err != nil {
			return err
		}
		if err := q.SetPaymentStatus(ctx, store.SetPaymentStatusParams{ID: o.ID, PaymentStatus: domain.PayRejected}); err != nil {
			return err
		}
		msg := "Bukti transfer ditolak: " + reason + "."
		if err := addEvent(ctx, q, eventIn{
			OrderID: o.ID, UserID: o.UserID, Actor: "admin", ActorID: &adminID, Type: "bukti_ditolak", Message: msg,
			Notify: &notifyIn{Kind: "pembayaran", Title: "Bukti transfer perlu diganti", Body: fmt.Sprintf("%s Unggah bukti baru sebelum %s.", reason, domain.DateTimeWIB(o.PayDeadline)), Link: "/bayar/" + o.OrderNo + "/status"},
		}); err != nil {
			return err
		}
		if err := RecordActivity(ctx, q, ActivityEntry{AdminID: adminID, Action: "payment.reject", Entity: "order", EntityID: o.OrderNo,
			After: map[string]any{"reason": reason, "note": note, "proof_id": proofID}, IP: ip}); err != nil {
			return err
		}
		u, err := q.GetUser(ctx, o.UserID)
		if err != nil {
			return err
		}
		alasan := reason
		if note != "" {
			alasan = note
		}
		res = RejectResult{OrderNo: o.OrderNo, Wa: v.WaDraftFor(ctx, q, "bukti_ditolak", u.Name, u.Phone, o.OrderNo, map[string]string{
			"alasan": alasan, "batas_waktu": domain.DateTimeWIB(o.PayDeadline), "link_pesanan": v.WebOrigin + "/bayar/" + o.OrderNo,
		})}
		return nil
	})
	return res, err
}
