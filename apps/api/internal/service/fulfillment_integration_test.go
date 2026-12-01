package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
)

func fp(v float64) *float64 { return &v }

func TestFulfillmentFlow(t *testing.T) {
	shop, pool := setupShop(t)
	ctx := context.Background()
	adminID, _, _ := newAdmin(t, pool, "ops")
	v := &Verify{Shop: shop, WebOrigin: "https://frosmart.test"}
	f := &Fulfillment{Shop: shop, WebOrigin: "https://frosmart.test"}

	no, pid, uid := orderWithProof(t, shop, pool)
	if _, err := v.Accept(ctx, adminID, pid, true, nil); err != nil {
		t.Fatal(err)
	}
	views := func() []ShipmentView {
		o, _ := shop.Q.GetOrderForUser(ctx, store.GetOrderForUserParams{OrderNo: no, UserID: uid})
		vs, err := f.ShipmentViews(ctx, shop.Q, o.ID, true)
		if err != nil {
			t.Fatal(err)
		}
		return vs
	}
	s1 := views()[0]

	// Dikemas.
	r, err := f.UpdateShipment(ctx, adminID, no, 1, ShipmentUpdate{Version: s1.Version, Status: "dikemas"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	// Versi lama → konflik edit.
	if _, err := f.UpdateShipment(ctx, adminID, no, 1, ShipmentUpdate{Version: s1.Version, Status: "dikemas"}, nil); code(err) != "edit_conflict" {
		t.Fatalf("versi lama: %v", err)
	}
	// Dikirim tanpa resi/kurir/suhu → error per kolom.
	_, err = f.UpdateShipment(ctx, adminID, no, 1, ShipmentUpdate{Version: r.Version, Status: "dikirim"}, nil)
	var fe FieldErrors
	if !errors.As(err, &fe) || fe["tracking_no"] == "" || fe["courier_name"] == "" || fe["temp_jemput"] == "" {
		t.Fatalf("validasi dikirim: %v", err)
	}
	// Foto bukan milik admin ditolak.
	foreign, _ := shop.Q.CreateUpload(ctx, store.CreateUploadParams{Bucket: "b", ObjectKey: uuid.NewString(), Purpose: "review_photo", Mime: "image/jpeg", SizeBytes: 1, OwnerType: "user", OwnerID: &uid, IsPrivate: true})
	_, _ = shop.Q.ConfirmUpload(ctx, store.ConfirmUploadParams{ID: foreign.ID, SizeBytes: 1})
	in := ShipmentUpdate{Version: r.Version, Status: "dikirim", Method: "mitra_logistik", TrackingNo: "BK-001", CourierName: "Andi", CourierPhone: "0812 0000 5521",
		Temps: map[string]*float64{"jemput": fp(-19.24)}, Photos: map[string]*uuid.UUID{"dapur_segel": &foreign.ID}}
	if _, err := f.UpdateShipment(ctx, adminID, no, 1, in, nil); !errors.As(err, &fe) || fe["photo_dapur_segel"] == "" {
		t.Fatalf("foto asing: %v", err)
	}
	in.Photos = nil
	r, err = f.UpdateShipment(ctx, adminID, no, 1, in, nil)
	if err != nil {
		t.Fatal(err)
	}
	if r.Wa == nil || r.Wa.TemplateKey != "dikirim" {
		t.Fatalf("WA info resi: %+v", r.Wa)
	}
	s1 = views()[0]
	if s1.Status != "dikirim" || len(s1.Temps) != 1 || s1.Temps[0].Text != "−19,2 °C" || s1.Eta == nil || s1.EtaText == "" {
		t.Fatalf("kiriman 1: %+v", s1)
	}
	// Kiriman 2 belum dikirim → pesanan "dikirim · 1 dari 2".
	pay, _ := shop.Payment(ctx, uid, no)
	if pay.Display.Key != "dikirim" || pay.Display.ShippedCount != 1 || pay.Display.ShipCount != 2 {
		t.Fatalf("status tampilan: %+v", pay.Display)
	}
	// Pembeli konfirmasi diterima; kedua kalinya → 409.
	if err := f.BuyerReceived(ctx, uid, no, 1); err != nil {
		t.Fatal(err)
	}
	if err := f.BuyerReceived(ctx, uid, no, 1); code(err) != "not_shipped" {
		t.Fatalf("konfirmasi ganda: %v", err)
	}
	if err := f.BuyerReceived(ctx, uuid.New(), no, 1); code(err) != "not_found" {
		t.Fatalf("pesanan orang lain: %v", err)
	}
	// Kiriman 2: dikirim lalu diterima oleh admin (dengan suhu tiba).
	s2 := views()[1]
	r2, err := f.UpdateShipment(ctx, adminID, no, 2, ShipmentUpdate{Version: s2.Version, Status: "dikirim", Method: "antar_dapur", CourierName: "Pak Yusuf", CourierPhone: "081200004412",
		Temps: map[string]*float64{"jemput": fp(-18)}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.UpdateShipment(ctx, adminID, no, 2, ShipmentUpdate{Version: r2.Version, Status: "diterima", Method: "antar_dapur", CourierName: "Pak Yusuf", CourierPhone: "081200004412",
		Temps: map[string]*float64{"jemput": fp(-18), "tiba": fp(-16.5)}}, nil); err != nil {
		t.Fatal(err)
	}
	if pay, _ = shop.Payment(ctx, uid, no); pay.Display.Key != "sampai" {
		t.Fatalf("harus sampai: %s", pay.Display.Key)
	}
	// Belum 2 hari → belum selesai; setelah 2 hari → selesai.
	if n, _ := f.AutoComplete(ctx, time.Now()); n != 0 {
		t.Fatalf("terlalu cepat selesai: %d", n)
	}
	if _, err := f.AutoComplete(ctx, time.Now().Add(49*time.Hour)); err != nil {
		t.Fatal(err)
	}
	if pay, _ = shop.Payment(ctx, uid, no); pay.Display.Key != "selesai" {
		t.Fatalf("harus selesai: %s", pay.Display.Key)
	}
	// Pesanan selesai tidak bisa dibatalkan / diubah.
	if _, err := f.AdminCancel(ctx, adminID, no, "Lainnya", true, nil); code(err) != "already_delivered" {
		t.Fatalf("batal setelah diterima: %v", err)
	}
}

func TestCancelFlows(t *testing.T) {
	shop, pool := setupShop(t)
	ctx := context.Background()
	adminID, _, _ := newAdmin(t, pool, "ops")
	v := &Verify{Shop: shop}
	f := &Fulfillment{Shop: shop}

	// Pembeli batal sebelum transfer → stok kembali.
	uid, aid := newBuyer(t, pool)
	_, _ = shop.ReplaceCart(ctx, uid, []CartLineIn{{ProductID: pBakso, Qty: 2}})
	q, _ := shop.Quote(ctx, uid, aid)
	before := stock(t, pool, pBakso)
	res, err := shop.CreateOrder(ctx, uid, aid, q.Total, "")
	if err != nil {
		t.Fatal(err)
	}
	if err := f.BuyerCancel(ctx, uid, res.OrderNo); err != nil {
		t.Fatal(err)
	}
	if stock(t, pool, pBakso) != before {
		t.Fatal("stok tidak kembali")
	}
	if p, _ := shop.Payment(ctx, uid, res.OrderNo); p.Display.Key != "batal" {
		t.Fatalf("status batal: %s", p.Display.Key)
	}

	// Admin batalkan pesanan yang sudah dibayar → wajib centang refund, refund tercatat.
	no, pid, uid2 := orderWithProof(t, shop, pool)
	if _, err := v.Accept(ctx, adminID, pid, true, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := f.AdminCancel(ctx, adminID, no, "Stok dapur habis", false, nil); err == nil {
		t.Fatal("tanpa centang refund harus ditolak")
	}
	if _, err := f.AdminCancel(ctx, adminID, no, "Bukan alasan", true, nil); err == nil {
		t.Fatal("alasan tidak dikenal harus ditolak")
	}
	cr, err := f.AdminCancel(ctx, adminID, no, "Stok dapur habis", true, nil)
	if err != nil || cr.RefundID == nil || cr.Wa.TemplateKey != "pesanan_dibatalkan" {
		t.Fatalf("batal admin: %+v %v", cr, err)
	}
	p, _ := shop.Payment(ctx, uid2, no)
	if p.Display.Key != "batal" {
		t.Fatalf("status: %s", p.Display.Key)
	}
	var amount int64
	_ = pool.QueryRow(ctx, `SELECT amount FROM refunds WHERE id = $1`, cr.RefundID).Scan(&amount)
	if amount != p.TotalTransfer {
		t.Fatalf("refund %d ≠ %d", amount, p.TotalTransfer)
	}
	if err := f.BuyerCancel(ctx, uid2, no); code(err) != "not_cancellable" {
		t.Fatalf("pembeli batal pesanan dibayar: %v", err)
	}
}
