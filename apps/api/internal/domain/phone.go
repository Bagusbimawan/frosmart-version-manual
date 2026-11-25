package domain

import (
	"net/mail"
	"strings"
)

// NormalizePhone: "0812-3456-7890", "+62 812…", "812 3456 7890" → "6281234567890". ok=false kalau bukan nomor HP Indonesia.
func NormalizePhone(in string) (string, bool) {
	var b strings.Builder
	for _, c := range in {
		if c >= '0' && c <= '9' {
			b.WriteRune(c)
		}
	}
	d := b.String()
	switch {
	case strings.HasPrefix(d, "62"):
	case strings.HasPrefix(d, "0"):
		d = "62" + d[1:]
	case strings.HasPrefix(d, "8"):
		d = "62" + d
	default:
		return "", false
	}
	if !strings.HasPrefix(d, "628") || len(d) < 10 || len(d) > 15 {
		return "", false
	}
	return d, true
}

// MaskPhone: 6281200003390 → 0812-xxxx-3390
func MaskPhone(p string) string {
	local := "0" + strings.TrimPrefix(p, "62")
	if len(local) < 8 {
		return local
	}
	return local[:4] + "-xxxx-" + local[len(local)-4:]
}

// NormalizeEmail: huruf kecil, harus alamat email valid.
func NormalizeEmail(in string) (string, bool) {
	e := strings.ToLower(strings.TrimSpace(in))
	a, err := mail.ParseAddress(e)
	if err != nil || a.Address != e || !strings.Contains(e[strings.LastIndex(e, "@"):], ".") {
		return "", false
	}
	return e, true
}

// MaskEmail: rina.m@email.com → ri****@email.com
func MaskEmail(e string) string {
	at := strings.LastIndex(e, "@")
	if at < 2 {
		return e
	}
	return e[:2] + strings.Repeat("*", max(at-2, 1)) + e[at:]
}
