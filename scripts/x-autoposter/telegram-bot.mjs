#!/usr/bin/env node
// =============================================================================
// BUDEVİR — 0 TL TELEGRAM X TASLAK ASİSTANI (TEK DOKUNUŞLA KOPYALA & X'TE AÇ)
// Kullanım:
//   node scripts/x-autoposter/telegram-bot.mjs --whoami            (Chat ID öğren)
//   node scripts/x-autoposter/telegram-bot.mjs --send-slot         (1 taze taslak yolla - günde 3x cron)
//   node scripts/x-autoposter/telegram-bot.mjs --send-daily-brief  (3 taze taslak yolla)
//   node scripts/x-autoposter/telegram-bot.mjs                     (7/24 dinleme modu)
// =============================================================================

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateDraftWithAiOrFallback } from './ai-generator.mjs';
import {
  getIstanbulDateKey,
  getIstanbulHour,
  loadEnvFileIfPresent,
  mutateStateLocked,
  readFallbackQueue,
  readState,
} from './state-store.mjs';
import {
  escapeTelegramHtml,
  getTelegramConfig,
  tgAnswerCallbackQuery,
  tgEditMessageText,
  tgGetUpdates,
  tgSendMessage,
} from './telegram-api.mjs';

loadEnvFileIfPresent();

const __filename = fileURLToPath(import.meta.url);

const CATEGORY_TITLES = {
  gozlem: 'Gözlem',
  soru: 'Sohbet / Soru',
  kirmizi_cizgi: 'Kırmızı Çizgi',
  budevir_hikaye: 'BuDevir Notu',
  ozel: 'Özel Konu',
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeErrorText(err) {
  return String(err?.message || 'Bilinmeyen hata').replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot[REDACTED]');
}

function encodeRfc3986(str) {
  return encodeURIComponent(String(str || '')).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

export function buildXComposeIntentUrl(text) {
  return `https://x.com/intent/tweet?text=${encodeRfc3986(text)}`;
}

export function formatDraftHtml(draft, headerLabel = 'Yeni X Taslağı') {
  const catName = CATEGORY_TITLES[draft.category] || draft.category || 'Genel';
  const sourceTag = draft.source === 'ai' ? 'AI' : 'Hazır Havuz';

  const lines = [
    `<b>${escapeTelegramHtml(headerLabel)}</b> · ${escapeTelegramHtml(catName)} (${sourceTag} · ${draft.text.length}/280)`,
    '',
    `<code>${escapeTelegramHtml(draft.text)}</code>`,
    '',
    '<i>Metne tek dokunuşla kopyala veya X’te Aç butonuna bas.</i>',
  ];

  if (draft.customTopicFallback) {
    lines.push(
      '',
      `<i>Not: Gemini AI şu an kullanılamadığı için özel konu yerine hazır havuzdan taze bir taslak seçildi.</i>`
    );
  }

  if (draft.replyText) {
    lines.push(
      '',
      `<b>Alt yanıt (istersen 1 dk sonra altına ekle):</b>`,
      `<code>${escapeTelegramHtml(draft.replyText)}</code>`
    );
  }
  return lines.join('\n');
}

function buildDraftKeyboard(draft) {
  const intentUrl = buildXComposeIntentUrl(draft.text);
  const topRow =
    intentUrl.length <= 1024
      ? [
          { text: "X'te Aç & Paylaş", url: intentUrl },
          { text: 'Yeniden Yaz', callback_data: `regen:${draft.id}` },
        ]
      : [{ text: 'Yeniden Yaz', callback_data: `regen:${draft.id}` }];

  return {
    inline_keyboard: [
      topRow,
      [
        { text: 'Paylaştım', callback_data: `done:${draft.id}` },
        { text: 'Geç', callback_data: `reject:${draft.id}` },
      ],
    ],
  };
}

async function safeEditMessageText(token, chatId, messageId, text, opts = {}) {
  try {
    await tgEditMessageText(token, chatId, messageId, text, opts);
  } catch (err) {
    const msg = String(err?.message || '');
    if (msg.includes('message is not modified') || msg.includes('message to edit not found')) {
      return;
    }
    throw err;
  }
}

function savePendingDraft(draft) {
  mutateStateLocked((state) => {
    state.pendingDrafts[draft.id] = draft;
    const entries = Object.entries(state.pendingDrafts).sort((a, b) =>
      String(a[1]?.createdAt || '').localeCompare(String(b[1]?.createdAt || ''))
    );
    while (entries.length > 40) {
      const oldest = entries.shift();
      if (oldest) delete state.pendingDrafts[oldest[0]];
    }
  });
}

async function sendDrafts(
  token,
  chatId,
  { count = 1, titlePrefix = 'Yeni X Taslağı', customTopic = null } = {}
) {
  const batchCategories =
    count === 3 ? ['gozlem', 'soru', 'kirmizi_cizgi'] : [null];
  if (count === 3 && crypto.randomInt(0, 3) === 0) {
    batchCategories[2] = 'budevir_hikaye';
  }

  const usedSourceIds = new Set();
  for (let i = 0; i < count; i++) {
    const state = readState();
    const draft = await generateDraftWithAiOrFallback(state, {
      preferredCategory: customTopic ? null : batchCategories[i] || null,
      customTopic,
      excludeIds: usedSourceIds,
    });
    if (draft.sourceId) usedSourceIds.add(draft.sourceId);
    if (customTopic) draft.customTopic = customTopic;
    savePendingDraft(draft);

    const effectivePrefix = draft.customTopicFallback ? 'Yedek Havuz Taslağı' : titlePrefix;
    const label = count > 1 ? `${effectivePrefix} #${i + 1}/${count}` : effectivePrefix;
    await tgSendMessage(token, chatId, formatDraftHtml(draft, label), {
      parseMode: 'HTML',
      replyMarkup: buildDraftKeyboard(draft),
    });
    if (i < count - 1) await sleep(500);
  }
}

async function handleStatusCommand(token, chatId) {
  const state = readState();
  const fallbackQueue = readFallbackQueue();
  const postedSet = new Set(state.postedIds || []);
  const fallbackRemaining = fallbackQueue.filter((q) => !postedSet.has(q.id)).length;
  const todayKey = getIstanbulDateKey();
  const todayCount = Number(state.dailyCounts?.[todayKey] || 0);
  const aiActive = Boolean((process.env.GEMINI_API_KEY || '').trim());
  const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();

  const lines = [
    `<b>BuDevir X Taslak Asistanı (${todayKey})</b>`,
    '',
    `Mod: 0 TL Tek Dokunuş Kopyala / X'te Aç`,
    `Bugün paylaştığın: ${todayCount} post`,
    `Toplam kayıtlı paylaşım: ${(state.history || []).length} post`,
    `Yedek havuzda taze kalan: ${fallbackRemaining} / ${fallbackQueue.length}`,
    `Gemini AI: ${aiActive ? `Aktif (${escapeTelegramHtml(model)})` : 'Kapalı (Yedek havuz)'}`,
    `Otomatik bildirim saatleri: 10:30 · 16:30 · 21:30 (İstanbul)`,
  ];
  await tgSendMessage(token, chatId, lines.join('\n'), { parseMode: 'HTML' });
}

async function handleCallbackQuery(token, adminChatId, cq) {
  const fromChatId = String(cq.message?.chat?.id || '');
  if (fromChatId !== String(adminChatId)) return;

  const data = String(cq.data || '');
  const [action, draftId] = data.split(':');
  const messageId = cq.message?.message_id;

  if (!action || !draftId || !messageId) {
    await tgAnswerCallbackQuery(token, cq.id, 'Geçersiz işlem.');
    return;
  }

  const currentState = readState();
  const draft = currentState.pendingDrafts?.[draftId];
  if (!draft) {
    await tgAnswerCallbackQuery(token, cq.id, 'Bu taslak zaten işlendi.');
    return;
  }

  if (action === 'reject') {
    const { result: existed } = mutateStateLocked((s) => {
      if (!s.pendingDrafts[draftId]) return false;
      delete s.pendingDrafts[draftId];
      return true;
    });
    if (!existed) {
      await tgAnswerCallbackQuery(token, cq.id, 'Bu taslak zaten işlendi.');
      return;
    }
    await tgAnswerCallbackQuery(token, cq.id, 'Geçildi.');
    await safeEditMessageText(
      token,
      adminChatId,
      messageId,
      `<i>Geçildi.</i>\n\n${escapeTelegramHtml(draft.text)}`,
      { parseMode: 'HTML' }
    );
    return;
  }

  if (action === 'done') {
    const todayKey = getIstanbulDateKey();
    const { result: committed } = mutateStateLocked((s) => {
      const liveDraft = s.pendingDrafts[draftId];
      if (!liveDraft) return null;
      delete s.pendingDrafts[draftId];
      const trackId = liveDraft.sourceId || liveDraft.id;
      if (liveDraft.sourceId && !s.postedIds.includes(liveDraft.sourceId)) {
        s.postedIds.push(liveDraft.sourceId);
      }
      s.dailyCounts[todayKey] = Number(s.dailyCounts[todayKey] || 0) + 1;
      const dateKeys = Object.keys(s.dailyCounts).sort();
      while (dateKeys.length > 30) {
        const oldest = dateKeys.shift();
        if (oldest) delete s.dailyCounts[oldest];
      }
      s.lastPostedAt = new Date().toISOString();
      s.history.push({
        id: trackId,
        text: liveDraft.text,
        origin: 'manual_copy',
        postedAt: s.lastPostedAt,
      });
      if (s.history.length > 200) s.history = s.history.slice(-200);
      return liveDraft;
    });
    if (!committed) {
      await tgAnswerCallbackQuery(token, cq.id, 'Bu taslak zaten işlendi.');
      return;
    }
    await tgAnswerCallbackQuery(token, cq.id, 'Kaydedildi, bir daha tekrar edilmez.');
    await safeEditMessageText(
      token,
      adminChatId,
      messageId,
      `<b>Paylaşıldı olarak işaretlendi</b> (tekrar üretilmeyecek).\n\n<code>${escapeTelegramHtml(
        committed.text
      )}</code>`,
      { parseMode: 'HTML' }
    );
    return;
  }

  if (action === 'regen') {
    await tgAnswerCallbackQuery(token, cq.id, 'Yeni taslak yazılıyor...');
    try {
      const prevSeen = Array.isArray(draft.seenSourceIds) ? draft.seenSourceIds : [];
      const excludeSet = new Set([...prevSeen, draft.sourceId].filter(Boolean));
      const nextDraft = await generateDraftWithAiOrFallback(readState(), {
        preferredCategory: draft.customTopic ? null : draft.category === 'ozel' ? null : draft.category,
        customTopic: draft.customTopic || null,
        excludeIds: excludeSet,
      });
      nextDraft.id = draftId;
      if (draft.customTopic) nextDraft.customTopic = draft.customTopic;
      nextDraft.seenSourceIds = Array.from(
        new Set([...excludeSet, nextDraft.sourceId].filter(Boolean))
      ).slice(-15);

      const { result: saved } = mutateStateLocked((s) => {
        if (!s.pendingDrafts[draftId]) return false;
        s.pendingDrafts[draftId] = nextDraft;
        return true;
      });
      if (!saved) {
        // Üretim sırasında kullanıcı taslağı zaten 'Paylaştım' veya 'Geç' ile kapattıysa üzerine yazma
        return;
      }

      await safeEditMessageText(
        token,
        adminChatId,
        messageId,
        formatDraftHtml(nextDraft, 'Yenilenmiş Taslak'),
        {
          parseMode: 'HTML',
          replyMarkup: buildDraftKeyboard(nextDraft),
        }
      );
    } catch (err) {
      await tgSendMessage(token, adminChatId, `Yeni taslak üretilemedi: ${sanitizeErrorText(err)}`);
    }
  }
}

export const HELP_HTML_MESSAGE = [
  '<b>BuDevir X Taslak Asistanı hazır (0 TL).</b>',
  '',
  'Her gün <b>10:30 · 16:30 · 21:30</b> saatlerinde sana taze, doğal taslaklar yollarım. İstediğin an şunları yazabilirsin:',
  '',
  '/yeni — 1 rastgele doğal taslak üret',
  '/taslaklar — 3 farklı kategoriden taslak üret',
  '/konu &lt;konu&gt; — Yazdığın konuda doğal post üret (ör: /konu ilk buluşma hesabı)',
  '/durum — İstatistik ve AI durumu',
  '',
  '<i>İpucu: Direkt herhangi bir konu yazsan da o konuda taslak çıkarırım.</i>',
].join('\n');

async function handleTextMessage(token, adminChatId, msg) {
  const fromChatId = String(msg.chat?.id || '');
  if (fromChatId !== String(adminChatId)) return;

  const text = String(msg.text || '').trim();
  if (!text) return;

  try {
    if (/^\/(start|yard[iı]m|help)(?:@\w+)?$/i.test(text)) {
      await tgSendMessage(token, adminChatId, HELP_HTML_MESSAGE, { parseMode: 'HTML' });
      return;
    }

    if (/^\/(durum|status)(?:@\w+)?$/i.test(text)) {
      await handleStatusCommand(token, adminChatId);
      return;
    }

    if (/^\/yeni(?:@\w+)?$/i.test(text)) {
      await sendDrafts(token, adminChatId, { count: 1, titlePrefix: 'Taze X Taslağı' });
      return;
    }

    if (/^\/taslaklar(?:@\w+)?$/i.test(text)) {
      await sendDrafts(token, adminChatId, { count: 3, titlePrefix: 'Günün Taslağı' });
      return;
    }

    const konuMatch = text.match(/^\/konu(?:@\w+)?(?:\s+([\s\S]+))?$/i);
    if (konuMatch) {
      const topic = String(konuMatch[1] || '').trim().slice(0, 120);
      if (!topic) {
        await tgSendMessage(
          token,
          adminChatId,
          'Kullanım: /konu <konu>\nÖrnek: /konu ilk buluşmada telefona bakanlar'
        );
        return;
      }
      await sendDrafts(token, adminChatId, {
        count: 1,
        titlePrefix: 'Konuna Özel Taslak',
        customTopic: topic,
      });
      return;
    }

    // Bilinmeyen /komut yerine yalnızca düz metin geldiğinde konu olarak ele al
    if (!text.startsWith('/')) {
      await sendDrafts(token, adminChatId, {
        count: 1,
        titlePrefix: 'Konuna Özel Taslak',
        customTopic: text.slice(0, 120),
      });
    }
  } catch (err) {
    const safeMsg = sanitizeErrorText(err);
    console.error('[BUDEVİR TG] Komut işleme hatası:', safeMsg);
    await tgSendMessage(
      token,
      adminChatId,
      `İşlem tamamlanamadı: ${safeMsg}`
    ).catch(() => {});
  }
}

async function runWhoami() {
  const { token } = getTelegramConfig({ requireChatId: false });
  const updates = await tgGetUpdates(token, 0, 2);
  if (!updates || updates.length === 0) {
    console.log(
      'Henüz bota gelen mesaj yok. Önce Telegram uygulamasından kendi botuna /start yazıp 2 saniye sonra tekrar --whoami çalıştır.'
    );
    return;
  }
  const seen = new Map();
  for (const u of updates) {
    const chat = u.message?.chat || u.callback_query?.message?.chat;
    if (chat?.id) {
      seen.set(String(chat.id), {
        id: String(chat.id),
        username: chat.username || '-',
        firstName: chat.first_name || '-',
      });
    }
  }
  console.log('Botuna yazan sohbetler (kendi ID değerini TELEGRAM_ADMIN_CHAT_ID içine yaz):');
  for (const info of seen.values()) {
    console.log(`  TELEGRAM_ADMIN_CHAT_ID=${info.id}   (@${info.username} · ${info.firstName})`);
  }
}

async function runScheduledSlot() {
  const { token, adminChatId } = getTelegramConfig({ requireChatId: true });
  const hour = getIstanbulHour();
  const label =
    hour < 13
      ? 'Sabah X Taslağı'
      : hour < 19
      ? 'Öğleden Sonra X Taslağı'
      : 'Akşam X Taslağı';
  await sendDrafts(token, adminChatId, { count: 1, titlePrefix: label });
  console.log(`[BUDEVİR TG] Zamanlı taslak gönderildi (${label}).`);
}

async function runDailyBrief() {
  const { token, adminChatId } = getTelegramConfig({ requireChatId: true });
  const todayKey = getIstanbulDateKey();
  await sendDrafts(token, adminChatId, { count: 3, titlePrefix: 'Günün Taslağı' });
  mutateStateLocked((s) => {
    s.lastBriefDate = todayKey;
  });
  console.log(`[BUDEVİR TG] ${todayKey} için 3 taslak gönderildi.`);
}

async function runPollingLoop() {
  const { token, adminChatId } = getTelegramConfig({ requireChatId: true });
  console.log(
    `[BUDEVİR TG] 0-TL Taslak Asistanı 7/24 dinlemeye başladı (Admin Chat ID: ${adminChatId}).`
  );

  let running = true;
  const shutdownController = new AbortController();
  const stop = () => {
    running = false;
    shutdownController.abort();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);

  let offset = readState().telegramUpdateOffset || 0;

  while (running) {
    try {
      const updates = await tgGetUpdates(token, offset, 25, shutdownController.signal);
      for (const u of updates || []) {
        offset = Number(u.update_id) + 1;
        mutateStateLocked((s) => {
          s.telegramUpdateOffset = offset;
        });

        try {
          if (u.callback_query) {
            await handleCallbackQuery(token, adminChatId, u.callback_query);
          } else if (u.message) {
            await handleTextMessage(token, adminChatId, u.message);
          }
        } catch (handlerErr) {
          console.error('[BUDEVİR TG] Güncelleme işleme hatası:', handlerErr.message);
        }
      }
    } catch (err) {
      if (!running || shutdownController.signal.aborted) break;
      console.error('[BUDEVİR TG] Polling hatası (5 sn sonra tekrar):', err.message);
      await sleep(5_000);
    }
  }
  console.log('[BUDEVİR TG] Bot temiz şekilde durduruldu.');
}

const ALLOWED_CLI_FLAGS = new Set(['--whoami', '--send-slot', '--send-daily-brief']);

async function main() {
  const rawArgs = process.argv.slice(2);
  const unknownArgs = rawArgs.filter((a) => !ALLOWED_CLI_FLAGS.has(a));
  if (unknownArgs.length > 0) {
    throw new Error(
      `Bilinmeyen parametre: ${unknownArgs.join(', ')}. Geçerli seçenekler: --whoami, --send-slot, --send-daily-brief (veya parametresiz dinleme modu).`
    );
  }
  const args = new Set(rawArgs);
  if (args.has('--whoami')) {
    await runWhoami();
    return;
  }
  if (args.has('--send-slot')) {
    await runScheduledSlot();
    return;
  }
  if (args.has('--send-daily-brief')) {
    await runDailyBrief();
    return;
  }
  await runPollingLoop();
}

function resolveRealPathSafe(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

const isDirectRun =
  Boolean(process.argv[1]) && resolveRealPathSafe(process.argv[1]) === resolveRealPathSafe(__filename);
if (isDirectRun) {
  main().catch((err) => {
    console.error('[BUDEVİR TG HATA]', err.message);
    process.exit(1);
  });
}
