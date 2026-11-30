-- Data dasar (juga dipakai di produksi): kota & area layanan, pengaturan bawaan, rekening PLACEHOLDER, kategori.
-- Idempoten. Rekening asli, tarif ongkir, jadwal jemput diisi Pemilik lewat panel admin.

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

-- Kategori (Belanja.jpg)
INSERT INTO categories (id, name, slug, sort_order) VALUES
  (1, 'Dimsum', 'dimsum', 1),
  (2, 'Bakso & olahan', 'bakso-olahan', 2),
  (3, 'Ayam', 'ayam', 3),
  (4, 'Seafood', 'seafood', 4),
  (5, 'Siap masak', 'siap-masak', 5)
ON CONFLICT (id) DO NOTHING;
SELECT setval('categories_id_seq', (SELECT max(id) FROM categories));

