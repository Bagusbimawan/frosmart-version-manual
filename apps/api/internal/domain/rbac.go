// Package domain berisi aturan bisnis murni (tanpa I/O). Sumber: docs/flow.md.
package domain

type Role string

const (
	RoleOwner   Role = "owner"
	RoleOps     Role = "ops"
	RoleCatalog Role = "catalog"
)

func (r Role) Label() string {
	switch r {
	case RoleOwner:
		return "Pemilik"
	case RoleOps:
		return "Admin operasional"
	case RoleCatalog:
		return "Admin katalog"
	}
	return string(r)
}

type Permission string

// Matriks izin: docs/flow.md §4.
const (
	PermDashboard      Permission = "dashboard"       // Dashboard & laporan
	PermVerifyPayment  Permission = "verify_payment"  // Verifikasi/tolak pembayaran
	PermShipments      Permission = "shipments"       // Atur kurir, resi, suhu, foto
	PermCancelRefund   Permission = "cancel_refund"   // Batalkan pesanan & refund
	PermComplaints     Permission = "complaints"      // Komplain
	PermBuyersReviews  Permission = "buyers_reviews"  // Pembeli & moderasi ulasan
	PermProducts       Permission = "products"        // Produk & stok
	PermKitchens       Permission = "kitchens"        // Dapur mitra & pengajuan
	PermPayouts        Permission = "payouts"         // Pencairan dapur
	PermShippingConfig Permission = "shipping_config" // Ongkir, area & jadwal
	PermBankSettings   Permission = "bank_settings"   // Rekening & aturan pembayaran
	PermAdminAccounts  Permission = "admin_accounts"  // Akun admin
	PermExportCSV      Permission = "export_csv"      // Unduh CSV
)

var rolePerms = map[Role]map[Permission]bool{
	RoleOwner: set(PermDashboard, PermVerifyPayment, PermShipments, PermCancelRefund, PermComplaints,
		PermBuyersReviews, PermProducts, PermKitchens, PermPayouts, PermShippingConfig,
		PermBankSettings, PermAdminAccounts, PermExportCSV),
	RoleOps: set(PermDashboard, PermVerifyPayment, PermShipments, PermCancelRefund, PermComplaints,
		PermBuyersReviews, PermExportCSV),
	RoleCatalog: set(PermDashboard, PermProducts, PermKitchens),
}

func set(ps ...Permission) map[Permission]bool {
	m := make(map[Permission]bool, len(ps))
	for _, p := range ps {
		m[p] = true
	}
	return m
}

func (r Role) Can(p Permission) bool { return rolePerms[r][p] }

// Permissions dipakai admin UI untuk menyembunyikan menu (API tetap memeriksa).
func (r Role) Permissions() []Permission {
	var out []Permission
	for _, p := range []Permission{PermDashboard, PermVerifyPayment, PermShipments, PermCancelRefund,
		PermComplaints, PermBuyersReviews, PermProducts, PermKitchens, PermPayouts, PermShippingConfig,
		PermBankSettings, PermAdminAccounts, PermExportCSV} {
		if r.Can(p) {
			out = append(out, p)
		}
	}
	return out
}
