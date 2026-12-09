package service

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/netip"
	"strings"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Fulfillment: kiriman per dapur, pembatalan, konfirmasi diterima, selesai otomatis.
type Fulfillment struct {
	Shop      *Shop
	WebOrigin string
	// FileURL: presigned GET untuk foto kiriman (bucket private).
	FileURL func(ctx context.Context, bucket, key string) string
}

var TempStages = []string{"jemput", "perjalanan", "tiba"}
var PhotoKinds = []string{"dapur_segel", "di_box", "serah", "diterima"}

// CancelReasons: alasan admin membatalkan pesanan. Penanggung refund mengikuti alasan.
var CancelReasons = map[string]string{
	"Stok dapur habis":                 "dapur",
	"Dapur berhalangan":                "dapur",
	"Alamat di luar jangkauan":         "frosmart",
	"Permintaan pembeli":               "frosmart",
	"Pembayaran tidak bisa dicocokkan": "frosmart",
	"Lainnya":                          "frosmart",
}

/* ---------- Tampilan kiriman (admin & pembeli) ---------- */

type TempView struct {
	Stage string    `json:"stage"`
	TempC float64   `json:"temp_c"`
	Text  string    `json:"text"`
	Safe  bool      `json:"safe"`
	At    time.Time `json:"at"`
}

type PhotoView struct {
	Kind     string    `json:"kind"`
	Label    string    `json:"label"`
	UploadID uuid.UUID `json:"upload_id"`
	URL      string    `json:"url"`
}

type ItemView struct {
	Name      string `json:"name"`
	Qty       int32  `json:"qty"`
	UnitPrice int64  `json:"unit_price"`
	Variant   string `json:"variant"`
	Image     string `json:"image"`
	// PreorderDays: item pre-order (siap ±n hari setelah bayar).
	PreorderDays *int16 `json:"preorder_days,omitempty"`
}

type ShipmentView struct {
	ID                uuid.UUID   `json:"id"`
	Seq               int16       `json:"seq"`
	Status            string      `json:"status"`
	KitchenName       string      `json:"kitchen_name"`
	KitchenSlug       string      `json:"kitchen_slug,omitempty"`
	KitchenCity       string      `json:"kitchen_city"`
	Method            string      `json:"method"`
	MethodLabel       string      `json:"method_label"`
	TrackingNo        *string     `json:"tracking_no"`
	CourierName       *string     `json:"courier_name"`
	CourierPhone      *string     `json:"courier_phone"`
	PickupAt          *time.Time  `json:"pickup_at"`
	SlotTime          string      `json:"slot_time,omitempty"` // jadwal jemput dapur hari itu (kalau belum diatur)
	Eta               *time.Time  `json:"eta"`
	EtaEnd            *time.Time  `json:"eta_end"`
	EtaText           string      `json:"eta_text"`
	PackedAt          *time.Time  `json:"packed_at"`
	KitchenReadyAt    *time.Time  `json:"kitchen_ready_at,omitempty"` // dapur menandai siap dijemput (portal penjual); hanya untuk admin
	ShippedAt         *time.Time  `json:"shipped_at"`
	DeliveredAt       *time.Time  `json:"delivered_at"`
	CompletedAt       *time.Time  `json:"completed_at"`
	ShippingCharged   int64       `json:"shipping_charged"`
	CourierCostActual *int64      `json:"courier_cost_actual,omitempty"`
	IceGelPacks       int16       `json:"ice_gel_packs"`
	DurationMinutes   int32       `json:"duration_minutes"`
	InternalNote      string      `json:"internal_note,omitempty"`
	Version           int32       `json:"version"`
	Temps             []TempView  `json:"temps"`
	Photos            []PhotoView `json:"photos"`
	Items             []ItemView  `json:"items"`
	AutoCompleteAt    *time.Time  `json:"auto_complete_at,omitempty"`
	// Pre-order: status produksi dapur & target selesai produksi (tampil juga ke pembeli).
	ProductionStatus *string    `json:"production_status"`
	ProduceBy        *time.Time `json:"produce_by"`
	// Hanya admin: kemas dari portal penjual, kendala dapur, catatan untuk dapur.
	Kitchen *KitchenPackView `json:"kitchen,omitempty"`
}

type KitchenPackView struct {
	Checklist       map[string]bool `json:"checklist"`
	TempC           *float64        `json:"pack_temp_c"`
	SealedPhotoURL  string          `json:"sealed_photo_url"`
	Issue           *string         `json:"issue"`
	IssueAt         *time.Time      `json:"issue_at"`
	IssueResolvedAt *time.Time      `json:"issue_resolved_at"`
	Note            string          `json:"note"`
}

func methodLabel(m string) string {
	if m == "antar_dapur" {
		return "Diantar langsung oleh dapur"
	}
	return "Mitra logistik berpendingin"
}

func photoLabel(k string) string {
	switch k {
	case "dapur_segel":
		return "Penjual · tersegel"
	case "di_box":
		return "Kurir · di box"
	case "serah":
		return "Saat diserahkan"
	}
	return "Diterima pembeli"
}

// EtaText: "Hari ini, 12.00–14.00" / "Besok, 09.00–11.00" / "25 Nov, 12.00–14.00".
func EtaText(now time.Time, start, end *time.Time) string {
	if start == nil {
		return ""
	}
	s := start.In(domain.WIB)
	day := domain.RelativeDay(now, s)
	switch day {
	case "hari ini":
		day = "Hari ini"
	case "besok":
		day = "Besok"
	default:
		day = fmt.Sprintf("%d %s", s.Day(), []string{"Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"}[s.Month()-1])
	}
	out := fmt.Sprintf("%s, %02d.%02d", day, s.Hour(), s.Minute())
	if end != nil {
		e := end.In(domain.WIB)
		out += fmt.Sprintf("–%02d.%02d", e.Hour(), e.Minute())
	}
	return out
}

// ShipmentViews: semua kiriman satu pesanan lengkap dengan item, log suhu, dan foto.
func (f *Fulfillment) ShipmentViews(ctx context.Context, q *store.Queries, orderID uuid.UUID, withInternal bool) ([]ShipmentView, error) {
	ships, err := q.ListOrderShipmentsFull(ctx, orderID)
	if err != nil {
		return nil, err
	}
	temps, err := q.ListTempLogsForOrder(ctx, orderID)
	if err != nil {
		return nil, err
	}
	photos, err := q.ListPhotosForOrder(ctx, orderID)
	if err != nil {
		return nil, err
	}
	autoDays := settingJSON(ctx, q, "auto_complete_days", 2)
	now := time.Now()
	weekday := domain.TodayWeekdayWIB(now)
	out := make([]ShipmentView, 0, len(ships))
	for _, s := range ships {
		v := ShipmentView{
			ID: s.ID, Seq: s.Seq, Status: s.Status, KitchenName: s.KitchenName, KitchenSlug: s.KitchenSlug, KitchenCity: s.KitchenCity,
			Method: s.Method, MethodLabel: methodLabel(s.Method), TrackingNo: s.TrackingNo, CourierName: s.CourierName, CourierPhone: s.CourierPhone,
			PickupAt: s.PickupAt, Eta: s.Eta, EtaEnd: s.EtaEnd, EtaText: EtaText(now, s.Eta, s.EtaEnd),
			PackedAt: s.PackedAt, ShippedAt: s.ShippedAt, DeliveredAt: s.DeliveredAt, CompletedAt: s.CompletedAt,
			ShippingCharged: s.ShippingCharged, IceGelPacks: s.IceGelPacks, DurationMinutes: s.DurationMinutes, Version: s.Version,
			Temps: []TempView{}, Photos: []PhotoView{}, Items: []ItemView{},
		}
		v.ProductionStatus, v.ProduceBy = s.ProductionStatus, s.ProduceBy
		if withInternal {
			v.KitchenReadyAt = s.KitchenReadyAt
			v.CourierCostActual = s.CourierCostActual
			v.InternalNote = s.InternalNote
			kp := &KitchenPackView{Checklist: map[string]bool{}, TempC: s.PackTempC, Issue: s.KitchenIssue, IssueAt: s.KitchenIssueAt,
				IssueResolvedAt: s.KitchenIssueResolvedAt, Note: s.KitchenNote}
			_ = json.Unmarshal(s.PackChecklist, &kp.Checklist)
			if s.SealedPhotoUploadID != nil && f.FileURL != nil {
				if up, err := q.GetUpload(ctx, *s.SealedPhotoUploadID); err == nil {
					kp.SealedPhotoURL = f.FileURL(ctx, up.Bucket, up.ObjectKey)
				}
			}
			v.Kitchen = kp
		}
		if s.PickupAt == nil {
			if sched, err := q.ListPickupSchedules(ctx, s.KitchenID); err == nil {
				for _, sc := range sched {
					if int(sc.Weekday) == weekday && len(sc.PickupAt) >= 5 {
						v.SlotTime = strings.Replace(sc.PickupAt[:5], ":", ".", 1)
					}
				}
			}
		}
		if s.Status == domain.ShipDelivered && s.DeliveredAt != nil {
			t := s.DeliveredAt.Add(time.Duration(autoDays) * 24 * time.Hour)
			v.AutoCompleteAt = &t
		}
		for _, t := range temps {
			if t.ShipmentID == s.ID {
				v.Temps = append(v.Temps, TempView{Stage: t.Stage, TempC: t.TempC, Text: domain.Temp(t.TempC), Safe: domain.TempSafe(t.TempC), At: t.At})
			}
		}
		for _, k := range PhotoKinds {
			for _, p := range photos {
				if p.ShipmentID == s.ID && p.Kind == k {
					pv := PhotoView{Kind: k, Label: photoLabel(k), UploadID: p.UploadID}
					if f.FileURL != nil {
						pv.URL = f.FileURL(ctx, p.Bucket, p.ObjectKey)
					}
					v.Photos = append(v.Photos, pv)
				}
			}
		}
		items, err := q.ListShipmentItems(ctx, s.ID)
		if err != nil {
			return nil, err
		}
		for _, it := range items {
			v.Items = append(v.Items, ItemView{Name: it.ProductName, Qty: it.Qty, UnitPrice: it.UnitPrice, Variant: it.VariantLabel, Image: f.Shop.Img(it.Image), PreorderDays: it.PreorderDays})
		}
		out = append(out, v)
	}
	return out, nil
}

/* ---------- Update kiriman oleh admin ---------- */

type ShipmentUpdate struct {
	Version           int32                 `json:"version"`
	Status            string                `json:"status"`
	Method            string                `json:"method"`
	TrackingNo        string                `json:"tracking_no"`
	CourierName       string                `json:"courier_name"`
	CourierPhone      string                `json:"courier_phone"`
	PickupAt          *time.Time            `json:"pickup_at"`
	CourierCostActual *int64                `json:"courier_cost_actual"`
	Temps             map[string]*float64   `json:"temps"`
	Photos            map[string]*uuid.UUID `json:"photos"`
	InternalNote      string                `json:"internal_note"`
}

type ShipmentUpdateResult struct {
	Version int32    `json:"version"`
	Status  string   `json:"status"`
	Wa      *WaDraft `json:"wa,omitempty"`
}

var shipTransitions = map[string][]string{
	domain.ShipWaitSchedule: {domain.ShipWaitSchedule, domain.ShipPacking, domain.ShipShipped},
	domain.ShipPacking:      {domain.ShipWaitSchedule, domain.ShipPacking, domain.ShipShipped},
	domain.ShipShipped:      {domain.ShipShipped, domain.ShipDelivered, domain.ShipProblem},
	domain.ShipProblem:      {domain.ShipProblem, domain.ShipShipped, domain.ShipDelivered},
	domain.ShipDelivered:    {domain.ShipDelivered, domain.ShipProblem},
}

// FieldErrors: validasi per kolom (422 dengan fields).
type FieldErrors map[string]string

func (e FieldErrors) Error() string { return "validasi" }

func (f *Fulfillment) UpdateShipment(ctx context.Context, adminID uuid.UUID, orderNo string, seq int16, in ShipmentUpdate, ip *netip.Addr) (ShipmentUpdateResult, error) {
	var res ShipmentUpdateResult
	err := f.Shop.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		cur, err := q.GetShipmentAdmin(ctx, store.GetShipmentAdminParams{OrderNo: orderNo, Seq: seq})
		if isNoRows(err) {
			return userErr(404, "not_found", "Kiriman tidak ditemukan.")
		} else if err != nil {
			return err
		}
		if _, err := q.LockShipment(ctx, cur.ID); err != nil {
			return err
		}
		if cur.PaymentStatus != domain.PayPaid {
			return userErr(409, "not_paid", "Pesanan ini belum dibayar atau sudah dibatalkan.")
		}
		if cur.Version != in.Version {
			return userErr(409, "edit_conflict", "Kiriman ini baru saja diubah admin lain. Muat ulang untuk melihat versi terbaru.")
		}
		allowed, ok := shipTransitions[cur.Status]
		if !ok {
			return userErr(409, "locked", "Kiriman yang sudah selesai atau dibatalkan tidak bisa diubah.")
		}
		if in.Status == "" {
			in.Status = cur.Status
		}
		if !contains(allowed, in.Status) {
			return userErr(422, "bad_transition", "Status kiriman tidak bisa diubah ke tahap itu.")
		}
		if in.Method == "" {
			in.Method = cur.Method
		}
		if in.Method != "mitra_logistik" && in.Method != "antar_dapur" {
			return FieldErrors{"method": "Pilih jenis pengiriman."}
		}
		in.TrackingNo = strings.TrimSpace(in.TrackingNo)
		in.CourierName = strings.TrimSpace(in.CourierName)
		fe := FieldErrors{}
		var phone *string
		if strings.TrimSpace(in.CourierPhone) != "" {
			p, okP := domain.NormalizePhone(in.CourierPhone)
			if !okP {
				fe["courier_phone"] = "Nomor HP kurir tidak valid."
			} else {
				phone = &p
			}
		}
		temps := map[string]*float64{}
		for _, st := range TempStages {
			if v, okT := in.Temps[st]; okT && v != nil {
				if *v < -40 || *v > 30 || math.IsNaN(*v) {
					fe["temp_"+st] = "Suhu di luar rentang wajar (−40 s.d. 30 °C)."
				}
				r := math.Round(*v*10) / 10
				temps[st] = &r
			}
		}
		if in.CourierCostActual != nil && (*in.CourierCostActual < 0 || *in.CourierCostActual > 5_000_000) {
			fe["courier_cost_actual"] = "Biaya kurir tidak wajar."
		}
		if in.Status == domain.ShipShipped || in.Status == domain.ShipDelivered {
			if in.Method == "mitra_logistik" && in.TrackingNo == "" {
				fe["tracking_no"] = "Isi no. resi / kode booking dari aplikasi mitra logistik."
			}
			if in.CourierName == "" {
				fe["courier_name"] = "Isi nama kurir."
			}
			if phone == nil && fe["courier_phone"] == "" {
				fe["courier_phone"] = "Isi nomor HP kurir."
			}
			if temps["jemput"] == nil {
				fe["temp_jemput"] = "Isi suhu saat jemput."
			}
		}
		if len(fe) > 0 {
			return fe
		}

		pickup := in.PickupAt
		if pickup == nil && in.Status == domain.ShipShipped && cur.PickupAt == nil {
			n := time.Now()
			pickup = &n
		}
		eta, etaEnd := cur.Eta, cur.EtaEnd
		if in.Status == domain.ShipShipped && eta == nil {
			base := time.Now()
			if pickup != nil && pickup.Before(base) {
				base = *pickup
			}
			arrive := base.Add(time.Duration(cur.DurationMinutes) * time.Minute).In(domain.WIB).Truncate(time.Hour)
			end := arrive.Add(2 * time.Hour)
			eta, etaEnd = &arrive, &end
		}
		optional := func(s string) *string {
			if s == "" {
				return nil
			}
			return &s
		}
		ver, err := q.UpdateShipment(ctx, store.UpdateShipmentParams{
			ID: cur.ID, Version: in.Version, Status: in.Status, Method: in.Method, TrackingNo: optional(in.TrackingNo),
			CourierName: optional(in.CourierName), CourierPhone: phone, PickupAt: pickup, CourierCostActual: in.CourierCostActual,
			Eta: eta, EtaEnd: etaEnd, InternalNote: strings.TrimSpace(in.InternalNote),
		})
		if isNoRows(err) {
			return userErr(409, "edit_conflict", "Kiriman ini baru saja diubah admin lain. Muat ulang untuk melihat versi terbaru.")
		} else if err != nil {
			return err
		}

		// Log suhu: satu nilai per tahap. Nilai sama → waktu catat lama dipertahankan.
		existing, err := q.ListTempLogsForOrder(ctx, cur.OID)
		if err != nil {
			return err
		}
		for _, st := range TempStages {
			var old *store.ListTempLogsForOrderRow
			for i := range existing {
				if existing[i].ShipmentID == cur.ID && existing[i].Stage == st {
					old = &existing[i]
				}
			}
			nv := temps[st]
			if old != nil && nv != nil && math.Abs(old.TempC-*nv) < 0.05 {
				continue
			}
			if old != nil {
				if err := q.DeleteTempLog(ctx, store.DeleteTempLogParams{ShipmentID: cur.ID, Stage: st}); err != nil {
					return err
				}
			}
			if nv != nil {
				if err := q.InsertTempLog(ctx, store.InsertTempLogParams{ShipmentID: cur.ID, Stage: st, TempC: *nv, RecordedBy: &adminID, At: time.Now()}); err != nil {
					return err
				}
			}
		}
		// Foto: upload milik admin, tujuan shipment_photo.
		for kind, id := range in.Photos {
			if !contains(PhotoKinds, kind) {
				continue
			}
			if id == nil {
				if err := q.DeleteShipmentPhoto(ctx, store.DeleteShipmentPhotoParams{ShipmentID: cur.ID, Kind: kind}); err != nil {
					return err
				}
				continue
			}
			up, err := q.GetUpload(ctx, *id)
			if err != nil || up.OwnerType != "admin" || up.Purpose != "shipment_photo" || up.Status != "confirmed" {
				return FieldErrors{"photo_" + kind: "Foto belum selesai terunggah. Unggah ulang."}
			}
			if err := q.UpsertShipmentPhoto(ctx, store.UpsertShipmentPhotoParams{ShipmentID: cur.ID, Kind: kind, UploadID: *id}); err != nil {
				return err
			}
		}

		// Event & notifikasi saat status berubah.
		link := "/pesanan/" + cur.OrderNo
		sid := cur.ID
		ev := eventIn{OrderID: cur.OID, ShipmentID: &sid, UserID: cur.UserID, Actor: "admin", ActorID: &adminID}
		k := fmt.Sprintf("Kiriman %d", cur.Seq)
		if in.Status != cur.Status {
			switch in.Status {
			case domain.ShipPacking:
				ev.Type, ev.Message = "dikemas", fmt.Sprintf("%s: dapur mulai mengemas dengan box berpendingin + ice gel.", k)
				ev.Notify = &notifyIn{Kind: "pengiriman", Title: "Pesanan sedang dikemas", Body: fmt.Sprintf("%s · %s mulai mengemas pesananmu.", cur.OrderNo, cur.KitchenName), Link: link}
			case domain.ShipShipped:
				ev.Type, ev.Message = "dikirim", fmt.Sprintf("%s dijemput kurir. Suhu saat jemput %s.", k, domain.Temp(*temps["jemput"]))
				body := fmt.Sprintf("%s · Kurir %s menuju alamatmu.", cur.OrderNo, in.CourierName)
				if t := EtaText(time.Now(), eta, etaEnd); t != "" {
					body += " Perkiraan tiba " + strings.ToLower(t[:1]) + t[1:] + "."
				}
				body += fmt.Sprintf(" Suhu saat jemput %s.", domain.Temp(*temps["jemput"]))
				ev.Notify = &notifyIn{Kind: "pengiriman", Title: k + " sedang diantar", Body: body, Link: link}
			case domain.ShipDelivered:
				msg := k + " diterima di alamat."
				if t := temps["tiba"]; t != nil {
					msg += fmt.Sprintf(" Suhu saat tiba %s.", domain.Temp(*t))
				}
				ev.Type, ev.Message = "diterima", msg
				ev.Notify = &notifyIn{Kind: "pengiriman", Title: k + " sudah sampai", Body: cur.OrderNo + " · Cek dulu, ya. Ada masalah? Laporkan dalam 2×24 jam.", Link: link}
			case domain.ShipProblem:
				ev.Type, ev.Message = "bermasalah", k+" ditandai bermasalah oleh admin."
			case domain.ShipWaitSchedule:
				ev.Type, ev.Message = "jadwal_ulang", k+" dikembalikan ke antrean pesan kurir."
			}
			if err := addEvent(ctx, q, ev); err != nil {
				return err
			}
		} else if pickup != nil && (cur.PickupAt == nil || !cur.PickupAt.Equal(*pickup)) {
			ev.Type, ev.Message = "jadwal", fmt.Sprintf("Jadwal jemput %s diatur: %s.", k, domain.ShortDeadline(*pickup))
			if err := addEvent(ctx, q, ev); err != nil {
				return err
			}
		}
		if err := RecordActivity(ctx, q, ActivityEntry{AdminID: adminID, Action: "shipment.update", Entity: "shipment", EntityID: fmt.Sprintf("%s/%d", cur.OrderNo, cur.Seq),
			Before: map[string]any{"status": cur.Status, "tracking_no": cur.TrackingNo, "version": cur.Version},
			After:  map[string]any{"status": in.Status, "tracking_no": in.TrackingNo, "temps": temps, "version": ver}, IP: ip}); err != nil {
			return err
		}
		res = ShipmentUpdateResult{Version: ver, Status: in.Status}
		if in.Status == domain.ShipShipped || in.Status == domain.ShipDelivered {
			v := &Verify{Shop: f.Shop, WebOrigin: f.WebOrigin}
			d := v.WaDraftFor(ctx, q, "dikirim", cur.BuyerName, cur.BuyerPhone, cur.OrderNo, map[string]string{
				"kurir": in.CourierName, "hp_kurir": domain.MaskPhone(deref(phone)), "resi": in.TrackingNo, "eta": LowerFirst(EtaText(time.Now(), eta, etaEnd)),
			})
			if phone != nil {
				d.Text = strings.ReplaceAll(d.Text, domain.MaskPhone(*phone), "0"+strings.TrimPrefix(*phone, "62"))
			}
			res.Wa = &d
		}
		return nil
	})
	return res, err
}

func deref(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

/* ---------- Pembeli: batalkan sebelum bayar & konfirmasi diterima ---------- */

func (f *Fulfillment) cancelTx(ctx context.Context, q *store.Queries, o store.Order, reason, byType string, actorID *uuid.UUID) error {
	if err := q.CancelOrder(ctx, store.CancelOrderParams{ID: o.ID, CancelledReason: &reason, CancelledByType: &byType}); err != nil {
		return err
	}
	if err := q.RestoreOrderStock(ctx, o.ID); err != nil {
		return err
	}
	return q.CancelOrderShipments(ctx, o.ID)
}

// BuyerCancel: hanya sebelum bukti dicek (menunggu pembayaran / bukti ditolak).
func (f *Fulfillment) BuyerCancel(ctx context.Context, userID uuid.UUID, orderNo string) error {
	return f.Shop.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		o, err := q.GetOrderForUpdate(ctx, store.GetOrderForUpdateParams{OrderNo: orderNo, UserID: userID})
		if isNoRows(err) {
			return userErr(404, "not_found", "Pesanan tidak ditemukan.")
		} else if err != nil {
			return err
		}
		if o.PaymentStatus != domain.PayWaiting && o.PaymentStatus != domain.PayRejected {
			return userErr(409, "not_cancellable", "Pesanan ini tidak bisa dibatalkan sendiri. Hubungi admin lewat WhatsApp.")
		}
		if err := f.cancelTx(ctx, q, o, "Dibatalkan pembeli sebelum transfer", "pembeli", &userID); err != nil {
			return err
		}
		return addEvent(ctx, q, eventIn{OrderID: o.ID, UserID: userID, Actor: "pembeli", ActorID: &userID, Type: "dibatalkan",
			Message: "Pesanan dibatalkan pembeli sebelum transfer. Stok dikembalikan.",
			Notify:  &notifyIn{Kind: "pesanan", Title: "Pesanan dibatalkan", Body: o.OrderNo + " · Dibatalkan sebelum transfer. Tidak ada dana terpotong.", Link: "/pesanan/" + o.OrderNo}})
	})
}

// BuyerReceived: "Pesanan diterima, sesuai" per kiriman yang sedang diantar.
func (f *Fulfillment) BuyerReceived(ctx context.Context, userID uuid.UUID, orderNo string, seq int16) error {
	return f.Shop.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		o, err := q.GetOrderForUpdate(ctx, store.GetOrderForUpdateParams{OrderNo: orderNo, UserID: userID})
		if isNoRows(err) {
			return userErr(404, "not_found", "Pesanan tidak ditemukan.")
		} else if err != nil {
			return err
		}
		ships, err := q.ListOrderShipments(ctx, o.ID)
		if err != nil {
			return err
		}
		var target *store.ListOrderShipmentsRow
		for i := range ships {
			if ships[i].Seq == seq || (seq == 0 && ships[i].Status == domain.ShipShipped) {
				target = &ships[i]
				break
			}
		}
		if target == nil {
			return userErr(404, "not_found", "Kiriman tidak ditemukan.")
		}
		n, err := q.MarkShipmentReceived(ctx, target.ID)
		if err != nil {
			return err
		}
		if n == 0 {
			return userErr(409, "not_shipped", "Kiriman ini belum dalam perjalanan atau sudah dikonfirmasi.")
		}
		sid := target.ID
		return addEvent(ctx, q, eventIn{OrderID: o.ID, ShipmentID: &sid, UserID: userID, Actor: "pembeli", ActorID: &userID, Type: "diterima",
			Message: fmt.Sprintf("Kiriman %d dikonfirmasi diterima oleh pembeli.", target.Seq)})
	})
}

/* ---------- Admin: batalkan pesanan (+ refund kalau sudah dibayar) ---------- */

type CancelResult struct {
	RefundID *uuid.UUID `json:"refund_id,omitempty"`
	Wa       WaDraft    `json:"wa"`
}

func (f *Fulfillment) AdminCancel(ctx context.Context, adminID uuid.UUID, orderNo, reason string, refundAck bool, ip *netip.Addr) (CancelResult, error) {
	liable, ok := CancelReasons[reason]
	if !ok {
		return CancelResult{}, FieldErrors{"reason": "Pilih alasan pembatalan."}
	}
	var res CancelResult
	err := f.Shop.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		row, err := q.GetOrderAdmin(ctx, orderNo)
		if isNoRows(err) {
			return userErr(404, "not_found", "Pesanan tidak ditemukan.")
		} else if err != nil {
			return err
		}
		o, err := q.LockOrderByID(ctx, row.ID)
		if err != nil {
			return err
		}
		switch o.PaymentStatus {
		case domain.PayCancelled, domain.PayExpired:
			return userErr(409, "already_cancelled", "Pesanan ini sudah dibatalkan.")
		}
		ships, err := q.ListOrderShipments(ctx, o.ID)
		if err != nil {
			return err
		}
		for _, s := range ships {
			if s.Status == domain.ShipDelivered || s.Status == domain.ShipDone {
				return userErr(409, "already_delivered", "Ada kiriman yang sudah diterima pembeli. Pakai alur komplain & refund.")
			}
		}
		paid := o.PaymentStatus == domain.PayPaid
		if paid && !refundAck {
			return FieldErrors{"refund_ack": "Centang konfirmasi pengembalian dana."}
		}
		if err := f.cancelTx(ctx, q, o, reason, "admin", &adminID); err != nil {
			return err
		}
		msg := "Pesanan dibatalkan admin: " + reason + "."
		body := o.OrderNo + " · " + reason + "."
		if paid {
			acct, _ := json.Marshal(map[string]string{"bank": deref(row.RefundBankName), "account_no": deref(row.RefundAccountNo), "account_name": deref(row.RefundAccountName)})
			var kitchen *uuid.UUID
			if liable == "dapur" && len(ships) == 1 {
				kitchen = &ships[0].KitchenID
			}
			id, err := q.CreateRefund(ctx, store.CreateRefundParams{OrderID: o.ID, Amount: o.TotalTransfer, LiableParty: liable, KitchenID: kitchen, ToAccount: acct, CreatedBy: &adminID})
			if err != nil {
				return err
			}
			res.RefundID = &id
			msg += fmt.Sprintf(" Dana %s dikembalikan ke pembeli.", domain.Rupiah(o.TotalTransfer))
			body += fmt.Sprintf(" Dana %s akan dikembalikan ke rekeningmu.", domain.Rupiah(o.TotalTransfer))
		}
		if err := addEvent(ctx, q, eventIn{OrderID: o.ID, UserID: o.UserID, Actor: "admin", ActorID: &adminID, Type: "dibatalkan", Message: msg,
			Notify: &notifyIn{Kind: "pesanan", Title: "Pesanan dibatalkan", Body: body, Link: "/pesanan/" + o.OrderNo}}); err != nil {
			return err
		}
		if err := RecordActivity(ctx, q, ActivityEntry{AdminID: adminID, Action: "order.cancel", Entity: "order", EntityID: o.OrderNo,
			Before: map[string]any{"payment_status": o.PaymentStatus}, After: map[string]any{"payment_status": domain.PayCancelled, "reason": reason, "refund": paid}, IP: ip}); err != nil {
			return err
		}
		v := &Verify{Shop: f.Shop, WebOrigin: f.WebOrigin}
		res.Wa = v.WaDraftFor(ctx, q, "pesanan_dibatalkan", row.BuyerName, row.BuyerPhone, o.OrderNo, map[string]string{"alasan": reason})
		return nil
	})
	return res, err
}

func (f *Fulfillment) AddNote(ctx context.Context, adminID uuid.UUID, orderNo, body string, ip *netip.Addr) error {
	body = strings.TrimSpace(body)
	if body == "" || len([]rune(body)) > 1000 {
		return FieldErrors{"body": "Tulis catatan (maks. 1000 karakter)."}
	}
	o, err := f.Shop.Q.GetOrderAdmin(ctx, orderNo)
	if isNoRows(err) {
		return userErr(404, "not_found", "Pesanan tidak ditemukan.")
	} else if err != nil {
		return err
	}
	if _, err := f.Shop.Q.AddOrderNote(ctx, store.AddOrderNoteParams{OrderID: o.ID, AdminID: adminID, Body: body}); err != nil {
		return err
	}
	return RecordActivity(ctx, f.Shop.Q, ActivityEntry{AdminID: adminID, Action: "order.note", Entity: "order", EntityID: orderNo, IP: ip})
}

/* ---------- Selesai otomatis ---------- */

// AutoComplete: kiriman diterima > N hari tanpa komplain terbuka → selesai; pesanan selesai kalau semua kirimannya selesai.
func (f *Fulfillment) AutoComplete(ctx context.Context, now time.Time) (int, error) {
	n := 0
	err := f.Shop.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		days := settingJSON(ctx, q, "auto_complete_days", 2)
		before := now.Add(-time.Duration(days) * 24 * time.Hour)
		if _, err := q.AutoCompleteShipments(ctx, &before); err != nil {
			return err
		}
		done, err := q.CompleteFinishedOrders(ctx)
		if err != nil {
			return err
		}
		for _, o := range done {
			if err := addEvent(ctx, q, eventIn{OrderID: o.ID, UserID: o.UserID, Actor: "sistem", Type: "selesai",
				Message: fmt.Sprintf("Pesanan selesai otomatis %d hari setelah diterima.", days),
				Notify:  &notifyIn{Kind: "pesanan", Title: "Pesanan selesai", Body: o.OrderNo + " · Terima kasih! Beri ulasan untuk dapurnya.", Link: "/pesanan/" + o.OrderNo}}); err != nil {
				return err
			}
			n++
		}
		return nil
	})
	return n, err
}

// BuyerComplete: "Pesanan diterima, sesuai" saat semua kiriman sudah sampai → selesai sekarang.
func (f *Fulfillment) BuyerComplete(ctx context.Context, userID uuid.UUID, orderNo string) error {
	return f.Shop.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		o, err := q.GetOrderForUpdate(ctx, store.GetOrderForUpdateParams{OrderNo: orderNo, UserID: userID})
		if isNoRows(err) {
			return userErr(404, "not_found", "Pesanan tidak ditemukan.")
		} else if err != nil {
			return err
		}
		ships, err := q.ListOrderShipments(ctx, o.ID)
		if err != nil {
			return err
		}
		statuses := make([]string, len(ships))
		for i, s := range ships {
			statuses[i] = s.Status
		}
		if o.PaymentStatus != domain.PayPaid || domain.DeriveDisplayStatus(o.PaymentStatus, statuses).Key != "sampai" {
			return userErr(409, "not_arrived", "Pesanan belum sampai semua. Konfirmasi per kiriman di halaman lacak.")
		}
		if _, err := q.CompleteDeliveredShipments(ctx, o.ID); err != nil {
			return err
		}
		done, err := q.CompleteFinishedOrders(ctx)
		if err != nil {
			return err
		}
		for _, d := range done {
			msg, title := "Pembeli mengonfirmasi pesanan diterima sesuai. Pesanan selesai.", "Pesanan selesai"
			if d.ID != o.ID {
				msg = "Pesanan selesai."
			}
			if err := addEvent(ctx, q, eventIn{OrderID: d.ID, UserID: d.UserID, Actor: "pembeli", ActorID: &userID, Type: "selesai", Message: msg,
				Notify: &notifyIn{Kind: "pesanan", Title: title, Body: d.OrderNo + " · Terima kasih! Beri ulasan untuk dapurnya.", Link: "/pesanan/" + d.OrderNo}}); err != nil {
				return err
			}
		}
		return nil
	})
}

// LowerFirst: "Hari ini, 12.00" → "hari ini, 12.00" (untuk di tengah kalimat).
func LowerFirst(s string) string {
	if s == "" {
		return s
	}
	return strings.ToLower(s[:1]) + s[1:]
}
