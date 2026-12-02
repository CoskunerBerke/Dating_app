#!/usr/bin/env bash
set -euo pipefail
# =============================================================================
# BUDEVİR — RADORE 7/24 TELEGRAM ONAYLI HİBRİT X (TWITTER) KURULUMU
# - 09:30 (İstanbul): Telegram'a 3 yeni AI/kuyruk taslağı yollar
# - 7/24 systemd bot: [Kuyruğa Al] [Hemen At] [Yeniden Yaz] [İptal] + /yaz
# - 11:xx / 17:xx / 22:xx: Önce onayladıklarını, yoksa yedek 60'lık kuyruktan atar
# =============================================================================

APP_DIR="/var/www/mizan"
ENV_FILE="/etc/budevir-x.env"
STATE_DIR="/var/lib/budevir-x"
LOG_FILE="/var/log/budevir-x-autoposter.log"
BOT_LOG_FILE="/var/log/budevir-x-bot.log"
CRON_FILE="/etc/cron.d/budevir-x-autoposter"
SERVICE_FILE="/etc/systemd/system/budevir-x-bot.service"

NODE_BIN="$(command -v node || true)"
if [ -z "$NODE_BIN" ]; then
  echo "HATA: Sunucuda node bulunamadı." >&2
  exit 1
fi

mkdir -p "$STATE_DIR"
chmod 700 "$STATE_DIR"
touch "$LOG_FILE" "$BOT_LOG_FILE"
chmod 640 "$LOG_FILE" "$BOT_LOG_FILE"

if [ ! -f "$ENV_FILE" ]; then
  cat << 'EOF' > "$ENV_FILE"
# =============================================================================
# BuDevir — Telegram Onaylı Hibrit X Otomasyonu Anahtarları
# =============================================================================

# 1. Telegram Bot (BotFather -> /newbot ile alınan token ve kendi Chat ID'n)
TELEGRAM_BOT_TOKEN=
TELEGRAM_ADMIN_CHAT_ID=

# 2. Resmi X API v2 OAuth 2.0 (console.x.com -> User authentication settings -> Client ID & Secret)
X_OAUTH2_CLIENT_ID=
X_OAUTH2_CLIENT_SECRET=
X_OAUTH2_REDIRECT_URI=https://budevir.com

# 3. Gemini AI (İsteğe bağlı - aistudio.google.com ücretsiz anahtar; boşsa 60'lık kuyruktan taslak verir)
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash

# 4. Günlük ritim ve yedek kuyruk ayarları
X_MAX_PER_DAY=3
X_FALLBACK_TO_QUEUE=true
X_SKIP_THIRD_PROB=0.35
X_JITTER_MIN_MINUTES=4
X_JITTER_MAX_MINUTES=47
EOF
  chmod 600 "$ENV_FILE"
  echo "Şablon oluşturuldu: $ENV_FILE"
  echo "Şimdi 'sudo nano $ENV_FILE' ile anahtarları girip bu scripti tekrar çalıştırın."
  exit 0
fi

chmod 600 "$ENV_FILE"

# Kuyruk ve durum doğrulaması (hiçbir dış API'ye dokunmaz)
"$NODE_BIN" "$APP_DIR/scripts/x-autoposter/publish-next.mjs" --status
"$NODE_BIN" "$APP_DIR/scripts/x-autoposter/publish-next.mjs" --dry-run

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

# Eğer Telegram token girildi ama Chat ID henüz boşsa otomatik --whoami yardımcısı çalıştır
if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -z "${TELEGRAM_ADMIN_CHAT_ID:-}" ]; then
  echo ""
  echo "TELEGRAM_ADMIN_CHAT_ID henüz boş — bota gelen son mesajlardan Chat ID okunuyor..."
  "$NODE_BIN" "$APP_DIR/scripts/x-autoposter/telegram-bot.mjs" --whoami || true
  echo "Yukarıdaki TELEGRAM_ADMIN_CHAT_ID değerini 'sudo nano $ENV_FILE' içine ekleyip bu scripti tekrar çalıştırın."
  exit 0
fi

# 1. Telegram 7/24 Onay Botu (systemd servisi)
if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_ADMIN_CHAT_ID:-}" ]; then
  cat << EOF > "$SERVICE_FILE"
[Unit]
Description=BuDevir Telegram Onaylı X Asistan Botu
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_FILE
ExecStart=$NODE_BIN $APP_DIR/scripts/x-autoposter/telegram-bot.mjs
Restart=always
RestartSec=5
StandardOutput=append:$BOT_LOG_FILE
StandardError=append:$BOT_LOG_FILE

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable --now budevir-x-bot.service
  systemctl restart budevir-x-bot.service
  echo ""
  echo "OK: Telegram onay botu 7/24 aktif (budevir-x-bot.service)."
else
  echo ""
  echo "NOT: TELEGRAM_BOT_TOKEN veya TELEGRAM_ADMIN_CHAT_ID eksik; Telegram bot servisi henüz başlatılmadı."
fi

# 2. X API anahtarları (OAuth 2.0 veya OAuth 1.0a) tamamsa cron'u kur
HAS_X_OAUTH2=false
if [ -n "${X_OAUTH2_CLIENT_ID:-}" ] && [ -n "${X_OAUTH2_CLIENT_SECRET:-}" ]; then
  HAS_X_OAUTH2=true
fi
HAS_X_OAUTH1=false
if [ -n "${X_API_KEY:-}" ] && [ -n "${X_API_SECRET:-}" ] && [ -n "${X_ACCESS_TOKEN:-}" ] && [ -n "${X_ACCESS_TOKEN_SECRET:-}" ]; then
  HAS_X_OAUTH1=true
fi

if [ "$HAS_X_OAUTH2" = true ] || [ "$HAS_X_OAUTH1" = true ]; then
  cat << EOF > "$CRON_FILE"
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
CRON_TZ=Europe/Istanbul

30 9 * * * root $NODE_BIN $APP_DIR/scripts/x-autoposter/telegram-bot.mjs --send-daily-brief >> $BOT_LOG_FILE 2>&1
0 11 * * * root $NODE_BIN $APP_DIR/scripts/x-autoposter/publish-next.mjs >> $LOG_FILE 2>&1
0 17 * * * root $NODE_BIN $APP_DIR/scripts/x-autoposter/publish-next.mjs >> $LOG_FILE 2>&1
0 22 * * * root $NODE_BIN $APP_DIR/scripts/x-autoposter/publish-next.mjs >> $LOG_FILE 2>&1
EOF
  chmod 644 "$CRON_FILE"
  echo "OK: Günlük 09:30 Telegram taslakları + 11:xx / 17:xx / 22:xx X paylaşım cron'u aktif ($CRON_FILE)."
  if [ "$HAS_X_OAUTH2" = true ] && ! grep -q '"accessToken"' "$STATE_DIR/state.json" 2>/dev/null; then
    echo ""
    echo "SON ADIM (TEK SEFERLİK X OAUTH 2.0 ONAYI):"
    echo "  sudo $NODE_BIN $APP_DIR/scripts/x-autoposter/x-oauth2-auth.mjs --start"
  fi
else
  echo "UYARI: X OAuth 2.0 (X_OAUTH2_CLIENT_ID & X_OAUTH2_CLIENT_SECRET) henüz eksik; X otomatik paylaşım cron'u yazılmadı."
  echo "Client ID ve Secret'ı /etc/budevir-x.env içine ekledikten sonra bu komutu tekrar çalıştırın."
fi

echo ""
echo "Yararlı komutlar:"
echo "  - Telegram'a hemen 3 taslak yolla : sudo $NODE_BIN $APP_DIR/scripts/x-autoposter/telegram-bot.mjs --send-daily-brief --force"
echo "  - Kuyruk durumunu gör             : sudo $NODE_BIN $APP_DIR/scripts/x-autoposter/publish-next.mjs --status"
echo "  - Telegram bot durumunu gör       : sudo systemctl status budevir-x-bot.service --no-pager"
echo "  - Logları izle                    : sudo tail -f $LOG_FILE $BOT_LOG_FILE"
