-- Data contoh portal penjual (reference/screens/Penjual-*.jpg) untuk Dapur Beku Nusantara (Bu Ratna).
-- Harga distributor TIDAK diisi di seed (tampil sebagai [HARGA DISTRIBUTOR] sampai admin mengisinya).
-- Nomor PIRT/halal tidak diisi (placeholder). Idempoten: dilewati kalau riwayat dapur sudah ada.
DO $seed$
DECLARE
  k1       uuid := '11111111-0000-4000-8000-000000000001';
  p_dimsum uuid := '33333333-0000-4000-8000-000000000001';
  p_hakau  uuid := '33333333-0000-4000-8000-000000000005';
  p_lumpia uuid := '33333333-0000-4000-8000-000000000006';
  ratna    uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM kitchen_activity WHERE kitchen_id = k1) THEN
    RETURN;
  END IF;
  SELECT id INTO ratna FROM kitchen_members WHERE kitchen_id = k1 AND email = 'ratna@frosmart.test';

  -- Stok & pre-order (Penjual-ProdukStok.jpg): Hakau menipis + pre-order 3 hari, Lumpia habis + pre-order 2 hari.
  UPDATE products SET stock = 6, preorder_enabled = true, preorder_days = 3, preorder_max_per_order = 10, preorder_weekly_quota = 40 WHERE id = p_hakau;
  UPDATE products SET stock = 0, preorder_enabled = true, preorder_days = 2, preorder_max_per_order = 10, preorder_weekly_quota = 30 WHERE id = p_lumpia;
  UPDATE kitchens SET low_stock_threshold = 5 WHERE id = k1;

  INSERT INTO kitchen_activity (kitchen_id, product_id, actor_type, actor_name, message, created_at) VALUES
    (k1, p_lumpia, 'dapur', 'Bu Ratna', 'Lumpia Ayam Siap Goreng: stok 0, pre-order aktif (2 hari)', now() - interval '20 minutes'),
    (k1, p_dimsum, 'sistem', '', 'Dimsum Ayam Isi 20: stok 36 → 34 (pesanan)', now() - interval '1 hour 54 minutes'),
    (k1, p_hakau, 'admin', 'Admin Nadia', 'Hakau Udang disetujui & tayang', now() - interval '18 hours'),
    (k1, NULL, 'admin', 'Admin Nadia', 'Bakso Urat 500 gr perlu revisi', now() - interval '20 hours');

  INSERT INTO kitchen_notifications (kitchen_id, kind, title, body, link, created_at) VALUES
    (k1, 'produk', 'Hakau Udang disetujui', 'Sudah tayang di toko.', '/penjual/produk', now() - interval '18 hours'),
    (k1, 'produk', 'Bakso Urat 500 gr perlu revisi', 'Foto kemasan belum menampilkan label PIRT dan tanggal produksi.', '/penjual/produk', now() - interval '20 hours'),
    (k1, 'info', 'Jadwal jemput Sabtu maju', 'Kurir mitra logistik berpendingin menjemput pukul 09.00 hari Sabtu ini.', NULL, now() - interval '2 days');

  -- Pengajuan produk (menunggu & perlu revisi).
  IF ratna IS NOT NULL THEN
    INSERT INTO product_submissions (kitchen_id, payload, status, reject_reason, submitted_by, created_at, reviewed_at) VALUES
      (k1, jsonb_build_object('name','Dimsum Mentai 12 pcs','category_id',1,'net_weight','500 gr','storage_temp','−18 °C','stock',0,
         'description','Dimsum ayam dengan saus mentai, 12 pcs per pak.'), 'menunggu', NULL, ratna, now() - interval '5 hours', NULL),
      (k1, jsonb_build_object('name','Bakso Urat 500 gr','category_id',2,'net_weight','500 gr','storage_temp','−18 °C','stock',0,
         'description','Bakso urat sapi, isi ±25 butir.'), 'ditolak', 'Foto kemasan belum menampilkan label PIRT dan tanggal produksi.', ratna,
         now() - interval '1 day', now() - interval '20 hours');
  END IF;

  -- Riwayat pencairan (nominal contoh; bukti transfer diunggah admin saat membayar).
  INSERT INTO payout_requests (request_no, kitchen_id, amount, status, bank_snapshot, requested_by, requested_at, paid_at) VALUES
    ('PNC-0010', k1, 1250000, 'dibayar', '{"bank":"[NAMA BANK]","account_no":"[NOMOR REKENING]","account_name":"[NAMA PEMILIK REKENING]"}', ratna, now() - interval '22 days', now() - interval '21 days'),
    ('PNC-0011', k1, 980000, 'dibayar', '{"bank":"[NAMA BANK]","account_no":"[NOMOR REKENING]","account_name":"[NAMA PEMILIK REKENING]"}', ratna, now() - interval '15 days', now() - interval '14 days'),
    ('PNC-0012', k1, 1415000, 'dibayar', '{"bank":"[NAMA BANK]","account_no":"[NOMOR REKENING]","account_name":"[NAMA PEMILIK REKENING]"}', ratna, now() - interval '8 days', now() - interval '7 days')
  ON CONFLICT (request_no) DO NOTHING;
  PERFORM setval('payout_request_seq', greatest(12, (SELECT coalesce(max(substring(request_no from 5)::int), 0) FROM payout_requests)));
END
$seed$;
