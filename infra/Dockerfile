# Frosmart dalam SATU container: Caddy (80/443) → web (:13000) & admin di /admin (:13001) → API Go (:8080),
# plus worker (job + notifikasi) dan Redis. Proses dijaga supervisord (restart otomatis).
# Postgres dan object storage (R2) tetap di luar container.
#
#   docker build -f infra/Dockerfile --build-arg NEXT_PUBLIC_STORAGE_URL=https://frosmart.example -t frosmart .
#
# NEXT_PUBLIC_STORAGE_URL (domain foto produk) dibaca saat build.

# ---------- API Go ----------
FROM golang:1.26-alpine AS api
WORKDIR /src
COPY apps/api/go.mod apps/api/go.sum ./
RUN go mod download
COPY apps/api/ ./
# Versi aplikasi (tampil di /healthz) diambil dari package.json root.
COPY package.json /tmp/root-package.json
RUN VERSION=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' /tmp/root-package.json | head -1) && \
    CGO_ENABLED=0 go build -trimpath -tags timetzdata \
      -ldflags="-s -w -X github.com/frosmart/frosmart-manual/apps/api/internal/http.Version=${VERSION}" \
      -o /out/frosmart ./cmd/frosmart

# ---------- Caddy + plugin rate limit & IP Cloudflare ----------
FROM caddy:2-builder AS caddy
RUN xcaddy build \
    --with github.com/mholt/caddy-ratelimit \
    --with github.com/WeidiDeng/caddy-cloudflare-ip

# ---------- Web & admin (Next.js standalone) ----------
FROM node:22-alpine AS next
RUN corepack enable && corepack prepare pnpm@10.24.0 --activate
WORKDIR /repo
ARG NEXT_PUBLIC_STORAGE_URL
ENV NEXT_PUBLIC_STORAGE_URL=$NEXT_PUBLIC_STORAGE_URL API_INTERNAL_URL=http://127.0.0.1:8080 NEXT_TELEMETRY_DISABLED=1
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/
COPY apps/admin/package.json apps/admin/
COPY packages/ui/package.json packages/ui/
RUN pnpm install --frozen-lockfile --filter "@frosmart/web..." --filter "@frosmart/admin..."
COPY packages packages
COPY assets assets
COPY apps/web apps/web
COPY apps/admin apps/admin
RUN pnpm --filter @frosmart/web build && pnpm --filter @frosmart/admin build

# ---------- Runtime ----------
FROM node:22-alpine
RUN apk add --no-cache supervisor redis tzdata ca-certificates libcap \
 && addgroup -S app && adduser -S -G app app \
 && mkdir -p /data/redis /data/caddy /data/config /app \
 && chown -R app:app /data
COPY --from=api /out/frosmart /usr/local/bin/frosmart
COPY --from=caddy /usr/bin/caddy /usr/local/bin/caddy
# Caddy jalan sebagai user biasa tapi boleh membuka port 80/443.
RUN setcap cap_net_bind_service=+ep /usr/local/bin/caddy
# Dua output standalone di folder terpisah (node_modules masing-masing berbeda).
COPY --from=next --chown=app:app /repo/apps/web/.next/standalone /app/web
COPY --from=next --chown=app:app /repo/apps/web/.next/static /app/web/apps/web/.next/static
COPY --from=next --chown=app:app /repo/apps/web/public /app/web/apps/web/public
COPY --from=next --chown=app:app /repo/apps/admin/.next/standalone /app/admin
COPY --from=next --chown=app:app /repo/apps/admin/.next/static /app/admin/apps/admin/.next/static
COPY --from=next --chown=app:app /repo/apps/admin/public /app/admin/apps/admin/public
COPY infra/caddy/Caddyfile infra/caddy/Caddyfile.local /etc/caddy/
# Foto contoh untuk seed demo (hanya dipakai di luar produksi).
COPY --chown=app:app assets/img/landing /app/seed-assets
COPY infra/docker/supervisord.conf /etc/supervisord.conf
COPY --chmod=755 infra/docker/healthcheck.sh /usr/local/bin/healthcheck

ENV TZ=Asia/Jakarta NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 \
    APP_ENV=production COOKIE_SECURE=true REDIS_URL=redis://127.0.0.1:6379/0 \
    XDG_DATA_HOME=/data XDG_CONFIG_HOME=/data/config CADDYFILE=/etc/caddy/Caddyfile
VOLUME /data
EXPOSE 80 443 443/udp 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD ["/usr/local/bin/healthcheck"]
CMD ["supervisord", "-c", "/etc/supervisord.conf"]
