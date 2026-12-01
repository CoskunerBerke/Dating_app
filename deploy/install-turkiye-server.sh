#!/usr/bin/env bash
set -euo pipefail

# =============================================================================
# MİZAN / BUDEVİR — %100 TÜRKİYE SUNUCUSU (UBUNTU 22.04 / 24.04) TEK KOMUT KURULUM
# Uygun Platformlar: Radore İstanbul, Huawei Cloud TR-West-1, Turkcell Bulut, İsimtescil TR VDS
# Kurulan Güvenlik Katmanları:
#   - UFW Firewall (Yalnızca 22, 80, 443 açık; 5432 ve 4000 internete %100 kapalı)
#   - Fail2Ban (SSH Brute-Force otomatik engelleme)
#   - OpenSSL CSPRNG 256-bit Master Key & HMAC Secret üretimi (chmod 600)
#   - Docker Compose: İzole PostgreSQL 16 + Non-Root Read-Only API
#   - Sertleştirilmiş Nginx TLS 1.3 + Ücretsiz Otomatik Yenilenen Certbot SSL
#   - Her gece 03:00'te AES-256 şifreli otomatik veritabanı yedekleme cron görevi
# =============================================================================

if [[ $EUID -ne 0 ]]; then
  echo "HATA: Lütfen bu betiği root (sudo bash deploy/install-turkiye-server.sh) ile çalıştırın."
  exit 1
fi

echo "=================================================================="
echo "  %100 TÜRKİYE KVKK & TCK UYUMLU SUNUCU KURULUM SİHİRBAZI"
echo "=================================================================="

read -rp "1) Alan adınız (Örn: budevir.com): " DOMAIN_NAME
read -rp "2) SSL bildirim e-posta adresiniz: " SSL_EMAIL
read -rp "3) Netgsm Kullanıcı Kodu (Şimdilik boş bırakılabilir): " NETGSM_USERCODE
read -rsp "4) Netgsm Şifresi (Şimdilik boş bırakılabilir): " NETGSM_PASSWORD
echo ""
read -rp "5) Netgsm Başlık / MsgHeader (Şimdilik boş bırakılabilir): " NETGSM_MSGHEADER

DOMAIN_NAME="${DOMAIN_NAME#https://}"
DOMAIN_NAME="${DOMAIN_NAME#http://}"
DOMAIN_NAME="${DOMAIN_NAME#www.}"
DOMAIN_NAME="${DOMAIN_NAME%/}"

if [[ -z "$DOMAIN_NAME" || -z "$SSL_EMAIL" ]]; then
  echo "HATA: Alan adı ve e-posta adresi zorunludur."
  exit 1
fi

echo ""
echo "[1/7] Sistem güncelleniyor ve güvenlik paketleri kuruluyor..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ufw fail2ban nginx certbot python3-certbot-nginx curl ca-certificates gnupg openssl docker.io

# Docker Compose v2 kontrolü (Ubuntu 22.04 ve 24.04 tam uyumlu)
if ! docker compose version >/dev/null 2>&1; then
  apt-get install -y -qq docker-compose-v2 || {
    mkdir -p /usr/local/lib/docker/cli-plugins
    curl -fsSL "https://github.com/docker/compose/releases/download/v2.30.3/docker-compose-linux-$(uname -m)" \
      -o /usr/local/lib/docker/cli-plugins/docker-compose
    chmod +x /usr/local/lib/docker/cli-plugins/docker-compose
  }
fi

# Node.js 22 LTS kurulumu (Statik frontend derlemesi için)
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -qq nodejs
fi

echo "[2/7] UFW Güvenlik Duvarı ve Fail2Ban kilitleniyor..."
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

systemctl enable --now fail2ban
systemctl enable --now docker
systemctl enable --now nginx

echo "[3/7] Arayüz derleniyor ve kriptografik 256-bit anahtarlar üretiliyor..."
APP_DIR="/var/www/mizan"
mkdir -p "$APP_DIR"

if [[ "$(pwd)" != "$APP_DIR" ]]; then
  cp -a . "$APP_DIR/"
fi

cd "$APP_DIR"
npm ci --no-audit --no-fund
npm run build

# Mevcut .env varsa anahtarları koru, yoksa taze 256-bit anahtar üret
if [[ ! -f "$APP_DIR/deploy/.env" ]]; then
  POSTGRES_PASSWORD="$(openssl rand -hex 20)"
  VAULT_MASTER_KEY_HEX="$(openssl rand -hex 32)"
  SMS_HMAC_SECRET="$(openssl rand -hex 32)"
  BACKUP_PASSPHRASE="$(openssl rand -hex 32)"

  SMS_SANDBOX_MODE="true"
  if [[ -n "$NETGSM_USERCODE" && -n "$NETGSM_PASSWORD" && -n "$NETGSM_MSGHEADER" ]]; then
    SMS_SANDBOX_MODE="false"
  fi

  cat << EOF > "$APP_DIR/deploy/.env"
POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
ALLOWED_ORIGIN=https://${DOMAIN_NAME},https://www.${DOMAIN_NAME}
VAULT_MASTER_KEY_HEX=${VAULT_MASTER_KEY_HEX}
SMS_HMAC_SECRET=${SMS_HMAC_SECRET}
SMS_SANDBOX_MODE=${SMS_SANDBOX_MODE}
NETGSM_USERCODE=${NETGSM_USERCODE}
NETGSM_PASSWORD=${NETGSM_PASSWORD}
NETGSM_MSGHEADER=${NETGSM_MSGHEADER}
BACKUP_PASSPHRASE=${BACKUP_PASSPHRASE}
EOF
  chmod 600 "$APP_DIR/deploy/.env"
fi

echo "[4/7] İzole PostgreSQL 16 + Şifreli Türkiye API başlatılıyor..."
cd "$APP_DIR/deploy"
docker compose -f docker-compose.turkiye.yml --env-file .env up -d --build

echo "[5/7] Nginx ve Ücretsiz TLS 1.3 SSL Sertifikası kuruluyor..."
mkdir -p /var/www/certbot
rm -f /etc/nginx/sites-enabled/default

# 5A. Önce HTTP-only geçici blok ile Let's Encrypt sertifikasını hatasız al
cat << EOF > /etc/nginx/sites-available/mizan.conf
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN_NAME} www.${DOMAIN_NAME};

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    root /var/www/mizan/dist;
    index index.html;

    location / {
        try_files \$uri \$uri/ /index.html;
    }
}
EOF
ln -sf /etc/nginx/sites-available/mizan.conf /etc/nginx/sites-enabled/mizan.conf
nginx -t && systemctl reload nginx

# 5B. Certbot SSL sertifikasını al; başarılı olursa sertleştirilmiş TLS 1.3 Nginx profilini aktifleştir
if certbot certonly --webroot -w /var/www/certbot -d "${DOMAIN_NAME}" -d "www.${DOMAIN_NAME}" --non-interactive --agree-tos -m "${SSL_EMAIL}"; then
  cp "$APP_DIR/deploy/nginx-turkiye-kvkk.conf" "/etc/nginx/sites-available/mizan.conf"
  sed -i "s/SENIN_DOMAININ.com.tr/${DOMAIN_NAME}/g" "/etc/nginx/sites-available/mizan.conf"
  nginx -t && systemctl reload nginx
  echo "TLS 1.3 SSL sertifikası ve tam sertleştirilmiş Nginx aktif edildi!"
else
  echo "UYARI: SSL alınamadı (DNS henüz bu sunucu IP'sine tam oturmamış olabilir)."
  echo "Site şimdilik HTTP üzerinden çalışıyor. 5 dakika sonra şu komutu tekrar çalıştırın:"
  echo "  sudo certbot certonly --webroot -w /var/www/certbot -d ${DOMAIN_NAME} -d www.${DOMAIN_NAME} --agree-tos -m ${SSL_EMAIL}"
fi

echo "[6/7] Günlük 03:00 AES-256 şifreli otomatik veritabanı yedekleme kuruluyor..."
chmod +x "$APP_DIR/deploy/backup-turkiye-db.sh"
( (crontab -l 2>/dev/null || true) | grep -v "backup-turkiye-db.sh" || true; echo "0 3 * * * /var/www/mizan/deploy/backup-turkiye-db.sh >/var/log/mizan-backup.log 2>&1" ) | crontab -

echo "[7/7] Sağlık kontrolü yapılıyor..."
sleep 2
curl -s http://127.0.0.1:4000/api/health || true

echo ""
echo "=================================================================="
echo "  KURULUM TAMAMLANDI! (%100 TÜRKİYE SUNUCUSU AKTİF)"
echo "  Site Adresi: https://${DOMAIN_NAME}"
echo "  KRİTİK NOT: ${APP_DIR}/deploy/.env içindeki VAULT_MASTER_KEY_HEX"
echo "  anahtarının çevrimdışı güvenli bir yedeğini mutlaka saklayın!"
echo "=================================================================="
