import {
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
      // Statik önizleme modu (henüz Türkiye backend ayağa kaldırılmamışsa)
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
