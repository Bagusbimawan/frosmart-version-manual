# Deploy ke VPS Ubuntu (Docker Compose + Caddy)

## Layanan
Database: **Postgres di server sendiri** (di luar compose). Storage: **Cloudflare R2**. Login dan sandi dikelola API sendiri (`auth_accounts`), jadi tidak ada layanan auth pihak ketiga.
Semua bagian aplikasi berjalan dalam **satu container** (`infra/Dockerfile`, service `frosmart`). Prosesnya dijaga `supervisord`, jadi proses yang mati di-restart otomatis:
- `caddy`: port 80/443, HTTPS otomatis (Let's Encrypt, tanpa certbot), rate limit per IP, dan timeout anti-slowloris (`infra/caddy/Caddyfile`).
- `web` (Next.js pembeli, internal :13000) → `frosmart.example`, dan `admin` (Next.js admin, internal :13001) → `frosmart.example/admin`. Browser memanggil `/api/*` di domain yang sama, lalu Next meneruskannya ke API di `127.0.0.1:8080`.
- `api`: Go, internal :8080. Migrasi dijalankan saat start.
- `worker`: job (kadaluarsa, selesai otomatis, pengingat) dan notifikasi otomatis email/WhatsApp. Mulai setelah API sehat. Cukup satu container, karena sesi WhatsApp tidak boleh dipakai dua proses.
- `redis`: antrean job, hanya di dalam container. Data Redis dan sertifikat HTTPS disimpan di volume `frosmart_data` (`/data`).

Perintah berguna:
```
docker compose -f infra/docker-compose.prod.yml logs -f              # log semua proses
docker compose -f infra/docker-compose.prod.yml exec frosmart supervisorctl status
docker compose -f infra/docker-compose.prod.yml exec frosmart supervisorctl restart worker
```
- **Cloudflare R2** lewat protokol S3: satu bucket **privat** untuk semua file. Bukti transfer, foto serah terima, foto komplain, dan bukti refund/pencairan dibuka lewat presigned GET; foto produk disajikan lewat `/api/v1/media`.

## Variabel env (`.env.production`, jangan di-commit)
Salin dari `.env.example`, lalu ubah:
```
APP_ENV=production
DATABASE_URL=postgresql://<user>:<sandi>@<host>:<port>/<db>?sslmode=require   (sslmode=disable hanya kalau DB di jaringan privat yang sama)
AUTH_JWT_SECRET=<openssl rand -base64 48>
S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com  S3_REGION=auto  S3_BUCKET=<bucket>
S3_ACCESS_KEY, S3_SECRET_KEY   (R2 API token, Object Read & Write untuk bucket itu)
S3_PUBLIC_BASE_URL=https://frosmart.example/api/v1/media
S3_BROWSER_PROXY_URL=https://frosmart.example/_storage   # unggah lewat domain sendiri, R2 tak perlu CORS
NEXT_PUBLIC_STORAGE_URL=https://frosmart.example   (dipakai saat build image web/admin; domain foto produk)
WEB_ORIGIN=https://frosmart.example  ADMIN_URL=https://frosmart.example/admin
WEB_DOMAIN=frosmart.example   (belum punya domain: <ip-strip>.sslip.io)
COOKIE_SECURE=true  (COOKIE_DOMAIN_* kosong = cookie host-only, disarankan)
SEED_ADMIN_OWNER_EMAIL, SEED_ADMIN_OWNER_PASSWORD   (hanya untuk seed awal)
FROSMART_WA=6283879357540
SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM   (WAJIB untuk reset sandi & undangan admin; juga email status pesanan)
WA_AUTO_ENABLED=true
CHECKOUT_GATE_PER_PRODUCT=4  DB_MAX_CONNS=8   (lihat "Saat ramai" di bawah)
TZ=Asia/Jakarta
```
**R2:** bucket harus **privat** (jangan aktifkan Public access / r2.dev). **CORS tidak perlu diatur**: dengan `S3_BROWSER_PROXY_URL`, browser mengunggah ke `https://<domain>/_storage/...` (domain yang sama), lalu Caddy meneruskannya ke R2 dengan Host asli sehingga tanda tangan presigned tetap valid. Cookie situs dibuang sebelum diteruskan. Token R2 cukup berizin *Object Read & Write* untuk bucket itu.
**Postgres:** pengguna DB perlu hak membuat ekstensi `citext`, `pgcrypto`, dan `pg_trgm` (dijalankan migrasi). Kalau DB tidak di jaringan privat yang sama dengan VPS, aktifkan SSL di server Postgres dan pakai `sslmode=require`.

## Cara cepat
Dari root repo di laptop (butuh `.env.production` terisi):
```
bash infra/deploy.sh root@<IP_VPS>
```
Skrip ini mengirim `.env.production`, memasang Docker dan firewall (port 22/80/443), menambah swap kalau RAM kecil, mengambil kode terbaru dari GitHub, lalu membangun dan menjalankan container. **Database produksi tidak di-seed otomatis.** Hanya untuk server baru yang database-nya masih kosong, jalankan sekali `SEED=1 bash infra/deploy.sh root@<IP_VPS>` untuk membuat data dasar dan akun Pemilik. Untuk update berikutnya, cukup push ke GitHub dan jalankan perintah tanpa `SEED=1`. Kategori, gambar kategori, dan sampul dapur diatur di panel admin (menu Kategori dan Dapur mitra).

## Langkah manual
1. Di VPS: `apt install docker.io docker-compose-plugin`. Arahkan DNS kedua domain (A/AAAA) ke IP VPS.
2. Clone repo, lalu buat `.env.production` di root repo.
3. `docker compose -f infra/docker-compose.prod.yml --env-file .env.production up -d --build`
   Seed awal (sekali, membuat data dasar + akun Pemilik): `docker compose -f infra/docker-compose.prod.yml --env-file .env.production exec frosmart frosmart seed`.
   Dengan `APP_ENV=production`, seed hanya membuat data dasar (kota, pengaturan, placeholder rekening, kategori) dan akun Pemilik. Dapur, produk, pembeli, dan pesanan contoh hanya dibuat di luar produksi.
4. HTTPS: tidak perlu langkah tambahan. Caddy mengambil sertifikat sendiri saat pertama kali start (port 80 dan 443 harus terbuka). Cek dengan `docker compose -f infra/docker-compose.prod.yml logs -f`.
5. Backup: memakai **backup harian dari penyedia VPS** (keputusan pemilik, 9 Des 2026). Pastikan:
   - backup berjalan setiap hari dan disimpan minimal 7 hari;
   - disimpan di luar disk VPS itu sendiri (kalau VPS rusak atau terhapus, backup tetap ada);
   - pemulihan diuji sesekali (pulihkan ke VPS baru, lalu cek data pesanan terakhir).
   File di R2 (foto produk, bukti transfer) tidak ikut backup VPS. Aktifkan versioning/replikasi di R2 kalau perlu.
   Cadangan tambahan bila diperlukan: `docker exec <container> pg_dump -U frosmart -Fc frosmart > frosmart-$(date +%F).dump` sebelum migrasi atau deploy besar.
7. Cek: `curl -s https://frosmart.example/api/v1/healthz` dan buka `https://frosmart.example/admin/login`.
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

## Versi aplikasi
Versi memakai **semantic versioning** (`MAJOR.MINOR.PATCH`) dan hanya ditulis di satu tempat: field `version` di `package.json` root. Nilainya ditanam saat build dan tampil sebagai `v1.0.0` di panel admin (halaman login) serta web pembeli (menu Akun).
- **PATCH** (1.0.0 → 1.0.1): perbaikan bug/tampilan tanpa fitur baru.
- **MINOR** (1.0.0 → 1.1.0): fitur baru yang tidak mengubah cara pakai lama.
- **MAJOR** (1.0.0 → 2.0.0): perubahan besar yang tidak kompatibel (mis. alur pembayaran berubah).

Naikkan versi, commit, lalu deploy seperti biasa. Opsional: tandai rilis dengan `git tag v1.0.1 && git push origin v1.0.1`.
