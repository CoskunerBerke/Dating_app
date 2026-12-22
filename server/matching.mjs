// =============================================================================
// BUDEVİR (budevir.com) — SUNUCU İÇİ SIFIR SIZINTI UYUM, KIRMIZI ÇİZGİ & BEYAZ LİSTE MOTORU
// KVKK m.6 Gizlilik Kuralı:
//   - Diğer üyelerin ham soru yanıtları, yaşam tarzı tercihleri ve kırmızı çizgi ID'leri
//     tarayıcıya (HTTP JSON yanıtına) ASLA gönderilmez!
//   - Tüm puanlama ve çift yönlü kırmızı çizgi elemesi İstanbul sunucusu RAM'inde yapılır;
//     kırmızı çizgiye takılan adaylar HTTP yanıtından tamamen çıkarılır.
// =============================================================================

const QUESTION_META = [
  {
    id: 'q_iliski_amaci',
    category: 'iliski_beklenti',
    mainTopic: 'İlişki beklentisi ★',
    subTopics: ['Gelecek planı'],
    followUpSubTopics: { f_aile_cocuk: 'Aile yaklaşımı' },
    validOptions: [
      'am_evlilik',
      'am_ciddi',
      'am_zamana_yay',
      'am_arkadaslik',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {
      am_evlilik: 'ciddi',
      am_ciddi: 'ciddi',
      am_zamana_yay: 'dengeli',
      am_arkadaslik: 'rahat',
    },
  },
  {
    id: 'q_haftasonu_enerji',
    category: 'sosyal_ritim',
    mainTopic: 'Hafta sonu ritmi',
    subTopics: ['Birlikte vakit geçirme'],
    followUpSubTopics: { f_sosyal_tempo: 'Sosyal enerji' },
    validOptions: [
      'hs_sakin',
      'hs_kafe',
      'hs_doga',
      'hs_etkinlik',
      'hs_aile_dost',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {
      hs_sakin: 'sakin',
      hs_kafe: 'dengeli',
      hs_doga: 'dengeli',
      hs_etkinlik: 'sosyal',
      hs_aile_dost: 'sakin',
    },
  },
  {
    id: 'q_iletisim_tarzi',
    category: 'iletisim_uyum',
    mainTopic: 'İletişim dili ★',
    subTopics: ['Sorun çözme tarzı'],
    followUpSubTopics: { f_mesajlasma_sikligi: 'Haberleşme dengesi' },
    validOptions: [
      'il_acik_aninda',
      'il_sakinlesip',
      'il_mizah',
      'il_mesafeli',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {
      il_acik_aninda: 'acik_iletisim',
      il_sakinlesip: 'sakin_iletisim',
      il_mizah: 'sakin_iletisim',
      il_mesafeli: 'mesafeli',
    },
  },
  {
    id: 'q_aliskanliklar',
    category: 'aliskanlik_ortam',
    mainTopic: 'Sosyal ortam & alışkanlıklar ★',
    subTopics: ['Akşam & eğlence ritmi'],
    followUpSubTopics: { f_sigara_durumu: 'Alışkanlık uyumu' },
    validOptions: [
      'alk_kesin_yok',
      'alk_icmem_esnek',
      'alk_sosyal',
      'alk_gece_hayati',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {
      alk_kesin_yok: 'geleneksel',
      alk_icmem_esnek: 'dengeli',
      alk_sosyal: 'sekuler',
      alk_gece_hayati: 'ozgur',
    },
  },
  {
    id: 'q_kariyer_paylasim',
    category: 'kariyer_duzen',
    mainTopic: 'Ortak düzen & paylaşım',
    subTopics: ['Maddi yaklaşım'],
    followUpSubTopics: { f_sehir_yasam: 'Şehir ve gelecek düzeni' },
    validOptions: [
      'mad_ortak',
      'mad_esnek',
      'mad_centilmen',
      'mad_herkes_kendi',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {
      mad_ortak: 'dengeli',
      mad_esnek: 'dengeli',
      mad_centilmen: 'geleneksel',
      mad_herkes_kendi: 'ozgur',
    },
  },
  {
    id: 'q_hobi_kultur',
    category: 'sosyal_ritim',
    mainTopic: 'Hobiler & ortak keyifler',
    subTopics: [],
    optionSubTopics: {
      hobi_fitness: 'Spor & aktif yaşam',
      hobi_takim_spor: 'Spor & aktif yaşam',
      hobi_seyahat: 'Gezi & keşif',
      hobi_sanat: 'Kültür & sanat',
      hobi_doga: 'Doğa & açık hava',
      hobi_mutfak: 'Mutfak & gastronomi',
      hobi_teknoloji: 'Teknoloji & oyun',
      hobi_sakin: 'Evde dinginlik & sohbet',
    },
    followUpSubTopics: { f_evcil_hayvan: 'Evcil hayvan yaklaşımı' },
    validOptions: [
      'hobi_fitness',
      'hobi_takim_spor',
      'hobi_seyahat',
      'hobi_sanat',
      'hobi_doga',
      'hobi_mutfak',
      'hobi_teknoloji',
      'hobi_sakin',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {},
  },
  {
    id: 'q_iliski_sinirlari',
    category: 'iletisim_uyum',
    mainTopic: 'Güven ve özel alan ★',
    subTopics: ['Sosyal medya sınırları', 'Karşılıklı özen'],
    followUpSubTopics: {},
    validOptions: [
      'sin_dengeli',
      'sin_sahiplenici',
      'sin_ozgur',
      'sin_kati',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {
      sin_dengeli: 'dengeli',
      sin_sahiplenici: 'dengeli',
      sin_ozgur: 'ozgur',
      sin_kati: 'geleneksel',
    },
  },
  {
    id: 'q_giyim_estetik',
    category: 'aliskanlik_ortam',
    mainTopic: 'Stil & dış görünüş',
    subTopics: ['Estetik ve bakım'],
    followUpSubTopics: { f_karsi_giyim_beklentisi: 'Tarz uyumu' },
    validOptions: [
      'giy_spor_rahat',
      'giy_klasik_sik',
      'giy_modern_ozgur',
      'giy_sade_olculu',
      'giy_tesettur',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {
      giy_spor_rahat: 'dengeli',
      giy_klasik_sik: 'dengeli',
      giy_modern_ozgur: 'ozgur',
      giy_sade_olculu: 'geleneksel',
      giy_tesettur: 'muhafazakar',
    },
  },
  {
    id: 'q_yasam_dunya',
    category: 'yasam_dunya',
    mainTopic: 'Yaşam tarzı & dünya görüşü ★',
    subTopics: ['Hayata bakış'],
    followUpSubTopics: { f_dunya_gorusu: 'Temel değerler' },
    validOptions: [
      'yas_sekuler',
      'yas_dengeli',
      'yas_geleneksel',
      'yas_muhafazakar',
      'yas_kriter_degil',
      'other_custom',
      'prefer_not_to_say',
    ],
    groups: {
      yas_sekuler: 'sekuler',
      yas_dengeli: 'dengeli',
      yas_geleneksel: 'geleneksel',
      yas_muhafazakar: 'muhafazakar',
      yas_kriter_degil: 'dengeli',
    },
  },
];

export const VALID_OPTIONS_BY_QUESTION = new Map(
  QUESTION_META.map((q) => [q.id, new Set(q.validOptions)])
);

export const VALID_FOLLOWUP_OPTIONS = new Map([
  [
    'f_aile_cocuk',
    new Set([
      'aile_istiyorum',
      'aile_ileride',
      'aile_cocuk_yok',
      'aile_net_degil',
      'other_custom',
      'prefer_not_to_say',
    ]),
  ],
  [
    'f_sosyal_tempo',
    new Set(['tempo_evcil', 'tempo_esnek', 'tempo_hareketli', 'prefer_not_to_say']),
  ],
  [
    'f_mesajlasma_sikligi',
    new Set(['msg_sik', 'msg_dengeli', 'msg_yuz_yuze', 'prefer_not_to_say']),
  ],
  [
    'f_sigara_durumu',
    new Set(['sigara_hayir', 'sigara_ara_sira', 'alis_sigara', 'prefer_not_to_say']),
  ],
  [
    'f_sehir_yasam',
    new Set([
      'seh_buyuksehir',
      'seh_sakin',
      'seh_yurtdisi',
      'seh_mevcut',
      'other_custom',
      'prefer_not_to_say',
    ]),
  ],
  [
    'f_evcil_hayvan',
    new Set(['pet_var', 'pet_severim', 'pet_uzaktan', 'pet_alerji', 'prefer_not_to_say']),
  ],
  [
    'f_karsi_giyim_beklentisi',
    new Set([
      'kb_karismam',
      'kb_dengeli',
      'kb_olculu',
      'kb_tesettur',
      'other_custom',
      'prefer_not_to_say',
    ]),
  ],
  [
    'f_dunya_gorusu',
    new Set([
      'dg_ayni_cizgi',
      'dg_saygi_yeter',
      'dg_gundem_uzak',
      'dg_farketmez',
      'prefer_not_to_say',
    ]),
  ],
  ['red_aliskanliklar', new Set(['no_restriction', 'prefer_not_to_say'])],
  ['red_iliski_davranislari', new Set(['no_restriction', 'prefer_not_to_say'])],
  ['red_yasam_cizgisi', new Set(['no_restriction', 'prefer_not_to_say'])],
]);

export const VALID_FOLLOWUPS_BY_QUESTION = new Map([
  ['q_iliski_amaci', new Set(['f_aile_cocuk'])],
  ['q_haftasonu_enerji', new Set(['f_sosyal_tempo'])],
  ['q_iletisim_tarzi', new Set(['f_mesajlasma_sikligi'])],
  ['q_aliskanliklar', new Set(['f_sigara_durumu', 'red_aliskanliklar'])],
  ['q_kariyer_paylasim', new Set(['f_sehir_yasam'])],
  ['q_hobi_kultur', new Set(['f_evcil_hayvan'])],
  ['q_iliski_sinirlari', new Set(['red_iliski_davranislari'])],
  ['q_giyim_estetik', new Set(['f_karsi_giyim_beklentisi'])],
  ['q_yasam_dunya', new Set(['f_dunya_gorusu', 'red_yasam_cizgisi'])],
]);

export const VALID_REDS_BY_QUESTION = new Map([
  ['q_aliskanliklar', new Set(['alis_sigara', 'alk_sosyal', 'alk_gece_hayati', 'alk_kesin_yok'])],
  [
    'q_iliski_sinirlari',
    new Set(['sin_kati', 'sin_ozgur', 'am_arkadaslik', 'aile_cocuk_yok', 'pet_var']),
  ],
  ['q_yasam_dunya', new Set(['yas_muhafazakar', 'yas_geleneksel', 'yas_sekuler', 'dg_ayni_cizgi'])],
]);

export const VALID_RED_EXCLUSION_IDS = new Set([
  'alis_sigara',
  'alk_sosyal',
  'alk_gece_hayati',
  'alk_kesin_yok',
  'sin_kati',
  'sin_ozgur',
  'am_arkadaslik',
  'aile_cocuk_yok',
  'pet_var',
  'yas_muhafazakar',
  'yas_geleneksel',
  'yas_sekuler',
  'dg_ayni_cizgi',
]);

const CATEGORY_LABELS = {
  iliski_beklenti: 'İlişki Hedefi & Gelecek',
  sosyal_ritim: 'Sosyal Enerji & Hobiler',
  iletisim_uyum: 'İletişim & İlişki Sınırları',
  aliskanlik_ortam: 'Alışkanlıklar & Stil',
  kariyer_duzen: 'Kariyer & Yaşam Düzeni',
  yasam_dunya: 'Yaşam Tarzı & Dünya Görüşü',
};

const CATEGORY_WEIGHTS = {
  iliski_beklenti: 1.45,
  iletisim_uyum: 1.4,
  yasam_dunya: 1.35,
  aliskanlik_ortam: 1.25,
  sosyal_ritim: 1.05,
  kariyer_duzen: 1.05,
};

const NEUTRAL_FOLLOWUP_IDS = new Set([
  'aile_net_degil',
  'tempo_esnek',
  'msg_dengeli',
  'kb_karismam',
  'kb_dengeli',
  'dg_saygi_yeter',
  'dg_farketmez',
]);

function isCompatibleGroupPair(a, b) {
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

function buildTraitBundle(answerRows) {
  const byQuestion = new Map();
  const traitIds = new Set();
  const redExcludedIds = new Set();

  for (const row of answerRows || []) {
    const allowedOpts = VALID_OPTIONS_BY_QUESTION.get(row?.question_id);
    if (!allowedOpts) continue;
    const opt = typeof row.selected_option_id === 'string' ? row.selected_option_id : '';
    if (!allowedOpts.has(opt)) continue;
    byQuestion.set(row.question_id, row);
    if (opt && opt !== 'prefer_not_to_say' && opt !== 'other_custom') {
      traitIds.add(opt);
    }
    const allowedFuForQ = VALID_FOLLOWUPS_BY_QUESTION.get(row.question_id) || new Set();
    const allowedRedsForQ = VALID_REDS_BY_QUESTION.get(row.question_id) || new Set();
    let hasRedNeutralMode = false;

    if (row.follow_up_answers && typeof row.follow_up_answers === 'object') {
      for (const [fKey, val] of Object.entries(row.follow_up_answers)) {
        const keyStr = String(fKey);
        if (!allowedFuForQ.has(keyStr)) continue;
        const allowedFuOpts = VALID_FOLLOWUP_OPTIONS.get(keyStr);
        if (typeof val !== 'string' || !allowedFuOpts || !allowedFuOpts.has(val)) continue;
        if (keyStr.startsWith('red_')) {
          if (val === 'no_restriction' || val === 'prefer_not_to_say') {
            hasRedNeutralMode = true;
          }
          continue;
        }
        if (opt === 'prefer_not_to_say') continue;
        if (
          val &&
          val !== 'prefer_not_to_say' &&
          val !== 'other_custom' &&
          val !== 'no_restriction'
        ) {
          traitIds.add(val);
        }
      }
    }
    if (!hasRedNeutralMode && Array.isArray(row.excluded_red_ids)) {
      for (const rid of row.excluded_red_ids) {
        if (typeof rid === 'string' && allowedRedsForQ.has(rid)) redExcludedIds.add(rid);
      }
    }
  }

  return { byQuestion, traitIds, redExcludedIds };
}

function hasDirectionalRedBlock(redSet, targetTraitSet) {
  if (redSet.has('alk_sosyal') && targetTraitSet.has('alk_gece_hayati')) {
    return true;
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

function scoreClothingExpectationAgainstPartnerStyle(expectationId, partnerStyleId) {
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
    iliski_beklenti: { points: 0, maxPoints: 0 },
    sosyal_ritim: { points: 0, maxPoints: 0 },
    iletisim_uyum: { points: 0, maxPoints: 0 },
    aliskanlik_ortam: { points: 0, maxPoints: 0 },
    kariyer_duzen: { points: 0, maxPoints: 0 },
    yasam_dunya: { points: 0, maxPoints: 0 },
  };

  const matchedSet = new Set();
  const differingSet = new Set();
  let comparableMainCount = 0;
  let comparableFollowUpCount = 0;

  for (const q of QUESTION_META) {
    const bucket = categoryMap[q.category];
    bucket.maxPoints += 100;

    const uAns = userB.byQuestion.get(q.id);
    const cAns = candB.byQuestion.get(q.id);
    const uOpt = uAns?.selected_option_id || '';
    const cOpt = cAns?.selected_option_id || '';

    if (!uOpt || !cOpt) {
      bucket.points += 62;
    } else if (
      uOpt === 'prefer_not_to_say' ||
      cOpt === 'prefer_not_to_say' ||
      uOpt === 'other_custom' ||
      cOpt === 'other_custom'
    ) {
      // Açıklanmayan ("Bahsetmek İstemiyorum") veya serbest metin ("Diğer") yanıtlar
      // nötr puanlanır; doğrulanmamış ortak konu olarak matchedSet'e eklenmez.
      bucket.points += 62;
    } else {
      comparableMainCount += 1;
      if (uOpt === cOpt) {
        bucket.points += 100;
        matchedSet.add(q.mainTopic);
        const optSub = q.optionSubTopics?.[uOpt];
        if (optSub) {
          matchedSet.add(optSub);
        } else {
          q.subTopics.forEach((t) => matchedSet.add(t));
        }
      } else {
        const uGroup = q.groups[uOpt];
        const cGroup = q.groups[cOpt];

        if (uGroup && cGroup && uGroup === cGroup) {
          bucket.points += 88;
          matchedSet.add(q.mainTopic);
          q.subTopics.forEach((t) => matchedSet.add(t));
        } else if (isCompatibleGroupPair(uGroup, cGroup)) {
          bucket.points += 76;
          matchedSet.add(q.mainTopic);
          if (q.subTopics[0]) matchedSet.add(q.subTopics[0]);
          if (q.subTopics[1]) differingSet.add(q.subTopics[1]);
        } else if (q.id === 'q_hobi_kultur') {
          // Farklı hobi tercihleri çatışma sayılmaz ancak sahte "ortak nokta / aktif yaşam" olarak da etiketlenmez
          bucket.points += 70;
        } else if (q.category === 'sosyal_ritim' || q.category === 'kariyer_duzen') {
          bucket.points += 64;
          if (q.subTopics[0]) differingSet.add(q.subTopics[0]);
        } else {
          bucket.points += 38;
          differingSet.add(q.mainTopic);
          if (q.subTopics[0]) differingSet.add(q.subTopics[0]);
        }
      }
    }

    const uFollow = uAns?.follow_up_answers || {};
    const cFollow = cAns?.follow_up_answers || {};
    const allowedFu = VALID_FOLLOWUPS_BY_QUESTION.get(q.id) || new Set();
    const unionKeys = new Set([
      ...Object.keys(uFollow),
      ...Object.keys(cFollow),
    ]);

    const mainBothDisclosed =
      Boolean(uOpt) &&
      Boolean(cOpt) &&
      uOpt !== 'prefer_not_to_say' &&
      cOpt !== 'prefer_not_to_say' &&
      uOpt !== 'other_custom' &&
      cOpt !== 'other_custom';

    for (const fKey of unionKeys) {
      if (String(fKey).startsWith('red_') || !allowedFu.has(fKey)) continue;
      const uSubVal = uOpt === 'prefer_not_to_say' ? undefined : uFollow[fKey];
      const cSubVal = cOpt === 'prefer_not_to_say' ? undefined : cFollow[fKey];
      const uActive =
        Boolean(uSubVal) &&
        uSubVal !== 'prefer_not_to_say' &&
        uSubVal !== 'other_custom' &&
        uSubVal !== 'no_restriction';
      const cActive =
        Boolean(cSubVal) &&
        cSubVal !== 'prefer_not_to_say' &&
        cSubVal !== 'other_custom' &&
        cSubVal !== 'no_restriction';

      if (!uActive && !cActive) continue;

      const fuTopic = q.followUpSubTopics?.[fKey];

      if (fKey === 'f_karsi_giyim_beklentisi') {
        bucket.maxPoints += 35;
        const s1 = scoreClothingExpectationAgainstPartnerStyle(uSubVal, cOpt);
        const s2 = scoreClothingExpectationAgainstPartnerStyle(cSubVal, uOpt);
        const avgClothing = Math.round((s1 + s2) / 2);
        bucket.points += avgClothing;
        if (uActive && cActive && mainBothDisclosed) {
          comparableFollowUpCount += 1;
          if (fuTopic) {
            if (avgClothing >= 30) {
              matchedSet.add(fuTopic);
            } else if (avgClothing <= 22) {
              differingSet.add(fuTopic);
            }
          }
        }
        continue;
      }

      bucket.maxPoints += 35;
      if (!uActive || !cActive) {
        // Bir taraf "Bahsetmek istemiyorum" veya "Diğer" seçtiyse ceza verme, nötr puanla;
        // alt konu başlığını uyumlu veya farklı olarak iddia etme.
        bucket.points += 22;
      } else {
        comparableFollowUpCount += 1;
        if (cSubVal === uSubVal) {
          bucket.points += 35;
          if (fuTopic) matchedSet.add(fuTopic);
        } else if (NEUTRAL_FOLLOWUP_IDS.has(uSubVal) || NEUTRAL_FOLLOWUP_IDS.has(cSubVal)) {
          bucket.points += 30;
          if (fuTopic) matchedSet.add(fuTopic);
        } else {
          bucket.points += 15;
          if (fuTopic) differingSet.add(fuTopic);
        }
      }
    }
  }

  const userInterests = Array.isArray(userProfile.interests) ? userProfile.interests : [];
  const candInterests = Array.isArray(candProfile.interests) ? candProfile.interests : [];
  const commonInterests = candInterests.filter((item) => userInterests.includes(item));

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
    const score = b.maxPoints > 0 ? Math.round((b.points / b.maxPoints) * 100) : 62;
    return {
      category: cat,
      label: CATEGORY_LABELS[cat],
      score,
    };
  });

  const hasInsufficientComparableData = comparableMainCount < 2;

  let weightedTotal = 0;
  let weightSum = 0;
  for (const item of categoryScores) {
    const w = CATEGORY_WEIGHTS[item.category] || 1;
    weightedTotal += item.score * w;
    weightSum += w;
  }

  let overallScore = 0;
  let evaluatedTopicsCount = 0;
  let tier;
  let verdictBadge;
  let topPercentileLabel;
  let verdictHeadline;
  let verdictAdvice;

  if (hasInsufficientComparableData) {
    // 9 sorudan en az 2'sinde karşılıklı somut yanıt olmadan sayısal uyum veya "Yüksek uyum" iddia etme
    overallScore = 0;
    evaluatedTopicsCount = 0;
    tier = 'sans_denenebilir';
    verdictBadge = 'Yeterli ortak yanıt yok';
    topPercentileLabel = 'karşılaştırılabilir yanıt sınırlı';
    verdictHeadline = 'Uyumu yorumlamak için henüz yeterli ortak yanıt yok.';
    verdictAdvice = 'İki tarafın da paylaştığı soru yanıtları sınırlı olduğu için tanışarak birbirinizi keşfedebilirsiniz.';
  } else {
    const coverageRatio = comparableMainCount / QUESTION_META.length;
    let rawOverall =
      (weightSum > 0 ? weightedTotal / weightSum : 62) +
      locationBonus * coverageRatio;
    if (commonInterests.length >= 3) rawOverall += 2 * coverageRatio;
    if (comparableMainCount < 4) {
      rawOverall = Math.min(rawOverall, 74);
    }
    if (isBlockedByRedFilter) rawOverall = Math.min(rawOverall - 32, 40);

    overallScore = Math.max(18, Math.min(97, Math.round(rawOverall)));
    evaluatedTopicsCount =
      comparableMainCount + comparableFollowUpCount + commonInterests.length;

    if (overallScore >= 88) {
      tier = 'yuksek_uyum';
      verdictBadge = 'Çok yüksek uyum';
      topPercentileLabel = 'çok güçlü ortak zemin';
      verdictHeadline = 'Hayata benzer yerlerden bakıyorsunuz.';
      verdictAdvice = 'Ortak noktalarınızdan birini seçip sohbeti oradan başlatabilirsiniz.';
    } else if (overallScore >= 78) {
      tier = 'ciddi_uyum';
      verdictBadge = 'Yüksek uyum';
      topPercentileLabel = 'güçlü ortak zemin';
      verdictHeadline = 'Pek çok konuda aynı çizgidesiniz.';
      verdictAdvice = 'Sizin için önemli bir konunun günlük hayatta nasıl karşılık bulduğunu konuşabilirsiniz.';
    } else if (overallScore >= 60) {
      tier = 'sans_denenebilir';
      verdictBadge = 'Dengeli uyum';
      topPercentileLabel = 'dengeli ortak zemin';
      verdictHeadline = 'Ortak noktalarınız da var, ayrıştığınız yerler de.';
      verdictAdvice = 'Birbirinizin önceliklerini merak ederek başlayabilirsiniz.';
    } else {
      tier = 'dusuk_uyum';
      verdictBadge = 'Farklı öncelikler';
      topPercentileLabel = 'farklı öncelikler';
      verdictHeadline = 'Bazı konularda farklı düşünüyorsunuz.';
      verdictAdvice = 'Sizin için vazgeçilmez olan konuları baştan konuşmak iyi olabilir.';
    }
  }

  const firstMessageIdea = hasInsufficientComparableData
    ? `"Selam ${candProfile.first_name}! BuDevir'de profilini gördüm.${
        commonInterests[0]
          ? ` Özellikle "${commonInterests[0]}" ortak ilgimiz dikkatimi çekti.`
          : ''
      } Kısaca tanışmak ister misin?"`
    : `"Selam ${candProfile.first_name}! BuDevir'de uyum oranımız %${overallScore} çıkmış.${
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
    evaluatedTopicsCount,
    categoryScores,
    sharedStrengths: [],
    talkingPoints: [],
  };
}

export const RELATION_SORT_RANK = Object.freeze({
  mutual_unlocked: 0,
  incoming_request: 1,
  requested: 2,
  none: 3,
});

export function deriveMatchRelationState(outgoing, incoming) {
  if (
    outgoing?.action_status === 'blocked' ||
    incoming?.action_status === 'blocked' ||
    outgoing?.action_status === 'passed'
  ) {
    return { excluded: true, isMutual: false, relationState: 'none' };
  }
  const isMutual =
    outgoing?.action_status === 'interested' &&
    incoming?.action_status === 'interested' &&
    outgoing?.mutual_contact_unlocked === true &&
    incoming?.mutual_contact_unlocked === true;
  if (!isMutual && incoming?.action_status === 'passed') {
    return { excluded: true, isMutual: false, relationState: 'none' };
  }
  const relationState = isMutual
    ? 'mutual_unlocked'
    : incoming?.action_status === 'interested'
    ? 'incoming_request'
    : outgoing?.action_status === 'interested'
    ? 'requested'
    : 'none';
  return { excluded: false, isMutual, relationState };
}

export function compareMatchResults(a, b) {
  const rankA = RELATION_SORT_RANK[a?.candidate?.relationState] ?? 3;
  const rankB = RELATION_SORT_RANK[b?.candidate?.relationState] ?? 3;
  if (rankA !== rankB) return rankA - rankB;
  const scoreDiff = (b?.overallScore ?? 0) - (a?.overallScore ?? 0);
  if (scoreDiff !== 0) return scoreDiff;
  return String(a?.candidate?.id || '').localeCompare(String(b?.candidate?.id || ''), 'tr');
}
