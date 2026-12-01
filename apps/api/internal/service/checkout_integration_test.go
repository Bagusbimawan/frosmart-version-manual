package service

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/db"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	pDimsum = uuid.MustParse("33333333-0000-4000-8000-000000000001")
	pBakso  = uuid.MustParse("33333333-0000-4000-8000-000000000002")
	pSiomay = uuid.MustParse("33333333-0000-4000-8000-000000000003")
	pUdang  = uuid.MustParse("33333333-0000-4000-8000-000000000007") // stok 0 (habis)
)

// Butuh Postgres: TEST_DATABASE_URL. Seed katalog dipakai sebagai data.
func setupShop(t *testing.T) (*Shop, *pgxpool.Pool) {
	t.Helper()
	dbURL := os.Getenv("TEST_DATABASE_URL")
	if dbURL == "" {
		t.Skip("TEST_DATABASE_URL belum diatur")
	}
	ctx := context.Background()
	if err := db.Migrate(dbURL); err != nil {
		t.Fatal(err)
	}
	pool, err := db.Connect(ctx, dbURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	seed, err := os.ReadFile("../seed/seed.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, string(seed)); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE products SET stock = CASE WHEN id = $2 THEN 3 WHEN id = $3 THEN 0 ELSE 50 END WHERE id = ANY($1)`,
		[]uuid.UUID{pDimsum, pBakso, pSiomay, pUdang}, pSiomay, pUdang); err != nil {
		t.Fatal(err)
	}
	return &Shop{Pool: pool, Q: store.New(pool), Img: func(s string) string { return s }}, pool
}

// newBuyer: pembeli baru + alamat utama di Jakarta Selatan (city 1).
func newBuyer(t *testing.T, pool *pgxpool.Pool) (uuid.UUID, uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	var uid, aid uuid.UUID
	phone := fmt.Sprintf("62899%08d", rand.IntN(1e8))
	if err := pool.QueryRow(ctx, `INSERT INTO users (name, phone) VALUES ('Tes Pembeli', $1) RETURNING id`, phone).Scan(&uid); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO addresses (user_id, label, recipient, phone, city_id, district, postal_code, address, is_default)
		VALUES ($1, 'Rumah', 'Tes Pembeli', $2, 1, 'Mampang', '12730', 'Jl. Tes No. 1', true) RETURNING id`, uid, phone).Scan(&aid); err != nil {
		t.Fatal(err)
	}
	return uid, aid
}

func stock(t *testing.T, pool *pgxpool.Pool, id uuid.UUID) int {
	t.Helper()
	var n int
	if err := pool.QueryRow(context.Background(), `SELECT stock FROM products WHERE id = $1`, id).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func code(err error) string {
	var ue *UserError
	if errors.As(err, &ue) {
		return ue.Code
	}
	if err != nil {
		return err.Error()
	}
	return ""
}

func bp(b bool) *bool { return &b }

func TestCheckoutFlow(t *testing.T) {
	shop, pool := setupShop(t)
	ctx := context.Background()
	uid, aid := newBuyer(t, pool)

	// Keranjang tamu digabung; Siomay qty 5 > stok 3 → diturunkan.
	view, err := shop.MergeCart(ctx, uid, []CartLineIn{
		{ProductID: pDimsum, Qty: 2}, {ProductID: pBakso, Qty: 1}, {ProductID: pSiomay, Qty: 5}, {ProductID: uuid.New(), Qty: 1},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(view.Kitchens) != 2 || view.SelectedQty != 6 {
		t.Fatalf("view: %d dapur, %d barang", len(view.Kitchens), view.SelectedQty)
	}
	si := view.Kitchens[1].Items[0]
	if si.Qty != 3 || !si.Adjusted || !si.LowStock {
		t.Fatalf("siomay: %+v", si)
	}
	// Merge kedua menjumlahkan qty.
	view, _ = shop.MergeCart(ctx, uid, []CartLineIn{{ProductID: pBakso, Qty: 1}})
	if view.Kitchens[0].Items[1].Qty != 2 {
		t.Fatalf("merge tidak menjumlahkan: %+v", view.Kitchens[0].Items[1])
	}
	// Klien menyimpan qty yang sudah disesuaikan + tidak mencentang Bakso.
	view, err = shop.ReplaceCart(ctx, uid, []CartLineIn{
		{ProductID: pDimsum, Qty: 2}, {ProductID: pBakso, Qty: 2, Selected: bp(false)}, {ProductID: pSiomay, Qty: 1},
	})
	if err != nil {
		t.Fatal(err)
	}
	if view.SelectedQty != 3 || view.TotalQty != 5 {
		t.Fatalf("selected %d total %d", view.SelectedQty, view.TotalQty)
	}

	q, err := shop.Quote(ctx, uid, aid)
	if err != nil {
		t.Fatal(err)
	}
	if len(q.Shipments) != 2 || q.Subtotal != view.Subtotal || q.Total != q.Subtotal+q.ShippingTotal {
		t.Fatalf("quote: %+v", q)
	}
	for _, sh := range q.Shipments {
		if sh.Fee <= 0 || sh.ShipDayLabel == "" {
			t.Fatalf("kiriman tanpa ongkir/jadwal: %+v", sh)
		}
	}

	// Alamat milik orang lain → 404.
	_, otherAddr := newBuyer(t, pool)
	if _, err := shop.Quote(ctx, uid, otherAddr); code(err) != "address_not_found" {
		t.Fatalf("IDOR alamat: %v", err)
	}
	// Total berubah → 409.
	if _, err := shop.CreateOrder(ctx, uid, aid, q.Total-1, ""); code(err) != "price_changed" {
		t.Fatalf("harus price_changed: %v", err)
	}

	before := stock(t, pool, pDimsum)
	res, err := shop.CreateOrder(ctx, uid, aid, q.Total, "")
	if err != nil {
		t.Fatal(err)
	}
	if stock(t, pool, pDimsum) != before-2 || stock(t, pool, pSiomay) != 2 {
		t.Fatal("stok tidak berkurang")
	}
	// Barang terpilih keluar dari keranjang, Bakso (tidak dicentang) tetap.
	view, _ = shop.GetCart(ctx, uid)
	if view.TotalQty != 2 || view.SelectedQty != 0 {
		t.Fatalf("keranjang setelah checkout: %+v", view)
	}

	pay, err := shop.Payment(ctx, uid, res.OrderNo)
	if err != nil {
		t.Fatal(err)
	}
	if pay.UniqueCode < 1 || pay.UniqueCode > 499 || pay.TotalTransfer != q.Total+int64(pay.UniqueCode) || pay.Display.Key != "bayar" {
		t.Fatalf("pembayaran: %+v", pay)
	}
	if len(pay.Banks) == 0 || len(pay.Items) != 2 || len(pay.Shipments) != 2 || len(pay.Events) != 1 {
		t.Fatalf("data halaman transfer kurang: %+v", pay)
	}
	if _, err := shop.Payment(ctx, uuid.New(), res.OrderNo); code(err) != "not_found" {
		t.Fatal("pesanan orang lain harus 404")
	}

	// Bukti transfer: upload milik pembeli, sudah dikonfirmasi.
	upload := func(owner uuid.UUID, purpose string) uuid.UUID {
		rec, err := shop.Q.CreateUpload(ctx, store.CreateUploadParams{Bucket: "b", ObjectKey: uuid.NewString() + ".jpg", Purpose: purpose, Mime: "image/jpeg", SizeBytes: 10, OwnerType: "user", OwnerID: &owner, IsPrivate: true})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := shop.Q.ConfirmUpload(ctx, store.ConfirmUploadParams{ID: rec.ID, SizeBytes: 10}); err != nil {
			t.Fatal(err)
		}
		return rec.ID
	}
	in := ProofIn{UploadID: upload(uuid.New(), "payment_proof"), SenderBank: "BCA", SenderName: "Tes Pembeli", Amount: pay.TotalTransfer}
	if err := shop.SubmitProof(ctx, uid, res.OrderNo, in); code(err) != "upload_invalid" {
		t.Fatalf("upload orang lain harus ditolak: %v", err)
	}
	in.UploadID = upload(uid, "review_photo")
	if err := shop.SubmitProof(ctx, uid, res.OrderNo, in); code(err) != "upload_invalid" {
		t.Fatalf("upload tujuan lain harus ditolak: %v", err)
	}
	in.UploadID = upload(uid, "payment_proof")
	if err := shop.SubmitProof(ctx, uid, res.OrderNo, in); err != nil {
		t.Fatal(err)
	}
	if err := shop.SubmitProof(ctx, uid, res.OrderNo, in); code(err) != "upload_used" {
		t.Fatalf("file yang sama dua kali: %v", err)
	}
	// Ganti bukti saat masih dicek.
	in.UploadID = upload(uid, "payment_proof")
	if err := shop.SubmitProof(ctx, uid, res.OrderNo, in); err != nil {
		t.Fatal(err)
	}
	pay, _ = shop.Payment(ctx, uid, res.OrderNo)
	if pay.Display.Key != "verifikasi" || pay.Proof == nil || pay.Proof.Status != "menunggu" || len(pay.Events) != 3 {
		t.Fatalf("setelah bukti: %+v", pay)
	}
	var superseded int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM payment_proofs pp JOIN orders o ON o.id = pp.order_id WHERE o.order_no = $1 AND pp.status = 'diganti'`, res.OrderNo).Scan(&superseded)
	if superseded != 1 {
		t.Fatalf("bukti lama harus 'diganti', dapat %d", superseded)
	}
	// Bukti yang sedang dicek tidak ikut kadaluarsa.
	if _, err := pool.Exec(ctx, `UPDATE orders SET pay_deadline = now() - interval '1 minute' WHERE order_no = $1`, res.OrderNo); err != nil {
		t.Fatal(err)
	}
	if _, err := shop.ExpireDue(ctx, time.Now()); err != nil {
		t.Fatal(err)
	}
	if pay, _ = shop.Payment(ctx, uid, res.OrderNo); pay.PaymentStatus != "menunggu_verifikasi" {
		t.Fatalf("yang sedang dicek tidak boleh kadaluarsa: %s", pay.PaymentStatus)
	}
}

func TestExpireRestoresStock(t *testing.T) {
	shop, pool := setupShop(t)
	ctx := context.Background()
	uid, aid := newBuyer(t, pool)
	// Udang (stok habis, tetap tercentang di keranjang) tidak ikut checkout dan tidak menggagalkan pesanan.
	if _, err := shop.ReplaceCart(ctx, uid, []CartLineIn{{ProductID: pDimsum, Qty: 3}, {ProductID: pUdang, Qty: 1}}); err != nil {
		t.Fatal(err)
	}
	q, err := shop.Quote(ctx, uid, aid)
	if err != nil {
		t.Fatal(err)
	}
	before := stock(t, pool, pDimsum)
	res, err := shop.CreateOrder(ctx, uid, aid, q.Total, "")
	if err != nil {
		t.Fatal(err)
	}
	if stock(t, pool, pDimsum) != before-3 {
		t.Fatal("stok tidak berkurang")
	}
	if v, _ := shop.GetCart(ctx, uid); v.TotalQty != 1 || v.Kitchens[0].Items[0].ProductID != pUdang {
		t.Fatalf("barang habis harus tetap di keranjang: %+v", v)
	}
	if _, err := pool.Exec(ctx, `UPDATE orders SET pay_deadline = now() - interval '1 minute' WHERE order_no = $1`, res.OrderNo); err != nil {
		t.Fatal(err)
	}
	if _, err := shop.ExpireDue(ctx, time.Now()); err != nil {
		t.Fatal(err)
	}
	pay, _ := shop.Payment(ctx, uid, res.OrderNo)
	if pay.PaymentStatus != "kadaluarsa" || pay.Display.Key != "batal" || stock(t, pool, pDimsum) != before {
		t.Fatalf("kadaluarsa: %s, stok %d (awal %d)", pay.PaymentStatus, stock(t, pool, pDimsum), before)
	}
	for _, sh := range pay.Shipments {
		if sh.Status != "dibatalkan" {
			t.Fatalf("kiriman harus dibatalkan: %s", sh.Status)
		}
	}
	// Bukti setelah lewat batas ditolak.
	if err := shop.SubmitProof(ctx, uid, res.OrderNo, ProofIn{UploadID: uuid.New(), SenderBank: "BCA", SenderName: "Tes", Amount: 1}); code(err) != "not_payable" {
		t.Fatalf("pesanan kadaluarsa: %v", err)
	}
}

// Dua pembeli berebut stok terakhir: hanya satu yang berhasil, stok tidak minus.
func TestCheckoutStockRace(t *testing.T) {
	shop, pool := setupShop(t)
	ctx := context.Background()
	type buyer struct {
		uid, aid uuid.UUID
		total    int64
	}
	var buyers []buyer
	for i := 0; i < 4; i++ {
		uid, aid := newBuyer(t, pool)
		if _, err := shop.ReplaceCart(ctx, uid, []CartLineIn{{ProductID: pSiomay, Qty: 2}}); err != nil {
			t.Fatal(err)
		}
		q, err := shop.Quote(ctx, uid, aid)
		if err != nil {
			t.Fatal(err)
		}
		buyers = append(buyers, buyer{uid, aid, q.Total})
	}
	var wg sync.WaitGroup
	var mu sync.Mutex
	okCount, conflicts := 0, 0
	for _, b := range buyers {
		wg.Add(1)
		go func(b buyer) {
			defer wg.Done()
			_, err := shop.CreateOrder(ctx, b.uid, b.aid, b.total, "")
			mu.Lock()
			defer mu.Unlock()
			switch code(err) {
			case "":
				okCount++
			case "stock_changed", "price_changed", "sold_out":
				conflicts++
			default:
				t.Errorf("error tak terduga: %v", err)
			}
		}(b)
	}
	wg.Wait()
	if okCount != 1 || conflicts != 3 || stock(t, pool, pSiomay) != 1 {
		t.Fatalf("ok=%d konflik=%d stok=%d", okCount, conflicts, stock(t, pool, pSiomay))
	}
}

// Nominal transfer unik di antara pesanan yang belum dibayar.
func TestUniqueTotals(t *testing.T) {
	shop, pool := setupShop(t)
	ctx := context.Background()
	seen := map[int64]bool{}
	for i := 0; i < 15; i++ {
		uid, aid := newBuyer(t, pool)
		if _, err := shop.ReplaceCart(ctx, uid, []CartLineIn{{ProductID: pBakso, Qty: 1}}); err != nil {
			t.Fatal(err)
		}
		q, err := shop.Quote(ctx, uid, aid)
		if err != nil {
			t.Fatal(err)
		}
		res, err := shop.CreateOrder(ctx, uid, aid, q.Total, "")
		if err != nil {
			t.Fatal(err)
		}
		pay, _ := shop.Payment(ctx, uid, res.OrderNo)
		if seen[pay.TotalTransfer] {
			t.Fatalf("nominal %d dipakai dua kali", pay.TotalTransfer)
		}
		seen[pay.TotalTransfer] = true
	}
}
