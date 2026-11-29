-- Tahap 3: keranjang (centang per barang), bukti yang diganti, kode unik bisa dimatikan.
ALTER TABLE cart_items ADD COLUMN selected boolean NOT NULL DEFAULT true;

-- Bukti lama yang diganti pembeli sebelum dicek admin.
ALTER TABLE payment_proofs DROP CONSTRAINT payment_proofs_status_check;
ALTER TABLE payment_proofs ADD CONSTRAINT payment_proofs_status_check
    CHECK (status IN ('menunggu','diterima','ditolak','diganti'));
CREATE INDEX payment_proofs_order_idx ON payment_proofs (order_id, created_at DESC);

-- Keunikan nominal hanya berlaku kalau kode unik dipakai (bisa dimatikan di halaman Rekening).
DROP INDEX orders_unpaid_total_uniq;
CREATE UNIQUE INDEX orders_unpaid_total_uniq ON orders (total_transfer)
    WHERE unique_code > 0 AND payment_status IN ('menunggu_pembayaran','menunggu_verifikasi','bukti_ditolak');
