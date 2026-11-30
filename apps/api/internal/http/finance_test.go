package httpapi

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
)

func TestWeekStartAndLabel(t *testing.T) {
	// Kamis 26 Nov 2026 → Senin 23 Nov.
	ws := weekStart(time.Date(2026, 11, 26, 22, 0, 0, 0, domain.WIB))
	if ws.Day() != 23 || ws.Weekday() != time.Monday || ws.Hour() != 0 {
		t.Fatalf("weekStart: %v", ws)
	}
	// Minggu malam masih minggu yang sama.
	if weekStart(time.Date(2026, 11, 29, 23, 59, 0, 0, domain.WIB)).Day() != 23 {
		t.Fatal("minggu harus ikut periode Senin sebelumnya")
	}
	if got := periodLabel(ws); got != "23–29 Nov 2026" {
		t.Fatalf("label %q", got)
	}
}

func TestDeductionNeedsConfig(t *testing.T) {
	// Skema belum ditentukan → tidak ada potongan & hak dapur tidak dihitung.
	if _, ok := deduction(nil, 100000); ok {
		t.Fatal("tanpa konfigurasi tidak boleh dihitung")
	}
	if _, ok := deduction(json.RawMessage(`{"type":"lainnya"}`), 100000); ok {
		t.Fatal("tipe tak dikenal tidak boleh dihitung")
	}
	cfg, _ := json.Marshal(revenueShare{Type: "percent", Value: 12.5})
	if d, ok := deduction(cfg, 200000); !ok || d != 25000 {
		t.Fatalf("persen dari konfigurasi: %d %v", d, ok)
	}
}
