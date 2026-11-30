package httpapi

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/notify"
	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	qrcode "github.com/skip2/go-qrcode"
)

func (s *Server) mailer() *notify.SMTPMailer {
	return &notify.SMTPMailer{Cfg: notify.SMTPConfig{Host: s.cfg.SMTPHost, Port: s.cfg.SMTPPort, Username: s.cfg.SMTPUsername, Password: s.cfg.SMTPPassword, From: s.cfg.SMTPFrom}}
}

func (s *Server) waState(ctx context.Context) notify.WAState {
	st := notify.WAState{Status: notify.WAWorkerDown}
	if s.redis == nil {
		return st
	}
	raw, err := s.redis.Get(ctx, notify.RedisWAState).Bytes()
	if err != nil {
		return st
	}
	_ = json.Unmarshal(raw, &st)
	return st
}

func (s *Server) autoNotifySettings(ctx context.Context) notify.Settings {
	var set notify.Settings
	if raw, err := s.q.GetSetting(ctx, "auto_notify"); err == nil {
		_ = json.Unmarshal(raw, &set)
	}
	return set
}

// GET /admin/auto-notify — status kanal email & WhatsApp, statistik 24 jam, dan log kiriman terakhir.
func (s *Server) adminAutoNotify(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	st := s.waState(ctx)
	wa := map[string]any{
		"status": st.Status, "error": st.Error, "updated_at": st.UpdatedAt, "worker_enabled": s.cfg.WAAutoEnabled,
		"official_label": notify.FormatPhone(s.cfg.FrosmartWA),
	}
	if st.Phone != "" {
		wa["phone_label"] = notify.FormatPhone(st.Phone)
		wa["is_official"] = st.Phone == s.cfg.FrosmartWA
	}
	if st.Status == notify.WAWaitingScan && st.QR != "" {
		if png, err := qrcode.Encode(st.QR, qrcode.Medium, 288); err == nil {
			wa["qr_png"] = "data:image/png;base64," + base64.StdEncoding.EncodeToString(png)
			wa["qr_expires"] = st.QRExpires
		}
	}

	stats := map[string]map[string]int{"email": {}, "wa": {}}
	if rows, err := s.q.DeliveryStats(ctx, time.Now().Add(-24*time.Hour)); err == nil {
		for _, x := range rows {
			stats[x.Channel][x.Status] = int(x.N)
		}
	}
	recent, err := s.q.ListRecentDeliveries(ctx, 30)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	m := s.mailer()
	ok(w, map[string]any{
		"settings": s.autoNotifySettings(ctx),
		"email":    map[string]any{"configured": m.Configured(), "from": s.cfg.SMTPFrom},
		"wa":       wa, "stats": stats, "recent": recent,
	})
}

// PUT /admin/auto-notify {email, wa}
func (s *Server) adminSaveAutoNotify(w http.ResponseWriter, r *http.Request) {
	var in notify.Settings
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if in.Email && !s.mailer().Configured() {
		writeErr(w, r, Validation(map[string]string{"email": "Email belum bisa dinyalakan: SMTP belum diatur di server (SMTP_HOST, SMTP_FROM)."}))
		return
	}
	if in.WA && !s.cfg.WAAutoEnabled {
		writeErr(w, r, Validation(map[string]string{"wa": "WhatsApp otomatis dimatikan di server (WA_AUTO_ENABLED=false)."}))
		return
	}
	before := s.autoNotifySettings(r.Context())
	raw, _ := json.Marshal(in)
	id := adminOf(r).ID
	if err := s.q.UpsertSetting(r.Context(), store.UpsertSettingParams{Key: "auto_notify", Value: raw, UpdatedBy: &id}); err != nil {
		writeErr(w, r, err)
		return
	}
	_ = service.RecordActivity(r.Context(), s.q, service.ActivityEntry{AdminID: id, Action: "settings.auto_notify", Entity: "settings", EntityID: "auto_notify", Before: before, After: in, IP: clientIP(r)})
	ok(w, map[string]any{"settings": in})
}

func (s *Server) waCommand(w http.ResponseWriter, r *http.Request, cmd, action string) {
	if !s.cfg.WAAutoEnabled {
		writeErr(w, r, NewError(http.StatusConflict, "wa_disabled", "WhatsApp otomatis dimatikan di server (WA_AUTO_ENABLED=false)."))
		return
	}
	if s.redis == nil || s.waState(r.Context()).Status == notify.WAWorkerDown {
		writeErr(w, r, NewError(http.StatusServiceUnavailable, "worker_down", "Worker belum berjalan. Jalankan layanan worker, lalu coba lagi."))
		return
	}
	if err := s.redis.LPush(r.Context(), notify.RedisWACmd, cmd).Err(); err != nil {
		writeErr(w, r, err)
		return
	}
	if action != "" {
		s.logAct(r, action, "settings", "auto_notify", nil)
	}
	ok(w, map[string]any{"ok": true})
}

// POST /admin/auto-notify/wa/pair — minta worker menyiapkan kode QR.
func (s *Server) adminWAPair(w http.ResponseWriter, r *http.Request) {
	s.waCommand(w, r, "pair", "wa.pair")
}

// POST /admin/auto-notify/wa/logout — putuskan nomor yang tertaut.
func (s *Server) adminWALogout(w http.ResponseWriter, r *http.Request) {
	s.waCommand(w, r, "logout", "wa.logout")
}

// POST /admin/auto-notify/test {channel, to}
func (s *Server) adminAutoNotifyTest(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Channel string `json:"channel"`
		To      string `json:"to"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	switch in.Channel {
	case "email":
		e, valid := domain.NormalizeEmail(in.To)
		if !valid {
			writeErr(w, r, Validation(map[string]string{"to": "Format email tidak valid."}))
			return
		}
		m := s.mailer()
		if !m.Configured() {
			writeErr(w, r, Validation(map[string]string{"to": "SMTP belum diatur di server."}))
			return
		}
		msg := notify.Message{Title: "Tes email Frosmart", Body: "Email status pesanan sudah tersambung. Pembeli akan menerima kabar pembayaran dan pengiriman dari alamat ini.", BuyerName: adminOf(r).Name}
		ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
		defer cancel()
		if err := m.Send(ctx, e, msg.EmailSubject(), msg.EmailText(s.cfg.WebOrigin, s.cfg.FrosmartWA), msg.EmailHTML(s.cfg.WebOrigin, s.cfg.FrosmartWA)); err != nil {
			writeErr(w, r, NewError(http.StatusBadGateway, "smtp_failed", "Email tes gagal dikirim: "+err.Error()))
			return
		}
		ok(w, map[string]any{"ok": true, "sent_to": e})
	case "wa":
		p, valid := domain.NormalizePhone(in.To)
		if !valid {
			writeErr(w, r, Validation(map[string]string{"to": "Isi nomor WhatsApp Indonesia, mis. 0812-3456-7890."}))
			return
		}
		if st := s.waState(r.Context()); st.Status != notify.WAConnected {
			writeErr(w, r, NewError(http.StatusConflict, "wa_not_connected", "WhatsApp belum terhubung. Tautkan nomor dulu."))
			return
		}
		s.waCommand(w, r, "test:"+p, "")
	default:
		writeErr(w, r, Validation(map[string]string{"channel": "Pilih email atau wa."}))
	}
}
