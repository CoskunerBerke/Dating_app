import type {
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

function isCompatibleGroupPair(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  if (a === 'dengeli' || b === 'dengeli') return true;
  if ((a === 'sekuler' && b === 'ozgur') || (a === 'ozgur' && b === 'sekuler')) return true;
  if (
    (a === 'geleneksel' && b === 'muhafazakar') ||
    (a === 'muhafazakar' && b === 'geleneksel')
  ) {
    return true;
  }
  if (
    (a === 'acik_iletisim' && b === 'sakin_iletisim') ||
    (a === 'sakin_iletisim' && b === 'acik_iletisim')
  ) {
    return true;
  }
  return false;
}

const NEUTRAL_FOLLOWUP_IDS = new Set([
  'aile_net_degil',
  'tempo_esnek',
  'msg_dengeli',
  'kb_karismam',
  'kb_dengeli',
  'dg_saygi_yeter',
  'dg_farketmez',
]);

const QUESTION_TOPIC_MAP: Record<string, { main: string; subTopics: string[] }> = {
  q_iliski_amaci: {
    main: 'İlişki beklentisi ★',
    subTopics: ['Gelecek planı'],
  },
  q_haftasonu_enerji: {
    main: 'Hafta sonu ritmi',
    subTopics: ['Birlikte vakit geçirme'],
  },
  q_iletisim_tarzi: {
    main: 'İletişim dili ★',
    subTopics: ['Sorun çözme tarzı'],
  },
  q_aliskanliklar: {
    main: 'Sosyal ortam & alışkanlıklar ★',
    subTopics: ['Akşam & eğlence ritmi'],
  },
  q_kariyer_paylasim: {
    main: 'Ortak düzen & paylaşım',
    subTopics: ['Maddi yaklaşım'],
  },
  q_hobi_kultur: {
    main: 'Hobiler & ortak keyifler',
    subTopics: [],
  },
  q_iliski_sinirlari: {
    main: 'Güven ve özel alan ★',
    subTopics: ['Sosyal medya sınırları', 'Karşılıklı özen'],
  },
  q_giyim_estetik: {
    main: 'Stil & dış görünüş',
    subTopics: ['Estetik ve bakım'],
  },
  q_yasam_dunya: {
    main: 'Yaşam tarzı & dünya görüşü ★',
    subTopics: ['Hayata bakış'],
  },
};

const HOBBY_OPTION_SUBTOPICS: Record<string, string> = {
  hobi_fitness: 'Spor & aktif yaşam',
  hobi_takim_spor: 'Spor & aktif yaşam',
  hobi_seyahat: 'Gezi & keşif',
  hobi_sanat: 'Kültür & sanat',
  hobi_doga: 'Doğa & açık hava',
  hobi_mutfak: 'Mutfak & gastronomi',
  hobi_teknoloji: 'Teknoloji & oyun',
  hobi_sakin: 'Evde dinginlik & sohbet',
};

const FOLLOWUP_TOPIC_LABELS: Record<string, string> = {
  f_aile_cocuk: 'Aile yaklaşımı',
  f_sosyal_tempo: 'Sosyal enerji',
  f_mesajlasma_sikligi: 'Haberleşme dengesi',
  f_sigara_durumu: 'Alışkanlık uyumu',
  f_sehir_yasam: 'Şehir ve gelecek düzeni',
  f_evcil_hayvan: 'Evcil hayvan yaklaşımı',
  f_karsi_giyim_beklentisi: 'Tarz uyumu',
  f_dunya_gorusu: 'Temel değerler',
};

export function analyzeCompatibility(
  userAnswers: Record<string, UserAnswer>,
  candidate: CandidateProfile,
  userProfile?: UserSelfProfile
): MatchAnalysisResult {
  const categoryScoresMap: Record<QuestionCategory, { points: number; maxPoints: number }> = {
    iliski_beklenti: { points: 0, maxPoints: 0 },
    sosyal_ritim: { points: 0, maxPoints: 0 },
    iletisim_uyum: { points: 0, maxPoints: 0 },
    aliskanlik_ortam: { points: 0, maxPoints: 0 },
    kariyer_duzen: { points: 0, maxPoints: 0 },
    yasam_dunya: { points: 0, maxPoints: 0 },
  };

  const sharedStrengths: string[] = [];
  const talkingPoints: string[] = [];
  const blockedReasons: string[] = [];
  const matchedSet = new Set<string>();
  const differingSet = new Set<string>();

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

  const effectiveCandTraitIds = new Set(candidate.allTraitIds);

  // 1. Kırmızı Kutucuk (Kesinlikle Birlikte Olmam) Kontrolü
  if (
    userRedExcludedIds.has('alk_sosyal') &&
    effectiveCandTraitIds.has('alk_gece_hayati') &&
    !userRedExcludedIds.has('alk_gece_hayati')
  ) {
    blockedReasons.push(
      'Kırmızı Kutucuk Filtreniz: "Alkol kullanması" seçeneğini kesinlikle istemediğinizi belirttiniz.'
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

  const blockedByCandidate =
    (candidate.excludedTraitIds.includes('alk_sosyal') &&
      userTraitIds.has('alk_gece_hayati')) ||
    candidate.excludedTraitIds.some((candRed) => userTraitIds.has(candRed));

  if (blockedByCandidate) {
    blockedReasons.push('Karşı tarafın kırmızı çizgi filtresiyle uyuşmazlık tespit edildi.');
  }

  const scoreClothingExpectation = (expectationId?: string, partnerStyleId?: string): number => {
    if (
      !expectationId ||
      expectationId === 'prefer_not_to_say' ||
      expectationId === 'other_custom' ||
      !partnerStyleId ||
      partnerStyleId === 'prefer_not_to_say' ||
      partnerStyleId === 'other_custom'
    ) {
      return 22;
    }
    if (expectationId === 'kb_karismam') return 35;
    if (expectationId === 'kb_dengeli') return 32;
    if (expectationId === 'kb_olculu') {
      if (partnerStyleId === 'giy_sade_olculu' || partnerStyleId === 'giy_tesettur') return 35;
      if (partnerStyleId === 'giy_klasik_sik' || partnerStyleId === 'giy_spor_rahat') return 30;
      return 15;
    }
    if (expectationId === 'kb_tesettur') {
      if (partnerStyleId === 'giy_tesettur') return 35;
      if (partnerStyleId === 'giy_sade_olculu') return 24;
      return 12;
    }
    return 22;
  };

  let comparableMainCount = 0;
  let comparableFollowUpCount = 0;

  // 2. Soru Bazlı + Alt Soru Bazlı Dengeli Uyum Hesaplama
  for (const q of QUESTIONS) {
    const ans = userAnswers[q.id];
    const catBucket = categoryScoresMap[q.category];
    catBucket.maxPoints += 100;
    const topicBundle = QUESTION_TOPIC_MAP[q.id];
    const candMatchingOption = q.options.find((o) => candidate.allTraitIds.includes(o.id));
    const candPreferNot = candidate.preferNotToSayTopics?.includes(q.id) ?? false;
    const candCustomOther =
      (candidate.customOtherTopics?.includes(q.id) ?? false) ||
      candidate.allTraitIds.includes(`${q.id}:other_custom`);

    const uOpt = ans?.selectedOptionId || '';
    const cOpt = candPreferNot
      ? 'prefer_not_to_say'
      : candCustomOther
      ? 'other_custom'
      : candMatchingOption?.id || '';

    const uMainNeutral = uOpt === 'prefer_not_to_say' || uOpt === 'other_custom';
    const cMainNeutral = cOpt === 'prefer_not_to_say' || cOpt === 'other_custom';

    if (!uOpt || !cOpt) {
      catBucket.points += 62;
    } else if (uMainNeutral || cMainNeutral) {
      // Açıklanmayan ("Bahsetmek İstemiyorum") veya serbest metin ("Diğer") cevaplar
      // nötr puan alır ancak asla "ortak / uyumlu" veya "farklı" konu olarak gösterilmez.
      catBucket.points += 62;
    } else {
      comparableMainCount += 1;
      if (candidate.allTraitIds.includes(uOpt)) {
        const userOptLabel = getOptionLabel(q.id, uOpt, ans?.customOtherText);
        catBucket.points += 100;
        sharedStrengths.push(`${q.categoryLabel}: İkiniz de "${userOptLabel}" çizgisindesiniz.`);
        if (topicBundle) {
          matchedSet.add(topicBundle.main);
          const optSub = q.id === 'q_hobi_kultur' ? HOBBY_OPTION_SUBTOPICS[uOpt] : undefined;
          if (optSub) {
            matchedSet.add(optSub);
          } else {
            topicBundle.subTopics.forEach((t) => matchedSet.add(t));
          }
        }
      } else {
        const userOptLabel = getOptionLabel(q.id, uOpt, ans?.customOtherText);
        const userGroup = getOptionGroupTag(q.id, uOpt);
        const candGroup = candMatchingOption?.groupTag;

        if (userGroup && candGroup && userGroup === candGroup) {
          catBucket.points += 88;
          sharedStrengths.push(`${q.categoryLabel} konusunda yaklaşımınız birbirine çok yakın.`);
          if (topicBundle) {
            matchedSet.add(topicBundle.main);
            topicBundle.subTopics.forEach((t) => matchedSet.add(t));
          }
        } else if (isCompatibleGroupPair(userGroup, candGroup)) {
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
        } else if (q.id === 'q_hobi_kultur') {
          // Farklı hobi tercihleri çatışma sayılmaz ancak sahte "ortak nokta / aktif yaşam" olarak da etiketlenmez
          catBucket.points += 70;
        } else if (q.category === 'sosyal_ritim' || q.category === 'kariyer_duzen') {
          catBucket.points += 64;
          if (topicBundle) {
            if (topicBundle.subTopics[0]) differingSet.add(topicBundle.subTopics[0]);
          }
          if (candMatchingOption) {
            talkingPoints.push(
              `${q.categoryLabel}: Sen "${userOptLabel}" seçtin, aday ise "${candMatchingOption.label}" diyor.`
            );
          }
        } else {
          catBucket.points += 38;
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
    }

    // Alt soru (Follow-Up) puanlaması ve dürüst alt-konu atfı (yalnızca iki taraf da açıkladığında)
    for (const fBlock of q.followUps) {
      if (fBlock.mode !== 'single_select') continue;
      const subSelectedId =
        uOpt === 'prefer_not_to_say'
          ? undefined
          : ans?.followUpSingleAnswers?.[fBlock.id];
      const candSubPreferNot =
        candPreferNot ||
        (candidate.preferNotToSayTopics?.includes(fBlock.id) ?? false);
      const candSubCustom =
        (candidate.customOtherTopics?.includes(fBlock.id) ?? false) ||
        candidate.allTraitIds.includes(`${fBlock.id}:other_custom`);
      const candSubOpt =
        candSubPreferNot || candSubCustom
          ? undefined
          : fBlock.options.find((o) => candidate.allTraitIds.includes(o.id))?.id;
      const uActive =
        Boolean(subSelectedId) &&
        subSelectedId !== 'prefer_not_to_say' &&
        subSelectedId !== 'other_custom' &&
        subSelectedId !== 'no_restriction';
      const cActive = Boolean(candSubOpt);
      if (!uActive && !cActive) continue;

      catBucket.maxPoints += 35;

      const fuTopicLabel = FOLLOWUP_TOPIC_LABELS[fBlock.id];

      if (fBlock.id === 'f_karsi_giyim_beklentisi') {
        const s1 = scoreClothingExpectation(subSelectedId, cOpt || undefined);
        const s2 = scoreClothingExpectation(candSubOpt, uOpt || undefined);
        const avg = Math.round((s1 + s2) / 2);
        catBucket.points += avg;
        if (uActive && cActive && uOpt && cOpt && !uMainNeutral && !cMainNeutral) {
          comparableFollowUpCount += 1;
          if (fuTopicLabel) {
            if (avg >= 30) matchedSet.add(fuTopicLabel);
            else if (avg <= 22) differingSet.add(fuTopicLabel);
          }
        }
      } else if (!uActive || !cActive) {
        catBucket.points += 22;
      } else {
        comparableFollowUpCount += 1;
        if (candSubOpt === subSelectedId) {
          catBucket.points += 35;
          if (fuTopicLabel) matchedSet.add(fuTopicLabel);
        } else if (
          NEUTRAL_FOLLOWUP_IDS.has(subSelectedId!) ||
          NEUTRAL_FOLLOWUP_IDS.has(candSubOpt!)
        ) {
          catBucket.points += 30;
          if (fuTopicLabel) matchedSet.add(fuTopicLabel);
        } else {
          catBucket.points += 15;
          if (fuTopicLabel) differingSet.add(fuTopicLabel);
        }
      }
    }
  }

  // Ortak ilgi alanlarını dürüst ve doğru hesapla
  const userInterests = userProfile?.interests || [];
  const commonInterests = candidate.interests.filter((item) => userInterests.includes(item));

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
    const score = b.maxPoints > 0 ? Math.round((b.points / b.maxPoints) * 100) : 62;
    return {
      category: cat,
      label: CATEGORY_LABELS[cat],
      score,
    };
  });

  const weights: Record<QuestionCategory, number> = {
    iliski_beklenti: 1.45,
    iletisim_uyum: 1.4,
    yasam_dunya: 1.35,
    aliskanlik_ortam: 1.25,
    sosyal_ritim: 1.05,
    kariyer_duzen: 1.05,
  };

  let weightedTotal = 0;
  let weightSum = 0;
  for (const item of categoryScores) {
    const w = weights[item.category] || 1;
    weightedTotal += item.score * w;
    weightSum += w;
  }

  const isBlockedByRedFilter = blockedReasons.length > 0;
  const hasInsufficientComparableData = comparableMainCount < 2;

  let overallScore = 0;
  let evaluatedTopicsCount = 0;
  let tier: MatchTier;
  let verdictBadge: string;
  let topPercentileLabel: string;
  let verdictHeadline: string;
  let verdictAdvice: string;

  if (hasInsufficientComparableData) {
    overallScore = 0;
    evaluatedTopicsCount = 0;
    tier = 'sans_denenebilir';
    verdictBadge = 'Yeterli ortak yanıt yok';
    topPercentileLabel = 'karşılaştırılabilir yanıt sınırlı';
    verdictHeadline = 'Uyumu yorumlamak için henüz yeterli ortak yanıt yok.';
    verdictAdvice =
      'İki tarafın da paylaştığı soru yanıtları sınırlı olduğu için tanışarak birbirinizi keşfedebilirsiniz.';
  } else {
    const coverageRatio = comparableMainCount / QUESTIONS.length;
    let rawOverall =
      (weightSum > 0 ? weightedTotal / weightSum : 62) +
      locationBonus * coverageRatio;
    if (commonInterests.length >= 3) {
      rawOverall += 2 * coverageRatio;
    }
    if (comparableMainCount < 4) {
      rawOverall = Math.min(rawOverall, 74);
    }
    if (isBlockedByRedFilter) {
      rawOverall = Math.min(rawOverall - 32, 40);
    }

    overallScore = Math.max(18, Math.min(97, Math.round(rawOverall)));
    evaluatedTopicsCount =
      comparableMainCount + comparableFollowUpCount + commonInterests.length;

    if (overallScore >= 88) {
      tier = 'yuksek_uyum';
      verdictBadge = 'Çok yüksek uyum';
      topPercentileLabel = 'çok güçlü ortak zemin';
      verdictHeadline = 'Hayata benzer yerlerden bakıyorsunuz.';
      verdictAdvice =
        'Ortak noktalarınızdan birini seçip sohbeti oradan başlatabilirsiniz.';
    } else if (overallScore >= 78) {
      tier = 'ciddi_uyum';
      verdictBadge = 'Yüksek uyum';
      topPercentileLabel = 'güçlü ortak zemin';
      verdictHeadline = 'Pek çok konuda aynı çizgidesiniz.';
      verdictAdvice =
        'Sizin için önemli bir konunun günlük hayatta nasıl karşılık bulduğunu konuşabilirsiniz.';
    } else if (overallScore >= 60) {
      tier = 'sans_denenebilir';
      verdictBadge = 'Dengeli uyum';
      topPercentileLabel = 'dengeli ortak zemin';
      verdictHeadline = 'Ortak noktalarınız da var, ayrıştığınız yerler de.';
      verdictAdvice =
        'Birbirinizin önceliklerini merak ederek başlayabilirsiniz.';
    } else {
      tier = 'dusuk_uyum';
      verdictBadge = 'Farklı öncelikler';
      topPercentileLabel = 'farklı öncelikler';
      verdictHeadline = 'Bazı konularda farklı düşünüyorsunuz.';
      verdictAdvice =
        'Sizin için vazgeçilmez olan konuları baştan konuşmak iyi olabilir.';
    }
  }

  const firstMessageIdea = hasInsufficientComparableData
    ? `"Selam ${candidate.firstName}! BuDevir'de profilini gördüm.${
        commonInterests[0]
          ? ` Özellikle "${commonInterests[0]}" ortak ilgimiz dikkatimi çekti.`
          : ''
      } Kısaca tanışmak ister misin?"`
    : `"Selam ${candidate.firstName}! BuDevir'de uyum oranımız %${overallScore} çıkmış.${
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
    evaluatedTopicsCount,
    categoryScores,
    sharedStrengths: sharedStrengths.slice(0, 4),
    talkingPoints: talkingPoints.slice(0, 3),
  };
}
