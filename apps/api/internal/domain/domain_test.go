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

func TestSummarizePickup(t *testing.T) {
	s := SummarizePickup([]int{1, 2, 3, 4, 5, 6}, []string{"11:00:00"})
	if s.DaysShort != "Sen–Sab" || s.DaysLong != "Senin–Sabtu" || s.Time != "11.00" {
		t.Errorf("%+v", s)
	}
	if s := SummarizePickup([]int{4, 2}, []string{"15:00:00"}); s.DaysShort != "Sel & Kam" {
		t.Errorf("%+v", s)
	}
	if s := SummarizePickup([]int{1, 3, 5}, nil); s.DaysShort != "Sen, Rab & Jum" {
		t.Errorf("%+v", s)
	}
	if got := MonthYear(time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC), true); got != "Oktober 2026" {
		t.Error(got)
	}
}

func TestNormalizePhone(t *testing.T) {
	for in, want := range map[string]string{
		"0812-3456-7890": "6281234567890", "+62 812 3456 7890": "6281234567890", "812 3456 7890": "6281234567890",
		"6283879357540": "6283879357540",
	} {
		if got, ok := NormalizePhone(in); !ok || got != want {
			t.Errorf("%q → %q %v", in, got, ok)
		}
	}
	for _, bad := range []string{"021-555-1234", "12345", "", "0812"} {
		if _, ok := NormalizePhone(bad); ok {
			t.Errorf("%q harus ditolak", bad)
		}
	}
	if MaskPhone("6281200003390") != "0812-xxxx-3390" {
		t.Error(MaskPhone("6281200003390"))
	}
	if e, ok := NormalizeEmail(" Rina.M@Email.com "); !ok || e != "rina.m@email.com" {
		t.Error(e)
	}
	if _, ok := NormalizeEmail("rina@localhost"); ok {
		t.Error("email tanpa domain titik diterima")
	}
}

func TestNextPickup(t *testing.T) {
	// Selasa 24 Nov 2026 14.12 WIB; jadwal Sen–Sab 11.00.
	now := time.Date(2026, 11, 24, 14, 12, 0, 0, WIB)
	slots := map[int]string{1: "11:00:00", 2: "11:00:00", 3: "11:00:00", 4: "11:00:00", 5: "11:00:00", 6: "11:00:00"}
	at, ok := NextPickup(now.Add(VerifyBuffer), slots, nil)
	if !ok || at.Day() != 25 || at.Hour() != 11 {
		t.Fatalf("got %v %v", at, ok)
	}
	if got := RelativeDay(now, at); got != "besok" {
		t.Fatalf("RelativeDay = %q", got)
	}
	// Rabu libur → Kamis.
	at, _ = NextPickup(now.Add(VerifyBuffer), slots, map[string]bool{"2026-11-25": true})
	if at.Day() != 26 {
		t.Fatalf("libur dilewati: %v", at)
	}
	// Sabtu sore → Senin (Minggu tidak ada jadwal).
	sat := time.Date(2026, 11, 28, 16, 0, 0, 0, WIB)
	at, _ = NextPickup(sat, slots, nil)
	if at.Day() != 30 || RelativeDay(sat, at) != "lusa" {
		t.Fatalf("got %v %q", at, RelativeDay(sat, at))
	}
	if _, ok := NextPickup(now, map[int]string{}, nil); ok {
		t.Fatal("tanpa jadwal harus false")
	}
}
