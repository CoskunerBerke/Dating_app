import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  ContactPlatformChoice,
  MatchActionType,
  MatchAnalysisResult,
  MatchRelationState,
  UserSelfProfile,
} from '../types/domain';
import {
  Phone,
  Instagram,
  Mail,
  ExternalLink,
  RotateCcw,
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

type MatchFilterTab = 'all' | 'incoming' | 'requested' | 'mutual';

interface MatchesSectionProps {
  profile: UserSelfProfile;
  liveMatches: MatchAnalysisResult[];
  previewMatches: MatchAnalysisResult[];
  isLoadingLive: boolean;
  liveError: string | null;
  onRefreshLiveMatches: () => void;
  onSendRealMatchAction: (
    targetAliasCode: string,
    action: MatchActionType,
    compatibilityScore: number
  ) => Promise<{
    ok: boolean;
    alreadyMutual?: boolean;
    status?:
      | 'requested'
      | 'mutual_unlocked'
      | 'passed'
      | 'blocked'
      | 'withdrawn';
    unlockedContact?: { platform: ContactPlatformChoice; value: string };
    preferNotToSayTopics?: string[];
    errorMessage?: string;
  }>;
  onToggleMatchEmailAlert?: (enabled: boolean) => Promise<{
    ok: boolean;
    enabled?: boolean;
    errorMessage?: string;
  }>;
  onGoToQuestionnaire: () => void;
}

const RELATION_PRIORITY: Record<MatchRelationState, number> = {
  mutual_unlocked: 0,
  incoming_request: 1,
  requested: 2,
  none: 3,
};

export const MatchesSection: React.FC<MatchesSectionProps> = ({
  profile,
  liveMatches,
  previewMatches,
  isLoadingLive,
  liveError,
  onRefreshLiveMatches,
  onSendRealMatchAction,
  onToggleMatchEmailAlert,
  onGoToQuestionnaire,
}) => {
  const [showPreviewMode, setShowPreviewMode] = useState(false);
  const [activeTab, setActiveTab] = useState<MatchFilterTab>('all');
  const [isUpdatingMatchAlert, setIsUpdatingMatchAlert] = useState(false);
  const [matchAlertError, setMatchAlertError] = useState<string | null>(null);
  const [contactRequests, setContactRequests] = useState<
    Record<string, MatchRelationState>
  >({});
  const [unlockedLiveContacts, setUnlockedLiveContacts] = useState<
    Record<string, { platform: ContactPlatformChoice; value: string }>
  >({});
  const [unlockedPreferNotToSayById, setUnlockedPreferNotToSayById] = useState<
    Record<string, string[]>
  >({});
  const [busyById, setBusyById] = useState<Record<string, boolean>>({});
  const [actionErrorById, setActionErrorById] = useState<
    Record<string, string>
  >({});
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [livePassedIds, setLivePassedIds] = useState<
    Record<string, 'passed' | 'blocked'>
  >({});
  const [previewPassedIds, setPreviewPassedIds] = useState<
    Record<string, 'passed' | 'blocked'>
  >({});
  const [pendingBlockConfirmId, setPendingBlockConfirmId] = useState<
    string | null
  >(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  // Filtreler
  const [hideRedBlocked, setHideRedBlocked] = useState(true);
  const [selectedCityFilter, setSelectedCityFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'priority' | 'score' | 'age'>(
    'priority'
  );

  const isUsingPreview = showPreviewMode;
  const activePool = isUsingPreview ? previewMatches : liveMatches;
  const activePassedIds = isUsingPreview ? previewPassedIds : livePassedIds;

  // Canlı liste sunucudan yenilendiğinde yerel geçici durumları tazele
  useEffect(() => {
    setUnlockedLiveContacts({});
    setUnlockedPreferNotToSayById({});
    setLivePassedIds({});
    setActionErrorById({});
    setPendingBlockConfirmId(null);
    setContactRequests((prev) => {
      const next: Record<string, MatchRelationState> = {};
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

  const resolveRelationState = (item: MatchAnalysisResult): MatchRelationState => {
    const localOverride = contactRequests[item.candidate.id];
    if (localOverride !== undefined) return localOverride;
    return item.candidate.relationState || 'none';
  };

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

  const baseFilteredPool = useMemo(
    () =>
      nonPassedPool.filter((m) => {
        if (hideRedBlocked && m.isBlockedByRedFilter) return false;
        if (
          effectiveCityFilter !== 'ALL' &&
          m.candidate.city !== effectiveCityFilter
        ) {
          return false;
        }
        return true;
      }),
    [nonPassedPool, hideRedBlocked, effectiveCityFilter]
  );

  const incomingCount = useMemo(
    () =>
      baseFilteredPool.filter(
        (m) => resolveRelationState(m) === 'incoming_request'
      ).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baseFilteredPool, contactRequests]
  );
  const requestedCount = useMemo(
    () =>
      baseFilteredPool.filter((m) => resolveRelationState(m) === 'requested')
        .length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baseFilteredPool, contactRequests]
  );
  const mutualCount = useMemo(
    () =>
      baseFilteredPool.filter(
        (m) => resolveRelationState(m) === 'mutual_unlocked'
      ).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baseFilteredPool, contactRequests]
  );

  const effectiveTab: MatchFilterTab =
    (activeTab === 'incoming' && incomingCount === 0) ||
    (activeTab === 'requested' && requestedCount === 0) ||
    (activeTab === 'mutual' && mutualCount === 0)
      ? 'all'
      : activeTab;

  const visibleMatches = useMemo(() => {
    const byTab = baseFilteredPool.filter((m) => {
      const state = resolveRelationState(m);
      if (effectiveTab === 'incoming') return state === 'incoming_request';
      if (effectiveTab === 'requested') return state === 'requested';
      if (effectiveTab === 'mutual') return state === 'mutual_unlocked';
      return true;
    });

    return [...byTab].sort((a, b) => {
      if (sortBy === 'age') return a.candidate.age - b.candidate.age;
      if (sortBy === 'score') return b.overallScore - a.overallScore;
      const pa = RELATION_PRIORITY[resolveRelationState(a)];
      const pb = RELATION_PRIORITY[resolveRelationState(b)];
      if (pa !== pb) return pa - pb;
      if (b.overallScore !== a.overallScore) return b.overallScore - a.overallScore;
      return a.candidate.id.localeCompare(b.candidate.id, 'tr');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseFilteredPool, effectiveTab, sortBy, contactRequests]);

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
    setPendingBlockConfirmId(null);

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
        const nextStatus: MatchRelationState =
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

  const handleWithdrawRequest = async (item: MatchAnalysisResult) => {
    const { candidate, overallScore } = item;
    setActionErrorById((prev) => ({ ...prev, [candidate.id]: '' }));
    setPendingBlockConfirmId(null);

    if (candidate.isRealUser) {
      setCardBusy(candidate.id, true);
      try {
        const resp = await onSendRealMatchAction(
          candidate.poolCode,
          'withdraw',
          overallScore
        );
        if (!resp.ok) {
          if (resp.alreadyMutual) {
            setStatusNotice(
              resp.errorMessage ||
                'Bu sırada karşılıklı eşleştiniz; istek geri çekilemez.'
            );
            return;
          }
          setActionErrorById((prev) => ({
            ...prev,
            [candidate.id]:
              resp.errorMessage ||
              'İstek geri çekilemedi. Bağlantını kontrol edip tekrar dene.',
          }));
          return;
        }
        setContactRequests((prev) => ({
          ...prev,
          [candidate.id]: 'none',
        }));
      } finally {
        setCardBusy(candidate.id, false);
      }
      return;
    }

    setContactRequests((prev) => ({
      ...prev,
      [candidate.id]: 'none',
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
    setActiveTab('all');
    if (isUsingPreview) {
      setPreviewPassedIds({});
    }
  };

  const handleMatchAlertToggle = async (nextEnabled: boolean) => {
    if (!onToggleMatchEmailAlert || isUpdatingMatchAlert) return;
    setIsUpdatingMatchAlert(true);
    setMatchAlertError(null);
    try {
      const resp = await onToggleMatchEmailAlert(nextEnabled);
      if (!resp.ok && resp.errorMessage) {
        setMatchAlertError(resp.errorMessage);
      }
    } finally {
      setIsUpdatingMatchAlert(false);
    }
  };

  return (
    <section className="max-w-3xl mx-auto px-5 sm:px-6 py-8 sm:py-12 animate-section-enter space-y-8">
      {/* Üye Bağlam Satırı */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-hairline text-sm text-stone">
        <span>
          <strong className="text-ink font-medium">{profile.firstName}</strong> ·{' '}
          {profile.age} yaş · {profile.city} (Aslen {profile.hometown})
        </span>
        <div className="flex flex-wrap items-center gap-4">
          {!isUsingPreview &&
            profile.serverAuthenticated &&
            profile.notifyOnMatchEmail &&
            (nonPassedPool.length > 0 || Boolean(liveError)) &&
            onToggleMatchEmailAlert && (
              <button
                type="button"
                disabled={isUpdatingMatchAlert}
                onClick={() => void handleMatchAlertToggle(false)}
                className="text-sm text-forest hover:text-ink underline underline-offset-4 decoration-hairline hover:decoration-ink whitespace-nowrap transition-colors disabled:opacity-50"
              >
                {isUpdatingMatchAlert
                  ? 'Güncelleniyor...'
                  : 'E-posta bildirimi açık · Kapat'}
              </button>
            )}
          <button
            type="button"
            onClick={onGoToQuestionnaire}
            className="text-sm font-medium text-ink hover:text-cherry underline underline-offset-4 decoration-hairline hover:decoration-cherry whitespace-nowrap transition-colors"
          >
            9 soruyu düzenle
          </button>
        </div>
      </div>

      {/* Örnek Profil Önizleme Bildirimi */}
      {isUsingPreview && (
        <div className="px-4 py-3.5 rounded-md bg-surface border border-hairline flex flex-wrap items-center justify-between gap-3 text-sm text-stone">
          <span>
            Örnek profil önizlemesini görüntülüyorsun. Gerçek üyeler katıldıkça canlı aday listesinde görünür.
          </span>
          <button
            type="button"
            onClick={() => {
              setShowPreviewMode(false);
              setSelectedCityFilter('ALL');
              setActiveTab('all');
              onRefreshLiveMatches();
            }}
            className="font-semibold text-cherry hover:text-cherry-hover underline underline-offset-4 whitespace-nowrap"
          >
            Adaylara dön
          </button>
        </div>
      )}

      {/* Başlık */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="font-serif font-medium text-[30px] sm:text-[38px] text-ink leading-[1.15] tracking-[-0.02em]">
            {isUsingPreview ? 'Örnek profiller' : 'Adaylar'}
          </h1>
          {!isUsingPreview && profile.serverAuthenticated && (
            <button
              type="button"
              disabled={isLoadingLive}
              onClick={onRefreshLiveMatches}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-stone hover:text-ink disabled:opacity-50 transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoadingLive ? 'animate-spin' : ''}`}
              />
              <span>{isLoadingLive ? 'Güncelleniyor...' : 'Yenile'}</span>
            </button>
          )}
        </div>
        <p className="text-[15px] text-stone leading-[1.6]">
          Ortak noktalarınızı keşfedin, tanışmak istediğiniz kişilere karar verin.
        </p>
      </div>

      {/* Durum Sekmeleri ve Filtreler */}
      {(isUsingPreview ? activePool.length > 0 : nonPassedPool.length > 0) && (
        <div className="space-y-4">
          {/* Alt Çizgili Durum Filtreleri */}
          {(incomingCount > 0 || requestedCount > 0 || mutualCount > 0) && (
            <div
              role="group"
              aria-label="Aday filtreleri"
              className="flex items-center gap-6 border-b border-hairline overflow-x-auto"
            >
              <button
                type="button"
                aria-pressed={effectiveTab === 'all'}
                onClick={() => setActiveTab('all')}
                className={`pb-3 text-[15px] border-b-2 whitespace-nowrap transition-colors ${
                  effectiveTab === 'all'
                    ? 'border-cherry text-cherry font-semibold'
                    : 'border-transparent text-stone hover:text-ink font-medium'
                }`}
              >
                Tümü ({baseFilteredPool.length})
              </button>

              {incomingCount > 0 && (
                <button
                  type="button"
                  aria-pressed={effectiveTab === 'incoming'}
                  onClick={() => setActiveTab('incoming')}
                  className={`pb-3 text-[15px] border-b-2 whitespace-nowrap transition-colors ${
                    effectiveTab === 'incoming'
                      ? 'border-cherry text-cherry font-semibold'
                      : 'border-transparent text-stone hover:text-ink font-medium'
                  }`}
                >
                  Gelen İstekler ({incomingCount})
                </button>
              )}

              {requestedCount > 0 && (
                <button
                  type="button"
                  aria-pressed={effectiveTab === 'requested'}
                  onClick={() => setActiveTab('requested')}
                  className={`pb-3 text-[15px] border-b-2 whitespace-nowrap transition-colors ${
                    effectiveTab === 'requested'
                      ? 'border-cherry text-cherry font-semibold'
                      : 'border-transparent text-stone hover:text-ink font-medium'
                  }`}
                >
                  Gönderilenler ({requestedCount})
                </button>
              )}

              {mutualCount > 0 && (
                <button
                  type="button"
                  aria-pressed={effectiveTab === 'mutual'}
                  onClick={() => setActiveTab('mutual')}
                  className={`pb-3 text-[15px] border-b-2 whitespace-nowrap transition-colors ${
                    effectiveTab === 'mutual'
                      ? 'border-cherry text-cherry font-semibold'
                      : 'border-transparent text-stone hover:text-ink font-medium'
                  }`}
                >
                  Eşleşmeler ({mutualCount})
                </button>
              )}
            </div>
          )}

          {/* Şehir & Sıralama Kontrolleri */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {blockedCount > 0 && (
                <button
                  type="button"
                  aria-pressed={!hideRedBlocked}
                  onClick={() => setHideRedBlocked((prev) => !prev)}
                  className="min-h-[40px] px-3.5 rounded-md border border-hairline bg-elevated hover:border-ink text-sm text-ink transition-colors"
                >
                  {hideRedBlocked
                    ? `Kırmızı çizgi dışındakileri de göster (+${blockedCount})`
                    : 'Sadece uygunları göster'}
                </button>
              )}

              <select
                aria-label="Şehir filtresi"
                value={effectiveCityFilter}
                onChange={(e) => setSelectedCityFilter(e.target.value)}
                className="min-h-[40px] px-3.5 rounded-md text-sm border border-hairline bg-elevated text-ink focus:outline-none focus:border-ink"
              >
                <option value="ALL">Tüm şehirler</option>
                {availableCities.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>

              <select
                aria-label="Sıralama"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as 'priority' | 'score' | 'age')
                }
                className="min-h-[40px] px-3.5 rounded-md text-sm border border-hairline bg-elevated text-ink focus:outline-none focus:border-ink"
              >
                <option value="priority">Öncelikli sıralama</option>
                <option value="score">En yüksek uyum</option>
                <option value="age">Yaşa göre</option>
              </select>
            </div>

            {passedOrBlockedCount > 0 && isUsingPreview && (
              <button
                type="button"
                onClick={() => setPreviewPassedIds({})}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-stone hover:text-ink"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Geçilenleri geri al ({passedOrBlockedCount})</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Eşzamanlı Karşılıklı Eşleşme Bildirimi (409 already_mutual sonrası) */}
      {statusNotice && !isUsingPreview && (
        <div
          role="status"
          className="p-4 rounded-md bg-forest-soft border border-[#C9DBD1] text-sm text-forest flex flex-wrap items-center justify-between gap-3"
        >
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="font-medium underline underline-offset-4 shrink-0"
          >
            Tamam
          </button>
        </div>
      )}

      {/* Bildirim Tercihi Hatası (Canlı Liste Görünümünde) */}
      {matchAlertError && !isUsingPreview && nonPassedPool.length > 0 && (
        <div
          role="alert"
          className="p-4 rounded-md bg-cherry-soft border border-[#E3C5C9] text-sm text-cherry-hover flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{matchAlertError}</span>
        </div>
      )}

      {/* Canlı Liste Hatası */}
      {liveError && !isUsingPreview && (
        <div
          role="alert"
          className="p-4 rounded-md bg-cherry-soft border border-[#E3C5C9] text-sm text-cherry-hover flex flex-wrap items-center justify-between gap-3"
        >
          <span className="inline-flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{liveError}</span>
          </span>
          <button
            type="button"
            onClick={onRefreshLiveMatches}
            className="font-semibold underline underline-offset-4 shrink-0"
          >
            Tekrar dene
          </button>
        </div>
      )}

      {/* Yükleniyor / Boş Durumlar / Tek Sütun Editoryal Liste */}
      {!isUsingPreview && isLoadingLive && liveMatches.length === 0 ? (
        <div className="py-16 text-center space-y-2 border-y border-hairline">
          <p className="font-serif text-xl font-medium text-ink">
            Adaylar hazırlanıyor...
          </p>
          <p className="text-sm text-stone">
            9 soru ve kırmızı çizgi tercihlerin sunucuda değerlendiriliyor.
          </p>
        </div>
      ) : !isUsingPreview && nonPassedPool.length === 0 && !liveError ? (
        <div className="py-12 sm:py-14 border-y border-hairline space-y-6 max-w-2xl">
          <div className="space-y-3">
            <h2 className="font-serif font-medium text-[26px] sm:text-[32px] text-ink leading-[1.2] tracking-[-0.015em]">
              {liveMatches.length > 0
                ? 'Şu anda gösterebileceğimiz yeni bir aday kalmadı.'
                : 'Şu anda havuzda yeterli kişi olmadığı için henüz bir eşleşmen görünmüyor.'}
            </h2>
            <p className="text-[15px] sm:text-base text-stone leading-[1.7]">
              BuDevir yeni büyüyor; profilin, dokuz soru yanıtın ve kırmızı çizgilerin güvenle kaydedildi. Kriterlerine uyan gerçek biri katıldığı an sana e-posta ile haber verebiliriz.
            </p>
          </div>

          {profile.serverAuthenticated && onToggleMatchEmailAlert && (
            <div className="space-y-3 pt-1">
              {profile.notifyOnMatchEmail ? (
                <div
                  role="status"
                  className="p-4 sm:p-5 rounded-lg bg-forest-soft border border-[#C9DBD1] space-y-2.5"
                >
                  <div className="flex items-start gap-2.5 text-forest min-w-0">
                    <Check className="w-4 h-4 shrink-0 mt-1" />
                    <div className="space-y-1 min-w-0 flex-1">
                      <p className="text-[15px] font-semibold text-forest">
                        E-posta bildirimin açık.
                      </p>
                      <p className="text-sm text-ink/85 leading-relaxed [overflow-wrap:anywhere]">
                        Tercihlerine ve kırmızı çizgilerine uyan yeni biri katıldığında{' '}
                        <strong className="font-medium text-ink [overflow-wrap:anywhere]">
                          {profile.email || 'kayıtlı e-posta adresine'}
                        </strong>{' '}
                        haber vereceğiz.
                      </p>
                    </div>
                  </div>
                  <div className="pl-6">
                    <button
                      type="button"
                      disabled={isUpdatingMatchAlert}
                      onClick={() => void handleMatchAlertToggle(false)}
                      className="text-sm font-medium text-stone hover:text-ink underline underline-offset-4 transition-colors disabled:opacity-50"
                    >
                      {isUpdatingMatchAlert ? 'Güncelleniyor...' : 'Bildirimi kapat'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={isUpdatingMatchAlert}
                    onClick={() => void handleMatchAlertToggle(true)}
                    className="min-h-[48px] px-6 rounded-md bg-cherry hover:bg-cherry-hover text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                  >
                    <Mail className="w-4 h-4 shrink-0" />
                    <span>
                      {isUpdatingMatchAlert
                        ? 'Kaydediliyor...'
                        : 'Eşleşme olduğunda e-posta ile haber ver'}
                    </span>
                  </button>
                  <p className="text-sm text-stone leading-relaxed [overflow-wrap:anywhere]">
                    Yalnızca kriterlerine uyan yeni biri katıldığında{' '}
                    {profile.email ? (
                      <span className="text-ink font-medium [overflow-wrap:anywhere]">{profile.email}</span>
                    ) : (
                      'kayıtlı e-posta adresine'
                    )}{' '}
                    tek bir bilgi e-postası göndeririz; reklam veya gereksiz mesaj göndermeyiz.
                  </p>
                </div>
              )}

              {matchAlertError && (
                <p role="alert" className="text-sm text-cherry-hover flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{matchAlertError}</span>
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-4 border-t border-hairline">
            {profile.serverAuthenticated && (
              <button
                type="button"
                onClick={onRefreshLiveMatches}
                className="min-h-[44px] px-5 rounded-md border border-ink text-ink hover:bg-ink hover:text-paper text-sm font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Listeyi yenile</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSelectedCityFilter('ALL');
                setActiveTab('all');
                setShowPreviewMode(true);
              }}
              className="min-h-[44px] text-sm font-medium text-ink hover:text-cherry underline underline-offset-4 decoration-hairline hover:decoration-cherry transition-colors"
            >
              Örnek profilleri incele
            </button>
          </div>
        </div>
      ) : visibleMatches.length === 0 &&
        !isLoadingLive &&
        (!liveError || isUsingPreview) ? (
        <div className="py-14 border-y border-hairline space-y-4">
          <p className="font-serif text-xl font-medium text-ink">
            Seçtiğin filtrelere uyan aday bulunamadı.
          </p>
          <p className="text-sm text-stone">
            Şehir veya kırmızı çizgi filtrelerini sıfırlayarak diğer adayları görebilirsin.
          </p>
          <button
            type="button"
            onClick={resetAllFilters}
            className="min-h-[44px] px-5 rounded-md border border-ink text-ink hover:bg-ink hover:text-paper text-sm font-semibold transition-colors"
          >
            Filtreleri sıfırla
          </button>
        </div>
      ) : visibleMatches.length > 0 ? (
        <div className="space-y-6">
          {visibleMatches.map((item) => {
            const {
              candidate,
              overallScore,
              isBlockedByRedFilter,
              blockedReasons,
              topPercentileLabel,
              commonInterests,
              matchedTopicsWithStar,
              differingTopicsWithStar,
              evaluatedTopicsCount,
              categoryScores,
              firstMessageIdea,
            } = item;

            const reqState = resolveRelationState(item);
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

            const isBusy = Boolean(busyById[candidate.id]);
            const rowActionError = actionErrorById[candidate.id];

            // SADECE gerçek kullanıcılar için dış iletişim URL'si üret (demo güvenliği!)
            const safeWaUrl =
              candidate.isRealUser && effectiveWhatsapp
                ? buildSafeContactUrl('whatsapp', effectiveWhatsapp)
                : '';
            const safeIgUrl =
              candidate.isRealUser && effectiveInstagram
                ? buildSafeContactUrl('instagram', effectiveInstagram)
                : '';
            const safeEmailUrl =
              candidate.isRealUser && effectiveEmail
                ? buildSafeContactUrl('email', effectiveEmail)
                : '';

            return (
              <article
                key={candidate.id}
                className={`rounded-lg border bg-elevated p-6 sm:p-8 space-y-5 transition-colors ${
                  reqState === 'incoming_request'
                    ? 'border-hairline border-l-4 border-l-cherry'
                    : reqState === 'mutual_unlocked'
                    ? 'border-hairline border-l-4 border-l-forest'
                    : 'border-hairline'
                }`}
              >
                {/* Durum Satırı (Varsa — Sakin Cümle Düzeni) */}
                {reqState === 'incoming_request' && (
                  <div className="border-l-2 border-cherry pl-3.5 py-0.5 text-sm font-medium text-cherry">
                    Sana tanışma isteği gönderdi.
                  </div>
                )}
                {reqState === 'mutual_unlocked' && (
                  <div className="border-l-2 border-forest pl-3.5 py-0.5 text-sm font-medium text-forest">
                    Karşılıklı olarak tanışmak istediniz · İletişim açık.
                  </div>
                )}
                {reqState === 'requested' && (
                  <div className="text-sm text-stone">
                    Tanışma isteğin gönderildi.
                  </div>
                )}
                {!candidate.isRealUser && reqState === 'none' && (
                  <div className="text-[13px] text-stone">
                    Örnek profil · Önizleme
                  </div>
                )}

                {/* İsim, Yaş, Şehir & Temel Profil Bilgisi */}
                <div className="space-y-1">
                  <h2 className="font-serif font-semibold text-[26px] sm:text-[32px] text-ink leading-[1.2] tracking-[-0.015em]">
                    {candidate.firstName}, {candidate.age}
                  </h2>
                  <p className="text-sm text-stone leading-relaxed">
                    {candidate.city} · Aslen {candidate.hometown} ·{' '}
                    {candidate.heightCm} cm · {candidate.bodyType}
                    {candidate.profession && candidate.profession !== 'Üye'
                      ? ` · ${candidate.profession}`
                      : ''}
                  </p>
                </div>

                {/* Adayın Kendi Sesi (Biyografi — Kartın Görsel Merkezi) */}
                {candidate.shortIntro &&
                  candidate.shortIntro.trim().length > 0 && (
                    <blockquote className="font-serif italic text-[18px] sm:text-[19px] leading-[1.65] text-ink border-l-2 border-hairline pl-4 py-1 whitespace-pre-line break-words">
                      “{candidate.shortIntro}”
                    </blockquote>
                  )}

                {/* Kırmızı Çizgi Uyarısı (Yalnızca önizlemede filtre kapalıysa görünür) */}
                {isBlockedByRedFilter && blockedReasons.length > 0 && (
                  <div className="px-4 py-3 rounded-md bg-cherry-soft border-l-2 border-cherry text-sm text-cherry-hover">
                    <strong className="font-semibold block">
                      Kırmızı çizgi uyuşmazlığı
                    </strong>
                    <span>{blockedReasons[0]}</span>
                  </div>
                )}

                {/* Sakin ve Dürüst Uyum Özeti */}
                <div className="space-y-3 pt-1">
                  <p className="text-[15px] text-ink">
                    {evaluatedTopicsCount === 0 ? (
                      <span className="text-stone">
                        Uyumu yorumlamak için henüz yeterli ortak yanıt yok.
                      </span>
                    ) : (
                      <>
                        <strong
                          className={`font-semibold ${
                            isBlockedByRedFilter ? 'text-cherry' : 'text-ink'
                          }`}
                        >
                          {overallScore}/100 uyum puanı
                        </strong>
                        <span className="text-stone">
                          {' '}
                          · {topPercentileLabel}
                        </span>
                      </>
                    )}
                  </p>

                  {matchedTopicsWithStar.length > 0 && (
                    <p className="text-[15px] text-ink leading-[1.6]">
                      <span className="font-medium text-forest">
                        Ortak noktalarınız:{' '}
                      </span>
                      <span className="text-stone">
                        {matchedTopicsWithStar.join(', ')}
                      </span>
                    </p>
                  )}

                  {differingTopicsWithStar.length > 0 && (
                    <p className="text-[15px] text-ink leading-[1.6]">
                      <span className="font-medium text-ink">
                        Farklı düşündüğünüz konular:{' '}
                      </span>
                      <span className="text-stone">
                        {differingTopicsWithStar.join(', ')}
                      </span>
                    </p>
                  )}

                  {commonInterests.length > 0 ? (
                    <p className="text-sm text-stone leading-relaxed">
                      <span className="font-medium text-ink">
                        Ortak ilgi alanlarınız:{' '}
                      </span>
                      {commonInterests.join(', ')}
                    </p>
                  ) : candidate.interests.length > 0 ? (
                    <p className="text-sm text-stone leading-relaxed">
                      <span className="font-medium text-ink">
                        İlgi alanları:{' '}
                      </span>
                      {candidate.interests.slice(0, 5).join(', ')}
                    </p>
                  ) : null}

                  {candidate.characterTraits.length > 0 && (
                    <p className="text-sm text-stone leading-relaxed">
                      <span className="font-medium text-ink">
                        Kendini tanımladığı özellikler:{' '}
                      </span>
                      {candidate.characterTraits.join(' · ')}
                    </p>
                  )}
                </div>

                {/* Nasıl Hesaplandı? (Doğal <details>) */}
                <details className="group text-sm">
                  <summary className="cursor-pointer select-none font-medium text-stone hover:text-ink inline-flex items-center gap-1.5 py-1 list-none">
                    <span className="underline underline-offset-4 decoration-hairline group-hover:decoration-ink">
                      Nasıl hesaplandı?
                    </span>
                  </summary>

                  <div className="mt-3 p-4 sm:p-5 rounded-md bg-surface border border-hairline space-y-4">
                    {evaluatedTopicsCount === 0 ? (
                      <p className="text-sm text-stone leading-relaxed">
                        Dokuz sorudan en az ikisinde iki tarafın da paylaştığı somut yanıt bulunmadığı için sayısal uyum puanı hesaplanmadı. Paylaşılmayan (“Bahsetmek istemiyorum”) yanıtlar benzerlik veya farklılık olarak değerlendirilmez.
                      </p>
                    ) : (
                      <>
                        <p className="text-sm text-stone leading-relaxed">
                          Uyum puanı, ikinizin de verdiği yanıtlar karşılaştırılarak hesaplanır. Paylaşılmayan (“Bahsetmek istemiyorum”) veya özel olarak yazılan yanıtlar benzerlik ya da farklılık olarak gösterilmez; puana nötr değerle katılır.
                        </p>

                        <div className="space-y-2.5">
                          {categoryScores.map((cat) => (
                            <div key={cat.category} className="space-y-1">
                              <div className="flex items-center justify-between text-sm">
                                <span className="text-ink">{cat.label}</span>
                                <span className="font-mono text-[13px] text-stone">
                                  {cat.score}/100
                                </span>
                              </div>
                              <div className="w-full h-[3px] bg-hairline overflow-hidden rounded-full">
                                <div
                                  className={`h-full ${
                                    cat.score >= 75
                                      ? 'bg-cherry'
                                      : cat.score >= 55
                                      ? 'bg-stone'
                                      : 'bg-cherry/50'
                                  }`}
                                  style={{ width: `${cat.score}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>

                        <p className="text-[13px] text-stone">
                          {evaluatedTopicsCount} karşılaştırılabilir kriter üzerinden değerlendirildi.
                        </p>
                      </>
                    )}
                  </div>
                </details>

                {/* İşlem Hatası */}
                {rowActionError && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-md bg-cherry-soft border border-[#E3C5C9] text-sm text-cherry-hover flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{rowActionError}</span>
                  </div>
                )}

                {/* Duruma Özel Aksiyonlar */}
                <div className="pt-2">
                  {/* 1. HENÜZ İŞLEM YAPILMAMIŞ */}
                  {reqState === 'none' && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRequestContact(item)}
                          className="min-h-[48px] px-6 rounded-md bg-cherry hover:bg-cherry-hover disabled:opacity-50 text-white text-[15px] font-semibold whitespace-nowrap transition-colors"
                        >
                          {isBusy ? 'Gönderiliyor...' : 'Tanışmak isterim'}
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePassCandidate(item, 'passed')}
                          className="min-h-[48px] px-5 rounded-md border border-hairline bg-elevated hover:border-ink text-ink text-[15px] font-medium whitespace-nowrap transition-colors"
                        >
                          Geç
                        </button>
                      </div>

                      <div className="flex items-center gap-3 text-sm">
                        {pendingBlockConfirmId === candidate.id ? (
                          <>
                            <span className="text-stone">Engellensin mi?</span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handlePassCandidate(item, 'blocked')
                              }
                              className="font-semibold text-cherry hover:underline"
                            >
                              Evet, engelle
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingBlockConfirmId(null)}
                              className="text-stone hover:text-ink"
                            >
                              Vazgeç
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setPendingBlockConfirmId(candidate.id)
                            }
                            className="text-stone hover:text-cherry underline underline-offset-4 decoration-hairline hover:decoration-cherry transition-colors py-2"
                          >
                            Engelle
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* 2. GELEN TANIŞMA İSTEĞİ */}
                  {reqState === 'incoming_request' && (
                    <div className="space-y-4">
                      <p className="text-sm text-stone">
                        {candidate.firstName} seninle tanışmak istiyor. Kabul edersen seçtiğiniz iletişim kanalları karşılıklı açılacak.
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRequestContact(item)}
                            className="min-h-[48px] px-6 rounded-md bg-cherry hover:bg-cherry-hover disabled:opacity-50 text-white text-[15px] font-semibold whitespace-nowrap transition-colors"
                          >
                            {isBusy ? 'Onaylanıyor...' : 'İsteği Kabul Et'}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handlePassCandidate(item, 'passed')}
                            className="min-h-[48px] px-5 rounded-md border border-hairline bg-elevated hover:border-ink text-ink text-[15px] font-medium whitespace-nowrap transition-colors"
                          >
                            Geç
                          </button>
                        </div>

                        <div className="flex items-center gap-3 text-sm">
                          {pendingBlockConfirmId === candidate.id ? (
                            <>
                              <span className="text-stone">Engellensin mi?</span>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handlePassCandidate(item, 'blocked')
                                }
                                className="font-semibold text-cherry hover:underline"
                              >
                                Evet, engelle
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingBlockConfirmId(null)}
                                className="text-stone hover:text-ink"
                              >
                                Vazgeç
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setPendingBlockConfirmId(candidate.id)
                              }
                              className="text-stone hover:text-cherry underline underline-offset-4 decoration-hairline hover:decoration-cherry transition-colors py-2"
                            >
                              Engelle
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 3. GÖNDERİLMİŞ BEKLEYEN İSTEK */}
                  {reqState === 'requested' && (
                    <div className="space-y-4">
                      <p className="text-sm text-stone bg-surface border border-hairline rounded-md px-4 py-3 leading-relaxed">
                        <strong className="text-ink font-medium">
                          Tanışma isteğin gönderildi.
                        </strong>{' '}
                        {candidate.firstName} de onayladığında seçtiği iletişim kanalı burada açılacak.
                      </p>

                      {!candidate.isRealUser && (
                        <button
                          type="button"
                          onClick={() => handleConfirmMutualDemo(candidate.id)}
                          className="min-h-[44px] px-5 rounded-md border border-cherry text-cherry hover:bg-cherry-soft text-sm font-semibold transition-colors"
                        >
                          Karşılıklı onay önizlemesini aç →
                        </button>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleWithdrawRequest(item)}
                          className="min-h-[44px] px-4 rounded-md border border-hairline bg-elevated hover:border-ink disabled:opacity-50 text-ink text-sm font-medium transition-colors"
                        >
                          {isBusy ? 'Geri çekiliyor...' : 'İsteği Geri Çek'}
                        </button>

                        <div className="flex items-center gap-3 text-sm">
                          {pendingBlockConfirmId === candidate.id ? (
                            <>
                              <span className="text-stone">
                                Kalıcı engellensin mi?
                              </span>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handlePassCandidate(item, 'blocked')
                                }
                                className="font-semibold text-cherry hover:underline"
                              >
                                Evet, engelle
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingBlockConfirmId(null)}
                                className="text-stone hover:text-ink"
                              >
                                Vazgeç
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setPendingBlockConfirmId(candidate.id)
                              }
                              className="text-stone hover:text-cherry underline underline-offset-4 decoration-hairline hover:decoration-cherry transition-colors py-2"
                            >
                              Engelle
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 4. KARŞILIKLI EŞLEŞME — İLETİŞİM AÇIK */}
                  {reqState === 'mutual_unlocked' &&
                    (() => {
                      const disclosedPrivateTopics =
                        unlockedPreferNotToSayById[candidate.id] ??
                        candidate.preferNotToSayTopics ??
                        [];
                      return (
                        <div className="p-5 sm:p-6 rounded-lg bg-elevated border border-[#C9DBD1] space-y-4 animate-section-enter">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                            <span className="font-semibold text-forest">
                              Karşılıklı eşleşme onaylandı
                            </span>
                            <span className="text-stone">
                              {candidate.isRealUser
                                ? 'İletişim açık'
                                : 'Önizleme'}
                            </span>
                          </div>

                          {/* Şeffaflık Bildirimi */}
                          {disclosedPrivateTopics.length > 0 ? (
                            <div className="p-3.5 rounded-md bg-surface border border-hairline text-sm text-ink space-y-2">
                              <p className="font-medium">
                                Şeffaflık bildirimi: {candidate.firstName} şu{' '}
                                {disclosedPrivateTopics.length === 1
                                  ? 'konuda'
                                  : 'konularda'}{' '}
                                “Bahsetmek istemiyorum” seçeneğini işaretledi:
                              </p>
                              <p className="text-stone">
                                {disclosedPrivateTopics
                                  .map((topicId) =>
                                    formatPreferNotToSayLabel(topicId)
                                  )
                                  .join(', ')}
                              </p>
                            </div>
                          ) : (
                            <p className="text-sm text-stone">
                              Şeffaflık bildirimi: {candidate.firstName} tüm soruları açıkça yanıtladı (“Bahsetmek istemiyorum” seçimi yok).
                            </p>
                          )}

                          {/* İlk Mesaj Önerisi */}
                          <div className="p-3.5 rounded-md bg-surface border border-hairline flex items-start justify-between gap-3">
                            <p className="font-serif italic text-[15px] text-ink leading-relaxed">
                              {firstMessageIdea}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyIcebreaker(
                                  candidate.id,
                                  firstMessageIdea
                                )
                              }
                              aria-label="İlk mesaj önerisini kopyala"
                              title="İlk mesaj önerisini kopyala"
                              className="p-2 rounded-md border border-hairline bg-elevated hover:border-ink text-ink shrink-0 transition-colors"
                            >
                              {copiedId === candidate.id ? (
                                <Check className="w-4 h-4 text-forest" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>
                          </div>

                          {/* İletişim Kanalı: Gerçek üye -> canlı bağlantı | Demo -> ASLA dış link açılmaz! */}
                          {!candidate.isRealUser ? (
                            <div className="p-4 rounded-md bg-surface border border-hairline space-y-1.5 text-sm">
                              <p className="font-medium text-ink">
                                Örnek profil önizlemesi — gerçek eşleşmelerde tek tıkla iletişim açılır.
                              </p>
                              <p className="text-stone font-mono text-[13px]">
                                {effectivePlatform === 'whatsapp' &&
                                  `WhatsApp: ${effectiveWhatsapp} (Örnek)`}
                                {effectivePlatform === 'instagram' &&
                                  `Instagram: @${effectiveInstagram} (Örnek)`}
                                {effectivePlatform === 'email' &&
                                  `E-posta: ${effectiveEmail} (Örnek)`}
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {effectivePlatform === 'whatsapp' && safeWaUrl && (
                                <a
                                  href={safeWaUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="w-full min-h-[48px] px-4 rounded-md bg-forest hover:bg-forest/90 text-white text-sm font-semibold flex items-center justify-between gap-2 transition-colors"
                                >
                                  <span className="flex items-center gap-2.5 min-w-0">
                                    <Phone className="w-4 h-4 shrink-0" />
                                    <span className="truncate">
                                      WhatsApp:{' '}
                                      {formatTurkishMobileInput(
                                        effectiveWhatsapp
                                      ) || effectiveWhatsapp}
                                    </span>
                                  </span>
                                  <ExternalLink className="w-4 h-4 shrink-0" />
                                </a>
                              )}

                              {effectivePlatform === 'instagram' &&
                                safeIgUrl && (
                                  <a
                                    href={safeIgUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="w-full min-h-[48px] px-4 rounded-md bg-forest hover:bg-forest/90 text-white text-sm font-semibold flex items-center justify-between gap-2 transition-colors"
                                  >
                                    <span className="flex items-center gap-2.5 min-w-0">
                                      <Instagram className="w-4 h-4 shrink-0" />
                                      <span className="truncate">
                                        Instagram: @
                                        {sanitizeInstagramHandle(
                                          effectiveInstagram
                                        )}
                                      </span>
                                    </span>
                                    <ExternalLink className="w-4 h-4 shrink-0" />
                                  </a>
                                )}

                              {effectivePlatform === 'email' &&
                                safeEmailUrl && (
                                  <a
                                    href={safeEmailUrl}
                                    className="w-full min-h-[48px] px-4 rounded-md bg-forest hover:bg-forest/90 text-white text-sm font-semibold flex items-center justify-between gap-2 transition-colors"
                                  >
                                    <span className="flex items-center gap-2.5 min-w-0">
                                      <Mail className="w-4 h-4 shrink-0" />
                                      <span className="truncate">
                                        E-posta: {effectiveEmail}
                                      </span>
                                    </span>
                                    <ExternalLink className="w-4 h-4 shrink-0" />
                                  </a>
                                )}

                              {!(
                                (effectivePlatform === 'whatsapp' &&
                                  safeWaUrl) ||
                                (effectivePlatform === 'instagram' &&
                                  safeIgUrl) ||
                                (effectivePlatform === 'email' && safeEmailUrl)
                              ) && (
                                <p className="p-3.5 rounded-md bg-surface border border-hairline text-sm text-stone">
                                  İletişim bilgisi şu an görüntülenemedi — yukarıdan listeyi yenilemeyi dene.
                                </p>
                              )}
                            </div>
                          )}

                          {/* Eşleşme Sonrası Engelleme */}
                          <div className="pt-1 flex items-center justify-end gap-3 text-sm">
                            {pendingBlockConfirmId === candidate.id ? (
                              <>
                                <span className="text-stone">
                                  Kalıcı engellensin mi?
                                </span>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    handlePassCandidate(item, 'blocked')
                                  }
                                  className="font-semibold text-cherry hover:underline"
                                >
                                  Evet, engelle
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingBlockConfirmId(null)}
                                  className="text-stone hover:text-ink"
                                >
                                  Vazgeç
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  setPendingBlockConfirmId(candidate.id)
                                }
                                className="text-stone hover:text-cherry underline underline-offset-4 decoration-hairline hover:decoration-cherry transition-colors"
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
      ) : null}
    </section>
  );
};
