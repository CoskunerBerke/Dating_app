import type { EncryptedIdentityEnvelope } from '../utils/cryptoVault';

export type QuestionCategory =
  | 'iliski_beklenti'
  | 'sosyal_ritim'
  | 'iletisim_uyum'
  | 'aliskanlik_ortam'
  | 'kariyer_duzen'
  | 'yasam_dunya';

export interface QuestionOption {
  id: string;
  label: string;
  groupTag?:
    | 'ciddi'
    | 'rahat'
    | 'sakin'
    | 'sosyal'
    | 'acik_iletisim'
    | 'sakin_iletisim'
    | 'mesafeli'
    | 'dengeli'
    | 'ozgur'
    | 'sekuler'
    | 'geleneksel'
    | 'muhafazakar';
}

export interface FollowUpOption {
  id: string;
  label: string;
}

export interface FollowUpBlock {
  triggerOptionIds: string[];
  id: string;
  title: string;
  subtitle?: string;
  mode: 'single_select' | 'red_exclusion_multi';
  options: FollowUpOption[];
  allowCustomOther?: boolean;
  allowPreferNotToSay?: boolean;
}

export interface QuestionItem {
  id: string;
  code: string;
  category: QuestionCategory;
  categoryLabel: string;
  prompt: string;
  helperText: string;
  options: QuestionOption[];
  allowCustomOther: boolean;
  allowPreferNotToSay: boolean;
  followUps: FollowUpBlock[];
}

export interface UserAnswer {
  questionId: string;
  selectedOptionId: string;
  customOtherText?: string;
  followUpSingleAnswers: Record<string, string>;
  followUpCustomTexts: Record<string, string>;
  excludedRedIds: string[];
}

export type Gender = 'erkek' | 'kadin';

export type MatchRelationState =
  | 'none'
  | 'incoming_request'
  | 'requested'
  | 'mutual_unlocked';

export type MatchActionType = 'interested' | 'passed' | 'blocked' | 'withdraw';

export type ContactPlatformChoice = 'whatsapp' | 'instagram' | 'email';

export interface UserSelfProfile {
  aliasCode: string;
  firstName: string; // İsim (Zorunlu)
  lastName: string; // Soy İsim (Zorunlu - Şifreli Kasa)
  phoneNumber: string; // Cep Telefonu / WhatsApp (WhatsApp seçilirse zorunlu)
  email: string; // E-posta Adresi (Zorunlu - Doğrulama Kimliği)
  birthDate: string; // Doğum Tarihi (YYYY-MM-DD - Zorunlu)
  hometown: string; // Nereli Olduğu / Memleket (Zorunlu)
  city: string; // Yaşadığı Şehir (Zorunlu)
  gender: Gender | '';
  lookingFor: Gender | '';
  age: number;
  heightCm: number;
  bodyType: string;
  profession: string;
  personaTitle: string;
  relationshipDynamic: string;
  bio: string;
  characterTraits: string[];
  interests: string[];
  preferredContactPlatform: ContactPlatformChoice; // 'whatsapp' | 'instagram' | 'email'
  whatsappNumber: string;
  instagramHandle: string; // Opsiyonel (İletişim kanalı Instagram seçilmediyse)
  contactPreferenceConfirmed: boolean;
  emailVerified: boolean; // 6 Haneli E-posta OTP Doğrulaması (Zorunlu)
  emailVerificationId?: string;
  emailVerificationProof?: string; // Sunucu imzalı tek kullanımlık e-posta kanıtı (RAM-only)
  smsVerified?: boolean; // Geriye dönük uyumluluk / gelecek SMS opsiyonu
  serverAuthenticated?: boolean; // HttpOnly çerezle doğrulanmış sunucu oturumu (token JS belleğinde tutulmaz)
  notifyOnMatchEmail?: boolean; // Kriterlerine uyan yeni üye katıldığında e-posta bildirimi izni
  registrationCompleted: boolean;
  encryptedEnvelope?: EncryptedIdentityEnvelope;
}

export interface KvkkConsentRecord {
  generalIlluminationAccepted: boolean;
  specialCategoryExplicitConsent: boolean;
  trServerTransferAccepted: boolean;
  consentTimestamp?: string;
  consentId?: string;
}

export interface CandidateProfile {
  id: string;
  poolCode: string;
  isRealUser?: boolean;
  relationState?: MatchRelationState;
  firstName: string;
  lastNameInitial: string; // Örn: "Y."
  gender: Gender;
  age: number;
  birthYear: number;
  hometown: string; // Nereli olduğu (Örn: "Trabzon", "İzmir", "Kayseri")
  heightCm: number;
  bodyType: string;
  city: string;
  profession: string;
  personaTitle: string;
  relationshipDynamic: string;
  shortIntro: string;
  characterTraits: string[];
  interests: string[];
  favoriteVibe: string;
  preferredContactPlatform: ContactPlatformChoice;
  whatsappNumber: string;
  instagramHandle: string;
  emailAddress: string;
  encryptedContactHandle: string;
  smsVerified?: boolean;
  preferNotToSayTopics?: string[];
  customOtherTopics?: string[];
  tags: {
    iliski: string;
    ritim: string;
    iletisim: string;
    aliskanlik: string;
    duzen: string;
    hobi: string;
    giyim: string;
    yasamTarzi: string;
  };
  allTraitIds: string[];
  excludedTraitIds: string[];
}

export type MatchTier =
  | 'yuksek_uyum'
  | 'ciddi_uyum'
  | 'sans_denenebilir'
  | 'dusuk_uyum';

export interface CategoryScoreBreakdown {
  category: QuestionCategory;
  label: string;
  score: number;
}

export interface MatchAnalysisResult {
  candidate: CandidateProfile;
  overallScore: number;
  isBlockedByRedFilter: boolean;
  blockedReasons: string[];
  tier: MatchTier;
  verdictBadge: string;
  topPercentileLabel: string;
  verdictHeadline: string;
  verdictAdvice: string;
  firstMessageIdea: string;
  commonInterests: string[];
  matchedTopicsWithStar: string[];
  differingTopicsWithStar: string[];
  evaluatedTopicsCount: number;
  categoryScores: CategoryScoreBreakdown[];
  sharedStrengths: string[];
  talkingPoints: string[];
}
