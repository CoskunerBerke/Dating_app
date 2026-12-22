import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { AppSection, Navbar } from './components/Navbar';
import { QuestionnaireSection } from './components/QuestionnaireSection';
import { LoginSection } from './components/LoginSection';
import { MatchesSection } from './components/MatchesSection';
import { KvkkConsentSection } from './components/KvkkConsentSection';
import { WelcomeSection } from './components/WelcomeSection';
import { BuDevirLogo } from './components/BuDevirLogo';
import {
  KvkkConsentRecord,
  MatchActionType,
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
  SaveAnswersResult,
  eraseAccountOnTurkiyeServer,
  fetchLiveMatchesFromTurkiyeServer,
  logoutOnTurkiyeServer,
  restoreSessionFromTurkiyeServer,
  saveAnswersOnTurkiyeServer,
  sendMatchActionToTurkiyeServer,
  updateMatchNotificationPreferenceOnTurkiyeServer,
  updateProfileOnTurkiyeServer,
} from './services/turkiyeApiClient';
import { X, Trash2, LogOut, WifiOff, AlertCircle, RefreshCw, Mail } from 'lucide-react';

const AUTH_SYNC_CHANNEL_NAME = 'budevir-auth-sync';
type AuthSyncMessage =
  | { type: 'login'; aliasCode: string }
  | { type: 'logout' }
  | { type: 'erased' };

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
    gender: '',
    lookingFor: '',
    age: 24,
    heightCm: 175,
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
    notifyOnMatchEmail: false,
    registrationCompleted: false,
  };
}

function createInitialKvkkState(): KvkkConsentRecord {
  return {
    generalIlluminationAccepted: false,
    specialCategoryExplicitConsent: false,
    trServerTransferAccepted: false,
  };
}

function createApprovedKvkkState(): KvkkConsentRecord {
  return {
    generalIlluminationAccepted: true,
    specialCategoryExplicitConsent: true,
    trServerTransferAccepted: true,
  };
}

function hasDraftDiff(draft: UserSelfProfile | null, base: UserSelfProfile): boolean {
  if (!draft) return false;
  return (
    draft.firstName !== base.firstName ||
    draft.lastName !== base.lastName ||
    draft.birthDate !== base.birthDate ||
    draft.city !== base.city ||
    draft.hometown !== base.hometown ||
    draft.heightCm !== base.heightCm ||
    draft.bodyType !== base.bodyType ||
    draft.preferredContactPlatform !== base.preferredContactPlatform ||
    draft.phoneNumber !== base.phoneNumber ||
    draft.instagramHandle !== base.instagramHandle ||
    draft.bio !== base.bio ||
    draft.characterTraits.join('|') !== base.characterTraits.join('|') ||
    draft.interests.join('|') !== base.interests.join('|')
  );
}

export function App() {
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
  const [sessionNoticeMessage, setSessionNoticeMessage] = useState<string | null>(null);
  const [isUpdatingAccountAlert, setIsUpdatingAccountAlert] = useState(false);
  const [accountAlertError, setAccountAlertError] = useState<string | null>(null);
  const [sessionRestoreError, setSessionRestoreError] = useState<string | null>(null);
  const [isRetryingRestore, setIsRetryingRestore] = useState(false);
  const [isSavingAnswers, setIsSavingAnswers] = useState(false);
  const [saveAnswersError, setSaveAnswersError] = useState<string | null>(null);
  const [autoSaveWarning, setAutoSaveWarning] = useState<string | null>(null);
  const [loginPrefillEmail, setLoginPrefillEmail] = useState<string>('');
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(true);

  const [profile, setProfile] = useState<UserSelfProfile>(createInitialProfile);
  // Mevcut üyenin "Profilim" sekmesindeki kaydedilmemiş düzenlemelerini uygulama içi sekme geçişlerinde koru
  const [profileEditDraft, setProfileEditDraft] = useState<UserSelfProfile | null>(null);
  const [answers, setAnswers] = useState<Record<string, UserAnswer>>({});
  const [answersDirty, setAnswersDirty] = useState(false);
  const [kvkkConsent, setKvkkConsent] =
    useState<KvkkConsentRecord>(createInitialKvkkState);

  const [liveMatches, setLiveMatches] = useState<MatchAnalysisResult[]>([]);
  const [isLoadingLiveMatches, setIsLoadingLiveMatches] = useState(false);
  const [liveMatchesError, setLiveMatchesError] = useState<string | null>(null);

  const skipUnloadGuardRef = useRef(false);
  const suppressHistoryPushRef = useRef(false);
  const sessionEpochRef = useRef(0);
  const restoreReqIdRef = useRef(0);
  const matchesRequestIdRef = useRef(0);
  const lastPostCompleteAutoSaveMsRef = useRef(0);
  const answersVersionRef = useRef(0);
  const savedVersionRef = useRef(0);
  const accountModalRef = useRef<HTMLDivElement | null>(null);
  const accountPrevFocusRef = useRef<HTMLElement | null>(null);
  const saveChainRef = useRef<Promise<SaveAnswersResult>>(
    Promise.resolve({ ok: true, hasIncompleteAnswers: false, sentCount: 0 })
  );
  const answersRef = useRef<Record<string, UserAnswer>>(answers);
  answersRef.current = answers;
  const activeAliasRef = useRef<string>(profile.aliasCode);
  activeAliasRef.current = profile.aliasCode;
  const activeEmailRef = useRef<string>(profile.email);
  activeEmailRef.current = profile.email;
  const isAuthenticatedRef = useRef<boolean>(Boolean(profile.serverAuthenticated));
  isAuthenticatedRef.current = Boolean(profile.serverAuthenticated);
  const authChannelRef = useRef<BroadcastChannel | null>(null);

  const broadcastAuthSync = useCallback((msg: AuthSyncMessage) => {
    try {
      authChannelRef.current?.postMessage(msg);
    } catch {
      // BroadcastChannel desteklenmeyen kısıtlı tarayıcılarda sessiz geç
    }
  }, []);

  useEffect(() => {
    enforceZeroBrowserStorageLeak();
  }, []);

  // Açık modal varken arka plan kaydırmasını kilitle
  useEffect(() => {
    if (!isAccountModalOpen && !isKvkkModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isAccountModalOpen, isKvkkModalOpen]);

  // Hesap modalı açıkken odak girişi, odak tuzağı (Tab/Shift+Tab), Escape ile kapatma ve odak geri yükleme
  useEffect(() => {
    if (!isAccountModalOpen) return;
    accountPrevFocusRef.current = document.activeElement as HTMLElement | null;
    const dialogEl = accountModalRef.current;
    dialogEl?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoggingOut && !isErasingAccount) {
        setIsAccountModalOpen(false);
        return;
      }
      if (e.key === 'Tab' && dialogEl) {
        const focusable = Array.from(
          dialogEl.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogEl)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      accountPrevFocusRef.current?.focus();
    };
  }, [isAccountModalOpen, isLoggingOut, isErasingAccount]);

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

  const hasProfileDraftChanges = useMemo(
    () =>
      Boolean(profile.serverAuthenticated) &&
      hasDraftDiff(profileEditDraft, profile),
    [profile, profileEditDraft]
  );

  const hasUnsavedWork =
    answersDirty ||
    hasProfileDraftChanges ||
    (!profile.serverAuthenticated && entryView !== 'welcome' && hasAnySessionData);

  // Yalnızca kaydedilmemiş veri varken sekme kapatma / yenileme uyarısı göster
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

  const clearLocalSessionState = useCallback(
    (
      returnToWelcome: boolean,
      prefillEmailForLogin = '',
      noticeMessage: string | null = null
    ) => {
      enforceZeroBrowserStorageLeak();
      sessionEpochRef.current += 1;
      restoreReqIdRef.current += 1;
      matchesRequestIdRef.current += 1;
      lastPostCompleteAutoSaveMsRef.current = 0;
      answersVersionRef.current = 0;
      savedVersionRef.current = 0;
      answersRef.current = {};
      activeAliasRef.current = 'UYE-TR';
      activeEmailRef.current = '';
      isAuthenticatedRef.current = false;
      setProfile(createInitialProfile());
      setProfileEditDraft(null);
      setAnswers({});
      setAnswersDirty(false);
      setIsSavingAnswers(false);
      setSaveAnswersError(null);
      setAutoSaveWarning(null);
      setSessionNoticeMessage(noticeMessage);
      setAccountAlertError(null);
      setIsUpdatingAccountAlert(false);
      setSessionRestoreError(null);
      setEraseError(null);
      setLogoutError(null);
      setLogoutSaveFailed(false);
      setLoginPrefillEmail(prefillEmailForLogin.trim());
      setLiveMatches([]);
      setIsLoadingLiveMatches(false);
      setLiveMatchesError(null);
      setConfirmPermanentDelete(false);
      setIsAccountModalOpen(false);
      setIsKvkkModalOpen(false);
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
    },
    [navigateToSection, openWelcomeFlow]
  );

  // Merkezi 401 / çoklu-sekme uyuşmazlığı geçersizleştirme: tüm hassas verileri (e-posta dahil) anında temizleyip giriş ekranına yönlendirir (503/ağ hatası hariç)
  const invalidateExpiredSession = useCallback(
    (reason: 'expired' | 'mismatch' = 'expired') => {
      const message =
        reason === 'mismatch'
          ? 'Başka bir sekmede oturum değiştiği için bu sekmedeki veriler güvenlik amacıyla temizlendi. Güncel hesabınla yeniden giriş yapabilirsin.'
          : 'Güvenlik nedeniyle oturum süren doldu ve bu ekrandaki veriler temizlendi. E-posta doğrulama koduyla yeniden giriş yapabilirsin.';
      clearLocalSessionState(false, '', message);
    },
    [clearLocalSessionState]
  );

  // Sekmeler arası hesap izolasyonu (BroadcastChannel — bekleyen /api/me restore çağrıları dahil iptal edilir)
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(AUTH_SYNC_CHANNEL_NAME);
    authChannelRef.current = channel;
    channel.onmessage = (event: MessageEvent<AuthSyncMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'erased') {
        // Bekleyen /api/me oturum geri yükleme yanıtı varsa derhal iptal et
        restoreReqIdRef.current += 1;
        sessionEpochRef.current += 1;
        setIsRestoringSession(false);
        setIsRetryingRestore(false);
        if (isAuthenticatedRef.current) {
          clearLocalSessionState(true);
        }
      } else if (msg.type === 'logout') {
        restoreReqIdRef.current += 1;
        sessionEpochRef.current += 1;
        setIsRestoringSession(false);
        setIsRetryingRestore(false);
        if (isAuthenticatedRef.current) {
          clearLocalSessionState(
            false,
            '',
            'Başka bir sekmede oturum kapatıldığı için bu sekme güvenlik amacıyla sonlandırıldı.'
          );
        }
      } else if (msg.type === 'login') {
        setIsRetryingRestore(false);
        if (!isAuthenticatedRef.current) {
          // Açılışta devam eden eski /api/me isteği varsa iptal et
          restoreReqIdRef.current += 1;
          setIsRestoringSession(false);
        } else if (msg.aliasCode && msg.aliasCode !== activeAliasRef.current) {
          invalidateExpiredSession('mismatch');
        }
      }
    };
    return () => {
      authChannelRef.current = null;
      channel.close();
    };
  }, [clearLocalSessionState, invalidateExpiredSession]);

  const loadLiveMatches = useCallback(
    async (isAuthenticated?: boolean, aliasOverride?: string) => {
      if (!isAuthenticated) {
        setLiveMatches([]);
        setLiveMatchesError(null);
        setIsLoadingLiveMatches(false);
        return;
      }
      const epoch = sessionEpochRef.current;
      const reqId = ++matchesRequestIdRef.current;
      const expectedAlias = aliasOverride || activeAliasRef.current;
      setIsLoadingLiveMatches(true);
      setLiveMatchesError(null);
      try {
        const resp = await fetchLiveMatchesFromTurkiyeServer(true, expectedAlias);
        if (epoch !== sessionEpochRef.current || reqId !== matchesRequestIdRef.current) {
          return;
        }
        if (resp.ok) {
          setLiveMatches(resp.matches);
          setSessionNoticeMessage(null);
        } else if (resp.sessionExpired || resp.sessionMismatch) {
          invalidateExpiredSession(resp.sessionMismatch ? 'mismatch' : 'expired');
        } else {
          setLiveMatchesError(
            resp.errorMessage || 'Aday listesi yenilenemedi. Bağlantını kontrol edip tekrar dene.'
          );
        }
      } finally {
        if (epoch === sessionEpochRef.current && reqId === matchesRequestIdRef.current) {
          setIsLoadingLiveMatches(false);
        }
      }
    },
    [invalidateExpiredSession]
  );

  // Sıralı (serialized) cevap kaydı: paralel isteklerin eski veriyle üstüne yazmasını ve yarım cevapların kaydedilmiş sayılmasını engeller
  const enqueueSaveAnswers = useCallback(
    (isAuthenticated?: boolean) => {
      const epoch = sessionEpochRef.current;
      const expectedAlias = activeAliasRef.current;
      const runSave = async (): Promise<SaveAnswersResult> => {
        if (epoch !== sessionEpochRef.current) {
          return { ok: false, errorMessage: 'Oturum değişti.' };
        }
        const snapVersion = answersVersionRef.current;
        if (!isAuthenticated || savedVersionRef.current >= snapVersion) {
          return { ok: true, hasIncompleteAnswers: false, sentCount: 0 };
        }
        const resp = await saveAnswersOnTurkiyeServer(
          true,
          answersRef.current,
          expectedAlias
        );
        if (epoch !== sessionEpochRef.current) {
          return { ok: false, errorMessage: 'Oturum değişti.' };
        }
        if (resp.ok) {
          if (!resp.hasIncompleteAnswers) {
            if (snapVersion > savedVersionRef.current) {
              savedVersionRef.current = snapVersion;
            }
            if (answersVersionRef.current === snapVersion) {
              setAnswersDirty(false);
            }
          }
          setSaveAnswersError(null);
          setAutoSaveWarning(null);
        } else if (resp.sessionExpired || resp.sessionMismatch) {
          invalidateExpiredSession(resp.sessionMismatch ? 'mismatch' : 'expired');
        }
        return resp;
      };

      const nextPromise = saveChainRef.current.then(runSave, runSave);
      saveChainRef.current = nextPromise;
      return nextPromise;
    },
    [invalidateExpiredSession]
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
              const snapVersion = answersVersionRef.current;
              setSaveAnswersError(null);
              setIsSavingAnswers(true);
              void enqueueSaveAnswers(true)
                .then((r) => {
                  if (epoch !== sessionEpochRef.current) return;
                  if (
                    r.ok &&
                    !r.hasIncompleteAnswers &&
                    answersVersionRef.current === snapVersion
                  ) {
                    setEntryView('app');
                    setActiveSection('eslesmeler');
                    window.scrollTo({ top: 0 });
                    void loadLiveMatches(true);
                  } else {
                    setEntryView('app');
                    setActiveSection('sorular');
                    setSaveAnswersError(
                      r.errorMessage ||
                        'Cevapların kaydedilemedi veya eksik kalan bir seçim var. Lütfen tekrar dene.'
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

  // Her soru geçişinde arka planda kademeli kayıt (9/9 sonrası hızlı düzenlemeleri sunucu kotasını aşmadan birleştirir; manuel "Tekrar dene" force=true ile bekletilmez)
  const handleAutoSaveAnswers = useCallback(
    (force = false) => {
      if (!profile.serverAuthenticated) return;
      if (!answersDirty && savedVersionRef.current >= answersVersionRef.current) return;
      if (questionnaireCompleted && !force) {
        const now = Date.now();
        if (
          lastPostCompleteAutoSaveMsRef.current > 0 &&
          now - lastPostCompleteAutoSaveMsRef.current < 25_000
        ) {
          return;
        }
        lastPostCompleteAutoSaveMsRef.current = now;
      } else if (questionnaireCompleted && force) {
        lastPostCompleteAutoSaveMsRef.current = Date.now();
      }
      const epoch = sessionEpochRef.current;
      void enqueueSaveAnswers(true).then((resp) => {
        if (epoch !== sessionEpochRef.current) return;
        if (!resp.ok && !resp.sessionExpired && !resp.sessionMismatch) {
          lastPostCompleteAutoSaveMsRef.current = 0;
          setAutoSaveWarning(
            resp.errorMessage ||
              'Otomatik kayıt geçici olarak yapılamadı. Bağlantın düzeldiğinde veya bitişte tekrar denenecek.'
          );
        }
      });
    },
    [profile.serverAuthenticated, answersDirty, questionnaireCompleted, enqueueSaveAnswers]
  );

  const syncAnswersAndOpenMatches = useCallback(async () => {
    if (isSavingAnswers) return;
    setSaveAnswersError(null);
    setAutoSaveWarning(null);

    const needsSave =
      answersDirty || savedVersionRef.current < answersVersionRef.current;

    if (profile.serverAuthenticated && needsSave) {
      const snapVersion = answersVersionRef.current;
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
        if (
          saveResp.hasIncompleteAnswers ||
          answersVersionRef.current !== snapVersion ||
          savedVersionRef.current < answersVersionRef.current
        ) {
          setSaveAnswersError(
            'Kayıt sırasında cevaplarında değişiklik oldu veya tamamlanmamış bir soru kaldı. Lütfen tekrar dene.'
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
        if (saveResp.sessionExpired || saveResp.sessionMismatch) {
          return;
        }
        if (!saveResp.ok) {
          setLogoutSaveFailed(true);
          setLogoutError(
            saveResp.errorMessage ||
              'Kaydedilmemiş cevapların sunucuya gönderilemedi; tekrar deneyebilir veya kaydetmeden çıkış yapabilirsin.'
          );
          return;
        }
        if (saveResp.ok && saveResp.hasIncompleteAnswers) {
          setLogoutSaveFailed(true);
          setLogoutError(
            'Tamamlanan yanıtların kaydedildi ancak yarım kalan bir soru seçimin var. Çıkış yaparsan bu yarım seçim saklanmaz.'
          );
          return;
        }
      }
      const logoutResp = await logoutOnTurkiyeServer(
        profile.serverAuthenticated,
        activeAliasRef.current
      );
      if (!logoutResp.ok) {
        if (logoutResp.sessionMismatch) {
          invalidateExpiredSession('mismatch');
          return;
        }
        setLogoutError(
          logoutResp.errorMessage ||
            'Oturum sunucuda kapatılamadı. Ortak cihaz güvenliği için bağlantını kontrol edip tekrar dene.'
        );
        return;
      }
      broadcastAuthSync({ type: 'logout' });
      clearLocalSessionState(false);
    } finally {
      setIsLoggingOut(false);
      skipUnloadGuardRef.current = false;
    }
  };

  // TCK m.138 — Hesabı Kalıcı Sil (Fail-closed: sunucu onaylamadan silindi sayma)
  const handlePermanentDeleteAccount = async () => {
    if (!confirmPermanentDelete || isErasingAccount || isLoggingOut) return;
    setEraseError(null);
    setIsErasingAccount(true);
    try {
      if (profile.serverAuthenticated) {
        const eraseResp = await eraseAccountOnTurkiyeServer(
          true,
          activeAliasRef.current
        );
        if (!eraseResp.ok) {
          if (eraseResp.sessionExpired || eraseResp.sessionMismatch) {
            invalidateExpiredSession(
              eraseResp.sessionMismatch ? 'mismatch' : 'expired'
            );
            return;
          }
          setEraseError(
            eraseResp.errorMessage ||
              'Hesap silme işlemi tamamlanamadı. Bağlantını kontrol edip tekrar dene.'
          );
          return;
        }
      }
      broadcastAuthSync({ type: 'erased' });
      skipUnloadGuardRef.current = true;
      clearLocalSessionState(true);
      skipUnloadGuardRef.current = false;
    } finally {
      setIsErasingAccount(false);
    }
  };

  // Yeni Kayıt Başarılı
  const handleRegistrationComplete = useCallback(
    (
      completedProfile: UserSelfProfile,
      consentCode?: string,
      consentTimestamp?: string
    ) => {
      sessionEpochRef.current += 1;
      restoreReqIdRef.current += 1;
      matchesRequestIdRef.current += 1;
      lastPostCompleteAutoSaveMsRef.current = 0;
      answersVersionRef.current = 0;
      savedVersionRef.current = 0;
      answersRef.current = {};
      activeAliasRef.current = completedProfile.aliasCode;
      activeEmailRef.current = completedProfile.email;
      isAuthenticatedRef.current = Boolean(completedProfile.serverAuthenticated);
      setAnswers({});
      setAnswersDirty(false);
      setProfileEditDraft(null);
      setLiveMatches([]);
      setLiveMatchesError(null);
      setSaveAnswersError(null);
      setAutoSaveWarning(null);
      setSessionNoticeMessage(null);
      setAccountAlertError(null);
      setSessionRestoreError(null);
      setProfile({
        ...completedProfile,
        emailVerificationProof: undefined,
        registrationCompleted: true,
      });
      if (completedProfile.serverAuthenticated && completedProfile.aliasCode) {
        broadcastAuthSync({ type: 'login', aliasCode: completedProfile.aliasCode });
      }
      if (completedProfile.serverAuthenticated && consentCode) {
        setKvkkConsent((prev) => ({
          ...prev,
          consentId: consentCode,
          ...(consentTimestamp ? { consentTimestamp } : {}),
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
    [broadcastAuthSync, navigateToSection]
  );

  // Mevcut Üye Profil Güncelleme (oturum sürümü korumalı: çıkış/hesap değişimi sonrası geciken yanıt eski profili diriltemez)
  const handleProfileUpdated = useCallback(
    async (
      updatedProfile: UserSelfProfile
    ): Promise<{ ok: boolean; errorMessage?: string }> => {
      const epoch = sessionEpochRef.current;
      const expectedAlias = activeAliasRef.current;
      const updResp = await updateProfileOnTurkiyeServer(
        true,
        updatedProfile,
        expectedAlias
      );
      if (epoch !== sessionEpochRef.current) {
        return { ok: false };
      }
      if (!updResp.ok) {
        if (updResp.sessionExpired || updResp.sessionMismatch) {
          invalidateExpiredSession(updResp.sessionMismatch ? 'mismatch' : 'expired');
          return { ok: false };
        }
        return {
          ok: false,
          errorMessage: updResp.errorMessage || 'Profil güncellenemedi.',
        };
      }

      setProfile((prev) => ({
        ...updatedProfile,
        gender: prev.gender,
        lookingFor: prev.lookingFor,
        notifyOnMatchEmail: prev.notifyOnMatchEmail,
        serverAuthenticated: true,
      }));
      setProfileEditDraft(null);
      const allDone =
        QUESTIONS.filter((q) => isSingleQuestionValid(q, answersRef.current[q.id])).length ===
        QUESTIONS.length;
      if (allDone) {
        const needsSave =
          answersDirty || savedVersionRef.current < answersVersionRef.current;
        if (needsSave) {
          const snapVersion = answersVersionRef.current;
          setSaveAnswersError(null);
          setIsSavingAnswers(true);
          try {
            const saveResp = await enqueueSaveAnswers(true);
            if (epoch !== sessionEpochRef.current) {
              return { ok: false };
            }
            if (saveResp.sessionExpired || saveResp.sessionMismatch) {
              return { ok: false };
            }
            if (
              !saveResp.ok ||
              saveResp.hasIncompleteAnswers ||
              answersVersionRef.current !== snapVersion ||
              savedVersionRef.current < answersVersionRef.current
            ) {
              setSaveAnswersError(
                saveResp.errorMessage ||
                  'Profilin güncellendi ancak kaydedilmemiş soru yanıtların gönderilemedi. Lütfen tekrar dene.'
              );
              navigateToSection('sorular');
              return { ok: true };
            }
          } finally {
            if (epoch === sessionEpochRef.current) {
              setIsSavingAnswers(false);
            }
          }
        }
        if (epoch !== sessionEpochRef.current) {
          return { ok: false };
        }
        navigateToSection('eslesmeler');
        void loadLiveMatches(true, expectedAlias);
      } else {
        navigateToSection('sorular');
      }
      return { ok: true };
    },
    [
      answersDirty,
      enqueueSaveAnswers,
      invalidateExpiredSession,
      loadLiveMatches,
      navigateToSection,
    ]
  );

  // Kayıtlı Üye Giriş veya HttpOnly Oturum Geri Yükleme Başarılı
  const handleLoginSuccess = useCallback(
    (result: LiveLoginResult, fromExplicitLogin = true) => {
      sessionEpochRef.current += 1;
      restoreReqIdRef.current += 1;
      matchesRequestIdRef.current += 1;
      lastPostCompleteAutoSaveMsRef.current = 0;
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
        smsVerified: Boolean(serverProfile.smsVerified),
        registrationCompleted: true,
      };

      const hydratedAnswers = result.answers || {};
      answersVersionRef.current = 0;
      savedVersionRef.current = 0;
      answersRef.current = hydratedAnswers;
      activeAliasRef.current = hydratedProfile.aliasCode;
      activeEmailRef.current = hydratedProfile.email;
      isAuthenticatedRef.current = Boolean(hydratedProfile.serverAuthenticated);
      if (fromExplicitLogin && hydratedProfile.serverAuthenticated && hydratedProfile.aliasCode) {
        broadcastAuthSync({ type: 'login', aliasCode: hydratedProfile.aliasCode });
      }
      setKvkkConsent({
        ...createApprovedKvkkState(),
        ...(result.consentCode ? { consentId: result.consentCode } : {}),
        ...(result.consentTimestamp ? { consentTimestamp: result.consentTimestamp } : {}),
      });
      setProfile(hydratedProfile);
      setProfileEditDraft(null);
      setAnswers(hydratedAnswers);
      setAnswersDirty(false);
      setLiveMatches([]);
      setLiveMatchesError(null);
      setSaveAnswersError(null);
      setAutoSaveWarning(null);
      setSessionNoticeMessage(null);
      setAccountAlertError(null);
      setSessionRestoreError(null);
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
        void loadLiveMatches(true, hydratedProfile.aliasCode);
      }
    },
    [broadcastAuthSync, loadLiveMatches, navigateToSection]
  );

  const attemptSessionRestore = useCallback(async () => {
    const epoch = sessionEpochRef.current;
    const reqId = ++restoreReqIdRef.current;
    setIsRetryingRestore(true);
    try {
      const res = await restoreSessionFromTurkiyeServer();
      if (epoch !== sessionEpochRef.current || reqId !== restoreReqIdRef.current) {
        return;
      }
      if (res.ok && res.authenticated) {
        setSessionRestoreError(null);
        handleLoginSuccess(res, false);
      } else if (res.networkError) {
        setSessionRestoreError(
          res.errorMessage ||
            'Sunucuya ulaşılamadığı için mevcut oturum kontrol edilemedi.'
        );
      } else {
        setSessionRestoreError(null);
      }
    } finally {
      if (epoch === sessionEpochRef.current && reqId === restoreReqIdRef.current) {
        setIsRetryingRestore(false);
      }
    }
  }, [handleLoginSuccess]);

  // Sayfa ilk açıldığında aktif HttpOnly oturumu kontrol et
  useEffect(() => {
    let active = true;
    const epoch = sessionEpochRef.current;
    const reqId = ++restoreReqIdRef.current;
    void restoreSessionFromTurkiyeServer()
      .then((res) => {
        if (!active || epoch !== sessionEpochRef.current || reqId !== restoreReqIdRef.current) {
          return;
        }
        if (res.ok && res.authenticated) {
          setSessionRestoreError(null);
          handleLoginSuccess(res, false);
        } else if (res.networkError) {
          setSessionRestoreError(
            res.errorMessage ||
              'Sunucuya ulaşılamadığı için mevcut oturum kontrol edilemedi.'
          );
        }
      })
      .finally(() => {
        if (active) setIsRestoringSession(false);
      });
    return () => {
      active = false;
    };
  }, [handleLoginSuccess]);

  // İnternet bağlantısı kopma / geri gelme canlı dinleyicisi (+ oturum geri yükleme kurtarması)
  useEffect(() => {
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => {
      setIsOffline(false);
      if (sessionRestoreError && entryView === 'welcome' && !profile.serverAuthenticated) {
        void attemptSessionRestore();
      }
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [sessionRestoreError, entryView, profile.serverAuthenticated, attemptSessionRestore]);

  const handleToggleMatchEmailAlert = useCallback(
    async (enabled: boolean) => {
      const requestEpoch = sessionEpochRef.current;
      const resp = await updateMatchNotificationPreferenceOnTurkiyeServer(
        profile.serverAuthenticated,
        enabled,
        activeAliasRef.current
      );
      if (sessionEpochRef.current !== requestEpoch) {
        return { ok: false };
      }
      if (resp.sessionExpired || resp.sessionMismatch) {
        invalidateExpiredSession(resp.sessionMismatch ? 'mismatch' : 'expired');
        return { ok: false };
      }
      if (resp.ok) {
        const nextVal = Boolean(resp.notifyOnMatchEmail);
        setProfile((prev) => ({
          ...prev,
          notifyOnMatchEmail: nextVal,
        }));
        return { ok: true, enabled: nextVal };
      }
      return {
        ok: false,
        errorMessage: resp.errorMessage || 'Bildirim tercihin kaydedilemedi.',
      };
    },
    [profile.serverAuthenticated, invalidateExpiredSession]
  );

  const handleAccountModalAlertToggle = async () => {
    if (isUpdatingAccountAlert || isLoggingOut || isErasingAccount) return;
    setIsUpdatingAccountAlert(true);
    setAccountAlertError(null);
    try {
      const res = await handleToggleMatchEmailAlert(!profile.notifyOnMatchEmail);
      if (!res.ok && res.errorMessage) {
        setAccountAlertError(res.errorMessage);
      }
    } finally {
      setIsUpdatingAccountAlert(false);
    }
  };

  // Sıralı Adım Kilidi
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
    setAutoSaveWarning(null);
    const nextAnswers = {
      ...answersRef.current,
      [questionId]: updated,
    };
    answersRef.current = nextAnswers;
    setAnswers(nextAnswers);
    setAnswersDirty(true);
  };

  // Canlı eşleşme aksiyonu (onay/geri çekme/geç/engelle): sunucu onaylar onaylamaz yerel liveMatches'i de güncelle ki
  // sonraki yenileme ağ hatası verse dahi geçilen/engellenen kartlar asla geri dönmesin
  const handleRealMatchAction = useCallback(
    async (
      targetAliasCode: string,
      action: MatchActionType,
      score: number
    ) => {
      const epoch = sessionEpochRef.current;
      const resp = await sendMatchActionToTurkiyeServer(
        profile.serverAuthenticated,
        targetAliasCode,
        action,
        score,
        activeAliasRef.current
      );
      // Hesap değişimi / çıkış sonrası gecikmeli dönen yanıtın yeni oturuma sızmasını kesin olarak engelle
      if (epoch !== sessionEpochRef.current) {
        return { ok: false, errorMessage: 'Oturum değişti.' };
      }
      if (resp.sessionExpired || resp.sessionMismatch) {
        invalidateExpiredSession(resp.sessionMismatch ? 'mismatch' : 'expired');
        return resp;
      }
      if (resp.alreadyMutual || resp.alreadyPassed) {
        void loadLiveMatches(true);
        return resp;
      }
      if (resp.ok) {
        if (action === 'passed' || action === 'blocked') {
          setLiveMatches((prev) =>
            prev.filter((m) => m.candidate.poolCode !== targetAliasCode)
          );
        } else if (action === 'withdraw') {
          setLiveMatches((prev) =>
            prev.map((m) =>
              m.candidate.poolCode === targetAliasCode
                ? {
                    ...m,
                    candidate: {
                      ...m.candidate,
                      relationState: 'none',
                    },
                  }
                : m
            )
          );
        } else if (action === 'interested') {
          const nextRelation =
            resp.status === 'mutual_unlocked' ? 'mutual_unlocked' : 'requested';
          setLiveMatches((prev) =>
            prev.map((m) => {
              if (m.candidate.poolCode !== targetAliasCode) return m;
              const unlocked = resp.unlockedContact;
              return {
                ...m,
                candidate: {
                  ...m.candidate,
                  relationState: nextRelation,
                  ...(unlocked
                    ? {
                        preferredContactPlatform: unlocked.platform,
                        whatsappNumber:
                          unlocked.platform === 'whatsapp' ? unlocked.value : '',
                        instagramHandle:
                          unlocked.platform === 'instagram' ? unlocked.value : '',
                        emailAddress:
                          unlocked.platform === 'email' ? unlocked.value : '',
                      }
                    : {}),
                  ...(Array.isArray(resp.preferNotToSayTopics)
                    ? { preferNotToSayTopics: resp.preferNotToSayTopics }
                    : {}),
                },
              };
            })
          );
        }
        // Sunucu sıralaması ve karşı taraf geçişleriyle tam senkronizasyon için listeyi tazele
        void loadLiveMatches(true);
      }
      return resp;
    },
    [profile.serverAuthenticated, loadLiveMatches, invalidateExpiredSession]
  );

  const previewMatches = useMemo(() => {
    if (profile.lookingFor !== 'erkek' && profile.lookingFor !== 'kadin') {
      return [];
    }
    const targetCandidates = CANDIDATE_POOL.filter(
      (c) => c.gender === profile.lookingFor
    );
    return targetCandidates
      .map((cand) => analyzeCompatibility(answers, cand, profile))
      .sort((a, b) => b.overallScore - a.overallScore);
  }, [answers, profile]);

  const incomingRequestCount = useMemo(
    () =>
      liveMatches.filter((m) => m.candidate.relationState === 'incoming_request')
        .length,
    [liveMatches]
  );

  // 0A. Sayfa ilk açıldığında aktif oturumu sessizce kontrol et
  if (isRestoringSession) {
    return (
      <div className="min-h-screen bg-[#F8F6F1] flex items-center justify-center">
        <div className="text-center space-y-2.5">
          <BuDevirLogo size="lg" />
          <p className="text-sm text-[#68625B]">Oturum kontrol ediliyor...</p>
        </div>
      </div>
    );
  }

  // 0B. BAŞLANGIÇ EKRANI
  if (entryView === 'welcome') {
    return (
      <>
        {sessionRestoreError && (
          <div
            role="status"
            className="w-full bg-[#F2EEE6] border-b border-[#DDD7CE] px-4 py-3 text-sm text-[#24211E]"
          >
            <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-[#68625B]">
                <WifiOff className="w-4 h-4 text-[#982E3B] shrink-0" />
                <span>{sessionRestoreError}</span>
              </span>
              <button
                type="button"
                disabled={isRetryingRestore}
                onClick={() => void attemptSessionRestore()}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#982E3B] hover:text-[#7D232F] underline underline-offset-4 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isRetryingRestore ? 'animate-spin' : ''}`}
                />
                <span>
                  {isRetryingRestore ? 'Kontrol ediliyor...' : 'Oturumu tekrar kontrol et'}
                </span>
              </button>
            </div>
          </div>
        )}
        <WelcomeSection
          onStartRegister={() => openRegisterFlow()}
          onStartLogin={() => openLoginFlow()}
          onOpenKvkkModal={() => setIsKvkkModalOpen(true)}
        />
        {isKvkkModalOpen && (
          <KvkkConsentSection
            mode="modal"
            consent={kvkkConsent}
            isServerRecorded={Boolean(profile.serverAuthenticated && kvkkConsent.consentId)}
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
    <div className="min-h-screen flex flex-col bg-[#F8F6F1] text-[#24211E] overflow-x-clip">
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
        incomingRequestCount={incomingRequestCount}
      />

      {/* İnternet Bağlantısı Kesildi Bildirimi */}
      {isOffline && (
        <div
          role="status"
          className="w-full bg-[#24211E] text-[#F8F6F1] border-b border-[#3A3530] px-4 py-2.5 text-sm"
        >
          <div className="max-w-5xl mx-auto flex items-center justify-center gap-2 text-center">
            <WifiOff className="w-4 h-4 text-[#D9A760] shrink-0" />
            <span>
              İnternet bağlantısı kesildi — sayfayı kapatma, bağlantın geri geldiğinde kaldığın yerden devam edebilirsin.
            </span>
          </div>
        </div>
      )}

      {/* Oturum Süresi Doldu (401) / Sekme Değişikliği Bildirim Bandı */}
      {sessionNoticeMessage && (
        <div
          role="alert"
          className="w-full bg-[#F7ECEE] border-b border-[#E3C5C9] px-4 py-3 text-sm text-[#7D232F]"
        >
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{sessionNoticeMessage}</span>
            </span>
            <button
              type="button"
              onClick={() => setSessionNoticeMessage(null)}
              className="text-sm font-medium text-[#7D232F] hover:text-[#24211E] underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Kapat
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
            profileEditDraft={profileEditDraft}
            onUpdateProfileEditDraft={setProfileEditDraft}
            onUpdateProfile={setProfile}
            answers={answers}
            onUpdateAnswer={handleUpdateAnswer}
            onAutoSaveAnswers={handleAutoSaveAnswers}
            autoSaveWarning={autoSaveWarning}
            isSavingAnswers={isSavingAnswers}
            saveAnswersError={saveAnswersError}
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
              onSendRealMatchAction={handleRealMatchAction}
              onToggleMatchEmailAlert={handleToggleMatchEmailAlert}
              onGoToQuestionnaire={() => navigateToSection('sorular')}
            />
          )}
      </main>

      {/* KVKK Modalı */}
      {isKvkkModalOpen && (
        <KvkkConsentSection
          mode="modal"
          consent={kvkkConsent}
          isServerRecorded={Boolean(profile.serverAuthenticated && kvkkConsent.consentId)}
          onSaveConsent={setKvkkConsent}
          onClose={() => setIsKvkkModalOpen(false)}
        />
      )}

      {/* Oturum Kapatma & Hesap Silme Modalı */}
      {isAccountModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !isLoggingOut && !isErasingAccount) {
              setIsAccountModalOpen(false);
            }
          }}
          className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="account-modal-title"
        >
          <div
            ref={accountModalRef}
            tabIndex={-1}
            className="bg-paper rounded-lg border border-hairline shadow-sm max-w-md w-full modal-max-h overflow-y-auto p-6 sm:p-7 space-y-6 animate-section-enter focus:outline-none"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#DDD7CE] pb-4">
              <div>
                <p className="text-sm text-stone">
                  Hesap ve gizlilik
                </p>
                <h2
                  id="account-modal-title"
                  className="font-serif text-2xl font-semibold text-[#24211E] mt-1"
                >
                  Hesap yönetimi
                </h2>
              </div>
              <button
                type="button"
                disabled={isLoggingOut || isErasingAccount}
                onClick={() => setIsAccountModalOpen(false)}
                aria-label="Kapat"
                className="p-1.5 rounded border border-[#DDD7CE] text-[#68625B] hover:text-[#24211E] hover:border-[#24211E] disabled:opacity-40 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 1. Yeni Eşleşme E-posta Bildirimi (Aday listesi durumundan bağımsız her zaman erişilebilir) */}
            {profile.serverAuthenticated && (
              <div className="space-y-3 pb-5 border-b border-[#DDD7CE]">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-[#24211E]">
                    Yeni eşleşme e-posta bildirimi
                  </h3>
                  <span
                    className={`text-xs font-semibold px-2.5 py-1 rounded-md shrink-0 ${
                      profile.notifyOnMatchEmail
                        ? 'bg-forest-soft text-forest'
                        : 'bg-surface text-stone'
                    }`}
                  >
                    {profile.notifyOnMatchEmail ? 'Açık' : 'Kapalı'}
                  </span>
                </div>
                <p className="text-sm text-[#68625B] leading-relaxed [overflow-wrap:anywhere]">
                  Kriterlerine uyan yeni bir üye katıldığında{' '}
                  <strong className="font-medium text-[#24211E] [overflow-wrap:anywhere]">
                    {profile.email || 'kayıtlı e-posta adresine'}
                  </strong>{' '}
                  bilgi e-postası gönderilir (en fazla günde bir kez).
                </p>
                {accountAlertError && (
                  <p
                    role="alert"
                    className="p-3 rounded bg-[#F7ECEE] border border-[#E3C5C9] text-sm text-[#7D232F]"
                  >
                    {accountAlertError}
                  </p>
                )}
                <button
                  type="button"
                  disabled={isUpdatingAccountAlert || isLoggingOut || isErasingAccount}
                  onClick={() => void handleAccountModalAlertToggle()}
                  className="w-full py-2.5 px-4 rounded border border-[#8F857A] text-[#24211E] hover:border-[#24211E] hover:bg-surface disabled:opacity-50 text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Mail className="w-4 h-4 shrink-0" />
                  <span>
                    {isUpdatingAccountAlert
                      ? 'Güncelleniyor...'
                      : profile.notifyOnMatchEmail
                      ? 'E-posta bildirimini kapat'
                      : 'E-posta bildirimini aç'}
                  </span>
                </button>
              </div>
            )}

            {/* 2. Oturumu Kapat */}
            <div className="space-y-3 pb-5 border-b border-[#DDD7CE]">
              <h3 className="text-base font-semibold text-[#24211E]">
                Oturumu kapat
              </h3>
              <p className="text-sm text-[#68625B] leading-relaxed">
                Tamamladığın yanıtlar kaydedilir ve oturumun kapatılır. E-posta adresine gelecek 6 haneli kodla dilediğin zaman geri dönebilirsin.
              </p>
              {hasProfileDraftChanges && (
                <p className="text-sm text-[#7D232F] bg-[#F7ECEE] border border-[#E3C5C9] rounded px-3.5 py-2.5">
                  Profilim sekmesinde kaydedilmemiş değişikliklerin var. Çıkış yaparsan bu değişiklikler saklanmaz.
                </p>
              )}
              {logoutError && (
                <div
                  role="alert"
                  className="p-3 rounded bg-[#F7ECEE] border border-[#E3C5C9] text-sm text-[#7D232F] space-y-2"
                >
                  <p>{logoutError}</p>
                  {logoutSaveFailed && (
                    <button
                      type="button"
                      disabled={isLoggingOut || isErasingAccount}
                      onClick={() => void handleLogoutOnly(true)}
                      className="text-sm font-semibold text-[#24211E] hover:text-[#982E3B] underline underline-offset-4 disabled:opacity-50"
                    >
                      Yine de oturumu kapat
                    </button>
                  )}
                </div>
              )}
              <button
                type="button"
                disabled={isLoggingOut || isErasingAccount}
                onClick={() => void handleLogoutOnly(false)}
                className="w-full py-2.5 px-4 rounded border border-[#24211E] text-[#24211E] hover:bg-[#24211E] hover:text-[#F8F6F1] disabled:opacity-50 text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>{isLoggingOut ? 'Çıkış yapılıyor...' : 'Oturumu kapat'}</span>
              </button>
            </div>

            {/* 2. Kalıcı Hesap Silme */}
            <div className="space-y-3">
              <h3 className="text-base font-semibold text-[#982E3B]">
                Hesabımı kalıcı olarak sil
              </h3>
              <p className="text-sm text-[#68625B] leading-relaxed">
                Profilin, 9 soru yanıtların ve eşleşme onayların canlı veritabanından anında ve geri döndürülemez biçimde silinir. Yasal zorunluluk gereği kimlikten ayrıştırılmış rıza, erişim denetimi ve imha ispat kayıtları saklanır; şifreli yedekler ise en geç 14 gün içinde otomatik olarak silinir.
              </p>

              <label className="flex items-start gap-2.5 cursor-pointer text-sm text-[#24211E]">
                <input
                  type="checkbox"
                  disabled={isLoggingOut || isErasingAccount}
                  checked={confirmPermanentDelete}
                  onChange={(e) => setConfirmPermanentDelete(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-[#982E3B] shrink-0"
                />
                <span>
                  Bu işlemin geri alınamayacağını ve profil verilerimin kalıcı olarak silineceğini onaylıyorum.
                </span>
              </label>

              {eraseError && (
                <div
                  role="alert"
                  className="p-3 rounded bg-[#F7ECEE] border border-[#E3C5C9] text-sm text-[#7D232F]"
                >
                  {eraseError}
                </div>
              )}

              <button
                type="button"
                disabled={!confirmPermanentDelete || isErasingAccount || isLoggingOut}
                onClick={handlePermanentDeleteAccount}
                className={`w-full py-2.5 px-4 rounded text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors ${
                  confirmPermanentDelete && !isErasingAccount && !isLoggingOut
                    ? 'bg-[#982E3B] hover:bg-[#7D232F] text-[#F8F6F1]'
                    : 'bg-[#E6E0D6] text-[#9A938A] cursor-not-allowed'
                }`}
              >
                <Trash2 className="w-4 h-4" />
                <span>
                  {isErasingAccount
                    ? 'Hesap siliniyor...'
                    : 'Hesabımı kalıcı olarak sil'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sade Editoryal Alt Bilgi */}
      <footer className="border-t border-[#DDD7CE] bg-[#F8F6F1] py-7 mt-14">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-sm text-[#68625B]">
          <div className="flex flex-wrap items-center gap-3">
            <BuDevirLogo size="sm" />
            <span className="text-[#DDD7CE]">·</span>
            <span>Bu devirde bulmak zor.</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setIsKvkkModalOpen(true)}
              className="text-[#24211E] hover:text-[#982E3B] underline underline-offset-4 decoration-[#DDD7CE] hover:decoration-[#982E3B] transition-colors"
            >
              KVKK ve Gizlilik
            </button>
            <span>budevir.com · 18+</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
