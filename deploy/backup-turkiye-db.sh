#!/usr/bin/env bash
set -euo pipefail

# =============================================================================
# BUDEVİR (budevir.com) — TÜRKİYE SUNUCUSU AES-256 ŞİFRELİ OTOMATİK YEDEKLEME
# - Her gece 03:00'te cron ile çalışır
# - Şifreleme parolası komut satırına (ps aux) ASLA yazılmaz (env:OPENSSL_BACKUP_KEY)
# - TCK m.138 uyumu: 14 günden eski şifreli yedekler otomatik imha edilir
# =============================================================================

ENV_FILE="/var/www/mizan/deploy/.env"
BACKUP_DIR="/var/backups/mizan-tr-encrypted"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="${BACKUP_DIR}/mizan_tr_vault_${TIMESTAMP}.sql.gz.enc"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "HATA: $ENV_FILE bulunamadı."
  exit 1
fi

# shellcheck disable=SC1090
source "$ENV_FILE"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

export OPENSSL_BACKUP_KEY="${BACKUP_PASSPHRASE}"
docker exec mizan_postgres_tr pg_dump -U mizan_app -d mizan_tr_vault \
  | gzip -9 \
  | openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000 -pass env:OPENSSL_BACKUP_KEY -out "$OUT_FILE"
unset OPENSSL_BACKUP_KEY

chmod 600 "$OUT_FILE"

# 14 günden eski yedekleri kalıcı olarak sil (TCK 138 saklama süresi sınırı)
find "$BACKUP_DIR" -type f -name "*.enc" -mtime +14 -delete

echo "[$(date -Iseconds)] Şifreli Türkiye veritabanı yedeği oluşturuldu: ${OUT_FILE}"
