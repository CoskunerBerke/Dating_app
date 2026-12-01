import React, { useState, useMemo, useEffect, useCallback } from 'react';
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
import {
  LiveLoginResult,
  eraseAccountOnTurkiyeServer,
  fetchLiveMatchesFromTurkiyeServer,
  logoutOnTurkiyeServer,
  saveAnswersOnTurkiyeServer,
  sendMatchActionToTurkiyeServer,
} from './services/turkiyeApiClient';
import { X, Trash2, LogOut } from 'lucide-react';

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

  const [profile, setProfile] = useState<UserSelfProfile>(createInitialProfile);
  const [answers, setAnswers] = useState<Record<string, UserAnswer>>({});
  const [answersDirty, setAnswersDirty] = useState(false);
  const [kvkkConsent, setKvkkConsent] =
    useState<KvkkConsentRecord>(createInitialKvkkState);

  // Canlı Türkiye PostgreSQL Üye Havuzu (Sunucuda puanlanmış, ham özel nitelikli veri sızdırmaz)
  const [liveMatches, setLiveMatches] = useState<MatchAnalysisResult[]>([]);
  const [isLoadingLiveMatches, setIsLoadingLiveMatches] = useState(false);
  const [liveMatchesError, setLiveMatchesError] = useState<string | null>(null);

  useEffect(() => {
    enforceZeroBrowserStorageLeak();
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
      } else if (resp.errorMessage) {
        setLiveMatchesError(resp.errorMessage);
      }
    } finally {
      setIsLoadingLiveMatches(false);
    }
  }, []);

  const syncAnswersAndOpenMatches = useCallback(async () => {
    if (profile.serverSessionToken && answersDirty) {
      const saved = await saveAnswersOnTurkiyeServer(
        profile.serverSessionToken,
        answers
      );
      if (saved) {
        setAnswersDirty(false);
      }
    }
    setActiveSection('eslesmeler');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (profile.serverSessionToken) {
      await loadLiveMatches(profile.serverSessionToken);
    }
  }, [profile.serverSessionToken, answersDirty, answers, loadLiveMatches]);

  const clearLocalSessionState = (resetKvkkGate: boolean) => {
    enforceZeroBrowserStorageLeak();
    setProfile(createInitialProfile());
    setAnswers({});
    setAnswersDirty(false);
    setLiveMatches([]);
    setLiveMatchesError(null);
    setConfirmPermanentDelete(false);
    setIsAccountModalOpen(false);
    if (resetKvkkGate) {
      setKvkkConsent(createInitialKvkkState());
      setKvkkGateApproved(false);
    }
    setActiveSection('kayit');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Sadece Oturumu Kapat (Sunucuda token iptal edilir; hesap şifreli olarak güvende kalır)
  const handleLogoutOnly = () => {
    void logoutOnTurkiyeServer(profile.serverSessionToken);
    clearLocalSessionState(false);
    setActiveSection('giris');
  };

  // TCK m.138 — Hesabı ve Tüm Verileri Kalıcı Sil
  const handlePermanentDeleteAccount = async () => {
    if (!confirmPermanentDelete) return;
    setIsErasingAccount(true);
    try {
      if (profile.serverSessionToken) {
        await eraseAccountOnTurkiyeServer(profile.serverSessionToken);
      }
      clearLocalSessionState(true);
    } finally {
      setIsErasingAccount(false);
    }
  };

  // Kayıtlı Üye E-posta + 6 Haneli Kod Giriş Başarılı
  const handleLoginSuccess = (result: LiveLoginResult) => {
    const base = createInitialProfile();
    const serverProfile = result.profile || {};
    const hydratedProfile: UserSelfProfile = {
      ...base,
      ...serverProfile,
      serverSessionToken: result.sessionToken,
      emailVerified: true,
      smsVerified: true,
      registrationCompleted: true,
    };

    const hydratedAnswers = result.answers || {};
    setProfile(hydratedProfile);
    setAnswers(hydratedAnswers);
    setAnswersDirty(false);

    const doneCount = QUESTIONS.filter((q) =>
      isSingleQuestionValid(q, hydratedAnswers[q.id])
    ).length;

    if (doneCount === QUESTIONS.length) {
      setActiveSection('eslesmeler');
      void loadLiveMatches(result.sessionToken);
    } else {
      setActiveSection('sorular');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Sıralı Adım Kilidi (01 Kayıt -> 02 Sorular -> 03 Adaylar)
  const handleSafeNavigate = (target: AppSection) => {
    if (target === 'giris') {
      if (profile.registrationCompleted) return;
      setActiveSection('giris');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (target === 'kayit') {
      setActiveSection('kayit');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (target === 'sorular') {
      if (!profile.registrationCompleted) return;
      setActiveSection('sorular');
      window.scrollTo({ top: 0, behavior: 'smooth' });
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
          setIsAccountModalOpen(true);
        }}
        hasAnySessionData={hasAnySessionData}
        registrationCompleted={profile.registrationCompleted}
        questionnaireCompleted={questionnaireCompleted}
        completedQuestionsCount={completedQuestionsCount}
        totalQuestionsCount={QUESTIONS.length}
      />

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
              setActiveSection('kayit');
              window.scrollTo({ top: 0, behavior: 'smooth' });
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
              setActiveSection(mode);
            }}
            onGoToLogin={() => {
              setActiveSection('giris');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            profile={profile}
            onUpdateProfile={setProfile}
            answers={answers}
            onUpdateAnswer={handleUpdateAnswer}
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
              onSendRealMatchAction={(targetAliasCode, action, score) =>
                sendMatchActionToTurkiyeServer(
                  profile.serverSessionToken,
                  targetAliasCode,
                  action,
                  score
                )
              }
              onGoToQuestionnaire={() => setActiveSection('sorular')}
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
                Tarayıcı belleği temizlenir ve aktif oturum anahtarın sunucuda iptal edilir. Hesabın Türkiye sunucusunda şifreli olarak saklanmaya devam eder; e-posta adresinle dilediğin zaman yeniden giriş yapabilirsin.
              </p>
              <button
                type="button"
                onClick={handleLogoutOnly}
                className="w-full py-2.5 px-4 rounded-md border border-[#141413] text-[#141413] hover:bg-[#141413] hover:text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Oturumu Kapat</span>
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
            <span>budevir.com</span>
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
            Veriler Türkiye’deki sunucularda saklanır · Tarayıcıda depolama yapılmaz
          </div>
        </div>
      </footer>
    </div>
  );
}
export default App;
