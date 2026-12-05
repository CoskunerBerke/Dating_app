import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  ContactPlatformChoice,
  MatchAnalysisResult,
  UserSelfProfile,
} from '../types/domain';
import {
  Unlock,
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
  AlertCircle,
} from 'lucide-react';
import {
  buildSafeContactUrl,
  formatTurkishMobileInput,
  sanitizeInstagramHandle,
} from '../utils/security';
import { formatPreferNotToSayLabel } from '../data/questionsData';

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
    preferNotToSayTopics?: string[];
    errorMessage?: string;
  }>;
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
  onGoToQuestionnaire,
}) => {
  const [showPreviewMode, setShowPreviewMode] = useState(false);
  const [contactRequests, setContactRequests] = useState<
    Record<string, 'none' | 'requested' | 'mutual_unlocked'>
  >({});
  const [unlockedLiveContacts, setUnlockedLiveContacts] = useState<
    Record<string, { platform: ContactPlatformChoice; value: string }>
  >({});
  const [unlockedPreferNotToSayById, setUnlockedPreferNotToSayById] = useState<
    Record<string, string[]>
  >({});
  const [busyById, setBusyById] = useState<Record<string, boolean>>({});
  const [actionErrorById, setActionErrorById] = useState<Record<string, string>>({});
  const [livePassedIds, setLivePassedIds] = useState<Record<string, 'passed' | 'blocked'>>({});
  const [previewPassedIds, setPreviewPassedIds] = useState<Record<string, 'passed' | 'blocked'>>({});
  const [expandedDetailIds, setExpandedDetailIds] = useState<Record<string, boolean>>({});
  const [pendingBlockConfirmId, setPendingBlockConfirmId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  // Filtreler
  const [hideRedBlocked, setHideRedBlocked] = useState(true);
  const [selectedCityFilter, setSelectedCityFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'score' | 'age'>('score');

  const isUsingPreview = showPreviewMode;
  const activePool = isUsingPreview ? previewMatches : liveMatches;
  const activePassedIds = isUsingPreview ? previewPassedIds : livePassedIds;

  // Canlı liste sunucudan yenilendiğinde bayat yerel iletişim/durum/hata önbelleğini temizle
  useEffect(() => {
    setUnlockedLiveContacts({});
    setUnlockedPreferNotToSayById({});
    setLivePassedIds({});
    setActionErrorById({});
    setPendingBlockConfirmId(null);
    setContactRequests((prev) => {
      const next: Record<string, 'none' | 'requested' | 'mutual_unlocked'> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith('UYE-')) next[k] = v;
      }
      return next;
    });
  }, [liveMatches]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const availableCities = useMemo(() => {
    const cities = Array.from(new Set(activePool.map((m) => m.candidate.city)));
    return cities.sort((a, b) => a.localeCompare(b, 'tr'));
  }, [activePool]);

  const effectiveCityFilter =
    selectedCityFilter !== 'ALL' && !availableCities.includes(selectedCityFilter)
      ? 'ALL'
      : selectedCityFilter;

  const nonPassedPool = useMemo(
    () => activePool.filter((m) => !activePassedIds[m.candidate.id]),
    [activePool, activePassedIds]
  );

  const visibleMatches = useMemo(() => {
    const filtered = nonPassedPool.filter((m) => {
      if (hideRedBlocked && m.isBlockedByRedFilter) return false;
      if (effectiveCityFilter !== 'ALL' && m.candidate.city !== effectiveCityFilter) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'age') return a.candidate.age - b.candidate.age;
      return b.overallScore - a.overallScore;
    });
  }, [nonPassedPool, hideRedBlocked, effectiveCityFilter, sortBy]);

  const blockedCount = nonPassedPool.filter((m) => m.isBlockedByRedFilter).length;
  const passedOrBlockedCount = Object.keys(previewPassedIds).length;

  const setCardBusy = (id: string, busy: boolean) => {
    setBusyById((prev) => {
      if (busy) return { ...prev, [id]: true };
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleRequestContact = async (item: MatchAnalysisResult) => {
    const { candidate, overallScore } = item;
    setActionErrorById((prev) => ({ ...prev, [candidate.id]: '' }));

    if (candidate.isRealUser) {
      setCardBusy(candidate.id, true);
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
        if (Array.isArray(resp.preferNotToSayTopics)) {
          setUnlockedPreferNotToSayById((prev) => ({
            ...prev,
            [candidate.id]: resp.preferNotToSayTopics!,
          }));
        }
      } finally {
        setCardBusy(candidate.id, false);
      }
      return;
    }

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
    setPendingBlockConfirmId(null);
    if (candidate.isRealUser) {
      setCardBusy(candidate.id, true);
      setActionErrorById((prev) => {
        const copy = { ...prev };
        delete copy[candidate.id];
        return copy;
      });
      try {
        const resp = await onSendRealMatchAction(
          candidate.poolCode,
          action,
          overallScore
        );
        if (!resp.ok) {
          setActionErrorById((prev) => ({
            ...prev,
            [candidate.id]:
              resp.errorMessage ||
              (action === 'blocked'
                ? 'Engelleme işlemi sunucuda tamamlanamadı. Bağlantını kontrol edip tekrar dene.'
                : 'İşlem sunucuda tamamlanamadı. Bağlantını kontrol edip tekrar dene.'),
          }));
          return;
        }
      } finally {
        setCardBusy(candidate.id, false);
      }
      setLivePassedIds((prev) => ({
        ...prev,
        [candidate.id]: action,
      }));
      return;
    }
    setPreviewPassedIds((prev) => ({
      ...prev,
      [candidate.id]: action,
    }));
  };

  const handleCopyIcebreaker = async (candidateId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text.replace(/^"|"$/g, ''));
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      setCopiedId(candidateId);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      // Clipboard izni yoksa sessiz geç
    }
  };

  const resetAllFilters = () => {
    setHideRedBlocked(false);
    setSelectedCityFilter('ALL');
    if (isUsingPreview) {
      setPreviewPassedIds({});
    }
  };

  return (
    <section className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 animate-section-enter space-y-6">
      {/* Kullanıcının Kendi Profil Özeti */}
      <div className="bg-white rounded-lg border border-[#E4E4E7] px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-md bg-[#111113] text-[#F7F7F9] font-serif font-bold flex items-center justify-center text-lg shrink-0">
            {profile.firstName ? profile.firstName[0].toLocaleUpperCase('tr-TR') : 'B'}
          </div>
          <div>
            <div className="text-sm font-semibold text-[#111113]">
              {profile.firstName}{' '}
              {profile.lastName ? `${profile.lastName[0].toLocaleUpperCase('tr-TR')}.` : ''} ·{' '}
              {profile.age} yaş · {profile.city} (Aslen {profile.hometown})
            </div>
            <div className="text-xs text-[#71717A] mt-0.5">
              E-posta doğrulandı · 9 soru tamamlandı
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onGoToQuestionnaire}
          className="px-3.5 py-2 rounded-md border border-[#D4D4D8] bg-white hover:border-[#111113] text-[#3F3F46] text-xs font-semibold whitespace-nowrap transition-colors shrink-0"
        >
          Soruları Düzenle
        </button>
      </div>

      {/* Örnek Profil Modu Şeffaf Bilgilendirme Bandı */}
      {isUsingPreview && (
        <div className="px-4 py-3 rounded-md bg-[#F8F8FA] border border-[#D4D4D8] flex flex-wrap items-center justify-between gap-3 text-xs text-[#52525B]">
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
            className="font-semibold text-[#B91C3C] hover:underline whitespace-nowrap"
          >
            Canlı Üye Havuzuna Dön
          </button>
        </div>
      )}

      {/* Başlık ve Filtre Satırı */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#E4E4E7] pb-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#B91C3C]">
            {isUsingPreview ? 'Örnek Profil Önizlemesi' : 'Adım 03 · Canlı Adaylar'}
          </p>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#111113] mt-1">
            Sana Uyumlu Adaylar
          </h1>
          <p className="text-xs text-[#71717A] mt-1">
            {!isUsingPreview && isLoadingLive
              ? 'Canlı üye listesi güncelleniyor...'
              : `${visibleMatches.length} aday listeleniyor · 9 soru ve kırmızı çizgi tercihlerine göre sıralandı`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isUsingPreview && profile.serverAuthenticated && (
            <button
              type="button"
              disabled={isLoadingLive}
              onClick={onRefreshLiveMatches}
              className="px-3 py-2 rounded-md border border-[#D4D4D8] bg-white hover:border-[#111113] text-[#3F3F46] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoadingLive ? 'animate-spin' : ''}`}
              />
              <span>Yenile</span>
            </button>
          )}

          {(isUsingPreview ? activePool.length > 0 : nonPassedPool.length > 0) && (
            <>
              <div className="inline-flex border border-[#D4D4D8] rounded-md bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => setHideRedBlocked(true)}
                  className={`px-3 py-2 text-xs font-semibold transition-colors ${
                    hideRedBlocked || blockedCount === 0
                      ? 'bg-[#111113] text-white'
                      : 'text-[#52525B] hover:text-[#111113]'
                  }`}
                >
                  Uygunlar ({nonPassedPool.length - blockedCount})
                </button>
                {blockedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setHideRedBlocked(false)}
                    className={`px-3 py-2 text-xs font-semibold border-l border-[#D4D4D8] transition-colors ${
                      !hideRedBlocked
                        ? 'bg-[#111113] text-white'
                        : 'text-[#52525B] hover:text-[#111113]'
                    }`}
                  >
                    Tümü ({nonPassedPool.length})
                  </button>
                )}
              </div>

              <select
                aria-label="Şehir filtresi"
                value={effectiveCityFilter}
                onChange={(e) => setSelectedCityFilter(e.target.value)}
                className="px-3 py-2 rounded-md text-base sm:text-xs font-semibold border border-[#D4D4D8] bg-white text-[#3F3F46] focus:outline-none focus:border-[#111113]"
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
                className="px-3 py-2 rounded-md text-base sm:text-xs font-semibold border border-[#D4D4D8] bg-white text-[#3F3F46] focus:outline-none focus:border-[#111113]"
              >
                <option value="score">En Yüksek Uyum</option>
                <option value="age">Yaşa Göre</option>
              </select>

              {passedOrBlockedCount > 0 && isUsingPreview && (
                <button
                  type="button"
                  onClick={() => setPreviewPassedIds({})}
                  className="px-3 py-2 rounded-md text-xs font-semibold border border-[#D4D4D8] bg-white text-[#3F3F46] inline-flex items-center gap-1 hover:border-[#111113]"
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

      {/* Yükleniyor Durumu */}
      {!isUsingPreview && isLoadingLive && liveMatches.length === 0 ? (
        <div className="bg-white rounded-lg border border-[#E4E4E7] p-10 text-center space-y-2">
          <RefreshCw className="w-5 h-5 text-[#B91C3C] animate-spin mx-auto" />
          <p className="text-sm font-semibold text-[#111113]">
            Sana uyumlu canlı adaylar hazırlanıyor...
          </p>
          <p className="text-xs text-[#71717A]">
            9 soru ve kırmızı çizgi tercihlerin sunucuda güvenle değerlendiriliyor.
          </p>
        </div>
      ) : !isUsingPreview && nonPassedPool.length === 0 && !liveError ? (
        <div className="bg-white rounded-lg border border-[#E4E4E7] p-8 sm:p-12 text-center max-w-2xl mx-auto space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#B91C3C]">
            Canlı Üye Havuzu · Bu devirde bulmak zor.
          </p>
          <h2 className="font-serif text-2xl font-bold text-[#111113]">
            {liveMatches.length > 0
              ? 'Şu an bekleyen yeni aday kalmadı'
              : 'Tercihlerine uyan ilk üyeler bekleniyor'}
          </h2>
          <p className="text-xs sm:text-sm text-[#52525B] leading-relaxed max-w-lg mx-auto">
            Bu devirde iyi bir insan bulmak zor — profilin, 9 soru yanıtların ve kırmızı çizgilerin kaydedildi. Kriterlerine uyan gerçek üyeler katıldıkça burada listelenecek. Dilersen sistemin nasıl çalıştığını görmek için örnek profilleri inceleyebilirsin.
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            {profile.serverAuthenticated && (
              <button
                type="button"
                onClick={onRefreshLiveMatches}
                className="px-5 py-2.5 rounded-md bg-[#B91C3C] hover:bg-[#9F1239] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Listeyi Yenile</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSelectedCityFilter('ALL');
                setShowPreviewMode(true);
              }}
              className="px-5 py-2.5 rounded-md border border-[#111113] text-[#111113] hover:bg-[#111113] hover:text-white text-xs font-semibold transition-colors"
            >
              Örnek Profilleri İncele
            </button>
          </div>
        </div>
      ) : visibleMatches.length === 0 && !isLoadingLive && (!liveError || isUsingPreview) ? (
        <div className="bg-white rounded-lg border border-[#E4E4E7] p-10 text-center space-y-3">
          <p className="font-serif text-lg font-bold text-[#111113]">
            Seçtiğin filtrelere uyan aday bulunamadı.
          </p>
          <p className="text-xs sm:text-sm text-[#52525B] max-w-md mx-auto">
            Şehir veya kırmızı çizgi filtrelerini sıfırlayarak diğer adayları görebilirsin.
          </p>
          <button
            type="button"
            onClick={resetAllFilters}
            className="px-5 py-2.5 rounded-md bg-[#111113] hover:bg-[#27272A] text-white text-xs font-semibold transition-colors"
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

            const serverState = candidate.relationState || 'none';
            const localState = contactRequests[candidate.id] || 'none';
            const reqState =
              serverState === 'mutual_unlocked' || localState === 'mutual_unlocked'
                ? 'mutual_unlocked'
                : serverState === 'requested' || localState === 'requested'
                ? 'requested'
                : 'none';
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

            const isDetailExpanded = Boolean(expandedDetailIds[candidate.id]);
            const isBusy = Boolean(busyById[candidate.id]);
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
                className="bg-white rounded-lg border border-[#E4E4E7] p-4 sm:p-6 flex flex-col justify-between transition-colors hover:border-[#A1A1AA]"
              >
                <div>
                  {/* Üst Satır: Sol (İsim & Bilgiler) | Sağ (% Uyum) */}
                  <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#ECECF0]">
                    <div className="min-w-0">
                      <h2 className="font-serif text-2xl font-bold text-[#111113] leading-tight">
                        {candidate.firstName}
                      </h2>
                      <p className="text-xs sm:text-[13px] text-[#52525B] leading-relaxed mt-1">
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
                            ? 'text-[#047857]'
                            : 'text-[#8C5B1A]'
                        }`}
                      >
                        %{overallScore}
                      </span>
                      <span className="text-xs font-semibold text-[#111113] block mt-1">
                        {verdictBadge}
                      </span>
                      <span className="text-[11px] text-[#71717A] block">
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

                  {/* Kişisel Kısa Tanıtım (İsteğe Bağlı Bio) */}
                  {candidate.shortIntro && candidate.shortIntro.trim().length > 0 && (
                    <p className="mt-4 text-xs sm:text-[13px] text-[#3F3B36] leading-relaxed bg-[#F8F8FA] border-l-2 border-[#D4D4D8] pl-3 py-2 rounded-r whitespace-pre-line break-words">
                      {candidate.shortIntro}
                    </p>
                  )}

                  {/* Kişisel Özellikler */}
                  {candidate.characterTraits.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-4">
                      {candidate.characterTraits.map((trait) => (
                        <span
                          key={trait}
                          className="px-2.5 py-1 rounded border border-[#E5E7EB] bg-[#F8F8FA] text-[#3F3F46] text-xs"
                        >
                          {trait}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Ortak İlgi Alanları */}
                  <div className="mt-4">
                    <h3 className="text-xs font-semibold text-[#111113] mb-2">
                      Ortak ilgi alanları ({commonInterests.length})
                    </h3>
                    {commonInterests.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {commonInterests.map((interest) => (
                          <span
                            key={interest}
                            className="px-2.5 py-1 rounded border border-[#FECDD3] bg-[#FFF1F2] text-[#B91C3C] text-xs font-medium"
                          >
                            {interest}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[#71717A]">
                        {candidate.interests.length > 0
                          ? `İlgi alanları: ${candidate.interests.slice(0, 4).join(', ')}`
                          : 'Ortak ilgi alanı bilgisi henüz girilmedi.'}
                      </p>
                    )}
                  </div>

                  {/* Uyumlu & Farklı Konular */}
                  {matchedTopicsWithStar.length > 0 && (
                    <div className="mt-4 text-xs leading-relaxed text-[#3F3F46]">
                      <strong className="text-[#B91C3C] font-semibold">
                        Uyumlu konular:{' '}
                      </strong>
                      <span>{matchedTopicsWithStar.join(', ')}</span>
                    </div>
                  )}

                  {differingTopicsWithStar.length > 0 && (
                    <div className="mt-2 text-xs leading-relaxed text-[#3F3F46]">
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
                      aria-expanded={isDetailExpanded}
                      onClick={() =>
                        setExpandedDetailIds((prev) => ({
                          ...prev,
                          [candidate.id]: !prev[candidate.id],
                        }))
                      }
                      className="text-xs font-semibold text-[#52525B] hover:text-[#111113] inline-flex items-center gap-1"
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
                      <div className="mt-3 p-3.5 rounded-md bg-[#F8F8FA] border border-[#E5E7EB] space-y-2.5 animate-section-enter">
                        {categoryScores.map((cat) => (
                          <div key={cat.category} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-medium text-[#3F3F46]">
                              <span>{cat.label}</span>
                              <span className="font-mono font-semibold text-[#111113]">
                                %{cat.score}
                              </span>
                            </div>
                            <div className="w-full h-1 bg-[#E5E7EB] overflow-hidden">
                              <div
                                className={`h-full transition-all duration-300 ${
                                  cat.score >= 75
                                    ? 'bg-[#B91C3C]'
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

                  <p className="mt-3 text-[11px] text-[#71717A]">
                    {evaluatedTopicsCount} kriter üzerinden hesaplandı.
                  </p>
                </div>

                {/* Alt Aksiyonlar: İlgileniyorum | Geç | Engelle */}
                <div className="mt-5 pt-4 border-t border-[#ECECF0] space-y-2.5">
                  {rowActionError && (
                    <div className="p-2.5 rounded-md bg-[#FDF2F2] border border-[#F2CACA] text-xs text-[#991B1B] flex items-center gap-2">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{rowActionError}</span>
                    </div>
                  )}

                  {reqState === 'none' && (
                    <div className="grid grid-cols-12 gap-1.5 sm:gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRequestContact(item)}
                        className={`col-span-5 sm:col-span-6 py-2.5 px-2.5 sm:px-3 rounded-md text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
                          isBusy
                            ? 'bg-[#E5E7EB] text-[#A1A1AA] cursor-not-allowed'
                            : 'bg-[#B91C3C] hover:bg-[#9F1239] text-white'
                        }`}
                      >
                        {isBusy ? 'Gönderiliyor...' : 'İlgileniyorum'}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handlePassCandidate(item, 'passed')}
                        className="col-span-3 py-2.5 px-2 rounded-md border border-[#D4D4D8] bg-white hover:border-[#111113] text-[#3F3F46] text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors"
                      >
                        Geç
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handlePassCandidate(item, 'blocked')}
                        className="col-span-4 sm:col-span-3 py-2.5 px-2 rounded-md border border-[#D4D4D8] bg-white hover:border-[#991B1B] hover:text-[#991B1B] text-[#3F3F46] text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors"
                      >
                        Engelle
                      </button>
                    </div>
                  )}

                  {reqState === 'requested' && (
                    <div className="space-y-2.5 animate-section-enter">
                      <div className="p-3 rounded-md bg-[#F8F8FA] border border-[#E4E4E7] text-xs text-[#3F3F46]">
                        <strong className="text-[#111113]">
                          Tanışma isteğin gönderildi.
                        </strong>{' '}
                        {candidate.firstName} de onayladığında seçtiği iletişim kanalı burada açılacak.
                      </div>

                      {!candidate.isRealUser && (
                        <button
                          type="button"
                          onClick={() => handleConfirmMutualDemo(candidate.id)}
                          className="w-full py-2.5 px-4 rounded-md border border-[#B91C3C] bg-[#FFF1F2] text-[#B91C3C] text-xs font-semibold hover:bg-[#FFE4E6] transition-colors"
                        >
                          Karşılıklı Onay Önizlemesini Aç →
                        </button>
                      )}

                      <div className="flex items-center justify-end gap-3">
                        {pendingBlockConfirmId === candidate.id ? (
                          <>
                            <span className="text-[11px] text-[#71717A]">
                              Kalıcı engellensin mi?
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handlePassCandidate(item, 'blocked')}
                              className="text-[11px] font-semibold text-[#991B1B] hover:underline"
                            >
                              Evet, Engelle
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingBlockConfirmId(null)}
                              className="text-[11px] font-medium text-[#52525B] hover:underline"
                            >
                              Vazgeç
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setPendingBlockConfirmId(candidate.id)}
                            className="text-[11px] font-medium text-[#71717A] hover:text-[#991B1B] underline underline-offset-2"
                          >
                            İsteği iptal et ve bu kişiyi engelle
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {reqState === 'mutual_unlocked' && (() => {
                    const disclosedPrivateTopics =
                      unlockedPreferNotToSayById[candidate.id] ??
                      candidate.preferNotToSayTopics ??
                      [];
                    return (
                    <div className="p-4 rounded-xl bg-[#111113] text-white space-y-3 animate-section-enter">
                      <div className="flex items-center justify-between text-[11px] font-medium text-neutral-300">
                        <span className="inline-flex items-center gap-1.5 text-[#FB7185]">
                          <Unlock className="w-3.5 h-3.5" />
                          <span>Karşılıklı eşleşme onaylandı</span>
                        </span>
                        <span className="text-emerald-400 font-semibold">İletişim açık</span>
                      </div>

                      {/* Zorunlu Şeffaflık Bildirimi: Bahsetmek İstemediği Konular */}
                      {disclosedPrivateTopics.length > 0 ? (
                        <div className="p-3 rounded bg-[#FAF5EB] text-[#5C3D0E] border border-[#E6D6B5] text-xs space-y-1.5">
                          <div className="font-semibold text-[#111113]">
                            Şeffaflık Bildirimi: {candidate.firstName} şu{' '}
                            {disclosedPrivateTopics.length === 1 ? 'konuda' : 'konularda'}{' '}
                            “Bahsetmek İstemiyorum” seçeneğini işaretledi:
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {disclosedPrivateTopics.map((topicId) => (
                              <span
                                key={topicId}
                                className="px-2 py-0.5 rounded bg-white border border-[#DEC9A2] text-[#4A310B] text-[11px] font-semibold"
                              >
                                {formatPreferNotToSayLabel(topicId)}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="px-3 py-2 rounded bg-black/15 text-[11px] text-[#FFE4E6]">
                          Şeffaflık Bildirimi: {candidate.firstName} tüm soruları açıkça yanıtladı (“Bahsetmek İstemiyorum” seçimi yok).
                        </div>
                      )}

                      {/* İlk Mesaj Önerisi */}
                      <div className="p-2.5 rounded bg-black/20 text-[11px] text-[#FFF1F2] flex items-start justify-between gap-2">
                        <span className="leading-relaxed italic">{firstMessageIdea}</span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyIcebreaker(candidate.id, firstMessageIdea)
                          }
                          aria-label="İlk mesaj önerisini kopyala"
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
                        {effectivePlatform === 'whatsapp' && safeWaUrl && (
                          <a
                            href={safeWaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full py-2.5 px-3 rounded bg-white text-[#111113] text-xs font-semibold flex items-center justify-between gap-2"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <Phone className="w-3.5 h-3.5 text-[#B91C3C] shrink-0" />
                              <span className="truncate">
                                WhatsApp: {formatTurkishMobileInput(effectiveWhatsapp) || effectiveWhatsapp}
                              </span>
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          </a>
                        )}

                        {effectivePlatform === 'instagram' && safeIgUrl && (
                          <a
                            href={safeIgUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full py-2.5 px-3 rounded bg-white text-[#111113] text-xs font-semibold flex items-center justify-between gap-2"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <Instagram className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">
                                Instagram: @{sanitizeInstagramHandle(effectiveInstagram)}
                              </span>
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          </a>
                        )}

                        {effectivePlatform === 'email' && safeEmailUrl && (
                          <a
                            href={safeEmailUrl}
                            className="w-full py-2.5 px-3 rounded bg-white text-[#111113] text-xs font-semibold flex items-center justify-between gap-2"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <Mail className="w-3.5 h-3.5 text-[#B91C3C] shrink-0" />
                              <span className="truncate">E-posta: {effectiveEmail}</span>
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          </a>
                        )}

                        {!(
                          (effectivePlatform === 'whatsapp' && safeWaUrl) ||
                          (effectivePlatform === 'instagram' && safeIgUrl) ||
                          (effectivePlatform === 'email' && safeEmailUrl)
                        ) && (
                          <div className="w-full py-2.5 px-3 rounded bg-white/10 text-neutral-200 text-xs">
                            İletişim bilgisi şu an görüntülenemedi — yukarıdan listeyi yenilemeyi dene.
                          </div>
                        )}
                      </div>

                      {/* Eşleşme Sonrası Güvenlik: Kötüye Kullanımda Anında İletişimi Kes ve Engelle */}
                      <div className="pt-1 flex items-center justify-end gap-3">
                        {pendingBlockConfirmId === candidate.id ? (
                          <>
                            <span className="text-[11px] text-neutral-300">
                              Kalıcı engellensin mi?
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handlePassCandidate(item, 'blocked')}
                              className="text-[11px] font-semibold text-[#FB7185] hover:text-white underline underline-offset-2"
                            >
                              Evet, Engelle
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingBlockConfirmId(null)}
                              className="text-[11px] font-medium text-neutral-300 hover:text-white underline underline-offset-2"
                            >
                              Vazgeç
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setPendingBlockConfirmId(candidate.id)}
                            className="text-[11px] font-medium text-[#FECDD3] hover:text-white underline underline-offset-2"
                          >
                            Bu kişiyi engelle ve eşleşmeyi kapat
                          </button>
                        )}
                      </div>
                    </div>
                    );
                  })()}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
