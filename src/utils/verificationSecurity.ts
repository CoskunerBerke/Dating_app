// =============================================================================
// BUDEVİR (budevir.com) — SIFIR SIZINTI SMS OTP GÜVENLİK MOTORU
// Güvenlik İlkeleri:
//   1. Üretimde Sunucu Taraflı HMAC-SHA256 + crypto.timingSafeEqual (/api/verify-sms-otp)
//   2. Yerel geliştirme ortamında (localhost) otomatik CSPRNG + Salted SHA-256 + XOR fallback
//   3. Brute-Force Koruması: Maksimum 3 Yanlış Deneme Sonrası Otomatik Kilitlenme & 120 Sn Süre
// =============================================================================

export interface SmsOtpChallenge {
  challengeId: string;
  normalizedPhone: string;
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

export function normalizeTurkishMobileDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('5')) {
    return '0' + digits;
  }
  if (digits.length === 12 && digits.startsWith('905')) {
    return '0' + digits.slice(2);
  }
  return digits;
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

async function computeSaltedOtpHashLocal(
  saltHex: string,
  normalizedPhone: string,
  otpCode: string
): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(`BUDEVIR-OTP-V2|${saltHex}|${normalizedPhone}|${otpCode.trim()}`);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  data.fill(0);
  return bytesToHex(new Uint8Array(digest));
}

function isLocalDevelopmentHost(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1';
}

export async function issueSecureSmsOtpChallenge(phoneNumber: string): Promise<{
  ok: boolean;
  challenge?: SmsOtpChallenge;
  sandboxPreviewCode?: string;
  gatewayMode?: 'live_tr_operator' | 'sandbox_preview' | 'local_dev';
  errorMessage?: string;
}> {
  const normalizedPhone = normalizeTurkishMobileDigits(phoneNumber);

  try {
    const resp = await fetch('/api/verify-sms-otp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-BuDevir-Client': 'web-v1',
      },
      body: JSON.stringify({
        action: 'send',
        phoneNumber: normalizedPhone,
      }),
    });

    const contentType = resp.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        return {
          ok: false,
          errorMessage: data?.error || 'SMS kodu gönderilemedi. Lütfen tekrar deneyin.',
        };
      }
      const now = Date.now();
      return {
        ok: true,
        gatewayMode:
          data.gatewayMode === 'live_tr_operator' ? 'live_tr_operator' : 'sandbox_preview',
        sandboxPreviewCode: data.sandboxPreviewCode,
        challenge: {
          challengeId: String(data.challengeId),
          normalizedPhone,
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
  } catch {
    if (!isLocalDevelopmentHost()) {
      return {
        ok: false,
        errorMessage:
          'Güvenli SMS doğrulama sunucusuna ulaşılamadı. Lütfen bağlantınızı kontrol edip tekrar deneyin.',
      };
    }
  }

  if (!isLocalDevelopmentHost()) {
    return {
      ok: false,
      errorMessage: 'SMS doğrulama servisi şu an yanıt vermiyor. Lütfen birkaç saniye sonra tekrar deneyin.',
    };
  }

  const saltBytes = window.crypto.getRandomValues(new Uint8Array(16));
  const idBytes = window.crypto.getRandomValues(new Uint8Array(5));
  const saltHex = bytesToHex(saltBytes);
  const challengeId = `SMS-TR-${bytesToHex(idBytes)}`;

  const otpCode = generateSecureSixDigitOtpLocal();
  const commitmentHashHex = await computeSaltedOtpHashLocal(
    saltHex,
    normalizedPhone,
    otpCode
  );

  const now = Date.now();
  return {
    ok: true,
    gatewayMode: 'local_dev',
    sandboxPreviewCode: otpCode,
    challenge: {
      challengeId,
      normalizedPhone,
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

export async function verifySmsOtpCode(
  challenge: SmsOtpChallenge,
  enteredCode: string,
  currentPhoneInput: string
): Promise<{
  verified: boolean;
  verificationId?: string;
  verificationProof?: string;
  updatedChallenge: SmsOtpChallenge;
  errorMessage?: string;
}> {
  const cleanCode = enteredCode.replace(/\D/g, '').slice(0, 6);
  const normalizedCurrentPhone = normalizeTurkishMobileDigits(currentPhoneInput);

  if (challenge.lockedOut || challenge.attempts >= challenge.maxAttempts) {
    return {
      verified: false,
      updatedChallenge: { ...challenge, lockedOut: true },
      errorMessage:
        '3 kez hatalı kod girildiği için güvenlik kilidi devreye girdi. Lütfen yeni SMS kodu isteyin.',
    };
  }

  if (Date.now() > challenge.expiresAtMs) {
    return {
      verified: false,
      updatedChallenge: { ...challenge, lockedOut: true },
      errorMessage: 'SMS doğrulama kodunun süresi (120 sn) doldu. Lütfen yeni kod isteyin.',
    };
  }

  if (normalizedCurrentPhone !== challenge.normalizedPhone) {
    return {
      verified: false,
      updatedChallenge: { ...challenge, lockedOut: true },
      errorMessage:
        'Telefon numarası değiştirildiği için mevcut kod geçersiz kılındı. Lütfen yeni kod isteyin.',
    };
  }

  if (cleanCode.length !== 6) {
    return {
      verified: false,
      updatedChallenge: challenge,
      errorMessage: 'Lütfen 6 haneli SMS doğrulama kodunu eksiksiz girin.',
    };
  }

  if (challenge.mode === 'server_hmac' && challenge.serverChallengeToken) {
    try {
      const resp = await fetch('/api/verify-sms-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-BuDevir-Client': 'web-v1',
        },
        body: JSON.stringify({
          action: 'verify',
          phoneNumber: normalizedCurrentPhone,
          challengeToken: challenge.serverChallengeToken,
          code: cleanCode,
        }),
      });
      const data = await resp.json();
      if (resp.ok && data.ok && data.verified) {
        return {
          verified: true,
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

      const nextAttempts = challenge.attempts + 1;
      const locked = Boolean(data.lockedOut) || nextAttempts >= challenge.maxAttempts;
      return {
        verified: false,
        updatedChallenge: {
          ...challenge,
          attempts: nextAttempts,
          lockedOut: locked,
        },
        errorMessage: data?.error || 'SMS kodu doğrulanamadı.',
      };
    } catch {
      return {
        verified: false,
        updatedChallenge: challenge,
        errorMessage: 'Doğrulama sunucusuna bağlanılamadı. Lütfen tekrar deneyin.',
      };
    }
  }

  if (!challenge.saltHex || !challenge.commitmentHashHex) {
    return {
      verified: false,
      updatedChallenge: { ...challenge, lockedOut: true },
      errorMessage: 'Doğrulama oturumu geçersiz. Lütfen yeni SMS kodu isteyin.',
    };
  }

  const candidateHash = await computeSaltedOtpHashLocal(
    challenge.saltHex,
    normalizedCurrentPhone,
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
        : `Hatalı SMS kodu girdiniz. Kalan deneme hakkınız: ${remaining}`,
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
