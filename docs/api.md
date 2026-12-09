# Model data & API (usulan awal)

Rancangan ini boleh disempurnakan. Buat spesifikasi OpenAPI di `apps/api/openapi.yaml`, lalu generate tipe TypeScript untuk web dan admin.

## Tabel inti (PostgreSQL)
Uang disimpan sebagai `bigint` rupiah. Waktu disimpan sebagai `timestamptz` (UTC) dan ditampilkan dalam WIB.

**Pembeli & akun**
- `users`: nama, phone (unik), email (unik, nullable), password_hash, status (aktif/diblokir), refund_bank_name, refund_account_no, refund_account_name
- `addresses`: user_id, label, penerima, phone, city_id, kode_pos, alamat, catatan_kurir, is_default
- `refresh_tokens`, `password_resets`

**Admin**
- `admins`: nama, email, password_hash, role (`owner|ops|catalog`), status, failed_attempts, locked_until, last_login_at
- `admin_sessions`, `admin_invites`
- `admin_activity_log`: admin_id, action, entity, entity_id, before/after jsonb, ip, at

**Katalog & dapur**
- `kitchens`: nama, slug, pic_name, pic_phone, city_id, alamat_pickup, status (`uji_kirim|aktif|nonaktif`), payout_bank (nullable), revenue_share_note (catatan kerja sama internal), cerita, sertifikat
- `kitchen_applications`: data form kemitraan, stage, checklist jsonb, catatan, rejected_reason
- `categories`
- `products`: kitchen_id, category_id, nama, slug, deskripsi, komposisi, cara_masak, harga (harga jual), distributor_price (harga beli dari dapur, nullable, ≤ harga, internal), stok, max_per_order, berat_bersih, isi, berat_kirim_gram, suhu_simpan, masa_simpan, no_pirt, no_halal, status (`draf|tayang|arsip`)
- `product_images`, `product_requests` (kata kunci, user_id, city, status)
- `reviews`: order_item_id, user_id, rating, tags[], teks, foto[], status (`tinjau|tayang|disembunyikan`), flag_reason, balasan_admin

**Keranjang & pesanan**
- `carts`, `cart_items`
- `orders`: order_no (`ORD-YYMMDD-NNNN`), user_id, address snapshot jsonb, subtotal, ongkir_total, unique_code, total_transfer, payment_status, pay_deadline, paid_at, verified_by, cancelled_reason
- `order_items`: snapshot nama/harga/foto + `unit_cost` (harga distributor saat checkout, nullable)
- `shipments`: order_id, kitchen_id, seq (1..n), status, ongkir_ditagih, biaya_kurir_aktual, pickup_at, no_resi, kurir_nama, kurir_hp, eta, delivered_at
- `shipment_temp_logs`: shipment_id, tahap (`jemput|perjalanan|tiba`), suhu numeric(4,1), dicatat_oleh, at
- `shipment_photos`: shipment_id, jenis (`dapur_segel|di_box|serah|diterima`), upload_id
- `payment_proofs`: order_id, upload_id, bank_pengirim, nama_pengirim, nominal_diklaim, status (`menunggu|diterima|ditolak`), reject_reason, reject_note, reviewed_by, reviewed_at
- `order_events`: order_id, shipment_id nullable, actor_type, actor_id, type, pesan, at
- `notifications`: user_id, kind, judul, isi, link, read_at

**Komplain, refund & pencairan**
- `complaints`: no (`KMP-…`), order_id, shipment_id, kategori, pesan, suhu_dilaporkan, status (`baru|diproses|selesai|ditolak`), keputusan, penanggung, penyebab, due_at
- `complaint_photos`, `refunds`: complaint_id/order_id, nominal, ke_rekening snapshot, upload_id bukti, status, by, at
- `payouts`: kitchen_id, periode_mulai/akhir, nilai_produk (harga jual), refund_dapur, frosmart_margin, cost_complete, hak_dapur (harga distributor − refund dapur), status (`siap|ditahan|dibayar`), bukti upload_id, paid_by, paid_at
- `payout_items`

**Pengaturan & pengiriman**
- `bank_accounts`: bank, no_rek, atas_nama, urutan, aktif
- `settings` (key/value jsonb): batas transfer, jam verifikasi, auto-complete, kode unik on/off, wa_templates, ongkir rules
- `cities` (aktif, `in_service_area`, `province`). Berisi seluruh 514 kabupaten/kota se-Indonesia (id = kode BPS, migrasi 000022) supaya alamat pembeli bisa di mana saja. Checkout hanya ke kota yang masuk area layanan, aktif, dan punya tarif ongkir dari kota dapur. `POST /admin/cities` dengan nama kota yang sudah ada memasukkannya ke area layanan.
- `shipping_rates` (origin_city → dest_city, tarif, perkiraan biaya kurir, lama antar)
- `pickup_schedules` (kitchen_id, hari, jam)
- `holidays`
- `wa_logs`
- `uploads` (key S3, mime, size, owner_type/id, private bool)

### Portal penjual
- `auth_identities` (provider `google`, `subject` = sub Google, `account_id` → `auth_accounts`): login dengan Google untuk pembeli. Akun baru dari Google wajib mengisi nomor WhatsApp, lalu tersimpan di `auth_accounts` + `users` seperti pendaftaran biasa (email = email Google). Kalau email atau nomor sudah punya akun, Google baru ditautkan setelah pembeli memasukkan kata sandi akun itu sekali, untuk mencegah pengambilalihan akun.
- `kitchen_members`: akun login dapur (identitas di `auth_accounts`), status `diundang|aktif|nonaktif`, `linked_account` (nomor/email sudah punya akun pembeli), `agreed_at`, `last_login_ua`, kunci 15 menit setelah 5 kali salah. `must_change_password` hanya untuk akun lama bersandi sementara.
- `kitchen_invites`: tautan aktivasi (7 hari) / atur ulang sandi (24 jam), sekali pakai; yang disimpan hanya hash sha256 token.
- `product_submissions`: pengajuan produk baru/perubahan dari dapur (`payload` = isian form). Produk di toko baru berubah setelah admin menyetujui.
- `products`: + `min_order`, `preorder_enabled`, `preorder_days` (1–14), `preorder_weekly_quota` (nullable), `preorder_max_per_order`; `product_activity` mencatat perubahan stok/pre-order dari dapur.
- `order_items.preorder_days`: item pre-order (snapshot saat checkout, tidak mengurangi stok).
- `shipments`: `kitchen_ready_at`, `production_status` (`menunggu|diproduksi|selesai`, hanya kiriman pre-order), `produce_by`, `pack_checklist` jsonb, `pack_temp_c`, `sealed_photo_upload_id`, `kitchen_issue` (+ `_at`, `_resolved_at`), `kitchen_note` (catatan admin untuk dapur).
- `kitchens`: + `accepting_orders`, `closed_from/closed_until/closed_reason`, `low_stock_threshold`, `notify_prefs` jsonb, `pending_story/pending_cover_upload_id/profile_submitted_at/profile_reject_reason`.
- `payout_requests`: `request_no` (`PNC-0001`), kitchen_id, amount, status (`diajukan|dibayar|ditolak`), `bank_snapshot` jsonb, requested_by, proof_upload_id, paid_by/paid_at, reject_reason. Maks. satu `diajukan` per dapur (unique partial index), min. Rp100.000.
- `complaints`: + `kitchen_request`, `kitchen_requested_at`, `kitchen_due_at`, `kitchen_response`, `kitchen_responded_at`, `kitchen_response_photo_ids`.

## Endpoint (ringkas)
Prefix `/api/v1`. Respons error: `{ "error": { "code", "message" } }` dalam Bahasa Indonesia.

**Publik / pembeli**
```
GET  /catalog/home | /categories | /products?category=&kitchen=&q=&halal=&in_stock=&sort=&page= | /products/{slug} | /kitchens/{slug}
GET  /search/suggest?q=                       POST /product-requests
POST /auth/register | /auth/login | /auth/refresh | /auth/logout | /auth/forgot | /auth/reset
GET/PUT /me   GET/POST/PUT/DELETE /me/addresses   GET /cities
GET /auth/providers   GET /auth/google/start?next=   GET /auth/google/callback   GET /auth/google/pending
POST /auth/google/complete {name, phone, agree}   POST /auth/google/link {password, phone?}
GET/PUT /cart   POST /cart/items   PATCH/DELETE /cart/items/{id}   POST /cart/merge
POST /checkout/quote   POST /orders                    (409 stock_changed/price_changed/sold_out; 429 checkout_busy + Retry-After saat ramai)
                       header Idempotency-Key (8–64 karakter): request ulang dengan kunci sama → pesanan yang sama
GET  /orders?tab=&q=   GET /orders/{no}   POST /orders/{no}/cancel   POST /orders/{no}/shipments/{n}/received
GET  /orders/{no}/payment   (rekening aktif, nominal, deadline)
POST /uploads/presign  →  { url, key }        POST /uploads/{key}/confirm
POST /orders/{no}/payment-proofs              (upload_id, bank, nama, nominal)
POST /orders/{no}/complaints   POST /reviews  GET /me/reviews
GET  /notifications   POST /notifications/read-all
POST /public/kitchen-applications
```

**Admin** (`/admin/...`, cookie admin, cek peran)
```
POST /admin/auth/login | logout   GET /admin/me
GET  /admin/dashboard
GET  /admin/payment-proofs?status=   POST /admin/payment-proofs/{id}/accept | /reject
GET  /admin/orders?tab=&kitchen=&date=&q=   GET /admin/orders/{no}   POST /admin/orders/{no}/cancel   POST /admin/orders/{no}/notes
PATCH /admin/shipments/{id}   (status, resi, kurir, suhu[], foto[], biaya_aktual)
GET/POST /admin/complaints   POST /admin/complaints/{id}/decide | /refund | /close
CRUD /admin/products   CRUD /admin/kitchens   GET/PATCH /admin/kitchen-applications/{id}
GET  /admin/payouts?period=   POST /admin/payouts/{id}/pay | /hold
GET  /admin/users  GET /admin/users/{id}  POST /admin/users/{id}/block
GET  /admin/reviews?status=   POST /admin/reviews/{id}/publish | /hide | /reply
CRUD /admin/bank-accounts   GET/PUT /admin/settings
CRUD /admin/shipping-rates  /admin/cities  /admin/pickup-schedules  /admin/holidays   GET/PATCH /admin/product-requests
GET  /admin/reports?from=&to=&kitchen=   GET /admin/reports/export.csv
CRUD /admin/admins (owner)   GET /admin/activity
POST /admin/wa-logs   (catat "WA dibuka")
GET/POST /admin/kitchens/{id}/members (POST → {member, linked_existing, invite{invite_url, expires_at, purpose, wa_text, phone}})
POST /admin/kitchens/{id}/members/{mid}/invite (tautan aktivasi baru / atur ulang sandi)   PATCH /admin/kitchens/{id}/members/{mid}
POST /admin/kitchens/{id}/profile/approve | /reject {reason}
GET  /admin/payout-requests?status=riwayat   POST /admin/payout-requests/{id}/pay {proof_upload_id, mutation_checked} → {wa}
POST /admin/payout-requests/{id}/reject {reason}   GET /admin/payout-requests/{id}/proof
POST /admin/complaints/{no}/kitchen-request {note, due_hours 1–72}
POST /admin/shipments/{id}/issue/resolve   PUT /admin/shipments/{id}/kitchen-note {note}
GET  /admin/product-submissions?status=riwayat   GET /admin/product-submissions/{id}   POST /admin/product-submissions/{id}/approve | /reject
```

**Portal penjual** (`/kitchen/...`, cookie `fmk_*`, semua data dibatasi ke dapur milik akun)
```
GET  /kitchen/invites/{token}   POST /kitchen/invites/{token}/accept {password, agree}   (publik; aktivasi / atur ulang sandi → langsung masuk)
POST /kitchen/auth/login | /auth/refresh | /auth/logout | /auth/logout-all   POST /kitchen/auth/password
GET  /kitchen/me   (akun, dapur, jadwal jemput, notify_prefs, badges)   GET /kitchen/home   (beranda: jemput hari ini, pre-order, persiapan, saldo, kabar)
PATCH /kitchen/settings {accepting_orders?, low_stock_threshold?, notify_prefs?, closure?{from, until, reason}}   POST /kitchen/profile {story?, cover_upload_id?}
GET  /kitchen/orders?tab=kemas|preorder|siap|dikirim|selesai|kendala   (+ counts)
POST /kitchen/shipments/{id}/ready {ready}   PUT /kitchen/shipments/{id}/pack {checklist, sealed_photo_upload_id, pack_temp_c}
POST /kitchen/shipments/{id}/production {status}   POST /kitchen/shipments/{id}/issue {issue}
GET  /kitchen/products   POST /kitchen/products (ajukan produk baru)   GET/PUT /kitchen/products/{id} (ajukan perubahan)   GET /kitchen/products/activity
PATCH /kitchen/products/{id}/stock | /preorder | /visible   (langsung berlaku, tercatat di riwayat)
GET/PUT/DELETE /kitchen/submissions/{id}   POST /kitchen/uploads/presign | /uploads/confirm (foto produk, foto segel, foto tanggapan, sampul)
GET  /kitchen/finance   GET /kitchen/finance/ledger.csv   POST /kitchen/payout-requests   GET /kitchen/payout-requests/{id}/proof
GET  /kitchen/complaints   GET /kitchen/complaints/{id}   POST /kitchen/complaints/{id}/response {response, photo_upload_ids ≤ 3}
```

## Seed (data contoh dari screenshot)
- 3 dapur: Dapur Beku Nusantara (Depok), Frozen Corner Depok, Laut Segar Beku (Jakarta Utara, status uji kirim).
- 8 produk seperti di `Belanja.jpg`.
- Pembeli demo: Rina Marlina, dengan pesanan contoh di setiap status.
- Admin demo per peran: Pemilik, Dewi (operasional), Nadia (katalog). Kata sandinya dari env seed, bukan di repo.
- 2 rekening placeholder (`[NAMA BANK 1]`, `[NOMOR REKENING]`, `[NAMA PEMILIK REKENING]`).
- Tarif ongkir contoh, jadwal jemput contoh, 2 pengajuan dapur, dan 3 komplain contoh.
