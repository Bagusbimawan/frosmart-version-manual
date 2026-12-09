package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

var nonSlug = regexp.MustCompile(`[^a-z0-9]+`)

func slugify(s string) string {
	return strings.Trim(nonSlug.ReplaceAllString(strings.ToLower(s), "-"), "-")
}

func strPtr(s string) *string {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	return &s
}

func (s *Server) logAct(r *http.Request, action, entity, id string, after any) {
	_ = service.RecordActivity(r.Context(), s.q, service.ActivityEntry{AdminID: adminOf(r).ID, Action: action, Entity: entity, EntityID: id, After: after, IP: clientIP(r)})
}

/* ---------- Produk ---------- */

// GET /admin/products?q=&kitchen=
func (s *Server) adminProducts(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var kitchen *uuid.UUID
	if k, err := uuid.Parse(r.URL.Query().Get("kitchen")); err == nil {
		kitchen = &k
	}
	rows, err := s.q.AdminListProducts(ctx, store.AdminListProductsParams{Q: strings.TrimSpace(r.URL.Query().Get("q")), KitchenID: kitchen, WithArchive: r.URL.Query().Get("arsip") == "1"})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type item struct {
		store.AdminListProductsRow
		Image string `json:"image"`
	}
	items := make([]item, len(rows))
	for i, p := range rows {
		items[i] = item{AdminListProductsRow: p, Image: s.img(p.Image)}
	}
	cats, err := s.q.ListCategoriesAdmin(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ks, err := s.q.ListKitchenOptions(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"items": items, "categories": cats, "kitchens": ks})
}

// GET /admin/products/{id}
func (s *Server) adminProduct(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	p, err := s.q.AdminGetProduct(r.Context(), id)
	if err != nil {
		writeErr(w, r, orNotFound(err))
		return
	}
	imgs, err := s.q.AdminProductImages(r.Context(), id)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type img struct {
		UploadID uuid.UUID `json:"upload_id"`
		URL      string    `json:"url"`
	}
	out := make([]img, len(imgs))
	for i, im := range imgs {
		out[i] = img{UploadID: im.UploadID, URL: s.img(im.Image)}
	}
	ok(w, map[string]any{"product": p, "images": out})
}

type productReq struct {
	Version      int32     `json:"version"`
	KitchenID    uuid.UUID `json:"kitchen_id"`
	CategoryID   int64     `json:"category_id"`
	Name         string    `json:"name"`
	Description  string    `json:"description"`
	Ingredients  string    `json:"ingredients"`
	CookingGuide string    `json:"cooking_guide"`
	StorageGuide string    `json:"storage_guide"`
	Price        int64     `json:"price"`
	// Harga beli Frosmart dari dapur (kerja sama harga distributor). Tidak pernah dikirim ke pembeli.
	DistributorPrice *int64      `json:"distributor_price"`
	Stock            int32       `json:"stock"`
	MaxPerOrder      int32       `json:"max_per_order"`
	NetWeight        string      `json:"net_weight"`
	Contents         string      `json:"contents"`
	ShipWeightGrams  int32       `json:"ship_weight_grams"`
	StorageTemp      string      `json:"storage_temp"`
	ShelfLife        string      `json:"shelf_life"`
	BoxSize          string      `json:"box_size"`
	PirtNo           string      `json:"pirt_no"`
	HalalNo          string      `json:"halal_no"`
	Status           string      `json:"status"`
	ImageUploadIDs   []uuid.UUID `json:"image_upload_ids"`
	// Minimal pesan per pesanan. 0 = pakai nilai produk saat ini (baru: 1).
	MinOrder int32 `json:"min_order"`
	// Pengaturan pre-order (docs/flow.md §8a). nil = pakai pengaturan produk saat ini (baru: mati).
	Preorder *preorderReq `json:"preorder,omitempty"`
}

type preorderReq struct {
	Enabled     bool   `json:"enabled"`
	Days        int16  `json:"days"`
	WeeklyQuota *int32 `json:"weekly_quota"`
	MaxPerOrder int32  `json:"max_per_order"`
}

// validatePreorder: lama produksi 1–14 hari, kuota per minggu opsional, maks. per pesanan 1–99.
func validatePreorder(p *preorderReq, fe map[string]string) {
	if p == nil {
		return
	}
	if p.Days < 1 || p.Days > 14 {
		fe["preorder.days"] = "Lama produksi 1–14 hari."
	}
	if p.WeeklyQuota != nil && *p.WeeklyQuota <= 0 {
		p.WeeklyQuota = nil
	}
	if q := p.WeeklyQuota; q != nil && *q > 10000 {
		fe["preorder.weekly_quota"] = "Kuota per minggu maksimal 10.000."
	}
	if p.MaxPerOrder < 1 || p.MaxPerOrder > 99 {
		fe["preorder.max_per_order"] = "Maks. pre-order per pesanan 1–99."
	}
}

func validateProduct(in *productReq) map[string]string {
	fe := map[string]string{}
	in.Name = strings.TrimSpace(in.Name)
	if n := utf8.RuneCountInString(in.Name); n < 3 || n > 60 {
		fe["name"] = "Nama produk 3–60 karakter."
	}
	if in.KitchenID == uuid.Nil {
		fe["kitchen_id"] = "Pilih dapur mitra."
	}
	if in.CategoryID == 0 {
		fe["category_id"] = "Pilih kategori."
	}
	if in.Price < 5000 || in.Price > 10_000_000 {
		fe["price"] = "Harga wajib diisi dan minimal Rp5.000."
	}
	if in.DistributorPrice != nil && *in.DistributorPrice <= 0 {
		in.DistributorPrice = nil
	}
	if d := in.DistributorPrice; d != nil && *d > in.Price {
		fe["distributor_price"] = "Harga distributor tidak boleh melebihi harga jual."
	}
	if in.Stock < 0 || in.Stock > 100000 {
		fe["stock"] = "Stok tidak valid."
	}
	if in.MaxPerOrder < 1 || in.MaxPerOrder > 99 {
		fe["max_per_order"] = "Maks. per pesanan 1–99."
	}
	if in.MinOrder < 0 || in.MinOrder > 99 || (in.MinOrder > in.MaxPerOrder && in.MaxPerOrder > 0) {
		fe["min_order"] = "Minimal pesan 1–99 dan tidak melebihi maks. per pesanan."
	}
	validatePreorder(in.Preorder, fe)
	if in.ShipWeightGrams < 50 || in.ShipWeightGrams > 30000 {
		fe["ship_weight_grams"] = "Isi berat kirim dengan kemasan (mis. 0,6 kg)."
	}
	if in.BoxSize == "" {
		in.BoxSize = "kecil"
	}
	if !contains([]string{"kecil", "sedang", "besar"}, in.BoxSize) {
		fe["box_size"] = "Pilih ukuran box."
	}
	if !contains([]string{"draf", "tayang", "arsip"}, in.Status) {
		fe["status"] = "Status tidak dikenal."
	}
	if len(in.ImageUploadIDs) > 5 {
		fe["images"] = "Maksimal 5 foto."
	}
	// Syarat tayang: foto, PIRT (produk olahan rumahan), deskripsi.
	if in.Status == "tayang" {
		if len(in.ImageUploadIDs) == 0 {
			fe["images"] = "Minimal 1 foto sebelum ditayangkan."
		}
		if in.DistributorPrice == nil {
			fe["distributor_price"] = "Isi harga distributor sebelum produk ditayangkan."
		}
		if strings.TrimSpace(in.PirtNo) == "" {
			fe["pirt_no"] = "Nomor PIRT wajib untuk produk olahan rumahan."
		}
		if utf8.RuneCountInString(strings.TrimSpace(in.Description)) < 20 {
			fe["description"] = "Tulis deskripsi minimal 20 karakter."
		}
	}
	return fe
}

// POST /admin/products · PUT /admin/products/{id}
func (s *Server) adminSaveProduct(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in productReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if fe := validateProduct(&in); len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	var id uuid.UUID
	isNew := chi.URLParam(r, "id") == ""
	if !isNew {
		var err error
		if id, err = uuid.Parse(chi.URLParam(r, "id")); err != nil {
			writeErr(w, r, ErrNotFound)
			return
		}
	}
	id, version, slug, err := s.saveProduct(ctx, id, in, false)
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	s.logAct(r, map[bool]string{true: "product.create", false: "product.update"}[isNew], "product", id.String(), map[string]any{"name": in.Name, "status": in.Status, "price": in.Price, "stock": in.Stock})
	ok(w, map[string]any{"id": id, "version": version, "slug": slug})
}

// saveProduct membuat (id == uuid.Nil) atau memperbarui produk beserta fotonya dalam satu transaksi.
// Dipakai form admin dan persetujuan pengajuan dari dapur. keepStock: stok tidak ditimpa (stok dikelola langsung oleh dapur & pesanan).
func (s *Server) saveProduct(ctx context.Context, id uuid.UUID, in productReq, keepStock bool) (uuid.UUID, int32, string, error) {
	isNew := id == uuid.Nil
	slug := slugify(in.Name)
	if taken, _ := s.q.SlugTaken(ctx, store.SlugTakenParams{Slug: slug, ID: id}); taken {
		slug = fmt.Sprintf("%s-%s", slug, uuid.NewString()[:4])
	}
	if in.StorageTemp == "" {
		in.StorageTemp = "−18 °C"
	}
	pirt, halal := strPtr(in.PirtNo), strPtr(in.HalalNo)
	var version int32
	err := s.shop().Tx(ctx, func(q *store.Queries) error {
		// Minimal pesan & pre-order yang tidak dikirim form memakai nilai produk saat ini.
		pre := preorderReq{Days: 2, MaxPerOrder: 10}
		if !isNew {
			cur, err := q.AdminGetProduct(ctx, id)
			if err != nil {
				return err
			}
			pre = preorderReq{Enabled: cur.PreorderEnabled, Days: cur.PreorderDays, WeeklyQuota: cur.PreorderWeeklyQuota, MaxPerOrder: cur.PreorderMaxPerOrder}
			if in.MinOrder == 0 {
				in.MinOrder = cur.MinOrder
			}
		}
		if in.Preorder != nil {
			pre = *in.Preorder
		}
		if in.MinOrder == 0 {
			in.MinOrder = 1
		}
		if isNew {
			row, err := q.CreateProduct(ctx, store.CreateProductParams{KitchenID: in.KitchenID, CategoryID: in.CategoryID, Name: in.Name, Slug: slug,
				Description: in.Description, Ingredients: in.Ingredients, CookingGuide: in.CookingGuide, StorageGuide: in.StorageGuide, Price: in.Price, DistributorPrice: in.DistributorPrice,
				Stock: in.Stock, MaxPerOrder: in.MaxPerOrder, NetWeight: in.NetWeight, Contents: in.Contents, ShipWeightGrams: in.ShipWeightGrams,
				StorageTemp: in.StorageTemp, ShelfLife: in.ShelfLife, BoxSize: in.BoxSize, HalalCertified: halal != nil, PirtNo: pirt, HalalNo: halal, Status: in.Status,
				MinOrder: in.MinOrder, PreorderEnabled: pre.Enabled, PreorderDays: pre.Days, PreorderWeeklyQuota: pre.WeeklyQuota, PreorderMaxPerOrder: pre.MaxPerOrder})
			if err != nil {
				return err
			}
			id, version = row.ID, row.Version
		} else {
			if keepStock {
				cur, err := q.AdminGetProduct(ctx, id)
				if err != nil {
					return err
				}
				in.Stock = cur.Stock
			}
			v, err := q.UpdateProduct(ctx, store.UpdateProductParams{ID: id, Version: in.Version, KitchenID: in.KitchenID, CategoryID: in.CategoryID, Name: in.Name, Slug: slug,
				Description: in.Description, Ingredients: in.Ingredients, CookingGuide: in.CookingGuide, StorageGuide: in.StorageGuide, Price: in.Price, DistributorPrice: in.DistributorPrice,
				Stock: in.Stock, MaxPerOrder: in.MaxPerOrder, NetWeight: in.NetWeight, Contents: in.Contents, ShipWeightGrams: in.ShipWeightGrams,
				StorageTemp: in.StorageTemp, ShelfLife: in.ShelfLife, BoxSize: in.BoxSize, HalalCertified: halal != nil, PirtNo: pirt, HalalNo: halal, Status: in.Status,
				MinOrder: in.MinOrder, PreorderEnabled: pre.Enabled, PreorderDays: pre.Days, PreorderWeeklyQuota: pre.WeeklyQuota, PreorderMaxPerOrder: pre.MaxPerOrder})
			if isNoRowsErr(err) {
				return NewError(http.StatusConflict, "edit_conflict", "Produk ini baru saja diubah admin lain. Muat ulang untuk melihat versi terbaru.")
			} else if err != nil {
				return err
			}
			version = v
		}
		if err := q.DeleteProductImages(ctx, id); err != nil {
			return err
		}
		for i, up := range in.ImageUploadIDs {
			u, err := q.GetUpload(ctx, up)
			if err != nil || u.Purpose != "product_image" || u.Status != "confirmed" {
				return Validation(map[string]string{"images": "Foto belum selesai terunggah. Unggah ulang."})
			}
			if err := q.AddProductImage(ctx, store.AddProductImageParams{ProductID: id, UploadID: up, SortOrder: int32(i)}); err != nil {
				return err
			}
		}
		return nil
	})
	return id, version, slug, err
}

type visibleReq struct {
	Visible bool `json:"visible"`
}

// PATCH /admin/products/{id}/visible — tombol "Tampil" di daftar produk.
func (s *Server) adminProductVisible(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in visibleReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	p, err := s.q.AdminGetProduct(ctx, id)
	if err != nil {
		writeErr(w, r, orNotFound(err))
		return
	}
	status := "draf"
	if in.Visible {
		status = "tayang"
		imgs, _ := s.q.AdminProductImages(ctx, id)
		if p.PirtNo == nil || len(imgs) == 0 {
			writeErr(w, r, NewError(http.StatusUnprocessableEntity, "incomplete", "Lengkapi foto dan nomor PIRT dulu sebelum menayangkan produk."))
			return
		}
	}
	v, err := s.q.SetProductStatus(ctx, store.SetProductStatusParams{ID: id, Status: status})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "product.visibility", "product", id.String(), map[string]any{"status": status})
	ok(w, map[string]any{"status": status, "version": v})
}

/* ---------- Dapur & pengajuan ---------- */

// GET /admin/kitchens
func (s *Server) adminKitchens(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	rows, err := s.q.AdminListKitchens(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	scheds, err := s.q.ListAllPickupSchedules(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type item struct {
		store.AdminListKitchensRow
		Pickup domain.PickupSummary `json:"pickup"`
	}
	items := make([]item, len(rows))
	for i, k := range rows {
		var days []int
		var times []string
		for _, sc := range scheds {
			if sc.KitchenID == k.ID {
				days, times = append(days, int(sc.Weekday)), append(times, sc.PickupAt)
			}
		}
		items[i] = item{AdminListKitchensRow: k, Pickup: domain.SummarizePickup(days, times)}
	}
	apps, err := s.q.ListApplications(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	cities, err := s.q.ListCitiesAdmin(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"items": items, "applications": apps, "cities": cities})
}

// GET /admin/kitchens/{id}
func (s *Server) adminKitchen(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	k, err := s.q.AdminGetKitchen(ctx, id)
	if err != nil {
		writeErr(w, r, orNotFound(err))
		return
	}
	sched, err := s.q.ListPickupSchedules(ctx, id)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	// Perubahan profil dari portal penjual yang menunggu dicek (cerita & foto sampul).
	var pending any
	if k.ProfileSubmittedAt != nil {
		pending = map[string]any{"story": k.PendingStory, "cover_url": s.kitchenCoverURL(r, k.PendingCoverUploadID), "submitted_at": k.ProfileSubmittedAt}
	}
	ok(w, map[string]any{"kitchen": k, "cover_url": s.kitchenCoverURL(r, k.CoverUploadID), "schedules": sched, "pending_profile": pending})
}

type kitchenReq struct {
	PicName           string `json:"pic_name"`
	PicPhone          string `json:"pic_phone"`
	PickupAddress     string `json:"pickup_address"`
	Status            string `json:"status"`
	PayoutBank        string `json:"payout_bank"`
	PayoutAccountNo   string `json:"payout_account_no"`
	PayoutAccountName string `json:"payout_account_name"`
	RevenueShareNote  string `json:"revenue_share_note"`
	PirtNo            string `json:"pirt_no"`
	HalalNo           string `json:"halal_no"`
	PickupDays        []int  `json:"pickup_days"`
	PickupTime        string `json:"pickup_time"`
}

var hhmmRe = regexp.MustCompile(`^([01]\d|2[0-3])[.:]([0-5]\d)$`)

// PUT /admin/kitchens/{id} — data dapur + jadwal jemput (hari & jam).
func (s *Server) adminUpdateKitchen(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in kitchenReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	fe := map[string]string{}
	phone, okP := domain.NormalizePhone(in.PicPhone)
	if !okP {
		fe["pic_phone"] = "Nomor WhatsApp PIC tidak valid."
	}
	if strings.TrimSpace(in.PicName) == "" {
		fe["pic_name"] = "Isi nama PIC."
	}
	if utf8.RuneCountInString(strings.TrimSpace(in.PickupAddress)) < 10 {
		fe["pickup_address"] = "Isi alamat pickup lengkap."
	}
	if !contains([]string{"uji_kirim", "aktif", "nonaktif"}, in.Status) {
		fe["status"] = "Pilih status dapur."
	}
	m := hhmmRe.FindStringSubmatch(strings.TrimSpace(in.PickupTime))
	if len(in.PickupDays) > 0 && m == nil {
		fe["pickup_time"] = "Tulis jam seperti 11.00."
	}
	for _, d := range in.PickupDays {
		if d < 1 || d > 7 {
			fe["pickup_days"] = "Hari jemput tidak valid."
		}
	}
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	err = s.shop().Tx(ctx, func(q *store.Queries) error {
		if err := q.UpdateKitchen(ctx, store.UpdateKitchenParams{ID: id, PicName: strings.TrimSpace(in.PicName), PicPhone: phone, PickupAddress: strings.TrimSpace(in.PickupAddress),
			Status: in.Status, PayoutBank: strPtr(in.PayoutBank), PayoutAccountNo: strPtr(in.PayoutAccountNo), PayoutAccountName: strPtr(in.PayoutAccountName),
			RevenueShareNote: strPtr(in.RevenueShareNote), PirtNo: strPtr(in.PirtNo), HalalNo: strPtr(in.HalalNo)}); err != nil {
			return err
		}
		for d := 1; d <= 7; d++ {
			if contains(intsToStr(in.PickupDays), strconv.Itoa(d)) {
				if err := q.UpsertPickupSchedule(ctx, store.UpsertPickupScheduleParams{KitchenID: id, Weekday: int16(d), Column3: m[1] + ":" + m[2]}); err != nil {
					return err
				}
			} else if err := q.DeletePickupSchedule(ctx, store.DeletePickupScheduleParams{KitchenID: id, Weekday: int16(d)}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "kitchen.update", "kitchen", id.String(), in)
	ok(w, map[string]any{"ok": true})
}

func intsToStr(xs []int) []string {
	out := make([]string, len(xs))
	for i, x := range xs {
		out[i] = strconv.Itoa(x)
	}
	return out
}

type newKitchenReq struct {
	Name          string `json:"name"`
	PicName       string `json:"pic_name"`
	PicPhone      string `json:"pic_phone"`
	CityID        int64  `json:"city_id"`
	Area          string `json:"area"`
	PickupAddress string `json:"pickup_address"`
}

// POST /admin/kitchens — dapur baru mulai berstatus "uji kirim".
func (s *Server) adminCreateKitchen(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in newKitchenReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	fe := map[string]string{}
	if utf8.RuneCountInString(strings.TrimSpace(in.Name)) < 3 {
		fe["name"] = "Isi nama dapur."
	}
	phone, okP := domain.NormalizePhone(in.PicPhone)
	if !okP {
		fe["pic_phone"] = "Nomor WhatsApp PIC tidak valid."
	}
	if strings.TrimSpace(in.PicName) == "" {
		fe["pic_name"] = "Isi nama PIC."
	}
	if in.CityID == 0 {
		fe["city_id"] = "Pilih kota."
	}
	if utf8.RuneCountInString(strings.TrimSpace(in.Area)) < 2 {
		fe["area"] = "Isi kecamatan/area dapur."
	}
	// Alamat pickup wajib: dipakai kurir mitra logistik berpendingin untuk menjemput.
	if utf8.RuneCountInString(strings.TrimSpace(in.PickupAddress)) < 10 {
		fe["pickup_address"] = "Isi alamat pickup lengkap (jalan, nomor, RT/RW)."
	}
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	slug := slugify(in.Name)
	if taken, _ := s.q.KitchenSlugTaken(ctx, slug); taken {
		slug += "-" + uuid.NewString()[:4]
	}
	id, err := s.q.CreateKitchen(ctx, store.CreateKitchenParams{Name: strings.TrimSpace(in.Name), Slug: slug, PicName: strings.TrimSpace(in.PicName), PicPhone: phone,
		CityID: in.CityID, PickupAddress: strings.TrimSpace(in.PickupAddress), Area: strings.TrimSpace(in.Area)})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "kitchen.create", "kitchen", id.String(), in)
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

var appStages = []string{"pengajuan", "dihubungi", "cek_dapur", "uji_kirim", "aktif"}

// ApplicationChecklist: 7 item onboarding (Admin-DapurDetail).
var ApplicationChecklist = [][2]string{
	{"hubungi", "Hubungi PIC lewat WhatsApp|Perkenalan & jelaskan alur manual"},
	{"cek_dapur", "Cek dapur (kunjungan / video call)|Kebersihan, freezer ≤ −18 °C, alur kemas"},
	{"katalog", "Foto produk & data katalog|Minimal 1 foto per produk, berat, isi, harga"},
	{"uji_kirim", "Uji kirim 1×|Kirim ke alamat tim, catat suhu tiba"},
	{"perjanjian", "Perjanjian kerja sama ditandatangani|Termasuk daftar harga distributor & jadwal pencairan"},
	{"rekening", "Rekening pencairan diisi|Atas nama pemilik dapur / usaha"},
	{"jadwal", "Jadwal jemput disepakati|Hari & jam jemput mingguan"},
}

var RejectApplicationReasons = []string{"Belum punya PIRT", "Lokasi di luar area jemput", "Kapasitas belum mencukupi", "Fasilitas freezer belum memadai", "Kategori produk sudah penuh", "Lainnya"}

// GET /admin/kitchen-applications/{id}
func (s *Server) adminApplication(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	a, err := s.q.GetApplication(ctx, id)
	if err != nil {
		writeErr(w, r, orNotFound(err))
		return
	}
	photos := []string{}
	if len(a.PhotoUploadIds) > 0 {
		if ups, err := s.q.GetUploadsByIDs(ctx, a.PhotoUploadIds); err == nil {
			for _, u := range ups {
				if url, err := s.storage.PresignGet(ctx, u.Bucket, u.ObjectKey, 15*time.Minute); err == nil {
					photos = append(photos, url)
				}
			}
		}
	}
	type ci struct {
		Key, Title, Hint string
	}
	checklist := make([]map[string]string, len(ApplicationChecklist))
	for i, c := range ApplicationChecklist {
		t, h, _ := strings.Cut(c[1], "|")
		checklist[i] = map[string]string{"key": c[0], "title": t, "hint": h}
	}
	firstName := strings.Split(a.OwnerName, " ")
	tpls := map[string]string{}
	if raw, err := s.q.GetSetting(ctx, "wa_templates"); err == nil {
		_ = json.Unmarshal(raw, &tpls)
	}
	ok(w, map[string]any{"application": a, "photos": photos, "phone_masked": domain.MaskPhone(a.Phone), "checklist_items": checklist,
		"reject_reasons": RejectApplicationReasons, "reject_template": domain.FillTemplate(tpls["pengajuan_ditolak"], map[string]string{"nama": strings.Join(firstName[:min(2, len(firstName))], " ")})})
}

type applicationReq struct {
	Stage     string          `json:"stage"`
	Checklist map[string]bool `json:"checklist"`
	Notes     string          `json:"notes"`
}

// PATCH /admin/kitchen-applications/{id} — tahap, checklist, catatan.
func (s *Server) adminUpdateApplication(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in applicationReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	a, err := s.q.GetApplication(ctx, id)
	if err != nil {
		writeErr(w, r, orNotFound(err))
		return
	}
	if a.Stage == "ditolak" || a.Stage == "aktif" {
		writeErr(w, r, NewError(http.StatusConflict, "closed", "Pengajuan ini sudah selesai diproses."))
		return
	}
	if in.Stage == "" {
		in.Stage = a.Stage
	}
	if !contains(appStages, in.Stage) {
		writeErr(w, r, Validation(map[string]string{"stage": "Tahap tidak dikenal."}))
		return
	}
	log := map[string]map[string]string{}
	_ = json.Unmarshal(a.StageLog, &log)
	if in.Stage != a.Stage {
		log[in.Stage] = map[string]string{"at": time.Now().UTC().Format(time.RFC3339), "by": adminOf(r).Name}
	}
	logRaw, _ := json.Marshal(log)
	ck, _ := json.Marshal(in.Checklist)
	kitchenID := a.KitchenID
	// Tahap "aktif": buat dapur dari data pengajuan (mulai sebagai uji kirim → aktif setelah disetujui).
	if in.Stage == "aktif" && kitchenID == nil {
		var cityID int64
		if cities, err := s.q.ListCitiesAdmin(ctx); err == nil {
			for _, c := range cities {
				if strings.EqualFold(c.Name, a.CityName) || strings.HasSuffix(strings.ToLower(c.Name), strings.ToLower(a.CityName)) {
					cityID = c.ID
				}
			}
		}
		if cityID == 0 {
			writeErr(w, r, NewError(http.StatusUnprocessableEntity, "city_unknown", "Kota pengajuan belum ada di area layanan. Tambahkan kotanya dulu di Ongkir, area & jadwal."))
			return
		}
		slug := slugify(a.KitchenName)
		if taken, _ := s.q.KitchenSlugTaken(ctx, slug); taken {
			slug += "-" + uuid.NewString()[:4]
		}
		kid, err := s.q.CreateKitchen(ctx, store.CreateKitchenParams{Name: a.KitchenName, Slug: slug, PicName: a.OwnerName, PicPhone: a.Phone, CityID: cityID, PickupAddress: a.Address, Area: a.Area})
		if err != nil {
			writeErr(w, r, err)
			return
		}
		kitchenID = &kid
	}
	if err := s.q.UpdateApplication(ctx, store.UpdateApplicationParams{ID: id, Stage: in.Stage, Checklist: ck, Notes: strings.TrimSpace(in.Notes), StageLog: logRaw,
		RejectedReason: a.RejectedReason, KitchenID: kitchenID}); err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "application.update", "kitchen_application", id.String(), map[string]any{"stage": in.Stage, "checklist": in.Checklist})
	ok(w, map[string]any{"ok": true, "kitchen_id": kitchenID})
}

type rejectAppReq struct {
	Reason  string `json:"reason"`
	Message string `json:"message"`
}

// POST /admin/kitchen-applications/{id}/reject — alasan wajib, pesan WA disiapkan (dibuka manual).
func (s *Server) adminRejectApplication(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in rejectAppReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if !contains(RejectApplicationReasons, in.Reason) {
		writeErr(w, r, Validation(map[string]string{"reason": "Pilih alasan penolakan."}))
		return
	}
	if strings.TrimSpace(in.Message) == "" {
		writeErr(w, r, Validation(map[string]string{"message": "Tulis pesan untuk PIC."}))
		return
	}
	a, err := s.q.GetApplication(ctx, id)
	if err != nil {
		writeErr(w, r, orNotFound(err))
		return
	}
	log := map[string]map[string]string{}
	_ = json.Unmarshal(a.StageLog, &log)
	log["ditolak"] = map[string]string{"at": time.Now().UTC().Format(time.RFC3339), "by": adminOf(r).Name}
	logRaw, _ := json.Marshal(log)
	if err := s.q.UpdateApplication(ctx, store.UpdateApplicationParams{ID: id, Stage: "ditolak", Checklist: a.Checklist, Notes: a.Notes, StageLog: logRaw, RejectedReason: &in.Reason, KitchenID: a.KitchenID}); err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "application.reject", "kitchen_application", id.String(), map[string]any{"reason": in.Reason})
	ok(w, map[string]any{"wa": service.WaDraft{TemplateKey: "pengajuan_ditolak", Phone: a.Phone, Text: strings.TrimSpace(in.Message), Entity: "kitchen_application", EntityID: id.String()}})
}

type publicApplicationReq struct {
	KitchenName  string   `json:"kitchen_name"`
	OwnerName    string   `json:"owner_name"`
	Phone        string   `json:"phone"`
	Area         string   `json:"area"`
	CityName     string   `json:"city_name"`
	Address      string   `json:"address"`
	Categories   []string `json:"categories"`
	Capacity     string   `json:"capacity"`
	Freezer      string   `json:"freezer"`
	PirtStatus   string   `json:"pirt_status"`
	HalalStatus  string   `json:"halal_status"`
	SellsOn      string   `json:"sells_on"`
	ProductCount int32    `json:"product_count"`
	Message      string   `json:"message"`
}

// POST /public/kitchen-applications — form kemitraan landing page (rate limited).
func (s *Server) publicApplication(w http.ResponseWriter, r *http.Request) {
	var in publicApplicationReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	fe := map[string]string{}
	phone, okP := domain.NormalizePhone(in.Phone)
	if !okP {
		fe["phone"] = "Nomor WhatsApp tidak valid."
	}
	for k, v := range map[string]string{"kitchen_name": in.KitchenName, "owner_name": in.OwnerName, "city_name": in.CityName, "area": in.Area} {
		if n := utf8.RuneCountInString(strings.TrimSpace(v)); n < 2 || n > 120 {
			fe[k] = "Wajib diisi."
		}
	}
	// Alamat dapur wajib: dipakai untuk survei dapur dan alamat jemput kurir.
	if n := utf8.RuneCountInString(strings.TrimSpace(in.Address)); n < 10 || n > 500 {
		fe["address"] = "Isi alamat dapur lengkap (jalan, nomor, RT/RW)."
	}
	if len(in.Categories) > 10 || utf8.RuneCountInString(in.Message) > 2000 {
		fe["message"] = "Isian terlalu panjang."
	}
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	if in.Categories == nil {
		in.Categories = []string{}
	}
	id, err := s.q.CreateApplication(r.Context(), store.CreateApplicationParams{KitchenName: strings.TrimSpace(in.KitchenName), OwnerName: strings.TrimSpace(in.OwnerName),
		Phone: phone, Area: strings.TrimSpace(in.Area), CityName: strings.TrimSpace(in.CityName), Address: strings.TrimSpace(in.Address), Categories: in.Categories,
		Capacity: in.Capacity, Freezer: in.Freezer, PirtStatus: in.PirtStatus, HalalStatus: in.HalalStatus, SellsOn: in.SellsOn, ProductCount: in.ProductCount,
		Message: strings.TrimSpace(in.Message), PhotoUploadIds: []uuid.UUID{}})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "message": "Terima kasih! Tim Frosmart menghubungi lewat WhatsApp dalam 2 hari kerja."})
}

/* ---------- Rekening & aturan pembayaran (Pemilik) ---------- */

func (s *Server) settingsMap(r *http.Request) map[string]json.RawMessage {
	out := map[string]json.RawMessage{}
	if rows, err := s.q.ListSettings(r.Context()); err == nil {
		for _, st := range rows {
			out[st.Key] = st.Value
		}
	}
	return out
}

// GET /admin/payment-settings
func (s *Server) adminPaymentSettings(w http.ResponseWriter, r *http.Request) {
	banks, err := s.q.ListBanksAll(r.Context())
	if err != nil {
		writeErr(w, r, err)
		return
	}
	st := s.settingsMap(r)
	ok(w, map[string]any{"banks": banks, "settings": map[string]json.RawMessage{
		"payment_deadline_hours": st["payment_deadline_hours"], "verification_hours": st["verification_hours"],
		"auto_complete_days": st["auto_complete_days"], "unique_code_enabled": st["unique_code_enabled"], "wa_templates": st["wa_templates"],
	}})
}

type paymentSettingsReq struct {
	DeadlineHours     int               `json:"payment_deadline_hours"`
	VerificationHours string            `json:"verification_hours"`
	AutoCompleteDays  int               `json:"auto_complete_days"`
	UniqueCode        bool              `json:"unique_code_enabled"`
	WaTemplates       map[string]string `json:"wa_templates"`
}

// PUT /admin/payment-settings
func (s *Server) adminSavePaymentSettings(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in paymentSettingsReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	fe := map[string]string{}
	if !contains([]string{"6", "12", "24"}, strconv.Itoa(in.DeadlineHours)) {
		fe["payment_deadline_hours"] = "Pilih 24, 12, atau 6 jam."
	}
	if in.AutoCompleteDays < 1 || in.AutoCompleteDays > 7 {
		fe["auto_complete_days"] = "Pilih 1–7 hari."
	}
	if strings.TrimSpace(in.VerificationHours) == "" {
		fe["verification_hours"] = "Isi jam verifikasi admin."
	}
	for k, v := range in.WaTemplates {
		if strings.TrimSpace(v) == "" || utf8.RuneCountInString(v) > 1000 {
			fe["wa_"+k] = "Template WA wajib diisi (maks. 1000 karakter)."
		}
	}
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	a := adminOf(r)
	put := func(k string, v any) error {
		raw, _ := json.Marshal(v)
		return s.q.UpsertSetting(ctx, store.UpsertSettingParams{Key: k, Value: raw, UpdatedBy: &a.ID})
	}
	tpls := map[string]string{}
	if raw, err := s.q.GetSetting(ctx, "wa_templates"); err == nil {
		_ = json.Unmarshal(raw, &tpls)
	}
	for k, v := range in.WaTemplates {
		tpls[k] = strings.TrimSpace(v)
	}
	for k, v := range map[string]any{"payment_deadline_hours": in.DeadlineHours, "verification_hours": strings.TrimSpace(in.VerificationHours),
		"auto_complete_days": in.AutoCompleteDays, "unique_code_enabled": in.UniqueCode, "wa_templates": tpls} {
		if err := put(k, v); err != nil {
			writeErr(w, r, err)
			return
		}
	}
	s.logAct(r, "settings.payment", "settings", "payment", in)
	ok(w, map[string]any{"ok": true})
}

type bankReq struct {
	Bank        string `json:"bank"`
	AccountNo   string `json:"account_no"`
	AccountName string `json:"account_name"`
	SortOrder   int32  `json:"sort_order"`
	Active      bool   `json:"active"`
}

// POST /admin/bank-accounts · PUT /admin/bank-accounts/{id}
func (s *Server) adminSaveBank(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in bankReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	in.Bank, in.AccountNo, in.AccountName = strings.TrimSpace(in.Bank), strings.TrimSpace(in.AccountNo), strings.TrimSpace(in.AccountName)
	fe := map[string]string{}
	if in.Bank == "" {
		fe["bank"] = "Isi nama bank."
	}
	if !regexp.MustCompile(`^[0-9 .-]{6,25}$`).MatchString(in.AccountNo) && !strings.HasPrefix(in.AccountNo, "[") {
		fe["account_no"] = "Nomor rekening hanya angka."
	}
	if in.AccountName == "" {
		fe["account_name"] = "Isi nama pemilik rekening (atas nama usaha Frosmart)."
	}
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	if idS := chi.URLParam(r, "id"); idS != "" {
		id, _ := strconv.ParseInt(idS, 10, 64)
		n, err := s.q.UpdateBank(ctx, store.UpdateBankParams{ID: id, Bank: in.Bank, AccountNo: in.AccountNo, AccountName: in.AccountName, SortOrder: in.SortOrder, Active: in.Active})
		if err != nil {
			writeErr(w, r, err)
			return
		}
		if n == 0 {
			writeErr(w, r, ErrNotFound)
			return
		}
		s.logAct(r, "bank_account.update", "bank_account", idS, map[string]any{"bank": in.Bank, "active": in.Active})
		ok(w, map[string]any{"id": id})
		return
	}
	id, err := s.q.CreateBank(ctx, store.CreateBankParams{Bank: in.Bank, AccountNo: in.AccountNo, AccountName: in.AccountName, SortOrder: in.SortOrder, Active: in.Active})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "bank_account.create", "bank_account", strconv.FormatInt(id, 10), map[string]any{"bank": in.Bank})
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

/* ---------- Ongkir, area, jadwal, permintaan produk (Pemilik) ---------- */

// GET /admin/shipping
func (s *Server) adminShipping(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	cities, err := s.q.ListCitiesAdmin(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	rates, err := s.q.ListRatesAll(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	kitchens, err := s.q.ListKitchenOptions(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	scheds, err := s.q.ListAllPickupSchedules(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	from := dayStartWIB(time.Now())
	hols, err := s.q.ListHolidaysAdmin(ctx, &from)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	reqs, err := s.q.ListProductRequestsGrouped(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	// Asal = kota tempat dapur berada.
	origins := []map[string]any{}
	seen := map[string]bool{}
	for _, k := range kitchens {
		if !seen[k.City] {
			seen[k.City] = true
			for _, c := range cities {
				if c.Name == k.City {
					origins = append(origins, map[string]any{"id": c.ID, "name": c.Name})
				}
			}
		}
	}
	st := s.settingsMap(r)
	ok(w, map[string]any{"cities": cities, "rates": rates, "origins": origins, "kitchens": kitchens, "schedules": scheds,
		"holidays": hols, "requests": reqs, "rules": st["shipping_rules"], "pickup_buffer_minutes": st["pickup_buffer_minutes"]})
}

type rateReq struct {
	OriginCityID    int64 `json:"origin_city_id"`
	DestCityID      int64 `json:"dest_city_id"`
	Price           int64 `json:"price"`
	CourierCostMin  int64 `json:"courier_cost_min"`
	CourierCostMax  int64 `json:"courier_cost_max"`
	DurationMinutes int32 `json:"duration_minutes"`
}

// PUT /admin/shipping/rates
func (s *Server) adminSaveRate(w http.ResponseWriter, r *http.Request) {
	var in rateReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if in.OriginCityID == 0 || in.DestCityID == 0 || in.Price < 0 || in.Price > 1_000_000 || in.DurationMinutes < 15 || in.DurationMinutes > 24*60 || in.CourierCostMin > in.CourierCostMax {
		writeErr(w, r, Validation(map[string]string{"price": "Periksa tarif, perkiraan biaya kurir, dan lama antar."}))
		return
	}
	if err := s.q.UpsertRate(r.Context(), store.UpsertRateParams{OriginCityID: in.OriginCityID, DestCityID: in.DestCityID, Price: in.Price,
		CourierCostMin: in.CourierCostMin, CourierCostMax: in.CourierCostMax, DurationMinutes: in.DurationMinutes}); err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "shipping.rate", "shipping_rate", fmt.Sprintf("%d-%d", in.OriginCityID, in.DestCityID), in)
	ok(w, map[string]any{"ok": true})
}

type cityReq struct {
	Name   string `json:"name"`
	Active *bool  `json:"active"`
	Reason string `json:"reason"`
}

// POST /admin/cities · PATCH /admin/cities/{id}
func (s *Server) adminSaveCity(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in cityReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if idS := chi.URLParam(r, "id"); idS != "" {
		id, _ := strconv.ParseInt(idS, 10, 64)
		active := in.Active != nil && *in.Active
		n, err := s.q.UpdateCity(ctx, store.UpdateCityParams{ID: id, Active: active, InactiveReason: strPtr(in.Reason)})
		if err != nil {
			writeErr(w, r, err)
			return
		}
		if n == 0 {
			writeErr(w, r, ErrNotFound)
			return
		}
		s.logAct(r, "city.update", "city", idS, in)
		ok(w, map[string]any{"ok": true})
		return
	}
	name := strings.TrimSpace(in.Name)
	if utf8.RuneCountInString(name) < 3 {
		writeErr(w, r, Validation(map[string]string{"name": "Isi nama kota/kabupaten."}))
		return
	}
	id, err := s.q.CreateCity(ctx, store.CreateCityParams{Name: name, Slug: slugify(name)})
	if err != nil {
		writeErr(w, r, NewError(http.StatusConflict, "exists", "Kota ini sudah ada di area layanan."))
		return
	}
	s.logAct(r, "city.create", "city", strconv.FormatInt(id, 10), in)
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

type rulesReq struct {
	Rules         domain.ShippingRules `json:"rules"`
	BufferMinutes int                  `json:"pickup_buffer_minutes"`
}

// PUT /admin/shipping/rules — aturan ongkir & jeda verifikasi → jemput.
func (s *Server) adminSaveShippingRules(w http.ResponseWriter, r *http.Request) {
	var in rulesReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	ru := in.Rules
	if ru.BaseWeightKg < 1 || ru.BaseWeightKg > 30 || ru.ExtraPerKg < 0 || ru.MaxDurationMinutes < 60 || ru.MaxDurationMinutes > 600 || ru.IceGelFew < 1 || ru.IceGelMany < ru.IceGelFew {
		writeErr(w, r, Validation(map[string]string{"rules": "Periksa lagi aturan ongkir."}))
		return
	}
	if in.BufferMinutes < 0 || in.BufferMinutes > 24*60 {
		writeErr(w, r, Validation(map[string]string{"pickup_buffer_minutes": "Jeda tidak valid."}))
		return
	}
	a := adminOf(r)
	for k, v := range map[string]any{"shipping_rules": ru, "pickup_buffer_minutes": in.BufferMinutes} {
		raw, _ := json.Marshal(v)
		if err := s.q.UpsertSetting(r.Context(), store.UpsertSettingParams{Key: k, Value: raw, UpdatedBy: &a.ID}); err != nil {
			writeErr(w, r, err)
			return
		}
	}
	s.logAct(r, "settings.shipping", "settings", "shipping_rules", in)
	ok(w, map[string]any{"ok": true})
}

type scheduleReq struct {
	KitchenID uuid.UUID `json:"kitchen_id"`
	Weekday   int16     `json:"weekday"`
	Time      string    `json:"time"` // kosong = libur
}

// PUT /admin/pickup-schedules — klik jam di tabel jadwal.
func (s *Server) adminSaveSchedule(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in scheduleReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if in.Weekday < 1 || in.Weekday > 7 {
		writeErr(w, r, Validation(map[string]string{"weekday": "Hari tidak valid."}))
		return
	}
	if strings.TrimSpace(in.Time) == "" {
		if err := s.q.DeletePickupSchedule(ctx, store.DeletePickupScheduleParams{KitchenID: in.KitchenID, Weekday: in.Weekday}); err != nil {
			writeErr(w, r, err)
			return
		}
	} else {
		m := hhmmRe.FindStringSubmatch(strings.TrimSpace(in.Time))
		if m == nil {
			writeErr(w, r, Validation(map[string]string{"time": "Tulis jam seperti 11.00."}))
			return
		}
		if err := s.q.UpsertPickupSchedule(ctx, store.UpsertPickupScheduleParams{KitchenID: in.KitchenID, Weekday: in.Weekday, Column3: m[1] + ":" + m[2]}); err != nil {
			writeErr(w, r, err)
			return
		}
	}
	s.logAct(r, "pickup_schedule.update", "kitchen", in.KitchenID.String(), in)
	ok(w, map[string]any{"ok": true})
}

type holidayReq struct {
	Day       string     `json:"day"`
	EndDay    string     `json:"end_day"`
	Note      string     `json:"note"`
	KitchenID *uuid.UUID `json:"kitchen_id"`
}

// POST /admin/holidays · DELETE /admin/holidays/{id}
func (s *Server) adminCreateHoliday(w http.ResponseWriter, r *http.Request) {
	var in holidayReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	day, err := time.Parse("2006-01-02", in.Day)
	if err != nil || strings.TrimSpace(in.Note) == "" {
		writeErr(w, r, Validation(map[string]string{"day": "Isi tanggal dan keterangan libur."}))
		return
	}
	var end *time.Time
	if in.EndDay != "" {
		e, err := time.Parse("2006-01-02", in.EndDay)
		if err != nil || e.Before(day) {
			writeErr(w, r, Validation(map[string]string{"end_day": "Tanggal selesai tidak valid."}))
			return
		}
		end = &e
	}
	id, err := s.q.CreateHoliday(r.Context(), store.CreateHolidayParams{Day: day, EndDay: end, Note: strings.TrimSpace(in.Note), KitchenID: in.KitchenID})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "holiday.create", "holiday", strconv.FormatInt(id, 10), in)
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

func (s *Server) adminDeleteHoliday(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	n, err := s.q.DeleteHoliday(r.Context(), id)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	if n == 0 {
		writeErr(w, r, ErrNotFound)
		return
	}
	s.logAct(r, "holiday.delete", "holiday", chi.URLParam(r, "id"), nil)
	ok(w, map[string]any{"ok": true})
}

type requestStatusReq struct {
	Keyword    string `json:"keyword"`
	Status     string `json:"status"` // diteruskan | tersedia | ditolak
	Kitchens   int32  `json:"kitchens"`
	ProductURL string `json:"product_url"`
}

// POST /admin/product-requests/status — "Teruskan ke dapur" / "Tandai tersedia" (WA ke peminta dibuka manual satu per satu).
func (s *Server) adminProductRequestStatus(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in requestStatusReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if !contains([]string{"diteruskan", "tersedia", "ditolak"}, in.Status) || strings.TrimSpace(in.Keyword) == "" {
		writeErr(w, r, Validation(map[string]string{"status": "Status tidak dikenal."}))
		return
	}
	kw := strings.ToLower(strings.TrimSpace(in.Keyword))
	if err := s.q.SetRequestStatus(ctx, store.SetRequestStatusParams{Keyword: kw, Status: in.Status, ForwardedKitchens: in.Kitchens}); err != nil {
		writeErr(w, r, err)
		return
	}
	drafts := []service.WaDraft{}
	if in.Status == "tersedia" {
		ppl, err := s.q.RequestersForKeyword(ctx, kw)
		if err != nil {
			writeErr(w, r, err)
			return
		}
		link := in.ProductURL
		if link == "" {
			link = s.cfg.WebOrigin + "/cari?q=" + strings.ReplaceAll(kw, " ", "+")
		}
		for _, p := range ppl {
			drafts = append(drafts, service.WaDraft{TemplateKey: "permintaan_tersedia", Phone: p.Phone, Entity: "product_request", EntityID: kw,
				Text: fmt.Sprintf("Halo %s, \"%s\" yang kamu cari sekarang sudah tersedia di Frosmart: %s", strings.Split(p.Name, " ")[0], kw, link)})
		}
	}
	s.logAct(r, "product_request."+in.Status, "product_request", kw, in)
	ok(w, map[string]any{"ok": true, "wa": drafts})
}

func isNoRowsErr(err error) bool { return err != nil && strings.Contains(err.Error(), "no rows") }
