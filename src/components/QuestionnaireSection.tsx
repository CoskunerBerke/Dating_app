import React, { useState, useRef, useEffect } from 'react';
import {
  ContactPlatformChoice,
  FollowUpBlock,
  QuestionItem,
  UserAnswer,
  UserSelfProfile,
} from '../types/domain';
import { QUESTIONS } from '../data/questionsData';
import {
  AVAILABLE_BODY_TYPES,
  AVAILABLE_CHARACTER_TRAITS,
  AVAILABLE_INTERESTS,
} from '../data/candidatesPool';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  AlertCircle,
  PlusCircle,
  EyeOff,
  Phone,
  Instagram,
  Mail,
  Lock,
  ShieldCheck,
  CheckCircle2,
  Camera,
  MessageSquareCode,
  RefreshCw,
  VideoOff,
  Users,
  Clock,
} from 'lucide-react';
import {
  TURKIYE_ILLER,
  calculateAgeFromBirthDate,
  formatTurkishMobileInput,
  getMaxAdultBirthDateIso,
  isValidAdultBirthDate,
  isValidEmail,
  isValidInstagramHandle,
  isValidTurkishMobile,
  sanitizeEmail,
  sanitizeInstagramHandle,
  sanitizePersonName,
  sanitizeUserText,
} from '../utils/security';
import { sealIdentityWithAes256Gcm } from '../utils/cryptoVault';
import {
  SmsOtpChallenge,
  analyzeLiveCameraFramesZeroRetention,
  issueSecureSmsOtpChallenge,
  verifySmsOtpCode,
} from '../utils/verificationSecurity';

interface QuestionnaireSectionProps {
  stepMode: 'kayit' | 'sorular';
  onChangeStepMode: (mode: 'kayit' | 'sorular') => void;
  profile: UserSelfProfile;
  onUpdateProfile: (updated: UserSelfProfile) => void;
  answers: Record<string, UserAnswer>;
  onUpdateAnswer: (questionId: string, updated: UserAnswer) => void;
  compatibleCandidatesCount: number;
  totalPoolCount: number;
  kvkkApproved: boolean;
  onToggleKvkkApproved: (approved: boolean) => void;
  onRequestKvkkModal: () => void;
  onFinishQuestionnaire: () => void;
}

export function isSingleQuestionValid(
  question: QuestionItem,
  answer?: UserAnswer
): boolean {
  if (!answer || !answer.selectedOptionId) return false;
  if (
    answer.selectedOptionId === 'other_custom' &&
    !answer.customOtherText?.trim()
  ) {
    return false;
  }

  const activeFollowUps = question.followUps.filter((f) => {
    if (!answer.selectedOptionId) return false;
    if (answer.selectedOptionId === 'prefer_not_to_say') {
      return f.mode === 'red_exclusion_multi';
    }
    return (
      f.triggerOptionIds.includes('*') ||
      f.triggerOptionIds.includes(answer.selectedOptionId)
    );
  });

  for (const f of activeFollowUps) {
    if (f.mode === 'single_select') {
      const subSelected = answer.followUpSingleAnswers[f.id];
      if (!subSelected) return false;
      if (
        subSelected === 'other_custom' &&
        !answer.followUpCustomTexts[f.id]?.trim()
      ) {
        return false;
      }
    }
  }

  return true;
}

export const QuestionnaireSection: React.FC<QuestionnaireSectionProps> = ({
  stepMode,
  onChangeStepMode,
  profile,
  onUpdateProfile,
  answers,
  onUpdateAnswer,
  compatibleCandidatesCount,
  totalPoolCount,
  kvkkApproved,
  onToggleKvkkApproved,
  onRequestKvkkModal,
  onFinishQuestionnaire,
}) => {
  // Kayıt ekranını yormayan 3 kısa mini-adım: 1A (Kimlik & SMS) -> 1B (Profil & Tercih) -> 1C (Kamera & KVKK)
  const [regSubStep, setRegSubStep] = useState<1 | 2 | 3>(1);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [slideDir, setSlideDir] = useState<'next' | 'prev'>('next');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSealingVault, setIsSealingVault] = useState(false);

  // SMS OTP Güvenlik Durumları
  const [smsChallenge, setSmsChallenge] = useState<SmsOtpChallenge | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [sandboxPreviewCode, setSandboxPreviewCode] = useState<string | null>(null);
  const [smsGatewayMode, setSmsGatewayMode] = useState<
    'live_tr_operator' | 'sandbox_preview' | 'local_dev' | null
  >(null);
  const [smsError, setSmsError] = useState<string | null>(null);
  const [smsCooldownSec, setSmsCooldownSec] = useState(0);
  const [otpExpirySec, setOtpExpirySec] = useState(0);
  const [isDispatchingSms, setIsDispatchingSms] = useState(false);
  const [isVerifyingSms, setIsVerifyingSms] = useState(false);

  // Canlı Kamera (Zero-Retention Biometric Liveness) Durumları
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isScanningLiveness, setIsScanningLiveness] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  const maxAdultBirthDate = getMaxAdultBirthDateIso();

  const stopCameraHardware = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => {
        track.stop();
      });
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraOpen(false);
  };

  useEffect(() => {
    return () => {
      stopCameraHardware();
    };
  }, []);

  // Kamera açıkken adım değişirse donanımı anında kapat
  useEffect(() => {
    if (stepMode !== 'kayit' || regSubStep !== 3) {
      stopCameraHardware();
    }
  }, [stepMode, regSubStep]);

  // SMS Cooldown & 120sn Geçerlilik Geri Sayımı
  useEffect(() => {
    if (smsCooldownSec <= 0 && otpExpirySec <= 0) return;
    const timer = setInterval(() => {
      setSmsCooldownSec((prev) => Math.max(0, prev - 1));
      setOtpExpirySec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [smsCooldownSec, otpExpirySec]);

  const currentQuestion = QUESTIONS[currentIndex] || QUESTIONS[0];
  const currentAnswer: UserAnswer = answers[currentQuestion.id] || {
    questionId: currentQuestion.id,
    selectedOptionId: '',
    customOtherText: '',
    followUpSingleAnswers: {},
    followUpCustomTexts: {},
    excludedRedIds: [],
  };

  const completedCount = QUESTIONS.filter((q) =>
    isSingleQuestionValid(q, answers[q.id])
  ).length;
  const progressPercent = Math.round((completedCount / QUESTIONS.length) * 100);

  const isQuestionUnlocked = (targetIdx: number): boolean => {
    if (!profile.registrationCompleted) return false;
    if (targetIdx === 0) return true;
    for (let i = 0; i < targetIdx; i++) {
      if (!isSingleQuestionValid(QUESTIONS[i], answers[QUESTIONS[i].id])) {
        return false;
      }
    }
    return true;
  };

  const activeFollowUps = currentQuestion.followUps.filter((f) => {
    if (!currentAnswer.selectedOptionId) return false;
    if (currentAnswer.selectedOptionId === 'prefer_not_to_say') {
      return f.mode === 'red_exclusion_multi';
    }
    return (
      f.triggerOptionIds.includes('*') ||
      f.triggerOptionIds.includes(currentAnswer.selectedOptionId)
    );
  });

  // =========================================================================
  // SMS OTP GÖNDERİM & SUNUCU DOĞRULAMA
  // =========================================================================
  const handleSendSmsOtp = async () => {
    setSmsError(null);
    setValidationError(null);

    if (!isValidTurkishMobile(profile.phoneNumber)) {
      setSmsError(
        'SMS kodu göndermek için önce geçerli bir Türkiye cep telefonu numarası (05XX XXX XX XX) girin.'
      );
      return;
    }

    if (smsCooldownSec > 0) {
      setSmsError(`Yeni SMS kodu istemek için lütfen ${smsCooldownSec} saniye bekleyin.`);
      return;
    }

    setIsDispatchingSms(true);
    try {
      const resp = await issueSecureSmsOtpChallenge(profile.phoneNumber);
      if (!resp.ok || !resp.challenge) {
        setSmsError(resp.errorMessage || 'SMS doğrulama kodu gönderilemedi.');
        return;
      }
      setSmsChallenge(resp.challenge);
      setSandboxPreviewCode(resp.sandboxPreviewCode || null);
      setSmsGatewayMode(resp.gatewayMode || null);
      setOtpInput('');
      setSmsCooldownSec(45);
      setOtpExpirySec(120);
    } finally {
      setIsDispatchingSms(false);
    }
  };

  const handleVerifySmsOtp = async () => {
    setSmsError(null);
    if (!smsChallenge) {
      setSmsError('Lütfen önce SMS doğrulama kodu gönderin.');
      return;
    }

    setIsVerifyingSms(true);
    try {
      const result = await verifySmsOtpCode(
        smsChallenge,
        otpInput,
        profile.phoneNumber
      );
      setSmsChallenge(result.updatedChallenge);

      if (!result.verified) {
        setSmsError(result.errorMessage || 'SMS kodu doğrulanamadı.');
        return;
      }

      setSandboxPreviewCode(null);
      setOtpInput('');
      setOtpExpirySec(0);
      onUpdateProfile({
        ...profile,
        smsVerified: true,
        smsVerificationId: result.verificationId || result.updatedChallenge.challengeId,
      });
    } finally {
      setIsVerifyingSms(false);
    }
  };

  // =========================================================================
  // CANLI KAMERA DOĞRULAMA (ZERO-RETENTION)
  // =========================================================================
  const handleStartLiveCamera = async () => {
    setCameraError(null);
    setValidationError(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraError(
        'Tarayıcınız güvenli kamera erişimini desteklemiyor. Lütfen HTTPS bağlantısı üzerinden güncel bir tarayıcı kullanın.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });
      mediaStreamRef.current = stream;
      setIsCameraOpen(true);

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {
            // Autoplay fallback
          });
        }
      }, 80);
    } catch {
      setCameraError(
        'Kamera erişim izni verilmedi veya cihazda aktif kamera bulunamadı. Lütfen tarayıcı adres çubuğundaki kilit/kamera simgesinden izin verip tekrar deneyin.'
      );
    }
  };

  const handleVerifyCameraLiveness = async () => {
    if (!videoRef.current) return;
    setCameraError(null);
    setIsScanningLiveness(true);

    try {
      const result = await analyzeLiveCameraFramesZeroRetention(videoRef.current);
      if (!result.ok || !result.proof) {
        setCameraError(
          result.errorMessage || 'Canlılık doğrulaması tamamlanamadı. Tekrar deneyin.'
        );
        return;
      }

      stopCameraHardware();
      onUpdateProfile({
        ...profile,
        cameraLivenessVerified: true,
        cameraLivenessHash: result.proof.proofHash,
      });
    } finally {
      setIsScanningLiveness(false);
    }
  };

  // =========================================================================
  // ADIM 1 MİNİ-ADIM DOĞRULAMALARI (1A -> 1B -> 1C)
  // =========================================================================
  const validateSubStep1 = (): string | null => {
    if (profile.firstName.trim().length < 2) {
      return 'Lütfen adını gir (en az 2 harf).';
    }
    if (profile.lastName.trim().length < 2) {
      return 'Lütfen soyadını gir (en az 2 harf). Soyadın şifreli kasada gizli tutulur.';
    }
    if (!isValidAdultBirthDate(profile.birthDate)) {
      return 'Lütfen geçerli bir doğum tarihi seç (Uygulamaya kayıt için 18 yaş sınırı zorunludur).';
    }
    if (!isValidEmail(profile.email)) {
      return 'Lütfen geçerli bir e-posta (mail) adresi gir.';
    }
    if (!isValidTurkishMobile(profile.phoneNumber)) {
      return 'Lütfen geçerli bir Türkiye cep telefonu numarası gir (05XX XXX XX XX).';
    }
    if (!profile.smsVerified) {
      return 'Devam etmek için telefon numaranı 6 haneli SMS kodu ile doğrulamalısın.';
    }
    return null;
  };

  const validateSubStep2 = (): string | null => {
    if (!profile.city.trim()) {
      return 'Lütfen şu an yaşadığın şehri seç.';
    }
    if (!profile.hometown.trim()) {
      return 'Lütfen nereli olduğunu (memleketini) seç.';
    }
    if (
      profile.preferredContactPlatform === 'instagram' &&
      !isValidInstagramHandle(profile.instagramHandle)
    ) {
      return 'İletişim kanalı olarak Instagram seçtiğin için lütfen geçerli bir Instagram kullanıcı adı gir.';
    }
    if (
      profile.instagramHandle.trim().length > 0 &&
      !isValidInstagramHandle(profile.instagramHandle)
    ) {
      return 'Instagram kullanıcı adı geçersiz karakter içeriyor.';
    }
    if (profile.characterTraits.length < 2) {
      return 'Seni daha iyi tanıyabilmemiz için lütfen en az 2 kişisel özellik seç.';
    }
    if (profile.interests.length < 2) {
      return 'Ortak noktaları bulabilmemiz için lütfen en az 2 ilgi alanı seç.';
    }
    return null;
  };

  const validateSubStep3 = (): string | null => {
    if (!profile.cameraLivenessVerified) {
      return 'Sahte hesapları sıfırlamak için lütfen Canlı Kamera Doğrulamasını tamamla.';
    }
    if (!kvkkApproved) {
      return 'Devam etmek için 6698 Sayılı KVKK Açık Rıza ve Türkiye Sunucu onayını işaretlemelisin.';
    }
    return null;
  };

  const handleNextSubStep = () => {
    if (regSubStep === 1) {
      const err = validateSubStep1();
      if (err) {
        setValidationError(err);
        return;
      }
      setValidationError(null);
      setRegSubStep(2);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (regSubStep === 2) {
      const err = validateSubStep2();
      if (err) {
        setValidationError(err);
        return;
      }
      setValidationError(null);
      setRegSubStep(3);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleCompleteRegistrationAndStartQuestions = async () => {
    const err1 = validateSubStep1();
    if (err1) {
      setValidationError(err1);
      setRegSubStep(1);
      return;
    }
    const err2 = validateSubStep2();
    if (err2) {
      setValidationError(err2);
      setRegSubStep(2);
      return;
    }
    const err3 = validateSubStep3();
    if (err3) {
      setValidationError(err3);
      return;
    }

    setValidationError(null);
    setIsSealingVault(true);
    try {
      stopCameraHardware();
      const calculatedAge = calculateAgeFromBirthDate(profile.birthDate);
      const envelope = await sealIdentityWithAes256Gcm({
        firstName: profile.firstName.trim(),
        lastName: profile.lastName.trim(),
        phoneNumber: profile.phoneNumber.trim(),
        email: profile.email.trim(),
        birthDate: profile.birthDate,
        hometown: profile.hometown,
        city: profile.city,
        instagramHandle: profile.instagramHandle.trim(),
        preferredContactChannel: profile.preferredContactPlatform,
      });

      onUpdateProfile({
        ...profile,
        age: calculatedAge,
        whatsappNumber: profile.phoneNumber.trim(),
        contactPreferenceConfirmed: true,
        registrationCompleted: true,
        encryptedEnvelope: envelope,
      });

      onChangeStepMode('sorular');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setValidationError(
        err instanceof Error
          ? err.message
          : 'Güvenli şifreleme sırasında bir hata oluştu. Lütfen HTTPS bağlantısı kullandığınızdan emin olun.'
      );
    } finally {
      setIsSealingVault(false);
    }
  };

  // =========================================================================
  // YARDIMCI SEÇİM HANDLER'LARI
  // =========================================================================
  const handleToggleCharacterTrait = (trait: string) => {
    setValidationError(null);
    const exists = profile.characterTraits.includes(trait);
    const updatedTraits = exists
      ? profile.characterTraits.filter((t) => t !== trait)
      : [...profile.characterTraits, trait];
    onUpdateProfile({ ...profile, characterTraits: updatedTraits });
  };

  const handleToggleInterest = (interest: string) => {
    setValidationError(null);
    const exists = profile.interests.includes(interest);
    const updatedInterests = exists
      ? profile.interests.filter((i) => i !== interest)
      : [...profile.interests, interest];
    onUpdateProfile({ ...profile, interests: updatedInterests });
  };

  const handleSelectContactPlatform = (platform: ContactPlatformChoice) => {
    setValidationError(null);
    onUpdateProfile({
      ...profile,
      preferredContactPlatform: platform,
      contactPreferenceConfirmed: true,
    });
  };

  const handleSelectMainOption = (optionId: string) => {
    setValidationError(null);
    onUpdateAnswer(currentQuestion.id, {
      ...currentAnswer,
      selectedOptionId: optionId,
    });
  };

  const handleSelectFollowUpSingle = (followUpId: string, optionId: string) => {
    setValidationError(null);
    onUpdateAnswer(currentQuestion.id, {
      ...currentAnswer,
      followUpSingleAnswers: {
        ...currentAnswer.followUpSingleAnswers,
        [followUpId]: optionId,
      },
    });
  };

  const handleToggleRedExclusion = (optionId: string) => {
    const exists = currentAnswer.excludedRedIds.includes(optionId);
    const updatedRed = exists
      ? currentAnswer.excludedRedIds.filter((id) => id !== optionId)
      : [...currentAnswer.excludedRedIds, optionId];

    onUpdateAnswer(currentQuestion.id, {
      ...currentAnswer,
      excludedRedIds: updatedRed,
    });
  };

  const handleGoNextQuestion = () => {
    if (!isSingleQuestionValid(currentQuestion, currentAnswer)) {
      setValidationError('Devam etmek için lütfen bu sorudaki zorunlu seçimi tamamla.');
      return;
    }
    setValidationError(null);
    if (currentIndex < QUESTIONS.length - 1) {
      setSlideDir('next');
      setCurrentIndex((prev) => prev + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      onFinishQuestionnaire();
    }
  };

  const handleGoPrevQuestion = () => {
    setValidationError(null);
    if (currentIndex > 0) {
      setSlideDir('prev');
      setCurrentIndex((prev) => prev - 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      onChangeStepMode('kayit');
      setRegSubStep(3);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const isSubStep1Done = validateSubStep1() === null;
  const isSubStep2Done = validateSubStep2() === null;
  const agePreview = calculateAgeFromBirthDate(profile.birthDate);

  return (
    <section className="max-w-2xl mx-auto px-4 sm:px-6 py-5 sm:py-8 animate-section-enter">
      {/* =================================================================== */}
      {/* ADIM 1: 3 KISA PARÇALI KOLAY KAYIT AKIŞI (1A -> 1B -> 1C)           */}
      {/* =================================================================== */}
      {stepMode === 'kayit' && (
        <div className="space-y-4">
          {/* Kayıt İçi Mini İlerleme Çubuğu */}
          <div className="bg-white rounded-2xl border border-zinc-200/90 p-3.5 sm:p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-bold text-zinc-700 mb-2.5">
              <span className="text-[#0F6E45]">
                ADIM 1 • GÜVENLİ KAYIT ({regSubStep} / 3)
              </span>
              <span className="text-zinc-500 font-medium">
                {regSubStep === 1
                  ? 'Kimlik & SMS Doğrulama'
                  : regSubStep === 2
                  ? 'Profil & İletişim Tercihin'
                  : 'Canlı Kamera & KVKK'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { num: 1 as const, label: '1A. Kimlik & SMS', unlocked: true, done: isSubStep1Done },
                { num: 2 as const, label: '1B. Profilin', unlocked: isSubStep1Done, done: isSubStep2Done },
                {
                  num: 3 as const,
                  label: '1C. Kamera & Onay',
                  unlocked: isSubStep1Done && isSubStep2Done,
                  done: profile.registrationCompleted,
                },
              ].map((s) => {
                const isActive = regSubStep === s.num;
                return (
                  <button
                    key={s.num}
                    type="button"
                    disabled={!s.unlocked}
                    onClick={() => {
                      if (!s.unlocked) return;
                      setValidationError(null);
                      setRegSubStep(s.num);
                    }}
                    className={`py-2 px-2.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                      isActive
                        ? 'bg-zinc-900 text-white shadow-sm'
                        : s.done
                        ? 'bg-[#E6F4EC] text-[#0F6E45] border border-emerald-200'
                        : !s.unlocked
                        ? 'bg-zinc-100 text-zinc-400 cursor-not-allowed opacity-60'
                        : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                    }`}
                  >
                    {!s.unlocked ? (
                      <Lock className="w-3 h-3 shrink-0" />
                    ) : s.done && !isActive ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : null}
                    <span className="truncate">{s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* KART 1A: KİMLİK & SMS DOĞRULAMA */}
          {regSubStep === 1 && (
            <div className="bg-white rounded-[28px] border border-zinc-200/90 p-5 sm:p-8 shadow-sm space-y-6 animate-section-enter">
              <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-4">
                <div>
                  <h1 className="text-xl sm:text-2xl font-bold text-zinc-900">
                    Mizan’a Hoş Geldin
                  </h1>
                  <p className="text-xs sm:text-sm text-zinc-500 mt-1">
                    Başlamak için temel kimlik bilgilerini gir ve cep telefonunu tek kullanımlık SMS koduyla doğrula.
                  </p>
                </div>
                <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[#0F6E45] text-[11px] font-bold shrink-0">
                  <Lock className="w-3.5 h-3.5" />
                  <span>AES-256-GCM</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="flex items-center justify-between text-xs font-bold text-zinc-800 mb-1.5">
                    <span>
                      İsim <span className="text-red-600">*</span>
                    </span>
                    {profile.firstName.trim().length >= 2 && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#0F6E45]" />
                    )}
                  </label>
                  <input
                    type="text"
                    maxLength={30}
                    autoComplete="given-name"
                    value={profile.firstName}
                    onChange={(e) => {
                      setValidationError(null);
                      onUpdateProfile({
                        ...profile,
                        firstName: sanitizePersonName(e.target.value, 30),
                        registrationCompleted: false,
                      });
                    }}
                    placeholder="Örn: Can"
                    className="w-full px-3.5 py-3 text-sm rounded-xl border border-zinc-300 bg-[#FAF8F5] font-medium focus:outline-none focus:border-zinc-900 focus:bg-white transition-colors"
                  />
                </div>

                <div>
                  <label className="flex items-center justify-between text-xs font-bold text-zinc-800 mb-1.5">
                    <span>
                      Soy İsim <span className="text-red-600">*</span>{' '}
                      <span className="text-[10px] font-normal text-zinc-500">(Gizli tutulur)</span>
                    </span>
                    {profile.lastName.trim().length >= 2 && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#0F6E45]" />
                    )}
                  </label>
                  <input
                    type="text"
                    maxLength={35}
                    autoComplete="family-name"
                    value={profile.lastName}
                    onChange={(e) => {
                      setValidationError(null);
                      onUpdateProfile({
                        ...profile,
                        lastName: sanitizePersonName(e.target.value, 35),
                        registrationCompleted: false,
                      });
                    }}
                    placeholder="Örn: Yılmaz"
                    className="w-full px-3.5 py-3 text-sm rounded-xl border border-zinc-300 bg-[#FAF8F5] font-medium focus:outline-none focus:border-zinc-900 focus:bg-white transition-colors"
                  />
                </div>

                <div>
                  <label className="flex items-center justify-between text-xs font-bold text-zinc-800 mb-1.5">
                    <span>
                      Doğum Tarihi <span className="text-red-600">*</span>
                    </span>
                    {agePreview >= 18 && (
                      <span className="text-[11px] font-bold text-[#0F6E45]">
                        {agePreview} Yaş (18+ Uygun)
                      </span>
                    )}
                  </label>
                  <input
                    type="date"
                    max={maxAdultBirthDate}
                    min="1936-01-01"
                    value={profile.birthDate}
                    onChange={(e) => {
                      setValidationError(null);
                      const nextBirth = e.target.value;
                      onUpdateProfile({
                        ...profile,
                        birthDate: nextBirth,
                        age: calculateAgeFromBirthDate(nextBirth),
                        registrationCompleted: false,
                      });
                    }}
                    className="w-full px-3.5 py-3 text-sm rounded-xl border border-zinc-300 bg-[#FAF8F5] font-medium focus:outline-none focus:border-zinc-900 focus:bg-white transition-colors"
                  />
                </div>

                <div>
                  <label className="flex items-center justify-between text-xs font-bold text-zinc-800 mb-1.5">
                    <span>
                      E-posta (Mail) Adresi <span className="text-red-600">*</span>
                    </span>
                    {isValidEmail(profile.email) && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#0F6E45]" />
                    )}
                  </label>
                  <input
                    type="email"
                    maxLength={80}
                    autoComplete="email"
                    value={profile.email}
                    onChange={(e) => {
                      setValidationError(null);
                      onUpdateProfile({
                        ...profile,
                        email: sanitizeEmail(e.target.value),
                        registrationCompleted: false,
                      });
                    }}
                    placeholder="ornek@eposta.com"
                    className="w-full px-3.5 py-3 text-sm rounded-xl border border-zinc-300 bg-[#FAF8F5] font-medium focus:outline-none focus:border-zinc-900 focus:bg-white transition-colors"
                  />
                </div>
              </div>

              {/* Telefon Numarası + Sunucu İmzalı SMS OTP Doğrulama */}
              <div className="p-4 sm:p-5 rounded-2xl bg-[#FAF8F5] border border-zinc-200/90 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs sm:text-sm font-bold text-zinc-900">
                    <MessageSquareCode className="w-4 h-4 text-[#0F6E45] shrink-0" />
                    <span>
                      Cep Telefonu & SMS Doğrulaması <span className="text-red-600">*</span>
                    </span>
                  </label>
                  {profile.smsVerified && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#E6F4EC] text-[#0F6E45] text-xs font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Doğrulandı ({profile.smsVerificationId})</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <input
                    type="tel"
                    inputMode="tel"
                    maxLength={16}
                    autoComplete="tel"
                    value={profile.phoneNumber}
                    onChange={(e) => {
                      setValidationError(null);
                      setSmsError(null);
                      const formatted = formatTurkishMobileInput(e.target.value);
                      onUpdateProfile({
                        ...profile,
                        phoneNumber: formatted,
                        whatsappNumber: formatted,
                        smsVerified: false,
                        smsVerificationId: undefined,
                        registrationCompleted: false,
                      });
                    }}
                    placeholder="0532 123 45 67"
                    className="flex-1 px-3.5 py-3 text-sm rounded-xl border border-zinc-300 bg-white font-mono font-semibold focus:outline-none focus:border-zinc-900"
                  />

                  {!profile.smsVerified && (
                    <button
                      type="button"
                      disabled={
                        isDispatchingSms ||
                        smsCooldownSec > 0 ||
                        !isValidTurkishMobile(profile.phoneNumber)
                      }
                      onClick={handleSendSmsOtp}
                      className="px-4 py-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-45 text-white text-xs font-bold transition-colors whitespace-nowrap"
                    >
                      {isDispatchingSms
                        ? 'Gönderiliyor...'
                        : smsCooldownSec > 0
                        ? `Yeni Kod (${smsCooldownSec} sn)`
                        : smsChallenge
                        ? 'Yeni SMS Kodu Gönder'
                        : 'SMS Kodu Gönder'}
                    </button>
                  )}
                </div>

                {!profile.smsVerified && (
                  <>
                    {sandboxPreviewCode && (
                      <div className="p-3.5 rounded-xl bg-emerald-950 text-emerald-100 border border-emerald-800 flex flex-wrap items-center justify-between gap-3 text-xs animate-section-enter">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 block">
                            {smsGatewayMode === 'local_dev'
                              ? 'YEREL TEST SMS BİLDİRİMİ'
                              : 'SANDBOX SMS BİLDİRİMİ (MİZAN)'}
                          </span>
                          <span>
                            Tek kullanımlık doğrulama kodun:{' '}
                            <strong className="font-mono text-sm text-white tracking-widest bg-white/10 px-2 py-0.5 rounded">
                              {sandboxPreviewCode}
                            </strong>
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setOtpInput(sandboxPreviewCode)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-bold shrink-0"
                        >
                          Kodu Doldur
                        </button>
                      </div>
                    )}

                    {smsChallenge && !smsChallenge.lockedOut && (
                      <div className="space-y-2 animate-section-enter">
                        <div className="flex items-center justify-between text-[11px] text-zinc-500">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            Kalan süre: <strong>{otpExpirySec} sn</strong>
                          </span>
                          <span>
                            Kalan hak:{' '}
                            <strong>
                              {Math.max(0, smsChallenge.maxAttempts - smsChallenge.attempts)} /{' '}
                              {smsChallenge.maxAttempts}
                            </strong>
                          </span>
                        </div>
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            value={otpInput}
                            onChange={(e) => {
                              setSmsError(null);
                              setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                            }}
                            placeholder="6 Haneli Doğrulama Kodu"
                            className="flex-1 px-3.5 py-3 rounded-xl border border-zinc-300 bg-white font-mono text-base tracking-[0.25em] font-bold text-center focus:outline-none focus:border-[#0F6E45]"
                          />
                          <button
                            type="button"
                            disabled={isVerifyingSms || otpInput.length !== 6}
                            onClick={handleVerifySmsOtp}
                            className="px-5 py-3 rounded-xl bg-[#0F6E45] hover:bg-[#0b5736] disabled:opacity-45 text-white text-xs font-bold transition-colors whitespace-nowrap"
                          >
                            {isVerifyingSms ? 'Doğrulanıyor...' : 'Kodu Doğrula'}
                          </button>
                        </div>
                      </div>
                    )}

                    {smsError && (
                      <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 font-medium">
                        {smsError}
                      </div>
                    )}
                  </>
                )}
              </div>

              {validationError && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-[#B90E0A] shrink-0" />
                  <span>{validationError}</span>
                </div>
              )}

              <button
                type="button"
                onClick={handleNextSubStep}
                className={`w-full py-4 px-6 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm ${
                  isSubStep1Done
                    ? 'bg-[#0F6E45] hover:bg-[#0b5736] text-white'
                    : 'bg-zinc-900 hover:bg-zinc-800 text-white'
                }`}
              >
                <span>Devam Et: Profil & Tercihlerin</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* KART 1B: PROFİL, ŞEHİR, İLETİŞİM KANALI & ÖZELLİKLER */}
          {regSubStep === 2 && (
            <div className="bg-white rounded-[28px] border border-zinc-200/90 p-5 sm:p-8 shadow-sm space-y-6 animate-section-enter">
              <div className="border-b border-zinc-100 pb-4">
                <h1 className="text-xl sm:text-2xl font-bold text-zinc-900">
                  Profil Bilgilerin & İletişim Tercihin
                </h1>
                <p className="text-xs sm:text-sm text-zinc-500 mt-1">
                  Aday kartında görünecek temel bilgilerini ve eşleşme olduğunda tercih ettiğin iletişim kanalını seç.
                </p>
              </div>

              {/* Cinsiyet Seçimi (Büyük, kolay butonlar) */}
              <div>
                <label className="block text-xs font-bold text-zinc-800 mb-2">
                  Cinsiyetin
                </label>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { val: 'erkek' as const, label: 'Erkek', sub: 'Kadın adaylarla eşleş' },
                    { val: 'kadin' as const, label: 'Kadın', sub: 'Erkek adaylarla eşleş' },
                  ].map((g) => {
                    const active = profile.gender === g.val;
                    return (
                      <button
                        key={g.val}
                        type="button"
                        onClick={() =>
                          onUpdateProfile({
                            ...profile,
                            gender: g.val,
                            lookingFor: g.val === 'erkek' ? 'kadin' : 'erkek',
                          })
                        }
                        className={`p-3.5 rounded-2xl border text-left transition-all ${
                          active
                            ? 'border-zinc-900 bg-zinc-900 text-white shadow-sm'
                            : 'border-zinc-300 bg-[#FAF8F5] text-zinc-800 hover:border-zinc-500'
                        }`}
                      >
                        <div className="text-sm font-bold">{g.label}</div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            active ? 'text-zinc-300' : 'text-zinc-500'
                          }`}
                        >
                          {g.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Yaşadığın Şehir & Memleket */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-zinc-800 mb-1.5">
                    Şu An Yaşadığın Şehir <span className="text-red-600">*</span>
                  </label>
                  <select
                    value={profile.city}
                    onChange={(e) => {
                      setValidationError(null);
                      onUpdateProfile({
                        ...profile,
                        city: e.target.value,
                        registrationCompleted: false,
                      });
                    }}
                    className="w-full px-3.5 py-3 text-sm rounded-xl border border-zinc-300 bg-[#FAF8F5] font-medium focus:outline-none focus:border-zinc-900 focus:bg-white"
                  >
                    <option value="">Şehir Seçiniz...</option>
                    {TURKIYE_ILLER.map((il) => (
                      <option key={`sehir-${il}`} value={il}>
                        {il}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-zinc-800 mb-1.5">
                    Nerelisin? (Memleket) <span className="text-red-600">*</span>
                  </label>
                  <select
                    value={profile.hometown}
                    onChange={(e) => {
                      setValidationError(null);
                      onUpdateProfile({
                        ...profile,
                        hometown: e.target.value,
                        registrationCompleted: false,
                      });
                    }}
                    className="w-full px-3.5 py-3 text-sm rounded-xl border border-zinc-300 bg-[#FAF8F5] font-medium focus:outline-none focus:border-zinc-900 focus:bg-white"
                  >
                    <option value="">Memleket Seçiniz...</option>
                    {TURKIYE_ILLER.map((il) => (
                      <option key={`memleket-${il}`} value={il}>
                        {il}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Boy Kaydırıcısı & Fiziksel Yapı Butonları */}
              <div className="space-y-4 pt-1">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-zinc-800">Boyun</label>
                    <span className="text-sm font-bold text-[#0F6E45] bg-[#E6F4EC] px-2.5 py-0.5 rounded-lg">
                      {profile.heightCm} cm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={145}
                    max={215}
                    value={profile.heightCm}
                    onChange={(e) =>
                      onUpdateProfile({
                        ...profile,
                        heightCm: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[#0F6E45] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-zinc-400 mt-0.5">
                    <span>145 cm</span>
                    <span>180 cm</span>
                    <span>215 cm</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-zinc-800 mb-2">
                    Fiziksel Yapın
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {AVAILABLE_BODY_TYPES.map((bt) => {
                      const active = profile.bodyType === bt;
                      return (
                        <button
                          key={bt}
                          type="button"
                          onClick={() => onUpdateProfile({ ...profile, bodyType: bt })}
                          className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
                            active
                              ? 'border-zinc-900 bg-zinc-900 text-white'
                              : 'border-zinc-300 bg-white text-zinc-700 hover:border-zinc-500'
                          }`}
                        >
                          {bt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Eşleşme Sonrası İletişim Kanalı Tercihi */}
              <div className="p-4 rounded-2xl bg-[#FAF8F5] border border-zinc-200/90 space-y-3">
                <div>
                  <h2 className="text-xs sm:text-sm font-bold text-zinc-900">
                    Karşılıklı Eşleşme Olursa Nasıl İletişim Kurulsun?
                  </h2>
                  <p className="text-[11px] sm:text-xs text-zinc-500 mt-0.5">
                    Bilgilerin yalnızca her iki taraf da "İlgileniyorum" dediğinde aşağıdaki tek kanal üzerinden açılır.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { id: 'whatsapp' as const, label: 'WhatsApp', icon: Phone },
                    { id: 'instagram' as const, label: 'Instagram', icon: Instagram },
                    { id: 'email' as const, label: 'E-posta', icon: Mail },
                  ].map((ch) => {
                    const Icon = ch.icon;
                    const selected = profile.preferredContactPlatform === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => handleSelectContactPlatform(ch.id)}
                        className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                          selected
                            ? 'border-[#0F6E45] bg-[#0F6E45] text-white shadow-sm'
                            : 'border-zinc-300 bg-white text-zinc-800 hover:border-zinc-500'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{ch.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Instagram Kullanıcı Adın{' '}
                    <span className="text-[11px] font-normal text-zinc-500">
                      {profile.preferredContactPlatform === 'instagram'
                        ? '(İletişim için zorunlu)'
                        : '(Opsiyonel)'}
                    </span>
                  </label>
                  <input
                    type="text"
                    maxLength={35}
                    value={profile.instagramHandle}
                    onChange={(e) => {
                      setValidationError(null);
                      onUpdateProfile({
                        ...profile,
                        instagramHandle: sanitizeInstagramHandle(e.target.value),
                      });
                    }}
                    placeholder="kullanici_adin"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-zinc-300 bg-white font-medium focus:outline-none focus:border-zinc-900"
                  />
                </div>
              </div>

              {/* Kişisel Özellikler */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold text-zinc-800">
                    Seni Tanımlayan Özellikler <span className="text-red-600">*</span>
                  </label>
                  <span className="text-[11px] text-zinc-500 font-medium">
                    {profile.characterTraits.length} seçildi (en az 2)
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {AVAILABLE_CHARACTER_TRAITS.map((trait) => {
                    const selected = profile.characterTraits.includes(trait);
                    return (
                      <button
                        key={trait}
                        type="button"
                        onClick={() => handleToggleCharacterTrait(trait)}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                          selected
                            ? 'bg-zinc-900 text-white'
                            : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                        }`}
                      >
                        {trait}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* İlgi Alanları */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold text-zinc-800">
                    İlgi Alanların <span className="text-red-600">*</span>
                  </label>
                  <span className="text-[11px] text-[#0F6E45] font-medium">
                    {profile.interests.length} seçildi (en az 2)
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {AVAILABLE_INTERESTS.map((interest) => {
                    const selected = profile.interests.includes(interest);
                    return (
                      <button
                        key={interest}
                        type="button"
                        onClick={() => handleToggleInterest(interest)}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all ${
                          selected
                            ? 'bg-[#0F6E45] text-white'
                            : 'bg-[#E6F4EC] text-[#0F6E45] hover:bg-emerald-100'
                        }`}
                      >
                        {interest}
                      </button>
                    );
                  })}
                </div>
              </div>

              {validationError && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-[#B90E0A] shrink-0" />
                  <span>{validationError}</span>
                </div>
              )}

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setValidationError(null);
                    setRegSubStep(1);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="px-4 py-3.5 rounded-2xl border border-zinc-300 text-zinc-700 hover:bg-zinc-50 text-xs sm:text-sm font-semibold flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Geri</span>
                </button>
                <button
                  type="button"
                  onClick={handleNextSubStep}
                  className="flex-1 py-3.5 px-6 rounded-2xl bg-[#0F6E45] hover:bg-[#0b5736] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  <span>Devam Et: Canlı Kamera Doğrulaması</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* KART 1C: CANLI KAMERA (ZERO-RETENTION) & KVKK ONAYI */}
          {regSubStep === 3 && (
            <div className="bg-white rounded-[28px] border border-zinc-200/90 p-5 sm:p-8 shadow-sm space-y-6 animate-section-enter">
              <div className="border-b border-zinc-100 pb-4">
                <h1 className="text-xl sm:text-2xl font-bold text-zinc-900">
                  Son Kontrol: Canlı Kamera & KVKK
                </h1>
                <p className="text-xs sm:text-sm text-zinc-500 mt-1">
                  Sahte profilleri %100 engellemek için 2 saniyelik canlı kamera kontrolünü tamamla ve şifreli kaydını mühürle.
                </p>
              </div>

              {/* Canlı Kamera Kutusu */}
              <div className="p-5 rounded-2xl bg-[#FAF8F5] border border-zinc-200/90 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Camera className="w-5 h-5 text-[#0F6E45] shrink-0" />
                    <span className="text-sm font-bold text-zinc-900">
                      Canlı Kamera Doğrulaması
                    </span>
                  </div>

                  {profile.cameraLivenessVerified ? (
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E6F4EC] text-[#0F6E45] text-xs font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Doğrulandı</span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateProfile({
                            ...profile,
                            cameraLivenessVerified: false,
                            cameraLivenessHash: undefined,
                            registrationCompleted: false,
                          })
                        }
                        className="text-[11px] text-zinc-500 hover:text-zinc-900 underline"
                      >
                        Yeniden Çek
                      </button>
                    </div>
                  ) : isCameraOpen ? (
                    <button
                      type="button"
                      onClick={stopCameraHardware}
                      className="px-3 py-1.5 rounded-xl border border-zinc-300 bg-white text-zinc-700 text-xs font-semibold flex items-center gap-1"
                    >
                      <VideoOff className="w-3.5 h-3.5" />
                      <span>Kamerayı Kapat</span>
                    </button>
                  ) : null}
                </div>

                <p className="text-xs text-zinc-600 leading-relaxed">
                  <strong>Sıfır Fotoğraf Kaydı (KVKK m.6):</strong> Görüntün hiçbir sunucuya gönderilmez ve kaydedilmez. Tarayıcı RAM'inde 450ms arayla canlılık analizi yapılır, ardından piksel belleği anında sıfırlanır ve kamera kapatılır.
                </p>

                {!profile.cameraLivenessVerified && !isCameraOpen && (
                  <button
                    type="button"
                    onClick={handleStartLiveCamera}
                    className="w-full py-3.5 px-5 rounded-2xl bg-zinc-900 hover:bg-zinc-800 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Ön Kamerayı Aç ve Canlılığı Doğrula</span>
                  </button>
                )}

                {profile.cameraLivenessVerified && profile.cameraLivenessHash && (
                  <div className="text-xs font-mono text-[#0F6E45] bg-[#E6F4EC] px-3.5 py-2.5 rounded-xl border border-emerald-200 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      Kanıt: {profile.cameraLivenessHash} • Kamera Kapalı & RAM Temizlendi
                    </span>
                  </div>
                )}

                {isCameraOpen && !profile.cameraLivenessVerified && (
                  <div className="space-y-3 animate-section-enter">
                    <div className="relative w-full max-w-xs mx-auto aspect-[4/3] rounded-2xl overflow-hidden bg-zinc-950 border-2 border-[#0F6E45]">
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full h-full object-cover scale-x-[-1]"
                      />
                      <div className="absolute inset-5 border-2 border-dashed border-emerald-400/80 rounded-full pointer-events-none" />
                      <div className="absolute bottom-2 inset-x-2 text-center bg-black/70 text-white text-[11px] py-1.5 px-2.5 rounded-lg">
                        Yüzünü çerçevenin içine al ve başını hafifçe oynat
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isScanningLiveness}
                      onClick={handleVerifyCameraLiveness}
                      className="w-full py-3.5 px-4 rounded-xl bg-[#0F6E45] hover:bg-[#0b5736] disabled:opacity-50 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                    >
                      {isScanningLiveness ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Canlılık Doğrulanıyor (450ms Çift Kare)...</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4" />
                          <span>Canlılığı Doğrula ve Kamerayı Kapat</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {cameraError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 font-medium">
                    {cameraError}
                  </div>
                )}
              </div>

              {/* KVKK Onay Kutusu */}
              <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200 flex items-start gap-3">
                <input
                  id="kvkk-register-check"
                  type="checkbox"
                  checked={kvkkApproved}
                  onChange={(e) => {
                    setValidationError(null);
                    onToggleKvkkApproved(e.target.checked);
                  }}
                  className="mt-1 w-4 h-4 accent-[#0F6E45] rounded cursor-pointer shrink-0"
                />
                <div className="text-xs text-zinc-600 leading-relaxed">
                  <label
                    htmlFor="kvkk-register-check"
                    className="font-semibold text-zinc-900 cursor-pointer"
                  >
                    6698 Sayılı KVKK Açık Rıza ve Türkiye İçi Şifreli Veri Saklama Onayı:
                  </label>{' '}
                  Kişisel bilgilerimin Türkiye sınırları içindeki sunucularda AES-256-GCM şifrelemesiyle korunmasını ve kamera kontrolünde hiçbir görüntünün saklanmamasını kabul ediyorum.{' '}
                  <button
                    type="button"
                    onClick={onRequestKvkkModal}
                    className="text-[#0F6E45] font-bold underline hover:text-emerald-800"
                  >
                    Sözleşmeyi İncele
                  </button>
                </div>
              </div>

              {validationError && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-[#B90E0A] shrink-0" />
                  <span>{validationError}</span>
                </div>
              )}

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setValidationError(null);
                    setRegSubStep(2);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="px-4 py-3.5 rounded-2xl border border-zinc-300 text-zinc-700 hover:bg-zinc-50 text-xs sm:text-sm font-semibold flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Geri</span>
                </button>
                <button
                  type="button"
                  disabled={isSealingVault}
                  onClick={handleCompleteRegistrationAndStartQuestions}
                  className="flex-1 py-4 px-5 rounded-2xl bg-[#0F6E45] hover:bg-[#0b5736] disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    {isSealingVault
                      ? 'AES-256-GCM Kasası Mühürleniyor...'
                      : 'Kaydı Tamamla ve 9 Soruya Başla'}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* ADIM 2: 9 SORULUK UYUM VE KIRMIZI ÇİZGİ TESTİ                       */}
      {/* =================================================================== */}
      {stepMode === 'sorular' && profile.registrationCompleted && (
        <div className="space-y-4 animate-section-enter">
          {/* Üst İlerleme & Canlı Uyumlu Aday Havuzu Göstergesi */}
          <div className="bg-white rounded-2xl border border-zinc-200/90 p-3.5 sm:p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-zinc-700">
              <span>
                ADIM 2 • SORU {currentIndex + 1} / {QUESTIONS.length}
              </span>
              <div className="flex items-center gap-3">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    compatibleCandidatesCount > 0
                      ? 'bg-[#E6F4EC] text-[#0F6E45]'
                      : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>
                    Uyumlu Havuz: {compatibleCandidatesCount} / {totalPoolCount} Aday
                  </span>
                </span>
                <span className="text-[#0F6E45]">%{progressPercent}</span>
              </div>
            </div>

            <div className="grid grid-cols-9 gap-1.5">
              {QUESTIONS.map((q, idx) => {
                const isDone = isSingleQuestionValid(q, answers[q.id]);
                const isCurrent = idx === currentIndex;
                const unlocked = isQuestionUnlocked(idx);
                return (
                  <button
                    key={q.id}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => {
                      if (!unlocked) return;
                      setValidationError(null);
                      setSlideDir(idx >= currentIndex ? 'next' : 'prev');
                      setCurrentIndex(idx);
                    }}
                    title={
                      !unlocked
                        ? 'Önceki soruyu cevaplamadan bu soruya geçemezsin.'
                        : `${idx + 1}. ${q.categoryLabel}`
                    }
                    className={`h-8 rounded-lg text-xs font-bold transition-all flex items-center justify-center ${
                      isCurrent
                        ? 'bg-zinc-900 text-white shadow-sm'
                        : isDone
                        ? 'bg-[#E6F4EC] text-[#0F6E45] border border-emerald-200'
                        : !unlocked
                        ? 'bg-zinc-100 text-zinc-300 cursor-not-allowed select-none opacity-60'
                        : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            {compatibleCandidatesCount === 0 && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 font-medium">
                Seçtiğin kırmızı çizgiler şu an havuzdaki tüm adayları eledi. İstersen çok katı olmayan kırmızı kutucukları gevşetebilirsin.
              </div>
            )}
          </div>

          {/* Tek ve Ferah Soru Kartı */}
          <div
            key={currentQuestion.id}
            className={`bg-white rounded-[28px] border border-zinc-200/90 p-6 sm:p-8 shadow-sm space-y-7 ${
              slideDir === 'next' ? 'animate-question-next' : 'animate-question-prev'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F6E45]">
                  SORU {currentQuestion.code} / 09 • {currentQuestion.categoryLabel}
                </span>
                <span className="text-[11px] text-zinc-400 font-medium">
                  Zorunlu Seçim
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-bold text-zinc-900 leading-snug">
                {currentQuestion.prompt}
              </h2>
              <p className="text-xs sm:text-sm text-zinc-500 mt-1">
                {currentQuestion.helperText}
              </p>

              <div className="flex flex-wrap gap-2.5 mt-4">
                {currentQuestion.options.map((opt) => {
                  const isSelected = currentAnswer.selectedOptionId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectMainOption(opt.id)}
                      className={`px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-medium border transition-all flex items-center gap-2 ${
                        isSelected
                          ? 'border-zinc-900 bg-zinc-900 text-white shadow-sm animate-card-pop'
                          : 'border-zinc-300 bg-white text-zinc-800 hover:border-zinc-500'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {isSelected && <Check className="w-4 h-4 shrink-0" />}
                    </button>
                  );
                })}

                {currentQuestion.allowCustomOther && (
                  <button
                    type="button"
                    onClick={() => handleSelectMainOption('other_custom')}
                    className={`px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-medium border transition-all flex items-center gap-1.5 ${
                      currentAnswer.selectedOptionId === 'other_custom'
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-dashed border-zinc-400 bg-zinc-50 text-zinc-700'
                    }`}
                  >
                    <PlusCircle className="w-4 h-4 shrink-0" />
                    <span>Diğer</span>
                  </button>
                )}

                {currentQuestion.allowPreferNotToSay && (
                  <button
                    type="button"
                    onClick={() => handleSelectMainOption('prefer_not_to_say')}
                    className={`px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-medium border transition-all flex items-center gap-1.5 ${
                      currentAnswer.selectedOptionId === 'prefer_not_to_say'
                        ? 'border-zinc-700 bg-zinc-700 text-white'
                        : 'border-zinc-300 bg-zinc-100 text-zinc-600'
                    }`}
                  >
                    <EyeOff className="w-4 h-4 shrink-0" />
                    <span>Bahsetmek İstemiyorum</span>
                  </button>
                )}
              </div>

              {currentAnswer.selectedOptionId === 'other_custom' && (
                <div className="mt-3">
                  <input
                    type="text"
                    maxLength={140}
                    value={currentAnswer.customOtherText || ''}
                    onChange={(e) =>
                      onUpdateAnswer(currentQuestion.id, {
                        ...currentAnswer,
                        customOtherText: sanitizeUserText(e.target.value, 140),
                      })
                    }
                    placeholder="Kendi cevabını yaz..."
                    className="w-full px-3.5 py-3 rounded-xl border border-zinc-300 bg-[#FAF8F5] text-sm text-zinc-900 focus:outline-none focus:border-zinc-900"
                  />
                </div>
              )}
            </div>

            {/* Alt Sorular & Kırmızı Kutucuklar */}
            {activeFollowUps.map((fBlock: FollowUpBlock) => {
              const isRedMode = fBlock.mode === 'red_exclusion_multi';
              const selectedSingle = currentAnswer.followUpSingleAnswers[fBlock.id] || '';
              const redCountForBlock = isRedMode
                ? fBlock.options.filter((o) =>
                    currentAnswer.excludedRedIds.includes(o.id)
                  ).length
                : 0;

              return (
                <div
                  key={fBlock.id}
                  className={`pt-6 border-t border-zinc-200 animate-section-enter ${
                    isRedMode ? 'bg-red-50/40 -mx-4 sm:-mx-5 px-4 sm:px-5 py-5 rounded-2xl border border-red-100' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="text-base sm:text-lg font-bold text-zinc-900 leading-snug">
                      {isRedMode ? (
                        <>
                          {fBlock.title.replace('kesinlikle birlikte olmazsınız?', '')}{' '}
                          <span className="text-[#B90E0A]">
                            kesinlikle birlikte olmazsınız?
                          </span>
                        </>
                      ) : (
                        fBlock.title
                      )}
                    </h3>
                    {isRedMode && redCountForBlock > 0 && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#B90E0A] text-white text-[11px] font-bold shrink-0">
                        {redCountForBlock} kırmızı çizgi
                      </span>
                    )}
                  </div>

                  {fBlock.subtitle && (
                    <p className="text-xs sm:text-sm text-zinc-500 mt-1">
                      {fBlock.subtitle}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2 mt-4">
                    {fBlock.options.map((subOpt) => {
                      if (isRedMode) {
                        const isRedSelected = currentAnswer.excludedRedIds.includes(
                          subOpt.id
                        );
                        return (
                          <button
                            key={subOpt.id}
                            type="button"
                            onClick={() => handleToggleRedExclusion(subOpt.id)}
                            className={`px-3.5 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-medium border transition-all ${
                              isRedSelected
                                ? 'border-[#B90E0A] bg-[#B90E0A] text-white shadow-sm'
                                : 'border-zinc-300 bg-white text-zinc-800 hover:border-red-300'
                            }`}
                          >
                            {subOpt.label}
                          </button>
                        );
                      }

                      const isSingleSelected = selectedSingle === subOpt.id;
                      return (
                        <button
                          key={subOpt.id}
                          type="button"
                          onClick={() =>
                            handleSelectFollowUpSingle(fBlock.id, subOpt.id)
                          }
                          className={`px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-medium border transition-all flex items-center gap-1.5 ${
                            isSingleSelected
                              ? 'border-zinc-900 bg-zinc-900 text-white'
                              : 'border-zinc-300 bg-white text-zinc-800 hover:border-zinc-500'
                          }`}
                        >
                          <span>{subOpt.label}</span>
                          {isSingleSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}

                    {!isRedMode && fBlock.allowCustomOther && (
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectFollowUpSingle(fBlock.id, 'other_custom')
                        }
                        className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium border transition-all flex items-center gap-1.5 ${
                          selectedSingle === 'other_custom'
                            ? 'border-zinc-900 bg-zinc-900 text-white'
                            : 'border-dashed border-zinc-400 bg-zinc-50 text-zinc-700'
                        }`}
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        <span>Diğer</span>
                      </button>
                    )}

                    {!isRedMode && fBlock.allowPreferNotToSay && (
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectFollowUpSingle(fBlock.id, 'prefer_not_to_say')
                        }
                        className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium border transition-all flex items-center gap-1.5 ${
                          selectedSingle === 'prefer_not_to_say'
                            ? 'border-zinc-700 bg-zinc-700 text-white'
                            : 'border-zinc-300 bg-zinc-100 text-zinc-600'
                        }`}
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Bahsetmek İstemiyorum</span>
                      </button>
                    )}
                  </div>

                  {!isRedMode && selectedSingle === 'other_custom' && (
                    <div className="mt-3">
                      <input
                        type="text"
                        maxLength={140}
                        value={currentAnswer.followUpCustomTexts[fBlock.id] || ''}
                        onChange={(e) =>
                          onUpdateAnswer(currentQuestion.id, {
                            ...currentAnswer,
                            followUpCustomTexts: {
                              ...currentAnswer.followUpCustomTexts,
                              [fBlock.id]: sanitizeUserText(e.target.value, 140),
                            },
                          })
                        }
                        placeholder="Kendi cevabını yaz..."
                        className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-300 bg-[#FAF8F5] text-sm text-zinc-900 focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                  )}
                </div>
              );
            })}

            {validationError && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 font-medium flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-[#B90E0A] shrink-0" />
                <span>{validationError}</span>
              </div>
            )}

            {/* İleri / Geri */}
            <div className="pt-4 border-t border-zinc-100 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleGoPrevQuestion}
                className="px-4 py-3 rounded-xl border border-zinc-300 text-zinc-700 hover:bg-zinc-50 text-xs sm:text-sm font-semibold flex items-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>
                  {currentIndex === 0 ? 'Kayıt Ekranına Dön' : 'Önceki Soru'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleGoNextQuestion}
                className="px-6 py-3 rounded-xl bg-[#0F6E45] hover:bg-[#0b5736] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
              >
                <span>
                  {currentIndex === QUESTIONS.length - 1
                    ? '9 Soruyu Bitir → Adli Sicil Adımına Geç'
                    : `Sonraki Soru (${currentIndex + 2}/9)`}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
