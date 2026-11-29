-- Libur & penutupan: bisa untuk semua dapur atau satu dapur, satu hari atau rentang.
ALTER TABLE holidays DROP CONSTRAINT holidays_day_key;
ALTER TABLE holidays ADD COLUMN end_day date;
ALTER TABLE holidays ADD COLUMN kitchen_id uuid REFERENCES kitchens(id) ON DELETE CASCADE;

-- Permintaan produk: diteruskan ke dapur / tersedia (pesan WA dibuka manual per peminta).
ALTER TABLE product_requests DROP CONSTRAINT product_requests_status_check;
ALTER TABLE product_requests ADD CONSTRAINT product_requests_status_check
    CHECK (status IN ('baru','ditinjau','diteruskan','tersedia','ditambahkan','ditolak'));
ALTER TABLE product_requests ADD COLUMN forwarded_kitchens int NOT NULL DEFAULT 0;
ALTER TABLE product_requests ADD COLUMN product_id uuid REFERENCES products(id);

-- Data form kemitraan yang tampil di detail pengajuan.
ALTER TABLE kitchen_applications ADD COLUMN address text NOT NULL DEFAULT '';
ALTER TABLE kitchen_applications ADD COLUMN freezer text NOT NULL DEFAULT '';
ALTER TABLE kitchen_applications ADD COLUMN sells_on text NOT NULL DEFAULT '';
ALTER TABLE kitchen_applications ADD COLUMN product_count int NOT NULL DEFAULT 0;
ALTER TABLE kitchen_applications ADD COLUMN stage_log jsonb NOT NULL DEFAULT '{}';

-- Ukuran box pengiriman produk.
ALTER TABLE products ADD COLUMN box_size text NOT NULL DEFAULT 'kecil' CHECK (box_size IN ('kecil','sedang','besar'));
