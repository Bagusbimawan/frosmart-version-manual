// Package gate: gerbang antrean checkout di Redis untuk saat "war" (banyak pembeli berebut produk yang sama).
//
// Stok tetap dijaga Postgres (FOR UPDATE + CHECK stock >= 0): Redis bukan sumber kebenaran stok.
// Gerbang ini hanya membatasi berapa transaksi checkout per produk yang boleh menunggu kunci baris
// sekaligus, supaya koneksi database tidak habis dipakai antrean satu produk dan seluruh situs ikut macet.
// Kalau Redis bermasalah, gerbang terbuka (fail-open): checkout tetap berjalan, hanya tanpa pembatas.
package gate

import (
	"context"
	"log/slog"
	"sort"
	"time"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

type Gate struct {
	Redis      *redis.Client
	PerProduct int           // maks. checkout bersamaan per produk
	Hold       time.Duration // slot dianggap bocor setelah ini (proses mati di tengah jalan)
}

// Sorted set per produk: anggota = token pemegang slot, skor = waktu kedaluwarsa (ms).
var acquire = redis.NewScript(`
local now = tonumber(ARGV[1])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[2]) then return 0 end
redis.call('ZADD', KEYS[1], now + tonumber(ARGV[3]), ARGV[4])
redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[3]) * 2)
return 1`)

func key(id uuid.UUID) string { return "frosmart:checkout:gate:" + id.String() }

// Enter mengambil satu slot di setiap produk (urut id). ok=false kalau ada produk yang sedang penuh.
// release wajib dipanggil (aman walau ok=false).
func (g *Gate) Enter(ctx context.Context, products []uuid.UUID) (release func(), ok bool) {
	release = func() {}
	if g == nil || g.Redis == nil || g.PerProduct <= 0 || len(products) == 0 {
		return release, true
	}
	ids := append([]uuid.UUID(nil), products...)
	sort.Slice(ids, func(i, j int) bool { return ids[i].String() < ids[j].String() })
	token := uuid.NewString()
	hold := g.Hold
	if hold == 0 {
		hold = 20 * time.Second
	}
	var held []string
	release = func() {
		if len(held) == 0 {
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		pipe := g.Redis.Pipeline()
		for _, k := range held {
			pipe.ZRem(ctx, k, token)
		}
		_, _ = pipe.Exec(ctx)
	}
	for _, id := range ids {
		k := key(id)
		n, err := acquire.Run(ctx, g.Redis, []string{k}, time.Now().UnixMilli(), g.PerProduct, hold.Milliseconds(), token).Int()
		if err != nil {
			slog.WarnContext(ctx, "gerbang checkout: Redis bermasalah, lanjut tanpa pembatas", "err", err)
			return release, true
		}
		if n == 0 {
			release()
			held = nil
			return func() {}, false
		}
		held = append(held, k)
	}
	return release, true
}
