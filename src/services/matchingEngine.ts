import {
  CandidateProfile,
  CategoryScoreBreakdown,
  MatchAnalysisResult,
  MatchTier,
  QuestionCategory,
  UserAnswer,
  UserSelfProfile,
} from '../types/domain';
import { CATEGORY_LABELS, QUESTIONS } from '../data/questionsData';

function getOptionGroupTag(questionId: string, optionId: string): string | undefined {
  const q = QUESTIONS.find((item) => item.id === questionId);
  const opt = q?.options.find((o) => o.id === optionId);
  return opt?.groupTag;
}

function getOptionLabel(questionId: string, optionId: string, customText?: string): string {
  if (optionId === 'other_custom') {
    return customText?.trim() ? `Diğer (${customText.trim()})` : 'Diğer';
  }
  if (optionId === 'prefer_not_to_say') {
    return 'Bahsetmek İstemiyorum';
  }
  const q = QUESTIONS.find((item) => item.id === questionId);
  for (const opt of q?.options || []) {
    if (opt.id === optionId) return opt.label;
  }
  for (const f of q?.followUps || []) {
    for (const opt of f.options) {
      if (opt.id === optionId) return opt.label;
    }
  }
  return optionId;
}

const QUESTION_TOPIC_MAP: Record<string, { main: string; subTopics: string[] }> = {
  q_inanc: {
    main: 'Dini çizgi ★',
    subTopics: ['Dini yaşantı', 'Manevi uyum', 'Bayram & aile ritmi'],
  },
  q_cemaat_mezhep_ret: {
    main: 'Mezhep & topluluk ★',
    subTopics: ['Topluluk mesafesi ★', 'Aile sınırları'],
  },
  q_siyasi_gorus: {
    main: 'Siyasi görüş ★',
    subTopics: ['Toplumsal bakış', 'Dünya görüşü'],
  },
  q_meslek: {
    main: 'Para yönetimi ★',
    subTopics: ['Çalışma hayatı', 'Gelecek ve yerleşim'],
  },
  q_takim: {
    main: 'Yaşam temposu',
    subTopics: ['Sosyal heyecan', 'Ortak aktivite'],
  },
  q_spor: {
    main: 'Düzen ve sorumluluk',
    subTopics: ['Hafta sonu ritmi', 'Tatil ve dinlenme'],
  },
  q_alkol_sosyal: {
    main: 'Sosyal ortam sınırları ★',
    subTopics: ['Sosyal hayat', 'Alışkanlık uyumu'],
  },
  q_giyim: {
    main: 'Giyim ayrıntıları',
    subTopics: ['Estetik ve bakım', 'Dış görünüm uyumu'],
  },
  q_kiskanclik_sinirlar: {
    main: 'Güven ve özel alan ★',
    subTopics: ['Sosyal medya sınırları', 'İletişim tarzı'],
  },
};

export function analyzeCompatibility(
  userAnswers: Record<string, UserAnswer>,
  candidate: CandidateProfile,
  userProfile?: UserSelfProfile
): MatchAnalysisResult {
  const categoryScoresMap: Record<QuestionCategory, { points: number; maxPoints: number }> = {
    inanc_cemaat: { points: 0, maxPoints: 0 },
    siyaset_dunya_gorusu: { points: 0, maxPoints: 0 },
    meslek_yasam: { points: 0, maxPoints: 0 },
    takim_spor_hobi: { points: 0, maxPoints: 0 },
    sosyal_aliskanlik: { points: 0, maxPoints: 0 },
    iliski_sinirlari: { points: 0, maxPoints: 0 },
  };

  const sharedStrengths: string[] = [];
  const talkingPoints: string[] = [];
  const blockedReasons: string[] = [];
  const matchedSet = new Set<string>();
  const differingSet = new Set<string>();
  let evaluatedCriteriaCount = 0;

  const userTraitIds = new Set<string>();
  const userRedExcludedIds = new Set<string>();

  for (const ans of Object.values(userAnswers)) {
    if (
      ans.selectedOptionId &&
      ans.selectedOptionId !== 'prefer_not_to_say' &&
      ans.selectedOptionId !== 'other_custom'
    ) {
      userTraitIds.add(ans.selectedOptionId);
    }
    if (
      ans.questionId === 'q_siyasi_gorus' &&
      ans.selectedOptionId === 'prefer_not_to_say'
    ) {
      userTraitIds.add('siy_belirtmeyen');
    }
    for (const [fKey, subId] of Object.entries(ans.followUpSingleAnswers || {})) {
      if (
        !fKey.startsWith('red_') &&
        subId &&
        subId !== 'prefer_not_to_say' &&
        subId !== 'other_custom' &&
        subId !== 'no_restriction'
      ) {
        userTraitIds.add(subId);
      }
    }
    for (const redId of ans.excludedRedIds || []) {
      userRedExcludedIds.add(redId);
    }
  }

  // Adayın siyasi görüşte "Bahsetmek İstemiyorum" seçmiş olması durumunda 'siy_belirtmeyen' kontrolü
  const effectiveCandTraitIds = new Set(candidate.allTraitIds);
  if (candidate.preferNotToSayTopics?.includes('q_siyasi_gorus')) {
    effectiveCandTraitIds.add('siy_belirtmeyen');
  }

  // 1. Kırmızı Kutucuk (Kesinlikle Birlikte Olmam) Kontrolü
  evaluatedCriteriaCount += userRedExcludedIds.size + candidate.excludedTraitIds.length;

  if (
    userRedExcludedIds.has('cem_hepsi') &&
    Array.from(effectiveCandTraitIds).some(
      (id) => id.startsWith('cem_') && id !== 'cem_bagimsiz'
    )
  ) {
    blockedReasons.push(
      `Topluluk Kırmızı Çizginiz: Aday "${candidate.tags.cemaat || 'seçtiğiniz bir topluluk'}" yapısına yakın.`
    );
  }

  for (const candTrait of effectiveCandTraitIds) {
    if (userRedExcludedIds.has(candTrait)) {
      let labelFound = candTrait;
      for (const q of QUESTIONS) {
        for (const f of q.followUps) {
          const found = f.options.find((o) => o.id === candTrait);
          if (found) labelFound = found.label;
        }
      }
      blockedReasons.push(
        `Kırmızı Kutucuk Filtreniz: "${labelFound}" seçeneğini kesinlikle istemediğinizi belirttiniz.`
      );
    }
  }

  if (
    candidate.excludedTraitIds.includes('cem_hepsi') &&
    Array.from(userTraitIds).some(
      (id) => id.startsWith('cem_') && id !== 'cem_bagimsiz'
    )
  ) {
    blockedReasons.push('Karşı tarafın kırmızı çizgi filtresiyle uyuşmazlık tespit edildi.');
  }

  for (const candRed of candidate.excludedTraitIds) {
    if (userTraitIds.has(candRed)) {
      blockedReasons.push('Karşı tarafın kırmızı çizgi filtresiyle uyuşmazlık tespit edildi.');
      break;
    }
  }

  // 2. Soru Bazlı + Alt Soru Bazlı Hassas Uyum Hesaplama
  for (const q of QUESTIONS) {
    const ans = userAnswers[q.id];
    const catBucket = categoryScoresMap[q.category];
    catBucket.maxPoints += 100;
    evaluatedCriteriaCount += 2;
    const topicBundle = QUESTION_TOPIC_MAP[q.id];

    if (!ans || !ans.selectedOptionId) {
      catBucket.points += 72;
      continue;
    }

    if (ans.selectedOptionId === 'prefer_not_to_say') {
      catBucket.points += 78;
      if (topicBundle) matchedSet.add(topicBundle.main);
      continue;
    }

    const userOptLabel = getOptionLabel(q.id, ans.selectedOptionId, ans.customOtherText);

    if (candidate.allTraitIds.includes(ans.selectedOptionId)) {
      catBucket.points += 100;
      sharedStrengths.push(`${q.categoryLabel}: İkiniz de "${userOptLabel}" çizgisindesiniz.`);
      if (topicBundle) {
        matchedSet.add(topicBundle.main);
        topicBundle.subTopics.forEach((t) => matchedSet.add(t));
      }
    } else {
      const userGroup = getOptionGroupTag(q.id, ans.selectedOptionId);
      const candMatchingOption = q.options.find((o) => candidate.allTraitIds.includes(o.id));
      const candGroup = candMatchingOption?.groupTag;

      if (userGroup && candGroup && userGroup === candGroup) {
        catBucket.points += 88;
        sharedStrengths.push(`${q.categoryLabel} konusunda hayata bakışınız birbirine çok yakın.`);
        if (topicBundle) {
          matchedSet.add(topicBundle.main);
          topicBundle.subTopics.forEach((t) => matchedSet.add(t));
        }
      } else if (
        (userGroup === 'dengeli' &&
          (candGroup === 'muhafazakar' || candGroup === 'sekuler' || candGroup === 'ataturkcu')) ||
        (candGroup === 'dengeli' &&
          (userGroup === 'muhafazakar' || userGroup === 'sekuler' || userGroup === 'ataturkcu')) ||
        (userGroup === 'islam_muhafazakar' && candGroup === 'islam_geleneksel') ||
        (userGroup === 'islam_geleneksel' && candGroup === 'islam_muhafazakar')
      ) {
        catBucket.points += 76;
        if (topicBundle) {
          matchedSet.add(topicBundle.main);
          if (topicBundle.subTopics[0]) matchedSet.add(topicBundle.subTopics[0]);
          if (topicBundle.subTopics[1]) differingSet.add(topicBundle.subTopics[1]);
        }
        if (candMatchingOption) {
          talkingPoints.push(
            `${q.categoryLabel}: Sen "${userOptLabel}" derken aday "${candMatchingOption.label}" diyor.`
          );
        }
      } else if (q.category === 'takim_spor_hobi' || q.category === 'meslek_yasam') {
        catBucket.points += 82;
        if (topicBundle) {
          matchedSet.add(topicBundle.main);
          if (topicBundle.subTopics[0]) matchedSet.add(topicBundle.subTopics[0]);
        }
      } else {
        catBucket.points += 34;
        if (topicBundle) {
          differingSet.add(topicBundle.main);
          if (topicBundle.subTopics[0]) differingSet.add(topicBundle.subTopics[0]);
        }
        if (candMatchingOption) {
          talkingPoints.push(
            `${q.categoryLabel}: Sen "${userOptLabel}" seçtin, aday ise "${candMatchingOption.label}" görüşünde.`
          );
        }
      }
    }

    // Alt soru (Follow-Up) puanlaması (Mezhep, Cemaat, Maddi Yaklaşım, Giyim Beklentisi, Hafta Sonu)
    const followUpEntries = Object.entries(ans.followUpSingleAnswers || {});
    for (const [fKey, subSelectedId] of followUpEntries) {
      if (
        fKey.startsWith('red_') ||
        !subSelectedId ||
        subSelectedId === 'prefer_not_to_say' ||
        subSelectedId === 'other_custom' ||
        subSelectedId === 'no_restriction'
      ) {
        continue;
      }
      catBucket.maxPoints += 35;
      evaluatedCriteriaCount += 1;
      if (candidate.allTraitIds.includes(subSelectedId)) {
        catBucket.points += 35;
      } else if (subSelectedId === 'mezhep_ayrim_yok' || subSelectedId === 'sek_farketmez') {
        catBucket.points += 30;
      } else {
        catBucket.points += 14;
      }
    }
  }

  // Ortak ilgi alanlarını dürüst ve doğru hesapla
  const userInterests = userProfile?.interests || [];
  const commonInterests = candidate.interests.filter((item) => userInterests.includes(item));
  evaluatedCriteriaCount += candidate.interests.length;

  // Şehir & Memleket yakınlığı bonusu
  let locationBonus = 0;
  if (userProfile?.city && candidate.city === userProfile.city) {
    locationBonus += 2;
    matchedSet.add('Aynı şehirde yaşam');
  }
  if (userProfile?.hometown && candidate.hometown === userProfile.hometown) {
    locationBonus += 1.5;
    matchedSet.add('Ortak memleket kültürü');
  }

  // Çakışan konuları temizle (bir konu hem uyumlu hem farklı listede olmasın)
  for (const diffItem of differingSet) {
    matchedSet.delete(diffItem);
  }

  const matchedTopicsWithStar = Array.from(matchedSet);
  const differingTopicsWithStar = Array.from(differingSet);

  const categoryScores: CategoryScoreBreakdown[] = (
    Object.keys(categoryScoresMap) as QuestionCategory[]
  ).map((cat) => {
    const b = categoryScoresMap[cat];
    const score = b.maxPoints > 0 ? Math.round((b.points / b.maxPoints) * 100) : 75;
    return {
      category: cat,
      label: CATEGORY_LABELS[cat],
      score,
    };
  });

  const weights: Record<QuestionCategory, number> = {
    inanc_cemaat: 1.55,
    siyaset_dunya_gorusu: 1.4,
    sosyal_aliskanlik: 1.35,
    iliski_sinirlari: 1.3,
    meslek_yasam: 1.0,
    takim_spor_hobi: 0.9,
  };

  let weightedTotal = 0;
  let weightSum = 0;
  for (const item of categoryScores) {
    const w = weights[item.category] || 1;
    weightedTotal += item.score * w;
    weightSum += w;
  }

  let rawOverall = (weightSum > 0 ? weightedTotal / weightSum : 75) + locationBonus;
  if (commonInterests.length >= 3) {
    rawOverall += 2;
  }

  const isBlockedByRedFilter = blockedReasons.length > 0;
  if (isBlockedByRedFilter) {
    rawOverall = Math.min(rawOverall - 32, 40);
  }

  const overallScore = Math.max(18, Math.min(97, Math.round(rawOverall)));

  let tier: MatchTier;
  let verdictBadge: string;
  let topPercentileLabel: string;
  let verdictHeadline: string;
  let verdictAdvice: string;

  if (overallScore >= 88) {
    tier = 'yuksek_uyum';
    verdictBadge = 'Çok yüksek uyum';
    topPercentileLabel = 'adaylarınız arasında ilk %2';
    verdictHeadline = `Yüzde ${overallScore} uyumlu: Temel değerleriniz neredeyse birebir örtüşüyor.`;
    verdictAdvice =
      'İnanç, siyasi duruş, sosyal ortam sınırları ve ilişki beklentileriniz son derece uyumlu.';
  } else if (overallScore >= 78) {
    tier = 'ciddi_uyum';
    verdictBadge = 'Yüksek uyum';
    topPercentileLabel = 'adaylarınız arasında ilk %5';
    verdictHeadline = `Yüzde ${overallScore} uyumlu: Çok sağlam ve dengeli bir tanışma potansiyeli var.`;
    verdictAdvice =
      'Ana çizgileriniz güçlü biçimde uyuşuyor. Ufak alışkanlık farkları sohbetinize zenginlik katacaktır.';
  } else if (overallScore >= 60) {
    tier = 'sans_denenebilir';
    verdictBadge = 'Dengeli uyum';
    topPercentileLabel = 'adaylarınız arasında ilk %15';
    verdictHeadline = `Yüzde ${overallScore} uyumlu: Bir kahve içip tanışmaya değer ortak noktalarınız var.`;
    verdictAdvice =
      'Birçok konuda ortak zemin var ancak farklı olduğunuz başlıkları baştan konuşmak faydalı olur.';
  } else {
    tier = 'dusuk_uyum';
    verdictBadge = 'Düşük uyum';
    topPercentileLabel = isBlockedByRedFilter ? 'kırmızı çizgi uyuşmazlığı' : 'düşük kriter uyumu';
    verdictHeadline = `Yüzde ${overallScore} uyumlu: Seçtiğiniz kırmızı kutucuklarda veya temel görüşlerde zıtlık var.`;
    verdictAdvice =
      'Kesinlikle istemediğinizi belirttiğiniz kriterlerden en az biri bu adayda mevcut veya yaşam tarzlarınız uzak.';
  }

  const firstMessageIdea = `"Selam ${candidate.firstName}! BuDevir'de uyum oranımız %${overallScore} çıkmış.${
    commonInterests[0]
      ? ` Özellikle "${commonInterests[0]}" ortak ilgimizi görünce selam vermek istedim.`
      : ''
  } Nasılsın?"`;

  return {
    candidate,
    overallScore,
    isBlockedByRedFilter,
    blockedReasons,
    tier,
    verdictBadge,
    topPercentileLabel,
    verdictHeadline,
    verdictAdvice,
    firstMessageIdea,
    commonInterests,
    matchedTopicsWithStar,
    differingTopicsWithStar,
    evaluatedTopicsCount: Math.max(18, evaluatedCriteriaCount),
    categoryScores,
    sharedStrengths: sharedStrengths.slice(0, 4),
    talkingPoints: talkingPoints.slice(0, 3),
  };
}
