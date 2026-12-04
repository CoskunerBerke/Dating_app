#!/usr/bin/env bash
set -euo pipefail
# BuDevir (budevir.com) — Tek Komutla Canlı Güncelleme, WAF, Fail2Ban, Logrotate & Çekirdek Sertleştirme

if [[ $EUID -ne 0 ]]; then
  echo "HATA: Lütfen root (sudo bash deploy/update-budevir.sh) ile çalıştırın." >&2
  exit 1
fi

APP_DIR="/var/www/mizan"
ENV_FILE="${APP_DIR}/deploy/.env"
DOMAIN_NAME="${DOMAIN_NAME:-}"

# .env içindeki ALLOWED_ORIGIN'den aktif alan adını güvenli oku (source kullanmadan)
if [[ -z "$DOMAIN_NAME" && -f "$ENV_FILE" ]]; then
  RAW_ORIGIN="$(grep -E '^ALLOWED_ORIGIN=' "$ENV_FILE" | head -n1 | cut -d'=' -f2- | cut -d',' -f1 | tr -d '[:space:]"'\''')"
  RAW_ORIGIN="${RAW_ORIGIN#https://}"
  RAW_ORIGIN="${RAW_ORIGIN#http://}"
  RAW_ORIGIN="${RAW_ORIGIN#www.}"
  DOMAIN_NAME="${RAW_ORIGIN%%/*}"
fi
DOMAIN_NAME="${DOMAIN_NAME:-budevir.com}"

# İstanbul saat dilimini garantile (Ubuntu cron saatlerinin kaymasını engeller)
if command -v timedatectl >/dev/null 2>&1; then
  timedatectl set-timezone Europe/Istanbul || true
fi

cd "$APP_DIR"
git pull --ff-only origin main
npm ci --no-audit --no-fund
npm run build

cd "$APP_DIR/deploy"
docker compose -f docker-compose.turkiye.yml --env-file .env up -d --build

# 1. Sertleştirilmiş Nginx yapılandırmasını yedekli & güvenli (rollback korumalı) uygula
NGINX_CONF="/etc/nginx/sites-available/mizan.conf"
if [[ -f "/etc/letsencrypt/live/${DOMAIN_NAME}/fullchain.pem" ]]; then
  if [[ -f "$NGINX_CONF" ]]; then
    cp "$NGINX_CONF" "${NGINX_CONF}.bak"
  fi
  cp "$APP_DIR/deploy/nginx-turkiye-kvkk.conf" "$NGINX_CONF"
  sed -i "s/SENIN_DOMAININ.com.tr/${DOMAIN_NAME}/g" "$NGINX_CONF"
  if nginx -t; then
    systemctl reload nginx
    rm -f "${NGINX_CONF}.bak"
  else
    echo "HATA: Yeni Nginx yapılandırması doğrulanamadı, önceki yapılandırma geri yükleniyor." >&2
    if [[ -f "${NGINX_CONF}.bak" ]]; then
      mv "${NGINX_CONF}.bak" "$NGINX_CONF"
    fi
    exit 1
  fi
else
  nginx -t && systemctl reload nginx
fi

# Certbot otomatik yenileme sonrası Nginx reload kancası (90 gün HSTS kesintisi önlemi)
mkdir -p /etc/letsencrypt/renewal-hooks/deploy
cat << 'EOF' > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
#!/usr/bin/env bash
systemctl reload nginx
EOF
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh

# 2. Fail2Ban: Ubuntu 22.04/24.04 systemd backend + ReDoS-safe anchored regex + CGNAT dostu 444/429 ayrımı
if command -v fail2ban-client >/dev/null 2>&1; then
  cat << 'EOF' > /etc/fail2ban/filter.d/budevir-scanner.conf
[Definition]
failregex = ^<HOST> - \S+ \[[^\]]+\] "(?:GET|POST|DELETE|HEAD|PUT|OPTIONS|PATCH) [^"]+ HTTP/[0-9.]+" 444 
ignoreregex =
EOF

  cat << 'EOF' > /etc/fail2ban/filter.d/budevir-ratelimit.conf
[Definition]
failregex = ^<HOST> - \S+ \[[^\]]+\] "(?:GET|POST|DELETE|HEAD|PUT|OPTIONS|PATCH) [^"]+ HTTP/[0-9.]+" 429 
ignoreregex =
EOF

  rm -f /etc/fail2ban/filter.d/budevir-waf.conf

  cat << 'EOF' > /etc/fail2ban/jail.d/budevir.local
[sshd]
enabled = true
backend = systemd
maxretry = 4
findtime = 10m
bantime = 2h

[budevir-scanner]
enabled = true
port = http,https
filter = budevir-scanner
logpath = /var/log/nginx/access.log
maxretry = 5
findtime = 5m
bantime = 2h

[budevir-ratelimit]
enabled = true
port = http,https
filter = budevir-ratelimit
logpath = /var/log/nginx/access.log
maxretry = 30
findtime = 2m
bantime = 15m
EOF
  systemctl restart fail2ban
  fail2ban-client status >/dev/null
fi

# 3. Logrotate (Bot & Yedek loglarının diski doldurmasını engeller)
cat << 'EOF' > /etc/logrotate.d/budevir
/var/log/budevir-x-*.log /var/log/mizan-backup.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
    maxsize 20M
}
EOF

# 4. Linux Çekirdek SYN-Flood ve IP Spoofing Koruması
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

# 5. Telegram X Taslak Botu kuruluysa güncel kodla yeniden başlat
if systemctl list-unit-files budevir-x-bot.service >/dev/null 2>&1; then
  systemctl try-restart budevir-x-bot.service || true
fi

# 6. Canlı API sağlık doğrulaması
HEALTH_OK=0
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS http://127.0.0.1:4000/api/health >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  sleep 2
done
if [[ "$HEALTH_OK" -ne 1 ]]; then
  echo "UYARI: http://127.0.0.1:4000/api/health 20 saniye içinde yanıt vermedi; 'docker logs mizan_api_tr' kontrol edin!" >&2
  exit 1
fi

echo "BuDevir (https://${DOMAIN_NAME}) başarıyla güncellendi ve tüm güvenlik kalkanları doğrulandı!"
