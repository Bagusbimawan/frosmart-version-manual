package gate

import (
	"context"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

func client(t *testing.T) *redis.Client {
	url := os.Getenv("TEST_REDIS_URL")
	if url == "" {
		t.Skip("TEST_REDIS_URL belum diatur")
	}
	opt, err := redis.ParseURL(url)
	if err != nil {
		t.Fatal(err)
	}
	c := redis.NewClient(opt)
	t.Cleanup(func() { c.Close() })
	return c
}

func TestGateLimitsPerProduct(t *testing.T) {
	g := &Gate{Redis: client(t), PerProduct: 3, Hold: 5 * time.Second}
	ctx := context.Background()
	hot, other := uuid.New(), uuid.New()

	var in, max atomic.Int32
	var admitted, rejected atomic.Int32
	var wg sync.WaitGroup
	for range 50 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			rel, ok := g.Enter(ctx, []uuid.UUID{hot})
			defer rel()
			if !ok {
				rejected.Add(1)
				return
			}
			admitted.Add(1)
			n := in.Add(1)
			for {
				m := max.Load()
				if n <= m || max.CompareAndSwap(m, n) {
					break
				}
			}
			time.Sleep(20 * time.Millisecond)
			in.Add(-1)
		}()
	}
	wg.Wait()
	if max.Load() > 3 || admitted.Load() == 0 || rejected.Load() == 0 {
		t.Fatalf("maks bersamaan=%d masuk=%d ditolak=%d", max.Load(), admitted.Load(), rejected.Load())
	}

	// Produk lain tidak ikut tertahan; slot penuh di salah satu produk → slot produk lain dilepas lagi.
	var rels []func()
	for range 3 {
		r, ok := g.Enter(ctx, []uuid.UUID{hot})
		if !ok {
			t.Fatal("slot seharusnya kosong lagi")
		}
		rels = append(rels, r)
	}
	if _, ok := g.Enter(ctx, []uuid.UUID{other, hot}); ok {
		t.Fatal("hot penuh, seharusnya ditolak")
	}
	if r, ok := g.Enter(ctx, []uuid.UUID{other}); !ok {
		t.Fatal("produk lain tidak boleh ikut tertahan / slot other harus dilepas")
	} else {
		r()
	}
	for _, r := range rels {
		r()
	}

	// Slot bocor (proses mati) kedaluwarsa sendiri.
	short := &Gate{Redis: g.Redis, PerProduct: 1, Hold: 100 * time.Millisecond}
	leak := uuid.New()
	if _, ok := short.Enter(ctx, []uuid.UUID{leak}); !ok { // tidak di-release
		t.Fatal("slot pertama")
	}
	time.Sleep(150 * time.Millisecond)
	if _, ok := short.Enter(ctx, []uuid.UUID{leak}); !ok {
		t.Fatal("slot bocor seharusnya sudah kedaluwarsa")
	}
}

func TestGateFailOpen(t *testing.T) {
	g := &Gate{Redis: redis.NewClient(&redis.Options{Addr: "127.0.0.1:1", DialTimeout: 100 * time.Millisecond}), PerProduct: 1}
	if _, ok := g.Enter(context.Background(), []uuid.UUID{uuid.New()}); !ok {
		t.Fatal("Redis mati → gerbang harus terbuka")
	}
}
