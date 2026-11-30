// Package notify mengirim notifikasi status pesanan ke pembeli lewat email (SMTP) dan WhatsApp.
// Sumber pesannya adalah notifikasi in-app (tabel notifications). Trigger DB memasukkannya ke antrean
// notification_deliveries, lalu worker mengirimnya.
package notify

import (
	"encoding/json"
	"fmt"
	"html"
	"strings"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
)

// Message: isi satu notifikasi yang siap dikirim.
type Message struct {
	Kind      string
	Title     string
	Body      string
	Link      string // relatif, mis. /pesanan/FRS-…
	OrderNo   string
	BuyerName string
}

// Prefs: notif_prefs pembeli.
type Prefs struct {
	WhatsApp *bool `json:"whatsapp"`
	Email    *bool `json:"email"`
}

func ParsePrefs(raw json.RawMessage) Prefs {
	var p Prefs
	_ = json.Unmarshal(raw, &p)
	return p
}

// WantsWA: info pembayaran & pengiriman selalu dikirim lewat WhatsApp (sesuai copy di halaman Notifikasi pembeli).
// Notifikasi pesanan lain mengikuti saklar WhatsApp pembeli.
func (p Prefs) WantsWA(kind string) bool {
	if kind == "pembayaran" || kind == "pengiriman" {
		return true
	}
	return p.WhatsApp == nil || *p.WhatsApp
}

func (p Prefs) WantsEmail() bool { return p.Email == nil || *p.Email }

func firstName(n string) string {
	if f := strings.Fields(n); len(f) > 0 {
		return f[0]
	}
	return "Kak"
}

func (m Message) url(webOrigin string) string {
	if m.Link == "" {
		return strings.TrimRight(webOrigin, "/") + "/pesanan"
	}
	return strings.TrimRight(webOrigin, "/") + m.Link
}

// WAText: teks WhatsApp. officialWA = nomor WA resmi (628…); senderIsOfficial = nomor pengirim sama dengan nomor resmi.
func (m Message) WAText(webOrigin, officialWA string, senderIsOfficial bool) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Halo %s,\n\n*%s*\n%s\n\nDetail pesanan: %s\n\n", firstName(m.BuyerName), m.Title, m.Body, m.url(webOrigin))
	if senderIsOfficial {
		b.WriteString("Pesan otomatis dari Frosmart. Ada pertanyaan? Balas pesan ini.")
	} else {
		fmt.Fprintf(&b, "Pesan otomatis dari Frosmart. Ada pertanyaan? Chat WhatsApp resmi Frosmart %s.", FormatPhone(officialWA))
	}
	return b.String()
}

// FormatPhone: 6283879357540 → 0838-7935-7540.
func FormatPhone(p string) string {
	l := "0" + strings.TrimPrefix(p, "62")
	if len(l) < 9 {
		return l
	}
	return l[:4] + "-" + l[4:8] + "-" + l[8:]
}

// EmailSubject: "Pembayaran diterima · FRS-…".
func (m Message) EmailSubject() string {
	if m.OrderNo != "" && !strings.Contains(m.Title, m.OrderNo) {
		return m.Title + " · " + m.OrderNo
	}
	return m.Title
}

func (m Message) EmailText(webOrigin, officialWA string) string {
	return fmt.Sprintf("Halo %s,\n\n%s\n%s\n\nLihat detail pesanan: %s\n\nEmail ini dikirim otomatis, mohon tidak dibalas. Butuh bantuan? Chat WhatsApp resmi Frosmart %s (https://wa.me/%s).\n\nFrosmart · Frozen food rumahan Jabodetabek\n",
		firstName(m.BuyerName), m.Title, m.Body, m.url(webOrigin), FormatPhone(officialWA), officialWA)
}

// EmailHTML: email sederhana bergaya Frosmart (tanpa gambar eksternal supaya tidak diblokir klien email).
func (m Message) EmailHTML(webOrigin, officialWA string) string {
	e := html.EscapeString
	return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>` + e(m.Title) + `</title></head>
<body style="margin:0;background:#F8F7F4;font-family:Figtree,Helvetica,Arial,sans-serif;color:#1C1A27">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8F7F4;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border:1px solid #E8E5EE;border-radius:16px">
<tr><td style="padding:20px 24px;border-bottom:1px solid #E8E5EE;font-weight:800;font-size:20px;color:#6D28D9;letter-spacing:-.02em">frosmart</td></tr>
<tr><td style="padding:24px">
<p style="margin:0 0 12px;font-size:15px">Halo ` + e(firstName(m.BuyerName)) + `,</p>
<h1 style="margin:0 0 8px;font-size:22px;line-height:1.25">` + e(m.Title) + `</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:1.55;color:#3A3648">` + e(m.Body) + `</p>
<a href="` + e(m.url(webOrigin)) + `" style="display:inline-block;background:#6D28D9;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:15px;padding:12px 20px;border-radius:11px">Lihat detail pesanan</a>
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #E8E5EE;font-size:13px;line-height:1.5;color:#625E73">
Email ini dikirim otomatis, mohon tidak dibalas. Butuh bantuan? Chat WhatsApp resmi Frosmart
<a href="https://wa.me/` + e(officialWA) + `" style="color:#6D28D9">` + e(FormatPhone(officialWA)) + `</a>.
</td></tr></table></td></tr></table></body></html>`
}

// maskEmail/maskPhone untuk kolom penerima di log admin.
func maskEmail(e string) string { return domain.MaskEmail(e) }
func maskPhone(p string) string { return domain.MaskPhone(p) }
