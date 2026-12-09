package notify

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
)

// Dispatcher: ambil antrean notification_deliveries, kirim per kanal, catat hasilnya.
type Dispatcher struct {
	Q          *store.Queries
	Mailer     Mailer
	WA         WASender // nil = fitur WA tidak berjalan di proses ini
	WebOrigin  string
	OfficialWA string
	Now        func() time.Time

	// Antrean yang lebih tua dari ini tidak dikirim lagi (mis. setelah worker mati lama), supaya pembeli
	// tidak menerima kabar basi.
	MaxAge time.Duration
}

const maxEmailAttempts = 5

func (d *Dispatcher) now() time.Time {
	if d.Now != nil {
		return d.Now()
	}
	return time.Now()
}

func (d *Dispatcher) settings(ctx context.Context) Settings {
	var s Settings
	if raw, err := d.Q.GetSetting(ctx, "auto_notify"); err == nil {
		_ = json.Unmarshal(raw, &s)
	}
	return s
}

// Run: ulangi RunOnce tiap interval sampai ctx selesai.
func (d *Dispatcher) Run(ctx context.Context, every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		if n, err := d.RunOnce(ctx); err != nil && ctx.Err() == nil {
			slog.ErrorContext(ctx, "notifikasi otomatis gagal diproses", "err", err)
		} else if n > 0 {
			slog.InfoContext(ctx, "notifikasi otomatis diproses", "jumlah", n)
		}
		if n, err := d.RunKitchenOnce(ctx); err != nil && ctx.Err() == nil {
			slog.ErrorContext(ctx, "WA dapur gagal diproses", "err", err)
		} else if n > 0 {
			slog.InfoContext(ctx, "WA dapur diproses", "jumlah", n)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// RunOnce memproses satu batch. Mengembalikan jumlah yang diproses.
func (d *Dispatcher) RunOnce(ctx context.Context) (int, error) {
	rows, err := d.Q.ClaimDeliveries(ctx, 20)
	if err != nil || len(rows) == 0 {
		return 0, err
	}
	set := d.settings(ctx)
	for _, r := range rows {
		if err := d.handle(ctx, set, r); err != nil {
			slog.ErrorContext(ctx, "notifikasi otomatis", "delivery", r.ID, "err", err)
		}
	}
	return len(rows), nil
}

func ptr(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func (d *Dispatcher) finish(ctx context.Context, id int64, status, recipient, errMsg string) error {
	return d.Q.FinishDelivery(ctx, store.FinishDeliveryParams{ID: id, Status: status, Recipient: ptr(recipient), Error: ptr(errMsg)})
}

func (d *Dispatcher) handle(ctx context.Context, set Settings, r store.ClaimDeliveriesRow) error {
	maxAge := d.MaxAge
	if maxAge == 0 {
		maxAge = 6 * time.Hour
	}
	c, err := d.Q.GetDeliveryContext(ctx, r.NotificationID)
	if err != nil {
		return d.finish(ctx, r.ID, "gagal", "", "Notifikasi tidak ditemukan")
	}
	msg := Message{Kind: c.Kind, Title: c.Title, Body: c.Body, BuyerName: c.UserName}
	if c.Link != nil {
		msg.Link = *c.Link
	}
	if c.OrderNo != nil {
		msg.OrderNo = *c.OrderNo
	}
	prefs := ParsePrefs(c.NotifPrefs)
	stale := d.now().Sub(r.CreatedAt) > maxAge

	switch r.Channel {
	case "email":
		switch {
		case !set.Email:
			return d.finish(ctx, r.ID, "dilewati", "", "Email otomatis dimatikan")
		case d.Mailer == nil || !d.Mailer.Configured():
			return d.finish(ctx, r.ID, "dilewati", "", "SMTP belum diatur")
		case c.UserEmail == nil || *c.UserEmail == "":
			return d.finish(ctx, r.ID, "dilewati", "", "Pembeli tidak punya email")
		case !prefs.WantsEmail():
			return d.finish(ctx, r.ID, "dilewati", maskEmail(*c.UserEmail), "Pembeli mematikan email")
		case c.UserStatus != "aktif":
			return d.finish(ctx, r.ID, "dilewati", "", "Akun pembeli diblokir")
		case stale:
			return d.finish(ctx, r.ID, "dilewati", maskEmail(*c.UserEmail), "Kedaluwarsa (lebih dari 6 jam di antrean)")
		}
		to := *c.UserEmail
		sctx, cancel := context.WithTimeout(ctx, 30*time.Second)
		err := d.Mailer.Send(sctx, to, msg.EmailSubject(), msg.EmailText(d.WebOrigin, d.OfficialWA), msg.EmailHTML(d.WebOrigin, d.OfficialWA))
		cancel()
		if err == nil {
			return d.finish(ctx, r.ID, "terkirim", maskEmail(to), "")
		}
		if r.Attempts >= maxEmailAttempts {
			return d.finish(ctx, r.ID, "gagal", maskEmail(to), err.Error())
		}
		return d.Q.RetryDelivery(ctx, store.RetryDeliveryParams{ID: r.ID, Recipient: ptr(maskEmail(to)), Error: ptr(err.Error()),
			NextAt: d.now().Add(time.Duration(r.Attempts) * 2 * time.Minute)})

	case "wa":
		phone := c.UserPhone
		switch {
		case !set.WA:
			return d.finish(ctx, r.ID, "dilewati", "", "WhatsApp otomatis dimatikan")
		case d.WA == nil:
			return d.finish(ctx, r.ID, "dilewati", "", "Layanan WhatsApp tidak berjalan")
		case !prefs.WantsWA(c.Kind):
			return d.finish(ctx, r.ID, "dilewati", maskPhone(phone), "Pembeli mematikan WhatsApp")
		case c.UserStatus != "aktif":
			return d.finish(ctx, r.ID, "dilewati", "", "Akun pembeli diblokir")
		case stale:
			return d.finish(ctx, r.ID, "gagal", maskPhone(phone), "Tidak terkirim dalam 6 jam (WhatsApp belum terhubung?)")
		}
		if !d.WA.Ready() {
			// Tunggu sesi tersambung lagi; coba tiap menit sampai batas MaxAge.
			return d.Q.RetryDelivery(ctx, store.RetryDeliveryParams{ID: r.ID, Recipient: ptr(maskPhone(phone)), Error: ptr("Menunggu WhatsApp terhubung"),
				NextAt: d.now().Add(time.Minute)})
		}
		own := d.WA.OwnPhone()
		text := msg.WAText(d.WebOrigin, d.OfficialWA, own != "" && own == d.OfficialWA)
		sctx, cancel := context.WithTimeout(ctx, 45*time.Second)
		err := d.WA.Send(sctx, phone, text)
		cancel()
		switch {
		case err == nil:
			return d.finish(ctx, r.ID, "terkirim", maskPhone(phone), "")
		case errors.Is(err, ErrNotOnWhatsApp):
			return d.finish(ctx, r.ID, "gagal", maskPhone(phone), "Nomor pembeli tidak terdaftar di WhatsApp")
		case r.Attempts >= maxEmailAttempts:
			return d.finish(ctx, r.ID, "gagal", maskPhone(phone), err.Error())
		}
		return d.Q.RetryDelivery(ctx, store.RetryDeliveryParams{ID: r.ID, Recipient: ptr(maskPhone(phone)), Error: ptr(err.Error()),
			NextAt: d.now().Add(time.Duration(r.Attempts) * time.Minute)})
	}
	return d.finish(ctx, r.ID, "gagal", "", "Kanal tidak dikenal")
}
