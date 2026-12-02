# Frosmart — versi manual

Marketplace frozen food multi-dapur. Transfer bank diverifikasi admin, kurir dipesan manual, WhatsApp lewat `wa.me`.
Konteks & aturan: `CLAUDE.md`. Logika bisnis: `docs/flow.md`.

| Bagian | Isi |
|---|---|
| `apps/api` | Go: REST `/api/v1`, worker asynq, migrasi, seed |
| `apps/web` | Next.js 15 — web pembeli (:3000) |
| `apps/admin` | Next.js 15 — panel admin di path `/admin` (dev: http://localhost:3001/admin) |
| `packages/ui` | Token Tailwind v4 + komponen bersama |
| `infra/` | `Dockerfile` satu container (Caddy + web + admin + API + worker + Redis), compose lokal & produksi, compose dev, Caddyfile |
| `e2e/` | Playwright: alur pembeli & alur lengkap pembeli ↔ admin |

## Jalankan lokal dengan Docker (paling mudah)
Satu container yang sama dengan produksi, plus Postgres dan storage S3 tiruan. Hanya butuh Docker.
1. `cp .env.example .env`, lalu isi `AUTH_JWT_SECRET` (`openssl rand -base64 48`), `SEED_ADMIN_OWNER_EMAIL`, `SEED_ADMIN_OWNER_PASSWORD`, dan `SEED_DEMO_PASSWORD`.
2. `docker compose -f infra/docker-compose.local.yml up -d --build`
3. Seed data contoh (sekali): `docker compose -f infra/docker-compose.local.yml exec frosmart frosmart seed -assets /app/seed-assets`
4. Buka web di http://localhost:3000 dan panel admin di http://localhost:3000/admin.

Log semua proses: `docker compose -f infra/docker-compose.local.yml logs -f`. Status proses:
`docker compose -f infra/docker-compose.local.yml exec frosmart supervisorctl status`.

## Setup lokal untuk mengembangkan kode

Prasyarat (pasang sendiri): Go ≥ 1.26, Docker, Node 22 + pnpm.
```
brew install go node@22 pnpm
```

1. `docker compose -f infra/docker-compose.yml up -d` (Postgres :5433, storage S3 tiruan :9000, Redis :6379).
2. `cp .env.example .env`, lalu isi `AUTH_JWT_SECRET` (`openssl rand -base64 48`), `SEED_ADMIN_OWNER_EMAIL`, `SEED_ADMIN_OWNER_PASSWORD`, dan `SEED_DEMO_PASSWORD` (min. 8 karakter).
3. `cd apps/api && make seed` — migrasi, bucket, data contoh, akun demo, foto contoh.
4. `make run` (API :8080) dan `make worker`.
5. Cek: `curl localhost:8080/healthz`.
6. Di root: `pnpm install`, lalu `pnpm dev:web` (:3000) dan `pnpm dev:admin` (http://localhost:3001/admin).
   Keduanya meneruskan `/api/*` ke API (`API_INTERNAL_URL`, default `http://127.0.0.1:8080`).
   `NEXT_PUBLIC_STORAGE_URL` = origin web (`http://localhost:3000`), karena foto produk disajikan lewat `/api/v1/media`.

### Key yang perlu diisi sebelum dipakai sungguhan
| Variabel | Dari mana |
|---|---|
| `DATABASE_URL` | Server Postgres Anda |
| `AUTH_JWT_SECRET` | `openssl rand -base64 48` (rahasia, jangan dibagikan) |
| `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET` | Cloudflare R2 → API token (Object Read & Write) |
| `S3_PUBLIC_BASE_URL` | `<origin web>/api/v1/media` |
| `SMTP_*` | Layanan email transaksional (reset sandi, undangan admin, notifikasi pesanan) |
| `SEED_ADMIN_OWNER_EMAIL/PASSWORD`, `SEED_DEMO_PASSWORD` | Anda tentukan sendiri (hanya untuk seed) |

Setelah login sebagai Pemilik, isi lewat panel (bukan di kode): **Rekening bank** asli, tarif **Ongkir**,
**Jadwal jemput**, nomor PIRT/halal di **Produk**, dan skema bagi hasil di **Dapur mitra**.

### Akun demo (sandi dari `.env`, tidak ada di repo)
| Peran | Login |
|---|---|
| Pemilik | `SEED_ADMIN_OWNER_EMAIL` |
| Admin operasional | `dewi@frosmart.test` |
| Admin katalog | `nadia@frosmart.test` |
| Pembeli | `rina@frosmart.test` / `081200001234` |

## Tes
```
cd apps/api && go test ./...
# integrasi upload + checkout (Postgres + S3 apa saja, mis. adobe/s3mock):
#   kunci stok saat berebut, kode unik tidak bentrok, bukti transfer, kadaluarsa mengembalikan stok
TEST_DATABASE_URL=postgres://… TEST_S3_ENDPOINT=http://127.0.0.1:9090 go test ./internal/service/
pnpm --filter @frosmart/ui test
```

Playwright: (1) belanja → checkout → transfer → unggah bukti (desktop & mobile), (2) alur lengkap
beli → bukti → admin terima → admin isi resi → pembeli konfirmasi diterima → selesai, (3) komplain →
keputusan refund → refund ditransfer dengan bukti. Jalankan web, admin, dan API dengan data seed dulu.
Sesi dibuat dari cookie bertanda tangan, jadi **hanya untuk lingkungan tes** (rahasia JWT tes):
```
E2E_BASE_URL=http://localhost:3000 E2E_ADMIN_URL=http://localhost:3001/admin \
E2E_JWT_SECRET=<AUTH_JWT_SECRET lingkungan tes> \
E2E_AUTH_USER_ID=<auth_user_id pembeli seed> E2E_ADMIN_AUTH_USER_ID=<auth_user_id admin operasional seed> \
E2E_DATABASE_URL=<DATABASE_URL tes> npx playwright test
```

Job worker (`frosmart worker`): pesanan yang lewat batas transfer dibatalkan tiap menit dan stoknya
dikembalikan (bukti yang sedang dicek admin tidak ikut kadaluarsa); pesanan yang sudah diterima selesai
otomatis setelah N hari (diatur di Rekening & aturan); badge pengingat bukti yang menunggu > 30 menit.

## Panel admin
| Menu | Peran |
|---|---|
| Dashboard, Laporan | semua peran (unduh CSV: Pemilik & operasional) |
| Verifikasi pembayaran, Pesanan & pengiriman, Komplain & refund, Pembeli & ulasan | Pemilik, operasional |
| Produk, Dapur mitra | Pemilik, katalog |
| Pencairan dapur, Ongkir/area/jadwal, Rekening bank, Akun admin | Pemilik |

Izin dicek di API (`requirePerm`), bukan hanya disembunyikan di menu. Semua perubahan admin tercatat di
`admin_activity_log`. Tombol WhatsApp hanya membuka `wa.me` dan dicatat sebagai "WA dibuka".

## Deploy
Lihat `docs/deploy-vps.md`: satu container (`infra/Dockerfile`) dengan Docker Compose; Postgres sendiri dan Cloudflare R2 di luar container.
