-- Catatan internal admin per pembeli (Admin-Pembeli).
ALTER TABLE users ADD COLUMN admin_note text NOT NULL DEFAULT '';
-- Balasan "sebagai Frosmart" pada ulasan.
ALTER TABLE reviews ADD COLUMN replied_by uuid REFERENCES admins(id);
ALTER TABLE reviews ADD COLUMN replied_at timestamptz;
ALTER TABLE reviews ADD COLUMN moderated_by uuid REFERENCES admins(id);
ALTER TABLE reviews ADD COLUMN moderated_at timestamptz;
-- Komplain: nominal refund yang disetujui & pesan WA ke pembeli.
ALTER TABLE complaints ADD COLUMN refund_amount bigint;
ALTER TABLE complaints ADD COLUMN reply_message text NOT NULL DEFAULT '';
CREATE INDEX complaints_order_idx ON complaints (order_id);
-- Refund: rekening Frosmart sumber transfer.
ALTER TABLE refunds ADD COLUMN from_bank_account_id bigint REFERENCES bank_accounts(id);
CREATE INDEX refunds_status_idx ON refunds (status);
