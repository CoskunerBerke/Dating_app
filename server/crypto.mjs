import crypto from 'node:crypto';

// =============================================================================
// BUDEVİR (budevir.com) TÜRKİYE SUNUCUSU — KRİPTOGRAFİK ŞİFRELEME VE KÖR İNDEKS MOTORU
// KVKK 2018/10 Kurul Kararı:
//   - Veritabanı sütunları AES-256-GCM (authenticated encryption) ile şifrelenir.
//   - Master Key (VAULT_MASTER_KEY_HEX) veritabanından ayrı ortamda tutulur.
//   - Eksik veya zayıf anahtarla sunucu AÇILMAZ (Fail-Closed).
// =============================================================================

function loadRequiredHexKey(envName, minHexLength = 64) {
  const val = String(process.env[envName] || '').trim();
  if (!/^[0-9a-fA-F]+$/.test(val) || val.length < minHexLength) {
    throw new Error(
      `KRİTİK GÜVENLİK HATASI: ${envName} ortam değişkeni eksik veya zayıf (en az ${minHexLength} karakter hex olmalı). Sunucu güvenli modda durduruldu.`
    );
  }
  return Buffer.from(val.slice(0, 64), 'hex');
}

let cachedVaultKey = null;
let cachedHmacKey = null;

export function assertCryptoKeysReady() {
  cachedVaultKey = loadRequiredHexKey('VAULT_MASTER_KEY_HEX', 64);
  cachedHmacKey = loadRequiredHexKey('SMS_HMAC_SECRET', 64);
}

function getVaultKey() {
  if (!cachedVaultKey) assertCryptoKeysReady();
  return cachedVaultKey;
}

function getHmacKey() {
  if (!cachedHmacKey) assertCryptoKeysReady();
  return cachedHmacKey;
}

/**
 * Tek bir alanı AES-256-GCM ile şifreler ve PostgreSQL BYTEA için binary paket döndürür.
 * Paket yapısı: [12 byte IV] + [16 byte AuthTag] + [Ciphertext]
 */
export function encryptFieldAes256Gcm(plaintext) {
  if (plaintext === null || plaintext === undefined || plaintext === '') {
    return null;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getVaultKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(String(plaintext), 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]);
}

/**
 * AES-256-GCM şifreli BYTEA tamponunu çözer (Bütünlük bozulmuşsa fail-closed null döner).
 */
export function decryptFieldAes256Gcm(packedBuffer) {
  if (!packedBuffer || packedBuffer.length < 28) return null;
  try {
    const buf = Buffer.isBuffer(packedBuffer) ? packedBuffer : Buffer.from(packedBuffer);
    const iv = buf.subarray(0, 12);
    const authTag = buf.subarray(12, 28);
    const ciphertext = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', getVaultKey(), iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function hmacSha256Hex(domainTag, value) {
  return crypto
    .createHmac('sha256', getHmacKey())
    .update(`${domainTag}|${value}`)
    .digest('hex');
}

/**
 * IP adresini anahtarlı HMAC-SHA256 ile özetler (IPv4 gökkuşağı tablosu saldırısına kapalı).
 */
export function computeIpSha256(ip) {
  return hmacSha256Hex('BUDEVIR-IP-HMAC-V2', String(ip || 'unknown'));
}

export function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signToken(payloadObj) {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getHmacKey())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string' || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getHmacKey())
    .update(payloadB64)
    .digest('base64url');
  if (!timingSafeEqualStr(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (
      Object.prototype.hasOwnProperty.call(parsed, '__proto__') ||
      Object.prototype.hasOwnProperty.call(parsed, 'constructor') ||
      Object.prototype.hasOwnProperty.call(parsed, 'prototype')
    ) {
      return null;
    }
    const exp = Number(parsed.exp);
    if (!Number.isFinite(exp) || Date.now() > exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function generateCsprngCode6() {
  return String(crypto.randomInt(100_000, 1_000_000));
}

export function generateSecureHex(byteLen = 8) {
  return crypto.randomBytes(byteLen).toString('hex').toUpperCase();
}
