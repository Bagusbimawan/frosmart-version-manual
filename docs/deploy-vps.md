# Deploy ke VPS Ubuntu (Docker Compose + Nginx + Certbot)

## Layanan
- `web`: Next.js pembeli (`output: 'standalone'`), port 3000 → `frosmart.example`
- `admin`: Next.js admin, port 3001 → `admin.frosmart.example`
- `api`: Go, port 8080 → `frosmart.example/api/` dan `admin.frosmart.example/api/`. Migrasi dijalankan saat start.
- `worker`: biner Go yang sama dengan mode `worker` (asynq: kadaluarsa, auto-selesai, pengingat).
- `postgres:16` (volume `pgdata`) dan `redis:7`.
- **Object storage S3-compatible** (R2/S3/MinIO): bucket private `frosmart-private` untuk bukti transfer, foto serah terima, foto komplain, dan bukti refund/pencairan. Bucket atau prefix publik `frosmart-public` untuk foto produk.

## Variabel env (`.env.production`, jangan di-commit)
```
DATABASE_URL, REDIS_URL, JWT_SECRET, ADMIN_JWT_SECRET
WEB_ORIGIN, ADMIN_ORIGIN, COOKIE_DOMAIN_WEB, COOKIE_DOMAIN_ADMIN
S3_ENDPOINT, S3_REGION, S3_ACCESS_KEY, S3_SECRET_KEY, S3_BUCKET_PRIVATE, S3_BUCKET_PUBLIC, S3_PUBLIC_BASE_URL
UPLOAD_MAX_MB=5, PRESIGN_TTL_SECONDS=300
SEED_ADMIN_OWNER_EMAIL, SEED_ADMIN_OWNER_PASSWORD   (hanya untuk seed awal)
FROSMART_WA=6283879357540
TZ=Asia/Jakarta
```

## Langkah
1. Di VPS: `apt install docker.io docker-compose-plugin nginx certbot python3-certbot-nginx`.
2. Clone repo, lalu buat `.env.production`.
3. `docker compose -f infra/docker-compose.prod.yml --env-file .env.production up -d --build`
4. Pasang server block dari `infra/nginx.conf` untuk kedua domain, lalu jalankan `sudo certbot --nginx -d frosmart.example -d admin.frosmart.example`.
5. Atur CORS bucket: izinkan PUT dari kedua origin (untuk presigned upload).
6. Backup: `pg_dump` harian via cron ke bucket terpisah. Aktifkan versioning di bucket private kalau tersedia.
7. Setelah deploy, Pemilik login di admin dan mengisi **rekening bank asli**, tarif ongkir, dan jadwal jemput lewat panel.
