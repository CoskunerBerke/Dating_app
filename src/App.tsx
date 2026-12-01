import React, { useState, useMemo, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import {
  QuestionnaireSection,
  isSingleQuestionValid,
} from './components/QuestionnaireSection';
import { CriminalRecordSection } from './components/CriminalRecordSection';
import { MatchesSection } from './components/MatchesSection';
import { KvkkConsentSection } from './components/KvkkConsentSection';
import {
  CriminalRecordAnalysis,
  KvkkConsentRecord,
  UserAnswer,
  UserSelfProfile,
} from './types/domain';
import { QUESTIONS } from './data/questionsData';
import { CANDIDATE_POOL } from './data/candidatesPool';
import { analyzeCompatibility } from './services/matchingEngine';
import { enforceZeroBrowserStorageLeak } from './utils/cryptoVault';
import {
  eraseAccountOnTurkiyeServer,
  saveAnswersOnTurkiyeServer,
  saveCriminalStatusOnTurkiyeServer,
} from './services/turkiyeApiClient';

function createInitialProfile(): UserSelfProfile {
  return {
    aliasCode: 'ADAY #TR',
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
    personaTitle: 'Özgür Yolcu',
    relationshipDynamic: 'Uzun Vadeli & Ciddi İlişki',
    bio: '',
    characterTraits: [],
    interests: [],
    preferredContactPlatform: 'whatsapp',
    whatsappNumber: '',
    instagramHandle: '',
    contactPreferenceConfirmed: true,
    smsVerified: false,
    registrationCompleted: false,
  };
}

function createInitialCriminalState(): CriminalRecordAnalysis {
  return {
    status: 'not_uploaded',
    uploaded: false,
    adliSicilKaydiYoktur: false,
    arsivKaydiYoktur: false,
    hasActiveOrArchiveRecord: false,
    rawPdfPurged: true,
    summaryTitle: 'Adli Sicil Belgesi: Yüklenmedi',
    summaryDetail:
      'Henüz e-Devlet Adli Sicil PDF belgesi yüklenmedi. Yüklemediğiniz sürece eşleştiğiniz adaylarda "Adli Sicil Belgesi: Yüklenmedi" yazar.',
    profileAutoStamp: 'Adli Sicil Belgesi: Yüklenmedi',
    detectedClauses: [],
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
  const [activeSection, setActiveSection] = useState<
    'kayit' | 'sorular' | 'sabika' | 'eslesmeler'
  >('kayit');
  const [isKvkkModalOpen, setIsKvkkModalOpen] = useState(false);
  const [criminalStepCompleted, setCriminalStepCompleted] = useState(false);

  const [profile, setProfile] = useState<UserSelfProfile>(createInitialProfile);
  const [answers, setAnswers] = useState<Record<string, UserAnswer>>({});
  const [kvkkConsent, setKvkkConsent] =
    useState<KvkkConsentRecord>(createInitialKvkkState);
  const [criminalAnalysis, setCriminalAnalysis] = useState<CriminalRecordAnalysis>(
    createInitialCriminalState
  );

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
    Object.keys(answers).length > 0;

  const handleResetSession = () => {
    void eraseAccountOnTurkiyeServer(profile.serverSessionToken);
    enforceZeroBrowserStorageLeak();
    setProfile(createInitialProfile());
    setAnswers({});
    setKvkkConsent(createInitialKvkkState());
    setCriminalAnalysis(createInitialCriminalState());
    setCriminalStepCompleted(false);
    setActiveSection('kayit');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Sıralı Adım Kilidi: Bir önceki adım tamamlanmadan sonraki adıma geçilemez
  const handleSafeNavigate = (
    target: 'kayit' | 'sorular' | 'sabika' | 'eslesmeler'
  ) => {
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
    if (target === 'sabika') {
      if (!profile.registrationCompleted || !questionnaireCompleted) return;
      setActiveSection('sabika');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (target === 'eslesmeler') {
      if (
        !profile.registrationCompleted ||
        !questionnaireCompleted ||
        !criminalStepCompleted
      ) {
        return;
      }
      setActiveSection('eslesmeler');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleUpdateAnswer = (questionId: string, updated: UserAnswer) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: updated,
    }));
  };

  const calculatedMatches = useMemo(() => {
    const targetCandidates = CANDIDATE_POOL.filter(
      (c) => c.gender === profile.lookingFor
    );
    return targetCandidates
      .map((cand) => analyzeCompatibility(answers, cand, profile))
      .sort((a, b) => b.overallScore - a.overallScore);
  }, [answers, profile]);

  const compatibleCandidatesCount = useMemo(
    () => calculatedMatches.filter((m) => !m.isBlockedByRedFilter).length,
    [calculatedMatches]
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-zinc-900 overflow-x-hidden">
      <Navbar
        activeSection={activeSection}
        onNavigate={handleSafeNavigate}
        onOpenKvkkModal={() => setIsKvkkModalOpen(true)}
        onResetSession={handleResetSession}
        hasAnySessionData={hasAnySessionData}
        registrationCompleted={profile.registrationCompleted}
        questionnaireCompleted={questionnaireCompleted}
        criminalStepCompleted={criminalStepCompleted}
        completedQuestionsCount={completedQuestionsCount}
        totalQuestionsCount={QUESTIONS.length}
      />

      <main className="flex-1 w-full">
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
            profile={profile}
            onUpdateProfile={setProfile}
            answers={answers}
            onUpdateAnswer={handleUpdateAnswer}
            compatibleCandidatesCount={compatibleCandidatesCount}
            totalPoolCount={calculatedMatches.length}
            kvkkApproved={kvkkConsent.specialCategoryExplicitConsent}
            onToggleKvkkApproved={(approved) =>
              setKvkkConsent((prev) => ({
                ...prev,
                generalIlluminationAccepted: approved,
                specialCategoryExplicitConsent: approved,
                zeroRetentionPdfAccepted: approved,
                trServerTransferAccepted: approved,
              }))
            }
            onRequestKvkkModal={() => setIsKvkkModalOpen(true)}
            onFinishQuestionnaire={() => {
              if (!profile.registrationCompleted || !questionnaireCompleted) return;
              void saveAnswersOnTurkiyeServer(profile.serverSessionToken, answers);
              setActiveSection('sabika');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {activeSection === 'sabika' &&
          profile.registrationCompleted &&
          questionnaireCompleted && (
            <CriminalRecordSection
              analysis={criminalAnalysis}
              onUpdateAnalysis={(res) => {
                setCriminalAnalysis(res);
                void saveCriminalStatusOnTurkiyeServer(profile.serverSessionToken, res);
                if (res.uploaded) {
                  setCriminalStepCompleted(true);
                }
              }}
              onContinueToMatches={() => {
                void saveCriminalStatusOnTurkiyeServer(
                  profile.serverSessionToken,
                  criminalAnalysis
                );
                setCriminalStepCompleted(true);
                setActiveSection('eslesmeler');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}

        {activeSection === 'eslesmeler' &&
          profile.registrationCompleted &&
          questionnaireCompleted &&
          criminalStepCompleted && (
            <MatchesSection
              profile={profile}
              matches={calculatedMatches}
              userCriminalAnalysis={criminalAnalysis}
              onGoToCriminalCheck={() => setActiveSection('sabika')}
              onGoToQuestionnaire={() => setActiveSection('sorular')}
            />
          )}
      </main>

      {/* KVKK Modal (Kullanıcının bulunduğu formu ve ilerlemesini bozmadan açılır) */}
      {isKvkkModalOpen && (
        <KvkkConsentSection
          consent={kvkkConsent}
          onSaveConsent={setKvkkConsent}
          onClose={() => setIsKvkkModalOpen(false)}
          isModal
        />
      )}

      {/* Alt Bilgi */}
      <footer className="border-t border-zinc-200/90 bg-white py-6 mt-12">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-zinc-500">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-serif font-bold text-zinc-900">
              Bu<span className="text-[#0F6E45]">Devir</span>
            </span>
            <span>•</span>
            <span>budevir.com — Güven & Uyum Doğrulamalı Tanışma Platformu</span>
            <span>•</span>
            <button
              type="button"
              onClick={() => setIsKvkkModalOpen(true)}
              className="text-[#0F6E45] font-semibold hover:underline"
            >
              KVKK Aydınlatma Metni
            </button>
          </div>
          <div className="font-mono text-[11px] text-zinc-500">
            Sunucu Bölgesi: TÜRKİYE • AES-256-GCM • Sıfır Tarayıcı Kaydı
          </div>
        </div>
      </footer>
    </div>
  );
}
export default App;
