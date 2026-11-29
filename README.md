# Frosmart — versi manual

Marketplace frozen food multi-dapur. Transfer bank diverifikasi admin, kurir dipesan manual, WhatsApp lewat `wa.me`.
Konteks & aturan: `CLAUDE.md`. Logika bisnis: `docs/flow.md`.

| Bagian | Isi |
|---|---|
| `apps/api` | Go: REST `/api/v1`, worker asynq, migrasi, seed |
| `apps/web` | Next.js 15 — web pembeli (mulai Tahap 2) |
| `apps/admin` | Next.js 15 — panel admin (mulai Tahap 4) |
| `packages/ui` | Token Tailwind v4 + komponen bersama |
| `supabase/` | Supabase lokal: Postgres, Storage (S3), Auth |
| `infra/` | Redis dev, docker-compose, nginx |

## Setup lokal

Prasyarat (pasang sendiri): Go ≥ 1.25, Docker, Node 22 + pnpm, Supabase CLI.
```
brew install go node@22 pnpm supabase/tap/supabase
```

1. `supabase start` → catat `API URL`, `anon key`, `service_role key`, `JWT secret`, `S3 Access Key`, `S3 Secret Key` dari `supabase status`.
2. `cp .env.example .env` lalu isi nilai di atas + `SEED_ADMIN_OWNER_EMAIL`, `SEED_ADMIN_OWNER_PASSWORD`, `SEED_DEMO_PASSWORD` (min. 8 karakter).
3. `docker compose -f infra/docker-compose.yml up -d redis`
4. `cd apps/api && make seed` — migrasi, bucket, data contoh, akun demo, foto contoh.
5. `make run` (API :8080) dan `make worker`.
6. Cek: `curl localhost:8080/healthz`.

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

Playwright (alur belanja → checkout → transfer → unggah bukti → menunggu verifikasi), desktop & mobile.
Jalankan web + API dengan data seed dulu. Sesi pembeli dibuat dari cookie bertanda tangan, jadi
**hanya untuk lingkungan tes** (rahasia JWT tes, bukan milik Supabase produksi):
```
E2E_BASE_URL=http://localhost:3000 E2E_JWT_SECRET=<SUPABASE_JWT_SECRET lingkungan tes> \
E2E_AUTH_USER_ID=<auth_user_id pembeli seed> npx playwright test
```

Job worker (`frosmart worker`): pesanan yang lewat batas transfer dibatalkan tiap menit dan stoknya
dikembalikan. Bukti yang sedang dicek admin tidak ikut kadaluarsa.
