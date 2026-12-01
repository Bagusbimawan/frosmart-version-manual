#!/usr/bin/env bash
# Opsional, kalau domain diproksikan Cloudflare (awan oranye): port 80/443 hanya menerima IP Cloudflare,
# jadi IP VPS tidak bisa diserang langsung. Jalankan di VPS sebagai root; ulangi sebulan sekali (cron).
# Catatan: Docker bisa melewati aturan ufw untuk port yang di-publish. Karena itu aturan juga dipasang
# di rantai DOCKER-USER (iptables), yang selalu dicek Docker.
set -euo pipefail
v4=$(curl -fsS https://www.cloudflare.com/ips-v4)
v6=$(curl -fsS https://www.cloudflare.com/ips-v6)

iptables -N FROSMART-CF 2>/dev/null || iptables -F FROSMART-CF
for ip in $v4; do iptables -A FROSMART-CF -s "$ip" -j RETURN; done
iptables -A FROSMART-CF -j DROP
iptables -C DOCKER-USER -p tcp -m multiport --dports 80,443 -j FROSMART-CF 2>/dev/null \
  || iptables -I DOCKER-USER -p tcp -m multiport --dports 80,443 -j FROSMART-CF

ip6tables -N FROSMART-CF 2>/dev/null || ip6tables -F FROSMART-CF
for ip in $v6; do ip6tables -A FROSMART-CF -s "$ip" -j RETURN; done
ip6tables -A FROSMART-CF -j DROP
ip6tables -C DOCKER-USER -p tcp -m multiport --dports 80,443 -j FROSMART-CF 2>/dev/null \
  || ip6tables -I DOCKER-USER -p tcp -m multiport --dports 80,443 -j FROSMART-CF

echo "Port 80/443 sekarang hanya menerima Cloudflare. Simpan aturan: apt install iptables-persistent && netfilter-persistent save"
