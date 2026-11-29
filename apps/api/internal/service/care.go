package service

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/netip"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// ComplaintCategories: pilihan "Masalah" di form komplain pembeli.
var ComplaintCategories = []string{
	"Produk mencair saat tiba",
	"Kemasan bocor atau rusak",
	"Jumlah kurang",
	"Produk tidak sesuai pesanan",
	"Rasa atau kualitas tidak sesuai",
	"Lainnya",
}

// ComplaintCauses: kategori penyebab (keputusan admin, untuk laporan).
var ComplaintCauses = []string{
	"Pengiriman terlambat", "Kemasan dapur kurang rapat", "Ice gel kurang", "Salah kemas di dapur", "Kualitas produk", "Kesalahan pembeli", "Lainnya",
}

// LiableParties: penanggung biaya refund.
var LiableParties = map[string]string{"mitra_logistik": "Mitra logistik (klaim)", "dapur": "Dapur", "frosmart": "Frosmart"}

// Care: komplain, refund, pembeli, ulasan.
type Care struct {
	Shop      *Shop
	WebOrigin string
}

/* ---------- Pembeli: lapor masalah ---------- */

type ComplaintIn struct {
	ShipmentSeq  int16       `json:"shipment_seq"`
	Category     string      `json:"category"`
	Message      string      `json:"message"`
	TempReported *float64    `json:"temp_reported"`
	ItemIDs      []uuid.UUID `json:"item_ids"`
	PhotoIDs     []uuid.UUID `json:"photo_upload_ids"`
}

type ComplaintFormShipment struct {
	Seq         int16               `json:"seq"`
	KitchenName string              `json:"kitchen_name"`
	DeliveredAt *time.Time          `json:"delivered_at"`
	Eligible    bool                `json:"eligible"`
	Reason      string              `json:"reason,omitempty"`
	Items       []ComplaintFormItem `json:"items"`
}

type ComplaintFormItem struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"`
	Qty       int32     `json:"qty"`
	UnitPrice int64     `json:"unit_price"`
}

// ComplaintForm: data form "Laporkan masalah" (kiriman mana yang masih bisa dilaporkan).
func (c *Care) ComplaintForm(ctx context.Context, userID uuid.UUID, orderNo string) ([]ComplaintFormShipment, []string, error) {
	q := c.Shop.Q
	o, err := q.GetOrderForUser(ctx, store.GetOrderForUserParams{OrderNo: orderNo, UserID: userID})
	if isNoRows(err) {
		return nil, nil, userErr(404, "not_found", "Pesanan tidak ditemukan.")
	} else if err != nil {
		return nil, nil, err
	}
	ships, err := q.ComplaintEligibleShipments(ctx, o.ID)
	if err != nil {
		return nil, nil, err
	}
	items, err := q.ListOrderItemsByShipment(ctx, o.ID)
	if err != nil {
		return nil, nil, err
	}
	window := time.Duration(settingJSON(ctx, q, "complaint_window_hours", 48)) * time.Hour
	out := []ComplaintFormShipment{}
	for _, s := range ships {
		f := ComplaintFormShipment{Seq: s.Seq, KitchenName: s.KitchenName, DeliveredAt: s.DeliveredAt, Eligible: true, Items: []ComplaintFormItem{}}
		switch {
		case s.HasOpen:
			f.Eligible, f.Reason = false, "Sudah ada laporan yang sedang ditangani."
		case s.DeliveredAt != nil && time.Since(*s.DeliveredAt) > window:
			f.Eligible, f.Reason = false, fmt.Sprintf("Lewat batas %d×24 jam setelah diterima.", int(window.Hours()/24))
		}
		for _, it := range items {
			if it.ShipmentID == s.ID {
				f.Items = append(f.Items, ComplaintFormItem{ID: it.ID, Name: it.ProductName, Qty: it.Qty, UnitPrice: it.UnitPrice})
			}
		}
		out = append(out, f)
	}
	return out, ComplaintCategories, nil
}

func (c *Care) CreateComplaint(ctx context.Context, userID uuid.UUID, orderNo string, in ComplaintIn) (string, error) {
	fe := FieldErrors{}
	if !contains(ComplaintCategories, in.Category) {
		fe["category"] = "Pilih masalahnya."
	}
	in.Message = strings.TrimSpace(in.Message)
	if n := utf8.RuneCountInString(in.Message); n < 10 || n > 1000 {
		fe["message"] = "Ceritakan masalahnya (10–1000 karakter)."
	}
	if len(in.PhotoIDs) < 1 || len(in.PhotoIDs) > 3 {
		fe["photos"] = "Lampirkan 1–3 foto kemasan atau produk."
	}
	if in.TempReported != nil && (*in.TempReported < -40 || *in.TempReported > 40) {
		fe["temp_reported"] = "Suhu tidak wajar."
	}
	if len(fe) > 0 {
		return "", fe
	}
	var no string
	err := c.Shop.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		o, err := q.GetOrderForUpdate(ctx, store.GetOrderForUpdateParams{OrderNo: orderNo, UserID: userID})
		if isNoRows(err) {
			return userErr(404, "not_found", "Pesanan tidak ditemukan.")
		} else if err != nil {
			return err
		}
		ships, err := q.ComplaintEligibleShipments(ctx, o.ID)
		if err != nil {
			return err
		}
		var target *store.ComplaintEligibleShipmentsRow
		for i := range ships {
			if ships[i].Seq == in.ShipmentSeq {
				target = &ships[i]
			}
		}
		window := time.Duration(settingJSON(ctx, q, "complaint_window_hours", 48)) * time.Hour
		switch {
		case target == nil:
			return FieldErrors{"shipment_seq": "Kiriman ini belum sampai, jadi belum bisa dilaporkan."}
		case target.HasOpen:
			return userErr(409, "already_open", "Kiriman ini sudah punya laporan yang sedang ditangani.")
		case target.DeliveredAt != nil && time.Since(*target.DeliveredAt) > window:
			return userErr(409, "window_passed", "Batas waktu laporan sudah lewat. Hubungi WhatsApp Frosmart.")
		}
		items, err := q.ListOrderItemsByShipment(ctx, o.ID)
		if err != nil {
			return err
		}
		for _, id := range in.ItemIDs {
			okItem := false
			for _, it := range items {
				okItem = okItem || (it.ID == id && it.ShipmentID == target.ID)
			}
			if !okItem {
				return FieldErrors{"item_ids": "Pilih produk dari kiriman ini."}
			}
		}
		for _, pid := range in.PhotoIDs {
			up, err := q.GetUpload(ctx, pid)
			if err != nil || up.OwnerType != "user" || up.OwnerID == nil || *up.OwnerID != userID || up.Purpose != "complaint_photo" || up.Status != "confirmed" {
				return FieldErrors{"photos": "Foto belum selesai terunggah. Unggah ulang."}
			}
		}
		seq, err := q.NextComplaintSeq(ctx)
		if err != nil {
			return err
		}
		no = fmt.Sprintf("KMP-%s-%04d", time.Now().In(domain.WIB).Format("060102"), seq%10000)
		due := time.Now().Add(time.Duration(settingJSON(ctx, q, "complaint_response_hours", 24)) * time.Hour)
		var temp *float64
		if in.TempReported != nil {
			t := math.Round(*in.TempReported*10) / 10
			temp = &t
		}
		cid, err := q.CreateComplaint(ctx, store.CreateComplaintParams{ComplaintNo: no, OrderID: o.ID, ShipmentID: target.ID, UserID: userID,
			Category: in.Category, Message: in.Message, TempReportedC: temp, AffectedItemIds: append([]uuid.UUID{}, in.ItemIDs...), DueAt: due})
		if err != nil {
			return err
		}
		for _, pid := range in.PhotoIDs {
			if err := q.AddComplaintPhoto(ctx, store.AddComplaintPhotoParams{ComplaintID: cid, UploadID: pid}); err != nil {
				return err
			}
		}
		if err := q.SetShipmentStatus(ctx, store.SetShipmentStatusParams{ID: target.ID, Status: domain.ShipProblem}); err != nil {
			return err
		}
		sid := target.ID
		return addEvent(ctx, q, eventIn{OrderID: o.ID, ShipmentID: &sid, UserID: userID, Actor: "pembeli", ActorID: &userID, Type: "komplain",
			Message: fmt.Sprintf("Pembeli melaporkan masalah kiriman %d: %s (%s).", target.Seq, in.Category, no),
			Notify:  &notifyIn{Kind: "pesanan", Title: "Laporan masalah diterima", Body: fmt.Sprintf("%s · Tim Frosmart menanggapi paling lambat %s.", no, domain.DateTimeWIB(due)), Link: "/pesanan/" + o.OrderNo}})
	})
	return no, err
}

/* ---------- Admin: keputusan komplain ---------- */

type DecisionIn struct {
	Decision    string `json:"decision"` // refund_penuh | refund_sebagian | kirim_ulang | tolak
	Amount      int64  `json:"amount"`
	LiableParty string `json:"liable_party"`
	Cause       string `json:"cause"`
	Message     string `json:"message"`
	Note        string `json:"note"`
}

// AffectedTotal: nilai produk terdampak (dasar "Refund penuh").
func AffectedTotal(items []store.ListOrderItemsByShipmentRow, shipmentID uuid.UUID, affected []uuid.UUID) int64 {
	var total int64
	for _, it := range items {
		if it.ShipmentID != shipmentID {
			continue
		}
		if len(affected) == 0 || containsUUID(affected, it.ID) {
			total += it.UnitPrice * int64(it.Qty)
		}
	}
	return total
}

func containsUUID(xs []uuid.UUID, x uuid.UUID) bool {
	for _, v := range xs {
		if v == x {
			return true
		}
	}
	return false
}

type DecisionResult struct {
	Status   string     `json:"status"`
	RefundID *uuid.UUID `json:"refund_id,omitempty"`
	Wa       WaDraft    `json:"wa"`
}

func (c *Care) Decide(ctx context.Context, adminID uuid.UUID, no string, in DecisionIn, ip *netip.Addr) (DecisionResult, error) {
	fe := FieldErrors{}
	switch in.Decision {
	case "refund_penuh", "refund_sebagian", "kirim_ulang", "tolak":
	default:
		fe["decision"] = "Pilih keputusan."
	}
	if _, okL := LiableParties[in.LiableParty]; !okL && in.Decision != "tolak" {
		fe["liable_party"] = "Pilih siapa yang menanggung biaya."
	}
	if in.Cause != "" && !contains(ComplaintCauses, in.Cause) {
		fe["cause"] = "Pilih kategori penyebab."
	}
	in.Message = strings.TrimSpace(in.Message)
	if in.Message == "" {
		fe["message"] = "Tulis pesan untuk pembeli."
	}
	if in.Decision == "tolak" && strings.TrimSpace(in.Note) == "" && len([]rune(in.Message)) < 15 {
		fe["message"] = "Tolak wajib disertai alasan yang jelas untuk pembeli."
	}
	if len(fe) > 0 {
		return DecisionResult{}, fe
	}
	var res DecisionResult
	err := c.Shop.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		row, err := q.GetComplaintAdmin(ctx, no)
		if isNoRows(err) {
			return userErr(404, "not_found", "Komplain tidak ditemukan.")
		} else if err != nil {
			return err
		}
		cur, err := q.LockComplaint(ctx, row.ID)
		if err != nil {
			return err
		}
		if cur.Status != "baru" {
			return userErr(409, "already_decided", "Komplain ini sudah diputuskan. Muat ulang untuk melihat status terbaru.")
		}
		items, err := q.ListOrderItemsByShipment(ctx, row.OrderID)
		if err != nil {
			return err
		}
		full := AffectedTotal(items, row.ShipmentID, row.AffectedItemIds)
		var amount *int64
		status := "diproses"
		switch in.Decision {
		case "refund_penuh":
			amount = &full
		case "refund_sebagian":
			if in.Amount <= 0 || in.Amount > full {
				return FieldErrors{"amount": fmt.Sprintf("Isi nominal refund (maks. %s).", domain.Rupiah(full))}
			}
			amount = &in.Amount
		case "tolak":
			status = "ditolak"
		}
		dec, cause, note := in.Decision, optStr(in.Cause), optStr(in.Note)
		var liable *string
		if in.Decision != "tolak" {
			liable = &in.LiableParty
		}
		if err := q.DecideComplaint(ctx, store.DecideComplaintParams{ID: row.ID, Status: status, Decision: &dec, LiableParty: liable, Cause: cause,
			DecisionNote: note, ReplyMessage: in.Message, RefundAmount: amount, DecidedBy: &adminID}); err != nil {
			return err
		}
		if amount != nil {
			acct, _ := json.Marshal(map[string]string{"bank": deref(row.RefundBankName), "account_no": deref(row.RefundAccountNo), "account_name": deref(row.RefundAccountName)})
			var kitchen *uuid.UUID
			if in.LiableParty == "dapur" {
				kitchen = &row.KitchenID
			}
			cid := row.ID
			id, err := q.CreateRefund(ctx, store.CreateRefundParams{ComplaintID: &cid, OrderID: row.OrderID, Amount: *amount, LiableParty: in.LiableParty, KitchenID: kitchen, ToAccount: acct, CreatedBy: &adminID})
			if err != nil {
				return err
			}
			res.RefundID = &id
		}
		if status == "ditolak" {
			// Laporan ditolak: kiriman kembali "diterima" supaya bisa selesai otomatis.
			if err := q.SetShipmentStatus(ctx, store.SetShipmentStatusParams{ID: row.ShipmentID, Status: domain.ShipDelivered}); err != nil {
				return err
			}
		}
		label := map[string]string{"refund_penuh": "refund penuh", "refund_sebagian": "refund sebagian", "kirim_ulang": "kirim ulang", "tolak": "laporan ditolak"}[in.Decision]
		msg := fmt.Sprintf("Komplain %s diputuskan: %s.", no, label)
		if amount != nil {
			msg = fmt.Sprintf("Komplain %s diputuskan: %s %s.", no, label, domain.Rupiah(*amount))
		}
		sid := row.ShipmentID
		if err := addEvent(ctx, q, eventIn{OrderID: row.OrderID, ShipmentID: &sid, UserID: row.UserID, Actor: "admin", ActorID: &adminID, Type: "komplain_diputuskan", Message: msg,
			Notify: &notifyIn{Kind: "pesanan", Title: "Laporanmu sudah ditanggapi", Body: no + " · " + in.Message, Link: "/pesanan/" + row.OrderNo}}); err != nil {
			return err
		}
		if err := RecordActivity(ctx, q, ActivityEntry{AdminID: adminID, Action: "complaint.decide", Entity: "complaint", EntityID: no,
			After: map[string]any{"decision": in.Decision, "amount": amount, "liable": in.LiableParty, "cause": in.Cause}, IP: ip}); err != nil {
			return err
		}
		res.Status = status
		res.Wa = WaDraft{TemplateKey: "komplain_" + in.Decision, Phone: row.BuyerPhone, Text: in.Message, Entity: "complaint", EntityID: no}
		return nil
	})
	return res, err
}

func optStr(s string) *string {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	return &s
}

/* ---------- Admin: refund ditransfer ---------- */

type RefundTransferIn struct {
	Amount          int64     `json:"amount"`
	FromBankID      int64     `json:"from_bank_id"`
	ProofUploadID   uuid.UUID `json:"proof_upload_id"`
	MutationChecked bool      `json:"mutation_checked"`
}

// TransferRefund: admin sudah mentransfer refund + unggah bukti. Komplain terkait selesai, kiriman selesai.
func (c *Care) TransferRefund(ctx context.Context, adminID, refundID uuid.UUID, in RefundTransferIn, ip *netip.Addr) (WaDraft, error) {
	fe := FieldErrors{}
	if in.Amount <= 0 {
		fe["amount"] = "Isi nominal refund."
	}
	if in.FromBankID == 0 {
		fe["from_bank_id"] = "Pilih rekening Frosmart sumber transfer."
	}
	if in.ProofUploadID == uuid.Nil {
		fe["proof_upload_id"] = "Unggah bukti transfer refund."
	}
	if !in.MutationChecked {
		fe["mutation_checked"] = "Centang bahwa mutasi keluar sudah dicek."
	}
	if len(fe) > 0 {
		return WaDraft{}, fe
	}
	var wa WaDraft
	err := c.Shop.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		r, err := q.GetRefundAdmin(ctx, refundID)
		if isNoRows(err) {
			return userErr(404, "not_found", "Refund tidak ditemukan.")
		} else if err != nil {
			return err
		}
		locked, err := q.LockRefund(ctx, refundID)
		if err != nil {
			return err
		}
		if locked.Status == "ditransfer" {
			return userErr(409, "already_transferred", "Refund ini sudah ditandai selesai.")
		}
		if in.Amount > r.Amount*2 {
			return FieldErrors{"amount": "Nominal jauh di atas nilai refund yang disetujui."}
		}
		up, err := q.GetUpload(ctx, in.ProofUploadID)
		if err != nil || up.OwnerType != "admin" || up.Purpose != "refund_proof" || up.Status != "confirmed" {
			return FieldErrors{"proof_upload_id": "Bukti transfer belum selesai terunggah. Unggah ulang."}
		}
		from := in.FromBankID
		if err := q.MarkRefundTransferred(ctx, store.MarkRefundTransferredParams{ID: refundID, Amount: in.Amount, FromBankAccountID: &from, ProofUploadID: &in.ProofUploadID, TransferredBy: &adminID}); err != nil {
			return err
		}
		var shipID *uuid.UUID
		if r.ComplaintID != nil {
			cmp, err := q.LockComplaint(ctx, *r.ComplaintID)
			if err != nil {
				return err
			}
			if err := q.CloseComplaint(ctx, cmp.ID); err != nil {
				return err
			}
			if err := q.SetShipmentStatus(ctx, store.SetShipmentStatusParams{ID: cmp.ShipmentID, Status: domain.ShipDone}); err != nil {
				return err
			}
			sid := cmp.ShipmentID
			shipID = &sid
			if _, err := q.CompleteFinishedOrders(ctx); err != nil {
				return err
			}
		}
		if err := addEvent(ctx, q, eventIn{OrderID: r.OrderID, ShipmentID: shipID, UserID: r.UserID, Actor: "admin", ActorID: &adminID, Type: "refund",
			Message: fmt.Sprintf("Refund %s sudah ditransfer ke rekening pembeli.", domain.Rupiah(in.Amount)),
			Notify:  &notifyIn{Kind: "pembayaran", Title: "Refund sudah ditransfer", Body: fmt.Sprintf("%s · Refund %s sudah kami transfer. Mohon dicek, ya.", r.OrderNo, domain.Rupiah(in.Amount)), Link: "/pesanan/" + r.OrderNo}}); err != nil {
			return err
		}
		if err := RecordActivity(ctx, q, ActivityEntry{AdminID: adminID, Action: "refund.transfer", Entity: "refund", EntityID: refundID.String(),
			After: map[string]any{"amount": in.Amount, "from_bank": in.FromBankID, "order": r.OrderNo}, IP: ip}); err != nil {
			return err
		}
		v := &Verify{Shop: c.Shop, WebOrigin: c.WebOrigin}
		wa = v.WaDraftFor(ctx, q, "refund_selesai", r.BuyerName, r.BuyerPhone, r.OrderNo, map[string]string{"nominal": domain.Rupiah(in.Amount)})
		return nil
	})
	return wa, err
}

// CloseComplaint: kirim ulang sudah dilakukan → selesai. Reopen: buka kembali komplain yang selesai/ditolak.
func (c *Care) SetComplaintOpen(ctx context.Context, adminID uuid.UUID, no string, open bool, ip *netip.Addr) error {
	return c.Shop.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		row, err := q.GetComplaintAdmin(ctx, no)
		if isNoRows(err) {
			return userErr(404, "not_found", "Komplain tidak ditemukan.")
		} else if err != nil {
			return err
		}
		cur, err := q.LockComplaint(ctx, row.ID)
		if err != nil {
			return err
		}
		if open {
			if cur.Status != "selesai" && cur.Status != "ditolak" {
				return userErr(409, "not_closed", "Komplain ini masih terbuka.")
			}
			if err := q.ReopenComplaint(ctx, cur.ID); err != nil {
				return err
			}
			if err := q.SetShipmentStatus(ctx, store.SetShipmentStatusParams{ID: cur.ShipmentID, Status: domain.ShipProblem}); err != nil {
				return err
			}
		} else {
			if cur.Status != "diproses" {
				return userErr(409, "not_processing", "Hanya komplain yang sedang diproses yang bisa ditutup.")
			}
			cid := cur.ID
			if r, err := q.GetComplaintRefund(ctx, &cid); err == nil && r.Status != "ditransfer" {
				return userErr(409, "refund_pending", "Refund belum ditandai selesai. Unggah bukti transfernya dulu.")
			}
			if err := q.CloseComplaint(ctx, cur.ID); err != nil {
				return err
			}
			if err := q.SetShipmentStatus(ctx, store.SetShipmentStatusParams{ID: cur.ShipmentID, Status: domain.ShipDone}); err != nil {
				return err
			}
			if _, err := q.CompleteFinishedOrders(ctx); err != nil {
				return err
			}
		}
		action := "complaint.close"
		if open {
			action = "complaint.reopen"
		}
		return RecordActivity(ctx, q, ActivityEntry{AdminID: adminID, Action: action, Entity: "complaint", EntityID: no, IP: ip})
	})
}

/* ---------- Ulasan ---------- */

// ReviewFlag: deteksi otomatis isi yang perlu dicek (nomor telepon, email, tautan).
func ReviewFlag(body string) string {
	b := strings.ToLower(body)
	digits := 0
	maxRun := 0
	for _, r := range b {
		if r >= '0' && r <= '9' {
			digits++
			if digits > maxRun {
				maxRun = digits
			}
		} else if r != ' ' && r != '-' && r != '.' && r != 'x' {
			digits = 0
		}
	}
	switch {
	case maxRun >= 8 || strings.Contains(b, "wa saya") || strings.Contains(b, "08") && strings.Contains(b, "xxx"):
		return "berisi nomor telepon"
	case strings.Contains(b, "@") && strings.Contains(b, "."):
		return "berisi alamat email"
	case strings.Contains(b, "http") || strings.Contains(b, "www.") || strings.Contains(b, ".com"):
		return "berisi tautan"
	}
	return ""
}

func (c *Care) ModerateReview(ctx context.Context, adminID, id uuid.UUID, status string, ip *netip.Addr) error {
	if status != "tayang" && status != "disembunyikan" {
		return userErr(422, "bad_status", "Status ulasan tidak dikenal.")
	}
	return c.Shop.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		pid, err := q.SetReviewStatus(ctx, store.SetReviewStatusParams{ID: id, Status: status, ModeratedBy: &adminID})
		if isNoRows(err) {
			return userErr(404, "not_found", "Ulasan tidak ditemukan.")
		} else if err != nil {
			return err
		}
		if err := q.RecomputeProductRating(ctx, pid); err != nil {
			return err
		}
		return RecordActivity(ctx, q, ActivityEntry{AdminID: adminID, Action: "review." + status, Entity: "review", EntityID: id.String(), IP: ip})
	})
}
