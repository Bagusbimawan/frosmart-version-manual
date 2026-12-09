# Frosmart: Versi Manual (Web Pembeli + Panel Admin + API)

## Konteks produk
Frosmart adalah marketplace frozen food **multi-dapur** dari UMKM rumahan, dengan area layanan Jabodetabek.
Repo ini membangun **versi manual**, yaitu versi sebelum ada payment gateway dan integrasi logistik:
- Pembeli memilih barang dan checkout di web, lalu **transfer bank** ke rekening Frosmart dengan nominal + **kode unik 3 digit**.
- Pembeli **mengunggah bukti transfer**. **Admin memverifikasi manual** dengan mencocokkan bukti ke mutasi rekening.
- Admin **memesan kurir secara manual** di aplikasi mitra logistik, lalu mengisi nomor resi, nama/HP kurir, suhu, dan foto serah terima.
- Satu checkout bisa berisi beberapa dapur. **Setiap dapur = satu kiriman (shipment)** dengan ongkir dan jadwal jemput sendiri.
- **Notifikasi WhatsApp dikirim manual.** Admin menekan tombol, lalu `wa.me` terbuka dengan teks template yang sudah terisi.
- **Notifikasi otomatis status pesanan** (keputusan pemilik, 30 Nov 2026): selain tombol manual, setiap notifikasi in-app pembeli juga dikirim otomatis lewat **email (SMTP)** dan **WhatsApp (sesi WhatsApp Web via whatsmeow, bukan API resmi)**. Keduanya mati sampai Pemilik menyalakannya di Pengaturan › Notifikasi otomatis. Lihat `docs/flow.md` §5a.

Tiga aplikasi di satu monorepo:
1. **apps/web**: web pembeli (desktop + mobile web, satu kode responsif).
2. **apps/admin**: panel admin, **aplikasi terpisah** dengan login dan cookie sendiri, dilayani di path **`/admin`** pada domain yang sama dengan web pembeli (keputusan pemilik 2 Des 2026, menggantikan subdomain `admin.`). Halaman verifikasi dan update pengiriman wajib nyaman dipakai di HP.
3. **apps/api**: backend Go yang dipakai oleh kedua aplikasi.

## Aturan wajib
- **Jangan menyebut nama mitra logistik/kurir mana pun** di UI, kode, seed, commit, maupun dokumentasi. Pakai istilah "mitra logistik berpendingin".
- **Tidak ada payment gateway di versi ini.** Jangan membuat VA/QRIS/kartu. Metode bayar hanya "Transfer bank".
- **Rekening bank, nomor PIRT/halal, dan nomor resi tidak boleh di-hardcode.** Rekening diambil dari tabel `bank_accounts`, diisi admin lewat halaman Rekening. Seed memakai placeholder seperti `[NAMA BANK 1]` / `[NOMOR REKENING]`.
- **Kerja sama dapur memakai harga distributor** (keputusan pemilik, 9 Des 2026; tidak ada skema bagi hasil). Harga distributor per produk di `products.distributor_price`, di-snapshot ke `order_items.unit_cost` saat checkout; hak dapur = Σ(qty × harga distributor) − refund dapur. Harga distributor tidak boleh di-hardcode atau ditulis di seed dan tidak pernah dikirim ke pembeli. Selama belum diisi, tampilkan placeholder `[HARGA DISTRIBUTOR]`. Lihat `docs/flow.md` §7.
- **WhatsApp resmi Frosmart: 0838-7935-7540** (`https://wa.me/6283879357540`).
- Semua teks UI dalam **Bahasa Indonesia**, mengikuti copy di screenshot. Kalau copy ambigu, tanya dulu.
- Semua angka di screenshot (harga, rating, nama pembeli, nama dapur, tarif ongkir, laporan) adalah **data contoh**. Taruh di seed, jangan di komponen.
- Foto di `assets/img/` hanya sementara (lihat `assets/CREDITS.md`).

## Sumber desain
- `reference/screens/*.jpg`: screenshot setiap layar. Nama file `Layar--state.jpg` menunjukkan state, misalnya `StatusPesanan--ditolak.jpg`. File dengan akhiran `-M` adalah versi mobile (lebar 402 px).
- `docs/screens.md`: daftar layar → rute → state yang harus ada.
- `docs/flow.md`: status pesanan, aturan bisnis, peran admin, dan template WA. **Ini sumber kebenaran logika.**
- `docs/api.md`: model data dan endpoint.
- `docs/deploy-vps.md`: cara deploy.

## Gaya visual (sudah final di screenshot)
- **Logo**:
  - `assets/img/brand/logo-full.png` untuk navbar terang;
  - `logo-full-white.png` untuk sidebar admin dan latar gelap;
  - `logo-icon.png` untuk favicon.
- **Font** (`next/font/local`, file woff2 di `packages/ui/assets/fonts`, lisensi OFL; build tidak mengambil Google Fonts):
  - judul: **Bricolage Grotesque** 800, `letter-spacing:-.035em`;
  - teks: **Figtree** 400–800;
  - label, angka, ID pesanan, suhu, dan nominal: **IBM Plex Mono** 500–600.
- **Token warna** (Tailwind v4 `@theme`, taruh di `packages/ui` supaya dipakai web dan admin):
  ```
  --color-purple:#6D28D9  --color-purple-dark:#2A1458  --color-purple-soft:#F1ECFD
  --color-yellow:#FFC83A  --color-yellow-soft:#FFF4D4  --color-ice:#E7F1F7  --color-ice-ink:#1D4A66
  --color-ink:#1C1A27     --color-muted:#625E73        --color-line:#E8E5EE
  --color-bg:#F8F7F4      --color-paper:#FFFDF8        --color-admin-bg:#F4F3F7
  --color-success:#0B7A43 --color-success-soft:#E3F5EA
  --color-warn:#9A4508    --color-warn-soft:#FFF1E6    --color-danger:#B42318
  --color-wa:#1FAF55
  ```
- **Radius**: tombol 10–12 px, kartu 14–18 px, pill 999 px. **Ikon**: `lucide-react`.
- **Komponen khas** (bangun sekali di `packages/ui`):
  - `TempLogSlip`: struk log suhu, kertas miring −1°, font mono;
  - `DashedTimeline`: timeline garis putus-putus;
  - `StatusStepper`: 7 tahap;
  - `ProofPhoto`;
  - `PlaceholderChip`: chip kuning putus-putus untuk data yang belum diisi admin;
  - `WaButton`: tombol yang membuka `wa.me` dengan teks template.
- **Hindari gaya "template AI"**: tidak ada emoji, gradient berlebihan, atau ikon di kotak berwarna di mana-mana.
- **Mobile pembeli (≤ 640 px)**: tab bar bawah (Belanja, Kategori, Pesanan, Akun), header dengan tombol back, bottom sheet, dan tombol aksi menempel di bawah.
- **Mobile admin**: bottom nav (Beranda, Verifikasi, Pesanan, Lainnya). Desktop memakai sidebar gelap berkelompok.

## Stack
> Keputusan pemilik (1 Des 2026, menggantikan keputusan Supabase 25 Nov): backend Go; **database Postgres di server sendiri**, **object storage Cloudflare R2** (S3-compatible, satu bucket privat), dan **auth dibuat sendiri** di API Go (`internal/auth`). Tidak ada Supabase.

```
frosmart/
  apps/web     → Next.js 15 (App Router, TS strict, Tailwind v4)
  apps/admin   → Next.js 15 (App Router, TS strict, Tailwind v4)
  apps/api     → Go 1.23 (chi, pgx + sqlc, golang-migrate, slog, asynq)
  packages/ui  → token Tailwind + komponen bersama (React)
  infra/       → Dockerfile SATU container (caddy, web, admin, api, worker, redis 7 di bawah supervisord), compose lokal/produksi/dev, Caddyfile
```
- **Data**: fetch dari API Go di Server Components; TanStack Query untuk interaksi klien. Keranjang tamu disimpan di Zustand + localStorage, lalu digabung ke keranjang server saat login.
- **Validasi**: zod di web dan admin, validator di handler Go. Pesan error dalam Bahasa Indonesia.
- **Penyimpanan file (S3-compatible)**:
  - Buat interface `ObjectStorage` (aws-sdk-go-v2 dengan endpoint dari env), diarahkan ke **Cloudflare R2** (dev: storage S3 tiruan di `infra/docker-compose.yml`). Satu bucket privat; foto produk disajikan lewat `GET /api/v1/media/...` hanya untuk file yang tercatat publik di `uploads`.
  - Upload memakai **presigned PUT** dari API (cek tipe dan maks. 5 MB), lalu API mengonfirmasi upload dan mencatat `uploads`.
  - Bucket **private**. File dibaca lewat **presigned GET** berumur pendek, dan bukti transfer hanya bisa dibuka pemilik pesanan dan admin.
  - Foto produk boleh di bucket/prefix publik.
- **Auth pembeli**:
  - JWT akses HS256 (15 menit) + refresh token berotasi (30 hari, hash di `auth_sessions`, pemakaian ulang token lama mencabut sesi), keduanya di cookie HttpOnly, Secure, SameSite=Lax.
  - Login dengan nomor WhatsApp **atau** email + kata sandi. Identitas & hash sandi (bcrypt) di tabel `auth_accounts`, dikelola API Go (`internal/auth`). Reset sandi & undangan admin lewat tautan email sekali pakai (SMTP). Browser hanya bicara dengan API.
- **Auth admin**:
  - akun login di `auth_accounts`, ditautkan ke tabel `admins` (`auth_user_id`) yang menyimpan peran, percobaan gagal, dan kunci;
  - tabel `admins` terpisah, cookie terpisah (`fma_*`, berbeda dari cookie pembeli `fm_*`);
  - kunci akun 15 menit setelah 5 kali gagal;
  - keluar otomatis setelah 8 jam tidak aktif;
  - siapkan TOTP di belakang flag (nonaktif).
- **Peran admin**: Pemilik, Admin operasional, Admin katalog. Matriks izin ada di `docs/flow.md`. Cek izin **di API**, bukan hanya menyembunyikan menu.
- **Keamanan**:
  - cek kepemilikan di setiap endpoint (cegah IDOR);
  - rate limit untuk login, checkout, dan upload;
  - SameSite + header `X-Requested-With` untuk CSRF;
  - sqlc (prepared statements);
  - setiap aksi admin yang mengubah data dicatat di `admin_activity_log`.
- **Job (asynq)**:
  - batalkan pesanan yang lewat batas transfer dan kembalikan stok;
  - selesai otomatis 2 hari setelah diterima;
  - pengingat admin kalau bukti menunggu > 30 menit (badge di panel saja, tanpa WA otomatis).
- **Testing**:
  - Go `testing` + testcontainers (Postgres, MinIO sebagai pengganti S3 di tes);
  - Vitest untuk komponen kunci;
  - Playwright untuk alur: belanja → checkout → unggah bukti → admin terima → admin isi resi → pembeli konfirmasi diterima.

## Definisi selesai per layar
1. Tampilan desktop dan mobile cocok dengan screenshot, **termasuk setiap state** (file `--state`).
2. State loading, kosong, dan error ditangani. Pola admin ada di `Admin-Kondisi.jpg`.
3. Bisa dipakai dengan keyboard, label form dan `aria-*` benar, kontras ≥ 4.5:1.
4. Data berasal dari API (seed), bukan hardcode.
5. Aksi yang memindahkan uang atau mengabari pembeli selalu lewat dialog konfirmasi.
