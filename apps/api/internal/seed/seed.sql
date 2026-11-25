-- Data contoh dari screenshot (reference/screens). Semua angka & nama di sini adalah CONTOH.
-- Rekening, nomor PIRT/halal, dan skema bagi hasil sengaja dibiarkan placeholder/NULL.
-- Idempoten: aman dijalankan berulang.

-- Kota & area layanan (Admin-Ongkir--ongkir.jpg)
INSERT INTO cities (id, name, slug, active, inactive_reason) VALUES
  (1, 'Jakarta Selatan', 'jakarta-selatan', true,  NULL),
  (2, 'Jakarta Pusat',   'jakarta-pusat',   true,  NULL),
  (3, 'Depok',           'depok',           true,  NULL),
  (4, 'Bekasi',          'bekasi',          true,  NULL),
  (5, 'Tangerang',       'tangerang',       true,  NULL),
  (6, 'Bogor',           'bogor',           false, 'Lama antar dari Jakarta Utara lebih dari 3 jam.'),
  (7, 'Jakarta Utara',   'jakarta-utara',   true,  NULL),
  (8, 'Jakarta Barat',   'jakarta-barat',   true,  NULL),
  (9, 'Jakarta Timur',   'jakarta-timur',   true,  NULL)
ON CONFLICT (id) DO NOTHING;
-- Di luar Jabodetabek: alamat boleh disimpan, tapi belum terjangkau (Akun--alamat.jpg).
INSERT INTO cities (id, name, slug, active, in_service_area, inactive_reason) VALUES
  (20, 'Kab. Karawang', 'kab-karawang', false, false, 'Di luar area layanan Jabodetabek.'),
  (21, 'Kota Bandung',  'kota-bandung', false, false, 'Di luar area layanan Jabodetabek.')
ON CONFLICT (id) DO NOTHING;
SELECT setval('cities_id_seq', (SELECT max(id) FROM cities));

-- Pengaturan (Admin-Rekening.jpg, Admin-Ongkir--ongkir.jpg)
INSERT INTO settings (key, value) VALUES
  ('payment_deadline_hours', '24'),
  ('verification_hours',     '"08.00 – 20.00 WIB"'),
  ('auto_complete_days',     '2'),
  ('unique_code_enabled',    'true'),
  ('complaint_window_hours', '48'),
  ('complaint_response_hours', '24'),
  ('proof_reminder_minutes', '30'),
  ('shipping_rules', '{"base_weight_kg":3,"extra_per_kg":5000,"max_duration_minutes":180,"ice_gel_threshold_minutes":120,"ice_gel_many":3,"ice_gel_few":2}'),
  ('wa_templates', $json${
    "pembayaran_diterima": "Halo {nama}, pembayaran pesanan {no_pesanan} sebesar {nominal} sudah kami terima. Pesananmu sedang diteruskan ke dapur. Terima kasih sudah belanja di Frosmart!",
    "bukti_ditolak": "Halo {nama}, bukti transfer untuk pesanan {no_pesanan} belum bisa kami terima: {alasan}. Silakan unggah ulang sebelum {batas_waktu} lewat {link_pesanan}.",
    "pengingat_bayar": "Halo {nama}, pesanan {no_pesanan} menunggu pembayaran sebesar {nominal} (pastikan 3 digit terakhir sama). Batas transfer {batas_waktu}. Detail: {link_pesanan}",
    "dikirim": "Halo {nama}, pesanan {no_pesanan} sudah dikirim dengan mitra logistik berpendingin. Kurir: {kurir} ({hp_kurir}), no. resi {resi}, perkiraan tiba {eta}. Lacak: {link_pesanan}",
    "refund_selesai": "Halo {nama}, refund untuk pesanan {no_pesanan} sebesar {nominal} sudah kami transfer ke rekeningmu. Mohon dicek, ya. Detail: {link_pesanan}",
    "pesanan_dibatalkan": "Halo {nama}, pesanan {no_pesanan} dibatalkan: {alasan}. Kalau ada pertanyaan, balas pesan ini.",
    "pencairan_dapur": "Halo {nama}, pencairan Frosmart untuk periode ini sebesar {nominal} sudah kami transfer. Bukti transfer terlampir di panel. Terima kasih!",
    "pengajuan_ditolak": "Halo {nama}, terima kasih sudah mendaftar sebagai dapur mitra Frosmart. Untuk saat ini pengajuanmu belum bisa kami lanjutkan: {alasan}. Kamu bisa mengajukan lagi nanti."
  }$json$)
ON CONFLICT (key) DO NOTHING;

-- Rekening tujuan: PLACEHOLDER. Rekening asli diisi Pemilik lewat halaman Rekening.
INSERT INTO bank_accounts (id, bank, account_no, account_name, sort_order, active) VALUES
  (1, '[NAMA BANK 1]', '[NOMOR REKENING]', '[NAMA PEMILIK REKENING]', 1, true),
  (2, '[NAMA BANK 2]', '[NOMOR REKENING]', '[NAMA PEMILIK REKENING]', 2, true)
ON CONFLICT (id) DO NOTHING;
SELECT setval('bank_accounts_id_seq', (SELECT max(id) FROM bank_accounts));

-- Tarif per kiriman (asal → tujuan), perkiraan biaya kurir, lama antar
INSERT INTO shipping_rates (origin_city_id, dest_city_id, price, courier_cost_min, courier_cost_max, duration_minutes) VALUES
  (3, 1, 18000, 15000, 17000, 120), (7, 1, 14000, 15000, 17000, 120),
  (3, 2, 20000, 16000, 18000, 150), (7, 2, 16000, 16000, 18000, 150),
  (3, 3, 12000, 10000, 12000,  60), (7, 3, 22000, 10000, 12000,  60),
  (3, 4, 22000, 19000, 21000, 150), (7, 4, 20000, 19000, 21000, 150),
  (3, 5, 24000, 21000, 23000, 180), (7, 5, 22000, 21000, 23000, 180),
  (3, 6, 22000, 20000, 24000, 150), (7, 6, 26000, 20000, 24000, 200),
  (3, 7, 22000, 16000, 18000, 120), (7, 7, 12000, 10000, 12000,  60)
ON CONFLICT (origin_city_id, dest_city_id) DO NOTHING;

-- Dapur mitra (Admin-Penjual.jpg). Rekening pencairan & skema bagi hasil: NULL (placeholder di UI).
INSERT INTO kitchens (id, name, slug, pic_name, pic_phone, city_id, pickup_address, status, story, since, area, short_story, certificates) VALUES
  ('11111111-0000-4000-8000-000000000001', 'Dapur Beku Nusantara', 'dapur-beku-nusantara', 'Bu Ratna', '6281300007781', 3,
   'Jl. Margonda Raya Gg. Mawar No. 3, Beji, Depok', 'aktif',
   'Dapur rumahan milik Bu Ratna di Beji, Depok. Mulai berjualan dimsum ke tetangga sejak 2019, sekarang memasok produk beku — dimsum, bakso, dan siap goreng. Semua dikukus dan dibekukan di hari yang sama.', '2026-10-01',
   'Beji, Depok', 'Dapur rumahan Bu Ratna di Beji, Depok. Dikukus dan dibekukan di hari yang sama.', '["Halal","PIRT terdaftar","Freezer −20 °C"]'),
  ('11111111-0000-4000-8000-000000000002', 'Frozen Corner Depok', 'frozen-corner-depok', 'Pak Yusuf', '6281300004412', 3,
   'Jl. Nusantara Raya No. 18, Pancoran Mas, Depok', 'aktif',
   'Spesialis lauk siap masak dan siomay ikan dari Depok. Semua lauk dimasak dengan bumbu rumahan lalu dibekukan cepat.', '2026-10-01',
   'Pancoran Mas, Depok', 'Lauk siap masak dan siomay ikan dari Pancoran Mas, Depok.', '["Halal","PIRT terdaftar"]'),
  ('11111111-0000-4000-8000-000000000003', 'Laut Segar Beku', 'laut-segar-beku', 'Bu Lina', '6281300009023', 7,
   'Jl. Muara Baru Ujung, Penjaringan, Jakarta Utara', 'uji_kirim',
   'Seafood beku dari Muara Baru, dibersihkan dan dikemas vakum di hari yang sama dengan pendaratan.', '2026-11-01',
   'Penjaringan, Jakarta Utara', 'Seafood beku dari Muara Baru, dikemas vakum.', '["Freezer −22 °C"]')
ON CONFLICT (id) DO NOTHING;

-- Jadwal jemput: Sen–Sab 11.00 · Sen–Jum 13.00 · Sel & Kam 15.00
INSERT INTO pickup_schedules (kitchen_id, weekday, pickup_at)
SELECT '11111111-0000-4000-8000-000000000001'::uuid, d::smallint, '11:00'::time FROM generate_series(1, 6) d
UNION ALL SELECT '11111111-0000-4000-8000-000000000002'::uuid, d::smallint, '13:00'::time FROM generate_series(1, 5) d
UNION ALL SELECT '11111111-0000-4000-8000-000000000003'::uuid, d::smallint, '15:00'::time FROM unnest(ARRAY[2, 4]) d
ON CONFLICT (kitchen_id, weekday) DO NOTHING;

-- Pengajuan dari form kemitraan
INSERT INTO kitchen_applications (id, kitchen_name, owner_name, phone, area, city_name, categories, capacity, pirt_status, halal_status, message, stage, submitted_at) VALUES
  ('22222222-0000-4000-8000-000000000001', 'Dapur Bu Sari', 'Bu Sari', '6281200005511', 'Beji', 'Depok',
   ARRAY['Dimsum','Siap masak'], '100–500 pak/minggu', 'sudah', 'belum', 'Kami sudah jualan dimsum beku ke tetangga sejak 2024.', 'pengajuan', '2026-11-24 02:14:00+00'),
  ('22222222-0000-4000-8000-000000000002', 'Rumah Bakso Pak Darto', 'Pak Darto', '6281200007720', 'Bogor', 'Bogor',
   ARRAY['Bakso & olahan'], '< 100 pak/minggu', 'mengurus', 'mengurus', '', 'pengajuan', '2026-11-23 12:40:00+00')
ON CONFLICT (id) DO NOTHING;

-- Kategori (Belanja.jpg)
INSERT INTO categories (id, name, slug, sort_order) VALUES
  (1, 'Dimsum', 'dimsum', 1),
  (2, 'Bakso & olahan', 'bakso-olahan', 2),
  (3, 'Ayam', 'ayam', 3),
  (4, 'Seafood', 'seafood', 4),
  (5, 'Siap masak', 'siap-masak', 5)
ON CONFLICT (id) DO NOTHING;
SELECT setval('categories_id_seq', (SELECT max(id) FROM categories));

-- Produk (Belanja.jpg, Produk--belum.jpg). PIRT/halal no: NULL → [NO. PIRT] / [NO. HALAL].
INSERT INTO products (id, kitchen_id, category_id, name, slug, description, ingredients, cooking_guide, storage_guide,
                      price, stock, max_per_order, net_weight, contents, ship_weight_grams, storage_temp, shelf_life,
                      halal_certified, is_new, status, rating_avg, rating_count, sold_count) VALUES
  ('33333333-0000-4000-8000-000000000001', '11111111-0000-4000-8000-000000000001', 1, 'Dimsum Ayam Isi 20', 'dimsum-ayam-isi-20',
   'Dimsum ayam kukus buatan tangan dengan isian ayam cincang, jamur, dan sedikit udang. Dibekukan cepat setelah dikukus supaya teksturnya tetap lembut.',
   'Daging ayam, tepung tapioka, kulit pangsit, jamur, bawang putih, minyak wijen, garam, gula, merica. Tanpa pengawet tambahan.',
   'Kukus langsung dari beku 12–15 menit. Tidak perlu dicairkan. Bisa juga digoreng setelah dikukus.',
   'Langsung masukkan ke freezer. Jangan dibekukan ulang setelah mencair.',
   62000, 34, 10, '500 gr', '20 pcs', 600, '−18 °C', '3 bulan di freezer', true, false, 'tayang', 4.8, 32, 120),
  ('33333333-0000-4000-8000-000000000002', '11111111-0000-4000-8000-000000000001', 2, 'Bakso Sapi Premium', 'bakso-sapi-premium',
   'Bakso daging sapi dengan tekstur kenyal, dibuat tanpa boraks dan pengawet.',
   'Daging sapi, tepung tapioka, bawang putih, garam, merica.',
   'Rebus langsung dari beku 8–10 menit sampai mengapung.',
   'Langsung masukkan ke freezer. Jangan dibekukan ulang setelah mencair.',
   45000, 40, 10, '500 gr', '±25 butir', 600, '−18 °C', '3 bulan di freezer', true, false, 'tayang', 4.7, 21, 80),
  ('33333333-0000-4000-8000-000000000003', '11111111-0000-4000-8000-000000000002', 1, 'Siomay Ikan Tenggiri', 'siomay-ikan-tenggiri',
   'Siomay ikan tenggiri dengan rasa ikan yang kuat, cocok dikukus atau digoreng.',
   'Ikan tenggiri, tepung tapioka, kulit pangsit, bawang putih, garam, gula.',
   'Kukus dari beku 15 menit.',
   'Langsung masukkan ke freezer. Jangan dibekukan ulang setelah mencair.',
   54000, 3, 5, '', '25 pcs', 700, '−18 °C', '3 bulan di freezer', false, false, 'tayang', 4.6, 14, 45),
  ('33333333-0000-4000-8000-000000000004', '11111111-0000-4000-8000-000000000002', 3, 'Ayam Ungkep Bumbu Kuning', 'ayam-ungkep-bumbu-kuning',
   'Ayam ungkep bumbu kuning siap goreng. Bumbu meresap sampai ke tulang.',
   'Ayam, kunyit, bawang merah, bawang putih, ketumbar, serai, daun salam, garam.',
   'Cairkan di kulkas 2 jam, lalu goreng sampai kecokelatan.',
   'Langsung masukkan ke freezer. Jangan dibekukan ulang setelah mencair.',
   48000, 20, 10, '', '4 potong', 900, '−18 °C', '2 bulan di freezer', true, false, 'tayang', 4.7, 18, 60),
  ('33333333-0000-4000-8000-000000000005', '11111111-0000-4000-8000-000000000001', 1, 'Hakau Udang', 'hakau-udang',
   'Hakau kulit bening dengan isian udang utuh.',
   'Udang, tepung kanji, tepung gandum, rebung, minyak wijen, garam.',
   'Kukus dari beku 10–12 menit.',
   'Langsung masukkan ke freezer. Jangan dibekukan ulang setelah mencair.',
   58000, 25, 10, '', '15 pcs', 500, '−18 °C', '3 bulan di freezer', false, true, 'tayang', 0, 0, 0),
  ('33333333-0000-4000-8000-000000000006', '11111111-0000-4000-8000-000000000001', 5, 'Lumpia Ayam Siap Goreng', 'lumpia-ayam-siap-goreng',
   'Lumpia isi ayam dan sayur, tinggal goreng.',
   'Kulit lumpia, ayam, wortel, rebung, bawang putih, garam, merica.',
   'Goreng dari beku dengan api sedang 5–7 menit.',
   'Langsung masukkan ke freezer. Jangan dibekukan ulang setelah mencair.',
   38000, 30, 10, '', '10 pcs', 450, '−18 °C', '3 bulan di freezer', true, false, 'tayang', 4.5, 11, 38),
  ('33333333-0000-4000-8000-000000000007', '11111111-0000-4000-8000-000000000003', 4, 'Udang Vaname Kupas', 'udang-vaname-kupas',
   'Udang vaname kupas bersih, buang kepala dan kulit, dikemas vakum.',
   'Udang vaname.',
   'Cairkan di kulkas atau rendam air dingin dalam kemasan 15 menit.',
   'Langsung masukkan ke freezer. Jangan dibekukan ulang setelah mencair.',
   78000, 0, 5, '500 gr', '', 600, '−18 °C', '3 bulan di freezer', false, false, 'tayang', 4.6, 9, 30),
  ('33333333-0000-4000-8000-000000000008', '11111111-0000-4000-8000-000000000003', 4, 'Cumi Bersih Potong Ring', 'cumi-bersih-potong-ring',
   'Cumi dibersihkan dan dipotong ring, siap dimasak.',
   'Cumi.',
   'Cairkan di kulkas, lalu masak sesuai selera.',
   'Langsung masukkan ke freezer. Jangan dibekukan ulang setelah mencair.',
   65000, 15, 5, '500 gr', '', 600, '−18 °C', '3 bulan di freezer', false, false, 'tayang', 0, 0, 0)
ON CONFLICT (id) DO NOTHING;

-- Pembeli demo & alamat. auth_user_id ditautkan oleh seed Go (Supabase Auth).
INSERT INTO users (id, name, phone, email) VALUES
  ('44444444-0000-4000-8000-000000000001', 'Rina Marlina', '6281200003390', 'rina@frosmart.test')
ON CONFLICT (id) DO NOTHING;

INSERT INTO addresses (id, user_id, label, recipient, phone, city_id, district, postal_code, address, courier_note, is_default) VALUES
  ('55555555-0000-4000-8000-000000000001', '44444444-0000-4000-8000-000000000001', 'Rumah', 'Rina Marlina', '6281200003390', 1,
   'Mampang Prapatan', '12730', 'Jl. Kemang Selatan VIII No. 14, Bangka, Mampang Prapatan', 'Pagar hitam, titip satpam kalau tidak ada orang.', true),
  ('55555555-0000-4000-8000-000000000002', '44444444-0000-4000-8000-000000000001', 'Kantor', 'Rina Marlina', '6281200003390', 2,
   'Menteng', '10310', 'Gedung Graha Mandiri Lt. 8, Jl. Imam Bonjol No. 61, Menteng', 'Antar ke resepsionis, jam 09.00–17.00.', false)
ON CONFLICT (id) DO NOTHING;

-- Admin demo (Pemilik dibuat dari env SEED_ADMIN_OWNER_EMAIL di seed Go).
INSERT INTO admins (id, name, email, role) VALUES
  ('66666666-0000-4000-8000-000000000002', 'Dewi',  'dewi@frosmart.test',  'ops'),
  ('66666666-0000-4000-8000-000000000003', 'Nadia', 'nadia@frosmart.test', 'catalog')
ON CONFLICT (id) DO NOTHING;
