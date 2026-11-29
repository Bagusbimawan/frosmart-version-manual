ALTER TABLE products DROP COLUMN box_size;
ALTER TABLE kitchen_applications DROP COLUMN stage_log, DROP COLUMN product_count, DROP COLUMN sells_on, DROP COLUMN freezer, DROP COLUMN address;
ALTER TABLE product_requests DROP COLUMN product_id, DROP COLUMN forwarded_kitchens;
ALTER TABLE product_requests DROP CONSTRAINT product_requests_status_check;
UPDATE product_requests SET status = 'ditinjau' WHERE status IN ('diteruskan','tersedia');
ALTER TABLE product_requests ADD CONSTRAINT product_requests_status_check CHECK (status IN ('baru','ditinjau','ditambahkan','ditolak'));
ALTER TABLE holidays DROP COLUMN kitchen_id, DROP COLUMN end_day;
ALTER TABLE holidays ADD CONSTRAINT holidays_day_key UNIQUE (day);
