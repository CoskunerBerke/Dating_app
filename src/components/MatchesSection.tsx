import React, { useState, useMemo } from 'react';
import {
  ContactPlatformChoice,
  CriminalRecordAnalysis,
  MatchAnalysisResult,
  UserSelfProfile,
} from '../types/domain';
import {
  Unlock,
  Lock,
  Phone,
  Instagram,
  Mail,
  ExternalLink,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  RefreshCw,
  X,
  AlertCircle,
} from 'lucide-react';
import { buildSafeContactUrl } from '../utils/security';

interface MatchesSectionProps {
  profile: UserSelfProfile;
  liveMatches: MatchAnalysisResult[];
  previewMatches: MatchAnalysisResult[];
  isLoadingLive: boolean;
  liveError: string | null;
  onRefreshLiveMatches: () => void;
  onSendRealMatchAction: (
    targetAliasCode: string,
    action: 'interested' | 'passed' | 'blocked',
    compatibilityScore: number
  ) => Promise<{
    ok: boolean;
    status?: 'requested' | 'mutual_unlocked' | 'passed' | 'blocked';
    unlockedContact?: { platform: ContactPlatformChoice; value: string };
    errorMessage?: string;
  }>;
  userCriminalAnalysis: CriminalRecordAnalysis;
  onGoToCriminalCheck: () => void;
  onGoToQuestionnaire: () => void;
}

export const MatchesSection: React.FC<MatchesSectionProps> = ({
  profile,
  liveMatches,
  previewMatches,
  isLoadingLive,
  liveError,
  onRefreshLiveMatches,
  onSendRealMatchAction,
  userCriminalAnalysis,
  onGoToCriminalCheck,
  onGoToQuestionnaire,
}) => {
  const [showPreviewMode, setShowPreviewMode] = useState(false);
  const [contactRequests, setContactRequests] = useState<
    Record<string, 'none' | 'requested' | 'mutual_unlocked'>
  >({});
  const [unlockedLiveContacts, setUnlockedLiveContacts] = useState<
    Record<string, { platform: ContactPlatformChoice; value: string }>
  >({});
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionErrorById, setActionErrorById] = useState<Record<string, string>>({});
  const [passedIds, setPassedIds] = useState<Record<string, 'passed' | 'blocked'>>({});
  const [unlockedCriminalReportIds, setUnlockedCriminalReportIds] = useState<
    Record<string, boolean>
  >({});
  const [pendingPayModalCandidate, setPendingPayModalCandidate] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [acceptedCandidateRecords, setAcceptedCandidateRecords] = useState<
    Record<string, boolean>
  >({});
  const [expandedDetailIds, setExpandedDetailIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Filtreler
  const [hideRedBlocked, setHideRedBlocked] = useState(true);
  const [onlyCriminalUploaded, setOnlyCriminalUploaded] = useState(false);
  const [selectedCityFilter, setSelectedCityFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'score' | 'age'>('score');

  const isUsingPreview = showPreviewMode;
  const activePool = isUsingPreview ? previewMatches : liveMatches;

  const availableCities = useMemo(() => {
    const cities = Array.from(new Set(activePool.map((m) => m.candidate.city)));
    return cities.sort((a, b) => a.localeCompare(b, 'tr'));
  }, [activePool]);

  const visibleMatches = useMemo(() => {
    const filtered = activePool.filter((m) => {
      if (passedIds[m.candidate.id]) return false;
      if (hideRedBlocked && m.isBlockedByRedFilter) return false;
      if (onlyCriminalUploaded && !m.candidate.criminalRecord.uploaded) return false;
      if (selectedCityFilter !== 'ALL' && m.candidate.city !== selectedCityFilter) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'age') return a.candidate.age - b.candidate.age;
      return b.overallScore - a.overallScore;
    });
  }, [
    activePool,
    passedIds,
    hideRedBlocked,
    onlyCriminalUploaded,
    selectedCityFilter,
    sortBy,
  ]);

  const blockedCount = activePool.filter((m) => m.isBlockedByRedFilter).length;
  const passedOrBlockedCount = Object.keys(passedIds).length;

  const handleRequestContact = async (item: MatchAnalysisResult) => {
    const { candidate, overallScore } = item;
    setActionErrorById((prev) => ({ ...prev, [candidate.id]: '' }));

    if (candidate.isRealUser) {
      setActionBusyId(candidate.id);
      try {
        const resp = await onSendRealMatchAction(
          candidate.poolCode,
          'interested',
          overallScore
        );
        if (!resp.ok) {
          setActionErrorById((prev) => ({
            ...prev,
            [candidate.id]: resp.errorMessage || 'İşlem kaydedilemedi.',
          }));
          return;
        }
        const nextStatus =
          resp.status === 'mutual_unlocked' ? 'mutual_unlocked' : 'requested';
        setContactRequests((prev) => ({
          ...prev,
          [candidate.id]: nextStatus,
        }));
        if (resp.unlockedContact) {
          setUnlockedLiveContacts((prev) => ({
            ...prev,
            [candidate.id]: resp.unlockedContact!,
          }));
        }
      } finally {
        setActionBusyId(null);
      }
      return;
    }

    // Örnek profil etkileşimi
    setContactRequests((prev) => ({
      ...prev,
      [candidate.id]: 'requested',
    }));
  };

  const handleConfirmMutualDemo = (candidateId: string) => {
    setContactRequests((prev) => ({
      ...prev,
      [candidateId]: 'mutual_unlocked',
    }));
  };

  const handlePassCandidate = async (
    item: MatchAnalysisResult,
    action: 'passed' | 'blocked'
  ) => {
    const { candidate, overallScore } = item;
    if (candidate.isRealUser) {
      setActionBusyId(candidate.id);
      try {
        await onSendRealMatchAction(candidate.poolCode, action, overallScore);
      } finally {
        setActionBusyId(null);
      }
    }
    setPassedIds((prev) => ({
      ...prev,
      [candidate.id]: action,
    }));
  };

  const handleConfirmPaidUnlock = () => {
    if (!pendingPayModalCandidate) return;
    setUnlockedCriminalReportIds((prev) => ({
      ...prev,
      [pendingPayModalCandidate.id]: true,
    }));
    setPendingPayModalCandidate(null);
  };

  const handleCopyIcebreaker = async (candidateId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text.replace(/^"|"$/g, ''));
      setCopiedId(candidateId);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard izni yoksa sessiz geç
    }
  };

  const resetAllFilters = () => {
    setHideRedBlocked(false);
    setOnlyCriminalUploaded(false);
    setSelectedCityFilter('ALL');
    setPassedIds({});
  };

  return (
    <section className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 animate-section-enter space-y-6">
      {/* Kullanıcının Kendi Profil Özeti */}
      <div className="bg-white rounded-lg border border-[#E2DDD3] px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-md bg-[#141413] text-[#F7F5F0] font-serif font-bold flex items-center justify-center text-lg shrink-0">
            {profile.firstName ? profile.firstName[0].toUpperCase() : 'B'}
          </div>
          <div>
            <div className="text-sm font-semibold text-[#141413]">
              {profile.firstName}{' '}
              {profile.lastName ? `${profile.lastName[0].toUpperCase()}.` : ''} ·{' '}
              {profile.age} yaş · {profile.city} (Aslen {profile.hometown})
            </div>
            <div className="text-xs text-[#6B665D] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>SMS doğrulandı</span>
              <span>·</span>
              <span
                className={
                  userCriminalAnalysis.uploaded
                    ? 'text-[#1B4D3E] font-semibold'
                    : 'text-[#6B665D]'
                }
              >
                {userCriminalAnalysis.uploaded
                  ? 'Adli Sicil Belgesi: Yüklendi'
                  : 'Adli Sicil Belgesi: Yüklenmedi'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onGoToQuestionnaire}
            className="px-3.5 py-2 rounded-md border border-[#D4CEC3] bg-white hover:border-[#141413] text-[#433F39] text-xs font-semibold whitespace-nowrap transition-colors"
          >
            Soruları Düzenle
          </button>
          {!userCriminalAnalysis.uploaded && (
            <button
              type="button"
              onClick={onGoToCriminalCheck}
              className="px-3.5 py-2 rounded-md bg-[#141413] hover:bg-[#2A2A28] text-white text-xs font-semibold whitespace-nowrap transition-colors"
            >
              Adli Sicil Yükle
            </button>
          )}
        </div>
      </div>

      {/* Örnek Profil Modu Şeffaf Bilgilendirme Bandı */}
      {isUsingPreview && (
        <div className="px-4 py-3 rounded-md bg-[#FAF8F4] border border-[#D8D2C7] flex flex-wrap items-center justify-between gap-3 text-xs text-[#4F4A43]">
          <span>
            Şu an örnek profilleri inceliyorsun. Gerçek üyeler kayıt oldukça canlı havuzda listelenir.
          </span>
          <button
            type="button"
            onClick={() => {
              setShowPreviewMode(false);
              setSelectedCityFilter('ALL');
              onRefreshLiveMatches();
            }}
            className="font-semibold text-[#1B4D3E] hover:underline whitespace-nowrap"
          >
            Canlı Üye Havuzuna Dön
          </button>
        </div>
      )}

      {/* Başlık ve Filtre Satırı */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#E2DDD3] pb-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#1B4D3E]">
            {isUsingPreview ? 'Örnek Profil Önizlemesi' : 'Adım 04 · Canlı Adaylar'}
          </p>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#141413] mt-1">
            Sana Uyumlu Adaylar
          </h1>
          <p className="text-xs text-[#6B665D] mt-1">
            {isLoadingLive
              ? 'Canlı üye listesi güncelleniyor...'
              : `${visibleMatches.length} aday listeleniyor · 9 soru ve kırmızı çizgi tercihlerine göre sıralandı`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isUsingPreview && profile.serverSessionToken && (
            <button
              type="button"
              disabled={isLoadingLive}
              onClick={onRefreshLiveMatches}
              className="px-3 py-2 rounded-md border border-[#D4CEC3] bg-white hover:border-[#141413] text-[#433F39] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoadingLive ? 'animate-spin' : ''}`}
              />
              <span>Yenile</span>
            </button>
          )}

          {activePool.length > 0 && (
            <>
              <div className="inline-flex border border-[#D4CEC3] rounded-md bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => setHideRedBlocked(true)}
                  className={`px-3 py-2 text-xs font-semibold transition-colors ${
                    hideRedBlocked
                      ? 'bg-[#141413] text-white'
                      : 'text-[#5C574F] hover:text-[#141413]'
                  }`}
                >
                  Uygunlar ({activePool.length - blockedCount})
                </button>
                {blockedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setHideRedBlocked(false)}
                    className={`px-3 py-2 text-xs font-semibold border-l border-[#D4CEC3] transition-colors ${
                      !hideRedBlocked
                        ? 'bg-[#141413] text-white'
                        : 'text-[#5C574F] hover:text-[#141413]'
                    }`}
                  >
                    Tümü ({activePool.length})
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setOnlyCriminalUploaded((prev) => !prev)}
                className={`px-3 py-2 rounded-md text-xs font-semibold border transition-colors ${
                  onlyCriminalUploaded
                    ? 'border-[#1B4D3E] bg-[#EEF5F1] text-[#1B4D3E]'
                    : 'border-[#D4CEC3] bg-white text-[#433F39] hover:border-[#141413]'
                }`}
              >
                Sicili Yüklüler
              </button>

              <select
                aria-label="Şehir filtresi"
                value={selectedCityFilter}
                onChange={(e) => setSelectedCityFilter(e.target.value)}
                className="px-3 py-2 rounded-md text-xs font-semibold border border-[#D4CEC3] bg-white text-[#433F39] focus:outline-none focus:border-[#141413]"
              >
                <option value="ALL">Tüm Şehirler</option>
                {availableCities.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>

              <select
                aria-label="Sıralama"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'score' | 'age')}
                className="px-3 py-2 rounded-md text-xs font-semibold border border-[#D4CEC3] bg-white text-[#433F39] focus:outline-none focus:border-[#141413]"
              >
                <option value="score">En Yüksek Uyum</option>
                <option value="age">Yaşa Göre</option>
              </select>

              {passedOrBlockedCount > 0 && isUsingPreview && (
                <button
                  type="button"
                  onClick={() => setPassedIds({})}
                  className="px-3 py-2 rounded-md text-xs font-semibold border border-[#D4CEC3] bg-white text-[#433F39] inline-flex items-center gap-1 hover:border-[#141413]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Geri Al ({passedOrBlockedCount})</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {liveError && !isUsingPreview && (
        <div className="p-4 rounded-md bg-[#FDF2F2] border border-[#F2CACA] text-xs text-[#991B1B] flex items-center justify-between gap-3">
          <span>{liveError}</span>
          <button
            type="button"
            onClick={onRefreshLiveMatches}
            className="font-semibold underline shrink-0"
          >
            Tekrar Dene
          </button>
        </div>
      )}

      {/* Canlı Havuz Boşsa (İlk Üyeler Beklenirken) Dürüst Durum Ekranı */}
      {!isUsingPreview && liveMatches.length === 0 && !isLoadingLive ? (
        <div className="bg-white rounded-lg border border-[#E2DDD3] p-8 sm:p-12 text-center max-w-2xl mx-auto space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#1B4D3E]">
            Canlı Üye Havuzu
          </p>
          <h2 className="font-serif text-2xl font-bold text-[#141413]">
            Tercihlerine uyan ilk üyeler bekleniyor
          </h2>
          <p className="text-xs sm:text-sm text-[#5C574F] leading-relaxed max-w-lg mx-auto">
            Profilin, 9 soru yanıtların ve kırmızı çizgilerin Türkiye sunucusuna kaydedildi. Aradığın kriterlere uyan yeni gerçek üyeler katıldıkça burada listelenecek. Dilersen sistemin nasıl çalıştığını görmek için örnek profilleri inceleyebilirsin.
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            {profile.serverSessionToken && (
              <button
                type="button"
                onClick={onRefreshLiveMatches}
                className="px-5 py-2.5 rounded-md bg-[#1B4D3E] hover:bg-[#143B2F] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Listeyi Yenile</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowPreviewMode(true)}
              className="px-5 py-2.5 rounded-md border border-[#141413] text-[#141413] hover:bg-[#141413] hover:text-white text-xs font-semibold transition-colors"
            >
              Örnek Profilleri İncele
            </button>
          </div>
        </div>
      ) : visibleMatches.length === 0 && !isLoadingLive ? (
        <div className="bg-white rounded-lg border border-[#E2DDD3] p-10 text-center space-y-3">
          <p className="font-serif text-lg font-bold text-[#141413]">
            Seçtiğin filtrelere uyan aday bulunamadı.
          </p>
          <p className="text-xs sm:text-sm text-[#5C574F] max-w-md mx-auto">
            Şehir, adli sicil veya kırmızı çizgi filtrelerini sıfırlayarak diğer adayları görebilirsin.
          </p>
          <button
            type="button"
            onClick={resetAllFilters}
            className="px-5 py-2.5 rounded-md bg-[#141413] hover:bg-[#2A2A28] text-white text-xs font-semibold transition-colors"
          >
            Filtreleri Sıfırla
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {visibleMatches.map((item) => {
            const {
              candidate,
              overallScore,
              isBlockedByRedFilter,
              blockedReasons,
              verdictBadge,
              topPercentileLabel,
              commonInterests,
              matchedTopicsWithStar,
              differingTopicsWithStar,
              evaluatedTopicsCount,
              categoryScores,
              firstMessageIdea,
            } = item;

            const reqState =
              contactRequests[candidate.id] || candidate.relationState || 'none';
            const liveUnlocked = unlockedLiveContacts[candidate.id];
            const effectivePlatform =
              liveUnlocked?.platform || candidate.preferredContactPlatform;
            const effectiveWhatsapp =
              liveUnlocked?.platform === 'whatsapp'
                ? liveUnlocked.value
                : candidate.whatsappNumber;
            const effectiveInstagram =
              liveUnlocked?.platform === 'instagram'
                ? liveUnlocked.value
                : candidate.instagramHandle;
            const effectiveEmail =
              liveUnlocked?.platform === 'email'
                ? liveUnlocked.value
                : candidate.emailAddress;

            const isCriminalUploaded = candidate.criminalRecord.uploaded;
            const isCriminalReportUnlocked = Boolean(
              unlockedCriminalReportIds[candidate.id]
            );
            const candidateHasRecord =
              isCriminalUploaded && !candidate.criminalRecord.clean;
            const isCandidateRecordAccepted = Boolean(
              acceptedCandidateRecords[candidate.id]
            );
            const isDetailExpanded = Boolean(expandedDetailIds[candidate.id]);
            const isBusy = actionBusyId === candidate.id;
            const rowActionError = actionErrorById[candidate.id];

            const safeWaUrl = effectiveWhatsapp
              ? buildSafeContactUrl('whatsapp', effectiveWhatsapp)
              : '';
            const safeIgUrl = effectiveInstagram
              ? buildSafeContactUrl('instagram', effectiveInstagram)
              : '';
            const safeEmailUrl = effectiveEmail
              ? buildSafeContactUrl('email', effectiveEmail)
              : '';

            return (
              <article
                key={candidate.id}
                className="bg-white rounded-lg border border-[#E2DDD3] p-6 flex flex-col justify-between transition-colors hover:border-[#C5BEB1]"
              >
                <div>
                  {/* Üst Satır: Sol (İsim & Bilgiler) | Sağ (% Uyum) */}
                  <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#EFECE5]">
                    <div className="min-w-0">
                      <h2 className="font-serif text-2xl font-bold text-[#141413] leading-tight">
                        {candidate.firstName}
                      </h2>
                      <p className="text-xs sm:text-[13px] text-[#5C574F] leading-relaxed mt-1">
                        {candidate.age} yaş · {candidate.heightCm} cm ·{' '}
                        {candidate.bodyType} · {candidate.city} (Aslen{' '}
                        {candidate.hometown})
                        {candidate.profession && candidate.profession !== 'Üye'
                          ? ` · ${candidate.profession}`
                          : ''}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`font-mono text-2xl sm:text-3xl font-bold leading-none block ${
                          isBlockedByRedFilter
                            ? 'text-[#991B1B]'
                            : overallScore >= 78
                            ? 'text-[#1B4D3E]'
                            : 'text-[#8C5B1A]'
                        }`}
                      >
                        %{overallScore}
                      </span>
                      <span className="text-xs font-semibold text-[#141413] block mt-1">
                        {verdictBadge}
                      </span>
                      <span className="text-[11px] text-[#7A746B] block">
                        {topPercentileLabel}
                      </span>
                    </div>
                  </div>

                  {/* Kırmızı Çizgi Uyarısı */}
                  {isBlockedByRedFilter && blockedReasons.length > 0 && (
                    <div className="mt-4 p-3 rounded-md bg-[#FDF7F7] border-l-2 border-[#991B1B] text-xs text-[#7F1D1D]">
                      <strong className="text-[#991B1B] block mb-0.5">
                        Kırmızı Çizgi Uyuşmazlığı
                      </strong>
                      {blockedReasons[0]}
                    </div>
                  )}

                  {/* Kişisel Özellikler */}
                  {candidate.characterTraits.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-4">
                      {candidate.characterTraits.map((trait) => (
                        <span
                          key={trait}
                          className="px-2.5 py-1 rounded border border-[#E5E0D6] bg-[#FAF8F4] text-[#433F39] text-xs"
                        >
                          {trait}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Ortak İlgi Alanları */}
                  <div className="mt-4">
                    <h3 className="text-xs font-semibold text-[#141413] mb-2">
                      Ortak ilgi alanları ({commonInterests.length})
                    </h3>
                    {commonInterests.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {commonInterests.map((interest) => (
                          <span
                            key={interest}
                            className="px-2.5 py-1 rounded border border-[#CFE0D7] bg-[#F3F8F5] text-[#1B4D3E] text-xs font-medium"
                          >
                            {interest}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[#6B665D]">
                        {candidate.interests.length > 0
                          ? `İlgi alanları: ${candidate.interests.slice(0, 4).join(', ')}`
                          : 'Ortak ilgi alanı bilgisi henüz girilmedi.'}
                      </p>
                    )}
                  </div>

                  {/* Uyumlu & Farklı Konular */}
                  {matchedTopicsWithStar.length > 0 && (
                    <div className="mt-4 text-xs leading-relaxed text-[#433F39]">
                      <strong className="text-[#1B4D3E] font-semibold">
                        Uyumlu konular:{' '}
                      </strong>
                      <span>{matchedTopicsWithStar.join(', ')}</span>
                    </div>
                  )}

                  {differingTopicsWithStar.length > 0 && (
                    <div className="mt-2 text-xs leading-relaxed text-[#433F39]">
                      <strong className="text-[#8C5B1A] font-semibold">
                        Farklı konular:{' '}
                      </strong>
                      <span>{differingTopicsWithStar.join(', ')}</span>
                    </div>
                  )}

                  {/* Detaylı Uyum Analizi */}
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDetailIds((prev) => ({
                          ...prev,
                          [candidate.id]: !prev[candidate.id],
                        }))
                      }
                      className="text-xs font-semibold text-[#4F4A43] hover:text-[#141413] inline-flex items-center gap-1"
                    >
                      <span>
                        {isDetailExpanded
                          ? 'Kategori uyumunu gizle'
                          : 'Kategori uyumunu incele'}
                      </span>
                      {isDetailExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {isDetailExpanded && (
                      <div className="mt-3 p-3.5 rounded-md bg-[#FAF8F4] border border-[#E5E0D6] space-y-2.5 animate-section-enter">
                        {categoryScores.map((cat) => (
                          <div key={cat.category} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-medium text-[#433F39]">
                              <span>{cat.label}</span>
                              <span className="font-mono font-semibold text-[#141413]">
                                %{cat.score}
                              </span>
                            </div>
                            <div className="w-full h-1 bg-[#E5E0D6] overflow-hidden">
                              <div
                                className={`h-full transition-all duration-300 ${
                                  cat.score >= 75
                                    ? 'bg-[#1B4D3E]'
                                    : cat.score >= 55
                                    ? 'bg-[#A1732E]'
                                    : 'bg-[#991B1B]'
                                }`}
                                style={{ width: `${cat.score}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Adli Sicil Durumu */}
                  <div className="mt-4 p-3.5 rounded-md bg-[#FAF8F4] border border-[#E5E0D6] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`text-xs font-semibold ${
                          isCriminalUploaded ? 'text-[#1B4D3E]' : 'text-[#6B665D]'
                        }`}
                      >
                        {isCriminalUploaded
                          ? 'Adli Sicil Belgesi: Yüklendi'
                          : 'Adli Sicil Belgesi: Yüklenmedi'}
                      </span>

                      {isCriminalUploaded && !isCriminalReportUnlocked && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingPayModalCandidate({
                              id: candidate.id,
                              name: candidate.firstName,
                            })
                          }
                          className="px-3 py-1.5 rounded bg-[#141413] hover:bg-[#2A2A28] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Lock className="w-3 h-3" />
                          <span>Detayı Gör (₺49,90)</span>
                        </button>
                      )}

                      {isCriminalUploaded && isCriminalReportUnlocked && (
                        <span className="text-[11px] font-semibold text-[#1B4D3E]">
                          Detay açık
                        </span>
                      )}
                    </div>

                    {isCriminalUploaded && isCriminalReportUnlocked && (
                      <div className="pt-2 border-t border-[#E5E0D6] text-xs animate-section-enter">
                        {candidate.criminalRecord.clean ? (
                          <p className="text-[#1B4D3E]">
                            e-Devlet Barkod ({candidate.criminalRecord.barcodeMasked || 'Doğrulandı'}): Adli sicil ve arşiv kaydı yoktur.
                          </p>
                        ) : (
                          <div className="p-2.5 rounded bg-[#FDF2F2] border border-[#F2CACA] text-[#7F1D1D]">
                            <strong className="text-[#991B1B] block">
                              Adli Sicil Kaydı Mevcuttur
                            </strong>
                            <p className="text-[11px] mt-0.5">
                              {candidate.criminalRecord.recordSummary}
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <p className="mt-2.5 text-[11px] text-[#8B857B]">
                    {evaluatedTopicsCount} kriter üzerinden hesaplandı.
                  </p>
                </div>

                {/* Alt Aksiyonlar: İlgileniyorum | Geç | Engelle */}
                <div className="mt-5 pt-4 border-t border-[#EFECE5] space-y-2.5">
                  {rowActionError && (
                    <div className="p-2.5 rounded-md bg-[#FDF2F2] border border-[#F2CACA] text-xs text-[#991B1B] flex items-center gap-2">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{rowActionError}</span>
                    </div>
                  )}

                  {reqState === 'none' && (
                    <div className="space-y-3">
                      {isCriminalReportUnlocked && candidateHasRecord && (
                        <label className="flex items-start gap-2 p-2.5 rounded-md bg-[#FDF2F2] border border-[#F2CACA] cursor-pointer text-xs text-[#7F1D1D]">
                          <input
                            type="checkbox"
                            checked={isCandidateRecordAccepted}
                            onChange={(e) =>
                              setAcceptedCandidateRecords((prev) => ({
                                ...prev,
                                [candidate.id]: e.target.checked,
                              }))
                            }
                            className="mt-0.5 w-4 h-4 accent-[#991B1B] shrink-0"
                          />
                          <span>
                            Adli sicil kaydını gördüm ve kabul ederek iletişime geçmek istiyorum.
                          </span>
                        </label>
                      )}

                      <div className="grid grid-cols-12 gap-2">
                        <button
                          type="button"
                          disabled={
                            isBusy ||
                            (isCriminalReportUnlocked &&
                              candidateHasRecord &&
                              !isCandidateRecordAccepted)
                          }
                          onClick={() => handleRequestContact(item)}
                          className={`col-span-6 py-2.5 px-3 rounded-md text-xs sm:text-sm font-semibold transition-colors ${
                            isBusy ||
                            (isCriminalReportUnlocked &&
                              candidateHasRecord &&
                              !isCandidateRecordAccepted)
                              ? 'bg-[#E5E0D6] text-[#9A9488] cursor-not-allowed'
                              : 'bg-[#1B4D3E] hover:bg-[#143B2F] text-white'
                          }`}
                        >
                          {isBusy ? 'Gönderiliyor...' : 'İlgileniyorum'}
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePassCandidate(item, 'passed')}
                          className="col-span-3 py-2.5 px-2 rounded-md border border-[#D4CEC3] bg-white hover:border-[#141413] text-[#433F39] text-xs sm:text-sm font-semibold transition-colors"
                        >
                          Geç
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePassCandidate(item, 'blocked')}
                          className="col-span-3 py-2.5 px-2 rounded-md border border-[#D4CEC3] bg-white hover:border-[#991B1B] hover:text-[#991B1B] text-[#433F39] text-xs sm:text-sm font-semibold transition-colors"
                        >
                          Engelle
                        </button>
                      </div>
                    </div>
                  )}

                  {reqState === 'requested' && (
                    <div className="space-y-2.5 animate-section-enter">
                      <div className="p-3 rounded-md bg-[#FAF8F4] border border-[#E2DDD3] text-xs text-[#433F39]">
                        <strong className="text-[#141413]">
                          Tanışma isteğin gönderildi.
                        </strong>{' '}
                        {candidate.firstName} de onayladığında seçtiği iletişim kanalı burada açılacak.
                      </div>

                      {!candidate.isRealUser && (
                        <button
                          type="button"
                          onClick={() => handleConfirmMutualDemo(candidate.id)}
                          className="w-full py-2.5 px-4 rounded-md border border-[#1B4D3E] bg-[#F3F8F5] text-[#1B4D3E] text-xs font-semibold hover:bg-[#E6F1EB] transition-colors"
                        >
                          Karşılıklı Onay Önizlemesini Aç →
                        </button>
                      )}
                    </div>
                  )}

                  {reqState === 'mutual_unlocked' && (
                    <div className="p-4 rounded-md bg-[#1B4D3E] text-white space-y-3 animate-section-enter">
                      <div className="flex items-center justify-between text-[11px] font-medium text-[#D2E6DC]">
                        <span className="inline-flex items-center gap-1.5">
                          <Unlock className="w-3.5 h-3.5" />
                          <span>Karşılıklı eşleşme onaylandı</span>
                        </span>
                        <span>İletişim açık</span>
                      </div>

                      {/* İlk Mesaj Önerisi */}
                      <div className="p-2.5 rounded bg-black/20 text-[11px] text-[#EEF5F1] flex items-start justify-between gap-2">
                        <span className="leading-relaxed italic">{firstMessageIdea}</span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyIcebreaker(candidate.id, firstMessageIdea)
                          }
                          title="İlk mesaj önerisini kopyala"
                          className="p-1.5 rounded bg-white/15 hover:bg-white/25 text-white shrink-0"
                        >
                          {copiedId === candidate.id ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        {effectivePlatform === 'whatsapp' && effectiveWhatsapp && (
                          <a
                            href={safeWaUrl || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full py-2.5 px-3 rounded bg-white text-[#141413] text-xs font-semibold flex items-center justify-between gap-2"
                          >
                            <span className="flex items-center gap-2 truncate">
                              <Phone className="w-3.5 h-3.5 text-[#1B4D3E] shrink-0" />
                              <span>WhatsApp: {effectiveWhatsapp}</span>
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          </a>
                        )}

                        {effectivePlatform === 'instagram' && effectiveInstagram && (
                          <a
                            href={safeIgUrl || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full py-2.5 px-3 rounded bg-white text-[#141413] text-xs font-semibold flex items-center justify-between gap-2"
                          >
                            <span className="flex items-center gap-2 truncate">
                              <Instagram className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                Instagram: @{effectiveInstagram.replace(/^@/, '')}
                              </span>
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          </a>
                        )}

                        {effectivePlatform === 'email' && effectiveEmail && (
                          <a
                            href={safeEmailUrl || '#'}
                            className="w-full py-2.5 px-3 rounded bg-white text-[#141413] text-xs font-semibold flex items-center justify-between gap-2"
                          >
                            <span className="flex items-center gap-2 truncate">
                              <Mail className="w-3.5 h-3.5 text-[#1B4D3E] shrink-0" />
                              <span>E-posta: {effectiveEmail}</span>
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Adli Sicil Detay Görüntüleme Onay Modalı */}
      {pendingPayModalCandidate && (
        <div
          className="fixed inset-0 z-50 bg-[#141413]/55 backdrop-blur-[2px] flex items-center justify-center p-4 animate-section-enter"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-lg border border-[#D8D2C7] p-6 max-w-md w-full space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#1B4D3E]">
                  Adli Sicil Detayı
                </p>
                <h3 className="font-serif text-xl font-bold text-[#141413] mt-0.5">
                  {pendingPayModalCandidate.name} · Doğrulama Sonucu
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingPayModalCandidate(null)}
                className="p-1.5 rounded-md border border-[#E2DDD3] text-[#5C574F] hover:text-[#141413]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#4F4A43] leading-relaxed">
              Bu üye sisteme resmi e-Devlet Adli Sicil belgesini yüklemiştir. Belgenin maskeli barkod doğrulama sonucunu görüntülemek{' '}
              <strong>₺49,90</strong> tek seferlik ücrete tabidir.
            </p>

            <div className="flex items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPendingPayModalCandidate(null)}
                className="px-4 py-2.5 rounded-md border border-[#D4CEC3] text-[#433F39] text-xs font-semibold"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={handleConfirmPaidUnlock}
                className="flex-1 py-2.5 px-4 rounded-md bg-[#1B4D3E] hover:bg-[#143B2F] text-white text-xs font-semibold transition-colors"
              >
                Onayla ve Detayı Aç (₺49,90)
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
