#!/usr/bin/env bash
# Deploy Frosmart ke VPS dari laptop (jalankan di root repo):
#   bash infra/deploy.sh root@191.222.34.79
#
# Yang dilakukan:
#   1. Kirim .env.production ke VPS (/opt/frosmart/.env.production, izin 600). File ini tidak ada di GitHub.
#   2. Di VPS: pasang Docker & firewall (sekali), tambah swap kalau RAM kecil, ambil kode terbaru dari GitHub,
#      build & jalankan container, tunggu sehat.
#   Database produksi TIDAK di-seed otomatis. Hanya untuk server baru yang DB-nya masih kosong:
#     SEED=1 bash infra/deploy.sh root@IP_VPS   (data dasar + akun Pemilik dari SEED_ADMIN_OWNER_*)
# SSH akan menanyakan sandi VPS kalau belum memakai SSH key.
set -euo pipefail

TARGET="${1:?Pakai: bash infra/deploy.sh root@IP_VPS}"
REPO="${REPO:-https://github.com/Bagusbimawan/frosmart-version-manual.git}"
BRANCH="${BRANCH:-main}"
SEED="${SEED:-0}"
DIR=/opt/frosmart

[ -f .env.production ] || { echo ".env.production tidak ada di folder ini (jalankan dari root repo)."; exit 1; }
grep -q '^AUTH_JWT_SECRET=.\{32,\}' .env.production || { echo "AUTH_JWT_SECRET di .env.production kosong/terlalu pendek."; exit 1; }

# Satu koneksi SSH dipakai ulang supaya sandi cukup diketik sekali.
CTL="$HOME/.ssh/frosmart-deploy-%r@%h:%p"
SSH=(ssh -o ControlMaster=auto -o ControlPath="$CTL" -o ControlPersist=10m -o StrictHostKeyChecking=accept-new)
trap '"${SSH[@]}" -O exit "$TARGET" 2>/dev/null || true' EXIT

echo "==> Menyiapkan folder & mengirim .env.production"
"${SSH[@]}" "$TARGET" "mkdir -p $DIR && chmod 700 $DIR"
scp -o ControlPath="$CTL" -q .env.production "$TARGET:$DIR/.env.production.new"

echo "==> Menjalankan deploy di VPS"
"${SSH[@]}" "$TARGET" REPO="$REPO" BRANCH="$BRANCH" DIR="$DIR" SEED="$SEED" bash -s <<'REMOTE'
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

if ! command -v docker >/dev/null 2>&1; then
  echo "--> Memasang Docker"
  apt-get update -qq && apt-get install -y -qq ca-certificates curl git >/dev/null
  curl -fsSL https://get.docker.com | sh >/dev/null
fi
command -v git >/dev/null 2>&1 || { apt-get update -qq && apt-get install -y -qq git >/dev/null; }

# Build Next.js butuh memori; tambah swap 2 GB kalau RAM < 3 GB dan belum ada swap.
if [ "$(free -m | awk '/^Mem:/{print $2}')" -lt 3000 ] && [ "$(swapon --show | wc -l)" -eq 0 ]; then
  echo "--> Menambah swap 2 GB"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if command -v ufw >/dev/null 2>&1; then
  ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw allow 443/udp >/dev/null
  ufw --force enable >/dev/null
fi

if [ -d "$DIR/app/.git" ]; then
  echo "--> Mengambil kode terbaru"
  git -C "$DIR/app" fetch -q origin "$BRANCH" && git -C "$DIR/app" reset -q --hard "origin/$BRANCH"
else
  echo "--> Clone repo"
  git clone -q --branch "$BRANCH" "$REPO" "$DIR/app"
fi
mv "$DIR/.env.production.new" "$DIR/app/.env.production" && chmod 600 "$DIR/app/.env.production"

cd "$DIR/app"
COMPOSE=(docker compose -f infra/docker-compose.prod.yml --env-file .env.production)
echo "--> Build & jalankan container (build pertama ±5–10 menit)"
"${COMPOSE[@]}" up -d --build </dev/null

echo "--> Menunggu container sehat"
for i in $(seq 1 90); do
  s=$(docker inspect frosmart-frosmart-1 --format '{{.State.Health.Status}}' 2>/dev/null || true)
  [ "$s" = healthy ] && break
  sleep 5
done
echo "    status: ${s:-tidak diketahui}"
# </dev/null: skrip ini dibaca dari stdin (bash -s); tanpa ini docker ikut menelan sisa skrip.
"${COMPOSE[@]}" exec -T frosmart supervisorctl status </dev/null || true

if [ "$SEED" = 1 ]; then
  echo "--> Seed (SEED=1): data dasar + akun Pemilik"
  "${COMPOSE[@]}" exec -T frosmart frosmart seed </dev/null 2>&1 | grep -E '"(WARN|ERROR)"|selesai|siap' || true
else
  echo "--> Seed dilewati (database produksi tidak di-seed)"
fi
docker image prune -f </dev/null >/dev/null
echo "--> Selesai. Log: cd $DIR/app && docker compose -f infra/docker-compose.prod.yml logs -f"
REMOTE

echo "==> Cek dari luar"
D=$(grep '^WEB_DOMAIN=' .env.production | cut -d= -f2)
for u in "https://$D/" "https://$D/admin/login"; do
  printf '%s → %s\n' "$u" "$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$u" || echo gagal)"
done
