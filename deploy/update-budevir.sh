#!/usr/bin/env bash
set -euo pipefail
# BuDevir (budevir.com) — Tek Komutla Canlı Güncelleme Betiği
cd /var/www/mizan
git pull origin main
npm ci --no-audit --no-fund
npm run build
cd /var/www/mizan/deploy
docker compose -f docker-compose.turkiye.yml --env-file .env up -d --build
nginx -t && systemctl reload nginx
echo "BuDevir (https://budevir.com) başarıyla güncellendi!"
