import crypto from 'node:crypto';

// =============================================================================
// BUDEVİR (budevir.com) TÜRKİYE SUNUCUSU — RSA-2048 HİBRİT KRİPTOGRAFİK KASA
// KVKK 2018/10 Kurul Kararı:
//   - Birincil Mod (BDR2): RSA-2048-OAEP (SHA-256) + AES-256-GCM Hibrit Zarf
//     Her şifrelenen sütun/paket için tek kullanımlık 256-bit CSPRNG DEK üretilir,
//     veri AES-256-GCM ile şifrelenir ve DEK yalnızca RSA-2048 Public Key ile sarılır.
//     Veriyi açmak yalnızca RSA-2048 Private Key ile mümkündür.
//   - Geriye Dönük Uyumluluk: Eski AES-256-GCM satırları otomatik okunur ve açılışta
//     RSA-2048 (BDR2) formatına yükseltilir.
//   - Eksik veya zayıf anahtarla sunucu AÇILMAZ (Fail-Closed).
// =============================================================================

const BDR2_MAGIC = Buffer.from('BDR2', 'ascii');
const MAX_DEK_CACHE_SIZE = 12000;
const DEK_CACHE_TTL_MS = 5 * 60_000;

function loadRequiredHexKey(envName, minHexLength = 64) {
  const val = String(process.env[envName] || '').trim();
  if (
    !/^[0-9a-fA-F]+$/.test(val) ||
    val.length < minHexLength ||
    new Set(val.slice(0, 64).toLowerCase()).size < 4
  ) {
    throw new Error(
      `KRİTİK GÜVENLİK HATASI: ${envName} ortam değişkeni eksik veya zayıf (en az ${minHexLength} karakter yüksek entropili hex olmalı). Sunucu güvenli modda durduruldu.`
    );
  }
  return Buffer.from(val.slice(0, 64), 'hex');
}

function decodePemFromEnv(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.includes('-----BEGIN ')) {
    return trimmed.replace(/\\n/g, '\n');
  }
  return Buffer.from(trimmed, 'base64').toString('utf8');
}

let cachedVaultKey = null;
let cachedHmacKey = null;
let cachedRsaPublicKey = null;
let cachedRsaPrivateKey = null;

// Sadece geçici RAM içinde (diske yazılmaz) son çözülen DEK'leri kısa süreli önbellekle
const dekUnwrapCache = new Map();

export function zeroizeDekCache() {
  for (const v of dekUnwrapCache.values()) {
    if (v && Buffer.isBuffer(v.dek)) v.dek.fill(0);
  }
  dekUnwrapCache.clear();
}

export function purgeExpiredDekCache() {
  const now = Date.now();
  for (const [k, v] of dekUnwrapCache.entries()) {
    if (!v || now > v.exp) {
      if (v && Buffer.isBuffer(v.dek)) v.dek.fill(0);
      dekUnwrapCache.delete(k);
    }
  }
}

function loadOptionalRsa2048Keys() {
  const pubRaw = process.env.VAULT_RSA_PUBLIC_KEY_B64 || process.env.VAULT_RSA_PUBLIC_KEY_PEM || '';
  const privRaw = process.env.VAULT_RSA_PRIVATE_KEY_B64 || process.env.VAULT_RSA_PRIVATE_KEY_PEM || '';
  const hasPub = Boolean(String(pubRaw).trim());
  const hasPriv = Boolean(String(privRaw).trim());

  if (!hasPub && !hasPriv) {
    cachedRsaPublicKey = null;
    cachedRsaPrivateKey = null;
    zeroizeDekCache();
    return;
  }

  if (!hasPub || !hasPriv) {
    throw new Error(
      'KRİTİK GÜVENLİK HATASI: VAULT_RSA_PUBLIC_KEY_B64 ve VAULT_RSA_PRIVATE_KEY_B64 birlikte tanımlanmalıdır.'
    );
  }

  const pubKey = crypto.createPublicKey(decodePemFromEnv(pubRaw));
  const privKey = crypto.createPrivateKey(decodePemFromEnv(privRaw));

  if (
    pubKey.asymmetricKeyType !== 'rsa' ||
    privKey.asymmetricKeyType !== 'rsa' ||
    (pubKey.asymmetricKeyDetails?.modulusLength || 0) < 2048 ||
    (privKey.asymmetricKeyDetails?.modulusLength || 0) < 2048
  ) {
    throw new Error(
      'KRİTİK GÜVENLİK HATASI: RSA kasa anahtarları en az 2048-bit (RSA-2048) olmalıdır.'
    );
  }

  // Açılışta anahtar çiftinin birebir eşleştiğini kriptografik olarak kanıtla (Fail-Closed)
  try {
    const probe = crypto.randomBytes(32);
    const sealed = crypto.publicEncrypt(
      { key: pubKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      probe
    );
    const opened = crypto.privateDecrypt(
      { key: privKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      sealed
    );
    if (!crypto.timingSafeEqual(probe, opened)) {
      throw new Error('MISMATCH');
    }
  } catch {
    throw new Error(
      'KRİTİK GÜVENLİK HATASI: RSA-2048 Public Key ve Private Key birbiriyle eşleşmiyor!'
    );
  }

  cachedRsaPublicKey = pubKey;
  cachedRsaPrivateKey = privKey;
  zeroizeDekCache();
}

export function assertCryptoKeysReady() {
  cachedVaultKey = loadRequiredHexKey('VAULT_MASTER_KEY_HEX', 64);
  cachedHmacKey = loadRequiredHexKey('SMS_HMAC_SECRET', 64);
  loadOptionalRsa2048Keys();
}

export function isRsa2048VaultActive() {
  return Boolean(cachedRsaPublicKey && cachedRsaPrivateKey);
}

export function isBufferRsa2048Envelope(buf) {
  if (!buf) return false;
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (b.length < 290 || !b.subarray(0, 4).equals(BDR2_MAGIC)) return false;
  const wrappedLen = b.readUInt16BE(4);
  return wrappedLen >= 256 && b.length >= 6 + wrappedLen + 28;
}

function getVaultKey() {
  if (!cachedVaultKey) assertCryptoKeysReady();
  return cachedVaultKey;
}

function getHmacKey() {
  if (!cachedHmacKey) assertCryptoKeysReady();
  return cachedHmacKey;
}

function unwrapRsa2048Dek(wrappedDekBuf) {
  if (!cachedRsaPrivateKey) return null;
  const cacheKey = crypto.createHash('sha256').update(wrappedDekBuf).digest('hex');
  const now = Date.now();
  const cached = dekUnwrapCache.get(cacheKey);
  if (cached) {
    if (now <= cached.exp) {
      // Gerçek LRU yenileme: sık kullanılan DEK'ler FIFO yüzünden kovulmaz
      dekUnwrapCache.delete(cacheKey);
      dekUnwrapCache.set(cacheKey, cached);
      return cached.dek;
    }
    cached.dek.fill(0);
    dekUnwrapCache.delete(cacheKey);
  }

  const dek = crypto.privateDecrypt(
    {
      key: cachedRsaPrivateKey,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    wrappedDekBuf
  );

  if (dek.length !== 32) {
    dek.fill(0);
    return null;
  }

  if (dekUnwrapCache.size >= MAX_DEK_CACHE_SIZE) {
    for (const [k, v] of dekUnwrapCache.entries()) {
      if (now > v.exp) {
        v.dek.fill(0);
        dekUnwrapCache.delete(k);
      }
    }
    if (dekUnwrapCache.size >= MAX_DEK_CACHE_SIZE) {
      const oldest = dekUnwrapCache.keys().next().value;
      if (oldest !== undefined) {
        const oldEntry = dekUnwrapCache.get(oldest);
        if (oldEntry) oldEntry.dek.fill(0);
        dekUnwrapCache.delete(oldest);
      }
    }
  }
  dekUnwrapCache.set(cacheKey, { dek, exp: now + DEK_CACHE_TTL_MS });
  return dek;
}

/**
 * Tek bir alanı RSA-2048-OAEP-SHA256 + AES-256-GCM (BDR2) hibrit zarfıyla şifreler.
 * (RSA-2048 anahtarları henüz girilmediyse güvenli AES-256-GCM moduna düşer.)
 * BDR2 Paket yapısı:
 *   [4B "BDR2"] + [2B wrappedDekLen (256)] + [256B RSA-2048-OAEP(DEK)] +
 *   [12B IV] + [16B AuthTag] + [Ciphertext]
 */
export function encryptFieldAes256Gcm(plaintext) {
  if (plaintext === null || plaintext === undefined || plaintext === '') {
    return null;
  }

  if (cachedRsaPublicKey) {
    const dek = crypto.randomBytes(32);
    const iv = crypto.randomBytes(12);
    try {
      const cipher = crypto.createCipheriv('aes-256-gcm', dek, iv);
      cipher.setAAD(BDR2_MAGIC);
      const ciphertext = Buffer.concat([
        cipher.update(String(plaintext), 'utf8'),
        cipher.final(),
      ]);
      const authTag = cipher.getAuthTag();
      const wrappedDek = crypto.publicEncrypt(
        {
          key: cachedRsaPublicKey,
          padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: 'sha256',
        },
        dek
      );

      const lenBuf = Buffer.alloc(2);
      lenBuf.writeUInt16BE(wrappedDek.length, 0);
      return Buffer.concat([BDR2_MAGIC, lenBuf, wrappedDek, iv, authTag, ciphertext]);
    } finally {
      dek.fill(0);
    }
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
 * Hem RSA-2048 Hibrit (BDR2) hem de eski AES-256-GCM BYTEA tamponlarını çözer.
 * Bütünlük bozulmuşsa veya anahtar eşleşmiyorsa fail-closed null döner.
 */
export function decryptFieldAes256Gcm(packedBuffer) {
  if (!packedBuffer || packedBuffer.length < 28) return null;
  try {
    const buf = Buffer.isBuffer(packedBuffer) ? packedBuffer : Buffer.from(packedBuffer);

    if (buf.length > 34 && buf.subarray(0, 4).equals(BDR2_MAGIC)) {
      if (!cachedRsaPrivateKey) return null;
      const wrappedLen = buf.readUInt16BE(4);
      const headerEnd = 6 + wrappedLen;
      if (wrappedLen < 256 || buf.length < headerEnd + 28) return null;

      const wrappedDek = buf.subarray(6, headerEnd);
      const iv = buf.subarray(headerEnd, headerEnd + 12);
      const authTag = buf.subarray(headerEnd + 12, headerEnd + 28);
      const ciphertext = buf.subarray(headerEnd + 28);

      const dek = unwrapRsa2048Dek(wrappedDek);
      if (!dek || dek.length !== 32) return null;

      const decipher = crypto.createDecipheriv('aes-256-gcm', dek, iv);
      decipher.setAAD(BDR2_MAGIC);
      decipher.setAuthTag(authTag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    }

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
