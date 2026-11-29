package domain

import (
	"strconv"
	"strings"
	"time"
)

// VerifyBuffer: perkiraan waktu transfer + verifikasi sebelum pesanan bisa ikut jadwal jemput.
const VerifyBuffer = 2 * time.Hour

// NextPickup mencari slot jemput pertama (jadwal dapur, bukan hari libur) yang jatuh setelah from.
// slots: weekday ISO (1=Senin) → jam "HH:MM[:SS]". holidays: "YYYY-MM-DD" (WIB).
func NextPickup(from time.Time, slots map[int]string, holidays map[string]bool) (time.Time, bool) {
	from = from.In(WIB)
	day := time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, WIB)
	for i := 0; i < 21; i++ {
		d := day.AddDate(0, 0, i)
		wd := int(d.Weekday())
		if wd == 0 {
			wd = 7
		}
		hhmm, ok := slots[wd]
		if !ok || holidays[d.Format("2006-01-02")] {
			continue
		}
		h, m := parseHHMM(hhmm)
		at := d.Add(time.Duration(h)*time.Hour + time.Duration(m)*time.Minute)
		if at.After(from) {
			return at, true
		}
	}
	return time.Time{}, false
}

func parseHHMM(s string) (int, int) {
	parts := strings.SplitN(s, ":", 3)
	h, _ := strconv.Atoi(parts[0])
	m := 0
	if len(parts) > 1 {
		m, _ = strconv.Atoi(parts[1])
	}
	return h, m
}

// RelativeDay: "hari ini", "besok", "lusa", atau nama hari ("Senin") relatif terhadap now (WIB).
func RelativeDay(now, t time.Time) string {
	n, d := now.In(WIB), t.In(WIB)
	a := time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, WIB)
	b := time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, WIB)
	switch int(b.Sub(a).Hours() / 24) {
	case 0:
		return "hari ini"
	case 1:
		return "besok"
	case 2:
		return "lusa"
	}
	wd := int(d.Weekday())
	if wd == 0 {
		wd = 7
	}
	return hariPanjang[wd]
}
