package notify

// Kabar WA otomatis untuk dapur (portal penjual, docs/flow.md §8a): pesanan baru dibayar, stok menipis,
// pencairan dibayar, ringkasan ulasan, permintaan kronologi komplain. Memakai sesi WhatsApp yang sama dan
// tunduk pada sakelar WhatsApp otomatis di Pengaturan › Notifikasi otomatis.

import (
	"context"
	"errors"
	"log/slog"
	"strings"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
)

const maxKitchenWAAttempts = 5

// KitchenWAText: isi pesan WA untuk dapur. Tautan relatif dijadikan tautan penuh ke web.
func KitchenWAText(webOrigin, title, body string, link *string) string {
	var b strings.Builder
	b.WriteString("*Frosmart · Portal penjual*\n")
	b.WriteString(title)
	if body != "" {
		b.WriteString("\n")
		b.WriteString(body)
	}
	if link != nil && *link != "" {
		u := *link
		if strings.HasPrefix(u, "/") {
			u = strings.TrimRight(webOrigin, "/") + u
		}
		b.WriteString("\n\n")
		b.WriteString(u)
	}
	return b.String()
}

// RunKitchenOnce memproses satu batch antrean WA dapur. Mengembalikan jumlah yang diproses.
func (d *Dispatcher) RunKitchenOnce(ctx context.Context) (int, error) {
	rows, err := d.Q.ClaimKitchenWA(ctx, 20)
	if err != nil || len(rows) == 0 {
		return 0, err
	}
	set := d.settings(ctx)
	for _, r := range rows {
		if err := d.handleKitchen(ctx, set, r); err != nil {
			slog.ErrorContext(ctx, "WA dapur", "id", r.ID, "err", err)
		}
	}
	return len(rows), nil
}

func (d *Dispatcher) finishKitchen(ctx context.Context, id int64, status, errMsg string) error {
	return d.Q.FinishKitchenWA(ctx, store.FinishKitchenWAParams{ID: id, WaStatus: status, WaError: ptr(errMsg)})
}

func (d *Dispatcher) handleKitchen(ctx context.Context, set Settings, r store.ClaimKitchenWARow) error {
	maxAge := d.MaxAge
	if maxAge == 0 {
		maxAge = 6 * time.Hour
	}
	switch {
	case r.WaRecipient == nil || *r.WaRecipient == "":
		return d.finishKitchen(ctx, r.ID, "dilewati", "Nomor PIC dapur kosong")
	case !set.WA:
		return d.finishKitchen(ctx, r.ID, "dilewati", "WhatsApp otomatis dimatikan")
	case d.WA == nil:
		return d.finishKitchen(ctx, r.ID, "dilewati", "Layanan WhatsApp tidak berjalan")
	case d.now().Sub(r.CreatedAt) > maxAge:
		return d.finishKitchen(ctx, r.ID, "gagal", "Tidak terkirim dalam 6 jam (WhatsApp belum terhubung?)")
	}
	if !d.WA.Ready() {
		return d.Q.RetryKitchenWA(ctx, store.RetryKitchenWAParams{ID: r.ID, WaError: ptr("Menunggu WhatsApp terhubung"), WaNextAt: d.now().Add(time.Minute)})
	}
	sctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	err := d.WA.Send(sctx, *r.WaRecipient, KitchenWAText(d.WebOrigin, r.Title, r.Body, r.Link))
	cancel()
	switch {
	case err == nil:
		return d.finishKitchen(ctx, r.ID, "terkirim", "")
	case errors.Is(err, ErrNotOnWhatsApp):
		return d.finishKitchen(ctx, r.ID, "gagal", "Nomor PIC dapur tidak terdaftar di WhatsApp")
	case r.WaAttempts >= maxKitchenWAAttempts:
		return d.finishKitchen(ctx, r.ID, "gagal", err.Error())
	}
	return d.Q.RetryKitchenWA(ctx, store.RetryKitchenWAParams{ID: r.ID, WaError: ptr(err.Error()), WaNextAt: d.now().Add(time.Duration(r.WaAttempts) * time.Minute)})
}
