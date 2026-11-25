package domain

import (
	"crypto/rand"
	"fmt"
	"math/big"
)

// Status pembayaran (orders.payment_status).
const (
	PayWaiting   = "menunggu_pembayaran"
	PayVerifying = "menunggu_verifikasi"
	PayRejected  = "bukti_ditolak"
	PayPaid      = "dibayar"
	PayExpired   = "kadaluarsa"
	PayCancelled = "dibatalkan"
)

// Status kiriman (shipments.status).
const (
	ShipWaitSchedule = "menunggu_jadwal"
	ShipPacking      = "dikemas"
	ShipShipped      = "dikirim"
	ShipDelivered    = "diterima"
	ShipDone         = "selesai"
	ShipProblem      = "bermasalah"
	ShipCancelled    = "dibatalkan"
)

// DisplayStatus adalah status tampilan untuk tab "Pesanan saya" & StatusPesanan--*.
type DisplayStatus struct {
	Key          string `json:"key"`
	Tab          string `json:"tab"`
	ShippedCount int    `json:"shipped_count,omitempty"` // "Dikirim · 1 dari 2"
	ShipCount    int    `json:"ship_count,omitempty"`
}

// DeriveDisplayStatus: tabel di docs/flow.md §2.
func DeriveDisplayStatus(paymentStatus string, shipmentStatuses []string) DisplayStatus {
	switch paymentStatus {
	case PayWaiting:
		return DisplayStatus{Key: "bayar", Tab: "belum_bayar"}
	case PayRejected:
		return DisplayStatus{Key: "ditolak", Tab: "belum_bayar"}
	case PayVerifying:
		return DisplayStatus{Key: "verifikasi", Tab: "dicek_admin"}
	case PayExpired, PayCancelled:
		return DisplayStatus{Key: "batal", Tab: "dibatalkan"}
	}

	var active, packing, shipped, delivered, done int
	for _, s := range shipmentStatuses {
		if s == ShipCancelled {
			continue
		}
		active++
		switch s {
		case ShipPacking:
			packing++
		case ShipShipped:
			shipped++
		case ShipDelivered, ShipProblem:
			delivered++
		case ShipDone:
			done++
		}
	}
	n := active
	switch {
	case active == 0:
		return DisplayStatus{Key: "batal", Tab: "dibatalkan"}
	case done == n:
		return DisplayStatus{Key: "selesai", Tab: "selesai"}
	case delivered+done == n:
		return DisplayStatus{Key: "sampai", Tab: "dikirim"}
	case shipped+delivered+done > 0:
		return DisplayStatus{Key: "dikirim", Tab: "dikirim", ShippedCount: shipped + delivered + done, ShipCount: n}
	case packing > 0:
		return DisplayStatus{Key: "dikemas", Tab: "diproses"}
	default:
		return DisplayStatus{Key: "diterima", Tab: "diproses"}
	}
}

// UniqueCode mengacak kode 001–499. Keunikan total+kode dijamin oleh unique index parsial
// orders_unpaid_total_uniq; pemanggil mengulang kalau terjadi bentrok.
func UniqueCode() int {
	n, err := rand.Int(rand.Reader, big.NewInt(499))
	if err != nil {
		panic(err)
	}
	return int(n.Int64()) + 1
}

// IceGelPacks: 3 pak kalau lama antar > 2 jam, selain itu 2 pak.
func IceGelPacks(durationMinutes, thresholdMinutes, many, few int) int {
	if durationMinutes > thresholdMinutes {
		return many
	}
	return few
}

// ShippingRules disimpan di settings["shipping_rules"].
type ShippingRules struct {
	BaseWeightKg        int   `json:"base_weight_kg"`
	ExtraPerKg          int64 `json:"extra_per_kg"`
	MaxDurationMinutes  int   `json:"max_duration_minutes"`
	IceGelThresholdMins int   `json:"ice_gel_threshold_minutes"`
	IceGelMany          int   `json:"ice_gel_many"`
	IceGelFew           int   `json:"ice_gel_few"`
}

// ShippingFee: tarif dasar untuk berat ≤ BaseWeightKg, + ExtraPerKg per kg berikutnya (dibulatkan ke atas).
func ShippingFee(baseRate int64, weightGrams int, r ShippingRules) int64 {
	base := r.BaseWeightKg * 1000
	if weightGrams <= base {
		return baseRate
	}
	extraKg := (weightGrams - base + 999) / 1000
	return baseRate + int64(extraKg)*r.ExtraPerKg
}

// OrderNo: ORD-YYMMDD-NNNN.
func OrderNo(yymmdd string, seq int64) string {
	return fmt.Sprintf("ORD-%s-%04d", yymmdd, seq%10000)
}
