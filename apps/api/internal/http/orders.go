package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
)

func (s *Server) fulfillment() *service.Fulfillment {
	return &service.Fulfillment{
		Shop: s.shop(), WebOrigin: s.cfg.WebOrigin,
		FileURL: func(ctx context.Context, bucket, key string) string {
			u, _ := s.storage.PresignGet(ctx, bucket, key, 15*time.Minute)
			return u
		},
	}
}

type myOrderItem struct {
	OrderNo         string               `json:"order_no"`
	Display         domain.DisplayStatus `json:"display"`
	PaymentStatus   string               `json:"payment_status"`
	TotalTransfer   int64                `json:"total_transfer"`
	PayDeadline     time.Time            `json:"pay_deadline"`
	CreatedAt       time.Time            `json:"created_at"`
	Names           []string             `json:"names"`
	Images          []string             `json:"images"`
	ItemCount       int32                `json:"item_count"`
	ShipCount       int32                `json:"ship_count"`
	ShipStatuses    []string             `json:"ship_statuses"`
	ProofAt         *time.Time           `json:"proof_at"`
	NextPickup      *time.Time           `json:"next_pickup"`
	DeliveredAt     *time.Time           `json:"delivered_at"`
	ArrivalTemp     *float64             `json:"arrival_temp"`
	CancelledReason string               `json:"cancelled_reason,omitempty"`
	CancelledBy     string               `json:"cancelled_by,omitempty"`
}

func epochNil(t time.Time) *time.Time {
	if t.Year() <= 1970 {
		return nil
	}
	return &t
}

// GET /orders?tab=&q= — "Pesanan saya" (tab dihitung dari status tampilan).
func (s *Server) myOrders(w http.ResponseWriter, r *http.Request) {
	rows, err := s.q.ListMyOrders(r.Context(), store.ListMyOrdersParams{UserID: me(r).ID, Q: strings.TrimSpace(r.URL.Query().Get("q"))})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	tab := r.URL.Query().Get("tab")
	counts := map[string]int{"semua": 0, "belum_bayar": 0, "dicek_admin": 0, "diproses": 0, "dikirim": 0, "selesai": 0, "dibatalkan": 0}
	items := []myOrderItem{}
	for _, o := range rows {
		d := domain.DeriveDisplayStatus(o.PaymentStatus, o.ShipStatuses)
		counts["semua"]++
		counts[d.Tab]++
		if tab != "" && tab != "semua" && tab != d.Tab {
			continue
		}
		it := myOrderItem{
			OrderNo: o.OrderNo, Display: d, PaymentStatus: o.PaymentStatus, TotalTransfer: o.TotalTransfer, PayDeadline: o.PayDeadline,
			CreatedAt: o.CreatedAt, Names: o.Names, ItemCount: o.ItemCount, ShipCount: o.ShipCount, ShipStatuses: o.ShipStatuses,
			ProofAt: epochNil(o.ProofAt), NextPickup: epochNil(o.NextPickup), DeliveredAt: epochNil(o.DeliveredAt),
			CancelledReason: deref(o.CancelledReason), CancelledBy: deref(o.CancelledByType), Images: []string{},
		}
		for _, img := range o.Images {
			if u := s.img(img); u != "" {
				it.Images = append(it.Images, u)
			}
		}
		if o.ArrivalTemp < 90 {
			t := o.ArrivalTemp
			it.ArrivalTemp = &t
		}
		items = append(items, it)
	}
	ok(w, map[string]any{"items": items, "counts": counts})
}

// GET /orders/{no} — detail per status (StatusPesanan--*) + lacak.
func (s *Server) myOrderDetail(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	no, err := orderNoParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	p, err := s.shop().Payment(ctx, me(r).ID, no)
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	o, err := s.q.GetOrderForUser(ctx, store.GetOrderForUserParams{OrderNo: no, UserID: me(r).ID})
	if err != nil {
		writeErr(w, r, orNotFound(err))
		return
	}
	ships, err := s.fulfillment().ShipmentViews(ctx, s.q, o.ID, false)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	complaints, err := s.q.ListOrderComplaints(ctx, o.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var verifiedAt *time.Time
	if p.Proof != nil && p.Proof.Status == "diterima" {
		verifiedAt = p.Proof.ReviewedAt
	}
	ok(w, map[string]any{"payment": p, "shipments": ships, "verified_at": verifiedAt, "complaints": complaints,
		"complaint_window_hours": settingInt(ctx, s.q, "complaint_window_hours", 48)})
}

// POST /orders/{no}/cancel — pembeli, sebelum transfer dicek.
func (s *Server) myOrderCancel(w http.ResponseWriter, r *http.Request) {
	no, err := orderNoParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if err := s.fulfillment().BuyerCancel(r.Context(), me(r).ID, no); err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, map[string]any{"ok": true})
}

// POST /orders/{no}/shipments/{n}/received — "Pesanan diterima, sesuai" (n=0: kiriman yang sedang diantar).
func (s *Server) myShipmentReceived(w http.ResponseWriter, r *http.Request) {
	no, err := orderNoParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	n, _ := strconv.Atoi(chi.URLParam(r, "n"))
	if err := s.fulfillment().BuyerReceived(r.Context(), me(r).ID, no, int16(n)); err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, map[string]any{"ok": true})
}

/* ---------- Notifikasi ---------- */

func notifTone(kind, title string) string {
	t := strings.ToLower(title)
	switch {
	case strings.Contains(t, "ditolak") || strings.Contains(t, "dibatalkan") || strings.Contains(t, "perlu diganti") || strings.Contains(t, "komplain"):
		return "warn"
	case strings.Contains(t, "diterima") || strings.Contains(t, "selesai") || strings.Contains(t, "sudah sampai") || strings.Contains(t, "refund"):
		return "success"
	case kind == "pengiriman":
		return "ice"
	case kind == "pembayaran" && (strings.Contains(t, "transfer") || strings.Contains(t, "menunggu")):
		return "pay"
	}
	return "info"
}

// GET /notifications?tab=semua|pesanan|pembayaran|info
func (s *Server) myNotifications(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	u := me(r)
	rows, err := s.q.ListNotifications(ctx, store.ListNotificationsParams{UserID: u.ID, Kind: ""})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	tab := r.URL.Query().Get("tab")
	type item struct {
		ID        int64      `json:"id"`
		Kind      string     `json:"kind"`
		Tone      string     `json:"tone"`
		Title     string     `json:"title"`
		Body      string     `json:"body"`
		Link      *string    `json:"link"`
		ReadAt    *time.Time `json:"read_at"`
		CreatedAt time.Time  `json:"created_at"`
	}
	group := func(k string) string {
		switch k {
		case "pesanan", "pengiriman":
			return "pesanan"
		case "pembayaran":
			return "pembayaran"
		}
		return "info"
	}
	items := []item{}
	unread := 0
	for _, n := range rows {
		if n.ReadAt == nil {
			unread++
		}
		if tab != "" && tab != "semua" && group(n.Kind) != tab {
			continue
		}
		items = append(items, item{ID: n.ID, Kind: n.Kind, Tone: notifTone(n.Kind, n.Title), Title: n.Title, Body: n.Body, Link: n.Link, ReadAt: n.ReadAt, CreatedAt: n.CreatedAt})
	}
	var prefs map[string]bool
	_ = json.Unmarshal(u.NotifPrefs, &prefs)
	ok(w, map[string]any{"items": items, "unread": unread, "prefs": prefs, "phone_masked": domain.MaskPhone(u.Phone)})
}

// POST /notifications/read-all · POST /notifications/{id}/read
func (s *Server) readAllNotifications(w http.ResponseWriter, r *http.Request) {
	if err := s.q.MarkAllNotificationsRead(r.Context(), me(r).ID); err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"ok": true})
}

func (s *Server) readNotification(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	if err := s.q.MarkNotificationRead(r.Context(), store.MarkNotificationReadParams{ID: id, UserID: me(r).ID}); err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"ok": true})
}

type prefsReq struct {
	Whatsapp bool `json:"whatsapp"`
	Email    bool `json:"email"`
	Promo    bool `json:"promo"`
}

// PUT /me/notif-prefs — preferensi kanal untuk notifikasi otomatis (internal/notify). Info pembayaran & pengiriman tetap dikirim lewat WA.
func (s *Server) updateNotifPrefs(w http.ResponseWriter, r *http.Request) {
	var in prefsReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	raw, _ := json.Marshal(map[string]bool{"in_app": true, "whatsapp": in.Whatsapp, "email": in.Email, "promo": in.Promo})
	if err := s.q.UpdateNotifPrefs(r.Context(), store.UpdateNotifPrefsParams{ID: me(r).ID, NotifPrefs: raw}); err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"ok": true})
}

// POST /orders/{no}/complete — "Pesanan diterima, sesuai" (semua kiriman sudah sampai).
func (s *Server) myOrderComplete(w http.ResponseWriter, r *http.Request) {
	no, err := orderNoParam(r)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if err := s.fulfillment().BuyerComplete(r.Context(), me(r).ID, no); err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	ok(w, map[string]any{"ok": true})
}
