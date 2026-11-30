import React, { useState, useMemo } from 'react';
import {
  CriminalRecordAnalysis,
  MatchAnalysisResult,
  UserSelfProfile,
} from '../types/domain';
import {
  ShieldCheck,
  ShieldAlert,
  FileWarning,
  Unlock,
  Lock,
  Phone,
  Instagram,
  Mail,
  ExternalLink,
  RotateCcw,
  Eye,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { buildSafeContactUrl } from '../utils/security';

interface MatchesSectionProps {
  profile: UserSelfProfile;
  matches: MatchAnalysisResult[];
  userCriminalAnalysis: CriminalRecordAnalysis;
  onGoToCriminalCheck: () => void;
  onGoToQuestionnaire: () => void;
}

export const MatchesSection: React.FC<MatchesSectionProps> = ({
  profile,
  matches,
  userCriminalAnalysis,
  onGoToCriminalCheck,
  onGoToQuestionnaire,
}) => {
  const [contactRequests, setContactRequests] = useState<
    Record<string, 'none' | 'requested' | 'mutual_unlocked'>
  >({});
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

  // Kullanıcı Dostu Filtreler
  const [hideRedBlocked, setHideRedBlocked] = useState(true);
  const [onlyCriminalUploaded, setOnlyCriminalUploaded] = useState(false);
  const [selectedCityFilter, setSelectedCityFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'score' | 'age'>('score');

  const availableCities = useMemo(() => {
    const cities = Array.from(new Set(matches.map((m) => m.candidate.city)));
    return cities.sort((a, b) => a.localeCompare(b, 'tr'));
  }, [matches]);

  const visibleMatches = useMemo(() => {
    const filtered = matches.filter((m) => {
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
  }, [matches, passedIds, hideRedBlocked, onlyCriminalUploaded, selectedCityFilter, sortBy]);

  const blockedCount = matches.filter((m) => m.isBlockedByRedFilter).length;
  const passedOrBlockedCount = Object.keys(passedIds).length;

  const handleRequestContact = (candidateId: string) => {
    setContactRequests((prev) => ({
      ...prev,
      [candidateId]: 'requested',
    }));
  };

  const handleConfirmMutualDemo = (candidateId: string) => {
    setContactRequests((prev) => ({
      ...prev,
      [candidateId]: 'mutual_unlocked',
    }));
  };

  const handlePassCandidate = (candidateId: string, action: 'passed' | 'blocked') => {
    setPassedIds((prev) => ({
      ...prev,
      [candidateId]: action,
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
      // Clipboard izin hatasında sessiz geç
    }
  };

  const resetAllFilters = () => {
    setHideRedBlocked(false);
    setOnlyCriminalUploaded(false);
    setSelectedCityFilter('ALL');
    setPassedIds({});
  };

  return (
    <section className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 animate-section-enter">
      {/* Kullanıcının Kendi Doğrulanmış Profil Özeti */}
      <div className="bg-white rounded-2xl border border-zinc-200/90 p-4 sm:p-5 mb-6 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#0F6E45] text-white font-bold flex items-center justify-center text-base shrink-0">
            {profile.firstName ? profile.firstName[0].toUpperCase() : 'M'}
          </div>
          <div>
            <div className="text-sm font-bold text-zinc-900">
              {profile.firstName}{' '}
              {profile.lastName ? `${profile.lastName[0].toUpperCase()}.` : ''} •{' '}
              {profile.age} yaş · {profile.city} (Aslen {profile.hometown})
            </div>
            <div className="text-xs text-zinc-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="inline-flex items-center gap-1 text-[#0F6E45] font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                SMS Onaylı
              </span>
              <span>•</span>
              <span className="inline-flex items-center gap-1 text-[#0F6E45] font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Canlı Kamera Onaylı
              </span>
              <span>•</span>
              <strong
                className={
                  userCriminalAnalysis.uploaded ? 'text-[#0F6E45]' : 'text-amber-700'
                }
              >
                {userCriminalAnalysis.uploaded
                  ? 'Adli Sicil Belgesi: Yüklendi'
                  : 'Adli Sicil Belgesi: Yüklenmedi'}
              </strong>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onGoToQuestionnaire}
            className="px-3 py-2 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-700 text-xs font-semibold whitespace-nowrap"
          >
            9 Soruyu Düzenle
          </button>
          {!userCriminalAnalysis.uploaded && (
            <button
              type="button"
              onClick={onGoToCriminalCheck}
              className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold transition-colors whitespace-nowrap"
            >
              Adli Sicil Belgeni Yükle →
            </button>
          )}
        </div>
      </div>

      {/* Üst Başlık ve Akıllı Filtre Çubuğu */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-900">
            Sana Uyumlu Adaylar
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            {visibleMatches.length} aday listeleniyor • Kırmızı çizgilerin ve 9 soru yanıtlarına göre sıralandı
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Uygunlar / Tümü */}
          <div className="inline-flex bg-zinc-200/75 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setHideRedBlocked(true)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                hideRedBlocked ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-600'
              }`}
            >
              Uygunlar ({matches.length - blockedCount})
            </button>
            {blockedCount > 0 && (
              <button
                type="button"
                onClick={() => setHideRedBlocked(false)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  !hideRedBlocked ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-600'
                }`}
              >
                Tümü ({matches.length})
              </button>
            )}
          </div>

          {/* Sadece Adli Sicil Yüklendi Filtresi */}
          <button
            type="button"
            onClick={() => setOnlyCriminalUploaded((prev) => !prev)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
              onlyCriminalUploaded
                ? 'border-[#0F6E45] bg-[#E6F4EC] text-[#0F6E45]'
                : 'border-zinc-300 bg-white text-zinc-700 hover:border-zinc-500'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Sadece Sicili Yüklüler</span>
          </button>

          {/* Şehir Filtresi */}
          <select
            aria-label="Şehir filtresi"
            value={selectedCityFilter}
            onChange={(e) => setSelectedCityFilter(e.target.value)}
            className="px-3 py-2 rounded-xl text-xs font-semibold border border-zinc-300 bg-white text-zinc-700 focus:outline-none focus:border-zinc-900"
          >
            <option value="ALL">Tüm Şehirler</option>
            {availableCities.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>

          {/* Sıralama */}
          <div className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-zinc-300 bg-white text-xs text-zinc-700">
            <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-400" />
            <select
              aria-label="Sıralama"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'score' | 'age')}
              className="bg-transparent font-semibold focus:outline-none cursor-pointer"
            >
              <option value="score">En Yüksek Uyum</option>
              <option value="age">Yaşa Göre</option>
            </select>
          </div>

          {passedOrBlockedCount > 0 && (
            <button
              type="button"
              onClick={() => setPassedIds({})}
              className="px-3 py-2 rounded-xl text-xs font-semibold border border-zinc-300 bg-white text-zinc-700 flex items-center gap-1 hover:bg-zinc-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Geçilenleri Geri Al ({passedOrBlockedCount})</span>
            </button>
          )}
        </div>
      </div>

      {/* Boş Sonuç Durumu */}
      {visibleMatches.length === 0 ? (
        <div className="bg-white rounded-[28px] border border-zinc-200 p-10 text-center space-y-3">
          <p className="text-base font-bold text-zinc-900">
            Seçtiğin filtrelere uyan aday bulunamadı.
          </p>
          <p className="text-xs sm:text-sm text-zinc-500 max-w-md mx-auto">
            Şehir filtresini, "Sadece Sicili Yüklüler" seçimini veya kırmızı çizgi tercihlerini esneterek diğer adayları görebilirsin.
          </p>
          <button
            type="button"
            onClick={resetAllFilters}
            className="px-5 py-2.5 rounded-xl bg-[#0F6E45] hover:bg-[#0b5736] text-white text-xs font-bold transition-colors"
          >
            Tüm Filtreleri Sıfırla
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

            const reqState = contactRequests[candidate.id] || 'none';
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

            const safeWaUrl = candidate.whatsappNumber
              ? buildSafeContactUrl('whatsapp', candidate.whatsappNumber)
              : '';
            const safeIgUrl = candidate.instagramHandle
              ? buildSafeContactUrl('instagram', candidate.instagramHandle)
              : '';
            const safeEmailUrl = candidate.emailAddress
              ? buildSafeContactUrl('email', candidate.emailAddress)
              : '';

            return (
              <article
                key={candidate.id}
                className="bg-white rounded-[28px] border border-zinc-200/90 p-6 sm:p-7 shadow-sm flex flex-col justify-between transition-all hover:shadow-md"
              >
                <div>
                  {/* Üst Satır: Sol (İsim & Bilgiler) | Sağ (%91 & Çok yüksek uyum) */}
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-2xl sm:text-[26px] font-bold text-zinc-900 leading-tight">
                          {candidate.firstName}
                        </h2>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E6F4EC] text-[#0F6E45] text-[10px] font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>SMS & Kamera Onaylı</span>
                        </span>
                      </div>
                      <p className="text-sm sm:text-[15px] text-zinc-600 leading-snug mt-1">
                        {candidate.age} yaş · {candidate.heightCm} cm · {candidate.bodyType} ·{' '}
                        {candidate.city} (Aslen {candidate.hometown}) · {candidate.profession}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`text-3xl sm:text-[34px] font-bold leading-none block ${
                          isBlockedByRedFilter
                            ? 'text-[#B90E0A]'
                            : overallScore >= 78
                            ? 'text-[#0F6E45]'
                            : 'text-amber-700'
                        }`}
                      >
                        %{overallScore}
                      </span>
                      <span className="text-xs sm:text-sm font-bold text-zinc-800 block mt-1">
                        {verdictBadge}
                      </span>
                      <span className="text-[11px] sm:text-xs text-zinc-500 block">
                        {topPercentileLabel}
                      </span>
                    </div>
                  </div>

                  {/* Kırmızı Çizgi Uyarısı (Tümü modunda gösterilir) */}
                  {isBlockedByRedFilter && blockedReasons.length > 0 && (
                    <div className="mt-3 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900">
                      <strong className="text-[#B90E0A] block mb-0.5">
                        Kırmızı Çizgi Uyuşmazlığı:
                      </strong>
                      {blockedReasons[0]}
                    </div>
                  )}

                  {/* Gri Kişisel Özellik Etiketleri */}
                  <div className="flex flex-wrap gap-1.5 mt-4">
                    {candidate.characterTraits.map((trait) => (
                      <span
                        key={trait}
                        className="px-3 py-1 rounded-full bg-zinc-100 text-zinc-700 text-xs font-medium"
                      >
                        {trait}
                      </span>
                    ))}
                  </div>

                  {/* Ortak İlgi Alanları */}
                  <div className="mt-5">
                    <h3 className="text-xs font-bold text-zinc-800 mb-2">
                      Ortak ilgi alanlarınız ({commonInterests.length})
                    </h3>
                    {commonInterests.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {commonInterests.map((interest) => (
                          <span
                            key={interest}
                            className="px-3 py-1 rounded-full bg-[#E6F4EC] text-[#0F6E45] text-xs font-semibold"
                          >
                            {interest}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-zinc-500">
                        Henüz birebir örtüşen ilgi alanı yok; adayın hobileri:{' '}
                        {candidate.interests.slice(0, 3).join(', ')}.
                      </p>
                    )}
                  </div>

                  {/* Uyumlu & Farklı Konular */}
                  {matchedTopicsWithStar.length > 0 && (
                    <div className="mt-4 text-xs sm:text-[13px] leading-relaxed text-zinc-700">
                      <strong className="text-[#0F6E45] font-bold">
                        Uyumlu olduğunuz konular:{' '}
                      </strong>
                      <span>{matchedTopicsWithStar.join(', ')}</span>
                    </div>
                  )}

                  {differingTopicsWithStar.length > 0 && (
                    <div className="mt-2.5 text-xs sm:text-[13px] leading-relaxed text-zinc-700">
                      <strong className="text-[#9A5B13] font-bold">
                        Farklı olduğunuz konular:{' '}
                      </strong>
                      <span>{differingTopicsWithStar.join(', ')}</span>
                    </div>
                  )}

                  {/* Açılır Detaylı Uyum Analizi (Kategori Barları) */}
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDetailIds((prev) => ({
                          ...prev,
                          [candidate.id]: !prev[candidate.id],
                        }))
                      }
                      className="text-xs font-bold text-zinc-700 hover:text-zinc-900 inline-flex items-center gap-1"
                    >
                      <span>
                        {isDetailExpanded
                          ? 'Detaylı Uyum Grafiğini Gizle'
                          : 'Detaylı Uyum Grafiğini Gör'}
                      </span>
                      {isDetailExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {isDetailExpanded && (
                      <div className="mt-3 p-3.5 rounded-2xl bg-[#FAF8F5] border border-zinc-200/80 space-y-2.5 animate-section-enter">
                        {categoryScores.map((cat) => (
                          <div key={cat.category} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-700">
                              <span>{cat.label}</span>
                              <span
                                className={
                                  cat.score >= 75
                                    ? 'text-[#0F6E45]'
                                    : cat.score >= 55
                                    ? 'text-amber-700'
                                    : 'text-[#B90E0A]'
                                }
                              >
                                %{cat.score}
                              </span>
                            </div>
                            <div className="w-full h-1.5 bg-zinc-200 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  cat.score >= 75
                                    ? 'bg-[#0F6E45]'
                                    : cat.score >= 55
                                    ? 'bg-amber-500'
                                    : 'bg-[#B90E0A]'
                                }`}
                                style={{ width: `${cat.score}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Adli Sicil Durumu: "Yüklendi" (Ücretli Detay Kilidi) veya "Yüklenmedi" */}
                  <div className="mt-4 p-3.5 rounded-2xl bg-[#FAF8F5] border border-zinc-200/90 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {isCriminalUploaded ? (
                        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F6E45]">
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span>Adli Sicil Belgesi: Yüklendi</span>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800">
                          <FileWarning className="w-4 h-4 shrink-0" />
                          <span>Adli Sicil Belgesi: Yüklenmedi</span>
                        </div>
                      )}

                      {isCriminalUploaded && !isCriminalReportUnlocked && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingPayModalCandidate({
                              id: candidate.id,
                              name: candidate.firstName,
                            })
                          }
                          className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-[11px] font-bold flex items-center gap-1.5 transition-colors"
                        >
                          <Lock className="w-3 h-3" />
                          <span>Belge Detayını Gör (₺49,90)</span>
                        </button>
                      )}

                      {isCriminalUploaded && isCriminalReportUnlocked && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F6E45]">
                          <Eye className="w-3.5 h-3.5" />
                          <span>Detay Açıldı</span>
                        </span>
                      )}
                    </div>

                    {isCriminalUploaded && isCriminalReportUnlocked && (
                      <div className="pt-2 border-t border-zinc-200 text-xs animate-section-enter">
                        {candidate.criminalRecord.clean ? (
                          <p className="text-[#0F6E45] font-medium">
                            e-Devlet Barkod Doğrulaması (
                            {candidate.criminalRecord.barcodeMasked || 'e-Devlet Onaylı'}): Adli sicil ve arşiv kaydı yoktur.
                          </p>
                        ) : (
                          <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-950">
                            <div className="flex items-center gap-1.5 font-bold text-[#B90E0A]">
                              <ShieldAlert className="w-4 h-4 shrink-0" />
                              <span>DİKKAT: Adli Sicil Kaydı Mevcuttur</span>
                            </div>
                            <p className="text-[11px] text-red-900 mt-0.5">
                              {candidate.criminalRecord.recordSummary}
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <p className="mt-2.5 text-[11px] text-zinc-400">
                    Uyum puanı {evaluatedTopicsCount} gerçek kriter üzerinden hesaplandı.
                  </p>
                </div>

                {/* Alt Butonlar: İlgileniyorum | Geç | Engelle */}
                <div className="mt-5 pt-4 border-t border-zinc-100">
                  {reqState === 'none' && (
                    <div className="space-y-3">
                      {isCriminalReportUnlocked && candidateHasRecord && (
                        <label className="flex items-start gap-2 p-2.5 rounded-xl bg-red-50 border border-red-200 cursor-pointer text-xs text-red-950">
                          <input
                            type="checkbox"
                            checked={isCandidateRecordAccepted}
                            onChange={(e) =>
                              setAcceptedCandidateRecords((prev) => ({
                                ...prev,
                                [candidate.id]: e.target.checked,
                              }))
                            }
                            className="mt-0.5 w-4 h-4 accent-[#B90E0A] shrink-0"
                          />
                          <span>
                            Adli sicil kaydını gördüm ve kabul ederek iletişime geçmek istiyorum.
                          </span>
                        </label>
                      )}

                      <div className="grid grid-cols-12 gap-2.5">
                        <button
                          type="button"
                          disabled={
                            isCriminalReportUnlocked &&
                            candidateHasRecord &&
                            !isCandidateRecordAccepted
                          }
                          onClick={() => handleRequestContact(candidate.id)}
                          className={`col-span-6 py-3 px-4 rounded-xl text-sm font-bold transition-all ${
                            isCriminalReportUnlocked &&
                            candidateHasRecord &&
                            !isCandidateRecordAccepted
                              ? 'bg-zinc-200 text-zinc-400 cursor-not-allowed'
                              : 'bg-[#0F6E45] hover:bg-[#0b5736] text-white'
                          }`}
                        >
                          İlgileniyorum
                        </button>

                        <button
                          type="button"
                          onClick={() => handlePassCandidate(candidate.id, 'passed')}
                          className="col-span-3 py-3 px-3 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-800 text-sm font-semibold"
                        >
                          Geç
                        </button>

                        <button
                          type="button"
                          onClick={() => handlePassCandidate(candidate.id, 'blocked')}
                          className="col-span-3 py-3 px-3 rounded-xl border border-zinc-300 bg-white hover:bg-red-50 hover:text-[#B90E0A] text-zinc-800 text-sm font-semibold"
                        >
                          Engelle
                        </button>
                      </div>
                    </div>
                  )}

                  {reqState === 'requested' && (
                    <div className="space-y-2.5 animate-section-enter">
                      <div className="p-3 rounded-xl bg-[#FAF8F5] border border-zinc-200 text-xs text-zinc-700">
                        <strong>Tanışma İsteği Gönderildi:</strong> {candidate.firstName} de onayladığında seçtiği iletişim kanalı açılacak.
                      </div>

                      <button
                        type="button"
                        onClick={() => handleConfirmMutualDemo(candidate.id)}
                        className="w-full py-2.5 px-4 rounded-xl border border-[#0F6E45] bg-[#E6F4EC] text-[#0F6E45] text-xs font-bold hover:bg-emerald-100 transition-colors"
                      >
                        Karşılıklı Onay Önizlemesini Aç →
                      </button>
                    </div>
                  )}

                  {reqState === 'mutual_unlocked' && (
                    <div className="p-4 rounded-2xl bg-[#0F6E45] text-white space-y-3 animate-section-enter">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-100">
                        <span className="flex items-center gap-1.5">
                          <Unlock className="w-3.5 h-3.5" />
                          Karşılıklı Eşleşme Onaylandı
                        </span>
                        <span>İletişim Kanalı Açık</span>
                      </div>

                      {/* Tek Tıkla Kopyalanabilir İlk Mesaj Önerisi */}
                      <div className="p-2.5 rounded-xl bg-black/20 text-[11px] text-emerald-50 flex items-start justify-between gap-2">
                        <span className="leading-relaxed italic">{firstMessageIdea}</span>
                        <button
                          type="button"
                          onClick={() => handleCopyIcebreaker(candidate.id, firstMessageIdea)}
                          title="İlk mesaj önerisini kopyala"
                          className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white shrink-0"
                        >
                          {copiedId === candidate.id ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        {candidate.preferredContactPlatform === 'whatsapp' &&
                          candidate.whatsappNumber && (
                            <a
                              href={safeWaUrl || '#'}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full py-2.5 px-3 rounded-xl bg-white text-[#0F6E45] text-xs font-bold flex items-center justify-between gap-2"
                            >
                              <span className="flex items-center gap-2 truncate">
                                <Phone className="w-3.5 h-3.5 shrink-0" />
                                <span>Telefon / WhatsApp: {candidate.whatsappNumber}</span>
                              </span>
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            </a>
                          )}

                        {candidate.preferredContactPlatform === 'instagram' &&
                          candidate.instagramHandle && (
                            <a
                              href={safeIgUrl || '#'}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full py-2.5 px-3 rounded-xl bg-white text-zinc-900 text-xs font-bold flex items-center justify-between gap-2"
                            >
                              <span className="flex items-center gap-2 truncate">
                                <Instagram className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                  Instagram: @{candidate.instagramHandle.replace(/^@/, '')}
                                </span>
                              </span>
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            </a>
                          )}

                        {candidate.preferredContactPlatform === 'email' &&
                          candidate.emailAddress && (
                            <a
                              href={safeEmailUrl || '#'}
                              className="w-full py-2.5 px-3 rounded-xl bg-white text-[#0F6E45] text-xs font-bold flex items-center justify-between gap-2"
                            >
                              <span className="flex items-center gap-2 truncate">
                                <Mail className="w-3.5 h-3.5 shrink-0" />
                                <span>E-posta: {candidate.emailAddress}</span>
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

      {/* Ücretli Adli Sicil Detay Kilidi Onay Modalı */}
      {pendingPayModalCandidate && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-sm flex items-center justify-center p-4 animate-section-enter"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-[28px] border border-zinc-200 p-6 max-w-md w-full shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F6E45]">
                  ADLİ SİCİL DETAY GÖRÜNTÜLEME
                </span>
                <h3 className="text-lg font-bold text-zinc-900 mt-0.5">
                  {pendingPayModalCandidate.name} — e-Devlet Doğrulama Detayı
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingPayModalCandidate(null)}
                className="p-1.5 rounded-xl border border-zinc-200 text-zinc-500 hover:text-zinc-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-600 leading-relaxed">
              Bu aday sisteme resmi e-Devlet Adli Sicil belgesini yüklemiştir. Belgenin maskeli barkod doğrulama sonucunu görüntülemek <strong>₺49,90</strong> tek seferlik ücrete tabidir.
            </p>

            <div className="flex items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPendingPayModalCandidate(null)}
                className="px-4 py-3 rounded-xl border border-zinc-300 text-zinc-700 text-xs font-semibold"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={handleConfirmPaidUnlock}
                className="flex-1 py-3 px-4 rounded-xl bg-[#0F6E45] hover:bg-[#0b5736] text-white text-xs font-bold transition-colors"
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
