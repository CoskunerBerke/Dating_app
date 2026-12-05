// =============================================================================
// BUDEVİR — BERKE ÜSLUPLU AI POST ÜRETİCİ (GEMINI 2.5 FLASH + RASTGELE YEDEK)
// - Sıfır AI kokusu, sıfır emoji, doğal 1-2 sade küçük harf hashtag
// - Sıfır harici npm bağımlılığı (saf Node.js fetch + crypto)
// =============================================================================

import crypto from 'node:crypto';
import {
  getIstanbulHour,
  readFallbackQueue,
  validatePostItem,
} from './state-store.mjs';

const CATEGORIES = ['gozlem', 'soru', 'kirmizi_cizgi', 'budevir_hikaye'];

const CATEGORY_HINTS = {
  gozlem:
    'Günlük modern tanışma, flört ve ilişkiler üzerine gerçekçi, samimi ve kısa bir gözlem yaz. Reklam veya site adı geçirme.',
  soru:
    'X kullanıcılarının cevap yazmak isteyeceği, ilişkiler, ilk buluşma veya tanışma ritmi hakkında doğal ve sohbet açan kısa bir soru sor. Reklam yapma.',
  kirmizi_cizgi:
    'İlişkide kırmızı çizgiler (sigara, eski sevgili, şeffaflık, kıskançlık sınırı, iletişim tarzı, hafta sonu enerjisi, geç cevap verme vb.) üzerine dürüst, net ve sakin bir yorum yaz.',
  budevir_hikaye:
    'Kendi sade tanışma sitesini (BuDevir) sıfırdan kuran genç bir kurucunun reklam kokmayan, içten ve sade bir notunu yaz (ör. fotoğraf kaydırmaca yerine 9 net soru ve kırmızı çizgi mantığı, sıfır reklam/çerez, karşılıklı onay). Metnin içine URL yazma; linki alt yanıt olarak ayrı vereceğiz.',
};

const HASHTAG_POOLS = {
  gozlem: [
    ['#ilişkiler', '#budevir'],
    ['#flört', '#ilişkiler'],
    ['#hayat', '#budevir'],
    ['#gecesohbeti', '#ilişkiler'],
  ],
  soru: [
    ['#ilişkiler', '#soru'],
    ['#tanışma', '#ilişkiler'],
    ['#ilkbuluşma', '#budevir'],
    ['#ilişkiler', '#budevir'],
  ],
  kirmizi_cizgi: [
    ['#kırmızıçizgi', '#ilişkiler'],
    ['#ilişkiler', '#budevir'],
    ['#tanışma', '#kırmızıçizgi'],
  ],
  budevir_hikaye: [
    ['#budevir', '#tanışma'],
    ['#budevir', '#ilişkiler'],
  ],
  ozel: [['#ilişkiler', '#budevir']],
};

const REPLY_VARIANTS = [
  'merak edenler için: https://budevir.com',
  'nasıl çalıştığına bakmak isteyenler için: https://budevir.com',
  'denemek isteyenler buradan bakabilir: https://budevir.com',
  'https://budevir.com',
];

const AI_BANNED_PHRASES = [
  'harika bir deneyim',
  'yeni nesil deneyim',
  'hemen keşfet',
  'hemen tıkla',
  'hayatının aşkı',
  'sizi bekliyor',
  'devrim niteliğinde',
  'mükemmel eşleşme',
];

function appendNaturalHashtagsIfMissing(text, category) {
  const existing = text.match(/#[a-zA-Z0-9_ğüşıöçĞÜŞİÖÇ]+/g) || [];
  if (existing.length > 0) return text;
  const pool = HASHTAG_POOLS[category] || HASHTAG_POOLS.gozlem;
  const tags = pool[crypto.randomInt(0, pool.length)].join(' ');
  const combined = `${text}\n\n${tags}`;
  if (combined.length <= 280) return combined;
  const singleTag = pool[0][0];
  return `${text}\n\n${singleTag}`.length <= 280 ? `${text}\n\n${singleTag}` : text;
}

function cleanAiText(raw, category) {
  let s = String(raw || '').trim();
  // Markdown kod bloğu veya dış tırnakları temizle
  s = s.replace(/^```[\s\S]*?\n/, '').replace(/```$/, '').trim();
  s = s.replace(/^["'«“]+|["'»”]+$/g, '').trim();
  // Emojileri, görünmez varyasyon/ZWJ seçicilerini ve aşırı ünlemleri sil
  s = s.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '');
  s = s.replace(/!!+/g, '.');

  // Satır yapısını koruyarak temizle (son satırda hashtag olabilir)
  const lines = s
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  // Tüm hashtagleri topla, en fazla 2 sade küçük harf hashtag bırak
  const foundTags = [];
  const bodyLines = [];
  for (const line of lines) {
    const tagsInLine = line.match(/#[a-zA-Z0-9_ğüşıöçĞÜŞİÖÇ]+/g) || [];
    for (const t of tagsInLine) {
      const low = t.toLocaleLowerCase('tr-TR');
      if (!foundTags.includes(low) && foundTags.length < 2) {
        foundTags.push(low);
      }
    }
    const withoutTags = line
      .replace(/#[a-zA-Z0-9_ğüşıöçĞÜŞİÖÇ]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (withoutTags) bodyLines.push(withoutTags);
  }

  const body = bodyLines.join(' ').trim();
  if (!body) return '';

  if (foundTags.length > 0) {
    const tagLine = foundTags.join(' ');
    const full = `${body}\n\n${tagLine}`;
    if (full.length <= 280) return full;
    const oneTag = `${body}\n\n${foundTags[0]}`;
    return oneTag.length <= 280 ? oneTag : body;
  }

  return appendNaturalHashtagsIfMissing(body, category);
}

function pickCategory(preferredCategory) {
  if (preferredCategory && CATEGORIES.includes(preferredCategory)) {
    return preferredCategory;
  }
  // %35 gözlem, %35 soru, %20 kırmızı çizgi, %10 doğal kurucu notu
  const r = crypto.randomInt(0, 100);
  if (r < 35) return 'gozlem';
  if (r < 70) return 'soru';
  if (r < 90) return 'kirmizi_cizgi';
  return 'budevir_hikaye';
}

export function pickRandomFallbackDraft(
  state,
  { preferredCategory = null, excludeIds = new Set() } = {}
) {
  const queue = readFallbackQueue();
  if (queue.length === 0) return null;

  const postedSet = new Set(state.postedIds || []);
  const used = new Set([
    ...postedSet,
    ...(state.approvedQueue || []).map((x) => x.sourceId || x.id),
    ...Object.values(state.pendingDrafts || {}).map((x) => x.sourceId || x.id),
    ...excludeIds,
  ]);

  let candidates = queue.filter((item) => !used.has(item.id));
  if (candidates.length === 0) {
    // pendingDrafts dolmuşsa bile önce hiç paylaşılmamış (postedIds dışı) öğelere öncelik ver
    candidates = queue.filter((item) => !postedSet.has(item.id) && !excludeIds.has(item.id));
  }
  if (candidates.length === 0) {
    // Havuzun tamamı tüketildiyse sadece son 15 paylaşılanı hariç tutarak rastgele taze seç
    const recentIds = new Set((state.history || []).slice(-15).map((h) => h.id));
    candidates = queue.filter((item) => !recentIds.has(item.id) && !excludeIds.has(item.id));
  }
  if (candidates.length === 0) {
    candidates = queue.filter((item) => !excludeIds.has(item.id));
  }
  if (candidates.length === 0) candidates = queue;
  if (candidates.length === 0) return null;

  if (preferredCategory) {
    const catFiltered = candidates.filter((item) => item.category === preferredCategory);
    if (catFiltered.length > 0) candidates = catFiltered;
  }

  const chosen = candidates[crypto.randomInt(0, candidates.length)];
  if (!chosen) return null;

  return {
    id: `dr-${crypto.randomBytes(4).toString('hex')}`,
    sourceId: chosen.id,
    source: 'kuyruk',
    category: chosen.category,
    text: appendNaturalHashtagsIfMissing(chosen.text, chosen.category),
    ...(chosen.replyText ? { replyText: chosen.replyText } : {}),
    createdAt: new Date().toISOString(),
  };
}

// Geriye dönük export uyumluluğu
export const pickNextFallbackDraft = (state, excludeIds = new Set()) =>
  pickRandomFallbackDraft(state, { excludeIds });

export async function generateDraftWithAiOrFallback(
  state,
  { preferredCategory = null, customTopic = null, excludeIds = new Set() } = {}
) {
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const category = customTopic ? 'ozel' : pickCategory(preferredCategory);

  if (!geminiKey) {
    const fb = pickRandomFallbackDraft(state, { preferredCategory, excludeIds });
    if (!fb) {
      throw new Error('GEMINI_API_KEY tanımlı değil ve yedek kuyruk boş.');
    }
    if (customTopic) {
      fb.customTopicFallback = true;
      fb.fallbackReason = 'GEMINI_API_KEY tanımlı değil';
    }
    return fb;
  }

  const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
  const hour = getIstanbulHour();
  const timeVibe =
    hour < 12
      ? 'sabah kahvesi havası'
      : hour < 19
      ? 'gün içi sohbet havası'
      : 'gece sakin düşünce havası';

  const recentTexts = [
    ...(state.history || []).slice(-12).map((h) => h.text).filter(Boolean),
    ...Object.values(state.pendingDrafts || {})
      .slice(-6)
      .map((d) => d.text)
      .filter(Boolean),
  ];

  const systemPrompt = [
    'Sen 24 yaşında, Türkiye’de yaşayan, kendi sade tanışma sitesini (BuDevir) kurmuş gerçek bir gençsin.',
    'X (Twitter) için TEK BİR doğal Türkçe post yazacaksın. Okuyan kişi asla yapay zeka yazdığını anlamamalı; gerçekten telefondan tek nefeste yazılmış gibi durmalı.',
    '',
    'KESİN ÜSLUP KURALLARI:',
    '- Doğrudan, süssüz, samimi, gerçekçi ve hafif gözlemci yaz (arkadaşla kahve içerken konuşur gibi).',
    '- Cümleler küçük harfle başlayabilir; kasıntı edebi veya kurumsal dil YASAK.',
    '- SIFIR emoji. SIFIR çift ünlem (!!). SIFIR URL/link.',
    '- "Harika", "Muhteşem", "Keşfet", "Hemen tıkla", "Yeni nesil deneyim", "Hayatının aşkı" gibi AI/reklam klişeleri KESİNLİKLE YASAK.',
    '- En sonda bir boş satır bırakıp tam olarak 2 tane sade, küçük harfli, konuyla alakalı Türkçe hashtag ekle (ör: #ilişkiler #budevir veya #kırmızıçizgi #tanışma).',
    '- Toplam uzunluk (hashtagler dahil) 90 ile 245 karakter arasında olsun (asla 270 karakteri geçme).',
    '- Yalnızca postun ham metnini döndür; açıklama, tırnak veya madde işareti yazma.',
    '',
    'GERÇEK TON ÖRNEKLERİ (kopyalama, sadece doğallığını yakala):',
    '1) haftalarca konuşup buluşunca en temel konuda alakasız çıktığını fark etmek kadar yorucu bi şey yok gerçekten. baştan net olmak varken niye herkes birbirinin vaktini yiyor anlamıyorum.\n\n#ilişkiler #budevir',
    '2) eski sevgilisiyle hâlâ yakın arkadaş olan biriyle devam edilir mi sizce yoksa direkt kırmızı çizgi mi? ben baştan elerim şahsen.\n\n#kırmızıçizgi #ilişkiler',
    '3) yaş biraz ilerleyince heyecandan çok huzur aramaya başlıyorsun. yanında telefonu kapatıp rahatça susabildiğin biri varsa olay bitmiştir.\n\n#hayat #budevir',
  ].join('\n');

  const safeTopic = customTopic
    ? String(customTopic).replace(/[\r\n\t]+/g, ' ').replace(/"/g, "'").trim().slice(0, 120)
    : '';
  const directive = safeTopic
    ? `Kullanıcının istediği özel konu: "${safeTopic}". Bu konu üzerine tamamen doğal, insan ağzıyla kısa bir X postu yaz.`
    : `Kategori: ${category}\nYönerge: ${CATEGORY_HINTS[category]}`;

  const userPrompt = [
    directive,
    `Saat atmosferi: ${timeVibe}`,
    recentTexts.length > 0
      ? `Son yazılanlara benzemesin (farklı açı ve cümle yapısı seç):\n- ${recentTexts.join('\n- ')}`
      : '',
    'Şimdi tek bir doğal X postu yaz (en altta 2 sade küçük harf hashtag ile):',
  ]
    .filter(Boolean)
    .join('\n\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const generationConfig = {
    temperature: 0.95,
    maxOutputTokens: 800,
    ...(model.includes('2.5-flash') ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
  };

  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': geminiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig,
        }),
        signal: AbortSignal.timeout(20_000),
      });

      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        throw new Error(data?.error?.message || `Gemini HTTP ${resp.status}`);
      }

      const firstCandidate = data?.candidates?.[0];
      if (!firstCandidate) {
        const blockReason = data?.promptFeedback?.blockReason || 'Boş aday yanıtı';
        lastError = new Error(`Gemini yanıt üretmedi (${blockReason})`);
        continue;
      }
      if (firstCandidate?.finishReason && firstCandidate.finishReason !== 'STOP') {
        lastError = new Error(`Gemini yanıtı tamamlanmadı (${firstCandidate.finishReason})`);
        continue;
      }

      const rawText = firstCandidate?.content?.parts
        ?.filter((p) => !p.thought && typeof p.text === 'string')
        .map((p) => p.text)
        .join('\n');
      const cleaned = cleanAiText(rawText, category);
      const lower = cleaned.toLocaleLowerCase('tr-TR');
      if (AI_BANNED_PHRASES.some((p) => lower.includes(p))) {
        lastError = new Error('AI klişe ifadesi filtrelendi');
        continue;
      }

      const draftId = `ai-${crypto.randomBytes(4).toString('hex')}`;
      const candidate = {
        id: draftId,
        source: 'ai',
        category,
        text: cleaned,
        ...(category === 'budevir_hikaye'
          ? { replyText: REPLY_VARIANTS[crypto.randomInt(0, REPLY_VARIANTS.length)] }
          : {}),
        createdAt: new Date().toISOString(),
      };

      const errs = validatePostItem(candidate);
      if (errs.length === 0) {
        return candidate;
      }
      lastError = new Error(errs.join('; '));
    } catch (err) {
      lastError = err;
    }
  }

  console.error('[BUDEVİR AI] Gemini üretimi başarısız, yedek kuyruğa geçildi:', lastError?.message);
  const fallback = pickRandomFallbackDraft(state, { preferredCategory, excludeIds });
  if (fallback) {
    if (customTopic) {
      fallback.customTopicFallback = true;
      fallback.fallbackReason = lastError?.message || 'Gemini AI geçici olarak yanıt vermedi';
    }
    return fallback;
  }
  throw lastError || new Error('AI taslak üretemedi ve yedek kuyruk boş.');
}
