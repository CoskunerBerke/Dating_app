#!/usr/bin/env bash
set -euo pipefail
# =============================================================================
# BUDEVİR — RADORE 7/24 0-TL TELEGRAM X TASLAK ASİSTANI KURULUMU
# - Yetkisiz özel sistem kullanıcısı (budevir-x) + systemd sandbox
# - Europe/Istanbul sistem saat dilimi + 10:30, 16:30, 21:30 taze taslaklar
# - Logrotate (disk dolma koruması) + X API kredisi gerektirmez (0 TL)
# =============================================================================

if [[ $EUID -ne 0 ]]; then
  echo "HATA: Lütfen root (sudo bash deploy/setup-x-autoposter.sh) ile çalıştırın." >&2
  exit 1
fi

APP_DIR="/var/www/mizan"
ENV_FILE="/etc/budevir-x.env"
STATE_DIR="/var/lib/budevir-x"
BOT_LOG_FILE="/var/log/budevir-x-bot.log"
CRON_FILE="/etc/cron.d/budevir-x-autoposter"
SERVICE_FILE="/etc/systemd/system/budevir-x-bot.service"
BOT_USER="budevir-x"

NODE_BIN="$(command -v node || true)"
if [[ -z "$NODE_BIN" ]]; then
  echo "HATA: Sunucuda node bulunamadı." >&2
  exit 1
fi

# İstanbul saat dilimini garantile (Ubuntu Vixie cron CRON_TZ yerine sistem saatini kullanır)
if command -v timedatectl >/dev/null 2>&1; then
  timedatectl set-timezone Europe/Istanbul || true
  systemctl restart cron || true
fi

# Yetkisiz özel servis kullanıcısı oluştur
if ! id -u "$BOT_USER" >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin "$BOT_USER"
fi

mkdir -p "$STATE_DIR"
chown -R "${BOT_USER}:${BOT_USER}" "$STATE_DIR"
chmod 700 "$STATE_DIR"
touch "$BOT_LOG_FILE"
chown "${BOT_USER}:${BOT_USER}" "$BOT_LOG_FILE"
chmod 640 "$BOT_LOG_FILE"

if [[ -d "$APP_DIR/scripts/x-autoposter" ]]; then
  chmod a+rx "$APP_DIR" "$APP_DIR/scripts" "$APP_DIR/scripts/x-autoposter"
  chmod a+r "$APP_DIR/scripts/x-autoposter/"*
fi

if [[ ! -f "$ENV_FILE" ]]; then
  (
    umask 077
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
  )
  chown "${BOT_USER}:${BOT_USER}" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  echo "Şablon oluşturuldu: $ENV_FILE"
  echo "Şimdi 'sudo nano $ENV_FILE' ile anahtarları girip bu scripti tekrar çalıştırın."
  exit 0
fi

chown "${BOT_USER}:${BOT_USER}" "$ENV_FILE"
chmod 600 "$ENV_FILE"

read_env_key() {
  local target_key="$1"
  local line k v
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    [[ -z "$line" || "$line" =~ ^[[:space:]]*# ]] && continue
    [[ "$line" != *=* ]] && continue
    k="${line%%=*}"
    k="${k#"${k%%[![:space:]]*}"}"
    k="${k%"${k##*[![:space:]]}"}"
    if [[ "$k" == "$target_key" ]]; then
      v="${line#*=}"
      v="${v#"${v%%[![:space:]]*}"}"
      v="${v%"${v##*[![:space:]]}"}"
      if (( ${#v} >= 2 )) && [[ ( "$v" == \"*\" && "$v" == *\" ) || ( "$v" == \'*\' && "$v" == *\' ) ]]; then
        v="${v:1:${#v}-2}"
      fi
      printf '%s' "$v"
      return 0
    fi
  done < "$ENV_FILE"
  return 0
}

TG_TOKEN="$(read_env_key "TELEGRAM_BOT_TOKEN")"
TG_ADMIN="$(read_env_key "TELEGRAM_ADMIN_CHAT_ID")"

if [[ -n "$TG_TOKEN" && -z "$TG_ADMIN" ]]; then
  echo "TELEGRAM_ADMIN_CHAT_ID henüz boş — bota gelen son mesajlardan Chat ID okunuyor..."
  runuser -u "$BOT_USER" -- "$NODE_BIN" "$APP_DIR/scripts/x-autoposter/telegram-bot.mjs" --whoami || true
  echo "Yukarıdaki TELEGRAM_ADMIN_CHAT_ID değerini 'sudo nano $ENV_FILE' içine ekleyip bu scripti tekrar çalıştırın."
  exit 0
fi

if [[ -z "$TG_TOKEN" || -z "$TG_ADMIN" ]]; then
  echo "HATA: TELEGRAM_BOT_TOKEN ve TELEGRAM_ADMIN_CHAT_ID zorunludur." >&2
  exit 1
fi

# 1. Telegram 7/24 Taslak Asistanı (Yetkisiz Kullanıcı + Systemd Sandbox)
cat << EOF > "$SERVICE_FILE"
[Unit]
Description=BuDevir 0-TL Telegram X Taslak Asistanı
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$BOT_USER
Group=$BOT_USER
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_FILE
ExecStart=$NODE_BIN $APP_DIR/scripts/x-autoposter/telegram-bot.mjs
Restart=always
RestartSec=5
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
ReadWritePaths=$STATE_DIR $BOT_LOG_FILE
StandardOutput=append:$BOT_LOG_FILE
StandardError=append:$BOT_LOG_FILE

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now budevir-x-bot.service
systemctl restart budevir-x-bot.service

# 2. Günde 3 Kez (10:30, 16:30, 21:30 İstanbul) Taze Taslak Bildirimi (yetkisiz kullanıcıyla)
cat << EOF > "$CRON_FILE"
SHELL=/bin/bash
HOME=$STATE_DIR
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

30 10 * * * $BOT_USER cd $APP_DIR && $NODE_BIN $APP_DIR/scripts/x-autoposter/telegram-bot.mjs --send-slot >> $BOT_LOG_FILE 2>&1
30 16 * * * $BOT_USER cd $APP_DIR && $NODE_BIN $APP_DIR/scripts/x-autoposter/telegram-bot.mjs --send-slot >> $BOT_LOG_FILE 2>&1
30 21 * * * $BOT_USER cd $APP_DIR && $NODE_BIN $APP_DIR/scripts/x-autoposter/telegram-bot.mjs --send-slot >> $BOT_LOG_FILE 2>&1
EOF
chmod 644 "$CRON_FILE"

# 3. Bot log rotasyonu
cat << 'EOF' > /etc/logrotate.d/budevir-x
/var/log/budevir-x-*.log {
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

echo ""
echo "OK: 0-TL Telegram X Taslak Asistanı yetkisiz '$BOT_USER' kullanıcısıyla 7/24 aktif."
echo "OK: Her gün 10:30 · 16:30 · 21:30 (İstanbul) otomatik taze taslak bildirimi kuruldu."
echo ""
echo "Telegram'da kullanabileceğin komutlar:"
echo "  /yeni       -> 1 rastgele taze taslak (tek dokunuş kopyala + X'te Aç)"
echo "  /taslaklar  -> 3 farklı kategoriden taslak"
echo "  /konu ...   -> Yazdığın konuda doğal post üret"
echo "  /durum      -> AI ve paylaşım durumu"
