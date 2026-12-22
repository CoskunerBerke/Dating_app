import type {
  ContactPlatformChoice,
  MatchActionType,
  MatchAnalysisResult,
  UserAnswer,
  UserSelfProfile,
} from '../types/domain';
import { QUESTIONS, isSingleQuestionValid } from '../data/questionsData';

// =============================================================================
// BUDEVİR (budevir.com) — %100 TÜRKİYE SUNUCUSU CANLI API İSTEMCİSİ
// Tüm istekler same-origin (/api/*), zaman aşımı (AbortController) ve
// X-BuDevir-Client CSRF korumasıyla gönderilir.
// Hiçbir veri localStorage/sessionStorage veya yurt dışı sunuculara yazılmaz.
// =============================================================================

const CLIENT_SECURITY_HEADERS = {
  'X-BuDevir-Client': 'web-v1',
};

function buildSessionHeaders(expectedAliasCode?: string): Record<string, string> {
  const cleanAlias = typeof expectedAliasCode === 'string' ? expectedAliasCode.trim() : '';
  return cleanAlias
    ? { ...CLIENT_SECURITY_HEADERS, 'X-BuDevir-Alias': cleanAlias }
    : { ...CLIENT_SECURITY_HEADERS };
}

function isSessionMismatchResponse(status: number, data: unknown): boolean {
  if (status !== 409 || !data || typeof data !== 'object') return false;
  const record = data as Record<string, unknown>;
  return record.sessionMismatch === true || record.code === 'session_account_mismatch';
}

function isLocalDevelopmentHost(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1';
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 14_000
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

function formatNonJsonHttpError(status: number, fallback: string): string {
  if (status === 429) {
    return 'Çok fazla istek gönderildi. Lütfen kısa bir süre bekleyip tekrar dene.';
  }
  return fallback;
}

function formatNetworkError(err: unknown, fallback: string): string {
  if (isBrowserOffline()) {
    return 'İnternet bağlantısı kesildi. Bağlantın geri geldiğinde tekrar dene.';
  }
  if (err instanceof DOMException && err.name === 'AbortError') {
    return 'Sunucu yanıt süresi aşıldı. İnternet bağlantını kontrol edip tekrar dene.';
  }
  return fallback;
}

export async function registerUserOnTurkiyeServer(
  profile: UserSelfProfile,
  kvkkAccepted: boolean
): Promise<{
  synced: boolean;
  aliasCode?: string;
  consentCode?: string;
  consentTimestamp?: string;
  authenticated?: boolean;
  alreadyRegistered?: boolean;
  proofExpired?: boolean;
  errorMessage?: string;
}> {
  if (!profile.emailVerificationProof) {
    if (isLocalDevelopmentHost()) {
      return { synced: false };
    }
    return {
      synced: false,
      proofExpired: true,
      errorMessage: 'E-posta doğrulaması eksik veya süresi doldu. Lütfen yeni doğrulama kodu iste.',
    };
  }

  if (profile.gender !== 'erkek' && profile.gender !== 'kadin') {
    return {
      synced: false,
      errorMessage: 'Kayıt için cinsiyet seçimi zorunludur.',
    };
  }

  if (isBrowserOffline()) {
    return {
      synced: false,
      errorMessage: 'İnternet bağlantısı yok. Bağlantın geri geldiğinde kaydı tekrar tamamlayabilirsin.',
    };
  }

  try {
    const resp = await fetchWithTimeout('/api/register', {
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

    if (resp.status === 404 && isLocalDevelopmentHost()) {
      return { synced: false };
    }

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      if (isLocalDevelopmentHost() && resp.status !== 429) return { synced: false };
      return {
        synced: false,
        errorMessage: formatNonJsonHttpError(
          resp.status,
          'Sunucu geçici olarak yanıt vermedi. Lütfen birkaç saniye sonra tekrar dene.'
        ),
      };
    }

    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      return {
        synced: false,
        alreadyRegistered: Boolean(data?.alreadyRegistered),
        proofExpired: resp.status === 401,
        errorMessage: data?.error || 'Kayıt sunucuda doğrulanamadı.',
      };
    }

    return {
      synced: true,
      aliasCode: data.aliasCode,
      consentCode: data.consentCode,
      consentTimestamp:
        typeof data.consentTimestamp === 'string'
          ? data.consentTimestamp
          : undefined,
      authenticated: Boolean(data.authenticated ?? true),
    };
  } catch (err) {
    if (isLocalDevelopmentHost()) {
      return { synced: false };
    }
    return {
      synced: false,
      errorMessage: formatNetworkError(
        err,
        'Sunucuya bağlanılamadı. Kaydın gönderilemedi; lütfen tekrar dene.'
      ),
    };
  }
}

export async function updateProfileOnTurkiyeServer(
  isAuthenticated: boolean | undefined,
  profile: UserSelfProfile,
  expectedAliasCode?: string
): Promise<{
  ok: boolean;
  sessionExpired?: boolean;
  sessionMismatch?: boolean;
  errorMessage?: string;
}> {
  if (!isAuthenticated) return { ok: true };
  if (isBrowserOffline()) {
    return {
      ok: false,
      errorMessage: 'İnternet bağlantısı yok. Değişiklikleri kaydetmek için bağlantını kontrol et.',
    };
  }
  try {
    const resp = await fetchWithTimeout('/api/profile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildSessionHeaders(expectedAliasCode || profile.aliasCode),
      },
      body: JSON.stringify({
        firstName: profile.firstName,
        lastName: profile.lastName,
        phoneNumber: profile.phoneNumber,
        birthDate: profile.birthDate,
        hometown: profile.hometown,
        city: profile.city,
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
      return {
        ok: false,
        sessionExpired: resp.status === 401,
        errorMessage: formatNonJsonHttpError(
          resp.status,
          'Profil güncellemesi doğrulanamadı. Lütfen tekrar dene.'
        ),
      };
    }
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      return {
        ok: false,
        sessionExpired: resp.status === 401,
        sessionMismatch: isSessionMismatchResponse(resp.status, data),
        errorMessage: data?.error || 'Profil güncellenemedi.',
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      errorMessage: formatNetworkError(err, 'Sunucuya bağlanılamadı. Lütfen tekrar dene.'),
    };
  }
}

export interface LiveLoginResult {
  ok: boolean;
  authenticated?: boolean;
  consentCode?: string;
  consentTimestamp?: string;
  notRegistered?: boolean;
  proofExpired?: boolean;
  offlineFallback?: boolean;
  networkError?: boolean;
  retryable?: boolean;
  profile?: Partial<UserSelfProfile>;
  answers?: Record<string, UserAnswer>;
  errorMessage?: string;
}

export async function loginOnTurkiyeServer(
  email: string,
  emailVerificationProof: string
): Promise<LiveLoginResult> {
  if (isBrowserOffline()) {
    return {
      ok: false,
      offlineFallback: true,
      networkError: true,
      retryable: true,
      errorMessage: 'İnternet bağlantısı yok. Bağlantın geri geldiğinde tekrar dene.',
    };
  }

  try {
    const resp = await fetchWithTimeout('/api/login', {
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
        offlineFallback: resp.status !== 429,
        networkError: true,
        retryable: true,
        errorMessage: formatNonJsonHttpError(
          resp.status,
          'Giriş servisine şu an ulaşılamıyor. Lütfen tekrar deneyin.'
        ),
      };
    }

    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      const notRegistered = Boolean(data?.notRegistered);
      const proofExpired = resp.status === 401;
      const retryable = !notRegistered && !proofExpired && (resp.status >= 500 || resp.status === 429 || resp.status === 408);
      return {
        ok: false,
        notRegistered,
        proofExpired,
        retryable,
        networkError: resp.status >= 500,
        errorMessage: data?.error || 'Giriş yapılamadı.',
      };
    }

    return {
      ok: true,
      authenticated: Boolean(data.authenticated ?? true),
      consentCode: typeof data.consentCode === 'string' ? data.consentCode : undefined,
      consentTimestamp: typeof data.consentTimestamp === 'string' ? data.consentTimestamp : undefined,
      profile: data.profile,
      answers: data.answers || {},
    };
  } catch (err) {
    return {
      ok: false,
      offlineFallback: true,
      networkError: true,
      retryable: true,
      errorMessage: formatNetworkError(
        err,
        'Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edin.'
      ),
    };
  }
}

export async function restoreSessionFromTurkiyeServer(): Promise<LiveLoginResult> {
  if (isBrowserOffline()) {
    return {
      ok: false,
      offlineFallback: true,
      networkError: true,
      errorMessage: 'İnternet bağlantısı yok. Oturum durumu doğrulanamadı.',
    };
  }
  try {
    const resp = await fetchWithTimeout(
      '/api/me',
      {
        method: 'GET',
        headers: {
          ...CLIENT_SECURITY_HEADERS,
        },
      },
      6_000
    );
    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      if (isLocalDevelopmentHost()) {
        return { ok: false };
      }
      if (resp.status === 401 || resp.status === 403) {
        return { ok: false };
      }
      return {
        ok: false,
        networkError: true,
        errorMessage: formatNonJsonHttpError(
          resp.status,
          'Sunucu geçici olarak yanıt vermedi. Oturumunu tekrar kontrol edebilirsin.'
        ),
      };
    }
    const data = await resp.json();
    if (resp.status === 401 || data?.authenticated === false) {
      return { ok: false };
    }
    if (!resp.ok || !data.ok) {
      return {
        ok: false,
        networkError: resp.status >= 500 || resp.status === 429 || resp.status === 408,
        errorMessage: data?.error || 'Oturum durumu geçici olarak kontrol edilemedi.',
      };
    }
    if (!data.authenticated) {
      return { ok: false };
    }
    return {
      ok: true,
      authenticated: true,
      consentCode: typeof data.consentCode === 'string' ? data.consentCode : undefined,
      consentTimestamp: typeof data.consentTimestamp === 'string' ? data.consentTimestamp : undefined,
      profile: data.profile,
      answers: data.answers || {},
    };
  } catch (err) {
    if (isLocalDevelopmentHost()) {
      return { ok: false };
    }
    return {
      ok: false,
      networkError: true,
      errorMessage: formatNetworkError(
        err,
        'Sunucuya ulaşılamadığı için mevcut oturum kontrol edilemedi.'
      ),
    };
  }
}

export async function logoutOnTurkiyeServer(
  isAuthenticated: boolean | undefined,
  expectedAliasCode?: string
): Promise<{ ok: boolean; sessionMismatch?: boolean; errorMessage?: string }> {
  if (!isAuthenticated) return { ok: true };
  if (isBrowserOffline()) {
    return {
      ok: false,
      errorMessage:
        'İnternet bağlantısı yok. Çıkış işlemi sunucuda tamamlanmadan güvenli oturum çerezi kapatılamaz; bağlantın gelince tekrar dene.',
    };
  }
  try {
    const resp = await fetchWithTimeout(
      '/api/logout',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildSessionHeaders(expectedAliasCode),
        },
        body: JSON.stringify({}),
      },
      8_000
    );
    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        errorMessage: formatNonJsonHttpError(
          resp.status,
          'Çıkış isteği sunucuda doğrulanamadı. Lütfen tekrar dene.'
        ),
      };
    }
    const data = await resp.json();
    if (!resp.ok || !data.ok || !data.loggedOut) {
      return {
        ok: false,
        sessionMismatch: isSessionMismatchResponse(resp.status, data),
        errorMessage: data?.error || 'Oturum kapatılamadı. Lütfen tekrar dene.',
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      errorMessage: formatNetworkError(
        err,
        'Sunucuya ulaşılamadığı için oturum güvenli şekilde kapatılamadı. Lütfen tekrar dene.'
      ),
    };
  }
}

export interface SaveAnswersResult {
  ok: boolean;
  sessionExpired?: boolean;
  sessionMismatch?: boolean;
  hasIncompleteAnswers?: boolean;
  sentCount?: number;
  errorMessage?: string;
}

export async function saveAnswersOnTurkiyeServer(
  isAuthenticated: boolean | undefined,
  answers: Record<string, UserAnswer>,
  expectedAliasCode?: string
): Promise<SaveAnswersResult> {
  if (!isAuthenticated) return { ok: true, hasIncompleteAnswers: false, sentCount: 0 };
  if (isBrowserOffline()) {
    return {
      ok: false,
      errorMessage: 'İnternet bağlantısı yok. Cevapların kaydedilemedi; bağlantın gelince tekrar dene.',
    };
  }
  const touchedCount = QUESTIONS.filter((q) => {
    const a = answers[q.id];
    if (!a) return false;
    return Boolean(
      a.selectedOptionId ||
        a.customOtherText?.trim() ||
        (a.excludedRedIds && a.excludedRedIds.length > 0) ||
        Object.keys(a.followUpSingleAnswers || {}).length > 0 ||
        Object.keys(a.followUpCustomTexts || {}).length > 0
    );
  }).length;
  const answersList = QUESTIONS.map((q) => {
    const a = answers[q.id];
    return a && isSingleQuestionValid(q, a) ? a : null;
  }).filter((a): a is UserAnswer => a !== null);
  const hasIncompleteAnswers = answersList.length < touchedCount;
  if (answersList.length === 0) {
    return { ok: true, sentCount: 0, hasIncompleteAnswers };
  }

  try {
    const resp = await fetchWithTimeout('/api/answers', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildSessionHeaders(expectedAliasCode),
      },
      body: JSON.stringify({
        answers: answersList,
      }),
    });

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        sessionExpired: resp.status === 401,
        errorMessage: formatNonJsonHttpError(
          resp.status,
          'Cevaplar sunucuda doğrulanamadı. Lütfen birkaç saniye sonra tekrar dene.'
        ),
      };
    }
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      return {
        ok: false,
        sessionExpired: resp.status === 401,
        sessionMismatch: isSessionMismatchResponse(resp.status, data),
        errorMessage: data?.error || 'Cevaplar kaydedilemedi.',
      };
    }
    const serverSavedCount =
      typeof data.savedCount === 'number' ? data.savedCount : answersList.length;
    if (serverSavedCount < answersList.length) {
      return {
        ok: false,
        sentCount: serverSavedCount,
        hasIncompleteAnswers: true,
        errorMessage:
          'Yanıtlarının bir kısmı sunucuda doğrulanamadı. Lütfen yanıtlarını kontrol edip tekrar dene.',
      };
    }
    return {
      ok: true,
      sentCount: serverSavedCount,
      hasIncompleteAnswers,
    };
  } catch (err) {
    return {
      ok: false,
      errorMessage: formatNetworkError(
        err,
        'Bağlantı sorunu nedeniyle cevapların kaydedilemedi. Lütfen tekrar dene.'
      ),
    };
  }
}

export async function updateMatchNotificationPreferenceOnTurkiyeServer(
  isAuthenticated: boolean | undefined,
  enabled: boolean,
  expectedAliasCode?: string
): Promise<{
  ok: boolean;
  notifyOnMatchEmail?: boolean;
  sessionExpired?: boolean;
  sessionMismatch?: boolean;
  errorMessage?: string;
}> {
  if (!isAuthenticated) {
    return {
      ok: false,
      errorMessage: 'Bildirim tercihini kaydetmek için oturumunun açık olması gerekiyor.',
    };
  }
  if (isBrowserOffline()) {
    return {
      ok: false,
      errorMessage: 'İnternet bağlantısı yok. Bildirim tercihin kaydedilemedi.',
    };
  }
  try {
    const resp = await fetchWithTimeout('/api/match-notifications', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildSessionHeaders(expectedAliasCode),
      },
      body: JSON.stringify({ enabled }),
    });
    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        sessionExpired: resp.status === 401,
        errorMessage: formatNonJsonHttpError(
          resp.status,
          'Bildirim tercihin şu an kaydedilemedi. Lütfen tekrar dene.'
        ),
      };
    }
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      return {
        ok: false,
        sessionExpired: resp.status === 401,
        sessionMismatch: isSessionMismatchResponse(resp.status, data),
        errorMessage: data?.error || 'Bildirim tercihin güncellenemedi.',
      };
    }
    return {
      ok: true,
      notifyOnMatchEmail: Boolean(data.notifyOnMatchEmail),
    };
  } catch (err) {
    return {
      ok: false,
      errorMessage: formatNetworkError(
        err,
        'Bağlantı sorunu nedeniyle bildirim tercihin kaydedilemedi.'
      ),
    };
  }
}

export async function fetchLiveMatchesFromTurkiyeServer(
  isAuthenticated: boolean | undefined,
  expectedAliasCode?: string
): Promise<{
  ok: boolean;
  sessionExpired?: boolean;
  sessionMismatch?: boolean;
  matches: MatchAnalysisResult[];
  errorMessage?: string;
}> {
  if (!isAuthenticated) {
    return { ok: false, matches: [] };
  }
  if (isBrowserOffline()) {
    return {
      ok: false,
      matches: [],
      errorMessage: 'İnternet bağlantısı yok. Aday listesi yüklenemedi.',
    };
  }
  try {
    const resp = await fetchWithTimeout('/api/matches', {
      method: 'GET',
      headers: {
        ...buildSessionHeaders(expectedAliasCode),
      },
    });

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        sessionExpired: resp.status === 401,
        matches: [],
        errorMessage: formatNonJsonHttpError(
          resp.status,
          'Aday servisi geçici olarak yanıt vermedi. Lütfen yenile.'
        ),
      };
    }

    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      return {
        ok: false,
        sessionExpired: resp.status === 401,
        sessionMismatch: isSessionMismatchResponse(resp.status, data),
        matches: [],
        errorMessage: data?.error || 'Aday listesi alınamadı.',
      };
    }

    return {
      ok: true,
      matches: Array.isArray(data.matches) ? data.matches : [],
    };
  } catch (err) {
    return {
      ok: false,
      matches: [],
      errorMessage: formatNetworkError(err, 'Sunucuya bağlanılamadı. Lütfen tekrar dene.'),
    };
  }
}

export async function sendMatchActionToTurkiyeServer(
  isAuthenticated: boolean | undefined,
  targetAliasCode: string,
  action: MatchActionType,
  compatibilityScore: number,
  expectedAliasCode?: string
): Promise<{
  ok: boolean;
  sessionExpired?: boolean;
  sessionMismatch?: boolean;
  alreadyMutual?: boolean;
  alreadyPassed?: boolean;
  status?: 'requested' | 'mutual_unlocked' | 'passed' | 'blocked' | 'withdrawn';
  unlockedContact?: { platform: ContactPlatformChoice; value: string };
  preferNotToSayTopics?: string[];
  errorMessage?: string;
}> {
  if (!isAuthenticated) {
    return { ok: false, errorMessage: 'Oturum bulunamadı.' };
  }
  if (isBrowserOffline()) {
    return {
      ok: false,
      errorMessage: 'İnternet bağlantısı yok. İşlem gönderilemedi.',
    };
  }
  try {
    const resp = await fetchWithTimeout('/api/match-action', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildSessionHeaders(expectedAliasCode),
      },
      body: JSON.stringify({
        targetAliasCode,
        action,
        compatibilityScore,
      }),
    });

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        sessionExpired: resp.status === 401,
        errorMessage: formatNonJsonHttpError(
          resp.status,
          'İşlem sunucuda doğrulanamadı. Lütfen tekrar dene.'
        ),
      };
    }

    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      const sessionMismatch = isSessionMismatchResponse(resp.status, data);
      const alreadyMutual =
        !sessionMismatch &&
        resp.status === 409 &&
        (data?.code === 'already_mutual' ||
          data?.error === 'already_mutual' ||
          String(data?.error || '').toLowerCase().includes('karşılıklı'));
      const alreadyPassed =
        !sessionMismatch &&
        resp.status === 409 &&
        data?.code === 'already_passed';
      return {
        ok: false,
        sessionExpired: resp.status === 401,
        sessionMismatch,
        alreadyMutual,
        alreadyPassed,
        errorMessage: alreadyMutual
          ? 'Bu sırada karşılıklı eşleştiniz; istek geri çekilemez.'
          : data?.error || 'Eşleşme işlemi kaydedilemedi.',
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
  } catch (err) {
    return {
      ok: false,
      errorMessage: formatNetworkError(err, 'Sunucuya bağlanılamadı. Lütfen tekrar dene.'),
    };
  }
}

export async function eraseAccountOnTurkiyeServer(
  isAuthenticated: boolean | undefined,
  expectedAliasCode?: string
): Promise<{
  ok: boolean;
  sessionExpired?: boolean;
  sessionMismatch?: boolean;
  errorMessage?: string;
}> {
  if (!isAuthenticated) return { ok: true };
  if (isBrowserOffline()) {
    return {
      ok: false,
      errorMessage: 'İnternet bağlantısı olmadan kalıcı silme işlemi sunucuya iletilemez.',
    };
  }
  try {
    const resp = await fetchWithTimeout('/api/account', {
      method: 'DELETE',
      headers: {
        ...buildSessionHeaders(expectedAliasCode),
      },
    });
    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        sessionExpired: resp.status === 401,
        errorMessage: formatNonJsonHttpError(
          resp.status,
          'Hesap silme yanıtı sunucuda doğrulanamadı. Lütfen tekrar dene.'
        ),
      };
    }
    const data = await resp.json();
    if (!resp.ok || !data.ok || data.erased !== true) {
      return {
        ok: false,
        sessionExpired: resp.status === 401,
        sessionMismatch: isSessionMismatchResponse(resp.status, data),
        errorMessage:
          data?.error || 'Hesap silme komutu sunucuda tamamlanamadı. Lütfen tekrar dene.',
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      errorMessage: formatNetworkError(
        err,
        'Sunucuya ulaşılamadığı için hesap silinemedi. Lütfen tekrar dene.'
      ),
    };
  }
}
