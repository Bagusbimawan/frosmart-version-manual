package httpapi

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/frosmart/frosmart-manual/apps/api/internal/auth"
	"github.com/frosmart/frosmart-manual/apps/api/internal/domain"
	"github.com/frosmart/frosmart-manual/apps/api/internal/service"
	"github.com/frosmart/frosmart-manual/apps/api/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

/* ---------- Periode mingguan (Senin–Minggu, WIB) ---------- */

func weekStart(t time.Time) time.Time {
	d := dayStartWIB(t)
	wd := int(d.Weekday())
	if wd == 0 {
		wd = 7
	}
	return d.AddDate(0, 0, -(wd - 1))
}

func periodParam(r *http.Request) time.Time {
	if p, err := time.ParseInLocation("2006-01-02", r.URL.Query().Get("period"), domain.WIB); err == nil {
		return weekStart(p)
	}
	// Default: minggu lalu (dibayar Senin ini).
	return weekStart(time.Now()).AddDate(0, 0, -7)
}

func dateOnly(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

type payoutRow struct {
	KitchenID         uuid.UUID  `json:"kitchen_id"`
	Name              string     `json:"name"`
	PicName           string     `json:"pic_name"`
	PicPhone          string     `json:"pic_phone"`
	PayoutBank        *string    `json:"payout_bank"`
	PayoutAccountNo   *string    `json:"payout_account_no"`
	PayoutAccountName *string    `json:"payout_account_name"`
	Orders            int32      `json:"orders"`
	Items             int32      `json:"items"`
	ProductValue      int64      `json:"product_value"`   // nilai harga jual ke pembeli
	CostValue         int64      `json:"cost_value"`      // nilai harga distributor (item yang sudah punya harga)
	FrosmartMargin    *int64     `json:"frosmart_margin"` // harga jual − harga distributor; nil = ada item tanpa harga distributor
	KitchenRefunds    int64      `json:"kitchen_refunds"`
	KitchenDue        *int64     `json:"kitchen_due"`            // harga distributor − refund dapur; nil = belum bisa dihitung
	MissingCost       string     `json:"missing_cost,omitempty"` // produk yang belum punya harga distributor
	Status            string     `json:"status"`                 // siap | ditahan | dibayar | kosong
	HoldReason        string     `json:"hold_reason,omitempty"`
	PaidAt            *time.Time `json:"paid_at,omitempty"`
	PaidBy            string     `json:"paid_by,omitempty"`
	ProofUploadID     *uuid.UUID `json:"proof_upload_id,omitempty"`
}

func (s *Server) payoutRows(r *http.Request, period time.Time) ([]payoutRow, error) {
	ctx := r.Context()
	from, to := period, period.AddDate(0, 0, 7)
	base, err := s.q.PayoutBase(ctx, store.PayoutBaseParams{FromTs: &from, ToTs: &to, PeriodStart: dateOnly(period)})
	if err != nil {
		return nil, err
	}
	stored, err := s.q.PayoutsForPeriod(ctx, dateOnly(period))
	if err != nil {
		return nil, err
	}
	out := make([]payoutRow, 0, len(base))
	for _, b := range base {
		row := payoutRow{KitchenID: b.KitchenID, Name: b.Name, PicName: b.PicName, PicPhone: b.PicPhone, PayoutBank: b.PayoutBank, PayoutAccountNo: b.PayoutAccountNo,
			PayoutAccountName: b.PayoutAccountName, Orders: b.Orders, Items: b.Items, ProductValue: b.ProductValue, CostValue: b.CostValue,
			KitchenRefunds: b.KitchenRefunds, MissingCost: b.ProductsWithoutCost}
		if b.ItemsWithoutCost == 0 {
			margin, due := b.ProductValue-b.CostValue, b.CostValue-b.KitchenRefunds
			if due < 0 {
				due = 0
			}
			row.FrosmartMargin, row.KitchenDue = &margin, &due
		}
		switch {
		case b.OpenComplaints != "":
			row.Status, row.HoldReason = "ditahan", "menunggu komplain "+b.OpenComplaints
		case b.ProductValue == 0:
			row.Status = "kosong"
		default:
			row.Status = "siap"
		}
		for _, p := range stored {
			if p.KitchenID == b.KitchenID {
				if p.Status == "dibayar" {
					due := p.KitchenDue
					row.Status, row.KitchenDue, row.PaidAt, row.ProofUploadID = "dibayar", &due, p.PaidAt, p.ProofUploadID
					row.PaidBy = deref(p.PaidByName)
				} else if p.Status == "ditahan" {
					row.Status, row.HoldReason = "ditahan", deref(p.HoldReason)
				}
			}
		}
		out = append(out, row)
	}
	return out, nil
}

// GET /admin/payouts?period=YYYY-MM-DD
func (s *Server) adminPayouts(w http.ResponseWriter, r *http.Request) {
	period := periodParam(r)
	rows, err := s.payoutRows(r, period)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	hist, err := s.q.PayoutHistory(r.Context())
	if err != nil {
		writeErr(w, r, err)
		return
	}
	periods := []map[string]string{}
	cur := weekStart(time.Now())
	for i := 0; i < 8; i++ {
		p := cur.AddDate(0, 0, -7*i)
		periods = append(periods, map[string]string{"value": p.Format("2006-01-02"), "label": periodLabel(p) + map[bool]string{true: " (berjalan)", false: ""}[i == 0]})
	}
	ok(w, map[string]any{"period": period.Format("2006-01-02"), "period_label": periodLabel(period), "pay_day": period.AddDate(0, 0, 7),
		"items": rows, "history": hist, "periods": periods, "placeholder": "[HARGA DISTRIBUTOR]"})
}

func periodLabel(p time.Time) string {
	e := p.AddDate(0, 0, 6)
	b := []string{"Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"}
	if p.Month() == e.Month() {
		return fmt.Sprintf("%d–%d %s %d", p.Day(), e.Day(), b[e.Month()-1], e.Year())
	}
	return fmt.Sprintf("%d %s – %d %s %d", p.Day(), b[p.Month()-1], e.Day(), b[e.Month()-1], e.Year())
}

// GET /admin/payouts/orders?kitchen=&period=
func (s *Server) adminPayoutOrders(w http.ResponseWriter, r *http.Request) {
	kid, err := uuid.Parse(r.URL.Query().Get("kitchen"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	p := periodParam(r)
	to := p.AddDate(0, 0, 7)
	rows, err := s.q.PayoutOrders(r.Context(), store.PayoutOrdersParams{KitchenID: kid, FromTs: &p, ToTs: &to})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	ok(w, map[string]any{"items": rows})
}

type payReq struct {
	KitchenID       uuid.UUID `json:"kitchen_id"`
	Period          string    `json:"period"`
	Amount          int64     `json:"amount"`
	ProofUploadID   uuid.UUID `json:"proof_upload_id"`
	MutationChecked bool      `json:"mutation_checked"`
	Hold            bool      `json:"hold"`
	HoldReason      string    `json:"hold_reason"`
}

// POST /admin/payouts — tandai dibayar (bukti transfer wajib) atau tahan.
func (s *Server) adminPayPayout(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in payReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	pt, err := time.ParseInLocation("2006-01-02", in.Period, domain.WIB)
	if err != nil {
		writeErr(w, r, Validation(map[string]string{"period": "Periode tidak valid."}))
		return
	}
	period := weekStart(pt)
	if !in.Hold && !period.AddDate(0, 0, 7).Before(time.Now().Add(time.Minute)) {
		writeErr(w, r, NewError(http.StatusConflict, "period_open", "Periode ini belum berakhir. Pencairan dibayar setelah Minggu."))
		return
	}
	rows, err := s.payoutRows(r, period)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var row *payoutRow
	for i := range rows {
		if rows[i].KitchenID == in.KitchenID {
			row = &rows[i]
		}
	}
	if row == nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	if row.Status == "dibayar" {
		writeErr(w, r, NewError(http.StatusConflict, "already_paid", "Pencairan periode ini sudah dibayar."))
		return
	}
	a := adminOf(r)
	params := store.UpsertPayoutParams{KitchenID: in.KitchenID, PeriodStart: dateOnly(period), PeriodEnd: dateOnly(period.AddDate(0, 0, 6)),
		ProductValue: row.ProductValue, KitchenRefunds: row.KitchenRefunds}
	if row.FrosmartMargin != nil {
		params.FrosmartMargin, params.CostComplete = *row.FrosmartMargin, true
	}
	if in.Hold {
		reason := strings.TrimSpace(in.HoldReason)
		if reason == "" {
			writeErr(w, r, Validation(map[string]string{"hold_reason": "Tulis alasan penahanan."}))
			return
		}
		params.Status, params.HoldReason = "ditahan", &reason
		if _, err := s.q.UpsertPayout(ctx, params); err != nil {
			writeErr(w, r, err)
			return
		}
		s.logAct(r, "payout.hold", "payout", in.KitchenID.String()+"/"+in.Period, map[string]any{"reason": reason})
		ok(w, map[string]any{"status": "ditahan"})
		return
	}
	fe := map[string]string{}
	if row.Status == "ditahan" && row.HoldReason != "" && strings.HasPrefix(row.HoldReason, "menunggu komplain") {
		fe["status"] = "Masih ada komplain terbuka (" + strings.TrimPrefix(row.HoldReason, "menunggu komplain ") + "). Selesaikan dulu."
	}
	if in.Amount <= 0 || in.Amount > row.ProductValue {
		fe["amount"] = "Isi nominal yang ditransfer ke dapur (maks. nilai produk)."
	}
	if !in.MutationChecked {
		fe["mutation_checked"] = "Centang bahwa mutasi keluar sudah dicek."
	}
	if up, err := s.q.GetUpload(ctx, in.ProofUploadID); err != nil || up.Purpose != "payout_proof" || up.Status != "confirmed" {
		fe["proof_upload_id"] = "Unggah bukti transfer ke dapur."
	}
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	params.Status, params.KitchenDue, params.ProofUploadID, params.PaidBy = "dibayar", in.Amount, &in.ProofUploadID, &a.ID
	to := period.AddDate(0, 0, 7)
	err = s.shop().Tx(ctx, func(q *store.Queries) error {
		id, err := q.UpsertPayout(ctx, params)
		if err != nil {
			return err
		}
		if err := q.DeletePayoutItems(ctx, id); err != nil {
			return err
		}
		items, err := q.PayoutOrders(ctx, store.PayoutOrdersParams{KitchenID: in.KitchenID, FromTs: &period, ToTs: &to})
		if err != nil {
			return err
		}
		for _, it := range items {
			// Hak dapur per kiriman = nilai harga distributor.
			if err := q.AddPayoutItem(ctx, store.AddPayoutItemParams{PayoutID: id, ShipmentID: it.ShipmentID, Amount: it.Cost}); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	s.logAct(r, "payout.pay", "payout", in.KitchenID.String()+"/"+in.Period, map[string]any{"amount": in.Amount, "kitchen": row.Name})
	tpls := map[string]string{}
	if raw, err := s.q.GetSetting(ctx, "wa_templates"); err == nil {
		_ = json.Unmarshal(raw, &tpls)
	}
	text := domain.FillTemplate(tpls["pencairan_dapur"], map[string]string{"nama": row.PicName, "nominal": domain.Rupiah(in.Amount)})
	ok(w, map[string]any{"status": "dibayar", "wa": service.WaDraft{TemplateKey: "pencairan_dapur", Phone: row.PicPhone, Text: text, Entity: "payout", EntityID: in.KitchenID.String() + "/" + in.Period}})
}

func writeCSV(w http.ResponseWriter, name string, header []string, rows [][]string) {
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
	_, _ = w.Write([]byte("\xEF\xBB\xBF")) // BOM supaya Excel membaca UTF-8
	cw := csv.NewWriter(w)
	cw.Comma = ';'
	_ = cw.Write(header)
	_ = cw.WriteAll(rows)
}

func i64(n int64) string { return strconv.FormatInt(n, 10) }

func optI64(p *int64) string {
	if p == nil {
		return ""
	}
	return i64(*p)
}

// GET /admin/payouts/export.csv?period=
func (s *Server) adminPayoutsCSV(w http.ResponseWriter, r *http.Request) {
	period := periodParam(r)
	rows, err := s.payoutRows(r, period)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	out := [][]string{}
	for _, p := range rows {
		margin, due, note := "[HARGA DISTRIBUTOR]", "[HARGA DISTRIBUTOR]", p.HoldReason
		if p.FrosmartMargin != nil {
			margin = i64(*p.FrosmartMargin)
		}
		if p.KitchenDue != nil {
			due = i64(*p.KitchenDue)
		}
		if p.MissingCost != "" {
			note = strings.TrimPrefix(note+"; harga distributor belum diisi: "+p.MissingCost, "; ")
		}
		out = append(out, []string{period.Format("2006-01-02"), p.Name, strconv.Itoa(int(p.Orders)), strconv.Itoa(int(p.Items)), i64(p.ProductValue), i64(p.CostValue), margin, i64(p.KitchenRefunds), due, p.Status, note})
	}
	s.logAct(r, "payout.export", "payout", period.Format("2006-01-02"), nil)
	writeCSV(w, "pencairan-"+period.Format("2006-01-02")+".csv",
		[]string{"periode_mulai", "dapur", "pesanan_selesai", "item", "nilai_harga_jual", "nilai_harga_distributor", "margin_frosmart", "refund_dapur", "hak_dapur", "status", "keterangan"}, out)
}

/* ---------- Laporan ---------- */

func reportRange(r *http.Request) (time.Time, time.Time, string) {
	q := r.URL.Query()
	now := time.Now()
	today := dayStartWIB(now)
	switch q.Get("range") {
	case "hari":
		return today, today.AddDate(0, 0, 1), "hari"
	case "bulan":
		m := time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, domain.WIB)
		return m, today.AddDate(0, 0, 1), "bulan"
	case "pilih":
		f, e1 := time.ParseInLocation("2006-01-02", q.Get("from"), domain.WIB)
		t, e2 := time.ParseInLocation("2006-01-02", q.Get("to"), domain.WIB)
		if e1 == nil && e2 == nil && !t.Before(f) && t.Sub(f) < 370*24*time.Hour {
			return f, t.AddDate(0, 0, 1), "pilih"
		}
	}
	return today.AddDate(0, 0, -6), today.AddDate(0, 0, 1), "7hari"
}

func kitchenParam(r *http.Request) *uuid.UUID {
	if k, err := uuid.Parse(r.URL.Query().Get("kitchen")); err == nil {
		return &k
	}
	return nil
}

// GET /admin/reports?range=hari|7hari|bulan|pilih&from=&to=&kitchen=
func (s *Server) adminReports(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	from, to, rng := reportRange(r)
	k := kitchenParam(r)
	sum, err := s.q.ReportSummary(ctx, store.ReportSummaryParams{FromTs: &from, ToTs: &to, KitchenID: k})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	reasons, err := s.q.ReportRejectReasons(ctx, store.ReportRejectReasonsParams{FromTs: &from, ToTs: &to})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	daily, err := s.q.ReportDaily(ctx, store.ReportDailyParams{FromTs: &from, ToTs: &to, KitchenID: k})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	// Isi hari tanpa transfer dengan 0 (maks. 31 batang).
	days := []map[string]any{}
	for d := from; d.Before(to) && len(days) < 31; d = d.AddDate(0, 0, 1) {
		var total int64
		for _, x := range daily {
			if x.Day.Format("2006-01-02") == d.Format("2006-01-02") {
				total = x.Total
			}
		}
		days = append(days, map[string]any{"day": d.Format("2006-01-02"), "total": total})
	}
	sts, err := s.q.ReportOrderStatuses(ctx, store.ReportOrderStatusesParams{FromTs: from, ToTs: to, KitchenID: k})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	statuses := map[string]int{"selesai": 0, "dikirim": 0, "dikemas": 0, "menunggu": 0, "batal": 0}
	cancel := map[string]int{}
	for _, o := range sts {
		switch d := domain.DeriveDisplayStatus(o.PaymentStatus, o.ShipStatuses); d.Key {
		case "selesai":
			statuses["selesai"]++
		case "dikirim", "sampai":
			statuses["dikirim"]++
		case "dikemas", "diterima":
			statuses["dikemas"]++
		case "batal":
			statuses["batal"]++
			cancel[o.CancelledReason]++
		default:
			statuses["menunggu"]++
		}
	}
	per, err := s.q.ReportPerKitchen(ctx, store.ReportPerKitchenParams{FromTs: &from, ToTs: &to, KitchenID: k})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	recent, err := s.q.ReportRecentTransfers(ctx, store.ReportRecentTransfersParams{FromTs: &from, ToTs: &to, KitchenID: k, Lim: 8})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	kitchens, _ := s.q.ListKitchenOptions(ctx)
	ok(w, map[string]any{
		"range": rng, "from": from.Format("2006-01-02"), "to": to.AddDate(0, 0, -1).Format("2006-01-02"),
		"summary": sum, "avg_verify_minutes": int(sum.AvgVerify + 0.5), "reject_reasons": reasons, "daily": days,
		"statuses": statuses, "cancel_reasons": cancel, "per_kitchen": per, "recent": recent, "kitchens": kitchens,
	})
}

// GET /admin/reports/export.csv — satu baris per kiriman pesanan yang dibayar (izin export_csv).
func (s *Server) adminReportsCSV(w http.ResponseWriter, r *http.Request) {
	from, to, _ := reportRange(r)
	rows, err := s.q.ReportExportRows(r.Context(), store.ReportExportRowsParams{FromTs: &from, ToTs: &to, KitchenID: kitchenParam(r)})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	out := make([][]string, len(rows))
	for i, x := range rows {
		paid := ""
		if x.PaidAt != nil {
			paid = x.PaidAt.In(domain.WIB).Format("2006-01-02 15:04")
		}
		cost, margin := "[HARGA DISTRIBUTOR]", "[HARGA DISTRIBUTOR]"
		if x.CostComplete != nil && *x.CostComplete {
			cost, margin = i64(x.CostValue), i64(x.ProductValue-x.CostValue)
		}
		out[i] = []string{x.OrderNo, paid, x.BuyerName, x.KitchenName, strconv.Itoa(int(x.Seq)), x.ShipmentStatus, i64(x.ProductValue), cost, margin, i64(x.ShippingCharged),
			optI64(x.CourierCostActual), strconv.Itoa(int(x.UniqueCode)), i64(x.TotalTransfer), x.TrackingNo}
	}
	s.logAct(r, "report.export", "report", from.Format("2006-01-02")+"_"+to.Format("2006-01-02"), nil)
	writeCSV(w, fmt.Sprintf("laporan-%s_%s.csv", from.Format("2006-01-02"), to.AddDate(0, 0, -1).Format("2006-01-02")),
		[]string{"no_pesanan", "dibayar_wib", "pembeli", "dapur", "kiriman", "status_kiriman", "nilai_harga_jual", "nilai_harga_distributor", "margin_frosmart", "ongkir_ditagih", "biaya_kurir_aktual", "kode_unik", "total_transfer_pesanan", "no_resi"}, out)
}

/* ---------- Akun admin (Pemilik) ---------- */

// GET /admin/admins
func (s *Server) adminAccounts(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	rows, err := s.q.ListAdmins(ctx)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	var filter *uuid.UUID
	if a, err := uuid.Parse(r.URL.Query().Get("admin")); err == nil {
		filter = &a
	}
	acts, err := s.q.ListAdminActivityFor(ctx, filter)
	if err != nil {
		writeErr(w, r, err)
		return
	}
	type role struct {
		Key         string              `json:"key"`
		Label       string              `json:"label"`
		Permissions []domain.Permission `json:"permissions"`
	}
	roles := []role{}
	for _, k := range []domain.Role{domain.RoleOwner, domain.RoleOps, domain.RoleCatalog} {
		roles = append(roles, role{Key: string(k), Label: k.Label(), Permissions: k.Permissions()})
	}
	ok(w, map[string]any{"items": rows, "activity": acts, "roles": roles,
		"security": map[string]any{"lock_attempts": s.cfg.AdminMaxAttempts, "lock_minutes": int(s.cfg.AdminLockFor.Minutes()),
			"idle_hours": int(s.cfg.AdminIdleTimeout.Hours()), "totp_enabled": s.cfg.AdminTOTPEnabled}})
}

type inviteReq struct {
	Name  string `json:"name"`
	Email string `json:"email"`
	Role  string `json:"role"`
}

// POST /admin/admins/invite — akun login dibuat, admin membuat sandi sendiri lewat tautan email (berlaku 72 jam).
func (s *Server) adminInvite(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in inviteReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	fe := map[string]string{}
	email, okE := domain.NormalizeEmail(in.Email)
	if !okE {
		fe["email"] = "Email tidak valid."
	}
	if n := len([]rune(strings.TrimSpace(in.Name))); n < 2 || n > 60 {
		fe["name"] = "Isi nama panggilan."
	}
	if in.Role != "ops" && in.Role != "catalog" {
		fe["role"] = "Pilih peran Admin operasional atau Admin katalog."
	}
	if len(fe) > 0 {
		writeErr(w, r, Validation(fe))
		return
	}
	if _, err := s.q.GetAdminByEmail(ctx, email); err == nil {
		writeErr(w, r, Validation(map[string]string{"email": "Email ini sudah terdaftar sebagai admin."}))
		return
	}
	tmp := make([]byte, 24)
	_, _ = rand.Read(tmp)
	u, err := s.idp.CreateUser(ctx, email, "", hex.EncodeToString(tmp), map[string]any{"name": in.Name, "admin": true})
	if err != nil && err != auth.ErrAlreadyRegistered {
		writeErr(w, r, NewError(http.StatusBadGateway, "auth_unavailable", "Layanan akun belum bisa dihubungi. Coba lagi nanti."))
		return
	}
	var authID *uuid.UUID
	if id, err := uuid.Parse(u.ID); err == nil {
		authID = &id
	}
	a := adminOf(r)
	id, err := s.q.CreateAdminInvited(ctx, store.CreateAdminInvitedParams{Name: strings.TrimSpace(in.Name), Email: email, Role: in.Role, AuthUserID: authID})
	if err != nil {
		writeErr(w, r, err)
		return
	}
	hash := sha256.Sum256(tmp)
	_ = s.q.CreateAdminInvite(ctx, store.CreateAdminInviteParams{Email: email, Role: in.Role, TokenHash: hex.EncodeToString(hash[:]), InvitedBy: &a.ID, ExpiresAt: time.Now().Add(48 * time.Hour)})
	if err := s.idp.SendRecovery(ctx, email, s.cfg.AdminURL+"/reset-sandi", auth.PurposeInvite); err != nil {
		slog.ErrorContext(ctx, "email undangan admin gagal", "err", err)
	}
	s.logAct(r, "admin.invite", "admin", id.String(), map[string]any{"email": email, "role": in.Role})
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

type adminPatchReq struct {
	Role   string `json:"role"`
	Active *bool  `json:"active"`
}

// PATCH /admin/admins/{id} — ubah peran / nonaktifkan (Pemilik tidak bisa diubah).
func (s *Server) adminPatchAccount(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeErr(w, r, ErrNotFound)
		return
	}
	var in adminPatchReq
	if err := decode(r, &in); err != nil {
		writeErr(w, r, err)
		return
	}
	if in.Role != "" {
		if in.Role != "ops" && in.Role != "catalog" {
			writeErr(w, r, Validation(map[string]string{"role": "Peran tidak dikenal."}))
			return
		}
		n, err := s.q.SetAdminRole(ctx, store.SetAdminRoleParams{ID: id, Role: in.Role})
		if err != nil {
			writeErr(w, r, err)
			return
		}
		if n == 0 {
			writeErr(w, r, NewError(http.StatusConflict, "owner_locked", "Akun Pemilik tidak bisa diubah."))
			return
		}
		_ = s.q.RevokeAdminSessionsFor(ctx, id) // izin baru berlaku di sesi berikutnya
		s.logAct(r, "admin.role", "admin", id.String(), map[string]any{"role": in.Role})
	}
	if in.Active != nil {
		status := map[bool]string{true: "aktif", false: "nonaktif"}[*in.Active]
		n, err := s.q.SetAdminStatus(ctx, store.SetAdminStatusParams{ID: id, Status: status})
		if err != nil {
			writeErr(w, r, err)
			return
		}
		if n == 0 {
			writeErr(w, r, NewError(http.StatusConflict, "owner_locked", "Akun Pemilik tidak bisa dinonaktifkan."))
			return
		}
		if !*in.Active {
			_ = s.q.RevokeAdminSessionsFor(ctx, id)
		}
		s.logAct(r, "admin."+status, "admin", id.String(), nil)
	}
	ok(w, map[string]any{"ok": true})
}
