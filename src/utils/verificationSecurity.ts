// =============================================================================
// BUDEVİR (budevir.com) — SIFIR SIZINTI E-POSTA 6 HANELİ OTP GÜVENLİK MOTORU
// Güvenlik İlkeleri:
//   1. Üretimde Sunucu Taraflı HMAC-SHA256 + Türkiye İçi SMTP TLS (/api/verify-email-otp)
//   2. Yerel geliştirme ortamında (localhost) otomatik CSPRNG + Salted SHA-256 fallback
//   3. Brute-Force Koruması: Maksimum 3 Yanlış Deneme Sonrası Otomatik Kilitlenme & 120 Sn Süre
// =============================================================================

import { sanitizeEmail } from './security';

export interface EmailOtpChallenge {
  challengeId: string;
  normalizedEmail: string;
  mode: 'server_hmac' | 'local_dev_crypto';
  serverChallengeToken?: string;
  saltHex?: string;
  commitmentHashHex?: string;
  issuedAtMs: number;
  expiresAtMs: number;
  attempts: number;
  maxAttempts: number;
  lockedOut: boolean;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

export function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function generateSecureSixDigitOtpLocal(): string {
  const array = new Uint32Array(1);
  const range = 900_000;
  const maxUnbiased = Math.floor(0xffffffff / range) * range;
  let randomVal = 0;
  do {
    window.crypto.getRandomValues(array);
    randomVal = array[0];
  } while (randomVal >= maxUnbiased);
  const code = 100_000 + (randomVal % range);
  array.fill(0);
  return String(code);
}

async function computeSaltedEmailOtpHashLocal(
  saltHex: string,
  normalizedEmail: string,
  otpCode: string
): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(`BUDEVIR-EMAIL-OTP-V1|${saltHex}|${normalizedEmail}|${otpCode.trim()}`);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  data.fill(0);
  return bytesToHex(new Uint8Array(digest));
}

function isLocalDevelopmentHost(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1';
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 22_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      credentials: 'include',
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function issueSecureEmailOtpChallenge(
  emailAddress: string,
  purpose?: 'register' | 'login'
): Promise<{
  ok: boolean;
  challenge?: EmailOtpChallenge;
  sandboxPreviewCode?: string;
  gatewayMode?: 'live_tr_smtp' | 'sandbox_preview' | 'local_dev';
  alreadyRegistered?: boolean;
  notRegistered?: boolean;
  errorMessage?: string;
}> {
  const normalizedEmail = sanitizeEmail(emailAddress);

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      errorMessage: 'İnternet bağlantısı yok. Bağlantını kontrol edip tekrar dene.',
    };
  }

  try {
    const resp = await fetchWithTimeout(
      '/api/verify-email-otp',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-BuDevir-Client': 'web-v1',
        },
        body: JSON.stringify({
          action: 'send',
          email: normalizedEmail,
          ...(purpose ? { purpose } : {}),
        }),
      },
      22_000
    );

    const contentType = resp.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        return {
          ok: false,
          alreadyRegistered: Boolean(data?.alreadyRegistered),
          notRegistered: Boolean(data?.notRegistered),
          errorMessage: data?.error || 'Doğrulama kodu gönderilemedi. Lütfen tekrar deneyin.',
        };
      }
      const now = Date.now();
      return {
        ok: true,
        gatewayMode:
          data.gatewayMode === 'live_tr_smtp' ? 'live_tr_smtp' : 'sandbox_preview',
        sandboxPreviewCode: data.sandboxPreviewCode,
        challenge: {
          challengeId: String(data.challengeId),
          normalizedEmail,
          mode: 'server_hmac',
          serverChallengeToken: String(data.challengeToken),
          issuedAtMs: now,
          expiresAtMs: now + Number(data.expiresInSec || 120) * 1000,
          attempts: 0,
          maxAttempts: 3,
          lockedOut: false,
        },
      };
    }

    if (resp.status === 429) {
      return {
        ok: false,
        errorMessage: 'Çok fazla doğrulama kodu istendi. Lütfen birkaç dakika bekleyip tekrar deneyin.',
      };
    }
  } catch (err) {
    if (!isLocalDevelopmentHost()) {
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      return {
        ok: false,
        errorMessage: isTimeout
          ? 'E-posta sunucusu yanıt süresi aşıldı. Birkaç saniye sonra tekrar dene.'
          : 'İnternet bağlantısı kesildi veya sunucuya ulaşılamadı. Bağlantını kontrol edip tekrar dene.',
      };
    }
  }

  if (!isLocalDevelopmentHost()) {
    return {
      ok: false,
      errorMessage: 'E-posta doğrulama servisi şu an yanıt vermiyor. Lütfen birkaç saniye sonra tekrar deneyin.',
    };
  }

  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    return {
      ok: false,
      errorMessage: 'Yerel geliştirme doğrulaması için WebCrypto desteği gereklidir.',
    };
  }

  const saltBytes = window.crypto.getRandomValues(new Uint8Array(16));
  const idBytes = window.crypto.getRandomValues(new Uint8Array(5));
  const saltHex = bytesToHex(saltBytes);
  const challengeId = `EMAIL-TR-${bytesToHex(idBytes)}`;

  const otpCode = generateSecureSixDigitOtpLocal();
  const commitmentHashHex = await computeSaltedEmailOtpHashLocal(
    saltHex,
    normalizedEmail,
    otpCode
  );

  const now = Date.now();
  return {
    ok: true,
    gatewayMode: 'local_dev',
    sandboxPreviewCode: otpCode,
    challenge: {
      challengeId,
      normalizedEmail,
      mode: 'local_dev_crypto',
      saltHex,
      commitmentHashHex,
      issuedAtMs: now,
      expiresAtMs: now + 120_000,
      attempts: 0,
      maxAttempts: 3,
      lockedOut: false,
    },
  };
}

export async function verifyEmailOtpCode(
  challenge: EmailOtpChallenge,
  enteredCode: string,
  currentEmailInput: string
): Promise<{
  verified: boolean;
  alreadyRegistered?: boolean;
  verificationId?: string;
  verificationProof?: string;
  updatedChallenge: EmailOtpChallenge;
  errorMessage?: string;
}> {
  const cleanCode = enteredCode.replace(/\D/g, '').slice(0, 6);
  const normalizedCurrentEmail = sanitizeEmail(currentEmailInput);

  if (challenge.lockedOut || challenge.attempts >= challenge.maxAttempts) {
    return {
      verified: false,
      updatedChallenge: { ...challenge, lockedOut: true },
      errorMessage:
        '3 kez hatalı kod girildiği için güvenlik kilidi devreye girdi. Lütfen yeni doğrulama kodu isteyin.',
    };
  }

  if (Date.now() > challenge.expiresAtMs) {
    return {
      verified: false,
      updatedChallenge: { ...challenge, lockedOut: true },
      errorMessage: 'Doğrulama kodunun süresi (120 sn) doldu. Lütfen yeni kod isteyin.',
    };
  }

  if (normalizedCurrentEmail !== challenge.normalizedEmail) {
    return {
      verified: false,
      updatedChallenge: { ...challenge, lockedOut: true },
      errorMessage:
        'E-posta adresi değiştirildiği için mevcut kod geçersiz kılındı. Lütfen yeni kod isteyin.',
    };
  }

  if (cleanCode.length !== 6) {
    return {
      verified: false,
      updatedChallenge: challenge,
      errorMessage: 'Lütfen 6 haneli doğrulama kodunu eksiksiz girin.',
    };
  }

  if (challenge.mode === 'server_hmac' && challenge.serverChallengeToken) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        verified: false,
        updatedChallenge: challenge,
        errorMessage: 'İnternet bağlantısı yok. Bağlantın geri geldiğinde tekrar dene.',
      };
    }
    try {
      const resp = await fetchWithTimeout(
        '/api/verify-email-otp',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-BuDevir-Client': 'web-v1',
          },
          body: JSON.stringify({
            action: 'verify',
            email: normalizedCurrentEmail,
            challengeToken: challenge.serverChallengeToken,
            code: cleanCode,
          }),
        },
        12_000
      );
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return {
          verified: false,
          updatedChallenge: challenge,
          errorMessage:
            resp.status === 429
              ? 'Çok fazla doğrulama denemesi yapıldı. Lütfen birkaç dakika bekleyin.'
              : 'Doğrulama sunucusu geçici olarak yanıt vermedi. Lütfen tekrar deneyin.',
        };
      }
      const data = await resp.json();
      if (resp.ok && data.ok && data.verified) {
        return {
          verified: true,
          alreadyRegistered: Boolean(data.alreadyRegistered),
          verificationId: String(data.verificationId || challenge.challengeId),
          verificationProof:
            typeof data.verificationProof === 'string'
              ? data.verificationProof
              : undefined,
          updatedChallenge: {
            ...challenge,
            attempts: challenge.attempts + 1,
          },
        };
      }

      const isTransientOrRateLimit =
        (resp.status === 429 || resp.status >= 500) && !data?.lockedOut;
      const nextAttempts =
        typeof data?.remainingAttempts === 'number'
          ? Math.max(0, challenge.maxAttempts - data.remainingAttempts)
          : isTransientOrRateLimit
          ? challenge.attempts
          : challenge.attempts + 1;
      const locked = Boolean(data?.lockedOut) || nextAttempts >= challenge.maxAttempts;
      return {
        verified: false,
        updatedChallenge: {
          ...challenge,
          attempts: nextAttempts,
          lockedOut: locked,
        },
        errorMessage: data?.error || 'Doğrulama kodu hatalı.',
      };
    } catch (err) {
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      return {
        verified: false,
        updatedChallenge: challenge,
        errorMessage: isTimeout
          ? 'Sunucu yanıt süresi aşıldı. Kodu tekrar doğrulamayı dene.'
          : 'İnternet bağlantısı kesildi. Bağlantını kontrol edip tekrar dene.',
      };
    }
  }

  if (!challenge.saltHex || !challenge.commitmentHashHex) {
    return {
      verified: false,
      updatedChallenge: { ...challenge, lockedOut: true },
      errorMessage: 'Doğrulama oturumu geçersiz. Lütfen yeni kod isteyin.',
    };
  }

  const candidateHash = await computeSaltedEmailOtpHashLocal(
    challenge.saltHex,
    normalizedCurrentEmail,
    cleanCode
  );
  const isMatch = constantTimeHexEqual(candidateHash, challenge.commitmentHashHex);

  if (!isMatch) {
    const nextAttempts = challenge.attempts + 1;
    const isNowLocked = nextAttempts >= challenge.maxAttempts;
    const remaining = Math.max(0, challenge.maxAttempts - nextAttempts);
    return {
      verified: false,
      updatedChallenge: {
        ...challenge,
        attempts: nextAttempts,
        lockedOut: isNowLocked,
      },
      errorMessage: isNowLocked
        ? '3 hatalı deneme yapıldı. Güvenlik nedeniyle kod iptal edildi; yeni kod isteyin.'
        : `Hatalı doğrulama kodu girdiniz. Kalan deneme hakkınız: ${remaining}`,
    };
  }

  return {
    verified: true,
    verificationId: challenge.challengeId,
    updatedChallenge: {
      ...challenge,
      attempts: challenge.attempts + 1,
    },
  };
}
