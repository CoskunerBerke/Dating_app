// =============================================================================
// BUDEVİR — BERKE ÜSLUPLU AI POST ÜRETİCİ (GEMINI REST API + KUYRUK YEDEĞİ)
// Sıfır harici npm bağımlılığı: yalnızca Node.js yerleşik fetch + crypto kullanır.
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
    'Günlük modern tanışma, flört ve ilişkiler üzerine gerçekçi, samimi ve kısa bir gözlem yaz. Asla site reklamı veya link verme.',
  soru:
    'X kullanıcılarının cevap yazmak isteyeceği, ilişkiler veya tanışma ritmi hakkında doğal ve tartışma başlatan kısa bir soru sor. Asla site reklamı veya link verme.',
  kirmizi_cizgi:
    'İlişkide kırmızı çizgiler (sigara, eski sevgili, şeffaflık, kıskançlık sınırı, iletişim tarzı, hafta sonu enerjisi vb.) üzerine dürüst, net ve sakin bir yorum yaz. Asla site reklamı verme.',
  budevir_hikaye:
    'Kendi tanışma platformunu (BuDevir) sıfırdan kuran genç bir kurucunun reklam kokmayan, içten ve sade bir notunu yaz (ör. fotoğraf kaydırmaca yerine 9 net soru ve kırmızı çizgi mantığı, sıfır reklam/takip, karşılıklı onay). Metnin içine URL yazma; linki biz alt yanıt olarak ayrı ekleyeceğiz.',
};

const REPLY_VARIANTS = [
  'merak edenler için: https://budevir.com',
  'nasıl çalıştığına bakmak isteyenler için: https://budevir.com',
  'denemek isteyenler buradan bakabilir: https://budevir.com',
  'https://budevir.com',
];

function cleanAiText(raw) {
  let s = String(raw || '').trim();
  // Başta/sonda tırnak veya markdown kod bloğu varsa temizle
  s = s.replace(/^```[\s\S]*?\n/, '').replace(/```$/, '').trim();
  s = s.replace(/^["'«“]+|["'»”]+$/g, '').trim();
  // Tek satıra/sade boşluklara indirge
  s = s.replace(/\s+/g, ' ').trim();
  // Yasaklı AI kalıntılarını temizle (hashtag, emoji, çoklu ünlem)
  s = s.replace(/#[a-zA-Z0-9_ğüşıöçĞÜŞİÖÇ]+/g, '').trim();
  s = s.replace(/\p{Extended_Pictographic}/gu, '').trim();
  s = s.replace(/!!+/g, '.').trim();
  s = s.replace(/\s+/g, ' ').trim();
  return s;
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

export function pickNextFallbackDraft(state, excludeIds = new Set()) {
  const queue = readFallbackQueue();
  const used = new Set([
    ...(state.postedIds || []),
    ...(state.approvedQueue || []).map((x) => x.sourceId || x.id),
    ...Object.values(state.pendingDrafts || {}).map((x) => x.sourceId || x.id),
    ...excludeIds,
  ]);
  const next = queue.find((item) => !used.has(item.id));
  if (!next) return null;
  return {
    id: `dr-${crypto.randomBytes(4).toString('hex')}`,
    sourceId: next.id,
    source: 'kuyruk',
    category: next.category,
    text: next.text,
    ...(next.replyText ? { replyText: next.replyText } : {}),
    createdAt: new Date().toISOString(),
  };
}

export async function generateDraftWithAiOrFallback(
  state,
  { preferredCategory = null, excludeIds = new Set() } = {}
) {
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const category = pickCategory(preferredCategory);

  if (!geminiKey) {
    const fb = pickNextFallbackDraft(state, excludeIds);
    if (!fb) {
      throw new Error('GEMINI_API_KEY tanımlı değil ve yedek kuyrukta bekleyen post kalmadı.');
    }
    return fb;
  }

  const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
  const hour = getIstanbulHour();
  const timeVibe =
    hour < 12 ? 'sabah kahvesi havası' : hour < 19 ? 'gün içi sohbet havası' : 'gece sakin düşünce havası';

  const recentTexts = [
    ...(state.history || []).slice(-12).map((h) => h.text).filter(Boolean),
    ...(state.approvedQueue || []).slice(-6).map((a) => a.text).filter(Boolean),
    ...Object.values(state.pendingDrafts || {})
      .slice(-6)
      .map((d) => d.text)
      .filter(Boolean),
  ];

  const systemPrompt = [
    'Sen 24 yaşında, İstanbul/İzmir çevresinde yaşayan, kendi sade tanışma sitesini (BuDevir) kurmuş gerçek bir Türk girişimcisin.',
    'X (Twitter) için TEK BİR doğal Türkçe post yazacaksın.',
    '',
    'KESİN ÜSLUP KURALLARI:',
    '- Doğrudan, süssüz, samimi, gerçekçi ve hafif gözlemci yaz (arkadaş grubunda dertleşir gibi).',
    '- Cümleler çoğunlukla küçük harfle başlayabilir veya sade noktalama kullanabilir; kasıntı kurumsal dil YASAK.',
    '- SIFIR emoji. SIFIR hashtag (#). SIFIR çift ünlem (!!). SIFIR URL/link.',
    '- "Harika", "Muhteşem", "Keşfet", "Hemen tıkla", "Yeni nesil deneyim" gibi yapay zeka/pazarlama klişeleri KESİNLİKLE YASAK.',
    '- Uzunluk 75 ile 235 karakter arasında olsun (asla 260 karakteri geçme).',
    '- Yalnızca postun ham metnini döndür; açıklama, tırnak, madde işareti yazma.',
    '',
    'TON ÖRNEKLERİ (bunları kopyalama, sadece ruhunu yakala):',
    '1) haftalarca konuşup buluşunca en temel konuda alakasız çıktığını fark etmek kadar yorucu bi şey yok gerçekten. baştan net olmak varken niye herkes birbirinin vaktini yiyor anlamıyorum.',
    '2) eski sevgilisiyle hâlâ yakın arkadaş olan biriyle devam edilir mi sizce yoksa direkt kırmızı çizgi mi? ben baştan elerim şahsen.',
    '3) yaş biraz ilerleyince heyecandan çok huzur aramaya başlıyorsun. yanında telefonu kapatıp rahatça susabildiğin biri varsa olay bitmiştir.',
  ].join('\n');

  const userPrompt = [
    `Kategori: ${category}`,
    `Yönerge: ${CATEGORY_HINTS[category]}`,
    `Saat atmosferi: ${timeVibe}`,
    recentTexts.length > 0
      ? `Son yazılanlara benzemesin (farklı açı seç):\n- ${recentTexts.join('\n- ')}`
      : '',
    'Şimdi tek bir doğal X postu yaz:',
  ]
    .filter(Boolean)
    .join('\n\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(geminiKey)}`;

  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.92,
            maxOutputTokens: 220,
          },
        }),
        signal: AbortSignal.timeout(20_000),
      });

      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data?.error?.message || `Gemini HTTP ${resp.status}`);
      }

      const rawText = data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join(' ');
      const cleaned = cleanAiText(rawText);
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

  // Gemini başarısız olursa sessizce yedek 60'lık kuyruktan kaliteli bir taslak ver
  const fallback = pickNextFallbackDraft(state, excludeIds);
  if (fallback) {
    return fallback;
  }
  throw lastError || new Error('AI taslak üretemedi ve yedek kuyruk boş.');
}
