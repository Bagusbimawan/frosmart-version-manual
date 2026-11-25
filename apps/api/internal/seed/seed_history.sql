-- Riwayat contoh: pesanan yang sudah selesai + ulasan (Produk--belum.jpg, Dapur.jpg, Akun--ulasan.jpg)
-- dan log pencarian (Cari--saran.jpg). Semua CONTOH. Idempoten.

-- Tarif contoh untuk kota tambahan
INSERT INTO shipping_rates (origin_city_id, dest_city_id, price, courier_cost_min, courier_cost_max, duration_minutes) VALUES
  (3, 8, 22000, 18000, 20000, 150), (7, 8, 16000, 14000, 16000,  90),
  (3, 9, 18000, 15000, 17000, 120), (7, 9, 18000, 15000, 17000, 120)
ON CONFLICT (origin_city_id, dest_city_id) DO NOTHING;

-- Pembeli lain (tanpa akun login) yang menulis ulasan
INSERT INTO users (id, name, phone) VALUES
  ('44444444-0000-4000-8000-000000000002', 'Sinta Wulandari', '6281200005566'),
  ('44444444-0000-4000-8000-000000000003', 'Hendra Kusuma',   '6281200007788')
ON CONFLICT (id) DO NOTHING;

-- Pesanan selesai. Uang dalam rupiah; waktu UTC (WIB − 7 jam).
INSERT INTO orders (id, order_no, user_id, address_snapshot, subtotal, shipping_total, unique_code, total_transfer,
                    payment_status, pay_deadline, paid_at, completed_at, created_at) VALUES
  ('77777777-0000-4000-8000-000000000001', 'ORD-241105-0002', '44444444-0000-4000-8000-000000000001',
   '{"label":"Rumah","recipient":"Rina Marlina","phone":"6281200003390","city_id":1,"city":"Jakarta Selatan","address":"Jl. Kemang Selatan VIII No. 14, Bangka, Mampang Prapatan","postal_code":"12730"}',
   169000, 18000, 214, 187214, 'dibayar', '2026-11-06 03:00:00+00', '2026-11-05 07:30:00+00', '2026-11-08 05:00:00+00', '2026-11-05 03:00:00+00'),
  ('77777777-0000-4000-8000-000000000002', 'ORD-241118-0009', '44444444-0000-4000-8000-000000000001',
   '{"label":"Rumah","recipient":"Rina Marlina","phone":"6281200003390","city_id":1,"city":"Jakarta Selatan","address":"Jl. Kemang Selatan VIII No. 14, Bangka, Mampang Prapatan","postal_code":"12730"}',
   54000, 18000, 321, 72321, 'dibayar', '2026-11-19 02:00:00+00', '2026-11-18 04:10:00+00', '2026-11-21 08:00:00+00', '2026-11-18 02:00:00+00'),
  ('77777777-0000-4000-8000-000000000003', 'ORD-241117-0004', '44444444-0000-4000-8000-000000000002',
   '{"label":"Rumah","recipient":"Sinta Wulandari","phone":"6281200005566","city_id":1,"city":"Jakarta Selatan","address":"Jl. Ampera Raya No. 9","postal_code":"12550"}',
   124000, 18000, 88, 142088, 'dibayar', '2026-11-18 01:00:00+00', '2026-11-17 03:00:00+00', '2026-11-20 06:00:00+00', '2026-11-17 01:00:00+00'),
  ('77777777-0000-4000-8000-000000000004', 'ORD-241110-0001', '44444444-0000-4000-8000-000000000003',
   '{"label":"Rumah","recipient":"Hendra Kusuma","phone":"6281200007788","city_id":2,"city":"Jakarta Pusat","address":"Jl. Cikini Raya No. 40","postal_code":"10330"}',
   62000, 20000, 405, 82405, 'dibayar', '2026-11-11 01:00:00+00', '2026-11-10 02:30:00+00', '2026-11-13 09:00:00+00', '2026-11-10 01:00:00+00')
ON CONFLICT (id) DO NOTHING;

INSERT INTO shipments (id, order_id, kitchen_id, seq, status, shipping_charged, ship_weight_grams, duration_minutes, ice_gel_packs,
                       courier_cost_actual, pickup_at, tracking_no, courier_name, courier_phone, shipped_at, delivered_at, delivered_by_type, completed_at) VALUES
  ('88888888-0000-4000-8000-000000000001', '77777777-0000-4000-8000-000000000001', '11111111-0000-4000-8000-000000000001', 1, 'selesai', 18000, 1800, 120, 2,
   16000, '2026-11-06 04:00:00+00', NULL, 'Andi', '6281200005521', '2026-11-06 04:05:00+00', '2026-11-06 05:50:00+00', 'pembeli', '2026-11-08 05:00:00+00'),
  ('88888888-0000-4000-8000-000000000002', '77777777-0000-4000-8000-000000000002', '11111111-0000-4000-8000-000000000002', 1, 'selesai', 18000, 700, 120, 2,
   16000, '2026-11-19 06:00:00+00', NULL, 'Bayu', '6281200006631', '2026-11-19 06:10:00+00', '2026-11-19 08:00:00+00', 'pembeli', '2026-11-21 08:00:00+00'),
  ('88888888-0000-4000-8000-000000000003', '77777777-0000-4000-8000-000000000003', '11111111-0000-4000-8000-000000000001', 1, 'selesai', 18000, 1200, 120, 2,
   15500, '2026-11-18 04:00:00+00', NULL, 'Andi', '6281200005521', '2026-11-18 04:05:00+00', '2026-11-18 05:40:00+00', 'pembeli', '2026-11-20 06:00:00+00'),
  ('88888888-0000-4000-8000-000000000004', '77777777-0000-4000-8000-000000000004', '11111111-0000-4000-8000-000000000001', 1, 'selesai', 20000, 600, 150, 3,
   17000, '2026-11-11 04:00:00+00', NULL, 'Rudi', '6281200009012', '2026-11-11 04:10:00+00', '2026-11-11 09:30:00+00', 'admin', '2026-11-13 09:00:00+00')
ON CONFLICT (id) DO NOTHING;

INSERT INTO order_items (id, order_id, shipment_id, product_id, product_name, unit_price, qty, ship_weight_grams) VALUES
  ('99999999-0000-4000-8000-000000000001', '77777777-0000-4000-8000-000000000001', '88888888-0000-4000-8000-000000000001', '33333333-0000-4000-8000-000000000001', 'Dimsum Ayam Isi 20', 62000, 2, 600),
  ('99999999-0000-4000-8000-000000000002', '77777777-0000-4000-8000-000000000001', '88888888-0000-4000-8000-000000000001', '33333333-0000-4000-8000-000000000002', 'Bakso Sapi Premium', 45000, 1, 600),
  ('99999999-0000-4000-8000-000000000003', '77777777-0000-4000-8000-000000000002', '88888888-0000-4000-8000-000000000002', '33333333-0000-4000-8000-000000000003', 'Siomay Ikan Tenggiri', 54000, 1, 700),
  ('99999999-0000-4000-8000-000000000004', '77777777-0000-4000-8000-000000000003', '88888888-0000-4000-8000-000000000003', '33333333-0000-4000-8000-000000000001', 'Dimsum Ayam Isi 20', 62000, 2, 600),
  ('99999999-0000-4000-8000-000000000005', '77777777-0000-4000-8000-000000000004', '88888888-0000-4000-8000-000000000004', '33333333-0000-4000-8000-000000000001', 'Dimsum Ayam Isi 20', 62000, 1, 600)
ON CONFLICT (id) DO NOTHING;

-- Log suhu (jemput & tiba) — hanya diisi sekali.
INSERT INTO shipment_temp_logs (shipment_id, stage, temp_c, at)
SELECT v.shipment_id::uuid, v.stage, v.temp_c, v.at::timestamptz FROM (VALUES
  ('88888888-0000-4000-8000-000000000001', 'jemput', -19.4, '2026-11-06 04:00:00+00'),
  ('88888888-0000-4000-8000-000000000001', 'tiba',   -18.1, '2026-11-06 05:50:00+00'),
  ('88888888-0000-4000-8000-000000000002', 'jemput', -19.0, '2026-11-19 06:00:00+00'),
  ('88888888-0000-4000-8000-000000000002', 'tiba',   -17.6, '2026-11-19 08:00:00+00'),
  ('88888888-0000-4000-8000-000000000003', 'jemput', -19.8, '2026-11-18 04:00:00+00'),
  ('88888888-0000-4000-8000-000000000003', 'tiba',   -18.6, '2026-11-18 05:40:00+00'),
  ('88888888-0000-4000-8000-000000000004', 'jemput', -19.2, '2026-11-11 04:00:00+00'),
  ('88888888-0000-4000-8000-000000000004', 'tiba',   -17.9, '2026-11-11 09:30:00+00')
) v(shipment_id, stage, temp_c, at)
WHERE NOT EXISTS (SELECT 1 FROM shipment_temp_logs t WHERE t.shipment_id = v.shipment_id::uuid AND t.stage = v.stage);

-- Ulasan tayang. Ulasan Siomay (ORD-241118-0009) sengaja belum ada → "Menunggu ulasan".
INSERT INTO reviews (id, order_item_id, product_id, user_id, rating, tags, body, status, created_at) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', '99999999-0000-4000-8000-000000000002', '33333333-0000-4000-8000-000000000002', '44444444-0000-4000-8000-000000000001',
   5, ARRAY['Tiba masih beku','Rasa enak'], 'Kenyal dan bumbunya pas. Tiba masih keras.', 'tayang', '2026-11-07 03:00:00+00'),
  ('aaaaaaaa-0000-4000-8000-000000000002', '99999999-0000-4000-8000-000000000001', '33333333-0000-4000-8000-000000000001', '44444444-0000-4000-8000-000000000001',
   4, ARRAY['Rasa enak'], 'Enak, cuma kurir datang agak sore.', 'tayang', '2026-11-07 03:05:00+00'),
  ('aaaaaaaa-0000-4000-8000-000000000003', '99999999-0000-4000-8000-000000000004', '33333333-0000-4000-8000-000000000001', '44444444-0000-4000-8000-000000000002',
   5, ARRAY['Tiba masih beku','Rasa enak','Porsi pas'], 'Sampai masih keras beku, kulitnya lembut dan isinya padat. Anak-anak suka.', 'tayang', '2026-11-19 02:00:00+00'),
  ('aaaaaaaa-0000-4000-8000-000000000004', '99999999-0000-4000-8000-000000000005', '33333333-0000-4000-8000-000000000001', '44444444-0000-4000-8000-000000000003',
   4, ARRAY['Tiba masih beku'], 'Rasa enak, ukurannya pas. Kurir datang agak sore dari estimasi tapi masih beku.', 'tayang', '2026-11-12 02:00:00+00')
ON CONFLICT (id) DO NOTHING;

-- Log pencarian contoh (minggu ini) untuk saran & "Populer minggu ini".
INSERT INTO search_log (query, result_count, at)
SELECT q, 0, now() - (n || ' hours')::interval
FROM (VALUES ('nugget', 14), ('risol mayo', 11), ('otak-otak', 9), ('ayam ungkep', 8),
             ('dimsum ayam', 6), ('dimsum udang', 4), ('bakso sapi', 4), ('udang kupas', 3)) AS v(q, times),
     generate_series(1, v.times) n
WHERE NOT EXISTS (SELECT 1 FROM search_log);
