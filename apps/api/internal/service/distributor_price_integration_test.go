package service

import (
	"context"
	"testing"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
)

// Kerja sama harga distributor: harga distributor di-snapshot per item saat checkout,
// lalu dipakai menghitung hak dapur (pencairan) — tidak berubah walau harga produk diubah setelahnya.
func TestDistributorPriceSnapshot(t *testing.T) {
	shop, pool := setupShop(t)
	ctx := context.Background()
	var price int64
	if err := pool.QueryRow(ctx, `UPDATE products SET distributor_price = price - 5000 WHERE id = $1 RETURNING price`, pDimsum).Scan(&price); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE products SET distributor_price = NULL WHERE id = $1`, pBakso); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `UPDATE products SET distributor_price = NULL WHERE id = $1`, pDimsum)
	})
	// Harga distributor > harga jual ditolak database.
	if _, err := pool.Exec(ctx, `UPDATE products SET distributor_price = price + 1 WHERE id = $1`, pDimsum); err == nil {
		t.Fatal("harga distributor di atas harga jual harus ditolak")
	}

	uid, aid := newBuyer(t, pool)
	if _, err := shop.ReplaceCart(ctx, uid, []CartLineIn{{ProductID: pDimsum, Qty: 2}, {ProductID: pBakso, Qty: 1}}); err != nil {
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
	// Harga distributor diubah setelah pesanan dibuat → snapshot tetap.
	if _, err := pool.Exec(ctx, `UPDATE products SET distributor_price = price - 1000 WHERE id = $1`, pDimsum); err != nil {
		t.Fatal(err)
	}
	var dimsumCost, baksoCost *int64
	if err := pool.QueryRow(ctx, `SELECT
		(SELECT oi.unit_cost FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.order_no = $1 AND oi.product_id = $2),
		(SELECT oi.unit_cost FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.order_no = $1 AND oi.product_id = $3)`,
		o.OrderNo, pDimsum, pBakso).Scan(&dimsumCost, &baksoCost); err != nil {
		t.Fatal(err)
	}
	if dimsumCost == nil || *dimsumCost != price-5000 {
		t.Fatalf("snapshot harga distributor dimsum salah: %v", dimsumCost)
	}
	if baksoCost != nil {
		t.Fatalf("produk tanpa harga distributor harus NULL, dapat %d", *baksoCost)
	}

	// Kiriman selesai → rincian pencairan memakai harga distributor.
	var kitchenID, shipID uuid.UUID
	if err := pool.QueryRow(ctx, `UPDATE shipments s SET status = 'selesai', completed_at = now() FROM orders o, order_items oi
		WHERE o.id = s.order_id AND o.order_no = $1 AND oi.shipment_id = s.id AND oi.product_id = $2 RETURNING s.kitchen_id, s.id`, o.OrderNo, pDimsum).Scan(&kitchenID, &shipID); err != nil {
		t.Fatal(err)
	}
	from, to := time.Now().Add(-time.Hour), time.Now().Add(time.Hour)
	rows, err := shop.Q.PayoutOrders(ctx, store.PayoutOrdersParams{KitchenID: kitchenID, FromTs: &from, ToTs: &to})
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range rows {
		if r.ShipmentID != shipID {
			continue
		}
		var want int64
		if err := pool.QueryRow(ctx, `SELECT sum(qty * unit_cost) FILTER (WHERE unit_cost IS NOT NULL) FROM order_items WHERE shipment_id = $1`, shipID).Scan(&want); err != nil {
			t.Fatal(err)
		}
		wantComplete := true
		if err := pool.QueryRow(ctx, `SELECT bool_and(unit_cost IS NOT NULL) FROM order_items WHERE shipment_id = $1`, shipID).Scan(&wantComplete); err != nil {
			t.Fatal(err)
		}
		if r.Cost != want || r.CostComplete != wantComplete || r.Amount <= r.Cost {
			t.Fatalf("rincian pencairan: %+v (mau cost %d lengkap %v)", r, want, wantComplete)
		}
		return
	}
	t.Fatal("kiriman selesai tidak muncul di rincian pencairan")
}
