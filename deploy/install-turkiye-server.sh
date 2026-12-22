#!/usr/bin/env bash
set -euo pipefail

# =============================================================================
# BUDEVİR (budevir.com) — %100 TÜRKİYE SUNUCUSU (UBUNTU 22.04 / 24.04) KURULUM
# Uygun Platformlar: Radore İstanbul, Huawei Cloud TR-West-1, Turkcell Bulut, İsimtescil TR VDS
# Kurulan Güvenlik Katmanları:
#   - UFW Firewall (Aktif SSH portu, 80, 443 açık; 5432 ve 4000 internete %100 kapalı)
#   - Fail2Ban (systemd SSH + Nginx 444/429 koruması)
#   - OpenSSL CSPRNG 256-bit Master Key & HMAC Secret üretimi (umask 077 / chmod 600)
#   - Docker Compose: İnternetsiz PostgreSQL 16 + Non-Root Read-Only API
#   - Sertleştirilmiş Nginx TLS 1.3 + Certbot deploy-hook otomatik yenileme
#   - Europe/Istanbul saat dilimi + Her gece 03:00 şifreli otomatik veritabanı yedeği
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
read -rp "3) SMTP Sunucusu (Örn: mail.budevir.com): " SMTP_HOST
read -rp "4) SMTP Kullanıcı Adı (Örn: dogrulama@budevir.com): " SMTP_USER
read -rsp "5) SMTP Şifresi: " SMTP_PASS
echo ""

DOMAIN_NAME="$(printf '%s' "$DOMAIN_NAME" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
DOMAIN_NAME="${DOMAIN_NAME#https://}"
DOMAIN_NAME="${DOMAIN_NAME#http://}"
DOMAIN_NAME="${DOMAIN_NAME#www.}"
DOMAIN_NAME="${DOMAIN_NAME%%/*}"
DOMAIN_NAME="${DOMAIN_NAME%%:*}"
SSL_EMAIL="$(printf '%s' "$SSL_EMAIL" | tr -d '[:space:]')"
SMTP_HOST="$(printf '%s' "$SMTP_HOST" | tr -d '[:space:]')"
SMTP_USER="$(printf '%s' "$SMTP_USER" | tr -d '[:space:]')"

if [[ -z "$DOMAIN_NAME" || -z "$SSL_EMAIL" ]]; then
  echo "HATA: Alan adı ve e-posta adresi zorunludur."
  exit 1
fi

if [[ ! "$DOMAIN_NAME" =~ ^[a-z0-9.-]+$ ]]; then
  echo "HATA: Geçersiz alan adı formatı: $DOMAIN_NAME"
  exit 1
fi

echo ""
echo "[1/7] Saat dilimi ayarlanıyor ve güvenlik paketleri kuruluyor..."
if command -v timedatectl >/dev/null 2>&1; then
  timedatectl set-timezone Europe/Istanbul || true
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ufw fail2ban python3-systemd nginx certbot python3-certbot-nginx curl ca-certificates gnupg openssl docker.io logrotate cron

# Docker Compose v2 kontrolü (Ubuntu 22.04 ve 24.04 tam uyumlu)
if ! docker compose version >/dev/null 2>&1; then
  apt-get install -y -qq docker-compose-v2 || {
    mkdir -p /usr/local/lib/docker/cli-plugins
    curl -fsSL "https://github.com/docker/compose/releases/download/v2.30.3/docker-compose-linux-$(uname -m)" \
      -o /usr/local/lib/docker/cli-plugins/docker-compose
    chmod +x /usr/local/lib/docker/cli-plugins/docker-compose
  }
fi

# Node.js 22+ LTS kontrolü ve kurulumu
NODE_MAJOR=0
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
fi
if [[ "$NODE_MAJOR" -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -qq nodejs
fi

echo "[2/7] UFW Güvenlik Duvarı ve servisler kilitleniyor..."
SSH_PORTS="$(sshd -T 2>/dev/null | awk '$1=="port"{print $2}' | sort -nu || true)"
SSH_PORTS="${SSH_PORTS:-22}"
ufw default deny incoming
ufw default allow outgoing
for ssh_p in $SSH_PORTS; do
  ufw allow "${ssh_p}/tcp"
done
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

systemctl enable --now fail2ban
systemctl enable --now docker
systemctl enable --now nginx
systemctl enable --now cron

echo "[3/7] Arayüz derleniyor ve kriptografik 256-bit anahtarlar üretiliyor..."
APP_DIR="/var/www/mizan"
mkdir -p "$APP_DIR"

if [[ "$(realpath .)" != "$(realpath "$APP_DIR")" ]]; then
  cp -a . "$APP_DIR/"
fi

cd "$APP_DIR"
npm ci --no-audit --no-fund
npm run build

format_env_value() {
  local val="$1"
  if [[ "$val" != *"'"* ]]; then
    printf "'%s'" "$val"
  else
    val="${val//\\/\\\\}"
    val="${val//\"/\\\"}"
    val="${val//\$/\\\$}"
    printf '"%s"' "$val"
  fi
}

# Mevcut .env varsa anahtarları koru, yoksa umask 077 ile taze 256-bit anahtar üret
if [[ ! -f "$APP_DIR/deploy/.env" ]]; then
  POSTGRES_PASSWORD="$(openssl rand -hex 20)"
  VAULT_MASTER_KEY_HEX="$(openssl rand -hex 32)"
  SMS_HMAC_SECRET="$(openssl rand -hex 32)"
  BACKUP_PASSPHRASE="$(openssl rand -hex 32)"
  SMTP_FROM_ADDR="${SMTP_USER:-dogrulama@${DOMAIN_NAME}}"
  SMTP_HOST_Q="$(format_env_value "$SMTP_HOST")"
  SMTP_USER_Q="$(format_env_value "$SMTP_USER")"
  SMTP_PASS_Q="$(format_env_value "$SMTP_PASS")"

  (
    umask 077
    cat << EOF > "$APP_DIR/deploy/.env"
POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
ALLOWED_ORIGIN=https://${DOMAIN_NAME},https://www.${DOMAIN_NAME}
VAULT_MASTER_KEY_HEX=${VAULT_MASTER_KEY_HEX}
SMS_HMAC_SECRET=${SMS_HMAC_SECRET}
OTP_SANDBOX_MODE=false
SMS_SANDBOX_MODE=false
SMS_AUTH_ENABLED=false
SMTP_HOST=${SMTP_HOST_Q}
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=${SMTP_USER_Q}
SMTP_PASS=${SMTP_PASS_Q}
SMTP_FROM="BuDevir <${SMTP_FROM_ADDR}>"
BACKUP_PASSPHRASE=${BACKUP_PASSPHRASE}
EOF
  )
  chmod 600 "$APP_DIR/deploy/.env"
fi

echo "[4/7] İzole PostgreSQL 16 + Şifreli Türkiye API başlatılıyor..."
cd "$APP_DIR/deploy"
docker compose -f docker-compose.turkiye.yml --env-file .env up -d --build

echo "[5/7] Nginx ve Ücretsiz TLS 1.3 SSL Sertifikası kuruluyor..."
mkdir -p /var/www/certbot /etc/letsencrypt/renewal-hooks/deploy
cat << 'EOF' > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
#!/usr/bin/env bash
systemctl reload nginx
EOF
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh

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

    root /var/www/mizan/dist;
    index index.html;

    location / {
        try_files \$uri \$uri/ /index.html;
    }
}
EOF
ln -sf /etc/nginx/sites-available/mizan.conf /etc/nginx/sites-enabled/mizan.conf
nginx -t && systemctl reload-or-restart nginx

# 5B. Certbot SSL sertifikasını al (deploy-hook dosyası zaten kuruldu); başarılı olursa sertleştirilmiş TLS 1.3 Nginx + WAF kur
if certbot certonly --webroot -w /var/www/certbot -d "${DOMAIN_NAME}" -d "www.${DOMAIN_NAME}" --non-interactive --agree-tos -m "${SSL_EMAIL}"; then
  DOMAIN_NAME="${DOMAIN_NAME}" bash "$APP_DIR/deploy/update-budevir.sh" --no-pull
  echo "TLS 1.3 SSL sertifikası ve tam sertleştirilmiş Nginx/Fail2Ban aktif edildi!"
else
  echo "UYARI: SSL alınamadı (DNS henüz bu sunucu IP'sine tam oturmamış olabilir)."
  echo "5 dakika sonra şu 2 komutu çalıştırarak HTTPS ve tüm güvenlik kalkanlarını açın:"
  echo "  sudo certbot certonly --webroot -w /var/www/certbot -d ${DOMAIN_NAME} -d www.${DOMAIN_NAME} --agree-tos -m ${SSL_EMAIL}"
  echo "  sudo DOMAIN_NAME=${DOMAIN_NAME} bash ${APP_DIR}/deploy/update-budevir.sh --no-pull"
fi

echo "[6/7] Günlük 03:00 (İstanbul) şifreli otomatik veritabanı yedekleme ve 30 dk imha görevi kuruluyor..."
chmod +x "$APP_DIR/deploy/backup-turkiye-db.sh"
cat << 'EOF' > /etc/cron.d/budevir-backup
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
0 3 * * * root /var/www/mizan/deploy/backup-turkiye-db.sh >>/var/log/mizan-backup.log 2>&1
*/30 * * * * root /var/www/mizan/deploy/backup-turkiye-db.sh --purge-only >>/var/log/mizan-backup.log 2>&1
EOF
chmod 644 /etc/cron.d/budevir-backup
# Önceki kurulumlardan kalan kişisel root crontab girdisi varsa yalnızca mevcut crontab okunabildiyse temizle
if EXISTING_CRON="$(crontab -l 2>/dev/null)"; then
  CLEANED_CRON="$(printf '%s\n' "$EXISTING_CRON" | grep -Fv "/var/www/mizan/deploy/backup-turkiye-db.sh" || true)"
  if [[ "$CLEANED_CRON" != "$EXISTING_CRON" ]]; then
    if [[ -n "$CLEANED_CRON" ]]; then
      printf '%s\n' "$CLEANED_CRON" | crontab -
    else
      crontab -r 2>/dev/null || true
    fi
  fi
fi

echo "[7/7] Sağlık kontrolü yapılıyor..."
HEALTH_OK=0
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS http://127.0.0.1:4000/api/health; then
    HEALTH_OK=1
    break
  fi
  sleep 2
done
echo ""
if [[ "$HEALTH_OK" -ne 1 ]]; then
  echo "UYARI: API 20 saniye içinde yanıt vermedi, 'docker logs mizan_api_tr' ile kontrol edin." >&2
  exit 1
fi

echo "=================================================================="
echo "  KURULUM TAMAMLANDI! (%100 TÜRKİYE SUNUCUSU AKTİF)"
echo "  Site Adresi: https://${DOMAIN_NAME}"
echo "  KRİTİK NOT: ${APP_DIR}/deploy/.env içindeki VAULT_MASTER_KEY_HEX"
echo "  anahtarının çevrimdışı güvenli bir yedeğini mutlaka saklayın!"
echo "=================================================================="
