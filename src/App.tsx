import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { AppSection, Navbar } from './components/Navbar';
import { QuestionnaireSection } from './components/QuestionnaireSection';
import { LoginSection } from './components/LoginSection';
import { MatchesSection } from './components/MatchesSection';
import { KvkkConsentSection } from './components/KvkkConsentSection';
import { WelcomeSection } from './components/WelcomeSection';
import {
  KvkkConsentRecord,
  MatchAnalysisResult,
  UserAnswer,
  UserSelfProfile,
} from './types/domain';
import { QUESTIONS, isSingleQuestionValid } from './data/questionsData';
import { CANDIDATE_POOL } from './data/candidatesPool';
import { analyzeCompatibility } from './services/matchingEngine';
import { enforceZeroBrowserStorageLeak } from './utils/cryptoVault';
import { formatTurkishMobileInput } from './utils/security';
import {
  LiveLoginResult,
  eraseAccountOnTurkiyeServer,
  fetchLiveMatchesFromTurkiyeServer,
  logoutOnTurkiyeServer,
  restoreSessionFromTurkiyeServer,
  saveAnswersOnTurkiyeServer,
  sendMatchActionToTurkiyeServer,
} from './services/turkiyeApiClient';
import { X, Trash2, LogOut, WifiOff, AlertCircle } from 'lucide-react';

type EntryView = 'welcome' | 'kvkk_for_register' | 'app';

function createInitialProfile(): UserSelfProfile {
  return {
    aliasCode: 'UYE-TR',
    firstName: '',
    lastName: '',
    phoneNumber: '',
    email: '',
    birthDate: '',
    hometown: '',
    city: '',
    gender: 'erkek',
    lookingFor: 'kadin',
    age: 24,
    heightCm: 178,
    bodyType: 'Orta yapılı',
    profession: 'Belirtilmedi',
    personaTitle: 'Üye',
    relationshipDynamic: 'Ciddi Tanışma',
    bio: '',
    characterTraits: [],
    interests: [],
    preferredContactPlatform: 'whatsapp',
    whatsappNumber: '',
    instagramHandle: '',
    contactPreferenceConfirmed: true,
    emailVerified: false,
    smsVerified: false,
    registrationCompleted: false,
  };
}

function createInitialKvkkState(): KvkkConsentRecord {
  return {
    generalIlluminationAccepted: false,
    specialCategoryExplicitConsent: false,
    zeroRetentionPdfAccepted: false,
    trServerTransferAccepted: false,
  };
}

function createApprovedKvkkState(): KvkkConsentRecord {
  return {
    generalIlluminationAccepted: true,
    specialCategoryExplicitConsent: true,
    zeroRetentionPdfAccepted: true,
    trServerTransferAccepted: true,
  };
}

export function App() {
  // İlk girişte temiz Başlangıç ekranı:
  // - "Giriş Yap" diyen mevcut üyeler KVKK kutucuklarına takılmadan doğrudan giriş yapar.
  // - "Yeni Üyelik Oluştur" diyen yeni üyeler kayıt öncesinde 3 ayrı KVKK onayını tamamlar.
  const [entryView, setEntryView] = useState<EntryView>('welcome');
  const [activeSection, setActiveSection] = useState<AppSection>('giris');
  const [isKvkkModalOpen, setIsKvkkModalOpen] = useState(false);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState(false);
  const [isErasingAccount, setIsErasingAccount] = useState(false);
  const [eraseError, setEraseError] = useState<string | null>(null);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [logoutSaveFailed, setLogoutSaveFailed] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState(false);
  const [isSavingAnswers, setIsSavingAnswers] = useState(false);
  const [saveAnswersError, setSaveAnswersError] = useState<string | null>(null);
  const [loginPrefillEmail, setLoginPrefillEmail] = useState<string>('');
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(true);

  const [profile, setProfile] = useState<UserSelfProfile>(createInitialProfile);
  const [answers, setAnswers] = useState<Record<string, UserAnswer>>({});
  const [answersDirty, setAnswersDirty] = useState(false);
  const [hasProfileDraftChanges, setHasProfileDraftChanges] = useState(false);
  const [kvkkConsent, setKvkkConsent] =
    useState<KvkkConsentRecord>(createInitialKvkkState);

  const [liveMatches, setLiveMatches] = useState<MatchAnalysisResult[]>([]);
  const [isLoadingLiveMatches, setIsLoadingLiveMatches] = useState(false);
  const [liveMatchesError, setLiveMatchesError] = useState<string | null>(null);

  const skipUnloadGuardRef = useRef(false);
  const suppressHistoryPushRef = useRef(false);
  const sessionEpochRef = useRef(0);
  const matchesRequestIdRef = useRef(0);
  const answersVersionRef = useRef(0);
  const savedVersionRef = useRef(0);
  const saveChainRef = useRef<Promise<{ ok: boolean; sessionExpired?: boolean; errorMessage?: string }>>(
    Promise.resolve({ ok: true })
  );
  const answersRef = useRef<Record<string, UserAnswer>>(answers);
  answersRef.current = answers;

  useEffect(() => {
    enforceZeroBrowserStorageLeak();
  }, []);

  // Açık modal varken arka plan kaydırmasını (özellikle iOS/mobil) kilitle
  useEffect(() => {
    if (!isAccountModalOpen && !isKvkkModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isAccountModalOpen, isKvkkModalOpen]);

  // Hesap modalı açıkken Escape ile kapatma
  useEffect(() => {
    if (!isAccountModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoggingOut && !isErasingAccount) {
        setIsAccountModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAccountModalOpen, isLoggingOut, isErasingAccount]);

  // İnternet bağlantısı kopma / geri gelme canlı dinleyicisi
  useEffect(() => {
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => setIsOffline(false);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  const isKvkkApproved =
    kvkkConsent.generalIlluminationAccepted &&
    kvkkConsent.specialCategoryExplicitConsent &&
    kvkkConsent.trServerTransferAccepted;

  const completedQuestionsCount = useMemo(
    () =>
      QUESTIONS.filter((q) => isSingleQuestionValid(q, answers[q.id])).length,
    [answers]
  );

  const questionnaireCompleted =
    profile.registrationCompleted &&
    completedQuestionsCount === QUESTIONS.length;

  const hasAnySessionData =
    Boolean(profile.firstName) ||
    Boolean(profile.phoneNumber) ||
    Boolean(profile.email) ||
    Boolean(profile.serverAuthenticated) ||
    Object.keys(answers).length > 0;

  const hasRegisteredAccount =
    profile.registrationCompleted || Boolean(profile.serverAuthenticated);

  const hasUnsavedWork =
    answersDirty ||
    hasProfileDraftChanges ||
    (!profile.serverAuthenticated && entryView !== 'welcome' && hasAnySessionData);

  // Yalnızca kaydedilmemiş veri varken yenileme/sekme kapatma uyarısı göster
  useEffect(() => {
    if (!hasUnsavedWork) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (skipUnloadGuardRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedWork]);

  // Tarayıcı Geri / İleri tuşlarıyla uygulama içi güvenli gezinme (URL'de sıfır veri)
  const pushAppHistory = useCallback((view: EntryView, section?: AppSection) => {
    if (suppressHistoryPushRef.current || typeof window === 'undefined') return;
    try {
      window.history.pushState(
        { budevirView: view, budevirSection: section },
        '',
        window.location.pathname
      );
    } catch {
      // Kısıtlı ortamlarda sessiz geç
    }
  }, []);

  const navigateToSection = useCallback(
    (next: AppSection, pushHistory = true) => {
      setEntryView('app');
      setActiveSection(next);
      if (pushHistory) {
        pushAppHistory('app', next);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [pushAppHistory]
  );

  const openRegisterFlow = useCallback(
    (pushHistory = true) => {
      if (isKvkkApproved || profile.registrationCompleted) {
        navigateToSection('kayit', pushHistory);
        return;
      }
      setEntryView('kvkk_for_register');
      if (pushHistory) {
        pushAppHistory('kvkk_for_register');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [isKvkkApproved, profile.registrationCompleted, navigateToSection, pushAppHistory]
  );

  const openLoginFlow = useCallback(
    (pushHistory = true, prefillEmail?: string) => {
      if (profile.registrationCompleted) return;
      if (typeof prefillEmail === 'string' && prefillEmail.trim()) {
        setLoginPrefillEmail(prefillEmail.trim());
      }
      navigateToSection('giris', pushHistory);
    },
    [profile.registrationCompleted, navigateToSection]
  );

  const openWelcomeFlow = useCallback(
    (pushHistory = true) => {
      setEntryView('welcome');
      if (pushHistory) {
        pushAppHistory('welcome');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [pushAppHistory]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.history.replaceState(
        { budevirView: 'welcome' },
        '',
        window.location.pathname
      );
    } catch {
      // Sessiz geç
    }
  }, []);

  const loadLiveMatches = useCallback(async (isAuthenticated?: boolean) => {
    if (!isAuthenticated) {
      setLiveMatches([]);
      setLiveMatchesError(null);
      setIsLoadingLiveMatches(false);
      return;
    }
    const epoch = sessionEpochRef.current;
    const reqId = ++matchesRequestIdRef.current;
    setIsLoadingLiveMatches(true);
    setLiveMatchesError(null);
    try {
      const resp = await fetchLiveMatchesFromTurkiyeServer(true);
      if (epoch !== sessionEpochRef.current || reqId !== matchesRequestIdRef.current) {
        return;
      }
      if (resp.ok) {
        setLiveMatches(resp.matches);
        setSessionExpiredNotice(false);
      } else {
        if (resp.sessionExpired) {
          setSessionExpiredNotice(true);
        }
        if (resp.errorMessage) {
          setLiveMatchesError(resp.errorMessage);
        }
      }
    } finally {
      if (epoch === sessionEpochRef.current && reqId === matchesRequestIdRef.current) {
        setIsLoadingLiveMatches(false);
      }
    }
  }, []);

  // Sıralı (serialized) cevap kaydı: paralel 3G isteklerinin eski cevapla üstüne yazmasını, DB deadlock'unu ve oturum değişimi sızıntılarını engeller
  const enqueueSaveAnswers = useCallback(
    (isAuthenticated?: boolean) => {
      const epoch = sessionEpochRef.current;
      const runSave = async () => {
        if (epoch !== sessionEpochRef.current) {
          return { ok: false, errorMessage: 'Oturum değişti.' };
        }
        const snapVersion = answersVersionRef.current;
        if (!isAuthenticated || savedVersionRef.current >= snapVersion) {
          return { ok: true };
        }
        const resp = await saveAnswersOnTurkiyeServer(true, answersRef.current);
        if (epoch !== sessionEpochRef.current) {
          return { ok: false, errorMessage: 'Oturum değişti.' };
        }
        if (resp.ok) {
          if (snapVersion > savedVersionRef.current) {
            savedVersionRef.current = snapVersion;
          }
          if (answersVersionRef.current === snapVersion) {
            setAnswersDirty(false);
          }
          setSaveAnswersError(null);
        } else if (resp.sessionExpired) {
          setSessionExpiredNotice(true);
        }
        return resp;
      };

      const nextPromise = saveChainRef.current.then(runSave, runSave);
      saveChainRef.current = nextPromise;
      return nextPromise;
    },
    []
  );

  useEffect(() => {
    const handlePopState = (ev: PopStateEvent) => {
      const targetView = ev.state?.budevirView as EntryView | undefined;
      const targetSection = ev.state?.budevirSection as AppSection | undefined;
      if (!targetView) return;
      suppressHistoryPushRef.current = true;
      try {
        setIsKvkkModalOpen(false);
        if (!isLoggingOut && !isErasingAccount) {
          setIsAccountModalOpen(false);
        }

        if (targetView === 'welcome' && !profile.registrationCompleted) {
          setEntryView('welcome');
          window.scrollTo({ top: 0 });
        } else if (targetView === 'kvkk_for_register' && !profile.registrationCompleted) {
          setEntryView(isKvkkApproved ? 'app' : 'kvkk_for_register');
          if (isKvkkApproved) setActiveSection('kayit');
          window.scrollTo({ top: 0 });
        } else if (targetView === 'app' && targetSection) {
          if (targetSection === 'giris' && !profile.registrationCompleted) {
            setEntryView('app');
            setActiveSection('giris');
            window.scrollTo({ top: 0 });
          } else if (targetSection === 'kayit') {
            if (isKvkkApproved || profile.registrationCompleted) {
              setEntryView('app');
              setActiveSection('kayit');
            } else {
              setEntryView('kvkk_for_register');
            }
            window.scrollTo({ top: 0 });
          } else if (targetSection === 'sorular' && profile.registrationCompleted) {
            setEntryView('app');
            setActiveSection('sorular');
            window.scrollTo({ top: 0 });
          } else if (
            targetSection === 'eslesmeler' &&
            profile.registrationCompleted &&
            questionnaireCompleted
          ) {
            const needsSave =
              profile.serverAuthenticated &&
              (answersDirty || savedVersionRef.current < answersVersionRef.current);
            if (needsSave) {
              const epoch = sessionEpochRef.current;
              setSaveAnswersError(null);
              setIsSavingAnswers(true);
              void enqueueSaveAnswers(true)
                .then((r) => {
                  if (epoch !== sessionEpochRef.current) return;
                  if (r.ok) {
                    setEntryView('app');
                    setActiveSection('eslesmeler');
                    window.scrollTo({ top: 0 });
                    void loadLiveMatches(true);
                  } else {
                    setEntryView('app');
                    setActiveSection('sorular');
                    setSaveAnswersError(
                      r.errorMessage ||
                        'Cevapların kaydedilemedi. Bağlantını kontrol edip tekrar dene.'
                    );
                  }
                })
                .finally(() => {
                  if (epoch === sessionEpochRef.current) {
                    setIsSavingAnswers(false);
                  }
                });
            } else {
              setEntryView('app');
              setActiveSection('eslesmeler');
              window.scrollTo({ top: 0 });
              if (profile.serverAuthenticated) {
                void loadLiveMatches(true);
              }
            }
          }
        }
      } finally {
        suppressHistoryPushRef.current = false;
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [
    isKvkkApproved,
    isLoggingOut,
    isErasingAccount,
    profile.registrationCompleted,
    profile.serverAuthenticated,
    questionnaireCompleted,
    answersDirty,
    enqueueSaveAnswers,
    loadLiveMatches,
  ]);

  // Her "Sonraki Soru" geçişinde arka planda kademeli ve sıralı kayıt
  const handleAutoSaveAnswers = useCallback(() => {
    if (!profile.serverAuthenticated) return;
    if (!answersDirty && savedVersionRef.current >= answersVersionRef.current) return;
    void enqueueSaveAnswers(true);
  }, [profile.serverAuthenticated, answersDirty, enqueueSaveAnswers]);

  const syncAnswersAndOpenMatches = useCallback(async () => {
    if (isSavingAnswers) return;
    setSaveAnswersError(null);

    const needsSave =
      answersDirty || savedVersionRef.current < answersVersionRef.current;

    if (profile.serverAuthenticated && needsSave) {
      setIsSavingAnswers(true);
      try {
        const saveResp = await enqueueSaveAnswers(true);
        if (!saveResp.ok) {
          setSaveAnswersError(
            saveResp.errorMessage ||
              'Cevapların kaydedilemedi. Bağlantını kontrol edip tekrar dene.'
          );
          return;
        }
      } finally {
        setIsSavingAnswers(false);
      }
    }

    navigateToSection('eslesmeler');
    if (profile.serverAuthenticated) {
      await loadLiveMatches(true);
    }
  }, [
    isSavingAnswers,
    profile.serverAuthenticated,
    answersDirty,
    enqueueSaveAnswers,
    loadLiveMatches,
    navigateToSection,
  ]);

  const clearLocalSessionState = (
    returnToWelcome: boolean,
    prefillEmailForLogin = ''
  ) => {
    enforceZeroBrowserStorageLeak();
    sessionEpochRef.current += 1;
    matchesRequestIdRef.current += 1;
    answersVersionRef.current = 0;
    savedVersionRef.current = 0;
    answersRef.current = {};
    setProfile(createInitialProfile());
    setAnswers({});
    setAnswersDirty(false);
    setHasProfileDraftChanges(false);
    setIsSavingAnswers(false);
    setSaveAnswersError(null);
    setSessionExpiredNotice(false);
    setEraseError(null);
    setLogoutError(null);
    setLogoutSaveFailed(false);
    setLoginPrefillEmail(prefillEmailForLogin.trim());
    setLiveMatches([]);
    setIsLoadingLiveMatches(false);
    setLiveMatchesError(null);
    setConfirmPermanentDelete(false);
    setIsAccountModalOpen(false);
    setKvkkConsent(createInitialKvkkState());
    if (returnToWelcome) {
      openWelcomeFlow(false);
    } else {
      navigateToSection('giris', false);
    }
    if (typeof window !== 'undefined') {
      try {
        window.history.replaceState(
          returnToWelcome
            ? { budevirView: 'welcome' }
            : { budevirView: 'app', budevirSection: 'giris' },
          '',
          window.location.pathname
        );
      } catch {
        // Kısıtlı ortamlarda sessiz geç
      }
    }
  };

  // Sadece Oturumu Kapat (Fail-closed: sunucu HttpOnly çerezi iptal etmeden çıkış yapılmış saymaz)
  const handleLogoutOnly = async (skipPendingAnswerSave = false) => {
    if (isLoggingOut || isErasingAccount) return;
    setLogoutError(null);
    if (!skipPendingAnswerSave) {
      setLogoutSaveFailed(false);
    }
    setIsLoggingOut(true);
    skipUnloadGuardRef.current = true;
    try {
      if (
        !skipPendingAnswerSave &&
        profile.serverAuthenticated &&
        (answersDirty || savedVersionRef.current < answersVersionRef.current)
      ) {
        const saveResp = await enqueueSaveAnswers(true);
        if (!saveResp.ok && !saveResp.sessionExpired) {
          setLogoutSaveFailed(true);
          setLogoutError(
            saveResp.errorMessage ||
              'Kaydedilmemiş cevapların sunucuya gönderilemedi; tekrar deneyebilir veya kaydetmeden çıkış yapabilirsin.'
          );
          return;
        }
      }
      const logoutResp = await logoutOnTurkiyeServer(profile.serverAuthenticated);
      if (!logoutResp.ok) {
        setLogoutError(
          logoutResp.errorMessage ||
            'Oturum sunucuda kapatılamadı. Ortak cihaz güvenliği için bağlantını kontrol edip tekrar dene.'
        );
        return;
      }
      clearLocalSessionState(false);
    } finally {
      setIsLoggingOut(false);
      skipUnloadGuardRef.current = false;
    }
  };

  // TCK m.138 — Hesabı ve Tüm Verileri Kalıcı Sil (Fail-closed: sunucu onaylamadan silindi sayma)
  const handlePermanentDeleteAccount = async () => {
    if (!confirmPermanentDelete || isErasingAccount || isLoggingOut) return;
    setEraseError(null);
    setIsErasingAccount(true);
    try {
      if (profile.serverAuthenticated) {
        const eraseResp = await eraseAccountOnTurkiyeServer(true);
        if (!eraseResp.ok) {
          if (eraseResp.sessionExpired) {
            setSessionExpiredNotice(true);
            setIsAccountModalOpen(false);
            return;
          }
          setEraseError(
            eraseResp.errorMessage ||
              'Hesap silme işlemi tamamlanamadı. Bağlantını kontrol edip tekrar dene.'
          );
          return;
        }
      }
      skipUnloadGuardRef.current = true;
      clearLocalSessionState(true);
      skipUnloadGuardRef.current = false;
    } finally {
      setIsErasingAccount(false);
    }
  };

  // Yeni Kayıt Başarılı (bayat closure olmadan doğrudan 9 soruya geçirir + sunucu KVKK kodunu işler)
  const handleRegistrationComplete = useCallback(
    (completedProfile: UserSelfProfile, consentCode?: string) => {
      sessionEpochRef.current += 1;
      matchesRequestIdRef.current += 1;
      answersVersionRef.current = 0;
      savedVersionRef.current = 0;
      answersRef.current = {};
      setAnswers({});
      setAnswersDirty(false);
      setHasProfileDraftChanges(false);
      setLiveMatches([]);
      setLiveMatchesError(null);
      setSaveAnswersError(null);
      setSessionExpiredNotice(false);
      setProfile({
        ...completedProfile,
        emailVerificationProof: undefined,
        registrationCompleted: true,
      });
      if (consentCode) {
        setKvkkConsent((prev) => ({
          ...prev,
          consentId: consentCode,
          consentTimestamp: prev.consentTimestamp || new Date().toISOString(),
        }));
      }
      setLoginPrefillEmail('');
      navigateToSection('sorular', false);
      if (typeof window !== 'undefined') {
        try {
          window.history.replaceState(
            { budevirView: 'app', budevirSection: 'sorular' },
            '',
            window.location.pathname
          );
        } catch {
          // Kısıtlı ortamlarda sessiz geç
        }
      }
    },
    [navigateToSection]
  );

  // Mevcut Üye Profil Güncelleme Başarılı (varsa kaydedilmemiş cevapları önce senkronlar, sonra aday listesini yeniler)
  const handleProfileUpdated = useCallback(
    async (updatedProfile: UserSelfProfile) => {
      setProfile(updatedProfile);
      setHasProfileDraftChanges(false);
      const allDone =
        QUESTIONS.filter((q) => isSingleQuestionValid(q, answersRef.current[q.id])).length ===
        QUESTIONS.length;
      if (allDone) {
        const needsSave =
          updatedProfile.serverAuthenticated &&
          (answersDirty || savedVersionRef.current < answersVersionRef.current);
        if (needsSave) {
          setSaveAnswersError(null);
          setIsSavingAnswers(true);
          try {
            const saveResp = await enqueueSaveAnswers(true);
            if (!saveResp.ok) {
              setSaveAnswersError(
                saveResp.errorMessage ||
                  'Profilin güncellendi ancak kaydedilmemiş soru yanıtların gönderilemedi. Lütfen tekrar dene.'
              );
              navigateToSection('sorular');
              return;
            }
          } finally {
            setIsSavingAnswers(false);
          }
        }
        navigateToSection('eslesmeler');
        if (updatedProfile.serverAuthenticated) {
          void loadLiveMatches(true);
        }
      } else {
        navigateToSection('sorular');
      }
    },
    [answersDirty, enqueueSaveAnswers, loadLiveMatches, navigateToSection]
  );

  // Kayıtlı Üye E-posta + 6 Haneli Kod veya HttpOnly Çerezle Giriş Başarılı
  const handleLoginSuccess = useCallback(
    (result: LiveLoginResult) => {
      sessionEpochRef.current += 1;
      matchesRequestIdRef.current += 1;
      const base = createInitialProfile();
      const serverProfile = result.profile || {};
      const formattedPhone = serverProfile.phoneNumber
        ? formatTurkishMobileInput(serverProfile.phoneNumber)
        : '';
      const hydratedProfile: UserSelfProfile = {
        ...base,
        ...serverProfile,
        phoneNumber: formattedPhone,
        whatsappNumber: formattedPhone,
        serverAuthenticated: Boolean(result.authenticated ?? true),
        emailVerified: true,
        smsVerified: true,
        registrationCompleted: true,
      };

      const hydratedAnswers = result.answers || {};
      answersVersionRef.current = 0;
      savedVersionRef.current = 0;
      answersRef.current = hydratedAnswers;
      setKvkkConsent({
        ...createApprovedKvkkState(),
        ...(result.consentCode ? { consentId: result.consentCode } : {}),
        ...(result.consentTimestamp ? { consentTimestamp: result.consentTimestamp } : {}),
      });
      setProfile(hydratedProfile);
      setAnswers(hydratedAnswers);
      setAnswersDirty(false);
      setHasProfileDraftChanges(false);
      setLiveMatches([]);
      setLiveMatchesError(null);
      setSaveAnswersError(null);
      setSessionExpiredNotice(false);
      setLoginPrefillEmail('');

      const doneCount = QUESTIONS.filter((q) =>
        isSingleQuestionValid(q, hydratedAnswers[q.id])
      ).length;

      const destSection: AppSection =
        doneCount === QUESTIONS.length ? 'eslesmeler' : 'sorular';
      navigateToSection(destSection, false);
      if (typeof window !== 'undefined') {
        try {
          window.history.replaceState(
            { budevirView: 'app', budevirSection: destSection },
            '',
            window.location.pathname
          );
        } catch {
          // Kısıtlı ortamlarda sessiz geç
        }
      }
      if (destSection === 'eslesmeler') {
        void loadLiveMatches(true);
      }
    },
    [loadLiveMatches, navigateToSection]
  );

  // Sayfa yenilendiğinde veya mobilde tekrar açıldığında aktif HttpOnly oturumu otomatik geri yükle
  useEffect(() => {
    let active = true;
    void restoreSessionFromTurkiyeServer()
      .then((res) => {
        if (!active) return;
        if (res.ok && res.authenticated) {
          handleLoginSuccess(res);
        }
      })
      .finally(() => {
        if (active) setIsRestoringSession(false);
      });
    return () => {
      active = false;
    };
  }, [handleLoginSuccess]);

  // Sıralı Adım Kilidi (01 Kayıt -> 02 Sorular -> 03 Adaylar)
  const handleSafeNavigate = (target: AppSection) => {
    if (target === 'giris') {
      openLoginFlow();
      return;
    }
    if (target === 'kayit') {
      openRegisterFlow();
      return;
    }
    if (target === 'sorular') {
      if (!profile.registrationCompleted) return;
      navigateToSection('sorular');
      return;
    }
    if (target === 'eslesmeler') {
      if (!profile.registrationCompleted || !questionnaireCompleted) {
        return;
      }
      void syncAnswersAndOpenMatches();
    }
  };

  const handleUpdateAnswer = (questionId: string, updated: UserAnswer) => {
    answersVersionRef.current += 1;
    setSaveAnswersError(null);
    const nextAnswers = {
      ...answersRef.current,
      [questionId]: updated,
    };
    answersRef.current = nextAnswers;
    setAnswers(nextAnswers);
    setAnswersDirty(true);
  };

  const previewMatches = useMemo(() => {
    const targetCandidates = CANDIDATE_POOL.filter(
      (c) => c.gender === profile.lookingFor
    );
    return targetCandidates
      .map((cand) => analyzeCompatibility(answers, cand, profile))
      .sort((a, b) => b.overallScore - a.overallScore);
  }, [answers, profile]);

  const compatibleLiveCount = useMemo(
    () => liveMatches.filter((m) => !m.isBlockedByRedFilter).length,
    [liveMatches]
  );

  // 0A. Sayfa ilk açıldığında aktif oturumu sessizce kontrol et (~100ms)
  if (isRestoringSession) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="font-display font-extrabold text-2xl tracking-tight text-[#111113]">
            BuDevir<span className="text-[#B91C3C]">.</span>
          </div>
          <p className="text-xs text-neutral-400">Yükleniyor...</p>
        </div>
      </div>
    );
  }

  // 0B. BAŞLANGIÇ EKRANI (Yeni Üyelik Oluştur vs Doğrudan Giriş Yap)
  if (entryView === 'welcome') {
    return (
      <>
        <WelcomeSection
          onStartRegister={() => openRegisterFlow()}
          onStartLogin={() => openLoginFlow()}
          onOpenKvkkModal={() => setIsKvkkModalOpen(true)}
        />
        {isKvkkModalOpen && (
          <KvkkConsentSection
            mode="modal"
            consent={kvkkConsent}
            onSaveConsent={setKvkkConsent}
            onClose={() => setIsKvkkModalOpen(false)}
          />
        )}
      </>
    );
  }

  // 1. YALNIZCA YENİ KAYIT ÖNCESİ ZORUNLU KVKK ONAY ADIMI
  if (entryView === 'kvkk_for_register') {
    return (
      <KvkkConsentSection
        mode="entry_gate"
        consent={kvkkConsent}
        onSaveConsent={setKvkkConsent}
        onApproveAndContinue={() => {
          navigateToSection('kayit');
        }}
        onGoToLoginDirect={() => openLoginFlow()}
        onBackToWelcome={() => openWelcomeFlow()}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F7F9] text-[#111113] overflow-x-clip">
      <Navbar
        activeSection={activeSection}
        onNavigate={handleSafeNavigate}
        onGoHome={() => openWelcomeFlow()}
        onOpenKvkkModal={() => setIsKvkkModalOpen(true)}
        onOpenAccountModal={() => {
          setConfirmPermanentDelete(false);
          setEraseError(null);
          setLogoutError(null);
          setLogoutSaveFailed(false);
          setIsAccountModalOpen(true);
        }}
        hasAnySessionData={hasRegisteredAccount}
        registrationCompleted={profile.registrationCompleted}
        questionnaireCompleted={questionnaireCompleted}
        completedQuestionsCount={completedQuestionsCount}
        totalQuestionsCount={QUESTIONS.length}
      />

      {/* İnternet Bağlantısı Kesildi Bildirimi */}
      {isOffline && (
        <div
          role="status"
          className="w-full bg-[#111113] text-[#F7F7F9] border-b border-[#2E2D2A] px-4 py-2.5 text-xs"
        >
          <div className="max-w-5xl mx-auto flex items-center justify-center gap-2 text-center">
            <WifiOff className="w-3.5 h-3.5 text-[#E5C07B] shrink-0" />
            <span>
              İnternet bağlantısı kesildi — sayfayı kapatma, bağlantın geri geldiğinde kaldığın yerden devam edebilirsin.
            </span>
          </div>
        </div>
      )}

      {/* Oturum Süresi Doldu (401) Kurtarma Bandı */}
      {sessionExpiredNotice && (
        <div
          role="alert"
          className="w-full bg-[#FDF7F7] border-b border-[#F0D4D4] px-4 py-3 text-xs text-[#991B1B]"
        >
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>
                Güvenlik nedeniyle oturum süren doldu. E-posta doğrulama koduyla yeniden giriş yapabilirsin.
              </span>
            </span>
            <button
              type="button"
              onClick={() => clearLocalSessionState(false, profile.email)}
              className="px-3.5 py-1.5 rounded-md bg-[#991B1B] hover:bg-[#7F1D1D] text-white font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              Yeniden Giriş Yap
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 w-full">
        {activeSection === 'giris' && !profile.registrationCompleted && (
          <LoginSection
            initialEmail={loginPrefillEmail}
            onLoginSuccess={handleLoginSuccess}
            onSwitchToRegister={(prefill) => {
              if (prefill?.email) {
                setProfile((prev) => ({
                  ...prev,
                  email: prefill.email,
                  emailVerified: false,
                  smsVerified: false,
                  emailVerificationId: undefined,
                  emailVerificationProof: undefined,
                }));
              }
              openRegisterFlow();
            }}
          />
        )}

        {(activeSection === 'kayit' || activeSection === 'sorular') && (
          <QuestionnaireSection
            stepMode={
              activeSection === 'sorular' && profile.registrationCompleted
                ? 'sorular'
                : 'kayit'
            }
            onChangeStepMode={(mode) => {
              if (mode === 'sorular' && !profile.registrationCompleted) return;
              navigateToSection(mode);
            }}
            onRegistrationComplete={handleRegistrationComplete}
            onProfileUpdated={handleProfileUpdated}
            onGoToLogin={(prefillEmail) => openLoginFlow(true, prefillEmail)}
            profile={profile}
            onUpdateProfile={setProfile}
            answers={answers}
            onUpdateAnswer={handleUpdateAnswer}
            onAutoSaveAnswers={handleAutoSaveAnswers}
            onProfileDirtyChange={setHasProfileDraftChanges}
            onSessionExpired={() => setSessionExpiredNotice(true)}
            isSavingAnswers={isSavingAnswers}
            saveAnswersError={saveAnswersError}
            compatibleCandidatesCount={compatibleLiveCount}
            totalPoolCount={liveMatches.length}
            kvkkApproved={isKvkkApproved}
            kvkkConsentId={kvkkConsent.consentId}
            onRequestKvkkModal={() => setIsKvkkModalOpen(true)}
            onFinishQuestionnaire={() => {
              if (!profile.registrationCompleted || !questionnaireCompleted) return;
              void syncAnswersAndOpenMatches();
            }}
          />
        )}

        {activeSection === 'eslesmeler' &&
          profile.registrationCompleted &&
          questionnaireCompleted && (
            <MatchesSection
              profile={profile}
              liveMatches={liveMatches}
              previewMatches={previewMatches}
              isLoadingLive={isLoadingLiveMatches}
              liveError={liveMatchesError}
              onRefreshLiveMatches={() =>
                void loadLiveMatches(profile.serverAuthenticated)
              }
              onSendRealMatchAction={async (targetAliasCode, action, score) => {
                const resp = await sendMatchActionToTurkiyeServer(
                  profile.serverAuthenticated,
                  targetAliasCode,
                  action,
                  score
                );
                if (resp.sessionExpired) {
                  setSessionExpiredNotice(true);
                }
                return resp;
              }}
              onGoToQuestionnaire={() => navigateToSection('sorular')}
            />
          )}
      </main>

      {/* KVKK Modalı */}
      {isKvkkModalOpen && (
        <KvkkConsentSection
          mode="modal"
          consent={kvkkConsent}
          onSaveConsent={setKvkkConsent}
          onClose={() => setIsKvkkModalOpen(false)}
        />
      )}

      {/* Oturum Kapatma & TCK m.138 Kalıcı Hesap Silme Modalı */}
      {isAccountModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isLoggingOut && !isErasingAccount) {
              setIsAccountModalOpen(false);
            }
          }}
          className="fixed inset-0 z-50 bg-[#111113]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="account-modal-title"
        >
          <div className="bg-white rounded-lg border border-[#D4D4D8] max-w-md w-full modal-max-h overflow-y-auto p-5 sm:p-6 space-y-5 animate-section-enter">
            <div className="flex items-start justify-between gap-3 border-b border-[#E5E7EB] pb-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#71717A]">
                  Hesap ve Veri Kontrolü
                </p>
                <h2
                  id="account-modal-title"
                  className="font-serif text-xl font-bold text-[#111113] mt-0.5"
                >
                  Oturumu kapat veya hesabını sil
                </h2>
              </div>
              <button
                type="button"
                disabled={isLoggingOut || isErasingAccount}
                onClick={() => setIsAccountModalOpen(false)}
                aria-label="Kapat"
                className="p-1.5 rounded-md border border-[#E4E4E7] text-[#52525B] hover:text-[#111113] disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 1. Oturumu Kapat */}
            <div className="p-4 rounded-md bg-[#F8F8FA] border border-[#E4E4E7] space-y-2.5">
              <div className="text-xs font-semibold text-[#111113]">
                Sadece oturumu kapat
              </div>
              <p className="text-xs text-[#52525B] leading-relaxed">
                Yanıtladığın sorular kaydedilir ve oturumun güvenle kapatılır. Hesabın saklanmaya devam eder; e-posta adresine gelen 6 haneli kodla dilediğin zaman kaldığın yerden giriş yapabilirsin.
              </p>
              {logoutError && (
                <div role="alert" className="p-2.5 rounded bg-white border border-[#F2CACA] text-xs text-[#991B1B] space-y-2">
                  <p>{logoutError}</p>
                  {logoutSaveFailed && (
                    <button
                      type="button"
                      disabled={isLoggingOut || isErasingAccount}
                      onClick={() => void handleLogoutOnly(true)}
                      className="text-xs font-semibold text-[#111113] hover:text-[#991B1B] underline underline-offset-2 disabled:opacity-50"
                    >
                      Cevapları kaydetmeden yine de çıkış yap
                    </button>
                  )}
                </div>
              )}
              <button
                type="button"
                disabled={isLoggingOut || isErasingAccount}
                onClick={() => void handleLogoutOnly(false)}
                className="w-full py-2.5 px-4 rounded-md border border-[#111113] text-[#111113] hover:bg-[#111113] hover:text-white disabled:opacity-50 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{isLoggingOut ? 'Çıkış Yapılıyor...' : 'Oturumu Kapat'}</span>
              </button>
            </div>

            {/* 2. Kalıcı Hesap Silme */}
            <div className="p-4 rounded-md bg-[#FDF7F7] border border-[#F0D4D4] space-y-3">
              <div className="text-xs font-semibold text-[#991B1B]">
                Hesabımı ve tüm verilerimi kalıcı sil
              </div>
              <p className="text-xs text-[#6E3B3B] leading-relaxed">
                Profilin, 9 soru yanıtların ve tüm eşleşme geçmişin geri döndürülemez biçimde silinir.
              </p>

              <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[#7F1D1D]">
                <input
                  type="checkbox"
                  disabled={isLoggingOut || isErasingAccount}
                  checked={confirmPermanentDelete}
                  onChange={(e) => setConfirmPermanentDelete(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#991B1B] shrink-0"
                />
                <span>
                  Bu işlemin geri alınamayacağını ve tüm verilerimin kalıcı olarak silineceğini onaylıyorum.
                </span>
              </label>

              {eraseError && (
                <div role="alert" className="p-2.5 rounded bg-white border border-[#F2CACA] text-xs text-[#991B1B]">
                  {eraseError}
                </div>
              )}

              <button
                type="button"
                disabled={!confirmPermanentDelete || isErasingAccount || isLoggingOut}
                onClick={handlePermanentDeleteAccount}
                className={`w-full py-2.5 px-4 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                  confirmPermanentDelete && !isErasingAccount && !isLoggingOut
                    ? 'bg-[#991B1B] hover:bg-[#7F1D1D] text-white'
                    : 'bg-[#E9D7D7] text-[#A88282] cursor-not-allowed'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {isErasingAccount
                    ? 'Hesap Siliniyor...'
                    : 'Hesabımı Kalıcı Olarak Sil'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sade Alt Bilgi */}
      <footer className="border-t border-neutral-200 bg-white py-6 mt-12">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-neutral-500">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-display font-extrabold text-sm text-[#111113]">
              BuDevir<span className="text-[#B91C3C]">.</span>
            </span>
            <span>·</span>
            <span className="font-medium text-neutral-700">
              Bu devirde bulmak zor.
            </span>
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setIsKvkkModalOpen(true)}
              className="text-neutral-700 hover:text-[#B91C3C] font-semibold transition-colors"
            >
              KVKK Aydınlatma Metni
            </button>
            <span>budevir.com · 18+</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
export default App;
