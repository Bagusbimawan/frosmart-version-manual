package service

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Shop: keranjang, checkout, pembayaran transfer, dan kadaluarsa pesanan.
type Shop struct {
	Pool *pgxpool.Pool
	Q    *store.Queries
	// Img mengubah "bucket|key" menjadi URL publik.
	Img func(bucketKey string) string
	// ProofURL membuat presigned GET untuk bukti transfer (private).
	ProofURL func(ctx context.Context, uploadID uuid.UUID) (string, error)
}

// LowStock: "Sisa 3 · segera checkout" tampil kalau stok ≤ 5.
const LowStock = 5

// MaxCartLines membatasi isi keranjang supaya permintaan tetap kecil.
const MaxCartLines = 50

type CartLineIn struct {
	ProductID uuid.UUID `json:"product_id"`
	Qty       int       `json:"qty"`
	Selected  *bool     `json:"selected,omitempty"`
}

func (l CartLineIn) isSelected() bool { return l.Selected == nil || *l.Selected }

type CartItem struct {
	ProductID   uuid.UUID `json:"product_id"`
	Slug        string    `json:"slug"`
	Name        string    `json:"name"`
	Image       string    `json:"image"`
	Price       int64     `json:"price"`
	Qty         int       `json:"qty"`
	Stock       int32     `json:"stock"`
	MaxPerOrder int32     `json:"max_per_order"`
	NetWeight   string    `json:"net_weight"`
	StorageTemp string    `json:"storage_temp"`
	Selected    bool      `json:"selected"`
	MinOrder    int32     `json:"min_order"`
	// MaxQty: batas qty untuk stepper (stok/maks. per pesanan, atau batas pre-order & sisa kuota).
	MaxQty int `json:"max_qty"`
	// Available=false: stok habis, produk tidak tayang, atau dapur libur → tidak ikut checkout.
	Available bool   `json:"available"`
	Reason    string `json:"reason,omitempty"` // habis | nonaktif | libur | kuota
	LowStock  bool   `json:"low_stock"`
	// Preorder: stok 0 dan dapur menerima pre-order → dibayar penuh, siap dikirim ±PreorderDays hari setelah bayar.
	Preorder     bool       `json:"preorder"`
	PreorderDays int16      `json:"preorder_days,omitempty"`
	ClosedUntil  *time.Time `json:"closed_until,omitempty"` // dapur libur sampai tanggal ini
	// Adjusted: qty diturunkan mengikuti stok / batas per pesanan.
	Adjusted  bool  `json:"adjusted"`
	LineTotal int64 `json:"line_total"`

	shipWeight int32
	kitchenID  uuid.UUID
	cityID     int64
}

type CartKitchen struct {
	ID         uuid.UUID  `json:"id"`
	Slug       string     `json:"slug"`
	Name       string     `json:"name"`
	City       string     `json:"city"`
	Status     string     `json:"status"`
	PickupDays string     `json:"pickup_days"`
	Items      []CartItem `json:"items"`

	cityID int64
}

type CartView struct {
	Kitchens []CartKitchen `json:"kitchens"`
	// Hitungan barang yang dicentang & tersedia (dipakai checkout).
	SelectedQty      int   `json:"selected_qty"`
	SelectedKitchens int   `json:"selected_kitchens"`
	Subtotal         int64 `json:"subtotal"`
	// Semua barang (badge keranjang).
	TotalQty int `json:"total_qty"`
}

// normalizeLines: buang qty ≤ 0, gabungkan produk ganda, batasi jumlah baris.
func normalizeLines(in []CartLineIn) []CartLineIn {
	seen := map[uuid.UUID]int{}
	out := make([]CartLineIn, 0, len(in))
	for _, l := range in {
		if l.ProductID == uuid.Nil || l.Qty <= 0 {
			continue
		}
		if l.Qty > 999 {
			l.Qty = 999
		}
		if i, ok := seen[l.ProductID]; ok {
			out[i].Qty = min(999, out[i].Qty+l.Qty)
			continue
		}
		if len(out) >= MaxCartLines {
			break
		}
		seen[l.ProductID] = len(out)
		out = append(out, l)
	}
	return out
}

// Resolve memadukan baris keranjang dengan data produk terkini. Produk yang tidak dikenal dibuang.
func (s *Shop) Resolve(ctx context.Context, q *store.Queries, lines []CartLineIn) (CartView, error) {
	lines = normalizeLines(lines)
	view := CartView{Kitchens: []CartKitchen{}}
	if len(lines) == 0 {
		return view, nil
	}
	ids := make([]uuid.UUID, len(lines))
	for i, l := range lines {
		ids[i] = l.ProductID
	}
	rows, err := q.ResolveProducts(ctx, ids)
	if err != nil {
		return view, err
	}
	byID := make(map[uuid.UUID]store.ResolveProductsRow, len(rows))
	for _, r := range rows {
		byID[r.ID] = r
	}
	kIdx := map[uuid.UUID]int{}
	selKitchens := map[uuid.UUID]bool{}
	for _, l := range lines {
		r, ok := byID[l.ProductID]
		if !ok {
			continue
		}
		it := CartItem{
			ProductID: r.ID, Slug: r.Slug, Name: r.Name, Image: s.Img(r.Image), Price: r.Price, Qty: l.Qty,
			Stock: r.Stock, MaxPerOrder: r.MaxPerOrder, NetWeight: r.NetWeight, StorageTemp: r.StorageTemp, MinOrder: r.MinOrder,
			Available: true, shipWeight: r.ShipWeightGrams, kitchenID: r.KitchenID, cityID: r.KitchenCityID,
		}
		// fit menyesuaikan qty ke rentang [minimal pesan, limit]; false kalau limit di bawah minimal pesan.
		fit := func(limit int) bool {
			it.MaxQty = limit
			minQ := max(int(r.MinOrder), 1)
			if limit < minQ {
				return false
			}
			if it.Qty > limit {
				it.Qty, it.Adjusted = limit, true
			}
			if it.Qty < minQ {
				it.Qty, it.Adjusted = minQ, true
			}
			return true
		}
		switch {
		case r.Status != "tayang" || r.KitchenStatus == "nonaktif":
			it.Available, it.Reason = false, "nonaktif"
		case !r.KitchenAccepting || r.KitchenClosed:
			it.Available, it.Reason = false, "libur"
			if r.KitchenClosed {
				it.ClosedUntil = r.KitchenClosedUntil
			}
		case r.Stock <= 0 && r.PreorderEnabled:
			limit := int(min(r.PreorderMaxPerOrder, r.MaxPerOrder))
			if r.PreorderWeeklyQuota != nil {
				limit = min(limit, int(*r.PreorderWeeklyQuota-r.PreorderUsedWeek))
			}
			if fit(limit) {
				it.Preorder, it.PreorderDays = true, r.PreorderDays
			} else {
				it.Available, it.Reason = false, "kuota"
			}
		case r.Stock <= 0:
			it.Available, it.Reason = false, "habis"
		default:
			if !fit(int(min(r.Stock, r.MaxPerOrder))) {
				it.Available, it.Reason = false, "habis"
			}
			it.LowStock = r.Stock <= LowStock
		}
		it.Selected = it.Available && l.isSelected()
		it.LineTotal = it.Price * int64(it.Qty)
		view.TotalQty += it.Qty
		if it.Selected {
			view.SelectedQty += it.Qty
			view.Subtotal += it.LineTotal
			selKitchens[r.KitchenID] = true
		}
		i, ok := kIdx[r.KitchenID]
		if !ok {
			pk, err := s.pickupSummary(ctx, q, r.KitchenID)
			if err != nil {
				return view, err
			}
			view.Kitchens = append(view.Kitchens, CartKitchen{
				ID: r.KitchenID, Slug: r.KitchenSlug, Name: r.KitchenName, City: r.KitchenCity, Status: r.KitchenStatus,
				PickupDays: pk.DaysShort, Items: []CartItem{}, cityID: r.KitchenCityID,
			})
			i = len(view.Kitchens) - 1
			kIdx[r.KitchenID] = i
		}
		view.Kitchens[i].Items = append(view.Kitchens[i].Items, it)
	}
	view.SelectedKitchens = len(selKitchens)
	return view, nil
}

func (s *Shop) pickupSummary(ctx context.Context, q *store.Queries, kitchenID uuid.UUID) (domain.PickupSummary, error) {
	rows, err := q.ListPickupSchedules(ctx, kitchenID)
	if err != nil {
		return domain.PickupSummary{}, err
	}
	days, times := make([]int, len(rows)), make([]string, len(rows))
	for i, r := range rows {
		days[i], times[i] = int(r.Weekday), r.PickupAt
	}
	return domain.SummarizePickup(days, times), nil
}

// SelectedProductIDs: produk terpilih di keranjang server (untuk gerbang checkout; baca saja, tanpa kunci).
func (s *Shop) SelectedProductIDs(ctx context.Context, userID uuid.UUID) ([]uuid.UUID, error) {
	lines, err := s.serverLines(ctx, s.Q, userID)
	if err != nil {
		return nil, err
	}
	var ids []uuid.UUID
	for _, l := range lines {
		if l.isSelected() {
			ids = append(ids, l.ProductID)
		}
	}
	return ids, nil
}

func (s *Shop) serverLines(ctx context.Context, q *store.Queries, userID uuid.UUID) ([]CartLineIn, error) {
	rows, err := q.ListCartItems(ctx, userID)
	if err != nil {
		return nil, err
	}
	out := make([]CartLineIn, len(rows))
	for i, r := range rows {
		sel := r.Selected
		out[i] = CartLineIn{ProductID: r.ProductID, Qty: int(r.Qty), Selected: &sel}
	}
	return out, nil
}

// GetCart: keranjang server milik pembeli.
func (s *Shop) GetCart(ctx context.Context, userID uuid.UUID) (CartView, error) {
	lines, err := s.serverLines(ctx, s.Q, userID)
	if err != nil {
		return CartView{}, err
	}
	return s.Resolve(ctx, s.Q, lines)
}

// writeCart mengganti isi keranjang server. Produk yang tidak ada di katalog diabaikan.
func (s *Shop) writeCart(ctx context.Context, q *store.Queries, userID uuid.UUID, lines []CartLineIn) error {
	cartID, err := q.EnsureCart(ctx, userID)
	if err != nil {
		return err
	}
	if err := q.ClearCart(ctx, cartID); err != nil {
		return err
	}
	lines = normalizeLines(lines)
	if len(lines) == 0 {
		return nil
	}
	ids := make([]uuid.UUID, len(lines))
	for i, l := range lines {
		ids[i] = l.ProductID
	}
	known, err := q.ResolveProducts(ctx, ids)
	if err != nil {
		return err
	}
	exists := map[uuid.UUID]bool{}
	for _, k := range known {
		exists[k.ID] = true
	}
	for _, l := range lines {
		if !exists[l.ProductID] {
			continue
		}
		if err := q.UpsertCartItem(ctx, store.UpsertCartItemParams{
			CartID: cartID, ProductID: l.ProductID, Qty: int32(l.Qty), Selected: l.isSelected(),
		}); err != nil {
			return err
		}
	}
	return nil
}

func (s *Shop) inTx(ctx context.Context, fn func(q *store.Queries, tx pgx.Tx) error) error {
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if err := fn(s.Q.WithTx(tx), tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// ReplaceCart: PUT /cart. Klien mengirim seluruh isi keranjang (sumber kebenaran tetap server).
func (s *Shop) ReplaceCart(ctx context.Context, userID uuid.UUID, lines []CartLineIn) (CartView, error) {
	if err := s.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error { return s.writeCart(ctx, q, userID, lines) }); err != nil {
		return CartView{}, err
	}
	return s.GetCart(ctx, userID)
}

// MergeCart: keranjang tamu digabung saat login. Qty dijumlahkan (dibatasi stok saat ditampilkan).
func (s *Shop) MergeCart(ctx context.Context, userID uuid.UUID, guest []CartLineIn) (CartView, error) {
	err := s.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error {
		current, err := s.serverLines(ctx, q, userID)
		if err != nil {
			return err
		}
		return s.writeCart(ctx, q, userID, append(current, guest...))
	})
	if err != nil {
		return CartView{}, err
	}
	return s.GetCart(ctx, userID)
}

func settingJSON[T any](ctx context.Context, q *store.Queries, key string, def T) T {
	raw, err := q.GetSetting(ctx, key)
	if err != nil {
		return def
	}
	var v T
	if json.Unmarshal(raw, &v) != nil {
		return def
	}
	return v
}

var errNoRows = pgx.ErrNoRows

func isNoRows(err error) bool { return errors.Is(err, errNoRows) }

// nowPlus: waktu sekarang + n jam (dipakai tes).
func (s *Shop) nowPlus(hours int) time.Time { return time.Now().Add(time.Duration(hours) * time.Hour) }

// Tx menjalankan fn dalam satu transaksi (dipakai handler data master).
func (s *Shop) Tx(ctx context.Context, fn func(q *store.Queries) error) error {
	return s.inTx(ctx, func(q *store.Queries, _ pgx.Tx) error { return fn(q) })
}
