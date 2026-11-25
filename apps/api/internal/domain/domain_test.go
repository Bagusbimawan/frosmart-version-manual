package domain

import (
	"testing"
	"time"
)

func TestRupiah(t *testing.T) {
	cases := map[int64]string{0: "Rp0", 999: "Rp999", 1000: "Rp1.000", 255137: "Rp255.137", 12500000: "Rp12.500.000"}
	for in, want := range cases {
		if got := Rupiah(in); got != want {
			t.Errorf("Rupiah(%d) = %q, mau %q", in, got, want)
		}
	}
}

func TestTemp(t *testing.T) {
	if got := Temp(-19.2); got != "−19,2 °C" {
		t.Errorf("got %q", got)
	}
	if got := Temp(-15); got != "−15,0 °C" {
		t.Errorf("got %q", got)
	}
	if !TempSafe(-15) || TempSafe(-14.9) {
		t.Error("batas aman −15 °C salah")
	}
}

func TestDateTimeWIB(t *testing.T) {
	ts := time.Date(2026, 11, 24, 7, 12, 0, 0, time.UTC)
	if got := DateTimeWIB(ts); got != "24 Nov 2026, 14.12 WIB" {
		t.Errorf("got %q", got)
	}
}

func TestDeriveDisplayStatus(t *testing.T) {
	cases := []struct {
		pay   string
		ships []string
		key   string
		tab   string
	}{
		{PayWaiting, nil, "bayar", "belum_bayar"},
		{PayVerifying, nil, "verifikasi", "dicek_admin"},
		{PayRejected, nil, "ditolak", "belum_bayar"},
		{PayPaid, []string{ShipWaitSchedule, ShipWaitSchedule}, "diterima", "diproses"},
		{PayPaid, []string{ShipPacking, ShipWaitSchedule}, "dikemas", "diproses"},
		{PayPaid, []string{ShipShipped, ShipPacking}, "dikirim", "dikirim"},
		{PayPaid, []string{ShipDelivered, ShipDelivered}, "sampai", "dikirim"},
		{PayPaid, []string{ShipDone, ShipDone}, "selesai", "selesai"},
		{PayExpired, nil, "batal", "dibatalkan"},
		{PayCancelled, []string{ShipCancelled}, "batal", "dibatalkan"},
	}
	for _, c := range cases {
		got := DeriveDisplayStatus(c.pay, c.ships)
		if got.Key != c.key || got.Tab != c.tab {
			t.Errorf("%s %v = %+v, mau %s/%s", c.pay, c.ships, got, c.key, c.tab)
		}
	}
	got := DeriveDisplayStatus(PayPaid, []string{ShipShipped, ShipPacking})
	if got.ShippedCount != 1 || got.ShipCount != 2 {
		t.Errorf("Dikirim · 1 dari 2: got %+v", got)
	}
}

func TestUniqueCodeRange(t *testing.T) {
	for i := 0; i < 5000; i++ {
		if c := UniqueCode(); c < 1 || c > 499 {
			t.Fatalf("kode %d di luar 001–499", c)
		}
	}
}

func TestShippingFee(t *testing.T) {
	r := ShippingRules{BaseWeightKg: 3, ExtraPerKg: 5000}
	if got := ShippingFee(18000, 2400, r); got != 18000 {
		t.Errorf("2,4 kg: %d", got)
	}
	if got := ShippingFee(18000, 3001, r); got != 23000 {
		t.Errorf("3,001 kg: %d", got)
	}
	if got := ShippingFee(18000, 5000, r); got != 28000 {
		t.Errorf("5 kg: %d", got)
	}
}

func TestRBAC(t *testing.T) {
	if !RoleOwner.Can(PermAdminAccounts) || RoleOps.Can(PermAdminAccounts) {
		t.Error("akun admin hanya pemilik")
	}
	if !RoleOps.Can(PermVerifyPayment) || RoleCatalog.Can(PermVerifyPayment) {
		t.Error("verifikasi: pemilik & operasional")
	}
	if !RoleCatalog.Can(PermProducts) || RoleOps.Can(PermProducts) {
		t.Error("produk: pemilik & katalog")
	}
	if RoleOps.Can(PermPayouts) || RoleCatalog.Can(PermExportCSV) {
		t.Error("pencairan hanya pemilik; CSV bukan katalog")
	}
}
