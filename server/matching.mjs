// =============================================================================
// BUDEVİR (budevir.com) — SUNUCU İÇİ SIFIR SIZINTI UYUM, KIRMIZI ÇİZGİ & BEYAZ LİSTE MOTORU
// KVKK m.6 Gizlilik Kuralı:
//   - Diğer üyelerin ham inanç, mezhep, topluluk, siyasi görüş ve kırmızı çizgi ID'leri
//     tarayıcıya (HTTP JSON yanıtına) ASLA gönderilmez!
//   - Tüm puanlama ve çift yönlü kırmızı çizgi elemesi İstanbul sunucusu RAM'inde yapılır;
//     kırmızı çizgiye takılan adaylar HTTP yanıtından tamamen çıkarılır.
// =============================================================================

const QUESTION_META = [
  {
    id: 'q_inanc',
    category: 'inanc_cemaat',
    mainTopic: 'Dini çizgi ★',
    subTopics: ['Dini yaşantı', 'Manevi uyum', 'Bayram & aile ritmi'],
    validOptions: [
      'inanc_islam_pratik',
      'inanc_islam_geleneksel',
      'inanc_islam_kuranci',
      'inanc_deist',
      'inanc_agnostik',
      'inanc_ateist',
      'inanc_hristiyan',
      'inanc_musevi',
      'inanc_tengrici',
      'inanc_spirituel',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {
      inanc_islam_pratik: 'islam_muhafazakar',
      inanc_islam_geleneksel: 'islam_geleneksel',
      inanc_islam_kuranci: 'islam_geleneksel',
      inanc_deist: 'sekuler',
      inanc_agnostik: 'sekuler',
      inanc_ateist: 'sekuler',
      inanc_hristiyan: 'diger_inanc',
      inanc_musevi: 'diger_inanc',
      inanc_tengrici: 'diger_inanc',
      inanc_spirituel: 'sekuler',
    },
  },
  {
    id: 'q_cemaat_mezhep_ret',
    category: 'inanc_cemaat',
    mainTopic: 'Mezhep & topluluk ★',
    subTopics: ['Topluluk mesafesi ★', 'Aile sınırları'],
    validOptions: [
      'cemaat_tamamen_karsi',
      'cemaat_bireysel_saygi',
      'cemaat_olumlu',
      'cemaat_farketmez',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {
      cemaat_tamamen_karsi: 'sekuler',
      cemaat_bireysel_saygi: 'dengeli',
      cemaat_olumlu: 'muhafazakar',
      cemaat_farketmez: 'dengeli',
    },
  },
  {
    id: 'q_siyasi_gorus',
    category: 'siyaset_dunya_gorusu',
    mainTopic: 'Siyasi görüş ★',
    subTopics: ['Toplumsal bakış', 'Dünya görüşü'],
    validOptions: [
      'siy_ataturkcu',
      'siy_muhafazakar',
      'siy_milliyetci',
      'siy_sekuler_milliyetci',
      'siy_sosyal_demokrat',
      'siy_liberteryen',
      'siy_sosyalist',
      'siy_islamci',
      'siy_kurt_hareketi',
      'siy_apolitik',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {
      siy_ataturkcu: 'ataturkcu',
      siy_muhafazakar: 'muhafazakar',
      siy_milliyetci: 'milliyetci',
      siy_sekuler_milliyetci: 'ataturkcu',
      siy_sosyal_demokrat: 'sekuler',
      siy_liberteryen: 'sekuler',
      siy_sosyalist: 'sekuler',
      siy_islamci: 'muhafazakar',
      siy_kurt_hareketi: 'diger',
      siy_apolitik: 'dengeli',
    },
  },
  {
    id: 'q_meslek',
    category: 'meslek_yasam',
    mainTopic: 'Para yönetimi ★',
    subTopics: ['Çalışma hayatı', 'Gelecek ve yerleşim'],
    validOptions: [
      'mes_yazilim',
      'mes_muhendis',
      'mes_doktor',
      'mes_saglik',
      'mes_ogretmen',
      'mes_hukuk',
      'mes_finans',
      'mes_ticaret',
      'mes_kamu',
      'mes_guvenlik',
      'mes_medya',
      'mes_ogrenci',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {},
  },
  {
    id: 'q_takim',
    category: 'takim_spor_hobi',
    mainTopic: 'Yaşam temposu',
    subTopics: ['Sosyal heyecan', 'Ortak aktivite'],
    validOptions: [
      'tak_gs',
      'tak_fb',
      'tak_bjk',
      'tak_ts',
      'tak_bursa',
      'tak_goztepe',
      'tak_karsiyaka',
      'tak_ads',
      'tak_konya',
      'tak_samsun',
      'tak_ankaragucu',
      'tak_eskisehir',
      'tak_tutmuyorum',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {},
  },
  {
    id: 'q_spor',
    category: 'takim_spor_hobi',
    mainTopic: 'Düzen ve sorumluluk',
    subTopics: ['Hafta sonu ritmi', 'Tatil ve dinlenme'],
    validOptions: [
      'sp_fitness',
      'sp_pilates',
      'sp_futbol',
      'sp_basketbol',
      'sp_voleybol',
      'sp_tenis',
      'sp_yuzme',
      'sp_kosu',
      'sp_kamp',
      'sp_dovus',
      'sp_motor',
      'sp_yapmiyorum',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {},
  },
  {
    id: 'q_alkol_sosyal',
    category: 'sosyal_aliskanlik',
    mainTopic: 'Sosyal ortam sınırları ★',
    subTopics: ['Sosyal hayat', 'Alışkanlık uyumu'],
    validOptions: [
      'alk_kesin_yok',
      'alk_icmem_esnek',
      'alk_sosyal',
      'alk_gece_hayati',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {
      alk_kesin_yok: 'muhafazakar',
      alk_icmem_esnek: 'dengeli',
      alk_sosyal: 'sekuler',
      alk_gece_hayati: 'sekuler',
    },
  },
  {
    id: 'q_giyim',
    category: 'sosyal_aliskanlik',
    mainTopic: 'Giyim ayrıntıları',
    subTopics: ['Estetik ve bakım', 'Dış görünüm uyumu'],
    validOptions: [
      'giy_tesettur',
      'giy_muhafazakar_sade',
      'giy_spor_rahat',
      'giy_klasik_sik',
      'giy_modern_ozgur',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {
      giy_tesettur: 'muhafazakar',
      giy_muhafazakar_sade: 'dengeli',
      giy_spor_rahat: 'dengeli',
      giy_klasik_sik: 'dengeli',
      giy_modern_ozgur: 'sekuler',
    },
  },
  {
    id: 'q_kiskanclik_sinirlar',
    category: 'iliski_sinirlari',
    mainTopic: 'Güven ve özel alan ★',
    subTopics: ['Sosyal medya sınırları', 'İletişim tarzı'],
    validOptions: [
      'sin_kati',
      'sin_dengeli',
      'sin_sahiplenici',
      'sin_ozgur',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {
      sin_kati: 'muhafazakar',
      sin_dengeli: 'dengeli',
      sin_sahiplenici: 'dengeli',
      sin_ozgur: 'sekuler',
    },
  },
];

export const VALID_OPTIONS_BY_QUESTION = new Map(
  QUESTION_META.map((q) => [q.id, new Set(q.validOptions)])
);

export const VALID_FOLLOWUP_OPTIONS = new Map([
  [
    'f_mezhep_secimi',
    new Set([
      'mezhep_hanefi',
      'mezhep_safii',
      'mezhep_alevi',
      'mezhep_caferi',
      'mezhep_maliki',
      'mezhep_hanbeli',
      'mezhep_ayrim_yok',
      'other_custom',
      'prefer_not_to_say',
    ]),
  ],
  [
    'f_kendi_cemaati',
    new Set([
      'cem_bagimsiz',
      'cem_ismailaga',
      'cem_menzil',
      'cem_suleymancilar',
      'cem_nur',
      'cem_iskenderpasa',
      'cem_erenkoy',
      'cem_kadiri',
      'cem_halveti',
      'cem_rufai',
      'cem_furkan',
      'cem_alevi_vakif',
      'other_custom',
      'prefer_not_to_say',
    ]),
  ],
  [
    'f_sekuler_beklenti',
    new Set([
      'sek_farketmez',
      'sek_benim_gibi',
      'sek_muhafazakar_olmasin',
      'other_custom',
      'prefer_not_to_say',
    ]),
  ],
  [
    'f_maddi_yaklasim',
    new Set([
      'mad_centilmen',
      'mad_ortak',
      'mad_herkes_kendi',
      'other_custom',
      'prefer_not_to_say',
    ]),
  ],
  [
    'f_fanatiklik',
    new Set(['fan_koyu', 'fan_derbi', 'fan_sempatizan', 'prefer_not_to_say']),
  ],
  [
    'f_haftasonu',
    new Set([
      'hs_sakin',
      'hs_kafe',
      'hs_doga',
      'hs_etkinlik',
      'hs_aile_dost',
      'other_custom',
      'prefer_not_to_say',
    ]),
  ],
  [
    'f_karsi_giyim_beklentisi',
    new Set([
      'kb_tesettur_sart',
      'kb_olculu_olmali',
      'kb_karismam',
      'other_custom',
      'prefer_not_to_say',
    ]),
  ],
  ['red_cemaatler', new Set(['no_restriction', 'prefer_not_to_say'])],
  ['red_mezhepler', new Set(['no_restriction', 'prefer_not_to_say'])],
  ['red_siyasi_gorusler', new Set(['no_restriction', 'prefer_not_to_say'])],
  ['red_aliskanliklar', new Set(['no_restriction', 'prefer_not_to_say'])],
  ['red_iliski_davranislari', new Set(['no_restriction', 'prefer_not_to_say'])],
]);

export const VALID_RED_EXCLUSION_IDS = new Set([
  'cem_ismailaga',
  'cem_menzil',
  'cem_erenkoy',
  'cem_iskenderpasa',
  'cem_suleymancilar',
  'cem_nur',
  'cem_kadiri',
  'cem_halveti',
  'cem_rufai',
  'cem_furkan',
  'cem_hepsi',
  'mezhep_hanefi',
  'mezhep_safii',
  'mezhep_maliki',
  'mezhep_hanbeli',
  'mezhep_alevi',
  'mezhep_caferi',
  'inanc_islam_kuranci',
  'inanc_ateist',
  'inanc_deist',
  'inanc_hristiyan',
  'inanc_musevi',
  'inanc_tengrici',
  'siy_muhafazakar',
  'siy_milliyetci',
  'siy_ataturkcu',
  'siy_liberteryen',
  'siy_sosyal_demokrat',
  'siy_sosyalist',
  'siy_islamci',
  'siy_kurt_hareketi',
  'siy_apolitik',
  'siy_belirtmeyen',
  'alk_sosyal',
  'alk_gece_hayati',
  'alis_sigara',
  'alis_nargile',
  'alis_sans_oyunu',
  'alk_kesin_yok',
  'dav_eski_sevgili',
  'dav_karsi_cins_kanka',
  'dav_sosyal_medya_ifsa',
  'dav_telefon_gizleme',
  'dav_asiri_kiskanc',
  'dav_aile_mudahalesi',
]);

const CATEGORY_LABELS = {
  inanc_cemaat: 'Din, Mezhep & Cemaat Uyumu',
  siyaset_dunya_gorusu: 'Siyasi Görüş & Dünya Görüşü',
  meslek_yasam: 'Meslek & Maddi Yaklaşım',
  takim_spor_hobi: 'Takım, Spor & Hobiler',
  sosyal_aliskanlik: 'Alkol, Giyim & Sosyal Ortam',
  iliski_sinirlari: 'Kıskançlık & İlişki Sınırları',
};

const CATEGORY_WEIGHTS = {
  inanc_cemaat: 1.55,
  siyaset_dunya_gorusu: 1.4,
  sosyal_aliskanlik: 1.35,
  iliski_sinirlari: 1.3,
  meslek_yasam: 1.0,
  takim_spor_hobi: 0.9,
};

function buildTraitBundle(answerRows) {
  const byQuestion = new Map();
  const traitIds = new Set();
  const redExcludedIds = new Set();

  for (const row of answerRows || []) {
    byQuestion.set(row.question_id, row);
    const opt = row.selected_option_id;
    if (opt && opt !== 'prefer_not_to_say' && opt !== 'other_custom') {
      traitIds.add(opt);
    }
    if (row.question_id === 'q_siyasi_gorus' && opt === 'prefer_not_to_say') {
      traitIds.add('siy_belirtmeyen');
    }
    if (row.follow_up_answers && typeof row.follow_up_answers === 'object') {
      for (const [fKey, val] of Object.entries(row.follow_up_answers)) {
        if (
          !String(fKey).startsWith('red_') &&
          typeof val === 'string' &&
          val &&
          val !== 'prefer_not_to_say' &&
          val !== 'other_custom' &&
          val !== 'no_restriction'
        ) {
          traitIds.add(val);
        }
      }
    }
    if (Array.isArray(row.excluded_red_ids)) {
      for (const rid of row.excluded_red_ids) {
        if (typeof rid === 'string' && rid) redExcludedIds.add(rid);
      }
    }
  }

  return { byQuestion, traitIds, redExcludedIds };
}

function hasDirectionalRedBlock(redSet, targetTraitSet) {
  if (redSet.has('cem_hepsi')) {
    for (const tid of targetTraitSet) {
      if (tid.startsWith('cem_') && tid !== 'cem_bagimsiz') {
        return true;
      }
    }
  }
  for (const tid of targetTraitSet) {
    if (redSet.has(tid)) return true;
  }
  return false;
}

export function isMutuallyBlockedByRedFilter(userAnswerRows, candAnswerRows) {
  const userB = buildTraitBundle(userAnswerRows);
  const candB = buildTraitBundle(candAnswerRows);
  return (
    hasDirectionalRedBlock(userB.redExcludedIds, candB.traitIds) ||
    hasDirectionalRedBlock(candB.redExcludedIds, userB.traitIds)
  );
}

export function scoreLiveCandidateServerSide(
  userProfile,
  userAnswerRows,
  candProfile,
  candAnswerRows
) {
  const userB = buildTraitBundle(userAnswerRows);
  const candB = buildTraitBundle(candAnswerRows);

  const isBlockedByRedFilter =
    hasDirectionalRedBlock(userB.redExcludedIds, candB.traitIds) ||
    hasDirectionalRedBlock(candB.redExcludedIds, userB.traitIds);

  const categoryMap = {
    inanc_cemaat: { points: 0, maxPoints: 0 },
    siyaset_dunya_gorusu: { points: 0, maxPoints: 0 },
    meslek_yasam: { points: 0, maxPoints: 0 },
    takim_spor_hobi: { points: 0, maxPoints: 0 },
    sosyal_aliskanlik: { points: 0, maxPoints: 0 },
    iliski_sinirlari: { points: 0, maxPoints: 0 },
  };

  const matchedSet = new Set();
  const differingSet = new Set();
  let evaluatedCriteriaCount =
    userB.redExcludedIds.size + candB.redExcludedIds.size;

  for (const q of QUESTION_META) {
    const bucket = categoryMap[q.category];
    bucket.maxPoints += 100;
    evaluatedCriteriaCount += 2;

    const uAns = userB.byQuestion.get(q.id);
    const cAns = candB.byQuestion.get(q.id);
    const uOpt = uAns?.selected_option_id || '';
    const cOpt = cAns?.selected_option_id || '';

    if (!uOpt || !cOpt) {
      bucket.points += 72;
      continue;
    }

    if (uOpt === 'prefer_not_to_say' || cOpt === 'prefer_not_to_say') {
      bucket.points += 76;
      matchedSet.add(q.mainTopic);
      continue;
    }

    if (uOpt === cOpt && uOpt !== 'other_custom') {
      bucket.points += 100;
      matchedSet.add(q.mainTopic);
      q.subTopics.forEach((t) => matchedSet.add(t));
    } else {
      const uGroup = q.groups[uOpt];
      const cGroup = q.groups[cOpt];

      if (uGroup && cGroup && uGroup === cGroup) {
        bucket.points += 88;
        matchedSet.add(q.mainTopic);
        q.subTopics.forEach((t) => matchedSet.add(t));
      } else if (
        (uGroup === 'dengeli' &&
          (cGroup === 'muhafazakar' || cGroup === 'sekuler' || cGroup === 'ataturkcu')) ||
        (cGroup === 'dengeli' &&
          (uGroup === 'muhafazakar' || uGroup === 'sekuler' || uGroup === 'ataturkcu')) ||
        (uGroup === 'islam_muhafazakar' && cGroup === 'islam_geleneksel') ||
        (uGroup === 'islam_geleneksel' && cGroup === 'islam_muhafazakar')
      ) {
        bucket.points += 76;
        matchedSet.add(q.mainTopic);
        if (q.subTopics[0]) matchedSet.add(q.subTopics[0]);
        if (q.subTopics[1]) differingSet.add(q.subTopics[1]);
      } else if (q.category === 'takim_spor_hobi' || q.category === 'meslek_yasam') {
        bucket.points += 82;
        matchedSet.add(q.mainTopic);
        if (q.subTopics[0]) matchedSet.add(q.subTopics[0]);
      } else {
        bucket.points += 34;
        differingSet.add(q.mainTopic);
        if (q.subTopics[0]) differingSet.add(q.subTopics[0]);
      }
    }

    const uFollow = uAns?.follow_up_answers || {};
    const cFollow = cAns?.follow_up_answers || {};
    for (const [fKey, uSubVal] of Object.entries(uFollow)) {
      if (
        String(fKey).startsWith('red_') ||
        !uSubVal ||
        uSubVal === 'prefer_not_to_say' ||
        uSubVal === 'other_custom' ||
        uSubVal === 'no_restriction'
      ) {
        continue;
      }
      bucket.maxPoints += 35;
      evaluatedCriteriaCount += 1;
      const cSubVal = cFollow[fKey];
      if (cSubVal && cSubVal === uSubVal) {
        bucket.points += 35;
      } else if (
        uSubVal === 'mezhep_ayrim_yok' ||
        uSubVal === 'sek_farketmez' ||
        cSubVal === 'mezhep_ayrim_yok' ||
        cSubVal === 'sek_farketmez'
      ) {
        bucket.points += 30;
      } else {
        bucket.points += 14;
      }
    }
  }

  const userInterests = Array.isArray(userProfile.interests) ? userProfile.interests : [];
  const candInterests = Array.isArray(candProfile.interests) ? candProfile.interests : [];
  const commonInterests = candInterests.filter((item) => userInterests.includes(item));
  evaluatedCriteriaCount += candInterests.length;

  let locationBonus = 0;
  if (userProfile.city && candProfile.city === userProfile.city) {
    locationBonus += 2;
    matchedSet.add('Aynı şehirde yaşam');
  }
  if (userProfile.hometown && candProfile.hometown === userProfile.hometown) {
    locationBonus += 1.5;
    matchedSet.add('Ortak memleket kültürü');
  }

  for (const d of differingSet) {
    matchedSet.delete(d);
  }

  const categoryScores = Object.keys(categoryMap).map((cat) => {
    const b = categoryMap[cat];
    const score = b.maxPoints > 0 ? Math.round((b.points / b.maxPoints) * 100) : 75;
    return {
      category: cat,
      label: CATEGORY_LABELS[cat],
      score,
    };
  });

  let weightedTotal = 0;
  let weightSum = 0;
  for (const item of categoryScores) {
    const w = CATEGORY_WEIGHTS[item.category] || 1;
    weightedTotal += item.score * w;
    weightSum += w;
  }

  let rawOverall = (weightSum > 0 ? weightedTotal / weightSum : 75) + locationBonus;
  if (commonInterests.length >= 3) rawOverall += 2;
  if (isBlockedByRedFilter) rawOverall = Math.min(rawOverall - 32, 40);

  const overallScore = Math.max(18, Math.min(97, Math.round(rawOverall)));

  let tier;
  let verdictBadge;
  let topPercentileLabel;
  let verdictHeadline;
  let verdictAdvice;

  if (overallScore >= 88) {
    tier = 'yuksek_uyum';
    verdictBadge = 'Çok yüksek uyum';
    topPercentileLabel = 'adaylarınız arasında ilk %2';
    verdictHeadline = `Yüzde ${overallScore} uyumlu: Temel değerleriniz neredeyse birebir örtüşüyor.`;
    verdictAdvice = 'Temel değerleriniz ve yaşam sınırlarınız son derece uyumlu.';
  } else if (overallScore >= 78) {
    tier = 'ciddi_uyum';
    verdictBadge = 'Yüksek uyum';
    topPercentileLabel = 'adaylarınız arasında ilk %5';
    verdictHeadline = `Yüzde ${overallScore} uyumlu: Sağlam ve dengeli bir tanışma potansiyeli var.`;
    verdictAdvice = 'Ana çizgileriniz güçlü biçimde uyuşuyor.';
  } else if (overallScore >= 60) {
    tier = 'sans_denenebilir';
    verdictBadge = 'Dengeli uyum';
    topPercentileLabel = 'adaylarınız arasında ilk %15';
    verdictHeadline = `Yüzde ${overallScore} uyumlu: Ortak noktalarınız güçlü.`;
    verdictAdvice = 'Ortak zemin güçlü; farklı başlıkları sohbetle değerlendirebilirsiniz.';
  } else {
    tier = 'dusuk_uyum';
    verdictBadge = 'Düşük uyum';
    topPercentileLabel = 'düşük kriter uyumu';
    verdictHeadline = `Yüzde ${overallScore} uyumlu: Temel tercihler arasında belirgin farklar var.`;
    verdictAdvice = 'Yaşam tarzı ve öncelikleriniz birbirinden uzak görünüyor.';
  }

  const firstMessageIdea = `"Selam ${candProfile.first_name}! BuDevir'de uyum oranımız %${overallScore} çıkmış.${
    commonInterests[0]
      ? ` Özellikle "${commonInterests[0]}" ortak ilgimizi görünce selam vermek istedim.`
      : ''
  } Nasılsın?"`;

  return {
    overallScore,
    isBlockedByRedFilter,
    blockedReasons: [],
    tier,
    verdictBadge,
    topPercentileLabel,
    verdictHeadline,
    verdictAdvice,
    firstMessageIdea,
    commonInterests,
    matchedTopicsWithStar: Array.from(matchedSet),
    differingTopicsWithStar: Array.from(differingSet),
    evaluatedTopicsCount: Math.max(18, evaluatedCriteriaCount),
    categoryScores,
    sharedStrengths: [],
    talkingPoints: [],
  };
}
