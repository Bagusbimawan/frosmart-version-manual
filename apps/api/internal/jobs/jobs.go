// Package jobs: task asynq yang dijalankan biner yang sama dengan mode "worker".
// Task terjadwal: kadaluarsa pesanan (tiap menit), bersihkan upload; berikutnya selesai otomatis (Tahap 5),
// pengingat bukti > 30 menit (Tahap 4).
package jobs

import (
	"context"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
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
	TaskAutoComplete   = "orders:auto_complete"
	TaskReviewSummary  = "kitchens:review_summary"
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
		TaskAutoComplete:   "*/10 * * * *",
		TaskReviewSummary:  "0 19 * * *", // ringkasan ulasan harian untuk dapur, 19.00 WIB
	}
}

func (w *Worker) Mux() *asynq.ServeMux {
	mux := asynq.NewServeMux()
	mux.HandleFunc(TaskCleanupUploads, w.cleanupUploads)
	mux.HandleFunc(TaskExpireOrders, w.expireOrders)
	mux.HandleFunc(TaskAutoComplete, w.autoComplete)
	mux.HandleFunc(TaskReviewSummary, w.reviewSummary)
	return mux
}

// reviewSummary: kabar "ulasan baru hari ini" untuk dapur yang punya ulasan tayang dalam 24 jam terakhir.
// WA hanya terkirim kalau dapur menyalakan preferensi "Ringkasan ulasan" (bawaan mati).
func (w *Worker) reviewSummary(ctx context.Context, _ *asynq.Task) error {
	q := store.New(w.Pool)
	rows, err := q.KitchensWithNewReviews(ctx, time.Now().Add(-24*time.Hour))
	if err != nil {
		return err
	}
	for _, r := range rows {
		body := fmt.Sprintf("%d ulasan baru hari ini, rata-rata %s/5.", r.Reviews, strings.Replace(strconv.FormatFloat(r.AvgRating, 'f', 1, 64), ".", ",", 1))
		if err := service.NotifyKitchen(ctx, q, r.KitchenID, "ulasan", "Ringkasan ulasan", body, "/penjual/komplain?tab=ulasan"); err != nil {
			slog.ErrorContext(ctx, "ringkasan ulasan", "kitchen", r.KitchenID, "err", err)
		}
	}
	return nil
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
	// Idempotency-Key checkout cukup disimpan 7 hari.
	return q.DeleteOldOrderRequestKeys(ctx, time.Now().Add(-7*24*time.Hour))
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

// autoComplete: kiriman diterima > 2 hari tanpa komplain terbuka → selesai (pesanan ikut selesai).
func (w *Worker) autoComplete(ctx context.Context, _ *asynq.Task) error {
	f := &service.Fulfillment{Shop: &service.Shop{Pool: w.Pool, Q: store.New(w.Pool), Img: func(string) string { return "" }}}
	n, err := f.AutoComplete(ctx, time.Now())
	if err == nil && n > 0 {
		slog.InfoContext(ctx, "pesanan selesai otomatis", "jumlah", n)
	}
	return err
}
