#!/usr/bin/env bash
set -euo pipefail
# =============================================================================
# BUDEVİR — RADORE 7/24 0-TL TELEGRAM X TASLAK ASİSTANI KURULUMU
# - 7/24 systemd bot: /yeni, /taslaklar, /konu, tek dokunuş kopyala & X'te Aç
# - 10:30, 16:30, 21:30 (İstanbul): Her gün 3 taze doğal taslağı Telegram'a yollar
# - X API kredisi gerektirmez (0 TL)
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
# BuDevir — 0 TL Telegram X Taslak Asistanı Anahtarları
# =============================================================================

# 1. Telegram Bot (BotFather token + kendi Chat ID'n)
TELEGRAM_BOT_TOKEN=
TELEGRAM_ADMIN_CHAT_ID=

# 2. Gemini AI (aistudio.google.com ücretsiz anahtar; boşsa 60'lık hazır havuzdan rastgele verir)
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
EOF
  chmod 600 "$ENV_FILE"
  echo "Şablon oluşturuldu: $ENV_FILE"
  echo "Şimdi 'sudo nano $ENV_FILE' ile anahtarları girip bu scripti tekrar çalıştırın."
  exit 0
fi

chmod 600 "$ENV_FILE"

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -z "${TELEGRAM_ADMIN_CHAT_ID:-}" ]; then
  echo "TELEGRAM_ADMIN_CHAT_ID henüz boş — bota gelen son mesajlardan Chat ID okunuyor..."
  "$NODE_BIN" "$APP_DIR/scripts/x-autoposter/telegram-bot.mjs" --whoami || true
  echo "Yukarıdaki TELEGRAM_ADMIN_CHAT_ID değerini 'sudo nano $ENV_FILE' içine ekleyip bu scripti tekrar çalıştırın."
  exit 0
fi

if [ -z "${TELEGRAM_BOT_TOKEN:-}" ] || [ -z "${TELEGRAM_ADMIN_CHAT_ID:-}" ]; then
  echo "HATA: TELEGRAM_BOT_TOKEN ve TELEGRAM_ADMIN_CHAT_ID zorunludur." >&2
  exit 1
fi

# 1. Telegram 7/24 Taslak Asistanı (systemd)
cat << EOF > "$SERVICE_FILE"
[Unit]
Description=BuDevir 0-TL Telegram X Taslak Asistanı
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

# 2. Günde 3 Kez (10:30, 16:30, 21:30 İstanbul) Taze Taslak Bildirimi (0 TL, X API çağrısı yok)
cat << EOF > "$CRON_FILE"
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
CRON_TZ=Europe/Istanbul

30 10 * * * root $NODE_BIN $APP_DIR/scripts/x-autoposter/telegram-bot.mjs --send-slot >> $BOT_LOG_FILE 2>&1
30 16 * * * root $NODE_BIN $APP_DIR/scripts/x-autoposter/telegram-bot.mjs --send-slot >> $BOT_LOG_FILE 2>&1
30 21 * * * root $NODE_BIN $APP_DIR/scripts/x-autoposter/telegram-bot.mjs --send-slot >> $BOT_LOG_FILE 2>&1
EOF
chmod 644 "$CRON_FILE"

echo ""
echo "OK: 0-TL Telegram X Taslak Asistanı 7/24 aktif (budevir-x-bot.service)."
echo "OK: Her gün 10:30 · 16:30 · 21:30 (İstanbul) otomatik taze taslak bildirimi kuruldu."
echo ""
echo "Telegram'da kullanabileceğin komutlar:"
echo "  /yeni       -> 1 rastgele taze taslak (tek dokunuş kopyala + X'te Aç)"
echo "  /taslaklar  -> 3 farklı kategoriden taslak"
echo "  /konu ...   -> Yazdığın konuda doğal post üret"
echo "  /durum      -> AI ve paylaşım durumu"
