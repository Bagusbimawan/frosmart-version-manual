DROP INDEX orders_unpaid_total_uniq;
CREATE UNIQUE INDEX orders_unpaid_total_uniq ON orders (total_transfer)
    WHERE payment_status IN ('menunggu_pembayaran','menunggu_verifikasi','bukti_ditolak');
DROP INDEX payment_proofs_order_idx;
UPDATE payment_proofs SET status = 'ditolak' WHERE status = 'diganti';
ALTER TABLE payment_proofs DROP CONSTRAINT payment_proofs_status_check;
ALTER TABLE payment_proofs ADD CONSTRAINT payment_proofs_status_check
    CHECK (status IN ('menunggu','diterima','ditolak'));
ALTER TABLE cart_items DROP COLUMN selected;
