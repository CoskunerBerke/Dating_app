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
SKIP_APP_UPDATE="${SKIP_APP_UPDATE:-0}"

for arg in "$@"; do
  case "$arg" in
    --no-pull|--hardening-only)
      SKIP_APP_UPDATE=1
      ;;
    *)
      echo "HATA: Bilinmeyen parametre: $arg (Desteklenen: --no-pull, --hardening-only)" >&2
      exit 1
      ;;
  esac
done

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

# .env içindeki ALLOWED_ORIGIN'den aktif alan adını güvenli oku (source veya pipefail grep kullanmadan)
if [[ -z "$DOMAIN_NAME" && -f "$ENV_FILE" ]]; then
  RAW_ORIGIN="$(read_env_key "ALLOWED_ORIGIN")"
  RAW_ORIGIN="${RAW_ORIGIN%%,*}"
  RAW_ORIGIN="$(printf '%s' "$RAW_ORIGIN" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]')"
  RAW_ORIGIN="${RAW_ORIGIN#https://}"
  RAW_ORIGIN="${RAW_ORIGIN#http://}"
  RAW_ORIGIN="${RAW_ORIGIN#www.}"
  DOMAIN_NAME="${RAW_ORIGIN%%/*}"
  DOMAIN_NAME="${DOMAIN_NAME%%:*}"
fi
DOMAIN_NAME="${DOMAIN_NAME:-budevir.com}"
DOMAIN_NAME="$(printf '%s' "$DOMAIN_NAME" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"

if [[ ! "$DOMAIN_NAME" =~ ^[a-z0-9.-]+$ ]]; then
  echo "HATA: Geçersiz alan adı formatı: $DOMAIN_NAME" >&2
  exit 1
fi

# İstanbul saat dilimini garantile (Ubuntu cron saatlerinin kaymasını engeller)
if command -v timedatectl >/dev/null 2>&1; then
  timedatectl set-timezone Europe/Istanbul || true
fi

if [[ "$SKIP_APP_UPDATE" != "1" ]]; then
  if [[ ! -f "$ENV_FILE" ]]; then
    echo "HATA: $ENV_FILE bulunamadı. Önce kurulum yapın." >&2
    exit 1
  fi
  cd "$APP_DIR"
  git pull --ff-only origin main
  npm ci --no-audit --no-fund
  npm run build

  cd "$APP_DIR/deploy"
  docker compose -f docker-compose.turkiye.yml --env-file .env up -d --build
fi

# Yetkisiz budevir-x servis kullanıcısının güncel bot betiklerini okuyabildiğini garantile
if [[ -d "$APP_DIR/scripts/x-autoposter" ]]; then
  chmod a+rx "$APP_DIR" "$APP_DIR/scripts" "$APP_DIR/scripts/x-autoposter"
  chmod a+r "$APP_DIR/scripts/x-autoposter/"*
fi

# 1. Sertleştirilmiş Nginx yapılandırmasını yedekli & güvenli (rollback korumalı) uygula
NGINX_CONF="/etc/nginx/sites-available/mizan.conf"
if [[ -f "/etc/letsencrypt/live/${DOMAIN_NAME}/fullchain.pem" ]]; then
  if [[ -f "$NGINX_CONF" ]]; then
    cp "$NGINX_CONF" "${NGINX_CONF}.bak"
  fi
  rm -f /etc/nginx/sites-enabled/default
  cp "$APP_DIR/deploy/nginx-turkiye-kvkk.conf" "$NGINX_CONF"
  sed -i "s/SENIN_DOMAININ\.com\.tr/${DOMAIN_NAME}/g" "$NGINX_CONF"

  # Nginx >= 1.19.4 (Ubuntu 24.04+) destekliyorsa ssl_reject_handshake on kullan;
  # Nginx 1.18.0 (Ubuntu 22.04 Radore) için CN=invalid yerel dummy sertifika + 444 kullan.
  NGINX_VER="$(nginx -v 2>&1 | sed -n 's/.*nginx\/\([0-9.]*\).*/\1/p' || true)"
  if [[ -n "$NGINX_VER" ]] && command -v dpkg >/dev/null 2>&1 && dpkg --compare-versions "$NGINX_VER" ge 1.19.4; then
    sed -i '/# BUDEVIR_DEFAULT_443_REJECT_BEGIN/,/# BUDEVIR_DEFAULT_443_REJECT_END/c\    ssl_reject_handshake on;' "$NGINX_CONF"
  else
    mkdir -p /etc/nginx/ssl
    chmod 700 /etc/nginx/ssl
    if [[ ! -f /etc/nginx/ssl/default-reject.crt || ! -f /etc/nginx/ssl/default-reject.key ]]; then
      (
        umask 077
        openssl req -x509 -nodes -newkey rsa:2048 \
          -keyout /etc/nginx/ssl/default-reject.key \
          -out /etc/nginx/ssl/default-reject.crt \
          -days 3650 -subj "/CN=invalid" >/dev/null 2>&1
      )
      chmod 600 /etc/nginx/ssl/default-reject.key
      chmod 644 /etc/nginx/ssl/default-reject.crt
    fi
  fi

  ln -sf "$NGINX_CONF" /etc/nginx/sites-enabled/mizan.conf
  if nginx -t; then
    systemctl reload-or-restart nginx
    rm -f "${NGINX_CONF}.bak"
  else
    echo "HATA: Yeni Nginx yapılandırması doğrulanamadı, önceki yapılandırma geri yükleniyor." >&2
    if [[ -f "${NGINX_CONF}.bak" ]]; then
      mv "${NGINX_CONF}.bak" "$NGINX_CONF"
    fi
    exit 1
  fi
else
  nginx -t && systemctl reload-or-restart nginx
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
  if [[ ! -f /var/log/nginx/access.log ]]; then
    mkdir -p /var/log/nginx
    install -m 640 -o www-data -g adm /dev/null /var/log/nginx/access.log 2>/dev/null || touch /var/log/nginx/access.log
  fi

  SSH_PORTS="$(sshd -T 2>/dev/null | awk '$1=="port"{print $2}' | sort -nu | paste -sd, - || true)"
  SSH_PORTS="${SSH_PORTS:-ssh}"

  cat << 'EOF' > /etc/fail2ban/filter.d/budevir-scanner.conf
[Definition]
failregex = ^<HOST> - \S+ \[[^\]]+\] "[^"]*" 444\s+\d+
ignoreregex =
EOF

  cat << 'EOF' > /etc/fail2ban/filter.d/budevir-ratelimit.conf
[Definition]
failregex = ^<HOST> - \S+ \[[^\]]+\] "[^"]*" 429\s+\d+
ignoreregex =
EOF

  rm -f /etc/fail2ban/filter.d/budevir-waf.conf

  cat << EOF > /etc/fail2ban/jail.d/budevir.local
[sshd]
enabled = true
port = ${SSH_PORTS}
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

# 3. Logrotate (Çakışmasız ayrı dosyalar: yedek logu ve X bot logu ayrı tanımlanır)
cat << 'EOF' > /etc/logrotate.d/budevir
/var/log/mizan-backup.log {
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

# 4B. 14 günlük şifreli yedek imha zamanlayıcısını (/etc/cron.d/budevir-backup) idempotent kur
if [[ -f "$APP_DIR/deploy/backup-turkiye-db.sh" ]]; then
  if ! command -v cron >/dev/null 2>&1 && ! systemctl list-unit-files cron.service >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y -qq cron
  fi
  chmod +x "$APP_DIR/deploy/backup-turkiye-db.sh"
  cat << 'EOF' > /etc/cron.d/budevir-backup
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
0 3 * * * root /var/www/mizan/deploy/backup-turkiye-db.sh >>/var/log/mizan-backup.log 2>&1
*/30 * * * * root /var/www/mizan/deploy/backup-turkiye-db.sh --purge-only >>/var/log/mizan-backup.log 2>&1
EOF
  chmod 644 /etc/cron.d/budevir-backup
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
  systemctl enable --now cron
fi

# 5. Telegram X Taslak Botu aktifse güncel kodla yeniden başlat
if systemctl is-active --quiet budevir-x-bot.service; then
  systemctl restart budevir-x-bot.service || true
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
