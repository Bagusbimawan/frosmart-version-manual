-- Rekening tujuan yang dipilih pembeli saat transfer (opsional), untuk filter "Semua rekening" di verifikasi.
ALTER TABLE payment_proofs ADD COLUMN dest_bank_account_id bigint REFERENCES bank_accounts(id);
-- Siapa yang menerima pembayaran & kapan (untuk "Batalkan" beberapa detik setelah terima).
ALTER TABLE orders ADD COLUMN accepted_event_id bigint;
