-- Kerja sama dapur memakai HARGA DISTRIBUTOR (keputusan pemilik, 9 Des 2026), menggantikan skema bagi hasil.
-- Frosmart membeli dari dapur dengan harga distributor per produk dan menjual dengan harga jual sendiri.
-- Hak dapur = Σ(qty × harga distributor saat pesanan dibuat) − refund yang ditanggung dapur.
-- Harga tidak di-hardcode: NULL = belum diisi admin (UI: [HARGA DISTRIBUTOR]).
ALTER TABLE products ADD COLUMN distributor_price bigint
    CHECK (distributor_price > 0 AND distributor_price <= price);

-- Snapshot harga distributor per item saat checkout (harga bisa berubah setelahnya).
ALTER TABLE order_items ADD COLUMN unit_cost bigint CHECK (unit_cost > 0);

-- Kolom pencairan: potongan bagi hasil → margin Frosmart (harga jual − harga distributor).
ALTER TABLE payouts RENAME COLUMN deduction TO frosmart_margin;
ALTER TABLE payouts RENAME COLUMN deduction_configured TO cost_complete;

ALTER TABLE kitchens DROP COLUMN revenue_share_config;
