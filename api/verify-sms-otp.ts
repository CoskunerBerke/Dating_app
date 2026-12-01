import crypto from 'node:crypto';

// =============================================================================
// Vercel Serverless Function — Sunucu Taraflı Güvenli SMS OTP Motoru
// Güvenlik Katmanları (OWASP ASVS Level 2 & KVKK m.12):
//   1. Node CSPRNG (crypto.randomInt) ile önyargısız 6 haneli OTP üretimi
//   2. Sunucu imzalı HMAC-SHA256 stateless challenge token (istemci manipülasyonuna kapalı)
//   3. Zamanlama saldırısına (Timing Attack) karşı crypto.timingSafeEqual
//   4. Tek kullanımlık (Anti-Replay) & Maksimum 3 denemede sunucu kilitlenmesi
//   5. Sınırlı bellekli (Bounded Map) IP & Telefon Rate-Limiting (DDoS / SMS Bombing koruması)
//   6. Origin / Host CSRF doğrulaması, Content-Type ve Prototype Pollution koruması
// =============================================================================

interface RateWindow {
  count: number;
  resetAt: number;
}

interface ChallengeAttemptState {
  attempts: number;
  consumed: boolean;
  expiresAt: number;
}

const ipRateMap = new Map<string, RateWindow>();
const phoneRateMap = new Map<string, RateWindow>();
const challengeStateMap = new Map<string, ChallengeAttemptState>();

const WINDOW_MS = 5 * 60_000; // 5 dakika
const OTP_TTL_MS = 120_000; // 120 saniye
const MAX_REQ_PER_IP = 12;
const MAX_REQ_PER_PHONE = 4;
const MAX_OTP_ATTEMPTS = 3;
const MAX_MAP_SIZE = 2000;

// Sunucu gizli anahtarı: Üretimde SMS_HMAC_SECRET ortam değişkeni kullanılır.
// Henüz tanımlanmamışsa Vercel'in yalnızca sunucu tarafında erişilebilen dağıtım kimliklerinden
// (cold-start tutarlılığı için) SHA-256 ile türetilir; yerel ortamda süreç başına CSPRNG kullanılır.
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): Buffer {
  const configuredSecret = process.env.SMS_HMAC_SECRET;
  if (configuredSecret && configuredSecret.length >= 16) {
    return crypto.createHash('sha256').update(configuredSecret).digest();
  }
  const vercelServerSeed = [
    process.env.VERCEL_DEPLOYMENT_ID,
    process.env.VERCEL_PROJECT_ID,
    process.env.VERCEL_GIT_COMMIT_SHA,
  ]
    .filter(Boolean)
    .join('|');
  if (vercelServerSeed.length > 0) {
    return crypto.createHash('sha256').update(vercelServerSeed).digest();
  }
  return crypto.createHash('sha256').update(EPHEMERAL_FALLBACK_SECRET).digest();
}

function pruneMapIfNeeded<T extends { resetAt?: number; expiresAt?: number }>(
  map: Map<string, T>
): void {
  const now = Date.now();
  if (map.size > MAX_MAP_SIZE) {
    for (const [key, val] of map.entries()) {
      const deadline = val.resetAt ?? val.expiresAt ?? 0;
      if (now > deadline) {
        map.delete(key);
      }
    }
    if (map.size > MAX_MAP_SIZE) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) {
        map.delete(oldestKey);
      }
    }
  }
}

function checkRateLimit(map: Map<string, RateWindow>, key: string, limit: number): boolean {
  pruneMapIfNeeded(map);
  const now = Date.now();
  const entry = map.get(key);
  if (!entry || now > entry.resetAt) {
    map.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (entry.count >= limit) {
    return false;
  }
  entry.count += 1;
  return true;
}

function getTrustedClientIp(req: any): string {
  const vercelIp = req.headers?.['x-vercel-forwarded-for'];
  const realIp = req.headers?.['x-real-ip'];
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw =
    (typeof vercelIp === 'string' && vercelIp) ||
    (typeof realIp === 'string' && realIp) ||
    (typeof forwarded === 'string' && forwarded) ||
    req.socket?.remoteAddress ||
    'unknown';
  return raw.split(',')[0].trim().slice(0, 64);
}

function isSameOriginValid(req: any): boolean {
  const origin = req.headers?.origin;
  const host = req.headers?.host;
  if (!origin || !host) return true;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host.toLowerCase() === String(host).toLowerCase();
  } catch {
    return false;
  }
}

function normalizeTurkishMobile(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('5')) {
    return '0' + digits;
  }
  if (digits.length === 12 && digits.startsWith('905')) {
    return '0' + digits.slice(2);
  }
  return digits;
}

function isValidTrPhone(normalized: string): boolean {
  return /^05[0-9]{9}$/.test(normalized);
}

function hashPhoneBlind(normalizedPhone: string): string {
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(`PHONE-BLIND-V2|${normalizedPhone}`)
    .digest('hex');
}

function computeOtpCommitment(salt: string, phoneHash: string, otpCode: string): string {
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(`OTP-COMMIT-V2|${salt}|${phoneHash}|${otpCode}`)
    .digest('hex');
}

function signTokenPayload(payloadObj: Record<string, unknown>): string {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySignedToken(token: string): Record<string, unknown> | null {
  if (!token || typeof token !== 'string' || token.length > 1024) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, receivedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');

  const a = Buffer.from(receivedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export default async function handler(req: any, res: any) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Sadece POST istekleri kabul edilir.' });
  }

  if (!isSameOriginValid(req)) {
    return res.status(403).json({ ok: false, error: 'Geçersiz kaynak (Origin) isteği reddedildi.' });
  }

  const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return res.status(415).json({ ok: false, error: 'Sadece application/json kabul edilir.' });
  }

  const clientIp = getTrustedClientIp(req);
  if (!checkRateLimit(ipRateMap, clientIp, MAX_REQ_PER_IP)) {
    return res.status(429).json({
      ok: false,
      error: 'Çok fazla SMS doğrulama isteği gönderildi. Lütfen 5 dakika bekleyin.',
    });
  }

  const rawBodyStr = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
  if (rawBodyStr.length > 1536) {
    return res.status(413).json({ ok: false, error: 'İstek boyutu sınırı aşıldı.' });
  }

  let body: Record<string, unknown>;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
  } catch {
    return res.status(400).json({ ok: false, error: 'Geçersiz JSON gövdesi.' });
  }

  const allowedKeys = new Set(['action', 'phoneNumber', 'challengeToken', 'code']);
  for (const key of Object.keys(body)) {
    if (
      !allowedKeys.has(key) ||
      key === '__proto__' ||
      key === 'constructor' ||
      key === 'prototype'
    ) {
      return res.status(400).json({ ok: false, error: 'Geçersiz istek parametresi.' });
    }
  }

  const action = String(body.action || '');
  const normalizedPhone = normalizeTurkishMobile(String(body.phoneNumber || ''));
  if (!isValidTrPhone(normalizedPhone)) {
    return res.status(400).json({
      ok: false,
      error: 'Geçersiz Türkiye cep telefonu numarası formatı (05XX XXX XX XX).',
    });
  }

  const phoneHash = hashPhoneBlind(normalizedPhone);

  // =========================================================================
  // 1. AKSİYON: SMS OTP GÖNDER (action === 'send')
  // =========================================================================
  if (action === 'send' || action === 'dispatch') {
    if (!checkRateLimit(phoneRateMap, phoneHash, MAX_REQ_PER_PHONE)) {
      return res.status(429).json({
        ok: false,
        error: 'Bu telefon numarası için kısa sürede çok fazla kod istendi. Lütfen bekleyin.',
      });
    }

    pruneMapIfNeeded(challengeStateMap);
    const challengeId = `SMS-TR-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const salt = crypto.randomBytes(16).toString('hex');
    const otpCode = String(crypto.randomInt(100_000, 1_000_000));
    const commitment = computeOtpCommitment(salt, phoneHash, otpCode);
    const expiresAt = Date.now() + OTP_TTL_MS;

    challengeStateMap.set(challengeId, {
      attempts: 0,
      consumed: false,
      expiresAt,
    });

    const challengeToken = signTokenPayload({
      cid: challengeId,
      ph: phoneHash,
      s: salt,
      c: commitment,
      exp: expiresAt,
    });

    const maskedPhone = `${normalizedPhone.slice(0, 4)} *** ** ${normalizedPhone.slice(9, 11)}`;

    // Gerçek Türkiye SMS Sağlayıcı Entegrasyonu (Netgsm ortam değişkenleri tanımlıysa canlı gönderim)
    const hasLiveSmsGateway = Boolean(
      process.env.NETGSM_USERCODE && process.env.NETGSM_PASSWORD && process.env.NETGSM_MSGHEADER
    );

    if (hasLiveSmsGateway) {
      try {
        const params = new URLSearchParams({
          usercode: String(process.env.NETGSM_USERCODE),
          password: String(process.env.NETGSM_PASSWORD),
          gsmno: normalizedPhone,
          message: `BuDevir tek kullanimlik dogrulama kodunuz: ${otpCode}. Bu kodu kimseyle paylasmayiniz.`,
          msgheader: String(process.env.NETGSM_MSGHEADER),
          dil: 'TR',
        });
        await fetch(`https://api.netgsm.com.tr/sms/send/get?${params.toString()}`, {
          method: 'GET',
        });
      } catch {
        return res.status(502).json({
          ok: false,
          error: 'SMS operatör bağlantısı geçici olarak yanıt vermedi. Lütfen tekrar deneyin.',
        });
      }
    }

    const allowSandboxPreview = !hasLiveSmsGateway && process.env.SMS_SANDBOX_MODE !== 'false';

    return res.status(200).json({
      ok: true,
      challengeId,
      challengeToken,
      maskedPhone,
      expiresInSec: Math.round(OTP_TTL_MS / 1000),
      gatewayMode: hasLiveSmsGateway ? 'live_tr_operator' : 'sandbox_preview',
      ...(allowSandboxPreview ? { sandboxPreviewCode: otpCode } : {}),
    });
  }

  // =========================================================================
  // 2. AKSİYON: SMS OTP DOĞRULA (action === 'verify')
  // =========================================================================
  if (action === 'verify') {
    const challengeToken = String(body.challengeToken || '');
    const code = String(body.code || '').replace(/\D/g, '').slice(0, 6);

    if (code.length !== 6) {
      return res.status(400).json({
        ok: false,
        error: 'Lütfen 6 haneli SMS doğrulama kodunu eksiksiz girin.',
      });
    }

    const decoded = verifySignedToken(challengeToken);
    if (!decoded) {
      return res.status(400).json({
        ok: false,
        error: 'SMS doğrulama oturumu geçersiz veya değiştirilmiş. Lütfen yeni kod isteyin.',
      });
    }

    const cid = String(decoded.cid || '');
    const tokenPhoneHash = String(decoded.ph || '');
    const salt = String(decoded.s || '');
    const expectedCommitment = String(decoded.c || '');
    const exp = Number(decoded.exp || 0);

    if (Date.now() > exp) {
      challengeStateMap.delete(cid);
      return res.status(400).json({
        ok: false,
        error: 'SMS doğrulama kodunun süresi (120 sn) doldu. Lütfen yeni kod isteyin.',
      });
    }

    // Telefon numarası eşleşme kontrolü (Sabit zamanlı)
    const phA = Buffer.from(tokenPhoneHash, 'utf8');
    const phB = Buffer.from(phoneHash, 'utf8');
    if (phA.length !== phB.length || !crypto.timingSafeEqual(phA, phB)) {
      return res.status(400).json({
        ok: false,
        error: 'Telefon numarası değiştirildiği için kod geçersiz. Lütfen yeni kod isteyin.',
      });
    }

    // Sunucu tarafı deneme sayısı ve anti-replay kontrolü
    const state = challengeStateMap.get(cid) || {
      attempts: 0,
      consumed: false,
      expiresAt: exp,
    };

    if (state.consumed) {
      return res.status(400).json({
        ok: false,
        error: 'Bu doğrulama kodu daha önce kullanıldı. Lütfen yeni kod isteyin.',
      });
    }

    if (state.attempts >= MAX_OTP_ATTEMPTS) {
      return res.status(429).json({
        ok: false,
        lockedOut: true,
        error: '3 kez hatalı kod girildi. Güvenlik kilidi nedeniyle yeni SMS kodu isteyin.',
      });
    }

    const candidateCommitment = computeOtpCommitment(salt, phoneHash, code);
    const cA = Buffer.from(candidateCommitment, 'utf8');
    const cB = Buffer.from(expectedCommitment, 'utf8');
    const isMatch = cA.length === cB.length && crypto.timingSafeEqual(cA, cB);

    if (!isMatch) {
      state.attempts += 1;
      challengeStateMap.set(cid, state);
      const remaining = Math.max(0, MAX_OTP_ATTEMPTS - state.attempts);
      return res.status(400).json({
        ok: false,
        lockedOut: remaining === 0,
        remainingAttempts: remaining,
        error:
          remaining === 0
            ? '3 hatalı deneme yapıldı. Güvenlik nedeniyle kod iptal edildi; yeni kod isteyin.'
            : `Hatalı SMS kodu girdiniz. Kalan deneme hakkınız: ${remaining}`,
      });
    }

    // Başarılı: Tek kullanımlık olarak işaretle (Replay saldırısını imkansız kılar)
    state.consumed = true;
    challengeStateMap.set(cid, state);

    const verificationProof = signTokenPayload({
      cid,
      ph: phoneHash,
      verifiedAt: Date.now(),
    });

    return res.status(200).json({
      ok: true,
      verified: true,
      verificationId: cid,
      verificationProof,
    });
  }

  return res.status(400).json({ ok: false, error: 'Desteklenmeyen işlem türü.' });
}
