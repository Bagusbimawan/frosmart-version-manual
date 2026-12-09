package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

/* ---------- DTO ---------- */

type productCard struct {
	ID          uuid.UUID `json:"id"`
	Slug        string    `json:"slug"`
	Name        string    `json:"name"`
	Price       int64     `json:"price"`
	Stock       int32     `json:"stock"`
	MaxPerOrder int32     `json:"max_per_order"`
	Spec        string    `json:"spec"` // "500 gr · 20 pcs · −18 °C"
	Halal       bool      `json:"halal"`
	IsNew       bool      `json:"is_new"`
	Badge       string    `json:"badge,omitempty"` // halal | baru | sisa | habis | preorder | libur | uji_kirim
	// Pre-order: stok 0 tapi dapur menerima pre-order (siap ±PreorderDays hari setelah bayar).
	Preorder      bool    `json:"preorder"`
	PreorderDays  int16   `json:"preorder_days,omitempty"`
	RatingAvg     float64 `json:"rating_avg"`
	RatingCount   int32   `json:"rating_count"`
	KitchenName   string  `json:"kitchen_name"`
	KitchenSlug   string  `json:"kitchen_slug"`
	KitchenStatus string  `json:"kitchen_status"`
	CategorySlug  string  `json:"category_slug"`
	Image         string  `json:"image"`
}

// LowStock: "Sisa 3" tampil kalau stok ≤ 5.
const lowStock = 5

func spec(netWeight, contents, storageTemp string) string {
	var parts []string
	for _, p := range []string{netWeight, contents, storageTemp} {
		if strings.TrimSpace(p) != "" {
			parts = append(parts, p)
		}
	}
	return strings.Join(parts, " · ")
}

// badge: satu label per kartu, urutan prioritas sesuai screenshot Belanja.jpg.
// Dapur libur/tidak menerima pesanan → "libur"; stok 0 dengan pre-order aktif → "preorder".
func badge(stock int32, kitchenStatus string, isNew, halal, preorder, kitchenOff bool) string {
	switch {
	case kitchenOff:
		return "libur"
	case stock <= 0 && preorder:
		return "preorder"
	case stock <= 0:
		return "habis"
	case stock <= lowStock:
		return "sisa"
	case kitchenStatus == "uji_kirim":
		return "uji_kirim"
	case isNew:
		return "baru"
	case halal:
		return "halal"
	}
	return ""
}

func (s *Server) img(bucketKey string) string {
	if bucketKey == "" {
		return ""
	}
	b, k, ok := strings.Cut(bucketKey, "|")
	if !ok {
		return ""
	}
	return s.storage.PublicURL(b, k)
}

func (s *Server) cardFromRow(r store.ListProductsRow) productCard {
	return productCard{
		ID: r.ID, Slug: r.Slug, Name: r.Name, Price: r.Price, Stock: r.Stock, MaxPerOrder: r.MaxPerOrder,
		Spec: spec(r.NetWeight, r.Contents, r.StorageTemp), Halal: r.HalalCertified, IsNew: r.IsNew,
		Badge:    badge(r.Stock, r.KitchenStatus, r.IsNew, r.HalalCertified, r.PreorderEnabled, r.KitchenOff),
		Preorder: r.Stock <= 0 && r.PreorderEnabled && !r.KitchenOff, PreorderDays: r.PreorderDays,
		RatingAvg: r.RatingAvg, RatingCount: r.RatingCount,
		KitchenName: r.KitchenName, KitchenSlug: r.KitchenSlug, KitchenStatus: r.KitchenStatus,
		CategorySlug: r.CategorySlug, Image: s.img(r.Image),
	}
}

/* ---------- Filter produk dari query string ---------- */

// searchWords: huruf kecil, maks. 6 kata, karakter LIKE di-escape.
func searchWords(q string) []string {
	q = strings.ToLower(strings.TrimSpace(q))
	if utf8.RuneCountInString(q) > 80 {
		q = string([]rune(q)[:80])
	}
	repl := strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`)
	out := []string{}
	for _, w := range strings.Fields(q) {
		if len(out) == 6 {
			break
		}
		out = append(out, repl.Replace(w))
	}
	return out
}

func listCSV(v string) []string {
	out := []string{}
	for _, p := range strings.Split(v, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func qInt(r *http.Request, k string, def int) int {
	if v, err := strconv.Atoi(r.URL.Query().Get(k)); err == nil {
		return v
	}
	return def
}

func qBool(r *http.Request, k string) bool {
	v := r.URL.Query().Get(k)
	return v == "1" || v == "true"
}

var sorts = map[string]bool{"relevan": true, "termurah": true, "termahal": true, "terlaris": true, "rating": true, "terbaru": true}

func productParams(r *http.Request) store.ListProductsParams {
	q := r.URL.Query()
	sort := q.Get("sort")
	if !sorts[sort] {
		sort = "relevan"
	}
	per := qInt(r, "per_page", 8)
	if per < 1 || per > 48 {
		per = 8
	}
	page := max(qInt(r, "page", 1), 1)
	p := store.ListProductsParams{
		Categories: listCSV(q.Get("category")),
		Kitchens:   listCSV(q.Get("kitchen")),
		Words:      searchWords(q.Get("q")),
		HalalOnly:  qBool(r, "halal"), InStockOnly: qBool(r, "in_stock"),
		PriceMin: int64(max(qInt(r, "price_min", 0), 0)), PriceMax: int64(max(qInt(r, "price_max", 0), 0)),
		Sort: sort, Lim: int32(per), Off: int32((page - 1) * per),
	}
	if qBool(r, "pickup_today") {
		p.PickupWeekday = int32(domain.TodayWeekdayWIB(time.Now()))
	}
	return p
}

type facet struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	Count int32  `json:"count"`
}

func (s *Server) facets(ctx context.Context, words, kitchens []string) (map[string][]facet, error) {
	if words == nil {
		words = []string{}
	}
	if kitchens == nil {
		kitchens = []string{}
	}
	rows, err := s.q.ProductFacets(ctx, store.ProductFacetsParams{
		Words: words, Kitchens: kitchens, PickupWeekday: int32(domain.TodayWeekdayWIB(time.Now())),
	})
	if err != nil {
		return nil, err
	}
	out := map[string][]facet{"category": {}, "kitchen": {}, "flag": {}}
	for _, f := range rows {
		out[f.Kind] = append(out[f.Kind], facet{Key: f.Key, Label: f.Label, Count: f.N})
	}
	return out, nil
}

/* ---------- Handler ---------- */

// GET /products — daftar + filter + hitungan facet.
func (s *Server) listProducts(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	p := productParams(r)
	rows, err := s.q.ListProducts(ctx, p)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	items := make([]productCard, 0, len(rows))
	var total int64
	for _, row := range rows {
		items = append(items, s.cardFromRow(row))
		total = row.Total
	}
	if len(rows) == 0 && p.Off > 0 {
		// Halaman di luar jangkauan: hitung total tanpa offset.
		p2 := p
		p2.Off, p2.Lim = 0, 1
		if r2, err := s.q.ListProducts(ctx, p2); err == nil && len(r2) > 0 {
			total = r2[0].Total
		}
	}
	fc, err := s.facets(ctx, p.Words, nil)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	// Catat pencarian (halaman pertama saja) untuk saran & "Populer minggu ini".
	if q := strings.TrimSpace(r.URL.Query().Get("q")); q != "" && p.Off == 0 && utf8.RuneCountInString(q) <= 80 {
		_ = s.q.LogSearch(ctx, store.LogSearchParams{Query: strings.ToLower(q), UserID: nil, ResultCount: int32(total)})
	}
	kitchens := map[string]bool{}
	for _, it := range items {
		kitchens[it.KitchenSlug] = true
	}
	ok(w, map[string]any{
		"items": items, "total": total, "page": int(p.Off/p.Lim) + 1, "per_page": p.Lim,
		"kitchen_count": len(kitchens), "facets": fc,
	})
}

type kitchenCard struct {
	Slug         string               `json:"slug"`
	Name         string               `json:"name"`
	Status       string               `json:"status"`
	City         string               `json:"city"`
	Area         string               `json:"area"`
	Image        string               `json:"image"`
	ProductCount int32                `json:"product_count"`
	Pickup       domain.PickupSummary `json:"pickup"`
}

func (s *Server) pickup(ctx context.Context, kitchenID uuid.UUID) (domain.PickupSummary, error) {
	rows, err := s.q.ListPickupSchedules(ctx, kitchenID)
	if err != nil {
		return domain.PickupSummary{}, err
	}
	days, times := make([]int, len(rows)), make([]string, len(rows))
	for i, r := range rows {
		days[i], times[i] = int(r.Weekday), r.PickupAt
	}
	return domain.SummarizePickup(days, times), nil
}

func (s *Server) kitchenCards(ctx context.Context) ([]kitchenCard, error) {
	rows, err := s.q.ListKitchensPublic(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]kitchenCard, 0, len(rows))
	for _, k := range rows {
		pk, err := s.pickup(ctx, k.ID)
		if err != nil {
			return nil, err
		}
		out = append(out, kitchenCard{Slug: k.Slug, Name: k.Name, Status: k.Status, City: k.City, Area: k.Area,
			Image: s.img(k.Image), ProductCount: k.ProductCount, Pickup: pk})
	}
	return out, nil
}

type categoryDTO struct {
	Slug         string `json:"slug"`
	Name         string `json:"name"`
	Image        string `json:"image"`
	ProductCount int32  `json:"product_count"`
}

func (s *Server) categories(ctx context.Context) ([]categoryDTO, error) {
	rows, err := s.q.ListCategoriesWithCount(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]categoryDTO, 0, len(rows))
	for _, c := range rows {
		out = append(out, categoryDTO{Slug: c.Slug, Name: c.Name, Image: s.img(c.Image), ProductCount: c.ProductCount})
	}
	return out, nil
}

// GET /catalog/home — kategori + dapur mitra + info layanan.
func (s *Server) catalogHome(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	cats, err := s.categories(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ks, err := s.kitchenCards(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var verif string
	if raw, err := s.q.GetSetting(ctx, "verification_hours"); err == nil {
		_ = json.Unmarshal(raw, &verif)
	}
	ok(w, map[string]any{"categories": cats, "kitchens": ks, "verification_hours": verif})
}

func (s *Server) listCategories(w http.ResponseWriter, r *http.Request) {
	cats, err := s.categories(r.Context())
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"items": cats})
}

type reviewDTO struct {
	ID          uuid.UUID `json:"id"`
	Rating      int16     `json:"rating"`
	Tags        []string  `json:"tags"`
	Body        string    `json:"body"`
	UserName    string    `json:"user_name"` // "Sinta W."
	ProductName string    `json:"product_name"`
	ProductSlug string    `json:"product_slug"`
	ArrivalTemp *float64  `json:"arrival_temp"`
	AdminReply  *string   `json:"admin_reply"`
	CreatedAt   time.Time `json:"created_at"`
}

// shortName: "Sinta Wulandari" → "Sinta W." (privasi pembeli).
func shortName(n string) string {
	f := strings.Fields(n)
	if len(f) < 2 {
		return n
	}
	r, _ := utf8.DecodeRuneInString(f[len(f)-1])
	return f[0] + " " + string(r) + "."
}

type reviewSummary struct {
	Avg        float64     `json:"avg"`
	Count      int32       `json:"count"`
	FrozenPct  *int        `json:"frozen_pct"`
	Items      []reviewDTO `json:"items"`
	TotalItems int64       `json:"total_items"`
}

func (s *Server) reviews(ctx context.Context, productID, kitchenID *uuid.UUID, limit, offset int) ([]reviewDTO, int64, error) {
	rows, err := s.q.ListPublishedReviews(ctx, store.ListPublishedReviewsParams{ProductID: productID, KitchenID: kitchenID, Lim: int32(limit), Off: int32(offset)})
	if err != nil {
		return nil, 0, err
	}
	out := make([]reviewDTO, 0, len(rows))
	var total int64
	for _, r := range rows {
		d := reviewDTO{ID: r.ID, Rating: r.Rating, Tags: r.Tags, Body: r.Body, UserName: shortName(r.UserName),
			ProductName: r.ProductName, ProductSlug: r.ProductSlug, AdminReply: r.AdminReply, CreatedAt: r.CreatedAt}
		if r.HasArrivalTemp {
			t := r.ArrivalTemp
			d.ArrivalTemp = &t
		}
		out = append(out, d)
		total = r.Total
	}
	return out, total, nil
}

func (s *Server) frozenPct(ctx context.Context, productID, kitchenID *uuid.UUID) *int {
	st, err := s.q.ReviewFrozenStats(ctx, store.ReviewFrozenStatsParams{ProductID: productID, KitchenID: kitchenID})
	if err != nil || st.WithTemp == 0 {
		return nil
	}
	p := int(float64(st.Frozen) * 100 / float64(st.WithTemp))
	return &p
}

// GET /products/{slug}
func (s *Server) productDetail(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	p, err := s.q.GetProductBySlug(ctx, chi.URLParam(r, "slug"))
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	imgs, err := s.q.ListProductImages(ctx, p.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	images := make([]string, 0, len(imgs))
	for _, i := range imgs {
		images = append(images, s.img(i))
	}
	pk, err := s.pickup(ctx, p.KitchenID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	rates, err := s.q.ListRatesFromCity(ctx, p.KitchenCityID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	revs, _, err := s.reviews(ctx, &p.ID, nil, 2, 0)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	more, err := s.q.ListProducts(ctx, store.ListProductsParams{
		Categories: []string{}, Kitchens: []string{p.KitchenSlug}, Words: []string{}, Sort: "terlaris", Lim: 4, ExcludeID: &p.ID,
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	moreCards := make([]productCard, 0, len(more))
	var kitchenTotal int64
	for _, m := range more {
		moreCards = append(moreCards, s.cardFromRow(m))
		kitchenTotal = m.Total + 1
	}
	var since string
	if p.KitchenSince != nil {
		since = domain.MonthYear(*p.KitchenSince, false)
	}
	kitchenOff := !p.KitchenAccepting || p.KitchenClosed
	var kitchenOffInfo any
	if kitchenOff {
		info := map[string]any{"reason": "tidak_menerima", "until": nil}
		if p.KitchenClosed {
			info = map[string]any{"reason": "libur", "until": p.KitchenClosedUntil}
		}
		kitchenOffInfo = info
	}
	var preorder any
	if p.Stock <= 0 && p.PreorderEnabled && !kitchenOff {
		preorder = map[string]any{"days": p.PreorderDays, "max_per_order": min(p.PreorderMaxPerOrder, p.MaxPerOrder)}
	}
	var perPcs int64
	if n := leadingInt(p.Contents); n > 1 {
		perPcs = p.Price / int64(n)
	}
	ok(w, map[string]any{
		"id": p.ID, "slug": p.Slug, "name": p.Name, "price": p.Price, "price_per_pcs": perPcs,
		"stock": p.Stock, "max_per_order": p.MaxPerOrder,
		"net_weight": p.NetWeight, "contents": p.Contents, "storage_temp": p.StorageTemp, "shelf_life": p.ShelfLife,
		"ship_weight_grams": p.ShipWeightGrams,
		"description":       p.Description, "ingredients": p.Ingredients, "cooking_guide": p.CookingGuide, "storage_guide": p.StorageGuide,
		"halal": p.HalalCertified, "halal_no": p.HalalNo, "pirt_no": p.PirtNo,
		"is_new": p.IsNew, "badge": badge(p.Stock, p.KitchenStatus, p.IsNew, p.HalalCertified, p.PreorderEnabled, kitchenOff),
		"min_order": p.MinOrder,
		// Pre-order hanya saat stok 0; batas per pesanan mengikuti pengaturan pre-order.
		"preorder":    preorder,
		"kitchen_off": kitchenOffInfo,
		"rating_avg":  p.RatingAvg, "rating_count": p.RatingCount, "sold_count": p.SoldCount,
		"images":   images,
		"category": map[string]string{"slug": p.CategorySlug, "name": p.CategoryName},
		"kitchen": map[string]any{
			"slug": p.KitchenSlug, "name": p.KitchenName, "status": p.KitchenStatus, "city": p.KitchenCity,
			"area": p.KitchenArea, "since": since, "image": s.img(p.KitchenImage), "pickup": pk, "product_count": kitchenTotal,
		},
		"shipping_rates":    rates,
		"reviews":           reviewSummary{Avg: p.RatingAvg, Count: p.RatingCount, FrozenPct: s.frozenPct(ctx, &p.ID, nil), Items: revs},
		"more_from_kitchen": moreCards,
	})
}

func closedUntil(closed bool, until *time.Time) *time.Time {
	if !closed {
		return nil
	}
	return until
}

// "20 pcs" → 20; "±25 butir" → 25.
func leadingInt(s string) int {
	s = strings.TrimLeft(s, "±~ ")
	n := 0
	for _, c := range s {
		if c < '0' || c > '9' {
			break
		}
		n = n*10 + int(c-'0')
	}
	return n
}

// GET /kitchens/{slug}
func (s *Server) kitchenDetail(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	k, err := s.q.GetKitchenBySlug(ctx, chi.URLParam(r, "slug"))
	if err != nil {
		writeErr(w, r, mapServiceErr(err))
		return
	}
	pk, err := s.pickup(ctx, k.ID)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	revs, _, err := s.reviews(ctx, nil, &k.ID, 2, 0)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	fc, err := s.facets(ctx, []string{}, []string{k.Slug})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var since string
	if k.Since != nil {
		since = domain.MonthYear(*k.Since, true)
	}
	var certs []string
	_ = json.Unmarshal(k.Certificates, &certs)
	ok(w, map[string]any{
		"slug": k.Slug, "name": k.Name, "status": k.Status, "city": k.City, "area": k.Area,
		// Dapur libur/tidak menerima pesanan: produk tetap tampil tapi tidak bisa dibeli.
		"accepting_orders": k.AcceptingOrders && !k.ClosedNow, "closed_until": closedUntil(k.ClosedNow, k.ClosedUntil),
		"story": k.Story, "short_story": k.ShortStory, "labels": certs, "since": since, "image": s.img(k.Image),
		"product_count": k.ProductCount, "rating_avg": k.RatingAvg, "review_count": k.ReviewCount,
		"completed_orders": k.CompletedOrders, "has_halal": k.HasHalal, "pickup": pk,
		"category_counts": fc["category"],
		"reviews":         reviewSummary{Avg: k.RatingAvg, Count: k.ReviewCount, FrozenPct: s.frozenPct(ctx, nil, &k.ID), Items: revs},
	})
}

// GET /kitchens — semua dapur mitra (untuk filter & "Semua dapur").
func (s *Server) listKitchens(w http.ResponseWriter, r *http.Request) {
	ks, err := s.kitchenCards(r.Context())
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"items": ks})
}

// GET /reviews?product=slug|kitchen=slug&page=
func (s *Server) listReviews(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var pid, kid *uuid.UUID
	if slug := r.URL.Query().Get("product"); slug != "" {
		p, err := s.q.GetProductBySlug(ctx, slug)
		if err != nil {
			writeErr(w, r, mapServiceErr(err))
			return
		}
		pid = &p.ID
	} else if slug := r.URL.Query().Get("kitchen"); slug != "" {
		k, err := s.q.GetKitchenBySlug(ctx, slug)
		if err != nil {
			writeErr(w, r, mapServiceErr(err))
			return
		}
		kid = &k.ID
	}
	page := max(qInt(r, "page", 1), 1)
	items, total, err := s.reviews(ctx, pid, kid, 10, (page-1)*10)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"items": items, "total": total, "page": page})
}

// GET /cities — semua kota (alamat boleh di luar area; checkout tidak).
func (s *Server) listCities(w http.ResponseWriter, r *http.Request) {
	rows, err := s.q.ListCities(r.Context())
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"items": rows})
}

// GET /search/suggest?q= — saran kata kunci, 3 produk, dan populer minggu ini.
func (s *Server) searchSuggest(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	words := searchWords(q)
	type sugg struct {
		Query string `json:"query"`
		Count int32  `json:"count"`
	}
	suggestions := []sugg{}
	products := []productCard{}
	if len(words) > 0 {
		prefix := strings.Join(words, " ")
		rows, err := s.q.SearchSuggestions(ctx, prefix)
		if err != nil {
			writeErr(w, r, err)
			return
		}
		for _, row := range rows {
			n, err := s.q.CountProductsForWords(ctx, searchWords(row.Q))
			if err == nil && n > 0 {
				suggestions = append(suggestions, sugg{Query: row.Q, Count: n})
			}
		}
		prows, err := s.q.ListProducts(ctx, store.ListProductsParams{Categories: []string{}, Kitchens: []string{}, Words: words, Sort: "relevan", Lim: 3})
		if err != nil {
			writeErr(w, r, err)
			return
		}
		for _, p := range prows {
			products = append(products, s.cardFromRow(p))
		}
	}
	pop, err := s.q.PopularSearches(ctx, 4)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	popular := make([]string, 0, len(pop))
	for _, p := range pop {
		popular = append(popular, p.Q)
	}
	ok(w, map[string]any{"suggestions": suggestions, "products": products, "popular": popular})
}

// POST /product-requests {keyword} — "Minta produk ini" (pembeli boleh belum login).
func (s *Server) createProductRequest(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Keyword string `json:"keyword"`
	}
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	kw := strings.TrimSpace(in.Keyword)
	if n := utf8.RuneCountInString(kw); n < 2 || n > 80 {
		writeErr(w, r, Validation(map[string]string{"keyword": "Tulis nama produk 2–80 huruf."}))
		return
	}
	var uid *uuid.UUID
	if u, ok := s.optionalUser(r); ok {
		uid = &u.ID
	}
	id, err := s.q.CreateProductRequest(r.Context(), store.CreateProductRequestParams{Keyword: kw, UserID: uid, CityName: ""})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": id, "message": "Permintaan terkirim. Kami kabari lewat WhatsApp kalau produknya sudah ada."})
}
