import React, { useState, useEffect, useRef } from 'react';
import {
  ContactPlatformChoice,
  FollowUpBlock,
  UserAnswer,
  UserSelfProfile,
} from '../types/domain';
import { QUESTIONS, isSingleQuestionValid } from '../data/questionsData';
export { isSingleQuestionValid } from '../data/questionsData';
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
  Clock,
} from 'lucide-react';
import {
  TURKIYE_ILLER,
  calculateAgeFromBirthDate,
  formatTurkishMobileInput,
  getMaxAdultBirthDateIso,
  hasAtLeastTwoLetters,
  isValidAdultBirthDate,
  isValidEmail,
  isValidInstagramHandle,
  isValidTurkishMobile,
  sanitizeEmail,
  sanitizeInstagramHandle,
  sanitizePersonName,
  sanitizeUserText,
} from '../utils/security';
import {
  EmailOtpChallenge,
  issueSecureEmailOtpChallenge,
  verifyEmailOtpCode,
} from '../utils/verificationSecurity';
import {
  registerUserOnTurkiyeServer,
  updateProfileOnTurkiyeServer,
} from '../services/turkiyeApiClient';

interface QuestionnaireSectionProps {
  stepMode: 'kayit' | 'sorular';
  onChangeStepMode: (mode: 'kayit' | 'sorular') => void;
  onRegistrationComplete: (completedProfile: UserSelfProfile, consentCode?: string) => void;
  onProfileUpdated: (updatedProfile: UserSelfProfile) => void | Promise<void>;
  onGoToLogin: (prefillEmail?: string) => void;
  profile: UserSelfProfile;
  onUpdateProfile: React.Dispatch<React.SetStateAction<UserSelfProfile>>;
  answers: Record<string, UserAnswer>;
  onUpdateAnswer: (questionId: string, updated: UserAnswer) => void;
  onAutoSaveAnswers?: () => void;
  onProfileDirtyChange?: (dirty: boolean) => void;
  onSessionExpired?: () => void;
  isSavingAnswers?: boolean;
  saveAnswersError?: string | null;
  compatibleCandidatesCount: number;
  totalPoolCount: number;
  kvkkApproved: boolean;
  kvkkConsentId?: string;
  onRequestKvkkModal: () => void;
  onFinishQuestionnaire: () => void;
}

export const QuestionnaireSection: React.FC<QuestionnaireSectionProps> = ({
  stepMode,
  onChangeStepMode,
  onRegistrationComplete,
  onProfileUpdated,
  onGoToLogin,
  profile,
  onUpdateProfile,
  answers,
  onUpdateAnswer,
  onAutoSaveAnswers,
  onProfileDirtyChange,
  onSessionExpired,
  isSavingAnswers = false,
  saveAnswersError = null,
  compatibleCandidatesCount,
  totalPoolCount,
  kvkkApproved,
  kvkkConsentId,
  onRequestKvkkModal,
  onFinishQuestionnaire,
}) => {
  const isEditingExistingProfile = Boolean(profile.serverAuthenticated);
  const [editDraft, setEditDraft] = useState<UserSelfProfile>(profile);

  // Mevcut üye "Profilim" sekmesini her açtığında taslağı sunucudaki güncel profilden senkronla
  useEffect(() => {
    if (stepMode === 'kayit' && isEditingExistingProfile) {
      setEditDraft(profile);
    }
  }, [stepMode, isEditingExistingProfile, profile]);

  const hasProfileDraftChanges =
    isEditingExistingProfile &&
    stepMode === 'kayit' &&
    (editDraft.firstName !== profile.firstName ||
      editDraft.lastName !== profile.lastName ||
      editDraft.birthDate !== profile.birthDate ||
      editDraft.city !== profile.city ||
      editDraft.hometown !== profile.hometown ||
      editDraft.heightCm !== profile.heightCm ||
      editDraft.bodyType !== profile.bodyType ||
      editDraft.preferredContactPlatform !== profile.preferredContactPlatform ||
      editDraft.phoneNumber !== profile.phoneNumber ||
      editDraft.instagramHandle !== profile.instagramHandle ||
      editDraft.bio !== profile.bio ||
      editDraft.characterTraits.join('|') !== profile.characterTraits.join('|') ||
      editDraft.interests.join('|') !== profile.interests.join('|'));

  useEffect(() => {
    onProfileDirtyChange?.(hasProfileDraftChanges);
  }, [hasProfileDraftChanges, onProfileDirtyChange]);

  useEffect(() => {
    return () => {
      onProfileDirtyChange?.(false);
    };
  }, [onProfileDirtyChange]);

  const formProfile = isEditingExistingProfile ? editDraft : profile;
  const updateFormProfile = (
    updater: UserSelfProfile | ((prev: UserSelfProfile) => UserSelfProfile)
  ) => {
    if (isEditingExistingProfile) {
      setEditDraft((prev) =>
        typeof updater === 'function' ? updater(prev) : updater
      );
    } else {
      onUpdateProfile(updater);
    }
  };

  const [regSubStep, setRegSubStep] = useState<1 | 2>(1);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [slideDir, setSlideDir] = useState<'next' | 'prev'>('next');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [alreadyRegisteredConflict, setAlreadyRegisteredConflict] = useState(false);
  const [isSealingVault, setIsSealingVault] = useState(false);

  // Adım geçişlerinde bayat hataları temizle ve sorular ekranında ilk boş sorudan devam et
  useEffect(() => {
    setValidationError(null);
    setOtpError(null);
    if (stepMode !== 'sorular') return;
    const firstPending = QUESTIONS.findIndex(
      (q) => !isSingleQuestionValid(q, answers[q.id])
    );
    setCurrentIndex(firstPending >= 0 ? firstPending : 0);
    // Yalnızca stepMode değiştiğinde konumlan
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepMode]);

  // E-posta 6 Haneli OTP Durumları (gerçek saat tabanlı — mobilde Mail uygulamasına geçilince donmaz)
  const [emailChallenge, setEmailChallenge] = useState<EmailOtpChallenge | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [sandboxPreviewCode, setSandboxPreviewCode] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpExpiresAtMs, setOtpExpiresAtMs] = useState<number>(0);
  const [otpCooldownUntilMs, setOtpCooldownUntilMs] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const cooldownByEmailRef = useRef<Record<string, number>>({});
  const isDispatchingRef = useRef(false);
  const isVerifyingRef = useRef(false);
  const isSealingRef = useRef(false);
  const otpInputRef = useRef<HTMLInputElement | null>(null);
  const [isDispatchingOtp, setIsDispatchingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);

  const otpCooldownSec = Math.max(0, Math.ceil((otpCooldownUntilMs - nowMs) / 1000));
  const otpExpirySec = Math.max(0, Math.ceil((otpExpiresAtMs - nowMs) / 1000));

  const maxAdultBirthDate = getMaxAdultBirthDateIso();
  const minAdultBirthDate = `${new Date().getFullYear() - 90}-01-01`;

  useEffect(() => {
    if (otpExpiresAtMs <= Date.now() && otpCooldownUntilMs <= Date.now()) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const syncNow = () => {
      const current = Date.now();
      setNowMs(current);
      if (current >= otpExpiresAtMs && current >= otpCooldownUntilMs && timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    syncNow();
    timer = setInterval(syncNow, 1000);
    window.addEventListener('focus', syncNow);
    document.addEventListener('visibilitychange', syncNow);
    return () => {
      if (timer !== null) clearInterval(timer);
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', syncNow);
    };
  }, [otpExpiresAtMs, otpCooldownUntilMs]);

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
  // E-POSTA 6 HANELİ OTP GÖNDERİM & DOĞRULAMA
  // =========================================================================
  const handleSendEmailOtp = async () => {
    if (isDispatchingRef.current || isVerifyingRef.current) return;
    setOtpError(null);
    setValidationError(null);
    setAlreadyRegisteredConflict(false);

    const cleanEmail = sanitizeEmail(formProfile.email);
    if (!isValidEmail(cleanEmail)) {
      setOtpError('Lütfen geçerli bir e-posta adresi gir.');
      return;
    }

    const activeCooldown = cooldownByEmailRef.current[cleanEmail] || 0;
    if (activeCooldown > Date.now()) {
      setOtpCooldownUntilMs(activeCooldown);
      setNowMs(Date.now());
      const rem = Math.ceil((activeCooldown - Date.now()) / 1000);
      setOtpError(`Yeni kod istemek için ${rem} saniye bekleyin.`);
      return;
    }

    isDispatchingRef.current = true;
    setIsDispatchingOtp(true);
    try {
      const resp = await issueSecureEmailOtpChallenge(cleanEmail, 'register');
      if (!resp.ok || !resp.challenge) {
        if (resp.alreadyRegistered) {
          setAlreadyRegisteredConflict(true);
        }
        setOtpError(resp.errorMessage || 'Doğrulama kodu gönderilemedi.');
        return;
      }
      const nextCooldown = Date.now() + 45_000;
      cooldownByEmailRef.current[cleanEmail] = nextCooldown;
      setEmailChallenge(resp.challenge);
      setSandboxPreviewCode(resp.sandboxPreviewCode || null);
      setOtpInput('');
      setOtpCooldownUntilMs(nextCooldown);
      setOtpExpiresAtMs(resp.challenge.expiresAtMs);
      setNowMs(Date.now());
      window.setTimeout(() => otpInputRef.current?.focus(), 60);
    } finally {
      isDispatchingRef.current = false;
      setIsDispatchingOtp(false);
    }
  };

  const handleVerifyEmailOtp = async () => {
    if (isVerifyingRef.current || isDispatchingRef.current) return;
    setOtpError(null);
    if (!emailChallenge) {
      setOtpError('Önce e-posta doğrulama kodu göndermelisin.');
      return;
    }

    const emailAtVerify = sanitizeEmail(formProfile.email);
    isVerifyingRef.current = true;
    setIsVerifyingOtp(true);
    try {
      const result = await verifyEmailOtpCode(
        emailChallenge,
        otpInput,
        emailAtVerify
      );
      setEmailChallenge(result.updatedChallenge);

      if (!result.verified) {
        if (result.updatedChallenge.lockedOut) {
          setSandboxPreviewCode(null);
          setOtpExpiresAtMs(0);
        }
        setOtpError(result.errorMessage || 'Doğrulama kodu hatalı.');
        return;
      }

      // Güvenlik ağı: Doğrulama anında bu e-postanın zaten aktif olduğu tespit edilirse
      // tekrar kayıt formunu KESİNLİKLE açma; açıkça "bu mail zaten aktif" uyarısı göster
      if (result.alreadyRegistered) {
        setAlreadyRegisteredConflict(true);
        setEmailChallenge(null);
        setSandboxPreviewCode(null);
        setOtpInput('');
        setOtpExpiresAtMs(0);
        setOtpError(
          'Bu e-posta adresi zaten aktif bir hesapta kayıtlı. Aynı e-posta ile tekrar kayıt olunamaz — lütfen "Giriş Yap" ekranından devam et.'
        );
        return;
      }

      setSandboxPreviewCode(null);
      setOtpInput('');
      setOtpExpiresAtMs(0);
      // Fonksiyonel güncelleyici: doğrulama sürerken kullanıcının girdiği ad/soyad/doğum tarihi silinmez
      updateFormProfile((prev) => {
        if (sanitizeEmail(prev.email) !== emailAtVerify) {
          return prev;
        }
        return {
          ...prev,
          emailVerified: true,
          smsVerified: true,
          emailVerificationId:
            result.verificationId || result.updatedChallenge.challengeId,
          emailVerificationProof: result.verificationProof,
        };
      });
    } finally {
      isVerifyingRef.current = false;
      setIsVerifyingOtp(false);
    }
  };

  // =========================================================================
  // DOĞRULAMALAR (1A -> 1B)
  // =========================================================================
  const validateSubStep1 = (): string | null => {
    if (!hasAtLeastTwoLetters(formProfile.firstName)) {
      return 'Lütfen adını gir (en az 2 harf).';
    }
    if (!hasAtLeastTwoLetters(formProfile.lastName)) {
      return 'Lütfen soyadını gir (en az 2 harf). Soyadın adaylara gösterilmez.';
    }
    if (!isValidAdultBirthDate(formProfile.birthDate)) {
      return 'Lütfen geçerli bir doğum tarihi seç (18–90 yaş aralığı zorunludur).';
    }
    if (!isValidEmail(formProfile.email)) {
      return 'Lütfen geçerli bir e-posta adresi gir.';
    }
    if (!formProfile.emailVerified) {
      return 'Devam etmek için e-posta adresini 6 haneli doğrulama koduyla onaylamalısın.';
    }
    return null;
  };

  const validateSubStep2 = (): string | null => {
    if (!formProfile.city.trim()) {
      return 'Lütfen yaşadığın şehri seç.';
    }
    if (!formProfile.hometown.trim()) {
      return 'Lütfen memleketini seç.';
    }
    if (
      formProfile.preferredContactPlatform === 'whatsapp' &&
      !isValidTurkishMobile(formProfile.phoneNumber)
    ) {
      return 'İletişim kanalı WhatsApp seçili olduğu için geçerli bir Türkiye cep telefonu numarası gir (05XX XXX XX XX).';
    }
    if (
      formProfile.preferredContactPlatform === 'instagram' &&
      !isValidInstagramHandle(formProfile.instagramHandle)
    ) {
      return 'İletişim kanalı Instagram seçili olduğu için geçerli bir kullanıcı adı gir.';
    }
    if (formProfile.characterTraits.length < 2) {
      return 'Lütfen seni tanımlayan en az 2 özellik seç.';
    }
    if (formProfile.interests.length < 2) {
      return 'Lütfen en az 2 ilgi alanı seç.';
    }
    if (!kvkkApproved) {
      return 'Devam etmek için KVKK açık rıza onayı gereklidir.';
    }
    return null;
  };

  const handleNextToSubStep2 = () => {
    const err = validateSubStep1();
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    setRegSubStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCompleteRegistrationAndStartQuestions = async () => {
    if (isSealingRef.current) return;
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

    setValidationError(null);
    setAlreadyRegisteredConflict(false);
    isSealingRef.current = true;
    setIsSealingVault(true);
    try {
      const calculatedAge = calculateAgeFromBirthDate(formProfile.birthDate);
      const effectivePhone =
        formProfile.preferredContactPlatform === 'whatsapp'
          ? formProfile.phoneNumber.trim()
          : '';
      const effectiveInstagram =
        formProfile.preferredContactPlatform === 'instagram'
          ? formProfile.instagramHandle.trim()
          : '';

      const nextProfile: UserSelfProfile = {
        ...formProfile,
        firstName: formProfile.firstName.trim(),
        lastName: formProfile.lastName.trim(),
        age: calculatedAge,
        phoneNumber: effectivePhone,
        whatsappNumber: effectivePhone,
        instagramHandle: effectiveInstagram,
        contactPreferenceConfirmed: true,
        registrationCompleted: true,
      };

      if (isEditingExistingProfile) {
        // Oturumu zaten açık üye profilini güncelliyor (yeni doğrulama kodu gerekmez)
        const updResp = await updateProfileOnTurkiyeServer(true, nextProfile);
        if (!updResp.ok) {
          if (updResp.sessionExpired) {
            onSessionExpired?.();
          }
          setValidationError(updResp.errorMessage || 'Profil güncellenemedi.');
          return;
        }
        await onProfileUpdated({
          ...nextProfile,
          gender: profile.gender,
          lookingFor: profile.lookingFor,
          serverAuthenticated: true,
        });
        return;
      }

      const serverResp = await registerUserOnTurkiyeServer(nextProfile, kvkkApproved);
      if (serverResp.errorMessage) {
        if (serverResp.proofExpired || serverResp.alreadyRegistered) {
          setEmailChallenge(null);
          setOtpInput('');
          setSandboxPreviewCode(null);
          setOtpExpiresAtMs(0);
          updateFormProfile((prev) => ({
            ...prev,
            emailVerified: false,
            smsVerified: false,
            emailVerificationId: undefined,
            emailVerificationProof: undefined,
            registrationCompleted: false,
          }));
          if (serverResp.proofExpired) {
            setRegSubStep(1);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }
        setValidationError(serverResp.errorMessage);
        if (serverResp.alreadyRegistered) {
          setAlreadyRegisteredConflict(true);
        }
        return;
      }

      const completedProfile: UserSelfProfile = {
        ...nextProfile,
        emailVerificationProof: undefined,
        ...(serverResp.aliasCode ? { aliasCode: serverResp.aliasCode } : {}),
        ...(serverResp.authenticated ? { serverAuthenticated: true } : {}),
      };
      onRegistrationComplete(completedProfile, serverResp.consentCode);
    } catch (err) {
      setValidationError(
        err instanceof Error
          ? err.message
          : 'Hesap oluşturulurken bir hata oluştu. Lütfen tekrar deneyin.'
      );
    } finally {
      isSealingRef.current = false;
      setIsSealingVault(false);
    }
  };

  const handleToggleCharacterTrait = (trait: string) => {
    setValidationError(null);
    updateFormProfile((prev) => {
      const exists = prev.characterTraits.includes(trait);
      const updatedTraits = exists
        ? prev.characterTraits.filter((t) => t !== trait)
        : [...prev.characterTraits, trait];
      return { ...prev, characterTraits: updatedTraits };
    });
  };

  const handleToggleInterest = (interest: string) => {
    setValidationError(null);
    updateFormProfile((prev) => {
      const exists = prev.interests.includes(interest);
      const updatedInterests = exists
        ? prev.interests.filter((i) => i !== interest)
        : [...prev.interests, interest];
      return { ...prev, interests: updatedInterests };
    });
  };

  const handleSelectContactPlatform = (platform: ContactPlatformChoice) => {
    setValidationError(null);
    updateFormProfile((prev) => ({
      ...prev,
      preferredContactPlatform: platform,
      contactPreferenceConfirmed: true,
    }));
  };

  const handleSelectMainOption = (optionId: string) => {
    setValidationError(null);
    // Hayalet alt-soru cevabı önleme: yeni seçime ait olmayan eski alt cevapları temizle
    const validFollowUpIds = new Set(
      currentQuestion.followUps
        .filter((f) => {
          if (optionId === 'prefer_not_to_say') {
            return f.mode === 'red_exclusion_multi';
          }
          return (
            f.triggerOptionIds.includes('*') ||
            f.triggerOptionIds.includes(optionId)
          );
        })
        .map((f) => f.id)
    );

    const prunedFollowUpSingle: Record<string, string> = {};
    for (const [k, v] of Object.entries(currentAnswer.followUpSingleAnswers)) {
      if (validFollowUpIds.has(k)) prunedFollowUpSingle[k] = v;
    }
    const prunedFollowUpCustom: Record<string, string> = {};
    for (const [k, v] of Object.entries(currentAnswer.followUpCustomTexts)) {
      if (validFollowUpIds.has(k)) prunedFollowUpCustom[k] = v;
    }

    onUpdateAnswer(currentQuestion.id, {
      ...currentAnswer,
      selectedOptionId: optionId,
      customOtherText: optionId === 'other_custom' ? currentAnswer.customOtherText : '',
      followUpSingleAnswers: prunedFollowUpSingle,
      followUpCustomTexts: prunedFollowUpCustom,
    });
  };

  const handleSelectFollowUpSingle = (followUpId: string, optionId: string) => {
    setValidationError(null);
    const nextCustomTexts = { ...currentAnswer.followUpCustomTexts };
    if (optionId !== 'other_custom') {
      delete nextCustomTexts[followUpId];
    }
    onUpdateAnswer(currentQuestion.id, {
      ...currentAnswer,
      followUpSingleAnswers: {
        ...currentAnswer.followUpSingleAnswers,
        [followUpId]: optionId,
      },
      followUpCustomTexts: nextCustomTexts,
    });
  };

  const handleToggleRedExclusion = (fBlock: FollowUpBlock, optionId: string) => {
    const blockOptionIds = new Set(fBlock.options.map((o) => o.id));
    const exists = currentAnswer.excludedRedIds.includes(optionId);
    const updatedRed = exists
      ? currentAnswer.excludedRedIds.filter((id) => id !== optionId)
      : [...currentAnswer.excludedRedIds, optionId];

    const nextFollowUpSingle = { ...currentAnswer.followUpSingleAnswers };
    if (updatedRed.some((id) => blockOptionIds.has(id))) {
      delete nextFollowUpSingle[fBlock.id];
    }

    onUpdateAnswer(currentQuestion.id, {
      ...currentAnswer,
      followUpSingleAnswers: nextFollowUpSingle,
      excludedRedIds: updatedRed,
    });
  };

  const handleSetRedBlockNeutralMode = (
    fBlock: FollowUpBlock,
    modeVal: 'no_restriction' | 'prefer_not_to_say'
  ) => {
    const blockOptionIds = new Set(fBlock.options.map((o) => o.id));
    const currentVal = currentAnswer.followUpSingleAnswers[fBlock.id];
    const nextFollowUpSingle = { ...currentAnswer.followUpSingleAnswers };

    if (currentVal === modeVal) {
      delete nextFollowUpSingle[fBlock.id];
    } else {
      nextFollowUpSingle[fBlock.id] = modeVal;
    }

    const cleanedRed = currentAnswer.excludedRedIds.filter(
      (id) => !blockOptionIds.has(id)
    );

    onUpdateAnswer(currentQuestion.id, {
      ...currentAnswer,
      followUpSingleAnswers: nextFollowUpSingle,
      excludedRedIds: cleanedRed,
    });
  };

  const handleGoNextQuestion = () => {
    if (isSavingAnswers) return;
    if (!isSingleQuestionValid(currentQuestion, currentAnswer)) {
      setValidationError('Devam etmek için bu sorudaki zorunlu seçimi tamamla.');
      return;
    }
    setValidationError(null);
    if (currentIndex < QUESTIONS.length - 1) {
      // İlk 9 soruluk kurulum sırasında her geçişte kademeli kayıt yap;
      // tüm sorular zaten tamamlanmışsa bitişte tek toplu kayıt yaparak hız sınırına takılma
      if (completedCount < QUESTIONS.length) {
        onAutoSaveAnswers?.();
      }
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
      setRegSubStep(2);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const isSubStep1Done = validateSubStep1() === null;
  const agePreview = calculateAgeFromBirthDate(formProfile.birthDate);
  const keepRegFlag = isEditingExistingProfile;

  return (
    <section className="max-w-2xl mx-auto px-4 sm:px-6 py-6 sm:py-10 animate-section-enter">
      {/* =================================================================== */}
      {/* ADIM 01: KAYIT AKIŞI (1A -> 1B)                                     */}
      {/* =================================================================== */}
      {stepMode === 'kayit' && (
        <div className="space-y-5">
          {/* Editoryal Alt-Adım Şeridi */}
          <div className="grid grid-cols-2 border border-[#E4E4E7] rounded-md bg-white overflow-hidden">
            {[
              {
                num: 1 as const,
                code: '1A',
                label: 'Kimlik & E-posta',
                unlocked: true,
                done: isSubStep1Done,
              },
              {
                num: 2 as const,
                code: '1B',
                label: 'Profil & İletişim',
                unlocked: isSubStep1Done,
                done: profile.registrationCompleted,
              },
            ].map((s, idx) => {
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
                  className={`py-3 px-2 sm:px-4 text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors ${
                    idx === 1 ? 'border-l border-[#E4E4E7]' : ''
                  } ${
                    isActive
                      ? 'bg-[#111113] text-white'
                      : s.done
                      ? 'bg-[#FFF1F2] text-[#B91C3C]'
                      : !s.unlocked
                      ? 'bg-[#F8F8FA] text-[#A1A1AA] cursor-not-allowed'
                      : 'bg-white text-[#52525B] hover:bg-[#F8F8FA]'
                  }`}
                >
                  <span className="font-mono text-[11px] opacity-75">{s.code}</span>
                  <span>{s.label}</span>
                  {!s.unlocked ? (
                    <Lock className="w-3 h-3 shrink-0" />
                  ) : s.done && !isActive ? (
                    <Check className="w-3.5 h-3.5 shrink-0" />
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* KART 1A: KİMLİK & E-POSTA DOĞRULAMA */}
          {regSubStep === 1 && (
            <div className="bg-white rounded-lg border border-[#E4E4E7] p-4 sm:p-8 space-y-6 animate-section-enter">
              <div className="border-b border-[#E5E7EB] pb-5 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#B91C3C]">
                    Adım 01 · Bu devirde bulmak zor.
                  </p>
                  <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#111113] mt-1">
                    Temel bilgilerin ve e-posta doğrulaması
                  </h1>
                  <p className="text-xs sm:text-sm text-[#52525B] mt-1.5">
                    Bu devirde iyi bir insan bulmak zor — bilgilerini doğrula, 9 net soruyla doğru eşleşmeye başla. Soyadın ve e-postan gizlidir.
                  </p>
                </div>
                {!profile.registrationCompleted && (
                  <button
                    type="button"
                    onClick={() => onGoToLogin(formProfile.email)}
                    className="text-xs font-semibold text-[#B91C3C] hover:underline whitespace-nowrap"
                  >
                    Zaten üyeyim →
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="reg-first-name"
                    className="flex items-center justify-between text-xs font-semibold text-[#111113] mb-1.5"
                  >
                    <span>
                      İsim{' '}
                      <span className="font-normal text-[#B91C3C]">(Zorunlu)</span>
                    </span>
                    {hasAtLeastTwoLetters(formProfile.firstName) && (
                      <Check className="w-3.5 h-3.5 text-[#B91C3C]" />
                    )}
                  </label>
                  <input
                    id="reg-first-name"
                    type="text"
                    maxLength={30}
                    autoComplete="given-name"
                    value={formProfile.firstName}
                    onChange={(e) => {
                      setValidationError(null);
                      const nextName = sanitizePersonName(e.target.value, 30);
                      updateFormProfile((prev) => ({
                        ...prev,
                        firstName: nextName,
                        registrationCompleted: keepRegFlag,
                      }));
                    }}
                    placeholder="Örn: Can"
                    className="w-full px-3.5 py-2.5 text-base sm:text-sm rounded-md border border-[#D4D4D8] bg-[#F8F8FA] text-[#111113] focus:outline-none focus:border-[#111113] focus:bg-white transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-last-name"
                    className="flex items-center justify-between text-xs font-semibold text-[#111113] mb-1.5"
                  >
                    <span>
                      Soy İsim{' '}
                      <span className="font-normal text-[#71717A]">(Zorunlu · Gizli)</span>
                    </span>
                    {hasAtLeastTwoLetters(formProfile.lastName) && (
                      <Check className="w-3.5 h-3.5 text-[#B91C3C]" />
                    )}
                  </label>
                  <input
                    id="reg-last-name"
                    type="text"
                    maxLength={35}
                    autoComplete="family-name"
                    value={formProfile.lastName}
                    onChange={(e) => {
                      setValidationError(null);
                      const nextLast = sanitizePersonName(e.target.value, 35);
                      updateFormProfile((prev) => ({
                        ...prev,
                        lastName: nextLast,
                        registrationCompleted: keepRegFlag,
                      }));
                    }}
                    placeholder="Örn: Yılmaz"
                    className="w-full px-3.5 py-2.5 text-base sm:text-sm rounded-md border border-[#D4D4D8] bg-[#F8F8FA] text-[#111113] focus:outline-none focus:border-[#111113] focus:bg-white transition-colors"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="reg-birth-date"
                    className="flex items-center justify-between text-xs font-semibold text-[#111113] mb-1.5"
                  >
                    <span>Doğum Tarihi (18+ Zorunlu)</span>
                    {formProfile.birthDate && isValidAdultBirthDate(formProfile.birthDate) ? (
                      <span className="text-[11px] font-semibold text-[#B91C3C]">
                        {agePreview} yaş
                      </span>
                    ) : formProfile.birthDate ? (
                      <span className="text-[11px] font-semibold text-[#991B1B]">
                        18–90 yaş aralığı zorunludur
                      </span>
                    ) : null}
                  </label>
                  <input
                    id="reg-birth-date"
                    type="date"
                    max={maxAdultBirthDate}
                    min={minAdultBirthDate}
                    value={formProfile.birthDate}
                    onChange={(e) => {
                      setValidationError(null);
                      const nextBirth = e.target.value;
                      updateFormProfile((prev) => ({
                        ...prev,
                        birthDate: nextBirth,
                        age: calculateAgeFromBirthDate(nextBirth),
                        registrationCompleted: keepRegFlag,
                      }));
                    }}
                    className="w-full min-h-[44px] min-w-0 px-3.5 py-2.5 text-base sm:text-sm rounded-md border border-[#D4D4D8] bg-[#F8F8FA] text-[#111113] focus:outline-none focus:border-[#111113] focus:bg-white transition-colors"
                  />
                </div>
              </div>

              {/* E-posta Adresi & 6 Haneli Doğrulama Kodu */}
              <div className="p-4 sm:p-5 rounded-md bg-[#F8F8FA] border border-[#E4E4E7] space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="reg-email" className="text-xs font-semibold text-[#111113]">
                    E-posta Adresi ve 6 Haneli Doğrulama Kodu{' '}
                    <span className="font-normal text-[#B91C3C]">(Zorunlu)</span>
                  </label>
                  {formProfile.emailVerified && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C3C]">
                      <Check className="w-3.5 h-3.5" />
                      <span>Doğrulandı</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <input
                    id="reg-email"
                    type="email"
                    maxLength={100}
                    autoComplete="email"
                    disabled={isEditingExistingProfile || isDispatchingOtp || isVerifyingOtp}
                    value={formProfile.email}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        !formProfile.emailVerified &&
                        !isDispatchingOtp &&
                        !isVerifyingOtp &&
                        otpCooldownSec === 0 &&
                        isValidEmail(formProfile.email)
                      ) {
                        e.preventDefault();
                        void handleSendEmailOtp();
                      }
                    }}
                    onChange={(e) => {
                      if (isEditingExistingProfile) return;
                      const nextEmail = sanitizeEmail(e.target.value);
                      setValidationError(null);
                      setOtpError(null);
                      setAlreadyRegisteredConflict(false);
                      setOtpCooldownUntilMs(cooldownByEmailRef.current[nextEmail] || 0);
                      setNowMs(Date.now());
                      if (emailChallenge && nextEmail !== emailChallenge.normalizedEmail) {
                        setEmailChallenge(null);
                        setOtpInput('');
                        setSandboxPreviewCode(null);
                        setOtpExpiresAtMs(0);
                      }
                      updateFormProfile((prev) => ({
                        ...prev,
                        email: nextEmail,
                        emailVerified: false,
                        smsVerified: false,
                        emailVerificationId: undefined,
                        emailVerificationProof: undefined,
                        registrationCompleted: false,
                      }));
                    }}
                    placeholder="ornek@eposta.com"
                    className={`flex-1 px-3.5 py-2.5 text-base sm:text-sm rounded-md border border-[#D4D4D8] font-medium text-[#111113] focus:outline-none focus:border-[#111113] ${
                      isEditingExistingProfile
                        ? 'bg-[#E5E7EB] text-[#52525B] cursor-not-allowed'
                        : 'bg-white'
                    }`}
                  />

                  {!formProfile.emailVerified && (
                    <button
                      type="button"
                      disabled={
                        isDispatchingOtp ||
                        isVerifyingOtp ||
                        otpCooldownSec > 0 ||
                        !isValidEmail(formProfile.email)
                      }
                      onClick={handleSendEmailOtp}
                      className="px-4 py-2.5 rounded-md bg-[#111113] hover:bg-[#27272A] disabled:opacity-40 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                    >
                      {isDispatchingOtp
                        ? 'Gönderiliyor...'
                        : otpCooldownSec > 0
                        ? `Yeni Kod (${otpCooldownSec}s)`
                        : emailChallenge
                        ? 'Yeni Kod Gönder'
                        : 'Kod Gönder'}
                    </button>
                  )}
                </div>

                {!formProfile.emailVerified && (
                  <>
                    {sandboxPreviewCode && emailChallenge && !emailChallenge.lockedOut && (
                      <div className="p-3 rounded-md bg-[#111113] text-[#F7F7F9] flex flex-wrap items-center justify-between gap-3 text-xs animate-section-enter">
                        <div>
                          <span className="text-[10px] uppercase tracking-[0.12em] text-[#A1A1AA] block">
                            Test Doğrulama Kodu
                          </span>
                          <span className="font-mono text-sm font-semibold tracking-widest">
                            {sandboxPreviewCode}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setOtpInput(sandboxPreviewCode)}
                          className="px-3 py-1.5 rounded border border-white/25 hover:bg-white/10 text-white text-xs font-medium shrink-0"
                        >
                          Kodu Doldur
                        </button>
                      </div>
                    )}

                    {emailChallenge && !emailChallenge.lockedOut && (
                      <div className="space-y-2.5 pt-1 animate-section-enter">
                        {!sandboxPreviewCode && (
                          <p className="text-xs text-[#B91C3C] bg-[#FFF1F2] border border-[#FECDD3] rounded-md px-3 py-2">
                            6 haneli kod <strong>{emailChallenge.normalizedEmail}</strong> adresine gönderildi. Gelen kutusu veya Gereksiz/Spam klasörünü kontrol et.
                          </p>
                        )}
                        <div className="flex items-center justify-between text-[11px] text-[#71717A]">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Kalan süre: {otpExpirySec} sn</span>
                          </span>
                          <span>
                            Kalan hak:{' '}
                            {Math.max(
                              0,
                              emailChallenge.maxAttempts - emailChallenge.attempts
                            )}{' '}
                            / {emailChallenge.maxAttempts}
                          </span>
                        </div>
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                          <input
                            ref={otpInputRef}
                            id="reg-otp"
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            aria-label="6 haneli e-posta doğrulama kodu"
                            maxLength={6}
                            disabled={isVerifyingOtp || isDispatchingOtp}
                            value={otpInput}
                            onKeyDown={(e) => {
                              if (
                                e.key === 'Enter' &&
                                !isVerifyingOtp &&
                                !isDispatchingOtp &&
                                otpInput.length === 6 &&
                                otpExpirySec > 0
                              ) {
                                e.preventDefault();
                                void handleVerifyEmailOtp();
                              }
                            }}
                            onChange={(e) => {
                              setOtpError(null);
                              setOtpInput(
                                e.target.value.replace(/\D/g, '').slice(0, 6)
                              );
                            }}
                            placeholder="6 Haneli Kod"
                            className="flex-1 px-3.5 py-2.5 rounded-md border border-[#D4D4D8] bg-white font-mono text-base tracking-[0.28em] font-semibold text-center text-[#111113] focus:outline-none focus:border-[#B91C3C] disabled:opacity-60"
                          />
                          <button
                            type="button"
                            disabled={
                              isVerifyingOtp ||
                              isDispatchingOtp ||
                              otpInput.length !== 6 ||
                              otpExpirySec === 0
                            }
                            onClick={handleVerifyEmailOtp}
                            className="px-5 py-2.5 rounded-md bg-[#B91C3C] hover:bg-[#9F1239] disabled:opacity-45 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                          >
                            {isVerifyingOtp ? 'Doğrulanıyor...' : 'Kodu Doğrula'}
                          </button>
                        </div>

                        {otpExpirySec === 0 && (
                          <div className="p-2.5 rounded-md bg-[#FAF5EB] border border-[#E6D6B5] text-xs text-[#5C3D0E]">
                            Kodun süresi doldu. Yukarıdan <strong>Yeni Kod Gönder</strong> butonuna tıkla.
                          </div>
                        )}
                      </div>
                    )}

                    {otpError && (
                      <div
                        role="alert"
                        className="p-3 rounded-md bg-[#FDF2F2] border border-[#F2CACA] text-xs text-[#991B1B] space-y-2.5"
                      >
                        <p>{otpError}</p>
                        {alreadyRegisteredConflict && (
                          <button
                            type="button"
                            onClick={() => onGoToLogin(formProfile.email)}
                            className="px-3.5 py-2 rounded-md bg-[#111113] hover:bg-[#27272A] text-white text-xs font-semibold transition-colors"
                          >
                            Bu E-posta ile Giriş Yap →
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              {hasProfileDraftChanges && (
                <p className="text-xs text-[#8C5B1A] bg-[#FAF5EB] border border-[#E6D6B5] rounded-md px-3.5 py-2.5">
                  Kaydedilmemiş profil değişikliklerin var — kalıcı olması için “Değişiklikleri Kaydet” butonuna tıkla.
                </p>
              )}

              {validationError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-md bg-[#FDF2F2] border border-[#F2CACA] text-xs text-[#991B1B] space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{validationError}</span>
                  </div>
                  {alreadyRegisteredConflict && (
                    <button
                      type="button"
                      onClick={() => onGoToLogin(formProfile.email)}
                      className="px-3.5 py-2 rounded-md bg-[#111113] hover:bg-[#27272A] text-white text-xs font-semibold transition-colors"
                    >
                      Bu E-posta ile Giriş Yap →
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                {isEditingExistingProfile && (
                  <button
                    type="button"
                    disabled={isSealingVault}
                    onClick={handleCompleteRegistrationAndStartQuestions}
                    className="flex-1 py-3.5 px-5 rounded-md bg-[#B91C3C] hover:bg-[#9F1239] disabled:opacity-55 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>
                      {isSealingVault
                        ? 'Kaydediliyor...'
                        : 'Değişiklikleri Kaydet'}
                    </span>
                    <Check className="w-4 h-4 shrink-0" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleNextToSubStep2}
                  className={`flex-1 py-3.5 px-6 rounded-md text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                    !isEditingExistingProfile && isSubStep1Done
                      ? 'bg-[#B91C3C] hover:bg-[#9F1239] text-white'
                      : 'bg-[#111113] hover:bg-[#27272A] text-white'
                  }`}
                >
                  <span>Devam Et: Profil ve İletişim Tercihi</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* KART 1B: PROFİL, ŞEHİR & İLETİŞİM KANALI */}
          {regSubStep === 2 && (
            <div className="bg-white rounded-lg border border-[#E4E4E7] p-4 sm:p-8 space-y-6 animate-section-enter">
              <div className="border-b border-[#E5E7EB] pb-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#B91C3C]">
                  Adım 01 · Profil Bilgilerin
                </p>
                <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#111113] mt-1">
                  Kendini kısaca tanıt
                </h1>
                <p className="text-xs sm:text-sm text-[#52525B] mt-1.5">
                  Aday kartında görünecek temel bilgilerini ve karşılıklı eşleşmede açılacak iletişim kanalını seç.
                </p>
              </div>

              {/* Cinsiyet */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="block text-xs font-semibold text-[#111113]">
                    Cinsiyetin{' '}
                    <span className="font-normal text-[#B91C3C]">(Zorunlu)</span>
                  </label>
                  {isEditingExistingProfile && (
                    <span className="text-[11px] text-[#71717A] inline-flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      <span>Kayıt sonrası güvenlik nedeniyle kilitlidir</span>
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { val: 'erkek' as const, label: 'Erkek', sub: 'Kadın adaylarla eşleş' },
                    { val: 'kadin' as const, label: 'Kadın', sub: 'Erkek adaylarla eşleş' },
                  ].map((g) => {
                    const active = formProfile.gender === g.val;
                    return (
                      <button
                        key={g.val}
                        type="button"
                        disabled={isEditingExistingProfile}
                        onClick={() => {
                          if (isEditingExistingProfile) return;
                          updateFormProfile((prev) => ({
                            ...prev,
                            gender: g.val,
                            lookingFor: g.val === 'erkek' ? 'kadin' : 'erkek',
                          }));
                        }}
                        className={`p-3.5 rounded-md border text-left transition-colors ${
                          active
                            ? 'border-[#111113] bg-[#111113] text-white'
                            : 'border-[#D4D4D8] bg-[#F8F8FA] text-[#111113] hover:border-[#111113]'
                        } ${isEditingExistingProfile ? 'opacity-75 cursor-not-allowed' : ''}`}
                      >
                        <div className="text-sm font-semibold">{g.label}</div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            active ? 'text-[#C8C3BA]' : 'text-[#71717A]'
                          }`}
                        >
                          {g.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Şehir & Memleket */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="reg-city"
                    className="block text-xs font-semibold text-[#111113] mb-1.5"
                  >
                    Yaşadığın Şehir{' '}
                    <span className="font-normal text-[#B91C3C]">(Zorunlu)</span>
                  </label>
                  <select
                    id="reg-city"
                    value={formProfile.city}
                    onChange={(e) => {
                      setValidationError(null);
                      const nextCity = e.target.value;
                      updateFormProfile((prev) => ({
                        ...prev,
                        city: nextCity,
                        registrationCompleted: keepRegFlag,
                      }));
                    }}
                    className="w-full px-3.5 py-2.5 text-base sm:text-sm rounded-md border border-[#D4D4D8] bg-[#F8F8FA] text-[#111113] focus:outline-none focus:border-[#111113] focus:bg-white"
                  >
                    <option value="">Şehir seçiniz...</option>
                    {TURKIYE_ILLER.map((il) => (
                      <option key={`sehir-${il}`} value={il}>
                        {il}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="reg-hometown"
                    className="block text-xs font-semibold text-[#111113] mb-1.5"
                  >
                    Memleketin{' '}
                    <span className="font-normal text-[#B91C3C]">(Zorunlu)</span>
                  </label>
                  <select
                    id="reg-hometown"
                    value={formProfile.hometown}
                    onChange={(e) => {
                      setValidationError(null);
                      const nextHome = e.target.value;
                      updateFormProfile((prev) => ({
                        ...prev,
                        hometown: nextHome,
                        registrationCompleted: keepRegFlag,
                      }));
                    }}
                    className="w-full px-3.5 py-2.5 text-base sm:text-sm rounded-md border border-[#D4D4D8] bg-[#F8F8FA] text-[#111113] focus:outline-none focus:border-[#111113] focus:bg-white"
                  >
                    <option value="">Memleket seçiniz...</option>
                    {TURKIYE_ILLER.map((il) => (
                      <option key={`memleket-${il}`} value={il}>
                        {il}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Boy & Fiziksel Yapı */}
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="reg-height" className="text-xs font-semibold text-[#111113]">
                      Boyun
                    </label>
                    <span className="font-mono text-xs font-semibold text-[#B91C3C]">
                      {formProfile.heightCm} cm
                    </span>
                  </div>
                  <input
                    id="reg-height"
                    type="range"
                    min={145}
                    max={215}
                    value={formProfile.heightCm}
                    onChange={(e) => {
                      const nextH = Number(e.target.value);
                      updateFormProfile((prev) => ({
                        ...prev,
                        heightCm: nextH,
                      }));
                    }}
                    className="w-full accent-[#B91C3C] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-[#71717A] mt-0.5 font-mono">
                    <span>145 cm</span>
                    <span>180 cm</span>
                    <span>215 cm</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111113] mb-2">
                    Fiziksel Yapın
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {AVAILABLE_BODY_TYPES.map((bt) => {
                      const active = formProfile.bodyType === bt;
                      return (
                        <button
                          key={bt}
                          type="button"
                          onClick={() => updateFormProfile((prev) => ({ ...prev, bodyType: bt }))}
                          className={`px-3.5 py-2 rounded-md text-xs font-medium border transition-colors ${
                            active
                              ? 'border-[#111113] bg-[#111113] text-white'
                              : 'border-[#D4D4D8] bg-white text-[#3F3F46] hover:border-[#111113]'
                          }`}
                        >
                          {bt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* İletişim Kanalı Tercihi */}
              <div className="p-4 sm:p-5 rounded-md bg-[#F8F8FA] border border-[#E4E4E7] space-y-3.5">
                <div>
                  <h2 className="text-xs sm:text-sm font-semibold text-[#111113]">
                    Karşılıklı eşleşmede hangi kanaldan iletişim kurulsun?
                  </h2>
                  <p className="text-xs text-[#71717A] mt-0.5">
                    İletişim bilgin yalnızca iki taraf da onay verdiğinde seçtiğin tek kanal üzerinden açılır.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                  {[
                    { id: 'whatsapp' as const, label: 'WhatsApp', icon: Phone },
                    { id: 'instagram' as const, label: 'Instagram', icon: Instagram },
                    { id: 'email' as const, label: 'E-posta', icon: Mail },
                  ].map((ch) => {
                    const Icon = ch.icon;
                    const selected = formProfile.preferredContactPlatform === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => handleSelectContactPlatform(ch.id)}
                        className={`py-2.5 px-1.5 sm:px-3 rounded-md border text-[11px] sm:text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 transition-colors ${
                          selected
                            ? 'border-[#B91C3C] bg-[#B91C3C] text-white'
                            : 'border-[#D4D4D8] bg-white text-[#3F3F46] hover:border-[#111113]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{ch.label}</span>
                      </button>
                    );
                  })}
                </div>

                {formProfile.preferredContactPlatform === 'whatsapp' && (
                  <div>
                    <label
                      htmlFor="reg-phone"
                      className="block text-xs font-semibold text-[#3F3F46] mb-1"
                    >
                      WhatsApp / Cep Telefonu Numaran{' '}
                      <span className="font-normal text-[#71717A]">(Zorunlu)</span>
                    </label>
                    <input
                      id="reg-phone"
                      type="tel"
                      inputMode="tel"
                      maxLength={22}
                      autoComplete="tel"
                      value={formProfile.phoneNumber}
                      onChange={(e) => {
                        setValidationError(null);
                        const formatted = formatTurkishMobileInput(e.target.value);
                        updateFormProfile((prev) => ({
                          ...prev,
                          phoneNumber: formatted,
                          whatsappNumber: formatted,
                        }));
                      }}
                      placeholder="0532 123 45 67"
                      className="w-full px-3.5 py-2.5 text-base sm:text-sm rounded-md border border-[#D4D4D8] bg-white font-mono font-medium text-[#111113] focus:outline-none focus:border-[#111113]"
                    />
                  </div>
                )}

                {formProfile.preferredContactPlatform === 'instagram' && (
                  <div>
                    <label
                      htmlFor="reg-instagram"
                      className="block text-xs font-semibold text-[#3F3F46] mb-1"
                    >
                      Instagram Kullanıcı Adın{' '}
                      <span className="font-normal text-[#71717A]">(Zorunlu)</span>
                    </label>
                    <input
                      id="reg-instagram"
                      type="text"
                      maxLength={120}
                      value={formProfile.instagramHandle}
                      onChange={(e) => {
                        setValidationError(null);
                        const cleanIg = sanitizeInstagramHandle(e.target.value);
                        updateFormProfile((prev) => ({
                          ...prev,
                          instagramHandle: cleanIg,
                        }));
                      }}
                      placeholder="kullanici_adin"
                      className="w-full px-3.5 py-2.5 text-base sm:text-sm rounded-md border border-[#D4D4D8] bg-white text-[#111113] focus:outline-none focus:border-[#111113]"
                    />
                  </div>
                )}

                {formProfile.preferredContactPlatform === 'email' && (
                  <div className="px-3.5 py-2.5 rounded-md bg-white border border-[#D4D4D8] text-xs text-[#3F3F46]">
                    Karşılıklı eşleşmede doğruladığın e-posta adresin paylaşılır:{' '}
                    <strong className="text-[#111113]">{formProfile.email}</strong>
                  </div>
                )}
              </div>

              {/* Kişisel Özellikler */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-semibold text-[#111113]">
                    Seni Tanımlayan Özellikler{' '}
                    <span className="font-normal text-[#B91C3C]">(Zorunlu)</span>
                  </label>
                  <span className="text-[11px] text-[#71717A]">
                    {formProfile.characterTraits.length} seçildi (en az 2)
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {AVAILABLE_CHARACTER_TRAITS.map((trait) => {
                    const selected = formProfile.characterTraits.includes(trait);
                    return (
                      <button
                        key={trait}
                        type="button"
                        onClick={() => handleToggleCharacterTrait(trait)}
                        className={`px-3 py-1.5 rounded-md border text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[#111113] bg-[#111113] text-white'
                            : 'border-[#E4E4E7] bg-white text-[#52525B] hover:border-[#111113]'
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
                  <label className="text-xs font-semibold text-[#111113]">
                    İlgi Alanların{' '}
                    <span className="font-normal text-[#B91C3C]">(Zorunlu)</span>
                  </label>
                  <span className="text-[11px] text-[#B91C3C] font-medium">
                    {formProfile.interests.length} seçildi (en az 2)
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {AVAILABLE_INTERESTS.map((interest) => {
                    const selected = formProfile.interests.includes(interest);
                    return (
                      <button
                        key={interest}
                        type="button"
                        onClick={() => handleToggleInterest(interest)}
                        className={`px-3 py-1.5 rounded-md border text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[#B91C3C] bg-[#B91C3C] text-white'
                            : 'border-[#FECDD3] bg-[#FFF1F2] text-[#B91C3C] hover:border-[#B91C3C]'
                        }`}
                      >
                        {interest}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Kendinden Bahsetmek İster Misin? (Zorunlu Değil / İsteğe Bağlı) */}
              <div className="pt-1">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="profile-bio-optional"
                    className="text-xs font-semibold text-[#111113]"
                  >
                    Kendinden kısaca bahsetmek ister misin?{' '}
                    <span className="font-normal text-[#71717A]">(Zorunlu Değil)</span>
                  </label>
                  <span className="font-mono text-[11px] text-[#71717A] shrink-0">
                    {formProfile.bio.length} / 240
                  </span>
                </div>
                <textarea
                  id="profile-bio-optional"
                  rows={3}
                  maxLength={240}
                  value={formProfile.bio}
                  onChange={(e) => {
                    setValidationError(null);
                    const nextBio = sanitizeUserText(e.target.value, 240, true);
                    updateFormProfile((prev) => ({
                      ...prev,
                      bio: nextBio,
                    }));
                  }}
                  placeholder="İsteğe bağlı: Günlük yaşamından, değerlerinden veya seni mutlu eden şeylerden kısaca bahsedebilirsin..."
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm rounded-md border border-[#D4D4D8] bg-[#F8F8FA] text-[#111113] focus:outline-none focus:border-[#111113] focus:bg-white transition-colors resize-none"
                />
                <p className="text-[11px] text-[#71717A] mt-1">
                  Boş bırakabilirsin. Yazarsan aday kartında kısa tanıtım olarak görünür; gizliliğin için telefon, e-posta veya Instagram yazma.
                </p>
              </div>

              {/* İlk Girişte Alınmış KVKK Onayı Doğrulama Satırı */}
              <div className="px-4 py-3 rounded-md bg-[#F8F8FA] border border-[#E4E4E7] flex flex-wrap items-center justify-between gap-2 text-xs text-[#52525B]">
                <span className="inline-flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-[#B91C3C] shrink-0" />
                  <span>
                    KVKK açık rıza ve 18+ üyelik şartları onaylandı
                    {kvkkConsentId ? ` (${kvkkConsentId})` : ''}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={onRequestKvkkModal}
                  className="font-semibold text-[#B91C3C] hover:underline whitespace-nowrap"
                >
                  Metni İncele
                </button>
              </div>

              {hasProfileDraftChanges && (
                <p className="text-xs text-[#8C5B1A] bg-[#FAF5EB] border border-[#E6D6B5] rounded-md px-3.5 py-2.5">
                  Kaydedilmemiş profil değişikliklerin var — kalıcı olması için “Değişiklikleri Kaydet” butonuna tıkla.
                </p>
              )}

              {validationError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-md bg-[#FDF2F2] border border-[#F2CACA] text-xs text-[#991B1B] space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{validationError}</span>
                  </div>
                  {alreadyRegisteredConflict && (
                    <button
                      type="button"
                      onClick={() => onGoToLogin(formProfile.email)}
                      className="px-3.5 py-2 rounded-md bg-[#111113] text-white text-xs font-semibold"
                    >
                      Giriş Yap Ekranına Geç →
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setValidationError(null);
                    setRegSubStep(1);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="px-4 py-3.5 rounded-md border border-[#D4D4D8] text-[#3F3F46] hover:border-[#111113] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Geri</span>
                </button>
                <button
                  type="button"
                  disabled={isSealingVault}
                  onClick={handleCompleteRegistrationAndStartQuestions}
                  className="flex-1 py-3.5 px-5 rounded-md bg-[#B91C3C] hover:bg-[#9F1239] disabled:opacity-55 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <span>
                    {isSealingVault
                      ? isEditingExistingProfile
                        ? 'Profilin Güncelleniyor...'
                        : 'Hesabın Oluşturuluyor...'
                      : isEditingExistingProfile
                      ? 'Değişiklikleri Kaydet'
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
      {/* ADIM 02: 9 SORULUK UYUM VE KIRMIZI ÇİZGİ TESTİ                      */}
      {/* =================================================================== */}
      {stepMode === 'sorular' && profile.registrationCompleted && (
        <div className="space-y-5 animate-section-enter">
          {/* Sade Numaralı İlerleme Şeridi */}
          <div className="bg-white rounded-lg border border-[#E4E4E7] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#111113]">
                Soru {currentIndex + 1} / {QUESTIONS.length} ·{' '}
                <span className="text-[#52525B] font-normal">
                  {currentQuestion.categoryLabel}
                </span>
              </span>
              <div className="flex items-center gap-3 text-xs">
                {totalPoolCount > 0 && (
                  <span className="text-[#52525B]">
                    Uyumlu havuz:{' '}
                    <strong className="text-[#111113]">
                      {compatibleCandidatesCount} / {totalPoolCount}
                    </strong>
                  </span>
                )}
                <span className="font-mono font-semibold text-[#B91C3C]">
                  %{progressPercent}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-9 gap-1 sm:gap-1.5">
              {QUESTIONS.map((q, idx) => {
                const isDone = isSingleQuestionValid(q, answers[q.id]);
                const isCurrent = idx === currentIndex;
                const unlocked = isQuestionUnlocked(idx);
                return (
                  <button
                    key={q.id}
                    type="button"
                    disabled={!unlocked}
                    aria-current={isCurrent ? 'step' : undefined}
                    onClick={() => {
                      if (!unlocked) return;
                      setValidationError(null);
                      setSlideDir(idx >= currentIndex ? 'next' : 'prev');
                      setCurrentIndex(idx);
                    }}
                    title={
                      !unlocked
                        ? 'Önceki soruyu yanıtlamadan bu soruya geçemezsin.'
                        : `${idx + 1}. ${q.categoryLabel}`
                    }
                    className={`h-9 sm:h-8 rounded text-xs font-mono font-semibold transition-colors flex items-center justify-center ${
                      isCurrent
                        ? 'bg-[#111113] text-white'
                        : isDone
                        ? 'bg-[#FFF1F2] text-[#B91C3C] border border-[#FECDD3]'
                        : !unlocked
                        ? 'bg-[#F3F4F6] text-[#A1A1AA] cursor-not-allowed select-none'
                        : 'bg-[#F8F8FA] text-[#52525B] border border-[#E4E4E7] hover:border-[#111113]'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tek ve Ferah Editoryal Soru Kartı */}
          <div
            key={currentQuestion.id}
            className={`bg-white rounded-lg border border-[#E4E4E7] p-4 sm:p-8 space-y-7 ${
              slideDir === 'next' ? 'animate-question-next' : 'animate-question-prev'
            }`}
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#B91C3C]">
                  Soru {currentQuestion.code} / 09
                </p>
                <span className="font-mono text-[11px] font-semibold text-[#111113] border border-[#D4D4D8] bg-[#F8F8FA] px-2 py-0.5 rounded">
                  Zorunlu
                </span>
              </div>
              <h2 className="font-serif text-xl sm:text-2xl font-bold text-[#111113] leading-snug mt-1.5">
                {currentQuestion.prompt}
              </h2>
              <p className="text-xs sm:text-sm text-[#71717A] mt-1.5">
                {currentQuestion.helperText}
              </p>

              <div className="flex flex-wrap gap-2 mt-5">
                {currentQuestion.options.map((opt) => {
                  const isSelected = currentAnswer.selectedOptionId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectMainOption(opt.id)}
                      className={`px-4 py-2.5 min-h-[42px] rounded-md text-xs sm:text-sm font-medium border transition-colors flex items-center gap-2 ${
                        isSelected
                          ? 'border-[#111113] bg-[#111113] text-white'
                          : 'border-[#D4D4D8] bg-white text-[#111113] hover:border-[#111113]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}

                {currentQuestion.allowCustomOther && (
                  <button
                    type="button"
                    onClick={() => handleSelectMainOption('other_custom')}
                    className={`px-4 py-2.5 min-h-[42px] rounded-md text-xs sm:text-sm font-medium border transition-colors flex items-center gap-1.5 ${
                      currentAnswer.selectedOptionId === 'other_custom'
                        ? 'border-[#111113] bg-[#111113] text-white'
                        : 'border-dashed border-[#A1A1AA] bg-[#F8F8FA] text-[#3F3F46] hover:border-[#111113]'
                    }`}
                  >
                    <PlusCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Diğer</span>
                  </button>
                )}

                {currentQuestion.allowPreferNotToSay && (
                  <button
                    type="button"
                    onClick={() => handleSelectMainOption('prefer_not_to_say')}
                    className={`px-4 py-2.5 min-h-[42px] rounded-md text-xs sm:text-sm font-medium border transition-colors flex items-center gap-1.5 ${
                      currentAnswer.selectedOptionId === 'prefer_not_to_say'
                        ? 'border-[#52525B] bg-[#52525B] text-white'
                        : 'border-[#E4E4E7] bg-[#F3F4F6] text-[#52525B] hover:border-[#52525B]'
                    }`}
                  >
                    <EyeOff className="w-3.5 h-3.5 shrink-0" />
                    <span>Bahsetmek İstemiyorum</span>
                  </button>
                )}
              </div>

              {currentAnswer.selectedOptionId === 'prefer_not_to_say' && (
                <p className="mt-3 text-xs text-[#71717A] bg-[#F8F8FA] border border-[#E5E7EB] rounded-md px-3.5 py-2.5">
                  Not: Karşılıklı eşleşme olduğunda, bu konuda “Bahsetmek İstemiyorum” seçeneğini işaretlediğin karşı tarafa şeffaf biçimde bildirilir.
                </p>
              )}

              {currentAnswer.selectedOptionId === 'other_custom' && (
                <div className="mt-3">
                  <input
                    type="text"
                    aria-label="Kendi cevabını yaz"
                    maxLength={140}
                    value={currentAnswer.customOtherText || ''}
                    onChange={(e) =>
                      onUpdateAnswer(currentQuestion.id, {
                        ...currentAnswer,
                        customOtherText: sanitizeUserText(e.target.value, 140),
                      })
                    }
                    placeholder="Kendi cevabını yaz..."
                    className="w-full px-3.5 py-2.5 rounded-md border border-[#D4D4D8] bg-[#F8F8FA] text-base sm:text-sm text-[#111113] focus:outline-none focus:border-[#111113] focus:bg-white"
                  />
                </div>
              )}
            </div>

            {/* Alt Sorular ve Kırmızı Çizgiler */}
            {activeFollowUps.map((fBlock: FollowUpBlock) => {
              const isRedMode = fBlock.mode === 'red_exclusion_multi';
              const selectedSingle =
                currentAnswer.followUpSingleAnswers[fBlock.id] || '';
              const redCountForBlock = isRedMode
                ? fBlock.options.filter((o) =>
                    currentAnswer.excludedRedIds.includes(o.id)
                  ).length
                : 0;

              return (
                <div
                  key={fBlock.id}
                  className={`pt-6 animate-section-enter ${
                    isRedMode
                      ? 'border-l-2 border-[#991B1B] bg-[#FDF7F7] pl-4 sm:pl-5 pr-4 py-5 rounded-r-md'
                      : 'border-t border-[#E5E7EB]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="text-sm sm:text-base font-semibold text-[#111113] leading-snug">
                      {isRedMode ? (
                        <>
                          {fBlock.title.replace(
                            'kesinlikle birlikte olmazsın?',
                            ''
                          )}{' '}
                          {fBlock.title.includes('kesinlikle birlikte olmazsın?') && (
                            <span className="text-[#991B1B]">
                              kesinlikle birlikte olmazsın?
                            </span>
                          )}
                        </>
                      ) : (
                        fBlock.title
                      )}
                    </h3>
                    <div className="flex items-center gap-2 shrink-0">
                      {isRedMode ? (
                        <>
                          <span className="font-mono text-[11px] font-semibold text-[#52525B] border border-[#E4E4E7] bg-white px-2 py-0.5 rounded">
                            Zorunlu Değil
                          </span>
                          {redCountForBlock > 0 && (
                            <span className="text-[11px] font-semibold text-[#991B1B]">
                              {redCountForBlock} seçim hariç tutulacak
                            </span>
                          )}
                          {selectedSingle === 'no_restriction' && (
                            <span className="text-[11px] font-semibold text-[#047857]">
                              Kısıtlama yok
                            </span>
                          )}
                          {selectedSingle === 'prefer_not_to_say' && (
                            <span className="text-[11px] font-semibold text-[#52525B]">
                              Belirtilmedi
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="font-mono text-[11px] font-semibold text-[#111113] border border-[#D4D4D8] bg-[#F8F8FA] px-2 py-0.5 rounded">
                          Zorunlu
                        </span>
                      )}
                    </div>
                  </div>

                  {fBlock.subtitle && (
                    <p className="text-xs text-[#71717A] mt-1">{fBlock.subtitle}</p>
                  )}

                  <div className="flex flex-wrap gap-2 mt-4">
                    {fBlock.options.map((subOpt) => {
                      if (isRedMode) {
                        const isRedSelected =
                          currentAnswer.excludedRedIds.includes(subOpt.id);
                        return (
                          <button
                            key={subOpt.id}
                            type="button"
                            onClick={() => handleToggleRedExclusion(fBlock, subOpt.id)}
                            className={`px-3.5 py-2 min-h-[40px] rounded-md text-xs sm:text-sm font-medium border transition-colors ${
                              isRedSelected
                                ? 'border-[#991B1B] bg-[#991B1B] text-white'
                                : 'border-[#DECACA] bg-white text-[#3F3F46] hover:border-[#991B1B]'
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
                          className={`px-3.5 py-2 min-h-[40px] rounded-md text-xs sm:text-sm font-medium border transition-colors flex items-center gap-1.5 ${
                            isSingleSelected
                              ? 'border-[#111113] bg-[#111113] text-white'
                              : 'border-[#D4D4D8] bg-white text-[#111113] hover:border-[#111113]'
                          }`}
                        >
                          <span>{subOpt.label}</span>
                          {isSingleSelected && (
                            <Check className="w-3.5 h-3.5 shrink-0" />
                          )}
                        </button>
                      );
                    })}

                    {isRedMode && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            handleSetRedBlockNeutralMode(fBlock, 'no_restriction')
                          }
                          className={`px-3.5 py-2 min-h-[40px] rounded-md text-xs sm:text-sm font-medium border transition-colors flex items-center gap-1.5 ${
                            selectedSingle === 'no_restriction'
                              ? 'border-[#047857] bg-[#047857] text-white'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-[#047857]'
                          }`}
                        >
                          {selectedSingle === 'no_restriction' && (
                            <Check className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>Kısıtlamam yok / Fark etmez</span>
                        </button>

                        {fBlock.allowPreferNotToSay && (
                          <button
                            type="button"
                            onClick={() =>
                              handleSetRedBlockNeutralMode(fBlock, 'prefer_not_to_say')
                            }
                            className={`px-3.5 py-2 min-h-[40px] rounded-md text-xs sm:text-sm font-medium border transition-colors flex items-center gap-1.5 ${
                              selectedSingle === 'prefer_not_to_say'
                                ? 'border-[#52525B] bg-[#52525B] text-white'
                                : 'border-[#E4E4E7] bg-[#F3F4F6] text-[#52525B] hover:border-[#52525B]'
                            }`}
                          >
                            <EyeOff className="w-3.5 h-3.5 shrink-0" />
                            <span>Bahsetmek İstemiyorum</span>
                          </button>
                        )}
                      </>
                    )}

                    {!isRedMode && fBlock.allowCustomOther && (
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectFollowUpSingle(fBlock.id, 'other_custom')
                        }
                        className={`px-3.5 py-2 rounded-md text-xs sm:text-sm font-medium border transition-colors flex items-center gap-1.5 ${
                          selectedSingle === 'other_custom'
                            ? 'border-[#111113] bg-[#111113] text-white'
                            : 'border-dashed border-[#A1A1AA] bg-[#F8F8FA] text-[#3F3F46]'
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
                          handleSelectFollowUpSingle(
                            fBlock.id,
                            'prefer_not_to_say'
                          )
                        }
                        className={`px-3.5 py-2 rounded-md text-xs sm:text-sm font-medium border transition-colors flex items-center gap-1.5 ${
                          selectedSingle === 'prefer_not_to_say'
                            ? 'border-[#52525B] bg-[#52525B] text-white'
                            : 'border-[#E4E4E7] bg-[#F3F4F6] text-[#52525B]'
                        }`}
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Bahsetmek İstemiyorum</span>
                      </button>
                    )}
                  </div>

                  {selectedSingle === 'prefer_not_to_say' && (
                    <p className="mt-2.5 text-xs text-[#71717A] bg-[#F8F8FA] border border-[#E5E7EB] rounded-md px-3 py-2">
                      Not: Karşılıklı eşleşme olduğunda bu alt konuda bahsetmek istemediğin karşı tarafa şeffaf biçimde bildirilir.
                    </p>
                  )}

                  {!isRedMode && selectedSingle === 'other_custom' && (
                    <div className="mt-3">
                      <input
                        type="text"
                        aria-label="Alt soru için kendi cevabını yaz"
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
                        className="w-full px-3.5 py-2.5 rounded-md border border-[#D4D4D8] bg-[#F8F8FA] text-base sm:text-sm text-[#111113] focus:outline-none focus:border-[#111113] focus:bg-white"
                      />
                    </div>
                  )}
                </div>
              );
            })}

            {(validationError || saveAnswersError) && (
              <div
                role="alert"
                className="p-3.5 rounded-md bg-[#FDF2F2] border border-[#F2CACA] text-xs text-[#991B1B] flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{validationError || saveAnswersError}</span>
              </div>
            )}

            {/* İleri / Geri */}
            <div className="pt-5 border-t border-[#E5E7EB] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-3">
              <button
                type="button"
                disabled={isSavingAnswers}
                onClick={handleGoPrevQuestion}
                className="px-4 py-3 rounded-md border border-[#D4D4D8] text-[#3F3F46] hover:border-[#111113] disabled:opacity-50 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>
                  {currentIndex === 0 ? 'Profile Dön' : 'Önceki Soru'}
                </span>
              </button>

              <button
                type="button"
                disabled={isSavingAnswers}
                onClick={handleGoNextQuestion}
                className="px-6 py-3 rounded-md bg-[#B91C3C] hover:bg-[#9F1239] disabled:opacity-55 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span>
                  {isSavingAnswers
                    ? 'Cevaplar Kaydediliyor...'
                    : currentIndex === QUESTIONS.length - 1
                    ? `${QUESTIONS.length} Soruyu Bitir · Adayları Gör`
                    : `Sonraki Soru (${currentIndex + 2}/${QUESTIONS.length})`}
                </span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
