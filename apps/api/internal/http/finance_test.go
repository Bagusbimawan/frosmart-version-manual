package httpapi

import (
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
