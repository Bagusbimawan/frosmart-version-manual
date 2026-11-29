-- Pesanan contoh di setiap status (StatusPesanan--*, DaftarPesanan, antrean admin).
-- Waktu relatif terhadap saat seed dijalankan, jadi batas transfer & jadwal jemput selalu masuk akal.
-- No. resi memakai placeholder [NO. RESI DARI ADMIN] — nomor asli diisi admin.
-- Nomor 90xx dipakai supaya tidak bentrok dengan nomor urut pesanan asli.
-- Idempoten: kalau pesanan demo sudah ada, blok ini dilewati.
DO $seed$
DECLARE
  d    text := to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYMMDD');
  rina uuid := '44444444-0000-4000-8000-000000000001';
  addr jsonb;
  k1   uuid := '11111111-0000-4000-8000-000000000001'; -- Dapur Beku Nusantara
  k2   uuid := '11111111-0000-4000-8000-000000000002'; -- Frozen Corner Depok
  p_dimsum uuid := '33333333-0000-4000-8000-000000000001';
  p_bakso  uuid := '33333333-0000-4000-8000-000000000002';
  p_siomay uuid := '33333333-0000-4000-8000-000000000003';
  p_ayam   uuid := '33333333-0000-4000-8000-000000000004';
  p_hakau  uuid := '33333333-0000-4000-8000-000000000005';
  p_udang  uuid := '33333333-0000-4000-8000-000000000007';
  today11  timestamptz := date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta' + interval '11 hours';
  sinta uuid; hendra uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM orders WHERE id = 'dddddddd-0000-4000-8000-000000000001') THEN
    RETURN;
  END IF;
  SELECT jsonb_build_object('id', a.id, 'label', a.label, 'recipient', a.recipient, 'phone', a.phone,
           'phone_masked', '0812-xxxx-' || right(a.phone, 4), 'city_id', a.city_id, 'city', c.name, 'district', a.district,
           'postal_code', a.postal_code, 'address', a.address, 'courier_note', a.courier_note)
    INTO addr FROM addresses a JOIN cities c ON c.id = a.city_id WHERE a.id = '55555555-0000-4000-8000-000000000001';
  SELECT id INTO sinta FROM users WHERE name = 'Sinta Wulandari' LIMIT 1;
  SELECT id INTO hendra FROM users WHERE name = 'Hendra Kusuma' LIMIT 1;

  -- Bukti transfer & foto kiriman (file diunggah oleh seed.go ke bucket private).
  INSERT INTO uploads (id, bucket, object_key, purpose, mime, size_bytes, owner_type, owner_id, is_private, status, confirmed_at) VALUES
    ('eeeeeeee-0000-4000-8000-000000000001', 'frosmart-private', 'seed/demo/bukti-transfer-1.png', 'payment_proof', 'image/png', 1, 'user', rina, true, 'confirmed', now()),
    ('eeeeeeee-0000-4000-8000-000000000002', 'frosmart-private', 'seed/demo/bukti-transfer-2.png', 'payment_proof', 'image/png', 1, 'user', rina, true, 'confirmed', now()),
    ('eeeeeeee-0000-4000-8000-000000000003', 'frosmart-private', 'seed/demo/bukti-transfer-3.png', 'payment_proof', 'image/png', 1, 'user', rina, true, 'confirmed', now()),
    ('eeeeeeee-0000-4000-8000-000000000004', 'frosmart-private', 'seed/demo/bukti-transfer-4.png', 'payment_proof', 'image/png', 1, 'user', coalesce(sinta, rina), true, 'confirmed', now()),
    ('eeeeeeee-0000-4000-8000-000000000005', 'frosmart-private', 'seed/demo/bukti-transfer-5.png', 'payment_proof', 'image/png', 1, 'user', coalesce(hendra, rina), true, 'confirmed', now()),
    ('eeeeeeee-0000-4000-8000-000000000011', 'frosmart-private', 'seed/demo/proof-paket.jpg', 'shipment_photo', 'image/jpeg', 1, 'admin', NULL, true, 'confirmed', now()),
    ('eeeeeeee-0000-4000-8000-000000000012', 'frosmart-private', 'seed/demo/proof-box.jpg', 'shipment_photo', 'image/jpeg', 1, 'admin', NULL, true, 'confirmed', now()),
    ('eeeeeeee-0000-4000-8000-000000000013', 'frosmart-private', 'seed/demo/proof-kurir.jpg', 'shipment_photo', 'image/jpeg', 1, 'admin', NULL, true, 'confirmed', now())
  ON CONFLICT (id) DO NOTHING;

  -- 1) Menunggu pembayaran
  INSERT INTO orders (id, order_no, user_id, address_snapshot, subtotal, shipping_total, unique_code, total_transfer, payment_status, pay_deadline, created_at)
  VALUES ('dddddddd-0000-4000-8000-000000000001', 'ORD-' || d || '-9011', rina, addr, 108000, 18000, 284, 126284, 'menunggu_pembayaran', now() + interval '21 hours', now() - interval '3 hours');
  INSERT INTO shipments (id, order_id, kitchen_id, seq, shipping_charged, ship_weight_grams, duration_minutes) VALUES
    ('dddddddd-1000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', k2, 1, 18000, 1400, 120);
  INSERT INTO order_items (order_id, shipment_id, product_id, product_name, variant_label, unit_price, qty, ship_weight_grams, position) VALUES
    ('dddddddd-0000-4000-8000-000000000001', 'dddddddd-1000-4000-8000-000000000001', p_siomay, 'Siomay Ikan Tenggiri', '500 gr', 54000, 2, 1400, 0);
  INSERT INTO order_events (order_id, actor_type, actor_id, type, message, at) VALUES
    ('dddddddd-0000-4000-8000-000000000001', 'pembeli', rina, 'dibuat', 'Pesanan dibuat. Menunggu transfer Rp126.284.', now() - interval '3 hours');

  -- 2) Menunggu verifikasi
  INSERT INTO orders (id, order_no, user_id, address_snapshot, subtotal, shipping_total, unique_code, total_transfer, payment_status, pay_deadline, created_at)
  VALUES ('dddddddd-0000-4000-8000-000000000002', 'ORD-' || d || '-9042', rina, addr, 135000, 18000, 412, 153412, 'menunggu_verifikasi', now() + interval '14 hours', now() - interval '10 hours');
  INSERT INTO shipments (id, order_id, kitchen_id, seq, shipping_charged, ship_weight_grams, duration_minutes) VALUES
    ('dddddddd-1000-4000-8000-000000000002', 'dddddddd-0000-4000-8000-000000000002', k1, 1, 18000, 1800, 120);
  INSERT INTO order_items (order_id, shipment_id, product_id, product_name, variant_label, unit_price, qty, ship_weight_grams, position) VALUES
    ('dddddddd-0000-4000-8000-000000000002', 'dddddddd-1000-4000-8000-000000000002', p_bakso, 'Bakso Sapi Premium', '500 gr', 45000, 3, 1800, 0);
  INSERT INTO payment_proofs (order_id, upload_id, sender_bank, sender_name, amount_claimed, dest_bank_account_id, created_at) VALUES
    ('dddddddd-0000-4000-8000-000000000002', 'eeeeeeee-0000-4000-8000-000000000001', 'BCA', 'Rina Marlina', 153412, 1, now() - interval '42 minutes');
  INSERT INTO order_events (order_id, actor_type, actor_id, type, message, at) VALUES
    ('dddddddd-0000-4000-8000-000000000002', 'pembeli', rina, 'dibuat', 'Pesanan dibuat. Menunggu transfer Rp153.412.', now() - interval '10 hours'),
    ('dddddddd-0000-4000-8000-000000000002', 'pembeli', rina, 'bukti_dikirim', 'Bukti transfer dikirim: Rp153.412 dari Rina Marlina (BCA).', now() - interval '42 minutes');

  -- 3) Bukti ditolak
  INSERT INTO orders (id, order_no, user_id, address_snapshot, subtotal, shipping_total, unique_code, total_transfer, payment_status, pay_deadline, created_at)
  VALUES ('dddddddd-0000-4000-8000-000000000003', 'ORD-' || d || '-9045', rina, addr, 62000, 18000, 137, 80137, 'bukti_ditolak', now() + interval '19 hours', now() - interval '5 hours');
  INSERT INTO shipments (id, order_id, kitchen_id, seq, shipping_charged, ship_weight_grams, duration_minutes) VALUES
    ('dddddddd-1000-4000-8000-000000000003', 'dddddddd-0000-4000-8000-000000000003', k1, 1, 18000, 600, 120);
  INSERT INTO order_items (order_id, shipment_id, product_id, product_name, variant_label, unit_price, qty, ship_weight_grams, position) VALUES
    ('dddddddd-0000-4000-8000-000000000003', 'dddddddd-1000-4000-8000-000000000003', p_dimsum, 'Dimsum Ayam Isi 20', '500 gr', 62000, 1, 600, 0);
  INSERT INTO payment_proofs (order_id, upload_id, sender_bank, sender_name, amount_claimed, status, reject_reason, reject_note, reviewed_at, created_at) VALUES
    ('dddddddd-0000-4000-8000-000000000003', 'eeeeeeee-0000-4000-8000-000000000002', 'BCA', 'Rina Marlina', 80000, 'ditolak', 'Nominal kurang dari tagihan',
     'Nominal yang masuk Rp80.000, kurang Rp137 dari tagihan. Silakan transfer kekurangannya lalu unggah kedua bukti.', now() - interval '4 hours', now() - interval '4 hours 30 minutes');
  INSERT INTO order_events (order_id, actor_type, actor_id, type, message, at) VALUES
    ('dddddddd-0000-4000-8000-000000000003', 'pembeli', rina, 'dibuat', 'Pesanan dibuat. Menunggu transfer Rp80.137.', now() - interval '5 hours'),
    ('dddddddd-0000-4000-8000-000000000003', 'pembeli', rina, 'bukti_dikirim', 'Bukti transfer dikirim: Rp80.000 dari Rina Marlina (BCA).', now() - interval '4 hours 30 minutes'),
    ('dddddddd-0000-4000-8000-000000000003', 'admin', NULL, 'bukti_ditolak', 'Bukti transfer ditolak: nominal kurang Rp137.', now() - interval '4 hours');

  -- 4) Pembayaran diterima (menunggu jadwal jemput)
  INSERT INTO orders (id, order_no, user_id, address_snapshot, subtotal, shipping_total, unique_code, total_transfer, payment_status, pay_deadline, paid_at, created_at)
  VALUES ('dddddddd-0000-4000-8000-000000000004', 'ORD-' || d || '-9031', rina, addr, 124000, 18000, 219, 142219, 'dibayar', now() + interval '20 hours', now() - interval '2 hours', now() - interval '4 hours');
  INSERT INTO shipments (id, order_id, kitchen_id, seq, shipping_charged, ship_weight_grams, duration_minutes, pickup_at) VALUES
    ('dddddddd-1000-4000-8000-000000000004', 'dddddddd-0000-4000-8000-000000000004', k1, 1, 18000, 1200, 120, today11 + interval '1 day');
  INSERT INTO order_items (order_id, shipment_id, product_id, product_name, variant_label, unit_price, qty, ship_weight_grams, position) VALUES
    ('dddddddd-0000-4000-8000-000000000004', 'dddddddd-1000-4000-8000-000000000004', p_dimsum, 'Dimsum Ayam Isi 20', '500 gr', 62000, 2, 1200, 0);
  INSERT INTO payment_proofs (order_id, upload_id, sender_bank, sender_name, amount_claimed, status, mutation_checked, reviewed_at, created_at) VALUES
    ('dddddddd-0000-4000-8000-000000000004', 'eeeeeeee-0000-4000-8000-000000000003', 'Mandiri', 'Rina Marlina', 142219, 'diterima', true, now() - interval '2 hours', now() - interval '2 hours 30 minutes');
  INSERT INTO order_events (order_id, actor_type, actor_id, type, message, at) VALUES
    ('dddddddd-0000-4000-8000-000000000004', 'pembeli', rina, 'dibuat', 'Pesanan dibuat. Menunggu transfer Rp142.219.', now() - interval '4 hours'),
    ('dddddddd-0000-4000-8000-000000000004', 'pembeli', rina, 'bukti_dikirim', 'Bukti transfer dikirim: Rp142.219 dari Rina Marlina (Mandiri).', now() - interval '2 hours 30 minutes'),
    ('dddddddd-0000-4000-8000-000000000004', 'admin', NULL, 'dibayar', 'Pembayaran Rp142.219 diterima. Pesanan diteruskan ke 1 dapur.', now() - interval '2 hours');

  -- 5) Dikemas (2 kiriman)
  INSERT INTO orders (id, order_no, user_id, address_snapshot, subtotal, shipping_total, unique_code, total_transfer, payment_status, pay_deadline, paid_at, created_at)
  VALUES ('dddddddd-0000-4000-8000-000000000005', 'ORD-' || d || '-9033', rina, addr, 106000, 36000, 305, 142305, 'dibayar', now(), now() - interval '20 hours', now() - interval '22 hours');
  INSERT INTO shipments (id, order_id, kitchen_id, seq, status, shipping_charged, ship_weight_grams, duration_minutes, pickup_at, packed_at) VALUES
    ('dddddddd-1000-4000-8000-000000000005', 'dddddddd-0000-4000-8000-000000000005', k1, 1, 'dikemas', 18000, 600, 120, today11, now() - interval '1 hour'),
    ('dddddddd-1000-4000-8000-000000000006', 'dddddddd-0000-4000-8000-000000000005', k2, 2, 'dikemas', 18000, 700, 120, today11 + interval '2 hours', now() - interval '1 hour');
  INSERT INTO order_items (order_id, shipment_id, product_id, product_name, variant_label, unit_price, qty, ship_weight_grams, position) VALUES
    ('dddddddd-0000-4000-8000-000000000005', 'dddddddd-1000-4000-8000-000000000005', p_hakau, 'Hakau Udang', '', 58000, 1, 600, 0),
    ('dddddddd-0000-4000-8000-000000000005', 'dddddddd-1000-4000-8000-000000000006', p_ayam, 'Ayam Ungkep Bumbu Kuning', '', 48000, 1, 700, 1);
  INSERT INTO order_events (order_id, actor_type, actor_id, type, message, at) VALUES
    ('dddddddd-0000-4000-8000-000000000005', 'pembeli', rina, 'dibuat', 'Pesanan dibuat. Menunggu transfer Rp142.305.', now() - interval '22 hours'),
    ('dddddddd-0000-4000-8000-000000000005', 'admin', NULL, 'dibayar', 'Pembayaran Rp142.305 diterima. Pesanan diteruskan ke 2 dapur.', now() - interval '20 hours'),
    ('dddddddd-0000-4000-8000-000000000005', 'admin', NULL, 'dikemas', 'Dapur mulai mengemas dengan box berpendingin + ice gel.', now() - interval '1 hour');

  -- 6) Dikirim · 1 dari 2
  INSERT INTO orders (id, order_no, user_id, address_snapshot, subtotal, shipping_total, unique_code, total_transfer, payment_status, pay_deadline, paid_at, created_at)
  VALUES ('dddddddd-0000-4000-8000-000000000006', 'ORD-' || d || '-9007', rina, addr, 223000, 36000, 137, 259137, 'dibayar', now(), now() - interval '19 hours', now() - interval '20 hours');
  INSERT INTO shipments (id, order_id, kitchen_id, seq, status, shipping_charged, ship_weight_grams, duration_minutes, pickup_at, packed_at, shipped_at,
                         tracking_no, courier_name, courier_phone, courier_cost_actual, eta, eta_end) VALUES
    ('dddddddd-1000-4000-8000-000000000007', 'dddddddd-0000-4000-8000-000000000006', k1, 1, 'dikirim', 18000, 1800, 120, now() - interval '50 minutes', now() - interval '2 hours',
     now() - interval '50 minutes', '[NO. RESI DARI ADMIN]', 'Andi', '6281200005521', 16500, date_trunc('hour', now()) + interval '1 hour', date_trunc('hour', now()) + interval '3 hours'),
    ('dddddddd-1000-4000-8000-000000000008', 'dddddddd-0000-4000-8000-000000000006', k2, 2, 'dikemas', 18000, 700, 120, today11 + interval '2 hours', now() - interval '2 hours',
     NULL, NULL, NULL, NULL, NULL, NULL, NULL);
  INSERT INTO order_items (order_id, shipment_id, product_id, product_name, variant_label, unit_price, qty, ship_weight_grams, position) VALUES
    ('dddddddd-0000-4000-8000-000000000006', 'dddddddd-1000-4000-8000-000000000007', p_dimsum, 'Dimsum Ayam Isi 20', '500 gr', 62000, 2, 1200, 0),
    ('dddddddd-0000-4000-8000-000000000006', 'dddddddd-1000-4000-8000-000000000007', p_bakso, 'Bakso Sapi Premium', '500 gr', 45000, 1, 600, 1),
    ('dddddddd-0000-4000-8000-000000000006', 'dddddddd-1000-4000-8000-000000000008', p_siomay, 'Siomay Ikan Tenggiri', '500 gr', 54000, 1, 700, 2);
  INSERT INTO shipment_temp_logs (shipment_id, stage, temp_c, at) VALUES
    ('dddddddd-1000-4000-8000-000000000007', 'jemput', -19.2, now() - interval '50 minutes'),
    ('dddddddd-1000-4000-8000-000000000007', 'perjalanan', -18.9, now() - interval '20 minutes');
  INSERT INTO shipment_photos (shipment_id, kind, upload_id) VALUES
    ('dddddddd-1000-4000-8000-000000000007', 'dapur_segel', 'eeeeeeee-0000-4000-8000-000000000011'),
    ('dddddddd-1000-4000-8000-000000000007', 'di_box', 'eeeeeeee-0000-4000-8000-000000000012');
  INSERT INTO payment_proofs (order_id, upload_id, sender_bank, sender_name, amount_claimed, status, mutation_checked, reviewed_at, created_at, dest_bank_account_id) VALUES
    ('dddddddd-0000-4000-8000-000000000006', 'eeeeeeee-0000-4000-8000-000000000003', 'BCA', 'Rina Marlina', 259137, 'diterima', true, now() - interval '19 hours', now() - interval '19 hours 30 minutes', 1);
  INSERT INTO order_events (order_id, actor_type, actor_id, type, message, at) VALUES
    ('dddddddd-0000-4000-8000-000000000006', 'pembeli', rina, 'dibuat', 'Pesanan dibuat. Nominal transfer Rp259.137 (kode unik 137).', now() - interval '20 hours'),
    ('dddddddd-0000-4000-8000-000000000006', 'pembeli', rina, 'bukti_dikirim', 'Bukti transfer dikirim dari BCA a.n. Rina Marlina.', now() - interval '19 hours 30 minutes'),
    ('dddddddd-0000-4000-8000-000000000006', 'admin', NULL, 'dibayar', 'Pembayaran diterima oleh admin. Pesanan diteruskan ke 2 dapur.', now() - interval '19 hours'),
    ('dddddddd-0000-4000-8000-000000000006', 'admin', NULL, 'dikemas', 'Dapur mulai mengemas dengan box berpendingin + ice gel.', now() - interval '2 hours'),
    ('dddddddd-0000-4000-8000-000000000006', 'admin', NULL, 'dikirim', 'Kiriman 1 dijemput kurir. Suhu saat jemput −19,2 °C.', now() - interval '50 minutes');

  -- 7) Sudah sampai
  INSERT INTO orders (id, order_no, user_id, address_snapshot, subtotal, shipping_total, unique_code, total_transfer, payment_status, pay_deadline, paid_at, created_at)
  VALUES ('dddddddd-0000-4000-8000-000000000007', 'ORD-' || d || '-9050', rina, addr, 54000, 18000, 451, 72451, 'dibayar', now(), now() - interval '26 hours', now() - interval '27 hours');
  INSERT INTO shipments (id, order_id, kitchen_id, seq, status, shipping_charged, ship_weight_grams, duration_minutes, pickup_at, packed_at, shipped_at, delivered_at, delivered_by_type,
                         tracking_no, courier_name, courier_phone) VALUES
    ('dddddddd-1000-4000-8000-000000000009', 'dddddddd-0000-4000-8000-000000000007', k2, 1, 'diterima', 18000, 700, 120, now() - interval '5 hours', now() - interval '6 hours',
     now() - interval '5 hours', now() - interval '3 hours', 'admin', '[NO. RESI DARI ADMIN]', 'Budi', '6281200007788');
  INSERT INTO order_items (order_id, shipment_id, product_id, product_name, variant_label, unit_price, qty, ship_weight_grams, position) VALUES
    ('dddddddd-0000-4000-8000-000000000007', 'dddddddd-1000-4000-8000-000000000009', p_siomay, 'Siomay Ikan Tenggiri', '500 gr', 54000, 1, 700, 0);
  INSERT INTO shipment_temp_logs (shipment_id, stage, temp_c, at) VALUES
    ('dddddddd-1000-4000-8000-000000000009', 'jemput', -19.0, now() - interval '5 hours'),
    ('dddddddd-1000-4000-8000-000000000009', 'tiba', -18.4, now() - interval '3 hours');
  INSERT INTO shipment_photos (shipment_id, kind, upload_id) VALUES
    ('dddddddd-1000-4000-8000-000000000009', 'dapur_segel', 'eeeeeeee-0000-4000-8000-000000000011'),
    ('dddddddd-1000-4000-8000-000000000009', 'di_box', 'eeeeeeee-0000-4000-8000-000000000012'),
    ('dddddddd-1000-4000-8000-000000000009', 'serah', 'eeeeeeee-0000-4000-8000-000000000013');
  INSERT INTO order_events (order_id, actor_type, actor_id, type, message, at) VALUES
    ('dddddddd-0000-4000-8000-000000000007', 'pembeli', rina, 'dibuat', 'Pesanan dibuat. Menunggu transfer Rp72.451.', now() - interval '27 hours'),
    ('dddddddd-0000-4000-8000-000000000007', 'admin', NULL, 'dibayar', 'Pembayaran diterima oleh admin. Pesanan diteruskan ke 1 dapur.', now() - interval '26 hours'),
    ('dddddddd-0000-4000-8000-000000000007', 'admin', NULL, 'dikirim', 'Kiriman 1 dijemput kurir. Suhu saat jemput −19,0 °C.', now() - interval '5 hours'),
    ('dddddddd-0000-4000-8000-000000000007', 'admin', NULL, 'diterima', 'Kiriman diterima di alamat. Suhu saat tiba −18,4 °C.', now() - interval '3 hours');

  -- 8) Dibatalkan otomatis (lewat batas transfer)
  INSERT INTO orders (id, order_no, user_id, address_snapshot, subtotal, shipping_total, unique_code, total_transfer, payment_status, pay_deadline,
                      cancelled_reason, cancelled_by_type, created_at)
  VALUES ('dddddddd-0000-4000-8000-000000000008', 'ORD-' || d || '-9004', rina, addr, 78000, 18000, 318, 96318, 'kadaluarsa', now() - interval '2 days',
          'Lewat batas transfer', 'sistem', now() - interval '3 days');
  INSERT INTO shipments (id, order_id, kitchen_id, seq, status, shipping_charged, ship_weight_grams, duration_minutes) VALUES
    ('dddddddd-1000-4000-8000-000000000010', 'dddddddd-0000-4000-8000-000000000008', '11111111-0000-4000-8000-000000000003', 1, 'dibatalkan', 18000, 600, 120);
  INSERT INTO order_items (order_id, shipment_id, product_id, product_name, variant_label, unit_price, qty, ship_weight_grams, position) VALUES
    ('dddddddd-0000-4000-8000-000000000008', 'dddddddd-1000-4000-8000-000000000010', p_udang, 'Udang Vaname Kupas', '500 gr', 78000, 1, 600, 0);
  INSERT INTO order_events (order_id, actor_type, actor_id, type, message, at) VALUES
    ('dddddddd-0000-4000-8000-000000000008', 'pembeli', rina, 'dibuat', 'Pesanan dibuat. Nominal transfer Rp96.318 (kode unik 318).', now() - interval '3 days'),
    ('dddddddd-0000-4000-8000-000000000008', 'sistem', NULL, 'kadaluarsa', 'Dibatalkan otomatis: lewat batas waktu transfer.', now() - interval '2 days');

  -- Antrean verifikasi dari pembeli lain (nominal cocok & selisih).
  IF sinta IS NOT NULL THEN
    INSERT INTO orders (id, order_no, user_id, address_snapshot, subtotal, shipping_total, unique_code, total_transfer, payment_status, pay_deadline, created_at)
    VALUES ('dddddddd-0000-4000-8000-000000000009', 'ORD-' || d || '-9006', sinta, addr, 124000, 18000, 284, 142284, 'menunggu_verifikasi', now() + interval '20 hours', now() - interval '1 hour');
    INSERT INTO shipments (id, order_id, kitchen_id, seq, shipping_charged, ship_weight_grams, duration_minutes) VALUES
      ('dddddddd-1000-4000-8000-000000000011', 'dddddddd-0000-4000-8000-000000000009', k1, 1, 18000, 1200, 120);
    INSERT INTO order_items (order_id, shipment_id, product_id, product_name, variant_label, unit_price, qty, ship_weight_grams, position) VALUES
      ('dddddddd-0000-4000-8000-000000000009', 'dddddddd-1000-4000-8000-000000000011', p_dimsum, 'Dimsum Ayam Isi 20', '500 gr', 62000, 2, 1200, 0);
    INSERT INTO payment_proofs (order_id, upload_id, sender_bank, sender_name, amount_claimed, created_at) VALUES
      ('dddddddd-0000-4000-8000-000000000009', 'eeeeeeee-0000-4000-8000-000000000004', 'BNI', 'Sinta Wulandari', 142000, now() - interval '18 minutes');
    INSERT INTO order_events (order_id, actor_type, actor_id, type, message, at) VALUES
      ('dddddddd-0000-4000-8000-000000000009', 'pembeli', sinta, 'dibuat', 'Pesanan dibuat. Menunggu transfer Rp142.284.', now() - interval '1 hour'),
      ('dddddddd-0000-4000-8000-000000000009', 'pembeli', sinta, 'bukti_dikirim', 'Bukti transfer dikirim: Rp142.000 dari Sinta Wulandari (BNI).', now() - interval '18 minutes');
  END IF;
  IF hendra IS NOT NULL THEN
    INSERT INTO orders (id, order_no, user_id, address_snapshot, subtotal, shipping_total, unique_code, total_transfer, payment_status, pay_deadline, created_at)
    VALUES ('dddddddd-0000-4000-8000-000000000010', 'ORD-' || d || '-9005', hendra, addr, 170000, 18000, 403, 188403, 'menunggu_verifikasi', now() + interval '22 hours', now() - interval '40 minutes');
    INSERT INTO shipments (id, order_id, kitchen_id, seq, shipping_charged, ship_weight_grams, duration_minutes) VALUES
      ('dddddddd-1000-4000-8000-000000000012', 'dddddddd-0000-4000-8000-000000000010', k1, 1, 18000, 1800, 120);
    INSERT INTO order_items (order_id, shipment_id, product_id, product_name, variant_label, unit_price, qty, ship_weight_grams, position) VALUES
      ('dddddddd-0000-4000-8000-000000000010', 'dddddddd-1000-4000-8000-000000000012', p_hakau, 'Hakau Udang', '', 58000, 2, 1200, 0),
      ('dddddddd-0000-4000-8000-000000000010', 'dddddddd-1000-4000-8000-000000000012', p_bakso, 'Bakso Sapi Premium', '500 gr', 45000, 1, 600, 1);
    INSERT INTO payment_proofs (order_id, upload_id, sender_bank, sender_name, amount_claimed, created_at) VALUES
      ('dddddddd-0000-4000-8000-000000000010', 'eeeeeeee-0000-4000-8000-000000000005', 'BRI', 'Hendra Kusuma', 188403, now() - interval '5 minutes');
    INSERT INTO order_events (order_id, actor_type, actor_id, type, message, at) VALUES
      ('dddddddd-0000-4000-8000-000000000010', 'pembeli', hendra, 'dibuat', 'Pesanan dibuat. Menunggu transfer Rp188.403.', now() - interval '40 minutes'),
      ('dddddddd-0000-4000-8000-000000000010', 'pembeli', hendra, 'bukti_dikirim', 'Bukti transfer dikirim: Rp188.403 dari Hendra Kusuma (BRI).', now() - interval '5 minutes');
  END IF;

  -- Komplain & ulasan contoh (Admin-Komplain, Admin-Pembeli--ulasan).
  IF sinta IS NOT NULL AND hendra IS NOT NULL THEN
    -- Sinta: siomay tiba mencair → komplain baru.
    INSERT INTO orders (id, order_no, user_id, address_snapshot, subtotal, shipping_total, unique_code, total_transfer, payment_status, pay_deadline, paid_at, created_at)
    VALUES ('dddddddd-0000-4000-8000-000000000011', 'ORD-' || d || '-9061', sinta, addr, 54000, 18000, 122, 72122, 'dibayar', now(), now() - interval '9 hours', now() - interval '10 hours');
    INSERT INTO shipments (id, order_id, kitchen_id, seq, status, shipping_charged, ship_weight_grams, duration_minutes, pickup_at, shipped_at, delivered_at, delivered_by_type, courier_name, courier_phone, tracking_no, courier_cost_actual)
    VALUES ('dddddddd-1000-4000-8000-000000000013', 'dddddddd-0000-4000-8000-000000000011', k2, 1, 'bermasalah', 18000, 700, 120, now() - interval '6 hours', now() - interval '6 hours',
            now() - interval '1 hour 40 minutes', 'pembeli', 'Rudi', '6281300001190', '[NO. RESI DARI ADMIN]', 17000);
    INSERT INTO order_items (id, order_id, shipment_id, product_id, product_name, variant_label, unit_price, qty, ship_weight_grams, position)
    VALUES ('dddddddd-2000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000011', 'dddddddd-1000-4000-8000-000000000013', p_siomay, 'Siomay Ikan Tenggiri', '500 gr', 54000, 1, 700, 0);
    INSERT INTO shipment_temp_logs (shipment_id, stage, temp_c, at) VALUES
      ('dddddddd-1000-4000-8000-000000000013', 'jemput', -18.7, now() - interval '6 hours'),
      ('dddddddd-1000-4000-8000-000000000013', 'perjalanan', -15.1, now() - interval '4 hours'),
      ('dddddddd-1000-4000-8000-000000000013', 'tiba', -4.0, now() - interval '1 hour 40 minutes');
    INSERT INTO uploads (id, bucket, object_key, purpose, mime, size_bytes, owner_type, owner_id, is_private, status, confirmed_at) VALUES
      ('eeeeeeee-0000-4000-8000-000000000021', 'frosmart-private', 'seed/demo/komplain/proof-paket.jpg', 'complaint_photo', 'image/jpeg', 1, 'user', sinta, true, 'confirmed', now()),
      ('eeeeeeee-0000-4000-8000-000000000022', 'frosmart-private', 'seed/demo/komplain/proof-box.jpg', 'complaint_photo', 'image/jpeg', 1, 'user', sinta, true, 'confirmed', now())
    ON CONFLICT DO NOTHING;
    INSERT INTO complaints (id, complaint_no, order_id, shipment_id, user_id, category, message, temp_reported_c, affected_item_ids, status, due_at, created_at)
    VALUES ('dddddddd-3000-4000-8000-000000000001', 'KMP-' || d || '-9012', 'dddddddd-0000-4000-8000-000000000011', 'dddddddd-1000-4000-8000-000000000013', sinta,
            'Produk mencair saat tiba', 'Paket sampai jam 15.40, siomaynya sudah lembek dan box-nya berembun. Ice gel sudah cair semua.', -4.0,
            ARRAY['dddddddd-2000-4000-8000-000000000001'::uuid], 'baru', now() + interval '22 hours', now() - interval '1 hour 30 minutes');
    INSERT INTO complaint_photos (complaint_id, upload_id) VALUES
      ('dddddddd-3000-4000-8000-000000000001', 'eeeeeeee-0000-4000-8000-000000000021'),
      ('dddddddd-3000-4000-8000-000000000001', 'eeeeeeee-0000-4000-8000-000000000022');
    INSERT INTO order_events (order_id, actor_type, actor_id, type, message, at) VALUES
      ('dddddddd-0000-4000-8000-000000000011', 'pembeli', sinta, 'komplain', 'Pembeli melaporkan masalah kiriman 1: Produk mencair saat tiba.', now() - interval '1 hour 30 minutes');

    -- Hendra: bakso selesai → ulasan 2 bintang menunggu tinjau; Sinta & Rina: ulasan lain.
    INSERT INTO orders (id, order_no, user_id, address_snapshot, subtotal, shipping_total, unique_code, total_transfer, payment_status, pay_deadline, paid_at, completed_at, created_at)
    VALUES ('dddddddd-0000-4000-8000-000000000012', 'ORD-' || d || '-9062', hendra, addr, 152000, 36000, 233, 188233, 'dibayar', now(), now() - interval '4 days', now() - interval '1 day', now() - interval '4 days');
    INSERT INTO shipments (id, order_id, kitchen_id, seq, status, shipping_charged, ship_weight_grams, duration_minutes, delivered_at, completed_at)
    VALUES ('dddddddd-1000-4000-8000-000000000014', 'dddddddd-0000-4000-8000-000000000012', k1, 1, 'selesai', 18000, 600, 120, now() - interval '3 days', now() - interval '1 day'),
           ('dddddddd-1000-4000-8000-000000000015', 'dddddddd-0000-4000-8000-000000000012', k2, 2, 'selesai', 18000, 700, 120, now() - interval '3 days', now() - interval '1 day');
    INSERT INTO order_items (id, order_id, shipment_id, product_id, product_name, variant_label, unit_price, qty, ship_weight_grams, position) VALUES
      ('dddddddd-2000-4000-8000-000000000002', 'dddddddd-0000-4000-8000-000000000012', 'dddddddd-1000-4000-8000-000000000014', p_bakso, 'Bakso Sapi Premium', '500 gr', 45000, 1, 600, 0),
      ('dddddddd-2000-4000-8000-000000000003', 'dddddddd-0000-4000-8000-000000000012', 'dddddddd-1000-4000-8000-000000000014', p_dimsum, 'Dimsum Ayam Isi 20', '500 gr', 62000, 1, 600, 1),
      ('dddddddd-2000-4000-8000-000000000004', 'dddddddd-0000-4000-8000-000000000012', 'dddddddd-1000-4000-8000-000000000015', p_siomay, 'Siomay Ikan Tenggiri', '500 gr', 45000, 1, 700, 2);
    INSERT INTO reviews (order_item_id, product_id, user_id, rating, tags, body, photo_upload_ids, status, flag_reason, created_at) VALUES
      ('dddddddd-2000-4000-8000-000000000004', p_siomay, sinta, 5, ARRAY['Tiba masih beku','Rasa enak'], 'Sampai masih keras beku, kulitnya lembut. Anak-anak suka banget.',
       ARRAY['eeeeeeee-0000-4000-8000-000000000021'::uuid, 'eeeeeeee-0000-4000-8000-000000000022'::uuid], 'tinjau', NULL, now() - interval '5 hours'),
      ('dddddddd-2000-4000-8000-000000000002', p_bakso, hendra, 2, '{}', 'Rasanya oke tapi datangnya telat 3 jam, bakso agak lembek. Tolong kurirnya diperbaiki.', '{}', 'tinjau', NULL, now() - interval '4 hours'),
      ('dddddddd-2000-4000-8000-000000000003', p_dimsum, hendra, 5, '{}', 'Enak! Mau pesan banyak langsung aja WA saya di 0857 1234 5678.', '{}', 'tinjau', 'berisi nomor telepon', now() - interval '3 hours');
  END IF;

  -- Notifikasi pembeli (sebagian belum dibaca).
  INSERT INTO notifications (user_id, kind, title, body, link, read_at, created_at) VALUES
    (rina, 'pengiriman', 'Kiriman 1 sedang diantar', 'ORD-' || d || '-9007 · Kurir Andi menuju alamatmu. Suhu saat jemput −19,2 °C.', '/pesanan/ORD-' || d || '-9007', NULL, now() - interval '48 minutes'),
    (rina, 'pembayaran', 'Segera transfer Rp126.284', 'ORD-' || d || '-9011 · Transfer tepat sampai 3 digit terakhir sebelum batas waktu.', '/bayar/ORD-' || d || '-9011', NULL, now() - interval '3 hours'),
    (rina, 'pengiriman', 'Pesanan sedang dikemas', 'ORD-' || d || '-9033 · Dapur Beku Nusantara dan Frozen Corner Depok mulai mengemas pesananmu.', '/pesanan/ORD-' || d || '-9033', NULL, now() - interval '1 hour'),
    (rina, 'pembayaran', 'Pembayaran diterima', 'ORD-' || d || '-9007 · Rp259.137 sudah kami terima dan pesanan diteruskan ke dapur.', '/pesanan/ORD-' || d || '-9007', now() - interval '18 hours', now() - interval '19 hours'),
    (rina, 'pembayaran', 'Bukti transfer perlu diganti', 'ORD-' || d || '-9045 · Nominal masuk kurang Rp137. Unggah bukti kekurangannya sebelum batas waktu.', '/bayar/ORD-' || d || '-9045/status', now() - interval '3 hours', now() - interval '4 hours'),
    (rina, 'pesanan', 'Pesanan dibatalkan', 'ORD-' || d || '-9004 · Lewat batas waktu transfer. Tidak ada dana terpotong.', '/pesanan/ORD-' || d || '-9004', now() - interval '1 day', now() - interval '2 days');

  PERFORM setval('order_no_seq', greatest((SELECT last_value FROM order_no_seq), 100));
END
$seed$;
