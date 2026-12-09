package domain

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
)

// WIB dipakai untuk semua tampilan waktu; DB menyimpan UTC.
var WIB = func() *time.Location {
	if l, err := time.LoadLocation("Asia/Jakarta"); err == nil {
		return l
	}
	return time.FixedZone("WIB", 7*3600)
}()

// Rupiah: Rp255.137 (titik ribuan, tanpa desimal).
func Rupiah(n int64) string {
	neg := n < 0
	if neg {
		n = -n
	}
	s := strconv.FormatInt(n, 10)
	var b strings.Builder
	for i, c := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(c)
	}
	if neg {
		return "−Rp" + b.String()
	}
	return "Rp" + b.String()
}

// SafeTempMax: suhu ≤ −15 °C dianggap aman.
const SafeTempMax = -15.0

// Temp: −19,2 °C (minus Unicode, koma desimal).
func Temp(c float64) string {
	s := strconv.FormatFloat(math.Abs(c), 'f', 1, 64)
	s = strings.Replace(s, ".", ",", 1)
	if c < 0 {
		s = "−" + s
	}
	return s + " °C"
}

func TempSafe(c float64) bool { return c <= SafeTempMax }

var bulan = [...]string{"Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"}

// DateTimeWIB: 24 Nov 2026, 14.12 WIB.
func DateTimeWIB(t time.Time) string {
	t = t.In(WIB)
	return fmt.Sprintf("%d %s %d, %02d.%02d WIB", t.Day(), bulan[t.Month()-1], t.Year(), t.Hour(), t.Minute())
}

// FillTemplate mengisi placeholder template WA: {nama} {no_pesanan} {nominal} … Placeholder yang
// tidak ada nilainya dibiarkan apa adanya supaya admin melihatnya sebelum membuka WA.
func FillTemplate(tpl string, vars map[string]string) string {
	for k, v := range vars {
		tpl = strings.ReplaceAll(tpl, "{"+k+"}", v)
	}
	return tpl
}

// ShortDeadline: "25 Nov 14.12" (dipakai di template WA & admin).
func ShortDeadline(t time.Time) string {
	t = t.In(WIB)
	return fmt.Sprintf("%d %s %02d.%02d", t.Day(), bulan[t.Month()-1], t.Hour(), t.Minute())
}

// DateShort: "28 Nov 2026" (tanggal saja, WIB).
func DateShort(t time.Time) string {
	t = t.In(WIB)
	return fmt.Sprintf("%d %s %d", t.Day(), bulan[t.Month()-1], t.Year())
}
