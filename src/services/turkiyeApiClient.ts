import {
  ContactPlatformChoice,
  MatchAnalysisResult,
  UserAnswer,
  UserSelfProfile,
} from '../types/domain';

// =============================================================================
// BUDEVİR (budevir.com) — %100 TÜRKİYE SUNUCUSU CANLI API İSTEMCİSİ
// Tüm istekler same-origin (/api/*) ve X-BuDevir-Client CSRF korumasıyla gönderilir.
// Hiçbir veri localStorage/sessionStorage veya yurt dışı sunuculara yazılmaz.
// =============================================================================

const CLIENT_SECURITY_HEADERS = {
  'X-BuDevir-Client': 'web-v1',
};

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
  if (!profile.emailVerificationProof) {
    return { synced: false };
  }

  try {
    const resp = await fetch('/api/register', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...CLIENT_SECURITY_HEADERS,
      },
      body: JSON.stringify({
        emailVerificationProof: profile.emailVerificationProof,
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
        bio: profile.bio,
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

export async function updateProfileOnTurkiyeServer(
  sessionToken: string | undefined,
  profile: UserSelfProfile
): Promise<{ ok: boolean; errorMessage?: string }> {
  if (!sessionToken) return { ok: true };
  try {
    const resp = await fetch('/api/profile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
        ...CLIENT_SECURITY_HEADERS,
      },
      body: JSON.stringify({
        firstName: profile.firstName,
        lastName: profile.lastName,
        phoneNumber: profile.phoneNumber,
        birthDate: profile.birthDate,
        hometown: profile.hometown,
        city: profile.city,
        gender: profile.gender,
        heightCm: profile.heightCm,
        bodyType: profile.bodyType,
        instagramHandle: profile.instagramHandle,
        characterTraits: profile.characterTraits,
        interests: profile.interests,
        bio: profile.bio,
        preferredContactPlatform: profile.preferredContactPlatform,
      }),
    });

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { ok: false, errorMessage: 'Profil güncellemesi doğrulanamadı.' };
    }
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      return { ok: false, errorMessage: data?.error || 'Profil güncellenemedi.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, errorMessage: 'Sunucuya bağlanılamadı.' };
  }
}

export interface LiveLoginResult {
  ok: boolean;
  notRegistered?: boolean;
  offlineFallback?: boolean;
  sessionToken?: string;
  profile?: Partial<UserSelfProfile>;
  answers?: Record<string, UserAnswer>;
  errorMessage?: string;
}

export async function loginOnTurkiyeServer(
  email: string,
  emailVerificationProof: string
): Promise<LiveLoginResult> {
  try {
    const resp = await fetch('/api/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...CLIENT_SECURITY_HEADERS,
      },
      body: JSON.stringify({
        email,
        emailVerificationProof,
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
    };
  } catch {
    return {
      ok: false,
      offlineFallback: true,
      errorMessage: 'Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edin.',
    };
  }
}

export async function logoutOnTurkiyeServer(
  sessionToken: string | undefined
): Promise<void> {
  if (!sessionToken) return;
  try {
    await fetch('/api/logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
        ...CLIENT_SECURITY_HEADERS,
      },
      body: JSON.stringify({}),
    });
  } catch {
    // Sessiz çıkış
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
        ...CLIENT_SECURITY_HEADERS,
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

export async function fetchLiveMatchesFromTurkiyeServer(
  sessionToken: string | undefined
): Promise<{
  ok: boolean;
  matches: MatchAnalysisResult[];
  errorMessage?: string;
}> {
  if (!sessionToken) {
    return { ok: false, matches: [] };
  }
  try {
    const resp = await fetch('/api/matches', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${sessionToken}`,
        ...CLIENT_SECURITY_HEADERS,
      },
    });

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { ok: false, matches: [] };
    }

    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      return {
        ok: false,
        matches: [],
        errorMessage: data?.error || 'Aday listesi alınamadı.',
      };
    }

    return {
      ok: true,
      matches: Array.isArray(data.matches) ? data.matches : [],
    };
  } catch {
    return {
      ok: false,
      matches: [],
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
  preferNotToSayTopics?: string[];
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
        ...CLIENT_SECURITY_HEADERS,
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
      preferNotToSayTopics: Array.isArray(data.preferNotToSayTopics)
        ? data.preferNotToSayTopics
        : undefined,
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
        ...CLIENT_SECURITY_HEADERS,
      },
    });
    return resp.ok;
  } catch {
    return false;
  }
}
