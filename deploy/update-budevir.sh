#!/usr/bin/env bash
set -euo pipefail
# BuDevir (budevir.com) — Tek Komutla Canlı Güncelleme, WAF, Fail2Ban & Çekirdek Sertleştirme
APP_DIR="/var/www/mizan"
DOMAIN_NAME="${DOMAIN_NAME:-budevir.com}"

cd "$APP_DIR"
git pull origin main
npm ci --no-audit --no-fund
npm run build

cd "$APP_DIR/deploy"
docker compose -f docker-compose.turkiye.yml --env-file .env up -d --build

# 1. Sertleştirilmiş Nginx yapılandırmasını (sıfır dış kaynak CSP + WAF + hız sınırları) uygula
if [ -f "/etc/letsencrypt/live/${DOMAIN_NAME}/fullchain.pem" ]; then
  cp "$APP_DIR/deploy/nginx-turkiye-kvkk.conf" "/etc/nginx/sites-available/mizan.conf"
  sed -i "s/SENIN_DOMAININ.com.tr/${DOMAIN_NAME}/g" "/etc/nginx/sites-available/mizan.conf"
fi
nginx -t && systemctl reload nginx

# 2. Fail2Ban Nginx WAF & SSH Otomatik IP Engelleme (2 saat ban)
if command -v fail2ban-client >/dev/null 2>&1; then
  cat << 'EOF' > /etc/fail2ban/filter.d/budevir-waf.conf
[Definition]
failregex = ^<HOST> - .* "(GET|POST|DELETE|HEAD|PUT|OPTIONS) .* HTTP/.*" (403|429|444)
ignoreregex =
EOF

  cat << 'EOF' > /etc/fail2ban/jail.d/budevir.local
[sshd]
enabled = true
maxretry = 4
findtime = 10m
bantime = 2h

[budevir-waf]
enabled = true
port = http,https
filter = budevir-waf
logpath = /var/log/nginx/access.log
maxretry = 8
findtime = 2m
bantime = 2h
EOF
  systemctl restart fail2ban || true
fi

# 3. Linux Çekirdek SYN-Flood ve IP Spoofing Koruması
cat << 'EOF' > /etc/sysctl.d/99-budevir-hardening.conf
net.ipv4.tcp_syncookies = 1
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.default.rp_filter = 1
net.ipv4.icmp_echo_ignore_broadcasts = 1
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.tcp_max_syn_backlog = 2048
EOF
sysctl --system >/dev/null 2>&1 || true

echo "BuDevir (https://${DOMAIN_NAME}) başarıyla güncellendi ve tüm güvenlik kalkanları aktifleştirildi!"
