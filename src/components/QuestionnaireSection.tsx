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
  getMinAdultBirthDateIso,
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
} from '../services/turkiyeApiClient';

interface QuestionnaireSectionProps {
  stepMode: 'kayit' | 'sorular';
  onChangeStepMode: (mode: 'kayit' | 'sorular') => void;
  onRegistrationComplete: (
    completedProfile: UserSelfProfile,
    consentCode?: string,
    consentTimestamp?: string
  ) => void;
  onProfileUpdated: (
    updatedProfile: UserSelfProfile
  ) => Promise<{ ok: boolean; errorMessage?: string }>;
  onGoToLogin: (prefillEmail?: string) => void;
  profile: UserSelfProfile;
  profileEditDraft: UserSelfProfile | null;
  onUpdateProfileEditDraft: React.Dispatch<
    React.SetStateAction<UserSelfProfile | null>
  >;
  onUpdateProfile: React.Dispatch<React.SetStateAction<UserSelfProfile>>;
  answers: Record<string, UserAnswer>;
  onUpdateAnswer: (questionId: string, updated: UserAnswer) => void;
  onAutoSaveAnswers?: (force?: boolean) => void;
  autoSaveWarning?: string | null;
  isSavingAnswers?: boolean;
  saveAnswersError?: string | null;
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
  profileEditDraft,
  onUpdateProfileEditDraft,
  onUpdateProfile,
  answers,
  onUpdateAnswer,
  onAutoSaveAnswers,
  autoSaveWarning = null,
  isSavingAnswers = false,
  saveAnswersError = null,
  kvkkApproved,
  kvkkConsentId,
  onRequestKvkkModal,
  onFinishQuestionnaire,
}) => {
  const isEditingExistingProfile = Boolean(profile.serverAuthenticated);
  const formProfile = isEditingExistingProfile
    ? profileEditDraft ?? profile
    : profile;

  const hasProfileDraftChanges =
    isEditingExistingProfile &&
    profileEditDraft !== null &&
    (profileEditDraft.firstName !== profile.firstName ||
      profileEditDraft.lastName !== profile.lastName ||
      profileEditDraft.birthDate !== profile.birthDate ||
      profileEditDraft.city !== profile.city ||
      profileEditDraft.hometown !== profile.hometown ||
      profileEditDraft.heightCm !== profile.heightCm ||
      profileEditDraft.bodyType !== profile.bodyType ||
      profileEditDraft.preferredContactPlatform !==
        profile.preferredContactPlatform ||
      profileEditDraft.phoneNumber !== profile.phoneNumber ||
      profileEditDraft.instagramHandle !== profile.instagramHandle ||
      profileEditDraft.bio !== profile.bio ||
      profileEditDraft.characterTraits.join('|') !==
        profile.characterTraits.join('|') ||
      profileEditDraft.interests.join('|') !== profile.interests.join('|'));

  const updateFormProfile = (
    updater: UserSelfProfile | ((prev: UserSelfProfile) => UserSelfProfile)
  ) => {
    if (isEditingExistingProfile) {
      onUpdateProfileEditDraft((prev) => {
        const base = prev ?? profile;
        return typeof updater === 'function' ? updater(base) : updater;
      });
    } else {
      onUpdateProfile(updater);
    }
  };

  const [regSubStep, setRegSubStep] = useState<1 | 2>(1);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [slideDir, setSlideDir] = useState<'next' | 'prev'>('next');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [alreadyRegisteredConflict, setAlreadyRegisteredConflict] =
    useState(false);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepMode]);

  // E-posta 6 Haneli OTP Durumları
  const [emailChallenge, setEmailChallenge] =
    useState<EmailOtpChallenge | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [sandboxPreviewCode, setSandboxPreviewCode] = useState<string | null>(
    null
  );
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

  const otpCooldownSec = Math.max(
    0,
    Math.ceil((otpCooldownUntilMs - nowMs) / 1000)
  );
  const otpExpirySec = Math.max(0, Math.ceil((otpExpiresAtMs - nowMs) / 1000));

  const maxAdultBirthDate = getMaxAdultBirthDateIso();
  const minAdultBirthDate = getMinAdultBirthDateIso();

  useEffect(() => {
    if (otpExpiresAtMs <= Date.now() && otpCooldownUntilMs <= Date.now()) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const syncNow = () => {
      const current = Date.now();
      setNowMs(current);
      if (
        current >= otpExpiresAtMs &&
        current >= otpCooldownUntilMs &&
        timer !== null
      ) {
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

    if (!isValidEmail(formProfile.email)) {
      setOtpError('Lütfen geçerli bir e-posta adresi gir.');
      return;
    }
    const cleanEmail = sanitizeEmail(formProfile.email);

    const activeCooldown = cooldownByEmailRef.current[cleanEmail] || 0;
    if (activeCooldown > Date.now()) {
      setOtpCooldownUntilMs(activeCooldown);
      setNowMs(Date.now());
      const rem = Math.ceil((activeCooldown - Date.now()) / 1000);
      setOtpError(`Yeni kod istemek için ${rem} saniye bekle.`);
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

      if (result.alreadyRegistered) {
        setAlreadyRegisteredConflict(true);
        setEmailChallenge(null);
        setSandboxPreviewCode(null);
        setOtpInput('');
        setOtpExpiresAtMs(0);
        setOtpError(
          'Bu e-posta adresi zaten aktif bir hesapta kayıtlı. Lütfen giriş ekranından devam et.'
        );
        return;
      }

      setSandboxPreviewCode(null);
      setOtpInput('');
      setOtpExpiresAtMs(0);
      updateFormProfile((prev) => {
        if (sanitizeEmail(prev.email) !== emailAtVerify) {
          return prev;
        }
        return {
          ...prev,
          emailVerified: true,
          smsVerified: false,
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
    if (formProfile.gender !== 'erkek' && formProfile.gender !== 'kadin') {
      return 'Lütfen cinsiyetini seç.';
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

      const safeGender = formProfile.gender;
      const safeLookingFor =
        safeGender === 'kadin'
          ? 'erkek'
          : safeGender === 'erkek'
          ? 'kadin'
          : '';

      const nextProfile: UserSelfProfile = {
        ...formProfile,
        firstName: formProfile.firstName.trim(),
        lastName: formProfile.lastName.trim(),
        email: sanitizeEmail(formProfile.email),
        gender: safeGender,
        lookingFor: safeLookingFor,
        age: calculatedAge,
        phoneNumber: effectivePhone,
        whatsappNumber: effectivePhone,
        instagramHandle: effectiveInstagram,
        contactPreferenceConfirmed: true,
        registrationCompleted: true,
      };

      if (isEditingExistingProfile) {
        const updResp = await onProfileUpdated({
          ...nextProfile,
          gender: profile.gender,
          lookingFor: profile.lookingFor,
          notifyOnMatchEmail: profile.notifyOnMatchEmail,
          serverAuthenticated: true,
        });
        if (!updResp.ok && updResp.errorMessage) {
          setValidationError(updResp.errorMessage);
        }
        return;
      }

      const serverResp = await registerUserOnTurkiyeServer(
        nextProfile,
        kvkkApproved
      );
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
      onRegistrationComplete(
        completedProfile,
        serverResp.consentCode,
        serverResp.consentTimestamp
      );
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
    if (isSavingAnswers) return;
    setValidationError(null);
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
      customOtherText:
        optionId === 'other_custom' ? currentAnswer.customOtherText : '',
      followUpSingleAnswers: prunedFollowUpSingle,
      followUpCustomTexts: prunedFollowUpCustom,
    });
  };

  const handleSelectFollowUpSingle = (followUpId: string, optionId: string) => {
    if (isSavingAnswers) return;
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

  const handleToggleRedExclusion = (
    fBlock: FollowUpBlock,
    optionId: string
  ) => {
    if (isSavingAnswers) return;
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
    if (isSavingAnswers) return;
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

  const handleJumpToQuestion = (idx: number) => {
    if (isSavingAnswers || idx === currentIndex) return;
    if (!isQuestionUnlocked(idx)) return;
    setValidationError(null);
    onAutoSaveAnswers?.();
    setSlideDir(idx >= currentIndex ? 'next' : 'prev');
    setCurrentIndex(idx);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoNextQuestion = () => {
    if (isSavingAnswers) return;
    if (!isSingleQuestionValid(currentQuestion, currentAnswer)) {
      setValidationError('Devam etmek için bu sorudaki seçimi tamamla.');
      return;
    }
    setValidationError(null);
    if (currentIndex < QUESTIONS.length - 1) {
      onAutoSaveAnswers?.();
      setSlideDir('next');
      setCurrentIndex((prev) => prev + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      onFinishQuestionnaire();
    }
  };

  const handleGoPrevQuestion = () => {
    if (isSavingAnswers) return;
    setValidationError(null);
    if (currentIndex > 0) {
      onAutoSaveAnswers?.();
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
    <section className="max-w-2xl mx-auto px-5 sm:px-6 py-8 sm:py-12 animate-section-enter">
      {/* =================================================================== */}
      {/* BÖLÜM 1: KAYIT / PROFİLİM (1A -> 1B)                                */}
      {/* =================================================================== */}
      {stepMode === 'kayit' && (
        <div className="space-y-8">
          {/* Editoryal Alt-Adım Sekmeleri */}
          <div className="flex items-center gap-6 border-b border-hairline">
            {[
              {
                num: 1 as const,
                label: 'Temel bilgiler',
                unlocked: true,
              },
              {
                num: 2 as const,
                label: 'Profil ve iletişim',
                unlocked: isSubStep1Done,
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
                  className={`pb-3 text-[15px] border-b-2 transition-colors whitespace-nowrap ${
                    isActive
                      ? 'border-cherry text-cherry font-semibold'
                      : !s.unlocked
                      ? 'border-transparent text-stone/40 cursor-not-allowed'
                      : 'border-transparent text-stone hover:text-ink font-medium'
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>

          {hasProfileDraftChanges && (
            <div className="px-4 py-3 rounded-md bg-surface border border-hairline flex flex-wrap items-center justify-between gap-3 text-sm text-ink">
              <span>Kaydedilmemiş profil değişikliklerin var.</span>
              <button
                type="button"
                onClick={() => {
                  setValidationError(null);
                  onUpdateProfileEditDraft(null);
                }}
                className="text-sm font-medium text-cherry hover:text-cherry-hover underline underline-offset-4 whitespace-nowrap"
              >
                Değişiklikleri geri al
              </button>
            </div>
          )}

          {/* ADIM 1A: TEMEL BİLGİLER, CİNSİYET & E-POSTA DOĞRULAMA */}
          {regSubStep === 1 && (
            <div className="space-y-8 animate-section-enter">
              <div className="space-y-2 border-b border-hairline pb-6 flex flex-wrap items-end justify-between gap-4">
                <div className="space-y-2 max-w-xl">
                  <h1 className="font-serif font-medium text-[28px] sm:text-[36px] text-ink leading-[1.18] tracking-[-0.015em]">
                    {isEditingExistingProfile
                      ? 'Temel bilgilerin'
                      : 'Önce seni tanıyalım.'}
                  </h1>
                  <p className="text-[15px] text-stone leading-[1.6]">
                    Soyadın adaylara gösterilmez. E-posta adresin tekil hesap güvenliği içindir; yalnızca iletişim kanalı olarak e-postayı seçersen karşılıklı eşleşmede paylaşılır.
                  </p>
                </div>
                {!profile.registrationCompleted && (
                  <button
                    type="button"
                    onClick={() => onGoToLogin(formProfile.email)}
                    className="text-sm font-medium text-cherry hover:text-cherry-hover underline underline-offset-4 whitespace-nowrap"
                  >
                    Zaten üyeyim
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label
                    htmlFor="reg-first-name"
                    className="block text-sm font-medium text-ink mb-2"
                  >
                    Adın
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
                    placeholder="Örn: Deniz"
                    className="w-full min-h-[48px] px-4 text-base rounded-md border border-[#8F857A] bg-elevated text-ink placeholder:text-stone/90 focus:outline-none focus:border-ink transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-last-name"
                    className="block text-sm font-medium text-ink mb-2"
                  >
                    Soyadın{' '}
                    <span className="font-normal text-stone">(gizli)</span>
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
                    className="w-full min-h-[48px] px-4 text-base rounded-md border border-[#8F857A] bg-elevated text-ink placeholder:text-stone/90 focus:outline-none focus:border-ink transition-colors"
                  />
                </div>

                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <label
                      htmlFor="reg-birth-date"
                      className="text-sm font-medium text-ink"
                    >
                      Doğum tarihin{' '}
                      <span className="font-normal text-stone">(18+)</span>
                    </label>
                    {formProfile.birthDate &&
                    isValidAdultBirthDate(formProfile.birthDate) ? (
                      <span className="text-sm font-medium text-cherry">
                        {agePreview} yaş
                      </span>
                    ) : formProfile.birthDate ? (
                      <span className="text-sm font-medium text-cherry-hover">
                        18–90 yaş aralığı gereklidir
                      </span>
                    ) : null}
                  </div>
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
                    className="w-full min-h-[48px] min-w-0 px-4 text-base rounded-md border border-[#8F857A] bg-elevated text-ink focus:outline-none focus:border-ink transition-colors"
                  />
                </div>
              </div>

              {/* Zorunlu Cinsiyet Seçimi (Varsayılan Boş — Kullanıcı Açıkça Seçmeli) */}
              <fieldset className="space-y-3">
                <legend className="text-sm font-medium text-ink">
                  Cinsiyetin
                </legend>
                {isEditingExistingProfile && (
                  <p className="text-[13px] text-stone inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Kayıt sonrası değiştirilemez</span>
                  </p>
                )}
                <div
                  role="radiogroup"
                  aria-label="Cinsiyet seçimi"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                >
                  {[
                    {
                      val: 'kadin' as const,
                      label: 'Kadın',
                      sub: 'Erkek adaylarla eşleş',
                    },
                    {
                      val: 'erkek' as const,
                      label: 'Erkek',
                      sub: 'Kadın adaylarla eşleş',
                    },
                  ].map((g) => {
                    const active = formProfile.gender === g.val;
                    return (
                      <label
                        key={g.val}
                        className={`min-h-[56px] px-4 py-3 rounded-md border flex items-center gap-3 transition-colors focus-within:ring-2 focus-within:ring-cherry focus-within:ring-offset-2 focus-within:ring-offset-paper ${
                          active
                            ? 'border-cherry bg-cherry-soft text-ink'
                            : 'border-hairline bg-elevated text-ink hover:border-stone'
                        } ${
                          isEditingExistingProfile
                            ? 'opacity-75 cursor-not-allowed'
                            : 'cursor-pointer'
                        }`}
                      >
                        <input
                          type="radio"
                          name="reg-gender"
                          value={g.val}
                          checked={active}
                          disabled={isEditingExistingProfile}
                          onChange={() => {
                            if (isEditingExistingProfile) return;
                            setValidationError(null);
                            updateFormProfile((prev) => ({
                              ...prev,
                              gender: g.val,
                              lookingFor:
                                g.val === 'erkek' ? 'kadin' : 'erkek',
                            }));
                          }}
                          className="sr-only peer"
                        />
                        <span
                          aria-hidden="true"
                          className={`w-[18px] h-[18px] rounded-full border flex items-center justify-center shrink-0 peer-focus-visible:ring-2 peer-focus-visible:ring-cherry peer-focus-visible:ring-offset-2 ${
                            active
                              ? 'border-cherry'
                              : 'border-stone/70 bg-paper'
                          }`}
                        >
                          {active && (
                            <span className="w-2.5 h-2.5 rounded-full bg-cherry" />
                          )}
                        </span>
                        <div>
                          <div className="text-[15px] font-semibold leading-tight">
                            {g.label}
                          </div>
                          <div className="text-[13px] text-stone mt-0.5">
                            {g.sub}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              {/* E-posta Adresi ve 6 Haneli Doğrulama Kodu */}
              <div className="pt-6 border-t border-hairline space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="reg-email"
                    className="text-sm font-medium text-ink"
                  >
                    E-posta adresin ve 6 haneli doğrulama kodu
                  </label>
                  {formProfile.emailVerified && (
                    <span className="text-sm font-medium text-forest">
                      Doğrulandı
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <input
                    id="reg-email"
                    type="email"
                    maxLength={100}
                    autoComplete="email"
                    disabled={
                      isEditingExistingProfile ||
                      isDispatchingOtp ||
                      isVerifyingOtp
                    }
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
                      const rawNext = e.target.value;
                      const normalizedNext = sanitizeEmail(rawNext);
                      setValidationError(null);
                      setOtpError(null);
                      setAlreadyRegisteredConflict(false);
                      setOtpCooldownUntilMs(
                        cooldownByEmailRef.current[normalizedNext] || 0
                      );
                      setNowMs(Date.now());
                      if (
                        emailChallenge &&
                        normalizedNext !== emailChallenge.normalizedEmail
                      ) {
                        setEmailChallenge(null);
                        setOtpInput('');
                        setSandboxPreviewCode(null);
                        setOtpExpiresAtMs(0);
                      }
                      updateFormProfile((prev) => ({
                        ...prev,
                        email: rawNext,
                        emailVerified: false,
                        smsVerified: false,
                        emailVerificationId: undefined,
                        emailVerificationProof: undefined,
                        registrationCompleted: false,
                      }));
                    }}
                    placeholder="ornek@eposta.com"
                    className={`flex-1 min-w-0 min-h-[48px] px-4 text-base rounded-md border border-[#8F857A] text-ink placeholder:text-stone/90 focus:outline-none focus:border-ink transition-colors ${
                      isEditingExistingProfile
                        ? 'bg-surface text-stone cursor-not-allowed'
                        : 'bg-elevated'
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
                      className="min-h-[48px] px-5 rounded-md border border-ink bg-ink hover:bg-ink/90 disabled:opacity-40 text-paper text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                    >
                      {isDispatchingOtp
                        ? 'Gönderiliyor...'
                        : otpCooldownSec > 0
                        ? `Yeni kod (${otpCooldownSec}s)`
                        : emailChallenge
                        ? 'Yeni kod gönder'
                        : 'Kod gönder'}
                    </button>
                  )}
                </div>

                {!formProfile.emailVerified && (
                  <>
                    {sandboxPreviewCode &&
                      emailChallenge &&
                      !emailChallenge.lockedOut && (
                        <div className="p-4 rounded-md bg-surface border border-hairline flex flex-wrap items-center justify-between gap-3 text-sm animate-section-enter">
                          <div>
                            <span className="text-[13px] text-stone block">
                              Test doğrulama kodu
                            </span>
                            <span className="font-mono text-base font-semibold tracking-widest text-ink">
                              {sandboxPreviewCode}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setOtpInput(sandboxPreviewCode)}
                            className="px-3.5 py-2 rounded-md border border-hairline bg-elevated hover:border-ink text-ink text-sm font-medium shrink-0"
                          >
                            Kodu doldur
                          </button>
                        </div>
                      )}

                    {emailChallenge && !emailChallenge.lockedOut && (
                      <div className="space-y-3 pt-2 animate-section-enter">
                        {!sandboxPreviewCode && (
                          <p className="text-sm text-forest bg-forest-soft border border-[#C9DBD1] rounded-md px-4 py-3 leading-relaxed [overflow-wrap:anywhere]">
                            6 haneli kod{' '}
                            <strong className="[overflow-wrap:anywhere]">{emailChallenge.normalizedEmail}</strong>{' '}
                            adresine gönderildi. Gelen kutusu veya
                            Gereksiz/Spam klasörünü kontrol et.
                          </p>
                        )}
                        <div className="flex items-center justify-between text-[13px] text-stone">
                          <span className="inline-flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Kalan süre: {otpExpirySec} sn</span>
                          </span>
                          <span>
                            Kalan hak:{' '}
                            {Math.max(
                              0,
                              emailChallenge.maxAttempts -
                                emailChallenge.attempts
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
                            placeholder="6 haneli kod"
                            className="flex-1 min-h-[48px] px-4 rounded-md border border-[#8F857A] bg-elevated font-mono text-lg tracking-[0.26em] font-semibold text-center text-ink placeholder:text-stone/90 focus:outline-none focus:border-cherry disabled:opacity-60"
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
                            className="min-h-[48px] px-5 rounded-md bg-cherry hover:bg-cherry-hover disabled:opacity-45 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                          >
                            {isVerifyingOtp ? 'Doğrulanıyor...' : 'Kodu doğrula'}
                          </button>
                        </div>

                        {otpExpirySec === 0 && (
                          <p className="text-sm text-stone bg-surface border border-hairline rounded-md px-4 py-3">
                            Kodun süresi doldu. Yukarıdan{' '}
                            <strong>Yeni kod gönder</strong> düğmesine tıkla.
                          </p>
                        )}
                      </div>
                    )}

                    {otpError && (
                      <div
                        role="alert"
                        className="p-4 rounded-md bg-cherry-soft border border-[#E3C5C9] text-sm text-cherry-hover space-y-3"
                      >
                        <p>{otpError}</p>
                        {alreadyRegisteredConflict && (
                          <button
                            type="button"
                            onClick={() => onGoToLogin(formProfile.email)}
                            className="px-4 py-2 rounded-md bg-ink text-paper text-sm font-semibold"
                          >
                            Bu e-posta ile giriş yap →
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              {validationError && (
                <div
                  role="alert"
                  className="p-4 rounded-md bg-cherry-soft border border-[#E3C5C9] text-sm text-cherry-hover space-y-3"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-1" />
                    <span>{validationError}</span>
                  </div>
                  {alreadyRegisteredConflict && (
                    <button
                      type="button"
                      onClick={() => onGoToLogin(formProfile.email)}
                      className="px-4 py-2 rounded-md bg-ink text-paper text-sm font-semibold"
                    >
                      Bu e-posta ile giriş yap →
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                {isEditingExistingProfile && (
                  <button
                    type="button"
                    disabled={isSealingVault}
                    onClick={handleCompleteRegistrationAndStartQuestions}
                    className="min-h-[48px] px-6 rounded-md bg-cherry hover:bg-cherry-hover disabled:opacity-55 text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>
                      {isSealingVault
                        ? 'Kaydediliyor...'
                        : 'Değişiklikleri kaydet'}
                    </span>
                    <Check className="w-4 h-4 shrink-0" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleNextToSubStep2}
                  className={`min-h-[48px] px-7 rounded-md text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                    !isEditingExistingProfile && isSubStep1Done
                      ? 'bg-cherry hover:bg-cherry-hover text-white'
                      : 'border border-ink bg-ink hover:bg-ink/90 text-paper'
                  }`}
                >
                  <span>Devam et: Profil ve iletişim</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          )}

          {/* ADIM 1B: PROFİL, ŞEHİR & İLETİŞİM KANALI */}
          {regSubStep === 2 && (
            <div className="space-y-8 animate-section-enter">
              <div className="space-y-2 border-b border-hairline pb-6">
                <h1 className="font-serif font-medium text-[28px] sm:text-[36px] text-ink leading-[1.18] tracking-[-0.015em]">
                  Biraz kendinden bahset.
                </h1>
                <p className="text-[15px] text-stone leading-[1.6]">
                  Aday kartında görünecek temel bilgilerini ve karşılıklı eşleşmede açılacak iletişim kanalını belirle.
                </p>
              </div>

              {/* Şehir & Memleket */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label
                    htmlFor="reg-city"
                    className="block text-sm font-medium text-ink mb-2"
                  >
                    Yaşadığın şehir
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
                    className="w-full min-h-[48px] px-4 text-base rounded-md border border-[#8F857A] bg-elevated text-ink focus:outline-none focus:border-ink"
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
                    className="block text-sm font-medium text-ink mb-2"
                  >
                    Memleketin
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
                    className="w-full min-h-[48px] px-4 text-base rounded-md border border-[#8F857A] bg-elevated text-ink focus:outline-none focus:border-ink"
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
              <div className="space-y-6 pt-6 border-t border-hairline">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label
                      htmlFor="reg-height"
                      className="text-sm font-medium text-ink"
                    >
                      Boyun
                    </label>
                    <span className="font-mono text-sm font-semibold text-cherry">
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
                    className="w-full accent-[#982E3B] cursor-pointer"
                  />
                  <div className="flex justify-between text-[13px] text-stone mt-1">
                    <span>145 cm</span>
                    <span>180 cm</span>
                    <span>215 cm</span>
                  </div>
                </div>

                <fieldset>
                  <legend className="text-sm font-medium text-ink mb-3">
                    Fiziksel yapın
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {AVAILABLE_BODY_TYPES.map((bt) => {
                      const active = formProfile.bodyType === bt;
                      return (
                        <label
                          key={bt}
                          className={`min-h-[42px] px-4 py-2 rounded-md text-sm font-medium border cursor-pointer inline-flex items-center transition-colors focus-within:ring-2 focus-within:ring-cherry focus-within:ring-offset-2 ${
                            active
                              ? 'border-cherry bg-cherry-soft text-cherry font-semibold'
                              : 'border-[#8F857A] bg-elevated text-ink hover:border-ink'
                          }`}
                        >
                          <input
                            type="radio"
                            name="reg-body-type"
                            value={bt}
                            checked={active}
                            onChange={() =>
                              updateFormProfile((prev) => ({
                                ...prev,
                                bodyType: bt,
                              }))
                            }
                            className="sr-only peer"
                          />
                          <span>{bt}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              </div>

              {/* İletişim Kanalı Tercihi */}
              <fieldset className="pt-6 border-t border-hairline space-y-4">
                <legend className="text-base font-medium text-ink">
                  Karşılıklı eşleşmede hangi kanaldan iletişim kurulsun?
                </legend>
                <p className="text-sm text-stone !mt-1">
                  İletişim bilgin yalnızca iki taraf da onay verdiğinde seçtiğin tek kanal üzerinden paylaşılır.
                </p>

                <div className="grid grid-cols-3 gap-2.5">
                  {[
                    { id: 'whatsapp' as const, label: 'WhatsApp', icon: Phone },
                    {
                      id: 'instagram' as const,
                      label: 'Instagram',
                      icon: Instagram,
                    },
                    { id: 'email' as const, label: 'E-posta', icon: Mail },
                  ].map((ch) => {
                    const Icon = ch.icon;
                    const selected =
                      formProfile.preferredContactPlatform === ch.id;
                    return (
                      <label
                        key={ch.id}
                        className={`min-h-[48px] px-3 rounded-md border text-sm font-medium cursor-pointer flex flex-col sm:flex-row items-center justify-center gap-1.5 transition-colors focus-within:ring-2 focus-within:ring-cherry focus-within:ring-offset-2 ${
                          selected
                            ? 'border-cherry bg-cherry-soft text-cherry font-semibold'
                            : 'border-[#8F857A] bg-elevated text-ink hover:border-ink'
                        }`}
                      >
                        <input
                          type="radio"
                          name="reg-contact-platform"
                          value={ch.id}
                          checked={selected}
                          onChange={() => handleSelectContactPlatform(ch.id)}
                          className="sr-only peer"
                        />
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{ch.label}</span>
                      </label>
                    );
                  })}
                </div>

                {formProfile.preferredContactPlatform === 'whatsapp' && (
                  <div>
                    <label
                      htmlFor="reg-phone"
                      className="block text-sm font-medium text-ink mb-2"
                    >
                      WhatsApp / cep telefonu numaran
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
                        const formatted = formatTurkishMobileInput(
                          e.target.value
                        );
                        updateFormProfile((prev) => ({
                          ...prev,
                          phoneNumber: formatted,
                          whatsappNumber: formatted,
                        }));
                      }}
                      placeholder="0532 123 45 67"
                      className="w-full min-h-[48px] px-4 text-base rounded-md border border-[#8F857A] bg-elevated font-mono text-ink placeholder:text-stone/90 focus:outline-none focus:border-ink"
                    />
                  </div>
                )}

                {formProfile.preferredContactPlatform === 'instagram' && (
                  <div>
                    <label
                      htmlFor="reg-instagram"
                      className="block text-sm font-medium text-ink mb-2"
                    >
                      Instagram kullanıcı adın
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
                      className="w-full min-h-[48px] px-4 text-base rounded-md border border-[#8F857A] bg-elevated text-ink placeholder:text-stone/90 focus:outline-none focus:border-ink"
                    />
                  </div>
                )}

                {formProfile.preferredContactPlatform === 'email' && (
                  <p className="px-4 py-3 rounded-md bg-surface border border-hairline text-sm text-stone [overflow-wrap:anywhere]">
                    Karşılıklı eşleşmede doğruladığın e-posta adresin paylaşılır:{' '}
                    <strong className="text-ink [overflow-wrap:anywhere]">{formProfile.email}</strong>
                  </p>
                )}
              </fieldset>

              {/* Kişisel Özellikler */}
              <div className="pt-6 border-t border-hairline space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium text-ink">
                    Seni tanımlayan özellikler
                  </span>
                  <span className="text-[13px] text-stone">
                    {formProfile.characterTraits.length} seçildi (en az 2)
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {AVAILABLE_CHARACTER_TRAITS.map((trait) => {
                    const selected =
                      formProfile.characterTraits.includes(trait);
                    return (
                      <button
                        key={trait}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => handleToggleCharacterTrait(trait)}
                        className={`min-h-[40px] px-3.5 py-2 rounded-md border text-sm transition-colors ${
                          selected
                            ? 'border-cherry bg-cherry-soft text-cherry font-semibold'
                            : 'border-hairline bg-elevated text-ink hover:border-stone font-normal'
                        }`}
                      >
                        {trait}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* İlgi Alanları */}
              <div className="pt-6 border-t border-hairline space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium text-ink">
                    İlgi alanların
                  </span>
                  <span className="text-[13px] text-stone">
                    {formProfile.interests.length} seçildi (en az 2)
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {AVAILABLE_INTERESTS.map((interest) => {
                    const selected = formProfile.interests.includes(interest);
                    return (
                      <button
                        key={interest}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => handleToggleInterest(interest)}
                        className={`min-h-[40px] px-3.5 py-2 rounded-md border text-sm transition-colors ${
                          selected
                            ? 'border-cherry bg-cherry-soft text-cherry font-semibold'
                            : 'border-hairline bg-elevated text-ink hover:border-stone font-normal'
                        }`}
                      >
                        {interest}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Kişisel Tanıtım (Bio) */}
              <div className="pt-6 border-t border-hairline space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <label
                    htmlFor="profile-bio-optional"
                    className="text-base font-medium text-ink"
                  >
                    Seni nasıl tanıyalım?{' '}
                    <span className="text-sm font-normal text-stone">
                      (isteğe bağlı)
                    </span>
                  </label>
                  <span className="font-mono text-[13px] text-stone shrink-0">
                    {formProfile.bio.length} / 240
                  </span>
                </div>
                <p className="text-sm text-stone">
                  Günlük hayatından, seni mutlu eden şeylerden ya da bir ilişkide önem verdiğin konulardan kısaca bahsedebilirsin.
                </p>
                <textarea
                  id="profile-bio-optional"
                  rows={4}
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
                  placeholder="Örn: Pazar sabahları uzun kahvaltıları, sahilde yürümeyi ve plansız gelişen sohbetleri severim..."
                  className="w-full px-4 py-3 text-base rounded-md border border-[#8F857A] bg-elevated text-ink placeholder:text-stone/90 focus:outline-none focus:border-ink transition-colors resize-y"
                />
                <p className="text-[13px] text-stone">
                  Gizliliğin için bu alana telefon numarası, e-posta veya Instagram kullanıcı adı yazma.
                </p>
              </div>

              {/* KVKK Onay Hatırlatması */}
              <div className="px-4 py-3.5 rounded-md bg-surface border border-hairline flex flex-wrap items-center justify-between gap-3 text-sm text-stone">
                <span>
                  {isEditingExistingProfile && kvkkConsentId
                    ? `KVKK açık rıza ve 18+ üyelik onayların sunucuda kayıtlıdır (${kvkkConsentId}).`
                    : 'KVKK aydınlatma ve açık rıza onaylarını işaretledin; kaydı tamamladığında sunucuda kaydedilecektir.'}
                </span>
                <button
                  type="button"
                  onClick={onRequestKvkkModal}
                  className="font-medium text-cherry hover:text-cherry-hover underline underline-offset-4 whitespace-nowrap"
                >
                  Metni incele
                </button>
              </div>

              {validationError && (
                <div
                  role="alert"
                  className="p-4 rounded-md bg-cherry-soft border border-[#E3C5C9] text-sm text-cherry-hover space-y-3"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-1" />
                    <span>{validationError}</span>
                  </div>
                  {alreadyRegisteredConflict && (
                    <button
                      type="button"
                      onClick={() => onGoToLogin(formProfile.email)}
                      className="px-4 py-2 rounded-md bg-ink text-paper text-sm font-semibold"
                    >
                      Giriş ekranına geç →
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setValidationError(null);
                    setRegSubStep(1);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="min-h-[48px] px-4 text-[15px] font-medium text-stone hover:text-ink inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Geri</span>
                </button>
                <button
                  type="button"
                  disabled={isSealingVault}
                  onClick={handleCompleteRegistrationAndStartQuestions}
                  className="min-h-[48px] px-7 rounded-md bg-cherry hover:bg-cherry-hover disabled:opacity-55 text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <span>
                    {isSealingVault
                      ? isEditingExistingProfile
                        ? 'Profilin güncelleniyor...'
                        : 'Hesabın oluşturuluyor...'
                      : isEditingExistingProfile
                      ? 'Değişiklikleri kaydet'
                      : 'Kaydı tamamla ve 9 soruya başla'}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* BÖLÜM 2: 9 SORULUK UYUM VE KIRMIZI ÇİZGİLER (TEK SÜTUN EDİTORYAL)   */}
      {/* =================================================================== */}
      {stepMode === 'sorular' && profile.registrationCompleted && (
        <div className="space-y-8 animate-section-enter">
          {/* TEK ve Sakin İlerleme Göstergesi */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold text-ink">
                {currentIndex + 1} / {QUESTIONS.length}
              </span>
              <span className="text-stone">{currentQuestion.categoryLabel}</span>
            </div>

            <div
              role="progressbar"
              aria-label="Soru ilerlemesi"
              aria-valuenow={completedCount}
              aria-valuemin={0}
              aria-valuemax={QUESTIONS.length}
              className="w-full h-[3px] bg-hairline overflow-hidden rounded-full"
            >
              <div
                className="h-full bg-cherry transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            {/* Sade Numaralı Soru Geçişi */}
            <nav
              aria-label="Sorular arası geçiş"
              className="flex items-center justify-between gap-1 pt-1"
            >
              {QUESTIONS.map((q, idx) => {
                const isDone = isSingleQuestionValid(q, answers[q.id]);
                const isCurrent = idx === currentIndex;
                const unlocked = isQuestionUnlocked(idx);
                return (
                  <button
                    key={q.id}
                    type="button"
                    disabled={!unlocked || isSavingAnswers}
                    aria-current={isCurrent ? 'step' : undefined}
                    aria-label={`${idx + 1}. soru: ${q.categoryLabel}`}
                    onClick={() => handleJumpToQuestion(idx)}
                    title={
                      !unlocked
                        ? 'Önceki soruyu yanıtlamadan bu soruya geçemezsin.'
                        : `${idx + 1}. ${q.categoryLabel}`
                    }
                    className={`flex-1 min-h-[36px] text-sm font-mono transition-colors border-b-2 ${
                      isCurrent
                        ? 'border-cherry text-cherry font-semibold'
                        : isDone
                        ? 'border-transparent text-ink hover:text-cherry font-medium'
                        : !unlocked
                        ? 'border-transparent text-stone/35 cursor-not-allowed select-none'
                        : 'border-transparent text-stone hover:text-ink'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Tek Okuma Alanı — Soru ve Alt Sorular */}
          <div
            key={currentQuestion.id}
            className={`space-y-8 ${
              slideDir === 'next'
                ? 'animate-question-next'
                : 'animate-question-prev'
            }`}
          >
            {/* Ana Soru */}
            <fieldset disabled={isSavingAnswers} className="space-y-5">
              <legend className="font-serif font-medium text-[26px] sm:text-[32px] text-ink leading-[1.26] tracking-[-0.015em]">
                {currentQuestion.prompt}
              </legend>
              <p className="text-[15px] text-stone leading-[1.6] !mt-2">
                {currentQuestion.helperText}
              </p>

              {/* Doğal Tam Genişlikli Radyo Satırları */}
              <div className="divide-y divide-hairline border-y border-hairline">
                {currentQuestion.options.map((opt) => {
                  const isSelected = currentAnswer.selectedOptionId === opt.id;
                  return (
                    <label
                      key={opt.id}
                      className={`flex items-start gap-3.5 py-4 px-3 -mx-3 rounded-md transition-colors focus-within:ring-2 focus-within:ring-cherry focus-within:ring-offset-1 focus-within:ring-offset-paper ${
                        isSelected
                          ? 'bg-cherry-soft text-ink'
                          : 'text-ink hover:bg-surface/70'
                      } ${
                        isSavingAnswers
                          ? 'opacity-60 cursor-not-allowed'
                          : 'cursor-pointer'
                      }`}
                    >
                      <input
                        type="radio"
                        name={currentQuestion.id}
                        value={opt.id}
                        checked={isSelected}
                        disabled={isSavingAnswers}
                        onChange={() => handleSelectMainOption(opt.id)}
                        className="sr-only peer"
                      />
                      <span
                        aria-hidden="true"
                        className={`mt-1 w-[18px] h-[18px] rounded-full border flex items-center justify-center shrink-0 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-cherry peer-focus-visible:ring-offset-2 ${
                          isSelected
                            ? 'border-cherry'
                            : 'border-stone/70 bg-paper'
                        }`}
                      >
                        {isSelected && (
                          <span className="w-2.5 h-2.5 rounded-full bg-cherry" />
                        )}
                      </span>
                      <span className="text-[16px] sm:text-[17px] leading-[1.55]">
                        {opt.label}
                      </span>
                    </label>
                  );
                })}
              </div>

              {/* Sakin İkincil Seçenekler: Diğer · Bahsetmek istemiyorum */}
              {(currentQuestion.allowCustomOther ||
                currentQuestion.allowPreferNotToSay) && (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-sm">
                  {currentQuestion.allowCustomOther && (
                    <label
                      className={`inline-flex items-center gap-2 py-1.5 px-1.5 -mx-1.5 rounded-md transition-colors focus-within:ring-2 focus-within:ring-cherry ${
                        currentAnswer.selectedOptionId === 'other_custom'
                          ? 'text-cherry font-semibold'
                          : 'text-stone hover:text-ink'
                      } ${
                        isSavingAnswers
                          ? 'opacity-60 cursor-not-allowed'
                          : 'cursor-pointer'
                      }`}
                    >
                      <input
                        type="radio"
                        name={currentQuestion.id}
                        value="other_custom"
                        checked={
                          currentAnswer.selectedOptionId === 'other_custom'
                        }
                        disabled={isSavingAnswers}
                        onChange={() => handleSelectMainOption('other_custom')}
                        className="sr-only peer"
                      />
                      <span
                        aria-hidden="true"
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 peer-focus-visible:ring-2 peer-focus-visible:ring-cherry peer-focus-visible:ring-offset-2 ${
                          currentAnswer.selectedOptionId === 'other_custom'
                            ? 'border-cherry'
                            : 'border-stone/70'
                        }`}
                      >
                        {currentAnswer.selectedOptionId === 'other_custom' && (
                          <span className="w-2 h-2 rounded-full bg-cherry" />
                        )}
                      </span>
                      <span>Başka bir yanıtım var (Diğer)</span>
                    </label>
                  )}

                  {currentQuestion.allowPreferNotToSay && (
                    <label
                      className={`inline-flex items-center gap-2 py-1.5 px-1.5 -mx-1.5 rounded-md transition-colors focus-within:ring-2 focus-within:ring-cherry ${
                        currentAnswer.selectedOptionId === 'prefer_not_to_say'
                          ? 'text-ink font-semibold'
                          : 'text-stone hover:text-ink'
                      } ${
                        isSavingAnswers
                          ? 'opacity-60 cursor-not-allowed'
                          : 'cursor-pointer'
                      }`}
                    >
                      <input
                        type="radio"
                        name={currentQuestion.id}
                        value="prefer_not_to_say"
                        checked={
                          currentAnswer.selectedOptionId === 'prefer_not_to_say'
                        }
                        disabled={isSavingAnswers}
                        onChange={() =>
                          handleSelectMainOption('prefer_not_to_say')
                        }
                        className="sr-only peer"
                      />
                      <span
                        aria-hidden="true"
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 peer-focus-visible:ring-2 peer-focus-visible:ring-cherry peer-focus-visible:ring-offset-2 ${
                          currentAnswer.selectedOptionId === 'prefer_not_to_say'
                            ? 'border-ink'
                            : 'border-stone/70'
                        }`}
                      >
                        {currentAnswer.selectedOptionId ===
                          'prefer_not_to_say' && (
                          <span className="w-2 h-2 rounded-full bg-ink" />
                        )}
                      </span>
                      <span>Bahsetmek istemiyorum</span>
                    </label>
                  )}
                </div>
              )}

              {currentAnswer.selectedOptionId === 'prefer_not_to_say' && (
                <p className="text-sm text-stone bg-surface border border-hairline rounded-md px-4 py-3 leading-relaxed">
                  Karşılıklı eşleşme olduğunda, bu konuda “Bahsetmek istemiyorum” seçeneğini işaretlediğin karşı tarafa şeffaf biçimde bildirilir.
                </p>
              )}

              {currentAnswer.selectedOptionId === 'other_custom' && (
                <div>
                  <label htmlFor="custom-other-main" className="sr-only">
                    Kendi cevabını yaz
                  </label>
                  <input
                    id="custom-other-main"
                    type="text"
                    maxLength={140}
                    disabled={isSavingAnswers}
                    value={currentAnswer.customOtherText || ''}
                    onChange={(e) =>
                      onUpdateAnswer(currentQuestion.id, {
                        ...currentAnswer,
                        customOtherText: sanitizeUserText(e.target.value, 140),
                      })
                    }
                    placeholder="Kendi yanıtını kısaca yaz..."
                    className="w-full min-h-[48px] px-4 rounded-md border border-[#8F857A] bg-elevated text-base text-ink placeholder:text-stone/90 focus:outline-none focus:border-ink disabled:opacity-60"
                  />
                </div>
              )}
            </fieldset>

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

              if (isRedMode) {
                return (
                  <fieldset
                    key={fBlock.id}
                    disabled={isSavingAnswers}
                    className="pt-7 border-t border-hairline space-y-4 animate-section-enter"
                  >
                    <legend className="font-serif font-medium text-[20px] sm:text-[23px] text-ink leading-snug">
                      <span className="block font-sans text-sm font-medium text-cherry mb-1">
                        Senin için kesin bir sınır var mı?
                      </span>
                      {fBlock.title}
                    </legend>
                    <p className="text-sm text-stone leading-relaxed !mt-1.5">
                      İstersen birden fazla seçenek işaretleyebilir ya da hiçbirini seçmeden devam edebilirsin. İşaretlediğin özellikteki kişilerle karşılıklı olarak eşleşmezsin.
                      {redCountForBlock > 0 && (
                        <span className="font-medium text-cherry">
                          {' '}
                          ({redCountForBlock} sınır seçili)
                        </span>
                      )}
                    </p>

                    <div className="divide-y divide-hairline border-y border-hairline">
                      {fBlock.options.map((subOpt) => {
                        const isRedSelected =
                          currentAnswer.excludedRedIds.includes(subOpt.id);
                        return (
                          <label
                            key={subOpt.id}
                            className={`flex items-start gap-3.5 py-3.5 px-3 -mx-3 rounded-md transition-colors focus-within:ring-2 focus-within:ring-cherry focus-within:ring-offset-1 focus-within:ring-offset-paper ${
                              isRedSelected
                                ? 'bg-cherry-soft text-ink'
                                : 'text-ink hover:bg-surface/70'
                            } ${
                              isSavingAnswers
                                ? 'opacity-60 cursor-not-allowed'
                                : 'cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isRedSelected}
                              disabled={isSavingAnswers}
                              onChange={() =>
                                handleToggleRedExclusion(fBlock, subOpt.id)
                              }
                              className="sr-only peer"
                            />
                            <span
                              aria-hidden="true"
                              className={`mt-1 w-[18px] h-[18px] rounded-[4px] border flex items-center justify-center shrink-0 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-cherry peer-focus-visible:ring-offset-2 ${
                                isRedSelected
                                  ? 'border-cherry bg-cherry text-white'
                                  : 'border-stone/70 bg-paper'
                              }`}
                            >
                              {isRedSelected && (
                                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                              )}
                            </span>
                            <span className="text-[15px] sm:text-[16px] leading-[1.55]">
                              {subOpt.label}
                            </span>
                          </label>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                      <button
                        type="button"
                        aria-pressed={selectedSingle === 'no_restriction'}
                        disabled={isSavingAnswers}
                        onClick={() =>
                          handleSetRedBlockNeutralMode(fBlock, 'no_restriction')
                        }
                        className={`py-1.5 transition-colors ${
                          selectedSingle === 'no_restriction'
                            ? 'text-forest font-semibold underline underline-offset-4'
                            : 'text-stone hover:text-ink'
                        }`}
                      >
                        Kısıtlamam yok
                      </button>

                      {fBlock.allowPreferNotToSay && (
                        <button
                          type="button"
                          aria-pressed={selectedSingle === 'prefer_not_to_say'}
                          disabled={isSavingAnswers}
                          onClick={() =>
                            handleSetRedBlockNeutralMode(
                              fBlock,
                              'prefer_not_to_say'
                            )
                          }
                          className={`py-1.5 transition-colors ${
                            selectedSingle === 'prefer_not_to_say'
                              ? 'text-ink font-semibold underline underline-offset-4'
                              : 'text-stone hover:text-ink'
                          }`}
                        >
                          Bahsetmek istemiyorum
                        </button>
                      )}
                    </div>

                    {selectedSingle === 'prefer_not_to_say' && (
                      <p className="text-sm text-stone bg-surface border border-hairline rounded-md px-4 py-3">
                        Karşılıklı eşleşme olduğunda bu alt konuda bahsetmek istemediğin karşı tarafa şeffaf biçimde bildirilir.
                      </p>
                    )}
                  </fieldset>
                );
              }

              // Tek Seçimli Alt Soru
              return (
                <fieldset
                  key={fBlock.id}
                  disabled={isSavingAnswers}
                  className="pt-7 border-t border-hairline space-y-4 animate-section-enter"
                >
                  <legend className="font-serif font-medium text-[20px] sm:text-[23px] text-ink leading-snug">
                    {fBlock.title}
                  </legend>
                  {fBlock.subtitle && (
                    <p className="text-sm text-stone leading-relaxed !mt-1.5">
                      {fBlock.subtitle}
                    </p>
                  )}

                  <div className="divide-y divide-hairline border-y border-hairline">
                    {fBlock.options.map((subOpt) => {
                      const isSingleSelected = selectedSingle === subOpt.id;
                      return (
                        <label
                          key={subOpt.id}
                          className={`flex items-start gap-3.5 py-3.5 px-3 -mx-3 rounded-md transition-colors focus-within:ring-2 focus-within:ring-cherry focus-within:ring-offset-1 focus-within:ring-offset-paper ${
                            isSingleSelected
                              ? 'bg-cherry-soft text-ink'
                              : 'text-ink hover:bg-surface/70'
                          } ${
                            isSavingAnswers
                              ? 'opacity-60 cursor-not-allowed'
                              : 'cursor-pointer'
                          }`}
                        >
                          <input
                            type="radio"
                            name={fBlock.id}
                            value={subOpt.id}
                            checked={isSingleSelected}
                            disabled={isSavingAnswers}
                            onChange={() =>
                              handleSelectFollowUpSingle(fBlock.id, subOpt.id)
                            }
                            className="sr-only peer"
                          />
                          <span
                            aria-hidden="true"
                            className={`mt-1 w-[18px] h-[18px] rounded-full border flex items-center justify-center shrink-0 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-cherry peer-focus-visible:ring-offset-2 ${
                              isSingleSelected
                                ? 'border-cherry'
                                : 'border-stone/70 bg-paper'
                            }`}
                          >
                            {isSingleSelected && (
                              <span className="w-2.5 h-2.5 rounded-full bg-cherry" />
                            )}
                          </span>
                          <span className="text-[15px] sm:text-[16px] leading-[1.55]">
                            {subOpt.label}
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  {(fBlock.allowCustomOther || fBlock.allowPreferNotToSay) && (
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                      {fBlock.allowCustomOther && (
                        <label
                          className={`inline-flex items-center gap-2 py-1.5 px-1.5 -mx-1.5 rounded-md transition-colors focus-within:ring-2 focus-within:ring-cherry ${
                            selectedSingle === 'other_custom'
                              ? 'text-cherry font-semibold'
                              : 'text-stone hover:text-ink'
                          } ${
                            isSavingAnswers
                              ? 'opacity-60 cursor-not-allowed'
                              : 'cursor-pointer'
                          }`}
                        >
                          <input
                            type="radio"
                            name={fBlock.id}
                            value="other_custom"
                            checked={selectedSingle === 'other_custom'}
                            disabled={isSavingAnswers}
                            onChange={() =>
                              handleSelectFollowUpSingle(
                                fBlock.id,
                                'other_custom'
                              )
                            }
                            className="sr-only peer"
                          />
                          <span
                            aria-hidden="true"
                            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 peer-focus-visible:ring-2 peer-focus-visible:ring-cherry peer-focus-visible:ring-offset-2 ${
                              selectedSingle === 'other_custom'
                                ? 'border-cherry'
                                : 'border-stone/70'
                            }`}
                          >
                            {selectedSingle === 'other_custom' && (
                              <span className="w-2 h-2 rounded-full bg-cherry" />
                            )}
                          </span>
                          <span>Başka bir yanıtım var (Diğer)</span>
                        </label>
                      )}

                      {fBlock.allowPreferNotToSay && (
                        <label
                          className={`inline-flex items-center gap-2 py-1.5 px-1.5 -mx-1.5 rounded-md transition-colors focus-within:ring-2 focus-within:ring-cherry ${
                            selectedSingle === 'prefer_not_to_say'
                              ? 'text-ink font-semibold'
                              : 'text-stone hover:text-ink'
                          } ${
                            isSavingAnswers
                              ? 'opacity-60 cursor-not-allowed'
                              : 'cursor-pointer'
                          }`}
                        >
                          <input
                            type="radio"
                            name={fBlock.id}
                            value="prefer_not_to_say"
                            checked={selectedSingle === 'prefer_not_to_say'}
                            disabled={isSavingAnswers}
                            onChange={() =>
                              handleSelectFollowUpSingle(
                                fBlock.id,
                                'prefer_not_to_say'
                              )
                            }
                            className="sr-only peer"
                          />
                          <span
                            aria-hidden="true"
                            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 peer-focus-visible:ring-2 peer-focus-visible:ring-cherry peer-focus-visible:ring-offset-2 ${
                              selectedSingle === 'prefer_not_to_say'
                                ? 'border-ink'
                                : 'border-stone/70'
                            }`}
                          >
                            {selectedSingle === 'prefer_not_to_say' && (
                              <span className="w-2 h-2 rounded-full bg-ink" />
                            )}
                          </span>
                          <span>Bahsetmek istemiyorum</span>
                        </label>
                      )}
                    </div>
                  )}

                  {selectedSingle === 'prefer_not_to_say' && (
                    <p className="text-sm text-stone bg-surface border border-hairline rounded-md px-4 py-3">
                      Karşılıklı eşleşme olduğunda bu alt konuda bahsetmek istemediğin karşı tarafa şeffaf biçimde bildirilir.
                    </p>
                  )}

                  {selectedSingle === 'other_custom' && (
                    <div>
                      <label htmlFor={`custom-${fBlock.id}`} className="sr-only">
                        Alt soru için kendi cevabını yaz
                      </label>
                      <input
                        id={`custom-${fBlock.id}`}
                        type="text"
                        maxLength={140}
                        disabled={isSavingAnswers}
                        value={
                          currentAnswer.followUpCustomTexts[fBlock.id] || ''
                        }
                        onChange={(e) =>
                          onUpdateAnswer(currentQuestion.id, {
                            ...currentAnswer,
                            followUpCustomTexts: {
                              ...currentAnswer.followUpCustomTexts,
                              [fBlock.id]: sanitizeUserText(
                                e.target.value,
                                140
                              ),
                            },
                          })
                        }
                        placeholder="Kendi yanıtını kısaca yaz..."
                        className="w-full min-h-[48px] px-4 rounded-md border border-[#8F857A] bg-elevated text-base text-ink placeholder:text-stone/90 focus:outline-none focus:border-ink disabled:opacity-60"
                      />
                    </div>
                  )}
                </fieldset>
              );
            })}

            {/* Arka Plan Otomatik Kayıt Uyarısı (Sessiz Kalmaz, Akışı Engellemez) */}
            {autoSaveWarning && !validationError && !saveAnswersError && (
              <div
                role="status"
                className="px-4 py-3 rounded-md bg-surface border border-hairline text-sm text-stone flex flex-wrap items-center justify-between gap-3"
              >
                <span>{autoSaveWarning}</span>
                {onAutoSaveAnswers && (
                  <button
                    type="button"
                    disabled={isSavingAnswers}
                    onClick={() => onAutoSaveAnswers(true)}
                    className="font-medium text-cherry hover:text-cherry-hover underline underline-offset-4 whitespace-nowrap"
                  >
                    Tekrar dene
                  </button>
                )}
              </div>
            )}

            {(validationError || saveAnswersError) && (
              <div
                role="alert"
                className="p-4 rounded-md bg-cherry-soft border border-[#E3C5C9] text-sm text-cherry-hover flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-1" />
                <span>{validationError || saveAnswersError}</span>
              </div>
            )}

            {/* İleri / Geri */}
            <div className="pt-6 border-t border-hairline flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <button
                type="button"
                disabled={isSavingAnswers}
                onClick={handleGoPrevQuestion}
                className="min-h-[48px] px-3 text-[15px] font-medium text-stone hover:text-ink disabled:opacity-50 inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{currentIndex === 0 ? 'Profile dön' : 'Geri'}</span>
              </button>

              <button
                type="button"
                disabled={isSavingAnswers}
                onClick={handleGoNextQuestion}
                className="min-h-[48px] px-7 rounded-md bg-cherry hover:bg-cherry-hover disabled:opacity-55 text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span>
                  {isSavingAnswers
                    ? 'Yanıtlar kaydediliyor...'
                    : currentIndex === QUESTIONS.length - 1
                    ? 'Eşleşmelerimi gör'
                    : 'Devam et'}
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
