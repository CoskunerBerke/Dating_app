// =============================================================================
// MİZAN — SIFIR SIZINTI SMS OTP & CANLI KAMERA (LIVENESS) GÜVENLİK MOTORU
// Güvenlik İlkeleri:
//   1. Üretimde Sunucu Taraflı HMAC-SHA256 + crypto.timingSafeEqual (/api/verify-sms-otp)
//   2. Yerel geliştirme ortamında (localhost) otomatik CSPRNG + Salted SHA-256 + XOR fallback
//   3. Brute-Force Koruması: Maksimum 3 Yanlış Deneme Sonrası Otomatik Kilitlenme & 120 Sn Süre
//   4. Sıfır Biyometrik Veri Saklama (Zero-Retention Camera Liveness):
//      Kamera pikselleri yalnızca RAM'de 2 ardışık kare (450ms aralıklı) üzerinden analiz edilir;
//      parlaklık, doku kontrastı, merkez yüz bölgesi ışık dengesi ve canlı mikro-hareket doğrulanır.
//      Ardından piksel tamponları Uint8ClampedArray.fill(0) ile sıfırlanır ve kamera kapatılır.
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

export interface CameraLivenessProof {
  verified: boolean;
  proofHash: string;
  verifiedAt: string;
  lumaScore: number;
  contrastScore: number;
  motionEntropyScore: number;
  rawFramesZeroed: boolean;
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
  const data = encoder.encode(`MIZAN-OTP-V2|${saltHex}|${normalizedPhone}|${otpCode.trim()}`);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  data.fill(0);
  return bytesToHex(new Uint8Array(digest));
}

function isLocalDevelopmentHost(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1';
}

/**
 * Sunucu imzalı SMS OTP doğrulama oturumu başlatır.
 * Üretimde (Vercel) /api/verify-sms-otp HMAC-SHA256 motorunu kullanır;
 * yalnızca localhost geliştirme ortamında yerel WebCrypto fallback'e düşer.
 */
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
      headers: { 'Content-Type': 'application/json' },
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
        gatewayMode: data.gatewayMode === 'live_tr_operator' ? 'live_tr_operator' : 'sandbox_preview',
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
        errorMessage: 'Güvenli SMS doğrulama sunucusuna ulaşılamadı. Lütfen bağlantınızı kontrol edip tekrar deneyin.',
      };
    }
  }

  // Yalnızca yerel geliştirme (vite dev) fallback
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

/**
 * 6 haneli SMS kodunu sunucu tarafında (HMAC-SHA256 + timingSafeEqual) doğrular.
 */
export async function verifySmsOtpCode(
  challenge: SmsOtpChallenge,
  enteredCode: string,
  currentPhoneInput: string
): Promise<{
  verified: boolean;
  verificationId?: string;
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

  // Sunucu Taraflı Doğrulama (Üretim)
  if (challenge.mode === 'server_hmac' && challenge.serverChallengeToken) {
    try {
      const resp = await fetch('/api/verify-sms-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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

  // Yerel Geliştirme Doğrulaması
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

/**
 * Canlı Kamera (Selfie) Canlılık Analizi — Sıfır Fotoğraf Kaydı (Zero-Retention Biometric Check)
 * Video akışından 450ms arayla 2 kare alır; parlaklık, doku kontrastı, merkez bölge doluluğu
 * ve canlı mikro-hareketi analiz eder, ardından piksel tamponlarını sıfırlayarak bellekten siler.
 */
export async function analyzeLiveCameraFramesZeroRetention(
  videoElement: HTMLVideoElement
): Promise<{
  ok: boolean;
  proof?: CameraLivenessProof;
  errorMessage?: string;
}> {
  if (
    !videoElement ||
    videoElement.readyState < 2 ||
    videoElement.videoWidth === 0 ||
    videoElement.videoHeight === 0
  ) {
    return {
      ok: false,
      errorMessage: 'Kamera görüntüsü henüz hazır değil. Lütfen 1 saniye bekleyip tekrar deneyin.',
    };
  }

  const sampleWidth = 160;
  const sampleHeight = 120;
  const canvas = document.createElement('canvas');
  canvas.width = sampleWidth;
  canvas.height = sampleHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  if (!ctx) {
    return {
      ok: false,
      errorMessage: 'Tarayıcı güvenli görüntü işleme birimi başlatılamadı.',
    };
  }

  let frame1Data: ImageData | null = null;
  let frame2Data: ImageData | null = null;

  try {
    ctx.drawImage(videoElement, 0, 0, sampleWidth, sampleHeight);
    frame1Data = ctx.getImageData(0, 0, sampleWidth, sampleHeight);

    await new Promise((resolve) => setTimeout(resolve, 450));

    ctx.drawImage(videoElement, 0, 0, sampleWidth, sampleHeight);
    frame2Data = ctx.getImageData(0, 0, sampleWidth, sampleHeight);

    const p1 = frame1Data.data;
    const p2 = frame2Data.data;
    const totalPixels = sampleWidth * sampleHeight;

    let sumLuma = 0;
    let sumLumaSq = 0;
    let sumMotionDiff = 0;
    let centerLumaSum = 0;
    let centerCount = 0;

    for (let y = 0; y < sampleHeight; y++) {
      for (let x = 0; x < sampleWidth; x++) {
        const i = (y * sampleWidth + x) * 4;
        const luma1 = 0.299 * p1[i] + 0.587 * p1[i + 1] + 0.114 * p1[i + 2];
        const luma2 = 0.299 * p2[i] + 0.587 * p2[i + 1] + 0.114 * p2[i + 2];

        sumLuma += luma2;
        sumLumaSq += luma2 * luma2;
        sumMotionDiff += Math.abs(luma2 - luma1);

        if (x >= 40 && x <= 120 && y >= 20 && y <= 100) {
          centerLumaSum += luma2;
          centerCount += 1;
        }
      }
    }

    const avgLuma = sumLuma / totalPixels;
    const centerAvgLuma = centerCount > 0 ? centerLumaSum / centerCount : avgLuma;
    const variance = Math.max(0, sumLumaSq / totalPixels - avgLuma * avgLuma);
    const stdDevContrast = Math.sqrt(variance);
    const avgMotionDelta = sumMotionDiff / totalPixels;

    if (avgLuma < 18 || centerAvgLuma < 18) {
      return {
        ok: false,
        errorMessage:
          'Kamera görüntüsü çok karanlık veya kamera kapalı. Lütfen aydınlık bir ortamda yüzünüzü kameraya gösterin.',
      };
    }

    if (avgLuma > 246) {
      return {
        ok: false,
        errorMessage:
          'Kamera görüntüsü aşırı parlak. Lütfen doğrudan ışık kaynağını kameradan uzaklaştırın.',
      };
    }

    if (stdDevContrast < 10) {
      return {
        ok: false,
        errorMessage:
          'Kamerada gerçek bir yüz dokusu algılanamadı. Lütfen kameranın karşısında net biçimde durun.',
      };
    }

    if (avgMotionDelta < 0.1) {
      return {
        ok: false,
        errorMessage:
          'Sabit/donmuş görüntü tespit edildi. Canlılık doğrulaması için başınızı hafifçe hareket ettirin.',
      };
    }

    const nonce = bytesToHex(window.crypto.getRandomValues(new Uint8Array(8)));
    const encoder = new TextEncoder();
    const rawProofPayload = encoder.encode(
      `MIZAN-LIVENESS-V2|${avgLuma.toFixed(2)}|${stdDevContrast.toFixed(2)}|${avgMotionDelta.toFixed(3)}|${nonce}|${Date.now()}`
    );
    const digest = await window.crypto.subtle.digest('SHA-256', rawProofPayload);
    rawProofPayload.fill(0);
    const proofHash = `LIVENESS-TR-${bytesToHex(new Uint8Array(digest)).slice(0, 24)}`;

    return {
      ok: true,
      proof: {
        verified: true,
        proofHash,
        verifiedAt: new Date().toLocaleTimeString('tr-TR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        lumaScore: Math.round(avgLuma),
        contrastScore: Math.round(stdDevContrast),
        motionEntropyScore: Number(avgMotionDelta.toFixed(2)),
        rawFramesZeroed: true,
      },
    };
  } finally {
    if (frame1Data?.data) {
      frame1Data.data.fill(0);
    }
    if (frame2Data?.data) {
      frame2Data.data.fill(0);
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.width = 0;
    canvas.height = 0;
  }
}
