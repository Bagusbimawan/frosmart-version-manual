package service

// Kabar untuk dapur mitra (docs/flow.md §8a): tercatat in-app (kitchen_notifications) dan, kalau
// preferensi dapur menyala, masuk antrean WhatsApp ke nomor PIC. Pengiriman WA tetap mengikuti
// saklar WA otomatis di Pengaturan (dicek oleh dispatcher).

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
)

// KitchenPrefs: notify_prefs dapur. Nilai kosong = bawaan (lihat migrasi 000025).
type KitchenPrefs struct {
	NewOrder   *bool `json:"new_order"`
	LowStock   *bool `json:"low_stock"`
	PayoutPaid *bool `json:"payout_paid"`
	Review     *bool `json:"review"`
}

func on(b *bool, def bool) bool {
	if b == nil {
		return def
	}
	return *b
}

func ParseKitchenPrefs(raw json.RawMessage) KitchenPrefs {
	var p KitchenPrefs
	_ = json.Unmarshal(raw, &p)
	return p
}

// WantsWA: jenis kabar → saklar dapur. Permintaan kronologi komplain selalu dikirim (ada batas waktu).
func (p KitchenPrefs) WantsWA(kind string) bool {
	switch kind {
	case "pesanan_baru":
		return on(p.NewOrder, true)
	case "stok_menipis":
		return on(p.LowStock, true)
	case "pencairan":
		return on(p.PayoutPaid, true)
	case "ulasan":
		return on(p.Review, false)
	case "komplain":
		return true
	}
	return false
}

// NotifyKitchen mencatat kabar untuk dapur dan menaruhnya di antrean WA kalau dapur menginginkannya.
func NotifyKitchen(ctx context.Context, q *store.Queries, kitchenID uuid.UUID, kind, title, body, link string) error {
	return NotifyKitchenAt(ctx, q, kitchenID, kind, title, body, link, nil)
}

// NotifyKitchenAt: sama dengan NotifyKitchen, tapi WA baru dikirim mulai sendAt (mis. setelah jendela undo).
func NotifyKitchenAt(ctx context.Context, q *store.Queries, kitchenID uuid.UUID, kind, title, body, link string, sendAt *time.Time) error {
	k, err := q.KitchenNotifyTarget(ctx, kitchenID)
	if err != nil {
		return err
	}
	status := "dilewati"
	var to *string
	if ParseKitchenPrefs(k.NotifyPrefs).WantsWA(kind) && k.PicPhone != "" {
		status, to = "antre", &k.PicPhone
	}
	var l *string
	if link != "" {
		l = &link
	}
	_, err = q.AddKitchenNotification(ctx, store.AddKitchenNotificationParams{
		KitchenID: kitchenID, Kind: kind, Title: title, Body: body, Link: l, WaStatus: status, WaRecipient: to, WaNextAt: sendAt,
	})
	return err
}

// OrderPaidLink: tautan kabar "pesanan baru dibayar" untuk satu pesanan (dipakai juga untuk membatalkannya saat undo).
func OrderPaidLink(orderNo string) string { return "/penjual/pesanan?pesanan=" + orderNo }

// NotifyKitchensOrderPaid: setelah pembayaran diterima — target produksi pre-order dan kabar ke tiap dapur.
func NotifyKitchensOrderPaid(ctx context.Context, q *store.Queries, orderID uuid.UUID, sendAt time.Time) error {
	if err := q.SetOrderProduceBy(ctx, orderID); err != nil {
		return err
	}
	rows, err := q.OrderKitchenSummaries(ctx, orderID)
	if err != nil {
		return err
	}
	for _, r := range rows {
		title := "Pesanan baru dibayar · " + r.OrderNo
		body := r.Items + "."
		if r.HasPreorder {
			body += " Berisi pre-order: mulai produksi sekarang."
		} else {
			body += " Kemas sebelum jam jemput, lalu tandai siap dijemput."
		}
		if err := NotifyKitchenAt(ctx, q, r.KitchenID, "pesanan_baru", title, body, OrderPaidLink(r.OrderNo), &sendAt); err != nil {
			return err
		}
	}
	return nil
}

// StockChanged mencatat perubahan stok di Riwayat perubahan dan mengirim kabar "stok menipis"
// saat stok turun melewati batas yang diatur dapur.
func StockChanged(ctx context.Context, q *store.Queries, productID, kitchenID uuid.UUID, name string, before, after int32, actorType, actorName, reason string) error {
	if before == after {
		return nil
	}
	msg := fmt.Sprintf("stok %s %d → %d", name, before, after)
	if reason != "" {
		msg += " (" + reason + ")"
	}
	pid := productID
	if err := q.AddKitchenActivity(ctx, store.AddKitchenActivityParams{KitchenID: kitchenID, ProductID: &pid, ActorType: actorType, ActorName: actorName, Message: msg}); err != nil {
		return err
	}
	k, err := q.KitchenNotifyTarget(ctx, kitchenID)
	if err != nil {
		return err
	}
	if t := k.LowStockThreshold; after < before && before > t && after <= t {
		body := fmt.Sprintf("Stok %s tinggal %d pak (batas %d). Tambah stok di portal penjual kalau sudah ada yang siap kirim.", name, after, t)
		if after == 0 {
			body = fmt.Sprintf("Stok %s habis. Produk tampil \"Stok habis\" kecuali pre-order aktif.", name)
		}
		return NotifyKitchen(ctx, q, kitchenID, "stok_menipis", "Stok "+name+" menipis", body, "/penjual/produk")
	}
	return nil
}

func ptrStr(s string) *string { return &s }

// Resolved: preferensi dengan nilai bawaan terisi (untuk ditampilkan di Profil dapur).
func (p KitchenPrefs) Resolved() map[string]bool {
	return map[string]bool{"new_order": on(p.NewOrder, true), "low_stock": on(p.LowStock, true), "payout_paid": on(p.PayoutPaid, true), "review": on(p.Review, false)}
}
