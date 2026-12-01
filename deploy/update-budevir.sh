#!/usr/bin/env bash
set -euo pipefail
# BuDevir (budevir.com) — Tek Komutla Canlı Güncelleme & Nginx Güvenlik Senkronizasyonu
APP_DIR="/var/www/mizan"
DOMAIN_NAME="${DOMAIN_NAME:-budevir.com}"

cd "$APP_DIR"
git pull origin main
npm ci --no-audit --no-fund
npm run build

cd "$APP_DIR/deploy"
docker compose -f docker-compose.turkiye.yml --env-file .env up -d --build

# Sertleştirilmiş Nginx yapılandırmasını (sıfır dış kaynak CSP + WAF + hız sınırları) uygula
if [ -f "/etc/letsencrypt/live/${DOMAIN_NAME}/fullchain.pem" ]; then
  cp "$APP_DIR/deploy/nginx-turkiye-kvkk.conf" "/etc/nginx/sites-available/mizan.conf"
  sed -i "s/SENIN_DOMAININ.com.tr/${DOMAIN_NAME}/g" "/etc/nginx/sites-available/mizan.conf"
fi

nginx -t && systemctl reload nginx
echo "BuDevir (https://${DOMAIN_NAME}) başarıyla güncellendi ve sertleştirildi!"
