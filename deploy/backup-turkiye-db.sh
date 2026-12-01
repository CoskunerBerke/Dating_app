#!/usr/bin/env bash
set -euo pipefail

# =============================================================================
# BUDEVİR (budevir.com) — TÜRKİYE SUNUCUSU RSA-2048 HİBRİT ŞİFRELİ YEDEKLEME
# - Her gece 03:00'te cron ile çalışır
# - OWNER_RSA_PUBLIC_KEY_B64 (veya VAULT_RSA_PUBLIC_KEY_B64) varsa yedeği
#   RSA-2048-OAEP-SHA256 + AES-256-GCM (.bdr2) ile şifreler (Private Key olmadan açılamaz!)
# - RSA anahtarı yoksa OpenSSL AES-256-CBC PBKDF2 yedeğine güvenli düşer
# - TCK m.138 uyumu: 14 günden eski şifreli yedekler otomatik imha edilir
# =============================================================================

APP_DIR="/var/www/mizan"
ENV_FILE="${APP_DIR}/deploy/.env"
BACKUP_DIR="/var/backups/mizan-tr-encrypted"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "HATA: $ENV_FILE bulunamadı."
  exit 1
fi

# shellcheck disable=SC1090
source "$ENV_FILE"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

RSA_PUB_B64="${OWNER_RSA_PUBLIC_KEY_B64:-${VAULT_RSA_PUBLIC_KEY_B64:-}}"

if [[ -n "$RSA_PUB_B64" ]] && command -v node >/dev/null 2>&1 && [[ -f "${APP_DIR}/scripts/rsa2048-vault.mjs" ]]; then
  TMP_GZ="$(mktemp /tmp/budevir_dump_XXXXXX.sql.gz)"
  trap 'rm -f "$TMP_GZ"' EXIT
  chmod 600 "$TMP_GZ"
  docker exec mizan_postgres_tr pg_dump -U mizan_app -d mizan_tr_vault | gzip -9 > "$TMP_GZ"

  OUT_FILE="${BACKUP_DIR}/mizan_tr_vault_${TIMESTAMP}.sql.gz.bdr2"
  node "${APP_DIR}/scripts/rsa2048-vault.mjs" encrypt-file "$RSA_PUB_B64" "$TMP_GZ" "$OUT_FILE"
  rm -f "$TMP_GZ"
  chmod 600 "$OUT_FILE"
  echo "[$(date -Iseconds)] RSA-2048 hibrit şifreli yedek oluşturuldu: ${OUT_FILE}"
else
  OUT_FILE="${BACKUP_DIR}/mizan_tr_vault_${TIMESTAMP}.sql.gz.enc"
  export OPENSSL_BACKUP_KEY="${BACKUP_PASSPHRASE}"
  docker exec mizan_postgres_tr pg_dump -U mizan_app -d mizan_tr_vault \
    | gzip -9 \
    | openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000 -pass env:OPENSSL_BACKUP_KEY -out "$OUT_FILE"
  unset OPENSSL_BACKUP_KEY
  chmod 600 "$OUT_FILE"
  echo "[$(date -Iseconds)] AES-256 şifreli yedek oluşturuldu: ${OUT_FILE}"
fi

# 14 günden eski şifreli yedekleri kalıcı olarak sil (TCK 138 saklama süresi sınırı)
find "$BACKUP_DIR" -type f \( -name "*.enc" -o -name "*.bdr2" \) -mtime +14 -delete
