package service

import (
	"context"
	"sync"
	"testing"
)

// Pembeli menekan "Buat pesanan" berkali-kali / jaringan mengulang request → tetap satu pesanan.
func TestCheckoutDoubleSubmit(t *testing.T) {
	shop, pool := setupShop(t)
	ctx := context.Background()

	run := func(key string) (map[string]int, map[string]int, int) {
		uid, aid := newBuyer(t, pool)
		if _, err := shop.ReplaceCart(ctx, uid, []CartLineIn{{ProductID: pDimsum, Qty: 1}}); err != nil {
			t.Fatal(err)
		}
		q, err := shop.Quote(ctx, uid, aid)
		if err != nil {
			t.Fatal(err)
		}
		var wg sync.WaitGroup
		var mu sync.Mutex
		nos, errs := map[string]int{}, map[string]int{}
		for range 5 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				res, err := shop.CreateOrder(ctx, uid, aid, q.Total, key)
				mu.Lock()
				defer mu.Unlock()
				if err != nil {
					errs[code(err)]++
				} else {
					nos[res.OrderNo]++
				}
			}()
		}
		wg.Wait()
		var n int
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM orders WHERE user_id = $1`, uid).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return nos, errs, n
	}

	// Dengan Idempotency-Key yang sama: kelima request mendapat pesanan yang sama.
	nos, errs, n := run("chk-0b7f2a1e-key")
	if n != 1 || len(nos) != 1 || len(errs) != 0 {
		t.Fatalf("dengan kunci: %d pesanan, hasil %v, error %v", n, nos, errs)
	}
	for _, c := range nos {
		if c != 5 {
			t.Fatalf("dengan kunci: %v", nos)
		}
	}
	// Tanpa kunci: tetap satu pesanan, sisanya "keranjang kosong".
	nos, errs, n = run("")
	if n != 1 || len(nos) != 1 || errs["cart_empty"] != 4 { // keranjang sudah dikosongkan request pertama
		t.Fatalf("tanpa kunci: %d pesanan, hasil %v, error %v", n, nos, errs)
	}
}
