#!/usr/bin/env bash
set -euo pipefail
umask 077

# =============================================================================
# BUDEVİR (budevir.com) — TÜRKİYE SUNUCUSU RSA-2048 HİBRİT ŞİFRELİ YEDEKLEME
# - Her gece 03:00 (Europe/Istanbul) cron ile çalışır
# - .env dosyasını asla 'source' etmez (komut enjeksiyonu ve $ genişleme koruması)
# - OWNER_RSA_PUBLIC_KEY_B64 (veya VAULT_RSA_PUBLIC_KEY_B64) varsa yedeği
#   RSA-2048-OAEP-SHA256 + AES-256-GCM (.bdr2) ile şifreler
# - TCK m.138 uyumu: 14 günden eski şifreli yedekler otomatik imha edilir
# =============================================================================

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

APP_DIR="/var/www/mizan"
ENV_FILE="${APP_DIR}/deploy/.env"
BACKUP_DIR="/var/backups/mizan-tr-encrypted"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"

purge_expired_backups() {
  if [[ -d "$BACKUP_DIR" ]]; then
    # TCK m.138 & KVKK 14 gün azami saklama süresi: 14 gün = 20160 dk; 30 dk bağımsız --purge-only
    # cron'u ve -mmin +20100 (13 gün 23 saat) eşiği ile manuel yedekler dahil 14 günü asla aşmaz.
    find "$BACKUP_DIR" -type f \( -name "*.enc" -o -name "*.bdr2" \) -mmin +20100 -delete
    find "$BACKUP_DIR" -type f -name "*.tmp" -mmin +1440 -delete
  fi
  # Ani kesintide kalmış geçici döküm dosyalarını da temizle
  find /tmp -maxdepth 1 -type f -name "budevir_dump_*.sql.gz" -mmin +240 -delete 2>/dev/null || true
}

# Süresi dolan yedeklerin imhası .env veya pg_dump hatalarından bağımsız olarak en başta çalışır
purge_expired_backups

if [[ "${1:-}" == "--purge-only" ]]; then
  exit 0
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "HATA: $ENV_FILE bulunamadı." >&2
  exit 1
fi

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

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

OWNER_RSA_PUB="$(read_env_key "OWNER_RSA_PUBLIC_KEY_B64")"
VAULT_RSA_PUB="$(read_env_key "VAULT_RSA_PUBLIC_KEY_B64")"
BACKUP_PASSPHRASE="$(read_env_key "BACKUP_PASSPHRASE")"
RSA_PUB_B64="${OWNER_RSA_PUB:-${VAULT_RSA_PUB}}"

TMP_GZ=""
TMP_OUT=""
cleanup() {
  if [[ -n "$TMP_GZ" && -f "$TMP_GZ" ]]; then
    rm -f "$TMP_GZ"
  fi
  if [[ -n "$TMP_OUT" && -f "$TMP_OUT" ]]; then
    rm -f "$TMP_OUT"
  fi
}
trap cleanup EXIT

if [[ -n "$RSA_PUB_B64" ]] && command -v node >/dev/null 2>&1 && [[ -f "${APP_DIR}/scripts/rsa2048-vault.mjs" ]]; then
  TMP_GZ="$(mktemp /tmp/budevir_dump_XXXXXX.sql.gz)"
  OUT_FILE="${BACKUP_DIR}/mizan_tr_vault_${TIMESTAMP}.sql.gz.bdr2"
  TMP_OUT="${OUT_FILE}.tmp"

  docker exec mizan_postgres_tr pg_dump --clean --if-exists -U mizan_app -d mizan_tr_vault | gzip -9 > "$TMP_GZ"
  if [[ ! -s "$TMP_GZ" ]]; then
    echo "HATA: Veritabanı dökümü boş oluştu." >&2
    exit 1
  fi
  node "${APP_DIR}/scripts/rsa2048-vault.mjs" encrypt-file "$RSA_PUB_B64" "$TMP_GZ" "$TMP_OUT"
  if [[ ! -s "$TMP_OUT" ]]; then
    echo "HATA: Şifreli yedek dosyası boş oluştu." >&2
    exit 1
  fi
  mv "$TMP_OUT" "$OUT_FILE"
  TMP_OUT=""
  rm -f "$TMP_GZ"
  TMP_GZ=""
  chmod 600 "$OUT_FILE"
  echo "[$(date -Iseconds)] RSA-2048 hibrit şifreli yedek oluşturuldu: ${OUT_FILE}"
else
  if [[ ${#BACKUP_PASSPHRASE} -lt 24 ]]; then
    echo "HATA: RSA açık anahtarı yok ve BACKUP_PASSPHRASE en az 24 karakter değil; şifresiz/zayıf yedek alınmadı." >&2
    exit 1
  fi
  OUT_FILE="${BACKUP_DIR}/mizan_tr_vault_${TIMESTAMP}.sql.gz.enc"
  TMP_OUT="${OUT_FILE}.tmp"
  export OPENSSL_BACKUP_KEY="$BACKUP_PASSPHRASE"
  docker exec mizan_postgres_tr pg_dump --clean --if-exists -U mizan_app -d mizan_tr_vault \
    | gzip -9 \
    | openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000 -pass env:OPENSSL_BACKUP_KEY -out "$TMP_OUT"
  unset OPENSSL_BACKUP_KEY
  if [[ ! -s "$TMP_OUT" ]]; then
    echo "HATA: AES-256 şifreli yedek dosyası boş oluştu." >&2
    exit 1
  fi
  mv "$TMP_OUT" "$OUT_FILE"
  TMP_OUT=""
  chmod 600 "$OUT_FILE"
  echo "[$(date -Iseconds)] AES-256 şifreli yedek oluşturuldu: ${OUT_FILE}"
fi

# Yeni yedek sonrası ek imha geçişi (ana imha yukarıda yedekleme sonucundan bağımsız olarak zaten icra edildi)
purge_expired_backups
