import {
  CandidateProfile,
  ContactPlatformChoice,
  CriminalRecordAnalysis,
  UserAnswer,
  UserSelfProfile,
} from '../types/domain';

// =============================================================================
// BUDEVİR (budevir.com) — %100 TÜRKİYE SUNUCUSU CANLI API İSTEMCİSİ
// Tüm istekler same-origin (/api/*) üzerinden İstanbul'daki Nginx TLS 1.3 -> Node API'ye gider.
// Hiçbir veri localStorage/sessionStorage veya yurt dışı sunuculara yazılmaz.
// =============================================================================

export async function registerUserOnTurkiyeServer(
  profile: UserSelfProfile,
  kvkkAccepted: boolean
): Promise<{
  synced: boolean;
  aliasCode?: string;
  consentCode?: string;
  sessionToken?: string;
  alreadyRegistered?: boolean;
  errorMessage?: string;
}> {
  if (!profile.smsVerificationProof) {
    return { synced: false };
  }

  try {
    const resp = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        smsVerificationProof: profile.smsVerificationProof,
        kvkkAccepted,
        firstName: profile.firstName,
        lastName: profile.lastName,
        phoneNumber: profile.phoneNumber,
        email: profile.email,
        birthDate: profile.birthDate,
        hometown: profile.hometown,
        city: profile.city,
        gender: profile.gender,
        age: profile.age,
        heightCm: profile.heightCm,
        bodyType: profile.bodyType,
        instagramHandle: profile.instagramHandle,
        characterTraits: profile.characterTraits,
        interests: profile.interests,
        preferredContactPlatform: profile.preferredContactPlatform,
      }),
    });

    if (resp.status === 404) {
      return { synced: false };
    }

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { synced: false };
    }

    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      return {
        synced: false,
        alreadyRegistered: Boolean(data?.alreadyRegistered),
        errorMessage: data?.error || 'Kayıt sunucuda doğrulanamadı.',
      };
    }

    return {
      synced: true,
      aliasCode: data.aliasCode,
      consentCode: data.consentCode,
      sessionToken: data.sessionToken,
    };
  } catch {
    return { synced: false };
  }
}

export interface LiveLoginResult {
  ok: boolean;
  notRegistered?: boolean;
  offlineFallback?: boolean;
  sessionToken?: string;
  profile?: Partial<UserSelfProfile>;
  answers?: Record<string, UserAnswer>;
  criminalRecord?: {
    uploaded: boolean;
    status: CriminalRecordAnalysis['status'];
    maskedBarcode?: string;
    verificationHash?: string;
    adliSicilKaydiYoktur: boolean;
    arsivKaydiYoktur: boolean;
    hasActiveOrArchiveRecord: boolean;
    profileAutoStamp: string;
    rawPdfPurged: boolean;
  } | null;
  errorMessage?: string;
}

export async function loginOnTurkiyeServer(
  phoneNumber: string,
  smsVerificationProof: string
): Promise<LiveLoginResult> {
  try {
    const resp = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phoneNumber,
        smsVerificationProof,
      }),
    });

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        offlineFallback: true,
        errorMessage: 'Giriş servisine şu an ulaşılamıyor. Lütfen tekrar deneyin.',
      };
    }

    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      return {
        ok: false,
        notRegistered: Boolean(data?.notRegistered),
        errorMessage: data?.error || 'Giriş yapılamadı.',
      };
    }

    return {
      ok: true,
      sessionToken: data.sessionToken,
      profile: data.profile,
      answers: data.answers || {},
      criminalRecord: data.criminalRecord || null,
    };
  } catch {
    return {
      ok: false,
      offlineFallback: true,
      errorMessage: 'Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edin.',
    };
  }
}

export async function saveAnswersOnTurkiyeServer(
  sessionToken: string | undefined,
  answers: Record<string, UserAnswer>
): Promise<boolean> {
  if (!sessionToken) return false;
  try {
    const resp = await fetch('/api/answers', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({
        answers: Object.values(answers),
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function saveCriminalStatusOnTurkiyeServer(
  sessionToken: string | undefined,
  analysis: CriminalRecordAnalysis
): Promise<boolean> {
  if (!sessionToken) return false;
  try {
    // KRİTİK KVKK KURALI: Ham PDF ve T.C. Kimlik No sunucuya ASLA gönderilmez!
    const resp = await fetch('/api/criminal-status', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({
        uploaded: analysis.uploaded,
        verificationStatus: analysis.status,
        barcodeMasked: analysis.maskedBarcode || null,
        documentHashSha256: analysis.verificationHash || null,
        adliSicilKaydiYoktur: analysis.adliSicilKaydiYoktur,
        arsivKaydiYoktur: analysis.arsivKaydiYoktur,
        hasActiveOrArchiveRecord: analysis.hasActiveOrArchiveRecord,
        profileAutoStamp: analysis.profileAutoStamp,
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function fetchLiveMatchesFromTurkiyeServer(
  sessionToken: string | undefined
): Promise<{
  ok: boolean;
  candidates: CandidateProfile[];
  errorMessage?: string;
}> {
  if (!sessionToken) {
    return { ok: false, candidates: [] };
  }
  try {
    const resp = await fetch('/api/matches', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${sessionToken}`,
      },
    });

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { ok: false, candidates: [] };
    }

    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      return {
        ok: false,
        candidates: [],
        errorMessage: data?.error || 'Aday listesi alınamadı.',
      };
    }

    return {
      ok: true,
      candidates: Array.isArray(data.candidates) ? data.candidates : [],
    };
  } catch {
    return {
      ok: false,
      candidates: [],
      errorMessage: 'Sunucuya bağlanılamadı.',
    };
  }
}

export async function sendMatchActionToTurkiyeServer(
  sessionToken: string | undefined,
  targetAliasCode: string,
  action: 'interested' | 'passed' | 'blocked',
  compatibilityScore: number
): Promise<{
  ok: boolean;
  status?: 'requested' | 'mutual_unlocked' | 'passed' | 'blocked';
  unlockedContact?: { platform: ContactPlatformChoice; value: string };
  errorMessage?: string;
}> {
  if (!sessionToken) {
    return { ok: false, errorMessage: 'Oturum bulunamadı.' };
  }
  try {
    const resp = await fetch('/api/match-action', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({
        targetAliasCode,
        action,
        compatibilityScore,
      }),
    });

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { ok: false, errorMessage: 'İşlem sunucuda doğrulanamadı.' };
    }

    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      return {
        ok: false,
        errorMessage: data?.error || 'Eşleşme işlemi kaydedilemedi.',
      };
    }

    return {
      ok: true,
      status: data.status,
      unlockedContact: data.unlockedContact,
    };
  } catch {
    return { ok: false, errorMessage: 'Sunucuya bağlanılamadı.' };
  }
}

export async function eraseAccountOnTurkiyeServer(
  sessionToken: string | undefined
): Promise<boolean> {
  if (!sessionToken) return false;
  try {
    const resp = await fetch('/api/account', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${sessionToken}`,
      },
    });
    return resp.ok;
  } catch {
    return false;
  }
}
