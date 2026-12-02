#!/usr/bin/env bash
set -euo pipefail
# =============================================================================
# BUDEVİR — RADORE 7/24 RESMİ X (TWITTER) KUYRUK PAYLAŞIM KURULUMU
# Günde 2–3 doğal postu (İstanbul saatiyle ~11:xx, ~17:xx, ~22:xx) otomatik atar.
# =============================================================================

APP_DIR="/var/www/mizan"
ENV_FILE="/etc/budevir-x.env"
STATE_DIR="/var/lib/budevir-x"
LOG_FILE="/var/log/budevir-x-autoposter.log"
CRON_FILE="/etc/cron.d/budevir-x-autoposter"

NODE_BIN="$(command -v node || true)"
if [ -z "$NODE_BIN" ]; then
  echo "HATA: Sunucuda node bulunamadı." >&2
  exit 1
fi

mkdir -p "$STATE_DIR"
chmod 700 "$STATE_DIR"
touch "$LOG_FILE"
chmod 640 "$LOG_FILE"

if [ ! -f "$ENV_FILE" ]; then
  cat << 'EOF' > "$ENV_FILE"
# BuDevir Resmi X API v2 (OAuth 1.0a) Anahtarları
# developer.x.com -> Projeler -> Keys and tokens (Read and Write izinli)
X_API_KEY=
X_API_SECRET=
X_ACCESS_TOKEN=
X_ACCESS_TOKEN_SECRET=

# Günlük ritim ayarları (varsayılan: günde 2-3 doğal post, 4-47 dk rastgele gecikme)
X_MAX_PER_DAY=3
X_SKIP_THIRD_PROB=0.35
X_JITTER_MIN_MINUTES=4
X_JITTER_MAX_MINUTES=47
EOF
  chmod 600 "$ENV_FILE"
  echo "Şablon oluşturuldu: $ENV_FILE"
  echo "Şimdi 'sudo nano $ENV_FILE' ile 4 X API anahtarını doldurup bu komutu tekrar çalıştırın."
  exit 0
fi

chmod 600 "$ENV_FILE"

# Kuyruk ve durum doğrulaması (X API'ye dokunmadan)
"$NODE_BIN" "$APP_DIR/scripts/x-autoposter/publish-next.mjs" --status
"$NODE_BIN" "$APP_DIR/scripts/x-autoposter/publish-next.mjs" --dry-run

# Anahtarlar dolu mu kontrol et
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

if [ -z "${X_API_KEY:-}" ] || [ -z "${X_API_SECRET:-}" ] || [ -z "${X_ACCESS_TOKEN:-}" ] || [ -z "${X_ACCESS_TOKEN_SECRET:-}" ]; then
  echo ""
  echo "UYARI: $ENV_FILE içindeki 4 X API anahtarı henüz doldurulmamış."
  echo "Önce 'sudo nano $ENV_FILE' ile anahtarları girin, ardından tekrar 'sudo bash deploy/setup-x-autoposter.sh' çalıştırın."
  exit 1
fi

# İstanbul saatine göre 11:00, 17:00, 22:00 tetiklemeleri (+ script içi 4-47 dk insansı bekleme)
cat << EOF > "$CRON_FILE"
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
CRON_TZ=Europe/Istanbul

0 11 * * * root $NODE_BIN $APP_DIR/scripts/x-autoposter/publish-next.mjs >> $LOG_FILE 2>&1
0 17 * * * root $NODE_BIN $APP_DIR/scripts/x-autoposter/publish-next.mjs >> $LOG_FILE 2>&1
0 22 * * * root $NODE_BIN $APP_DIR/scripts/x-autoposter/publish-next.mjs >> $LOG_FILE 2>&1
EOF
chmod 644 "$CRON_FILE"

echo ""
echo "TAMAM! BuDevir X 7/24 otomatik paylaşım kuruldu ($CRON_FILE)."
echo "  - İlk canlı test için : sudo $NODE_BIN $APP_DIR/scripts/x-autoposter/publish-next.mjs --now"
echo "  - Durum görmek için   : sudo $NODE_BIN $APP_DIR/scripts/x-autoposter/publish-next.mjs --status"
echo "  - Günlükleri izlemek  : sudo tail -f $LOG_FILE"
