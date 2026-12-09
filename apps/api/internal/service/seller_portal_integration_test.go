package service

import (
	"context"
	"testing"

	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
)

func cartItem(t *testing.T, cv CartView, pid uuid.UUID) CartItem {
	t.Helper()
	for _, k := range cv.Kitchens {
		for _, it := range k.Items {
			if it.ProductID == pid {
				return it
			}
		}
	}
	t.Fatalf("produk %s tidak ada di keranjang", pid)
	return CartItem{}
}

// Pre-order (docs/flow.md §8a): stok 0 + pre-order aktif → bisa dibeli, qty dibatasi maks. per pesanan,
// stok tidak dikurangi, kiriman ditandai menunggu produksi.
func TestPreorderCheckout(t *testing.T) {
	shop, pool := setupShop(t)
	ctx := context.Background()
	var oldStock int32
	if err := pool.QueryRow(ctx, `SELECT stock FROM products WHERE id = $1`, pDimsum).Scan(&oldStock); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE products SET stock = 0, preorder_enabled = true, preorder_days = 3, preorder_max_per_order = 3,
		preorder_weekly_quota = 50 WHERE id = $1`, pDimsum); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `UPDATE products SET stock = $2, preorder_enabled = false, preorder_weekly_quota = NULL WHERE id = $1`, pDimsum, oldStock)
	})
	uid, aid := newBuyer(t, pool)
	cv, err := shop.ReplaceCart(ctx, uid, []CartLineIn{{ProductID: pDimsum, Qty: 5}})
	if err != nil {
		t.Fatal(err)
	}
	it := cartItem(t, cv, pDimsum)
	if !it.Preorder || it.PreorderDays != 3 || it.Reason != "" {
		t.Fatalf("item harus pre-order 3 hari, dapat %+v", it)
	}
	if it.Qty != 3 {
		t.Fatalf("qty pre-order harus dibatasi 3, dapat %d", it.Qty)
	}
	// Klien menyimpan qty yang sudah disesuaikan sebelum checkout.
	if _, err := shop.ReplaceCart(ctx, uid, []CartLineIn{{ProductID: pDimsum, Qty: it.Qty}}); err != nil {
		t.Fatal(err)
	}
	q, err := shop.Quote(ctx, uid, aid)
	if err != nil {
		t.Fatal(err)
	}
	o, err := shop.CreateOrder(ctx, uid, aid, q.Total, "")
	if err != nil {
		t.Fatal(err)
	}
	var stock int32
	var days *int16
	var prod *string
	if err := pool.QueryRow(ctx, `SELECT p.stock, oi.preorder_days, s.production_status FROM order_items oi
		JOIN orders o ON o.id = oi.order_id JOIN shipments s ON s.id = oi.shipment_id JOIN products p ON p.id = oi.product_id
		WHERE o.order_no = $1 AND oi.product_id = $2`, o.OrderNo, pDimsum).Scan(&stock, &days, &prod); err != nil {
		t.Fatal(err)
	}
	if stock != 0 {
		t.Fatalf("pre-order tidak boleh mengurangi stok, stok %d", stock)
	}
	if days == nil || *days != 3 || prod == nil || *prod != "menunggu" {
		t.Fatalf("snapshot pre-order salah: days=%v produksi=%v", days, prod)
	}

	// Dapur libur → barang tidak bisa dibeli.
	var kid uuid.UUID
	if err := pool.QueryRow(ctx, `UPDATE kitchens k SET accepting_orders = false FROM products p WHERE p.id = $1 AND k.id = p.kitchen_id RETURNING k.id`, pDimsum).Scan(&kid); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(context.Background(), `UPDATE kitchens SET accepting_orders = true WHERE id = $1`, kid) })
	uid2, _ := newBuyer(t, pool)
	cv, err = shop.ReplaceCart(ctx, uid2, []CartLineIn{{ProductID: pDimsum, Qty: 1}})
	if err != nil {
		t.Fatal(err)
	}
	if r := cartItem(t, cv, pDimsum).Reason; r != "libur" {
		t.Fatalf("dapur tidak menerima pesanan → alasan libur, dapat %q", r)
	}
}

// Pencairan lewat pengajuan (docs/flow.md §7): saldo dari kiriman selesai, satu pengajuan aktif per dapur.
func TestPayoutRequestBalance(t *testing.T) {
	shop, pool := setupShop(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `UPDATE products SET distributor_price = price - 5000 WHERE id = $1`, pDimsum); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `UPDATE products SET distributor_price = NULL WHERE id = $1`, pDimsum)
	})
	uid, aid := newBuyer(t, pool)
	if _, err := shop.ReplaceCart(ctx, uid, []CartLineIn{{ProductID: pDimsum, Qty: 2}}); err != nil {
		t.Fatal(err)
	}
	q, err := shop.Quote(ctx, uid, aid)
	if err != nil {
		t.Fatal(err)
	}
	o, err := shop.CreateOrder(ctx, uid, aid, q.Total, "")
	if err != nil {
		t.Fatal(err)
	}
	var kid uuid.UUID
	if err := pool.QueryRow(ctx, `SELECT kitchen_id FROM products WHERE id = $1`, pDimsum).Scan(&kid); err != nil {
		t.Fatal(err)
	}
	// Bersihkan pengajuan lama dapur ini dari tes sebelumnya.
	if _, err := pool.Exec(ctx, `DELETE FROM payout_requests WHERE kitchen_id = $1`, kid); err != nil {
		t.Fatal(err)
	}
	before, err := shop.Q.KitchenBalance(ctx, kid)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE shipments s SET status = 'selesai', completed_at = now() FROM orders o
		WHERE o.id = s.order_id AND o.order_no = $1 AND s.kitchen_id = $2`, o.OrderNo, kid); err != nil {
		t.Fatal(err)
	}
	after, err := shop.Q.KitchenBalance(ctx, kid)
	if err != nil {
		t.Fatal(err)
	}
	var due int64
	if err := pool.QueryRow(ctx, `SELECT sum(oi.qty * oi.unit_cost) FROM order_items oi JOIN orders o ON o.id = oi.order_id
		WHERE o.order_no = $1 AND oi.product_id = $2`, o.OrderNo, pDimsum).Scan(&due); err != nil {
		t.Fatal(err)
	}
	if after.Earned-before.Earned != due {
		t.Fatalf("hak dapur bertambah %d, harusnya %d", after.Earned-before.Earned, due)
	}
	amt := after.Earned - after.Refunds - after.LegacyPaid - after.RequestedPaid
	if _, err := shop.Q.CreatePayoutRequest(ctx, store.CreatePayoutRequestParams{KitchenID: kid, Amount: amt, BankSnapshot: []byte(`{}`)}); err != nil {
		t.Fatal(err)
	}
	if _, err := shop.Q.CreatePayoutRequest(ctx, store.CreatePayoutRequestParams{KitchenID: kid, Amount: 1, BankSnapshot: []byte(`{}`)}); err == nil {
		t.Fatal("pengajuan kedua saat masih ada yang aktif harus ditolak")
	}
	b, err := shop.Q.KitchenBalance(ctx, kid)
	if err != nil {
		t.Fatal(err)
	}
	if b.Processing != amt {
		t.Fatalf("sedang diproses %d, harusnya %d", b.Processing, amt)
	}
	if avail := b.Earned - b.Refunds - b.LegacyPaid - b.RequestedPaid - b.Processing; avail != 0 {
		t.Fatalf("setelah diajukan saldo bisa dicairkan harus 0, dapat %d", avail)
	}
	_, _ = pool.Exec(context.Background(), `DELETE FROM payout_requests WHERE kitchen_id = $1`, kid)
}
