import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { AppSection, Navbar } from './components/Navbar';
import {
  QuestionnaireSection,
  isSingleQuestionValid,
} from './components/QuestionnaireSection';
import { LoginSection } from './components/LoginSection';
import { MatchesSection } from './components/MatchesSection';
import { KvkkConsentSection } from './components/KvkkConsentSection';
import {
  KvkkConsentRecord,
  MatchAnalysisResult,
  UserAnswer,
  UserSelfProfile,
} from './types/domain';
import { QUESTIONS } from './data/questionsData';
import { CANDIDATE_POOL } from './data/candidatesPool';
import { analyzeCompatibility } from './services/matchingEngine';
import { enforceZeroBrowserStorageLeak } from './utils/cryptoVault';
import { formatTurkishMobileInput } from './utils/security';
import {
  LiveLoginResult,
  eraseAccountOnTurkiyeServer,
  fetchLiveMatchesFromTurkiyeServer,
  logoutOnTurkiyeServer,
  saveAnswersOnTurkiyeServer,
  sendMatchActionToTurkiyeServer,
} from './services/turkiyeApiClient';
import { X, Trash2, LogOut, WifiOff, AlertCircle } from 'lucide-react';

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

export function App() {
  // ZORUNLU İLK GİRİŞ KVKK ONAY KAPISI: Siteye ilk girişte onaylanmadan hiçbir form açılmaz
  const [kvkkGateApproved, setKvkkGateApproved] = useState(false);
  const [activeSection, setActiveSection] = useState<AppSection>('kayit');
  const [isKvkkModalOpen, setIsKvkkModalOpen] = useState(false);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState(false);
  const [isErasingAccount, setIsErasingAccount] = useState(false);
  const [eraseError, setEraseError] = useState<string | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState(false);
  const [isSavingAnswers, setIsSavingAnswers] = useState(false);
  const [saveAnswersError, setSaveAnswersError] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserSelfProfile>(createInitialProfile);
  const [answers, setAnswers] = useState<Record<string, UserAnswer>>({});
  const [answersDirty, setAnswersDirty] = useState(false);
  const [kvkkConsent, setKvkkConsent] =
    useState<KvkkConsentRecord>(createInitialKvkkState);

  // Canlı Türkiye PostgreSQL Üye Havuzu (Sunucuda puanlanmış, ham özel nitelikli veri sızdırmaz)
  const [liveMatches, setLiveMatches] = useState<MatchAnalysisResult[]>([]);
  const [isLoadingLiveMatches, setIsLoadingLiveMatches] = useState(false);
  const [liveMatchesError, setLiveMatchesError] = useState<string | null>(null);

  const skipUnloadGuardRef = useRef(false);
  const suppressHistoryPushRef = useRef(false);

  useEffect(() => {
    enforceZeroBrowserStorageLeak();
  }, []);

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
    Boolean(profile.serverSessionToken) ||
    Object.keys(answers).length > 0;

  // Yanlışlıkla F5 / yenileme / sekme kapatmaya karşı koruma (RAM-only oturum güvenliği)
  useEffect(() => {
    if (!hasAnySessionData) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (skipUnloadGuardRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasAnySessionData]);

  // Tarayıcı Geri / İleri tuşlarıyla uygulama içi güvenli gezinme (URL'de sıfır veri)
  const navigateToSection = useCallback((next: AppSection, pushHistory = true) => {
    setActiveSection(next);
    if (pushHistory && !suppressHistoryPushRef.current && typeof window !== 'undefined') {
      try {
        window.history.pushState({ budevirSection: next }, '', window.location.pathname);
      } catch {
        // Kısıtlı ortamlarda sessiz geç
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    if (!kvkkGateApproved || typeof window === 'undefined') return;
    try {
      window.history.replaceState(
        { budevirSection: activeSection },
        '',
        window.location.pathname
      );
    } catch {
      // Sessiz geç
    }
    // Yalnızca KVKK kapısı açıldığında başlangıç geçmiş kaydını işaretle
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kvkkGateApproved]);

  useEffect(() => {
    if (!kvkkGateApproved) return;
    const handlePopState = (ev: PopStateEvent) => {
      const target = ev.state?.budevirSection as AppSection | undefined;
      if (!target) return;
      suppressHistoryPushRef.current = true;
      try {
        if (target === 'giris' && !profile.registrationCompleted) {
          setActiveSection('giris');
        } else if (target === 'kayit') {
          setActiveSection('kayit');
        } else if (target === 'sorular' && profile.registrationCompleted) {
          setActiveSection('sorular');
        } else if (
          target === 'eslesmeler' &&
          profile.registrationCompleted &&
          questionnaireCompleted
        ) {
          setActiveSection('eslesmeler');
        }
      } finally {
        suppressHistoryPushRef.current = false;
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [kvkkGateApproved, profile.registrationCompleted, questionnaireCompleted]);

  const loadLiveMatches = useCallback(async (sessionToken?: string) => {
    if (!sessionToken) {
      setLiveMatches([]);
      return;
    }
    setIsLoadingLiveMatches(true);
    setLiveMatchesError(null);
    try {
      const resp = await fetchLiveMatchesFromTurkiyeServer(sessionToken);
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
      setIsLoadingLiveMatches(false);
    }
  }, []);

  // Her "Sonraki Soru" geçişinde arka planda kademeli kayıt (internet/yenileme kaybını önler)
  const handleAutoSaveAnswers = useCallback(async () => {
    if (!profile.serverSessionToken || !answersDirty) return;
    const resp = await saveAnswersOnTurkiyeServer(profile.serverSessionToken, answers);
    if (resp.ok) {
      setAnswersDirty(false);
      setSaveAnswersError(null);
    } else if (resp.sessionExpired) {
      setSessionExpiredNotice(true);
    }
  }, [profile.serverSessionToken, answersDirty, answers]);

  const syncAnswersAndOpenMatches = useCallback(async () => {
    if (isSavingAnswers) return;
    setSaveAnswersError(null);

    if (profile.serverSessionToken && answersDirty) {
      setIsSavingAnswers(true);
      try {
        const saveResp = await saveAnswersOnTurkiyeServer(
          profile.serverSessionToken,
          answers
        );
        if (!saveResp.ok) {
          if (saveResp.sessionExpired) {
            setSessionExpiredNotice(true);
          }
          setSaveAnswersError(
            saveResp.errorMessage ||
              'Cevapların sunucuya kaydedilemedi. Bağlantını kontrol edip tekrar dene.'
          );
          return;
        }
        setAnswersDirty(false);
      } finally {
        setIsSavingAnswers(false);
      }
    }

    navigateToSection('eslesmeler');
    if (profile.serverSessionToken) {
      await loadLiveMatches(profile.serverSessionToken);
    }
  }, [
    isSavingAnswers,
    profile.serverSessionToken,
    answersDirty,
    answers,
    loadLiveMatches,
    navigateToSection,
  ]);

  const clearLocalSessionState = (resetKvkkGate: boolean) => {
    enforceZeroBrowserStorageLeak();
    setProfile(createInitialProfile());
    setAnswers({});
    setAnswersDirty(false);
    setSaveAnswersError(null);
    setSessionExpiredNotice(false);
    setEraseError(null);
    setLiveMatches([]);
    setLiveMatchesError(null);
    setConfirmPermanentDelete(false);
    setIsAccountModalOpen(false);
    if (resetKvkkGate) {
      setKvkkConsent(createInitialKvkkState());
      setKvkkGateApproved(false);
    }
    navigateToSection('kayit', false);
  };

  // Sadece Oturumu Kapat (Önce kaydedilmemiş cevapları güvenceye al, sonra token'ı sunucuda iptal et)
  const handleLogoutOnly = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    skipUnloadGuardRef.current = true;
    try {
      if (profile.serverSessionToken && answersDirty) {
        await saveAnswersOnTurkiyeServer(profile.serverSessionToken, answers);
      }
      await logoutOnTurkiyeServer(profile.serverSessionToken);
      clearLocalSessionState(false);
      navigateToSection('giris', false);
    } finally {
      setIsLoggingOut(false);
      skipUnloadGuardRef.current = false;
    }
  };

  // TCK m.138 — Hesabı ve Tüm Verileri Kalıcı Sil (Fail-closed: sunucu onaylamadan silindi sayma)
  const handlePermanentDeleteAccount = async () => {
    if (!confirmPermanentDelete || isErasingAccount) return;
    setEraseError(null);
    setIsErasingAccount(true);
    try {
      if (profile.serverSessionToken) {
        const eraseResp = await eraseAccountOnTurkiyeServer(profile.serverSessionToken);
        if (!eraseResp.ok) {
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

  // Kayıtlı Üye E-posta + 6 Haneli Kod Giriş Başarılı
  const handleLoginSuccess = (result: LiveLoginResult) => {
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
      serverSessionToken: result.sessionToken,
      emailVerified: true,
      smsVerified: true,
      registrationCompleted: true,
    };

    const hydratedAnswers = result.answers || {};
    setProfile(hydratedProfile);
    setAnswers(hydratedAnswers);
    setAnswersDirty(false);
    setSaveAnswersError(null);
    setSessionExpiredNotice(false);

    const doneCount = QUESTIONS.filter((q) =>
      isSingleQuestionValid(q, hydratedAnswers[q.id])
    ).length;

    if (doneCount === QUESTIONS.length) {
      navigateToSection('eslesmeler');
      void loadLiveMatches(result.sessionToken);
    } else {
      navigateToSection('sorular');
    }
  };

  // Sıralı Adım Kilidi (01 Kayıt -> 02 Sorular -> 03 Adaylar)
  const handleSafeNavigate = (target: AppSection) => {
    if (target === 'giris') {
      if (profile.registrationCompleted) return;
      navigateToSection('giris');
      return;
    }
    if (target === 'kayit') {
      navigateToSection('kayit');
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
    setSaveAnswersError(null);
    setAnswers((prev) => ({
      ...prev,
      [questionId]: updated,
    }));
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

  // 0. ADIM: İLK GİRİŞTE ZORUNLU KVKK ONAY KAPISI
  if (!kvkkGateApproved) {
    return (
      <KvkkConsentSection
        mode="entry_gate"
        consent={kvkkConsent}
        onSaveConsent={setKvkkConsent}
        onApproveAndContinue={(destination) => {
          setKvkkGateApproved(true);
          setActiveSection(destination === 'login' ? 'giris' : 'kayit');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F5F0] text-[#141413] overflow-x-hidden">
      <Navbar
        activeSection={activeSection}
        onNavigate={handleSafeNavigate}
        onOpenKvkkModal={() => setIsKvkkModalOpen(true)}
        onOpenAccountModal={() => {
          setConfirmPermanentDelete(false);
          setEraseError(null);
          setIsAccountModalOpen(true);
        }}
        hasAnySessionData={hasAnySessionData}
        registrationCompleted={profile.registrationCompleted}
        questionnaireCompleted={questionnaireCompleted}
        completedQuestionsCount={completedQuestionsCount}
        totalQuestionsCount={QUESTIONS.length}
      />

      {/* İnternet Bağlantısı Kesildi Bildirimi */}
      {isOffline && (
        <div
          role="status"
          className="w-full bg-[#141413] text-[#F7F5F0] border-b border-[#2E2D2A] px-4 py-2.5 text-xs"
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
              onClick={() => {
                clearLocalSessionState(false);
                navigateToSection('giris', false);
              }}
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
            onLoginSuccess={handleLoginSuccess}
            onSwitchToRegister={(prefill) => {
              if (prefill?.email) {
                setProfile((prev) => ({
                  ...prev,
                  email: prefill.email,
                  emailVerified: Boolean(prefill.emailVerificationProof),
                  smsVerified: Boolean(prefill.emailVerificationProof),
                  emailVerificationId: prefill.emailVerificationId,
                  emailVerificationProof: prefill.emailVerificationProof,
                }));
              }
              navigateToSection('kayit');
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
            onGoToLogin={() => navigateToSection('giris')}
            profile={profile}
            onUpdateProfile={setProfile}
            answers={answers}
            onUpdateAnswer={handleUpdateAnswer}
            onAutoSaveAnswers={handleAutoSaveAnswers}
            onSessionExpired={() => setSessionExpiredNotice(true)}
            isSavingAnswers={isSavingAnswers}
            saveAnswersError={saveAnswersError}
            compatibleCandidatesCount={compatibleLiveCount}
            totalPoolCount={liveMatches.length}
            kvkkApproved={kvkkConsent.specialCategoryExplicitConsent}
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
                void loadLiveMatches(profile.serverSessionToken)
              }
              onSendRealMatchAction={async (targetAliasCode, action, score) => {
                const resp = await sendMatchActionToTurkiyeServer(
                  profile.serverSessionToken,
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
          className="fixed inset-0 z-50 bg-[#141413]/55 backdrop-blur-[2px] flex items-center justify-center p-4 animate-section-enter"
          role="dialog"
          aria-modal="true"
          aria-labelledby="account-modal-title"
        >
          <div className="bg-white rounded-lg border border-[#D8D2C7] max-w-md w-full p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-[#EBE6DD] pb-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B665D]">
                  Hesap ve Veri Kontrolü
                </p>
                <h2
                  id="account-modal-title"
                  className="font-serif text-xl font-bold text-[#141413] mt-0.5"
                >
                  Oturumu kapat veya hesabını sil
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsAccountModalOpen(false)}
                aria-label="Kapat"
                className="p-1.5 rounded-md border border-[#E2DDD3] text-[#5C574F] hover:text-[#141413]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 1. Oturumu Kapat */}
            <div className="p-4 rounded-md bg-[#FAF8F4] border border-[#E2DDD3] space-y-2.5">
              <div className="text-xs font-semibold text-[#141413]">
                Sadece oturumu kapat
              </div>
              <p className="text-xs text-[#5C574F] leading-relaxed">
                Yanıtladığın sorular kaydedilir, tarayıcı belleği temizlenir ve aktif oturum anahtarın sunucuda iptal edilir. Hesabın Türkiye sunucusunda şifreli olarak saklanmaya devam eder; e-posta adresine gelen 6 haneli kodla dilediğin zaman kaldığın yerden giriş yapabilirsin.
              </p>
              <button
                type="button"
                disabled={isLoggingOut}
                onClick={() => void handleLogoutOnly()}
                className="w-full py-2.5 px-4 rounded-md border border-[#141413] text-[#141413] hover:bg-[#141413] hover:text-white disabled:opacity-50 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{isLoggingOut ? 'Çıkış Yapılıyor...' : 'Oturumu Kapat'}</span>
              </button>
            </div>

            {/* 2. TCK m.138 Kalıcı Veri İmhası */}
            <div className="p-4 rounded-md bg-[#FDF7F7] border border-[#F0D4D4] space-y-3">
              <div className="text-xs font-semibold text-[#991B1B]">
                Hesabımı ve tüm verilerimi kalıcı sil (TCK m.138)
              </div>
              <p className="text-xs text-[#6E3B3B] leading-relaxed">
                Profilin, 9 soru yanıtların ve tüm eşleşme geçmişin veritabanından geri döndürülemez biçimde imha edilir.
              </p>

              <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[#7F1D1D]">
                <input
                  type="checkbox"
                  checked={confirmPermanentDelete}
                  onChange={(e) => setConfirmPermanentDelete(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#991B1B] shrink-0"
                />
                <span>
                  Bu işlemin geri alınamayacağını ve tüm verilerimin kalıcı olarak silineceğini onaylıyorum.
                </span>
              </label>

              {eraseError && (
                <div className="p-2.5 rounded bg-white border border-[#F2CACA] text-xs text-[#991B1B]">
                  {eraseError}
                </div>
              )}

              <button
                type="button"
                disabled={!confirmPermanentDelete || isErasingAccount}
                onClick={handlePermanentDeleteAccount}
                className={`w-full py-2.5 px-4 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                  confirmPermanentDelete && !isErasingAccount
                    ? 'bg-[#991B1B] hover:bg-[#7F1D1D] text-white'
                    : 'bg-[#E9D7D7] text-[#A88282] cursor-not-allowed'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {isErasingAccount
                    ? 'Veriler İmha Ediliyor...'
                    : 'Hesabımı Kalıcı Olarak Sil'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sade Editoryal Alt Bilgi */}
      <footer className="border-t border-[#E2DDD3] bg-[#F7F5F0] py-6 mt-12">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-[#6B665D]">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-serif font-bold text-sm text-[#141413]">
              BuDevir
            </span>
            <span>·</span>
            <span className="font-medium text-[#433F39]">
              Bu devirde bulmak zor.
            </span>
            <span>·</span>
            <button
              type="button"
              onClick={() => setIsKvkkModalOpen(true)}
              className="text-[#1B4D3E] font-semibold hover:underline"
            >
              KVKK Aydınlatma Metni
            </button>
          </div>
          <div>
            budevir.com · Veriler Türkiye’deki sunucularda AES-256-GCM şifreli saklanır
          </div>
        </div>
      </footer>
    </div>
  );
}
export default App;
