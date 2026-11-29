// Package jobs: task asynq yang dijalankan biner yang sama dengan mode "worker".
// Task terjadwal: kadaluarsa pesanan (tiap menit), bersihkan upload; berikutnya selesai otomatis (Tahap 5),
// pengingat bukti > 30 menit (Tahap 4).
package jobs

import (
	"context"
	"log/slog"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/frosmart/frosmart-manual/apps/api/internal/storage"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/hibiken/asynq"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	TaskCleanupUploads = "uploads:cleanup"
	TaskExpireOrders   = "orders:expire"
)

type Worker struct {
	Pool    *pgxpool.Pool
	Storage storage.ObjectStorage
}

// Schedules: cron (zona WIB).
func Schedules() map[string]string {
	return map[string]string{
		TaskCleanupUploads: "17 * * * *",
		TaskExpireOrders:   "* * * * *",
	}
}

func (w *Worker) Mux() *asynq.ServeMux {
	mux := asynq.NewServeMux()
	mux.HandleFunc(TaskCleanupUploads, w.cleanupUploads)
	mux.HandleFunc(TaskExpireOrders, w.expireOrders)
	return mux
}

// cleanupUploads menghapus presign yang tidak pernah dikonfirmasi (> 24 jam).
func (w *Worker) cleanupUploads(ctx context.Context, _ *asynq.Task) error {
	q := store.New(w.Pool)
	rows, err := q.DeleteStalePendingUploads(ctx, time.Now().Add(-24*time.Hour))
	if err != nil {
		return err
	}
	for _, r := range rows {
		_ = w.Storage.Delete(ctx, r.Bucket, r.ObjectKey)
	}
	slog.InfoContext(ctx, "upload pending dibersihkan", "jumlah", len(rows))
	return nil
}

// expireOrders: pesanan yang lewat batas transfer → kadaluarsa, stok dikembalikan.
func (w *Worker) expireOrders(ctx context.Context, _ *asynq.Task) error {
	shop := &service.Shop{Pool: w.Pool, Q: store.New(w.Pool), Img: func(string) string { return "" }}
	for {
		n, err := shop.ExpireDue(ctx, time.Now())
		if err != nil {
			return err
		}
		if n > 0 {
			slog.InfoContext(ctx, "pesanan kadaluarsa", "jumlah", n)
		}
		if n < 100 {
			return nil
		}
	}
}
