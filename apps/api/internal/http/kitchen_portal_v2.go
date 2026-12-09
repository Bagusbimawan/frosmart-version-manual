package httpapi

// Portal penjual v2 (reference/screens/Penjual-*.jpg, docs/flow.md §7 & §8a): beranda, pengaturan dapur,
// pesanan masuk (checklist kemas, pre-order, kendala), stok & pre-order langsung, pencairan lewat pengajuan,
// komplain & ulasan, profil dapur. Semua dibatasi ke dapur milik akun penjual (kmember) — cegah IDOR.

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// PayoutMinAmount: minimal pengajuan pencairan (docs/flow.md §7).
const PayoutMinAmount int64 = 100_000

// privURL: presigned GET berumur pendek untuk file privat ("bucket|key").
func (s *Server) privURL(ctx context.Context, bucketKey string) string {
	b, k, okBK := strings.Cut(bucketKey, "|")
	if !okBK || b == "" {
		return ""
	}
	u, err := s.storage.PresignGet(ctx, b, k, 15*time.Minute)
	if err != nil {
		return ""
	}
	return u
}

func pathUUID(r *http.Request, name string) (uuid.UUID, error) {
	id, err := uuid.Parse(chi.URLParam(r, name))
	if err != nil {
		return uuid.Nil, ErrNotFound
	}
	return id, nil
}

/* ---------- Pengaturan dapur ---------- */

type closureReq struct {
	From   string `json:"from"` // YYYY-MM-DD; kosong = tidak tutup
	Until  string `json:"until"`
	Reason string `json:"reason"`
}

// PATCH /kitchen/settings {accepting_orders?, low_stock_threshold?, notify_prefs?, closure?}
func (s *Server) kitchenSettings(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	var in struct {
		AcceptingOrders   *bool                 `json:"accepting_orders"`
		LowStockThreshold *int32                `json:"low_stock_threshold"`
		NotifyPrefs       *service.KitchenPrefs `json:"notify_prefs"`
		Closure           *closureReq           `json:"closure"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	fe := map[string]string{}
	var from, until *time.Time
	if c := in.Closure; c != nil {
		if strings.TrimSpace(c.From) != "" || strings.TrimSpace(c.Until) != "" {
			f, err1 := time.ParseInLocation("2006-01-02", c.From, domain.WIB)
			u, err2 := time.ParseInLocation("2006-01-02", c.Until, domain.WIB)
			switch {
			case err1 != nil:
				fe["closure.from"] = "Isi tanggal mulai."
			case err2 != nil:
				fe["closure.until"] = "Isi tanggal sampai."
			case u.Before(f):
				fe["closure.until"] = "Tanggal sampai tidak boleh sebelum tanggal mulai."
			case u.Sub(f) > 60*24*time.Hour:
				fe["closure.until"] = "Tutup sementara maksimal 60 hari. Untuk berhenti lebih lama, hubungi admin."
			default:
				from, until = &f, &u
			}
			if utf8.RuneCountInString(strings.TrimSpace(c.Reason)) > 200 {
				fe["closure.reason"] = "Alasan maksimal 200 karakter."
			}
		}
	}
	if t := in.LowStockThreshold; t != nil && (*t < 0 || *t > 1000) {
		fe["low_stock_threshold"] = "Batas stok 0–1.000."
	}
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	err := s.shop().Tx(ctx, func(q *store.Queries) error {
		log := func(msg string) error {
			return q.AddKitchenActivity(ctx, store.AddKitchenActivityParams{KitchenID: m.KitchenID, ActorType: "dapur", ActorName: m.Name, Message: msg})
		}
		if v := in.AcceptingOrders; v != nil {
			if err := q.SetKitchenAccepting(ctx, store.SetKitchenAcceptingParams{ID: m.KitchenID, Accepting: *v}); err != nil {
				return err
			}
			msg := "Terima pesanan dimatikan"
			if *v {
				msg = "Terima pesanan dinyalakan"
			}
			if err := log(msg); err != nil {
				return err
			}
		}
		if v := in.LowStockThreshold; v != nil {
			if err := q.SetKitchenLowStockThreshold(ctx, store.SetKitchenLowStockThresholdParams{ID: m.KitchenID, LowStockThreshold: *v}); err != nil {
				return err
			}
		}
		if v := in.NotifyPrefs; v != nil {
			raw, _ := json.Marshal(v)
			if err := q.SetKitchenNotifyPrefs(ctx, store.SetKitchenNotifyPrefsParams{ID: m.KitchenID, NotifyPrefs: raw}); err != nil {
				return err
			}
		}
		if c := in.Closure; c != nil {
			if err := q.SetKitchenClosure(ctx, store.SetKitchenClosureParams{ID: m.KitchenID, ClosedFrom: from, ClosedUntil: until, ClosedReason: strings.TrimSpace(c.Reason)}); err != nil {
				return err
			}
			msg := "Tutup sementara dibatalkan"
			if from != nil {
				msg = fmt.Sprintf("Tutup sementara %s–%s", domain.DateShort(*from), domain.DateShort(*until))
			}
			if err := log(msg); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"ok": true, "saved_at": time.Now()})
}

// POST /kitchen/profile {story, cover_upload_id} — diajukan, tayang setelah dicek admin.
func (s *Server) kitchenSubmitProfile(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	var in struct {
		Story         *string    `json:"story"`
		CoverUploadID *uuid.UUID `json:"cover_upload_id"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if in.Story == nil && in.CoverUploadID == nil {
		writeErr(w, r, Validation(map[string]string{"story": "Tidak ada perubahan untuk diajukan."}))
		return
	}
	if in.Story != nil {
		st := strings.TrimSpace(*in.Story)
		if n := utf8.RuneCountInString(st); n < 20 || n > 1000 {
			writeErr(w, r, Validation(map[string]string{"story": "Cerita dapur 20–1.000 karakter."}))
			return
		}
		in.Story = &st
	}
	if in.CoverUploadID != nil {
		up, err := s.q.GetUpload(ctx, *in.CoverUploadID)
		if err != nil || up.Purpose != "kitchen_cover" || up.Status != "confirmed" || up.OwnerType != "kitchen" || up.OwnerID == nil || *up.OwnerID != m.ID {
			writeErr(w, r, Validation(map[string]string{"cover": "Foto sampul belum selesai terunggah. Unggah ulang."}))
			return
		}
	}
	if err := s.q.SubmitKitchenProfile(ctx, store.SubmitKitchenProfileParams{ID: m.KitchenID, PendingStory: in.Story, PendingCoverUploadID: in.CoverUploadID}); err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"ok": true})
}

/* ---------- Beranda ---------- */

type sellerShipment struct {
	store.KitchenShipmentsRow
	SealedPhotoURL string             `json:"sealed_photo_url"`
	Items          []sellerShipmentIt `json:"items"`
	Packs          int32              `json:"packs"`
}

type sellerShipmentIt struct {
	store.KitchenShipmentItemsRow
	Image string `json:"image"`
}

func (s *Server) sellerShipments(ctx context.Context, kitchenID uuid.UUID, tab string) ([]sellerShipment, error) {
	rows, err := s.q.KitchenShipments(ctx, store.KitchenShipmentsParams{KitchenID: kitchenID, Tab: tab})
	if err != nil {
		return nil, err
	}
	ids := make([]uuid.UUID, len(rows))
	for i, x := range rows {
		ids[i] = x.ID
	}
	items, err := s.q.KitchenShipmentItems(ctx, ids)
	if err != nil {
		return nil, err
	}
	by := map[uuid.UUID][]sellerShipmentIt{}
	for _, it := range items {
		by[it.ShipmentID] = append(by[it.ShipmentID], sellerShipmentIt{KitchenShipmentItemsRow: it, Image: s.img(it.Image)})
	}
	out := make([]sellerShipment, len(rows))
	for i, x := range rows {
		its := by[x.ID]
		if its == nil {
			its = []sellerShipmentIt{}
		}
		var packs int32
		for _, it := range its {
			packs += it.Qty
		}
		sh := sellerShipment{KitchenShipmentsRow: x, Items: its, Packs: packs}
		if x.SealedPhoto != "" {
			sh.SealedPhotoURL = s.privURL(ctx, x.SealedPhoto)
		}
		sh.SealedPhoto = ""
		out[i] = sh
	}
	return out, nil
}

// balanceView: saldo dapur (docs/flow.md §7). Harga jual & margin Frosmart tidak pernah dikirim.
type balanceView struct {
	Available        int64 `json:"available"`
	Held             int64 `json:"held"`
	Processing       int64 `json:"processing"`
	CompletedOrders  int32 `json:"completed_orders"`
	ItemsWithoutCost int32 `json:"items_without_cost"`
	MinRequest       int64 `json:"min_request"`
}

func toBalance(b store.KitchenBalanceRow) balanceView {
	return balanceView{
		Available: max(b.Earned-b.Refunds-b.LegacyPaid-b.RequestedPaid-b.Processing, 0), Held: b.Held, Processing: b.Processing,
		CompletedOrders: b.CompletedOrders, ItemsWithoutCost: b.ItemsWithoutCost, MinRequest: PayoutMinAmount,
	}
}

// GET /kitchen/home — Beranda (desktop & HP).
func (s *Server) kitchenHome(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	dash, err := s.q.KitchenDashboard(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	bal, err := s.q.KitchenBalance(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	pack, err := s.sellerShipments(ctx, m.KitchenID, "kemas")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ready, err := s.sellerShipments(ctx, m.KitchenID, "siap")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	pre, err := s.sellerShipments(ctx, m.KitchenID, "preorder")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	news, err := s.q.ListKitchenNotifications(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	reqs, err := s.q.KitchenPayoutRequests(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var active any
	for _, x := range reqs {
		if x.Status == "diajukan" {
			active = x
			break
		}
	}
	// Siapkan untuk jemput: total pak per produk + box (satu per kiriman) + ice gel dari kiriman yang perlu dikemas & siap.
	type prep struct {
		Name string `json:"name"`
		Qty  int32  `json:"qty"`
		Unit string `json:"unit"`
	}
	totals := []prep{}
	idx := map[string]int{}
	var boxes, gels int32
	for _, list := range [][]sellerShipment{pack, ready} {
		for _, sh := range list {
			boxes++
			gels += int32(sh.IceGelPacks)
			for _, it := range sh.Items {
				if i, ok := idx[it.ProductName]; ok {
					totals[i].Qty += it.Qty
				} else {
					idx[it.ProductName] = len(totals)
					totals = append(totals, prep{Name: it.ProductName, Qty: it.Qty, Unit: "pak"})
				}
			}
		}
	}
	if boxes > 0 {
		totals = append(totals, prep{Name: "Box berpendingin", Qty: boxes, Unit: "box"}, prep{Name: "Ice gel", Qty: gels, Unit: "pak"})
	}
	pickup := append(append([]sellerShipment{}, pack...), ready...)
	ok(w, map[string]any{
		"dashboard": dash, "balance": toBalance(bal), "active_request": active,
		"pickup": pickup, "preorders": pre, "prep": totals, "news": news,
	})
}

/* ---------- Pesanan masuk ---------- */

var sellerTabs = map[string]bool{"kemas": true, "preorder": true, "siap": true, "dikirim": true, "selesai": true, "kendala": true}

// GET /kitchen/orders?tab=
func (s *Server) kitchenOrdersV2(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	tab := r.URL.Query().Get("tab")
	if !sellerTabs[tab] {
		tab = "kemas"
	}
	items, err := s.sellerShipments(ctx, m.KitchenID, tab)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	counts, err := s.q.KitchenTabCounts(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"tab": tab, "items": items, "counts": counts})
}

// Checklist kemas (Penjual-PesananMasuk.jpg). Semua wajib sebelum "Tandai siap dijemput".
var packChecks = []string{"beku", "box", "segel", "foto"}

type packReq struct {
	Checklist     map[string]bool `json:"checklist"`
	SealedPhotoID *uuid.UUID      `json:"sealed_photo_upload_id"`
	TempC         *float64        `json:"pack_temp_c"`
}

// PUT /kitchen/shipments/{id}/pack — simpan checklist, foto paket tersegel, suhu freezer.
func (s *Server) kitchenShipmentPack(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in packReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if t := in.TempC; t != nil && (*t < -40 || *t > 10) {
		writeErr(w, r, Validation(map[string]string{"pack_temp_c": "Suhu freezer −40 sampai 10 °C."}))
		return
	}
	if in.SealedPhotoID != nil {
		up, err := s.q.GetUpload(ctx, *in.SealedPhotoID)
		if err != nil || up.Purpose != "sealed_photo" || up.Status != "confirmed" || up.OwnerType != "kitchen" || up.OwnerID == nil || *up.OwnerID != m.ID {
			if cur, cerr := s.q.KitchenGetShipment(ctx, store.KitchenGetShipmentParams{ID: id, KitchenID: m.KitchenID}); cerr != nil ||
				cur.SealedPhotoUploadID == nil || *cur.SealedPhotoUploadID != *in.SealedPhotoID {
				writeErr(w, r, Validation(map[string]string{"sealed_photo": "Foto paket belum selesai terunggah. Unggah ulang."}))
				return
			}
		}
	}
	cl := map[string]bool{}
	for _, k := range packChecks {
		cl[k] = in.Checklist[k]
	}
	cl["foto"] = cl["foto"] && in.SealedPhotoID != nil
	raw, _ := json.Marshal(cl)
	if _, err := s.q.SetShipmentPack(ctx, store.SetShipmentPackParams{ID: id, KitchenID: m.KitchenID, PackChecklist: raw, SealedPhotoUploadID: in.SealedPhotoID, PackTempC: in.TempC}); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeErr(w, r, NewError(http.StatusConflict, "not_packable", "Kiriman ini sudah dijemput atau tidak bisa diubah lagi. Muat ulang halaman."))
			return
		}
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"checklist": cl})
}

// POST /kitchen/shipments/{id}/ready {ready} — wajib checklist lengkap + foto paket tersegel + produksi selesai.
func (s *Server) kitchenShipmentReadyV2(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in struct {
		Ready bool `json:"ready"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	cur, err := s.q.KitchenGetShipment(ctx, store.KitchenGetShipmentParams{ID: id, KitchenID: m.KitchenID})
	if err != nil {
		writeErr(w, r, noRows404(err))
		return
	}
	if in.Ready {
		var cl map[string]bool
		_ = json.Unmarshal(cur.PackChecklist, &cl)
		for _, k := range packChecks {
			if !cl[k] {
				writeErr(w, r, NewError(http.StatusUnprocessableEntity, "checklist_incomplete", "Lengkapi checklist kemas dan unggah foto paket tersegel dulu."))
				return
			}
		}
		if cur.SealedPhotoUploadID == nil {
			writeErr(w, r, NewError(http.StatusUnprocessableEntity, "checklist_incomplete", "Unggah foto paket tersegel dulu."))
			return
		}
		if cur.KitchenIssue != nil && cur.KitchenIssueResolvedAt == nil {
			writeErr(w, r, NewError(http.StatusConflict, "issue_open", "Kiriman ini sedang ada kendala. Tunggu kabar dari admin."))
			return
		}
	}
	res, err := s.q.SetShipmentKitchenReady(ctx, store.SetShipmentKitchenReadyParams{ID: id, KitchenID: m.KitchenID, Ready: in.Ready})
	if errors.Is(err, pgx.ErrNoRows) {
		writeErr(w, r, NewError(http.StatusConflict, "not_ready_state", "Kiriman ini sudah dijemput, masih diproduksi, atau tidak bisa diubah lagi. Muat ulang halaman."))
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	msg, typ := fmt.Sprintf("Dapur menandai kiriman %d siap dijemput", res.Seq), "dapur_siap"
	if !in.Ready {
		msg, typ = fmt.Sprintf("Dapur membatalkan tanda siap dijemput kiriman %d", res.Seq), "dapur_belum_siap"
	}
	_ = s.q.AddOrderEventKitchen(ctx, store.AddOrderEventKitchenParams{OrderID: res.OrderID, ShipmentID: &id, Type: typ, Message: msg + " (" + m.Name + ")"})
	ok(w, map[string]any{"kitchen_ready_at": res.KitchenReadyAt})
}

// POST /kitchen/shipments/{id}/production {status: diproduksi|selesai|menunggu}
func (s *Server) kitchenShipmentProduction(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in struct {
		Status string `json:"status"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	label := map[string]string{"menunggu": "menunggu produksi", "diproduksi": "sedang diproduksi", "selesai": "selesai diproduksi"}[in.Status]
	if label == "" {
		writeErr(w, r, Validation(map[string]string{"status": "Status produksi tidak dikenal."}))
		return
	}
	res, err := s.q.SetShipmentProduction(ctx, store.SetShipmentProductionParams{ID: id, KitchenID: m.KitchenID, ProductionStatus: &in.Status})
	if errors.Is(err, pgx.ErrNoRows) {
		writeErr(w, r, NewError(http.StatusConflict, "not_preorder", "Kiriman ini bukan pre-order atau sudah dijemput. Muat ulang halaman."))
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	_ = s.q.AddOrderEventKitchen(ctx, store.AddOrderEventKitchenParams{OrderID: res.OrderID, ShipmentID: &id, Type: "dapur_produksi",
		Message: fmt.Sprintf("Pre-order kiriman %d %s (%s)", res.Seq, label, m.Name)})
	ok(w, map[string]any{"production_status": in.Status})
}

// POST /kitchen/shipments/{id}/issue {issue} — "Ada kendala": tercatat dan tampil di admin.
func (s *Server) kitchenShipmentIssue(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in struct {
		Issue string `json:"issue"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	issue := strings.TrimSpace(in.Issue)
	if n := utf8.RuneCountInString(issue); n < 5 || n > 500 {
		writeErr(w, r, Validation(map[string]string{"issue": "Ceritakan kendalanya (5–500 karakter), mis. produk kurang 1 pak."}))
		return
	}
	res, err := s.q.ReportShipmentIssue(ctx, store.ReportShipmentIssueParams{ID: id, KitchenID: m.KitchenID, Issue: &issue})
	if errors.Is(err, pgx.ErrNoRows) {
		writeErr(w, r, NewError(http.StatusConflict, "not_open", "Kiriman ini sudah dijemput. Hubungi admin lewat WhatsApp."))
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	_ = s.q.AddOrderEventKitchen(ctx, store.AddOrderEventKitchenParams{OrderID: res.OrderID, ShipmentID: &id, Type: "dapur_kendala",
		Message: fmt.Sprintf("Dapur melaporkan kendala kiriman %d: %s (%s)", res.Seq, issue, m.Name)})
	ok(w, map[string]any{"ok": true})
}

/* ---------- Produk & stok ---------- */

// GET /kitchen/products/activity — Riwayat perubahan + batas stok menipis.
func (s *Server) kitchenProductActivity(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	rows, err := s.q.ListKitchenActivity(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	k, err := s.q.KitchenNotifyTarget(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"items": rows, "low_stock_threshold": k.LowStockThreshold})
}

// PATCH /kitchen/products/{id}/stock {stock} — langsung berlaku, tercatat di Riwayat perubahan.
func (s *Server) kitchenProductStockV2(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in struct {
		Stock int32 `json:"stock"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if in.Stock < 0 || in.Stock > 100000 {
		writeErr(w, r, Validation(map[string]string{"stock": "Stok 0–100.000."}))
		return
	}
	var res store.SetKitchenProductStockRow
	err = s.shop().Tx(ctx, func(q *store.Queries) error {
		cur, err := q.KitchenGetProduct(ctx, store.KitchenGetProductParams{ID: id, KitchenID: m.KitchenID})
		if err != nil {
			return noRows404(err)
		}
		res, err = q.SetKitchenProductStock(ctx, store.SetKitchenProductStockParams{ID: id, KitchenID: m.KitchenID, Stock: in.Stock})
		if err != nil {
			return noRows404(err)
		}
		return service.StockChanged(ctx, q, id, m.KitchenID, cur.Name, cur.Stock, in.Stock, "dapur", m.Name, "")
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"version": res.Version, "stock": res.Stock, "saved_at": time.Now()})
}

// PATCH /kitchen/products/{id}/preorder {enabled, days, weekly_quota, max_per_order} — langsung berlaku.
func (s *Server) kitchenProductPreorder(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in preorderReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	fe := map[string]string{}
	validatePreorder(&in, fe)
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	var res store.SetKitchenProductPreorderRow
	err = s.shop().Tx(ctx, func(q *store.Queries) error {
		cur, err := q.KitchenGetProduct(ctx, store.KitchenGetProductParams{ID: id, KitchenID: m.KitchenID})
		if err != nil {
			return noRows404(err)
		}
		res, err = q.SetKitchenProductPreorder(ctx, store.SetKitchenProductPreorderParams{ID: id, KitchenID: m.KitchenID, PreorderEnabled: in.Enabled,
			PreorderDays: in.Days, PreorderWeeklyQuota: in.WeeklyQuota, PreorderMaxPerOrder: in.MaxPerOrder})
		if err != nil {
			return noRows404(err)
		}
		var msg string
		switch {
		case in.Enabled && !cur.PreorderEnabled:
			msg = fmt.Sprintf("%s: pre-order aktif (%d hari)", cur.Name, in.Days)
		case !in.Enabled && cur.PreorderEnabled:
			msg = cur.Name + ": pre-order dimatikan"
		case in.Enabled:
			msg = fmt.Sprintf("%s: pengaturan pre-order diubah (%d hari)", cur.Name, in.Days)
		default:
			return nil
		}
		pid := id
		return q.AddKitchenActivity(ctx, store.AddKitchenActivityParams{KitchenID: m.KitchenID, ProductID: &pid, ActorType: "dapur", ActorName: m.Name, Message: msg})
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"preorder": res, "saved_at": time.Now()})
}

/* ---------- Pencairan & laporan ---------- */

// GET /kitchen/finance
func (s *Server) kitchenFinance(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	bal, err := s.q.KitchenBalance(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ledger, err := s.q.KitchenLedger(ctx, store.KitchenLedgerParams{KitchenID: m.KitchenID, Lim: 20})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	reqs, err := s.q.KitchenPayoutRequests(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	today := time.Now().In(domain.WIB)
	from := time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, domain.WIB).AddDate(0, 0, -6)
	sold, err := s.q.KitchenDailySold(ctx, store.KitchenDailySoldParams{KitchenID: m.KitchenID, FromDay: from})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	byDay := map[string]int32{}
	for _, d := range sold {
		byDay[d.Day.Format("2006-01-02")] = d.Qty
	}
	type day struct {
		Date string `json:"date"`
		Qty  int32  `json:"qty"`
	}
	days := make([]day, 7)
	for i := range days {
		d := from.AddDate(0, 0, i).Format("2006-01-02")
		days[i] = day{Date: d, Qty: byDay[d]}
	}
	top, err := s.q.KitchenTopProducts(ctx, store.KitchenTopProductsParams{KitchenID: m.KitchenID, FromDay: from})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	for i := range top {
		top[i].Image = s.img(top[i].Image)
	}
	k, err := s.q.KitchenPortalInfo(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{
		"balance": toBalance(bal), "ledger": ledger, "requests": reqs, "daily": days, "top": top,
		"bank": map[string]any{"bank": k.PayoutBank, "account_no": maskAccount(k.PayoutAccountNo), "account_name": k.PayoutAccountName},
	})
}

// GET /kitchen/finance/ledger.csv — mutasi saldo (maks. 2.000 baris).
func (s *Server) kitchenLedgerCSV(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	rows, err := s.q.KitchenLedger(ctx, store.KitchenLedgerParams{KitchenID: m.KitchenID, Lim: 2000})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="mutasi-saldo-%s.csv"`, time.Now().In(domain.WIB).Format("2006-01-02")))
	_, _ = w.Write([]byte("\xEF\xBB\xBF"))
	cw := csv.NewWriter(w)
	cw.Comma = ';' // sama dengan CSV admin (Excel lokal Indonesia)
	_ = cw.Write([]string{"Tanggal", "Referensi", "Keterangan", "Nominal (harga distributor)", "Lengkap"})
	for _, x := range rows {
		at := ""
		if x.At != nil {
			at = x.At.In(domain.WIB).Format("2006-01-02 15:04")
		}
		complete := "ya"
		if !x.Complete {
			complete = "ada item tanpa harga distributor"
		}
		_ = cw.Write([]string{at, csvSafe(x.Ref), csvSafe(x.Description), strconv.FormatInt(x.Amount, 10), complete})
	}
	cw.Flush()
}

// csvSafe: cegah formula injection di spreadsheet.
func csvSafe(v string) string {
	if v != "" && strings.ContainsAny(v[:1], "=+-@\t\r") {
		return "'" + v
	}
	return v
}

// POST /kitchen/payout-requests — ajukan seluruh saldo bisa dicairkan (min. Rp100.000, satu pengajuan aktif).
func (s *Server) kitchenRequestPayout(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	var created store.CreatePayoutRequestRow
	err := s.shop().Tx(ctx, func(q *store.Queries) error {
		// Kunci baris dapur supaya dua klik bersamaan tidak membuat dua pengajuan.
		k, err := q.LockKitchen(ctx, m.KitchenID)
		if err != nil {
			return err
		}
		if k.PayoutBank == nil || k.PayoutAccountNo == nil || k.PayoutAccountName == nil {
			return NewError(http.StatusUnprocessableEntity, "no_account", "Rekening pencairan belum diisi admin. Chat admin Frosmart dulu.")
		}
		bal, err := q.KitchenBalance(ctx, m.KitchenID)
		if err != nil {
			return err
		}
		v := toBalance(bal)
		if v.Processing > 0 {
			return NewError(http.StatusConflict, "active_request", "Masih ada pengajuan yang sedang diproses. Tunggu sampai dibayar admin.")
		}
		if v.Available < PayoutMinAmount {
			return NewError(http.StatusUnprocessableEntity, "below_min", "Saldo bisa dicairkan minimal "+domain.Rupiah(PayoutMinAmount)+".")
		}
		snap, _ := json.Marshal(map[string]string{"bank": *k.PayoutBank, "account_no": *k.PayoutAccountNo, "account_name": *k.PayoutAccountName})
		created, err = q.CreatePayoutRequest(ctx, store.CreatePayoutRequestParams{KitchenID: m.KitchenID, Amount: v.Available, BankSnapshot: snap, RequestedBy: &m.ID})
		return err
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

// GET /kitchen/payout-requests/{id}/proof — bukti transfer (presigned, singkat).
func (s *Server) kitchenPayoutProof(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	u, err := s.q.KitchenPayoutProof(ctx, store.KitchenPayoutProofParams{ID: id, KitchenID: m.KitchenID})
	if err != nil {
		writeErr(w, r, noRows404(err))
		return
	}
	url, err := s.storage.PresignGet(ctx, u.Bucket, u.ObjectKey, 5*time.Minute)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"url": url})
}

/* ---------- Komplain & ulasan ---------- */

// GET /kitchen/complaints — komplain tentang kiriman dapur ini + ulasan tayang.
func (s *Server) kitchenComplaints(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	rows, err := s.q.KitchenComplaints(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	revs, err := s.q.KitchenReviews(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	dash, err := s.q.KitchenDashboard(ctx, m.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"complaints": rows, "reviews": revs, "rating_avg": dash.RatingAvg, "rating_count": dash.RatingCount})
}

// GET /kitchen/complaints/{id}
func (s *Server) kitchenComplaint(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	c, err := s.q.KitchenComplaint(ctx, store.KitchenComplaintParams{ID: id, KitchenID: m.KitchenID})
	if err != nil {
		writeErr(w, r, noRows404(err))
		return
	}
	photos, err := s.q.ListComplaintPhotos(ctx, c.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	buyer := make([]string, 0, len(photos))
	for _, p := range photos {
		if u, err := s.storage.PresignGet(ctx, p.Bucket, p.ObjectKey, 15*time.Minute); err == nil {
			buyer = append(buyer, u)
		}
	}
	resp := make([]string, 0, len(c.KitchenResponsePhotoIds))
	if rows, err := s.q.UploadImageKeys(ctx, c.KitchenResponsePhotoIds); err == nil {
		for _, x := range rows {
			if u := s.privURL(ctx, x.Image); u != "" {
				resp = append(resp, u)
			}
		}
	}
	sealed := ""
	if c.SealedPhoto != "" {
		sealed = s.privURL(ctx, c.SealedPhoto)
	}
	// Dapur tidak melihat data pribadi pembeli, nominal refund, maupun catatan internal admin.
	ok(w, map[string]any{
		"id": c.ID, "complaint_no": c.ComplaintNo, "category": c.Category, "message": c.Message, "status": c.Status,
		"created_at": c.CreatedAt, "order_no": c.OrderNo, "seq": c.Seq, "products": c.Products, "temp_reported_c": c.TempReportedC,
		"decision": c.Decision, "liable_party": c.LiableParty, "packed_at": c.PackedAt, "kitchen_ready_at": c.KitchenReadyAt,
		"sealed_photo_url": sealed, "buyer_photos": buyer,
		"kitchen_request": c.KitchenRequest, "kitchen_requested_at": c.KitchenRequestedAt, "kitchen_due_at": c.KitchenDueAt,
		"kitchen_response": c.KitchenResponse, "kitchen_responded_at": c.KitchenRespondedAt, "kitchen_response_photos": resp,
	})
}

// POST /kitchen/complaints/{id}/response {response, photo_upload_ids} — hanya dibaca admin.
func (s *Server) kitchenRespondComplaint(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m := kmember(r)
	id, err := pathUUID(r, "id")
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var in struct {
		Response string      `json:"response"`
		PhotoIDs []uuid.UUID `json:"photo_upload_ids"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	resp := strings.TrimSpace(in.Response)
	fe := map[string]string{}
	if n := utf8.RuneCountInString(resp); n < 10 || n > 2000 {
		fe["response"] = "Tulis kronologi dari dapur (10–2.000 karakter)."
	}
	if len(in.PhotoIDs) > 3 {
		fe["photos"] = "Maksimal 3 foto."
	}
	for _, pid := range in.PhotoIDs {
		up, err := s.q.GetUpload(ctx, pid)
		if err != nil || up.Purpose != "kitchen_response_photo" || up.Status != "confirmed" || up.OwnerType != "kitchen" || up.OwnerID == nil || *up.OwnerID != m.ID {
			fe["photos"] = "Foto belum selesai terunggah. Unggah ulang."
			break
		}
	}
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	if in.PhotoIDs == nil {
		in.PhotoIDs = []uuid.UUID{}
	}
	res, err := s.q.KitchenRespondComplaint(ctx, store.KitchenRespondComplaintParams{ID: id, KitchenID: m.KitchenID, KitchenResponse: &resp, PhotoIds: in.PhotoIDs, MemberID: &m.ID})
	if errors.Is(err, pgx.ErrNoRows) {
		writeErr(w, r, NewError(http.StatusConflict, "closed", "Komplain ini sudah diputuskan admin."))
		return
	} else if err != nil {
		writeErr(w, r, err)
		return
	}
	_ = s.q.AddOrderEventKitchen(ctx, store.AddOrderEventKitchenParams{OrderID: res.OrderID, Type: "dapur_kronologi",
		Message: fmt.Sprintf("Dapur mengirim tanggapan untuk komplain %s (%s)", res.ComplaintNo, m.Name)})
	ok(w, map[string]any{"ok": true})
}

/* ---------- Keamanan akun ---------- */

// POST /kitchen/auth/logout-all — cabut semua sesi akun ini.
func (s *Server) kitchenLogoutAll(w http.ResponseWriter, r *http.Request) {
	m := kmember(r)
	if err := s.idp.RevokeAll(r.Context(), m.AuthUserID.String()); err != nil {
		writeErr(w, r, err)
		return
	}
	s.clearKitchenCookies(w)
	ok(w, map[string]any{"ok": true})
}

// uaLabel: "Chrome Android", "Safari iPhone", … untuk Keamanan akun.
func uaLabel(ua string) string {
	l := strings.ToLower(ua)
	browser := "Browser"
	switch {
	case strings.Contains(l, "edg/"):
		browser = "Edge"
	case strings.Contains(l, "samsungbrowser"):
		browser = "Samsung Internet"
	case strings.Contains(l, "firefox"), strings.Contains(l, "fxios"):
		browser = "Firefox"
	case strings.Contains(l, "chrome"), strings.Contains(l, "crios"):
		browser = "Chrome"
	case strings.Contains(l, "safari"):
		browser = "Safari"
	}
	device := ""
	switch {
	case strings.Contains(l, "android"):
		device = "Android"
	case strings.Contains(l, "iphone"):
		device = "iPhone"
	case strings.Contains(l, "ipad"):
		device = "iPad"
	case strings.Contains(l, "windows"):
		device = "Windows"
	case strings.Contains(l, "mac os"):
		device = "Mac"
	case strings.Contains(l, "linux"):
		device = "Linux"
	}
	return strings.TrimSpace(browser + " " + device)
}
