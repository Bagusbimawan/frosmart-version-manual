# Deploy ke VPS Ubuntu (Docker Compose + Caddy)

## Layanan
Database: **Postgres di server sendiri** (di luar compose). Storage: **Cloudflare R2**. Login dan sandi dikelola API sendiri (`auth_accounts`), jadi tidak ada layanan auth pihak ketiga.
- `web`: Next.js pembeli (`output: 'standalone'`, `infra/Dockerfile.next`) → `frosmart.example`
- `admin`: Next.js admin → `admin.frosmart.example`
- `api`: Go, port 8080 (hanya localhost). Browser memanggil `/api/*` di origin web/admin, lalu Next meneruskannya ke `http://api:8080`. Migrasi dijalankan saat start.
- `worker`: biner Go yang sama dengan mode `worker`. Isinya asynq (kadaluarsa, auto-selesai, pengingat) dan notifikasi otomatis email/WhatsApp. **Jalankan satu replika saja**, karena sesi WhatsApp tidak boleh dipakai dua proses.
- `redis:7` (volume `redis`, AOF aktif).
- `caddy`: reverse proxy di port 80/443 dengan HTTPS otomatis (Let's Encrypt, tanpa certbot), rate limit per IP, dan timeout anti-slowloris (`infra/caddy/`). Web dan admin hanya bisa diakses lewat Caddy.
- **Cloudflare R2** lewat protokol S3: bucket private `frosmart-private` untuk bukti transfer, foto serah terima, foto komplain, dan bukti refund/pencairan; bucket publik `frosmart-public` untuk foto produk. Seed membuat bucket kalau belum ada.

## Variabel env (`.env.production`, jangan di-commit)
Salin dari `.env.example`, lalu ubah:
```
APP_ENV=production
DATABASE_URL=postgresql://<user>:<sandi>@<host>:<port>/<db>?sslmode=require   (sslmode=disable hanya kalau DB di jaringan privat yang sama)
AUTH_JWT_SECRET=<openssl rand -base64 48>
S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com  S3_REGION=auto  S3_BUCKET=<bucket>
S3_ACCESS_KEY, S3_SECRET_KEY   (R2 API token, Object Read & Write untuk bucket itu)
S3_PUBLIC_BASE_URL=https://frosmart.example/api/v1/media
NEXT_PUBLIC_STORAGE_URL=https://frosmart.example   (dipakai saat build image web/admin; domain foto produk)
WEB_ORIGIN=https://frosmart.example  ADMIN_ORIGIN=https://admin.frosmart.example
WEB_DOMAIN=frosmart.example  ADMIN_DOMAIN=admin.frosmart.example  ACME_EMAIL=<email untuk Let's Encrypt>
COOKIE_SECURE=true  (COOKIE_DOMAIN_* kosong = cookie host-only, disarankan)
SEED_ADMIN_OWNER_EMAIL, SEED_ADMIN_OWNER_PASSWORD   (hanya untuk seed awal)
FROSMART_WA=6283879357540
SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM   (WAJIB untuk reset sandi & undangan admin; juga email status pesanan)
WA_AUTO_ENABLED=true
CHECKOUT_GATE_PER_PRODUCT=4  DB_MAX_CONNS=8   (lihat "Saat ramai" di bawah)
TZ=Asia/Jakarta
```
**R2:** bucket harus **privat** (jangan aktifkan Public access / r2.dev). Atur **CORS** bucket (R2 › bucket › Settings › CORS) supaya browser bisa mengunggah lewat presigned PUT:
```json
[{"AllowedOrigins":["https://frosmart.example","https://admin.frosmart.example"],"AllowedMethods":["PUT","GET","HEAD"],"AllowedHeaders":["content-type"],"MaxAgeSeconds":3600}]
```
**Postgres:** pengguna DB perlu hak membuat ekstensi `citext`, `pgcrypto`, dan `pg_trgm` (dijalankan migrasi). Kalau DB tidak di jaringan privat yang sama dengan VPS, aktifkan SSL di server Postgres dan pakai `sslmode=require`.

## Langkah
1. Di VPS: `apt install docker.io docker-compose-plugin`. Arahkan DNS kedua domain (A/AAAA) ke IP VPS.
2. Clone repo, lalu buat `.env.production` di root repo.
3. `docker compose -f infra/docker-compose.prod.yml --env-file .env.production up -d --build`
   Seed awal (sekali, membuat bucket + akun Pemilik): `docker compose -f infra/docker-compose.prod.yml --env-file .env.production run --rm api seed`.
   Dengan `APP_ENV=production`, seed hanya membuat data dasar (kota, pengaturan, placeholder rekening, kategori) dan akun Pemilik. Dapur, produk, pembeli, dan pesanan contoh hanya dibuat di luar produksi.
4. HTTPS: tidak perlu langkah tambahan. Caddy mengambil sertifikat sendiri saat pertama kali start (port 80 dan 443 harus terbuka). Cek dengan `docker compose -f infra/docker-compose.prod.yml logs caddy`.
5. Atur CORS bucket R2 (lihat di atas).
6. Backup: `pg_dump` harian lewat cron ke tempat terpisah (mis. bucket R2 lain), simpan minimal 7 hari, dan uji pemulihannya sesekali.
7. Cek: `curl -s https://frosmart.example/api/v1/healthz` dan buka `https://admin.frosmart.example/login`.
8. Setelah deploy, Pemilik login di admin dan mengisi **rekening bank asli**, tarif ongkir, dan jadwal jemput lewat panel.
9. Notifikasi otomatis (opsional): buka Pengaturan › Notifikasi otomatis.
   - **Email:** kirim email tes dulu, lalu nyalakan saklar. Domain pengirim perlu record SPF/DKIM dari layanan email supaya tidak masuk spam.
   - **WhatsApp:** tekan *Hubungkan WhatsApp*, lalu scan QR dari HP (WhatsApp › Perangkat tertaut). Kirim pesan tes, baru nyalakan saklar. Ini memakai WhatsApp Web, bukan API resmi, jadi sebaiknya pakai nomor khusus notifikasi. HP nomor itu tidak perlu terus online, tapi jangan keluarkan perangkat "Frosmart" dari daftar perangkat tertaut.

## Saat ramai ("war" produk terbatas)
Stok tidak bisa jebol: checkout mengunci baris stok di Postgres (`FOR UPDATE`) dan ada `CHECK (stock >= 0)`. Yang perlu dijaga adalah koneksi database.
- **Gerbang Redis per produk** (`CHECKOUT_GATE_PER_PRODUCT`, bawaan 4): hanya sejumlah ini checkout per produk yang boleh menunggu kunci stok sekaligus. Sisanya mendapat `429 checkout_busy`, lalu web mengulang otomatis dengan `Idempotency-Key` yang sama dan menampilkan "Lagi ramai, pesananmu sedang diantrekan". Kalau Redis mati, gerbang terbuka (checkout tetap jalan).
- **Pool koneksi** (`DB_MAX_CONNS`, bawaan 8 untuk API; worker 4; sesi WA ±4). Jumlah semuanya harus di bawah `max_connections` Postgres (server Anda: 100), sisakan ruang untuk migrasi, backup, dan akses admin.
- **Rate limit** keranjang, quote, checkout, dan unggah dihitung **per akun**, bukan per IP, karena banyak pengguna seluler berbagi IP (CGNAT).
- **Idempotency-Key** di `POST /orders`: klik ganda atau request yang diulang mengembalikan pesanan yang sama. Kunci disimpan 7 hari.
- Uji lokal: 60 pembeli serentak (dengan klik ganda) untuk 1 produk berstok 20 menghasilkan tepat 20 pesanan, stok 0, 40 jawaban "stok habis", tanpa pesanan ganda dan tanpa error 5xx.

## Anti-DDoS
Pertahanan berlapis. Lapisan aplikasi sudah ada di repo, sedangkan serangan volume besar hanya bisa ditahan di depan VPS.
1. **Cloudflare (disarankan, paket gratis cukup).** Pindahkan nameserver domain ke Cloudflare, lalu aktifkan proxy (awan oranye) untuk kedua domain.
   - SSL/TLS: **Full (strict)**.
   - Aktifkan **Bot Fight Mode**. Saat diserang, nyalakan **Under Attack Mode**.
   - Tambahkan aturan rate limiting Cloudflare untuk `/api/v1/auth/*`.
   - Caddy otomatis membaca IP pembeli asli dari Cloudflare (`trusted_proxies cloudflare`), jadi rate limit tetap per pembeli, bukan per IP Cloudflare.
   - Setelah proxy aktif, jalankan `sudo infra/cloudflare-firewall.sh` supaya port 80/443 hanya menerima Cloudflare dan IP VPS tidak bisa diserang langsung. Ulangi sebulan sekali lewat cron.
   - Kalau penerbitan sertifikat Caddy gagal di belakang Cloudflare, matikan proxy sebentar (awan abu-abu) sampai sertifikat terbit, lalu nyalakan lagi.
2. **Caddy (di VPS):**
   - batas 1200 request/menit per IP secara umum, dan 20 request/menit untuk login, daftar, serta lupa/reset sandi;
   - body maksimal 6 MB;
   - timeout baca header dan body pendek (anti-slowloris).
3. **API:**
   - rate limit login per IP, plus kunci akun admin 5× salah;
   - keranjang, checkout, dan unggah dibatasi per akun;
   - gerbang war di Redis.
   - IP klien hanya diambil dari `X-Real-IP` yang ditimpa Caddy. Header IP kiriman klien (`True-Client-IP`, `X-Forwarded-For`) diabaikan, jadi tidak bisa dipakai untuk mengakali rate limit.
4. **Postgres:** jumlah koneksi dijaga lewat `DB_MAX_CONNS` (lihat bagian "Saat ramai"). Port Postgres sebaiknya hanya terbuka untuk IP VPS (firewall di server DB).
