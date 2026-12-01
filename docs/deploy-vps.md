# Deploy ke VPS Ubuntu (Docker Compose + Nginx + Certbot)

## Layanan
Database (Postgres), Storage (S3), dan Auth memakai **Supabase hosted**, jadi tidak ada container Postgres di VPS.
- `web`: Next.js pembeli (`output: 'standalone'`, `infra/Dockerfile.next`), port 3000 → `frosmart.example`
- `admin`: Next.js admin, port 3001 → `admin.frosmart.example`
- `api`: Go, port 8080 (hanya localhost). Browser memanggil `/api/*` di origin web/admin, lalu Next meneruskannya ke `http://api:8080`. Migrasi dijalankan saat start.
- `worker`: biner Go yang sama dengan mode `worker`. Isinya asynq (kadaluarsa, auto-selesai, pengingat) dan notifikasi otomatis email/WhatsApp. **Jalankan satu replika saja**, karena sesi WhatsApp tidak boleh dipakai dua proses.
- `redis:7` (volume `redis`, AOF aktif).
- **Supabase Storage** lewat protokol S3: bucket private `frosmart-private` untuk bukti transfer, foto serah terima, foto komplain, dan bukti refund/pencairan; bucket publik `frosmart-public` untuk foto produk. Seed membuat bucket kalau belum ada.

## Variabel env (`.env.production`, jangan di-commit)
Salin dari `.env.example`, lalu ubah:
```
APP_ENV=production
DATABASE_URL=<Supabase → Database → connection string>
SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY   (SUPABASE_JWT_SECRET kosong → JWKS)
S3_ENDPOINT=<SUPABASE_URL>/storage/v1/s3, S3_REGION, S3_ACCESS_KEY, S3_SECRET_KEY
S3_PUBLIC_BASE_URL=<SUPABASE_URL>/storage/v1/object/public
NEXT_PUBLIC_STORAGE_URL=<SUPABASE_URL>          (dipakai saat build image web/admin)
WEB_ORIGIN=https://frosmart.example  ADMIN_ORIGIN=https://admin.frosmart.example
COOKIE_SECURE=true  (COOKIE_DOMAIN_* kosong = cookie host-only, disarankan)
SEED_ADMIN_OWNER_EMAIL, SEED_ADMIN_OWNER_PASSWORD   (hanya untuk seed awal)
FROSMART_WA=6283879357540
SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM   (email status pesanan; boleh sama dengan SMTP Supabase Auth)
WA_AUTO_ENABLED=true
CHECKOUT_GATE_PER_PRODUCT=4  DB_MAX_CONNS=8   (lihat "Saat ramai" di bawah)
TZ=Asia/Jakarta
```
Di Supabase Auth: atur **Site URL** dan **Redirect URLs** ke kedua origin (`/reset-sandi` admin & web) supaya tautan reset sandi/undangan admin bekerja.

## Langkah
1. Di VPS: `apt install docker.io docker-compose-plugin nginx certbot python3-certbot-nginx`.
2. Clone repo, lalu buat `.env.production` di root repo.
3. `docker compose -f infra/docker-compose.prod.yml --env-file .env.production up -d --build`
   Seed awal (sekali, membuat bucket + akun Pemilik): `docker compose -f infra/docker-compose.prod.yml --env-file .env.production run --rm api seed`.
   Dengan `APP_ENV=production`, seed hanya membuat data dasar (kota, pengaturan, placeholder rekening, kategori) dan akun Pemilik. Dapur, produk, pembeli, dan pesanan contoh hanya dibuat di luar produksi.
4. Pasang server block dari `infra/nginx.conf` untuk kedua domain, lalu jalankan `sudo certbot --nginx -d frosmart.example -d admin.frosmart.example`.
5. Atur CORS bucket: izinkan PUT dari kedua origin (untuk presigned upload).
6. Backup: aktifkan backup harian Supabase (atau `pg_dump` via cron ke bucket terpisah).
7. Cek: `curl -s https://frosmart.example/api/v1/healthz` dan buka `https://admin.frosmart.example/login`.
8. Setelah deploy, Pemilik login di admin dan mengisi **rekening bank asli**, tarif ongkir, dan jadwal jemput lewat panel.
9. Notifikasi otomatis (opsional): buka Pengaturan › Notifikasi otomatis.
   - **Email:** kirim email tes dulu, lalu nyalakan saklar. Domain pengirim perlu record SPF/DKIM dari layanan email supaya tidak masuk spam.
   - **WhatsApp:** tekan *Hubungkan WhatsApp*, lalu scan QR dari HP (WhatsApp › Perangkat tertaut). Kirim pesan tes, baru nyalakan saklar. Ini memakai WhatsApp Web, bukan API resmi, jadi sebaiknya pakai nomor khusus notifikasi. HP nomor itu tidak perlu terus online, tapi jangan keluarkan perangkat "Frosmart" dari daftar perangkat tertaut.

## Saat ramai ("war" produk terbatas)
Stok tidak bisa jebol: checkout mengunci baris stok di Postgres (`FOR UPDATE`) dan ada `CHECK (stock >= 0)`. Yang perlu dijaga adalah koneksi database.
- **Gerbang Redis per produk** (`CHECKOUT_GATE_PER_PRODUCT`, bawaan 4): hanya sejumlah ini checkout per produk yang boleh menunggu kunci stok sekaligus. Sisanya mendapat `429 checkout_busy`, lalu web mengulang otomatis dengan `Idempotency-Key` yang sama dan menampilkan "Lagi ramai, pesananmu sedang diantrekan". Kalau Redis mati, gerbang terbuka (checkout tetap jalan).
- **Pool koneksi** (`DB_MAX_CONNS`, bawaan 8 untuk API; worker 4; sesi WA ±4). Jumlah semuanya harus di bawah batas pooler Supabase mode session untuk ukuran compute Anda (Dashboard › Database › Connection pooling). Kalau perlu lebih, naikkan compute Supabase dulu, baru naikkan `DB_MAX_CONNS`.
- **Rate limit** keranjang, quote, checkout, dan unggah dihitung **per akun**, bukan per IP, karena banyak pengguna seluler berbagi IP (CGNAT).
- **Idempotency-Key** di `POST /orders`: klik ganda atau request yang diulang mengembalikan pesanan yang sama. Kunci disimpan 7 hari.
- Uji lokal: 60 pembeli serentak (dengan klik ganda) untuk 1 produk berstok 20 menghasilkan tepat 20 pesanan, stok 0, 40 jawaban "stok habis", tanpa pesanan ganda dan tanpa error 5xx.
