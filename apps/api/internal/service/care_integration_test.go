package service

import (
	"context"
	"errors"
	"testing"

	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
)

func confirmedUpload(t *testing.T, shop *Shop, ownerType string, owner *uuid.UUID, purpose string) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	rec, err := shop.Q.CreateUpload(ctx, store.CreateUploadParams{Bucket: "b", ObjectKey: uuid.NewString() + ".jpg", Purpose: purpose, Mime: "image/jpeg", SizeBytes: 1, OwnerType: ownerType, OwnerID: owner, IsPrivate: true})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := shop.Q.ConfirmUpload(ctx, store.ConfirmUploadParams{ID: rec.ID, SizeBytes: 1}); err != nil {
		t.Fatal(err)
	}
	return rec.ID
}

// deliveredOrder: pesanan dibayar, kiriman 1 & 2 sudah diterima pembeli.
func deliveredOrder(t *testing.T, shop *Shop, f *Fulfillment, v *Verify, adminID uuid.UUID) (string, uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	no, pid, uid := orderWithProof(t, shop, shop.Pool)
	if _, err := v.Accept(ctx, adminID, pid, true, nil); err != nil {
		t.Fatal(err)
	}
	o, _ := shop.Q.GetOrderForUser(ctx, store.GetOrderForUserParams{OrderNo: no, UserID: uid})
	views, _ := f.ShipmentViews(ctx, shop.Q, o.ID, true)
	for _, s := range views {
		in := ShipmentUpdate{Version: s.Version, Status: "dikirim", Method: "antar_dapur", CourierName: "Kurir", CourierPhone: "081200000001", Temps: map[string]*float64{"jemput": fp(-19)}}
		if _, err := f.UpdateShipment(ctx, adminID, no, s.Seq, in, nil); err != nil {
			t.Fatal(err)
		}
		if err := f.BuyerReceived(ctx, uid, no, s.Seq); err != nil {
			t.Fatal(err)
		}
	}
	return no, uid
}

func TestComplaintRefundFlow(t *testing.T) {
	shop, pool := setupShop(t)
	ctx := context.Background()
	adminID, _, _ := newAdmin(t, pool, "ops")
	v := &Verify{Shop: shop}
	f := &Fulfillment{Shop: shop}
	c := &Care{Shop: shop}
	no, uid := deliveredOrder(t, shop, f, v, adminID)

	form, _, err := c.ComplaintForm(ctx, uid, no)
	if err != nil || len(form) != 2 || !form[0].Eligible || len(form[0].Items) == 0 {
		t.Fatalf("form: %+v %v", form, err)
	}
	item := form[0].Items[0]
	photo := confirmedUpload(t, shop, "user", &uid, "complaint_photo")
	// Validasi: tanpa foto & pesan pendek.
	var fe FieldErrors
	if _, err := c.CreateComplaint(ctx, uid, no, ComplaintIn{ShipmentSeq: 1, Category: "Produk mencair saat tiba", Message: "cair"}); !errors.As(err, &fe) || fe["photos"] == "" || fe["message"] == "" {
		t.Fatalf("validasi: %v", err)
	}
	// Foto milik orang lain ditolak.
	other := uuid.New()
	if _, err := c.CreateComplaint(ctx, uid, no, ComplaintIn{ShipmentSeq: 1, Category: "Produk mencair saat tiba", Message: "Siomay sudah lembek saat tiba.",
		PhotoIDs: []uuid.UUID{confirmedUpload(t, shop, "user", &other, "complaint_photo")}}); !errors.As(err, &fe) {
		t.Fatalf("foto asing: %v", err)
	}
	cno, err := c.CreateComplaint(ctx, uid, no, ComplaintIn{ShipmentSeq: 1, Category: "Produk mencair saat tiba", Message: "Siomay sudah lembek saat tiba.",
		TempReported: fp(-4), ItemIDs: []uuid.UUID{item.ID}, PhotoIDs: []uuid.UUID{photo}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.CreateComplaint(ctx, uid, no, ComplaintIn{ShipmentSeq: 1, Category: "Lainnya", Message: "Laporan kedua untuk kiriman sama.", PhotoIDs: []uuid.UUID{photo}}); code(err) != "already_open" {
		t.Fatalf("laporan ganda: %v", err)
	}
	// Komplain terbuka menahan selesai otomatis kiriman 1.
	if _, err := f.AutoComplete(ctx, shop.nowPlus(72)); err != nil {
		t.Fatal(err)
	}
	if p, _ := shop.Payment(ctx, uid, no); p.Display.Key == "selesai" {
		t.Fatal("pesanan dengan komplain terbuka tidak boleh selesai")
	}

	res, err := c.Decide(ctx, adminID, cno, DecisionIn{Decision: "refund_penuh", LiableParty: "mitra_logistik", Cause: "Pengiriman terlambat", Message: "Mohon maaf, refund kami proses."}, nil)
	if err != nil || res.RefundID == nil || res.Status != "diproses" {
		t.Fatalf("keputusan: %+v %v", res, err)
	}
	if _, err := c.Decide(ctx, adminID, cno, DecisionIn{Decision: "tolak", Message: "Sudah diputuskan sebelumnya."}, nil); code(err) != "already_decided" {
		t.Fatalf("keputusan ganda: %v", err)
	}
	var amount int64
	_ = pool.QueryRow(ctx, `SELECT amount FROM refunds WHERE id = $1`, res.RefundID).Scan(&amount)
	if amount != item.UnitPrice*int64(item.Qty) {
		t.Fatalf("refund penuh %d ≠ nilai produk %d", amount, item.UnitPrice*int64(item.Qty))
	}
	if err := c.SetComplaintOpen(ctx, adminID, cno, false, nil); code(err) != "refund_pending" {
		t.Fatalf("tutup sebelum refund: %v", err)
	}
	proof := confirmedUpload(t, shop, "admin", &adminID, "refund_proof")
	if _, err := c.TransferRefund(ctx, adminID, *res.RefundID, RefundTransferIn{Amount: amount, FromBankID: 1, ProofUploadID: proof}, nil); !errors.As(err, &fe) || fe["mutation_checked"] == "" {
		t.Fatalf("wajib centang mutasi: %v", err)
	}
	wa, err := c.TransferRefund(ctx, adminID, *res.RefundID, RefundTransferIn{Amount: amount, FromBankID: 1, ProofUploadID: proof, MutationChecked: true}, nil)
	if err != nil || wa.TemplateKey != "refund_selesai" {
		t.Fatalf("refund: %+v %v", wa, err)
	}
	var st string
	_ = pool.QueryRow(ctx, `SELECT status FROM complaints WHERE complaint_no = $1`, cno).Scan(&st)
	if st != "selesai" {
		t.Fatalf("komplain harus selesai: %s", st)
	}
}

func TestComplaintRejectAndReviewFlag(t *testing.T) {
	shop, pool := setupShop(t)
	ctx := context.Background()
	adminID, _, _ := newAdmin(t, pool, "ops")
	c := &Care{Shop: shop}
	no, uid := deliveredOrder(t, shop, &Fulfillment{Shop: shop}, &Verify{Shop: shop}, adminID)
	photo := confirmedUpload(t, shop, "user", &uid, "complaint_photo")
	cno, err := c.CreateComplaint(ctx, uid, no, ComplaintIn{ShipmentSeq: 2, Category: "Lainnya", Message: "Rasanya kurang asin menurut saya.", PhotoIDs: []uuid.UUID{photo}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.Decide(ctx, adminID, cno, DecisionIn{Decision: "tolak", Message: "Mohon maaf, selera rasa tidak termasuk kerusakan produk."}, nil); err != nil {
		t.Fatal(err)
	}
	p, _ := shop.Payment(ctx, uid, no)
	for _, s := range p.Shipments {
		if s.Seq == 2 && s.Status != "diterima" {
			t.Fatalf("kiriman setelah laporan ditolak: %s", s.Status)
		}
	}
	if ReviewFlag("Enak! WA saya di 0857 1234 5678") == "" || ReviewFlag("Enak banget, anak suka.") != "" {
		t.Fatal("deteksi nomor telepon di ulasan")
	}
}
