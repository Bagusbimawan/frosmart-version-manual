-- Tahap 2: toko pembeli.

-- Lokasi singkat dapur ("Beji, Depok") dan label di "Tentang dapur" (Halal, PIRT terdaftar, Freezer −20 °C).
ALTER TABLE kitchens ADD COLUMN area text NOT NULL DEFAULT '';
ALTER TABLE kitchens ADD COLUMN short_story text NOT NULL DEFAULT '';

-- Akun pembeli: hapus akun (data pribadi dikosongkan, riwayat pesanan tetap), waktu ganti sandi.
ALTER TABLE users DROP CONSTRAINT users_status_check;
ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('aktif','diblokir','dihapus'));
ALTER TABLE users ADD COLUMN password_changed_at timestamptz;
ALTER TABLE users ADD COLUMN deleted_at timestamptz;

-- Kota di luar Jabodetabek tetap bisa dipilih untuk alamat, tapi tidak bisa checkout.
ALTER TABLE cities ADD COLUMN in_service_area boolean NOT NULL DEFAULT true;

-- Log pencarian: saran ("dimsum ayam · 6 produk") dan "Populer minggu ini".
CREATE TABLE search_log (
    id          bigserial PRIMARY KEY,
    query       text        NOT NULL,
    user_id     uuid        REFERENCES users(id) ON DELETE SET NULL,
    result_count int        NOT NULL DEFAULT 0,
    at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX search_log_query_idx ON search_log (lower(query) text_pattern_ops);
CREATE INDEX search_log_at_idx ON search_log (at DESC);
ALTER TABLE search_log ENABLE ROW LEVEL SECURITY;

-- Pencarian produk: nama, deskripsi, komposisi, kategori (dicari dengan ILIKE + trigram sederhana).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX products_name_trgm_idx ON products USING gin (lower(name) gin_trgm_ops);
