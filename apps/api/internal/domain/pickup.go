package domain

import (
	"sort"
	"strings"
	"time"
)

var hariPendek = [...]string{"", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"}
var hariPanjang = [...]string{"", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"}

// PickupSummary meringkas jadwal jemput: hari 1=Senin … 7=Minggu, jam "11:00:00".
type PickupSummary struct {
	DaysShort string `json:"days_short"` // "Sen–Sab", "Sel & Kam"
	DaysLong  string `json:"days_long"`  // "Senin–Sabtu", "Selasa & Kamis"
	Time      string `json:"time"`       // "11.00" (jam paling awal)
	Weekdays  []int  `json:"weekdays"`
}

func SummarizePickup(days []int, times []string) PickupSummary {
	ds := append([]int(nil), days...)
	sort.Ints(ds)
	s := PickupSummary{Weekdays: ds}
	if len(ds) == 0 {
		return s
	}
	s.DaysShort = joinDays(ds, hariPendek[:])
	s.DaysLong = joinDays(ds, hariPanjang[:])
	earliest := ""
	for _, t := range times {
		if earliest == "" || t < earliest {
			earliest = t
		}
	}
	if len(earliest) >= 5 {
		s.Time = strings.Replace(earliest[:5], ":", ".", 1)
	}
	return s
}

func joinDays(ds []int, names []string) string {
	contiguous := len(ds) >= 3
	for i := 1; i < len(ds); i++ {
		if ds[i] != ds[i-1]+1 {
			contiguous = false
		}
	}
	if contiguous {
		return names[ds[0]] + "–" + names[ds[len(ds)-1]]
	}
	parts := make([]string, len(ds))
	for i, d := range ds {
		parts[i] = names[d]
	}
	if len(parts) <= 2 {
		return strings.Join(parts, " & ")
	}
	return strings.Join(parts[:len(parts)-1], ", ") + " & " + parts[len(parts)-1]
}

// TodayWeekdayWIB: 1=Senin … 7=Minggu.
func TodayWeekdayWIB(now time.Time) int {
	wd := int(now.In(WIB).Weekday())
	if wd == 0 {
		return 7
	}
	return wd
}

var bulanPanjang = [...]string{"Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"}

// MonthYear: "Oktober 2026" (long) atau "Okt 2026".
func MonthYear(t time.Time, long bool) string {
	t = t.In(WIB)
	if long {
		return bulanPanjang[t.Month()-1] + " " + itoa(t.Year())
	}
	return bulan[t.Month()-1] + " " + itoa(t.Year())
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b []byte
	for n > 0 {
		b = append([]byte{byte('0' + n%10)}, b...)
		n /= 10
	}
	return string(b)
}
