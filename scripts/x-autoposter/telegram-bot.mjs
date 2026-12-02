#!/usr/bin/env node
// =============================================================================
// BUDEVİR — TELEGRAM ONAYLI X (TWITTER) ASİSTAN BOTU (7/24 LONG-POLLING)
// Kullanım:
//   node scripts/x-autoposter/telegram-bot.mjs --whoami            (Chat ID öğren)
//   node scripts/x-autoposter/telegram-bot.mjs --send-daily-brief  (3 günlük taslak yolla)
//   node scripts/x-autoposter/telegram-bot.mjs                     (7/24 dinleme modu)
// =============================================================================

import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getActiveXAuthMode, publishTweetUnified } from './x-client.mjs';
import { generateDraftWithAiOrFallback } from './ai-generator.mjs';
import {
  getIstanbulDateKey,
  loadEnvFileIfPresent,
  mutateStateLocked,
  readFallbackQueue,
  readState,
  validatePostItem,
} from './state-store.mjs';
import {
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
  ozel: 'Senin Yazın',
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatDraftMessage(draft, headerLabel = 'Yeni X Taslağı') {
  const catName = CATEGORY_TITLES[draft.category] || draft.category || 'Genel';
  const sourceTag =
    draft.source === 'ai'
      ? 'AI Üretimi'
      : draft.source === 'manual'
      ? 'Senin Metnin'
      : 'Yedek Kuyruk';

  const lines = [
    `${headerLabel} · ${catName} (${sourceTag})`,
    `Karakter: ${draft.text.length}/280`,
    '',
    draft.text,
  ];
  if (draft.replyText) {
    lines.push('', `↳ Alt yanıt (45–85 sn sonra): ${draft.replyText}`);
  }
  return lines.join('\n');
}

function buildDraftKeyboard(draftId) {
  return {
    inline_keyboard: [
      [
        { text: 'Kuyruğa Al', callback_data: `approve:${draftId}` },
        { text: 'Hemen At', callback_data: `now:${draftId}` },
      ],
      [
        { text: 'Yeniden Yaz', callback_data: `regen:${draftId}` },
        { text: 'İptal', callback_data: `reject:${draftId}` },
      ],
    ],
  };
}

function savePendingDraft(draft) {
  mutateStateLocked((state) => {
    state.pendingDrafts[draft.id] = draft;
    // 40'tan fazla bekleyen eski taslak birikmesin
    const entries = Object.entries(state.pendingDrafts).sort((a, b) =>
      String(a[1]?.createdAt || '').localeCompare(String(b[1]?.createdAt || ''))
    );
    while (entries.length > 40) {
      const oldest = entries.shift();
      if (oldest) delete state.pendingDrafts[oldest[0]];
    }
  });
}

async function sendBatchDrafts(token, chatId, count = 3, titlePrefix = 'Günlük Taslak') {
  const batchCategories =
    count === 3 ? ['gozlem', 'soru', 'kirmizi_cizgi'] : [null];
  // 4 günde bir 3. taslağı doğal kurucu notu yap
  if (count === 3 && crypto.randomInt(0, 4) === 0) {
    batchCategories[2] = 'budevir_hikaye';
  }

  const usedSourceIds = new Set();
  for (let i = 0; i < count; i++) {
    const state = readState();
    const draft = await generateDraftWithAiOrFallback(state, {
      preferredCategory: batchCategories[i] || null,
      excludeIds: usedSourceIds,
    });
    if (draft.sourceId) usedSourceIds.add(draft.sourceId);
    savePendingDraft(draft);

    const label = count > 1 ? `${titlePrefix} #${i + 1}/${count}` : titlePrefix;
    await tgSendMessage(token, chatId, formatDraftMessage(draft, label), {
      replyMarkup: buildDraftKeyboard(draft.id),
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
  const maxPerDay = Math.max(1, Math.min(5, Number(process.env.X_MAX_PER_DAY || 3)));
  const aiActive = Boolean((process.env.GEMINI_API_KEY || '').trim());
  const fallbackOn = process.env.X_FALLBACK_TO_QUEUE !== 'false';

  const lines = [
    `BuDevir X Durum Özeti (${todayKey})`,
    '',
    `Bugün atılan: ${todayCount} / ${maxPerDay}`,
    `Onaylı kuyruk (öncelikli): ${(state.approvedQueue || []).length} post`,
    `Yedek 60'lık kuyrukta kalan: ${fallbackRemaining} post`,
    `Yedek kuyruk modu: ${fallbackOn ? 'Açık (onaylamazsan yedekten atar)' : 'Kapalı (yalnızca onaylılar)'}`,
    `Gemini AI üretimi: ${aiActive ? 'Aktif' : 'Kapalı (yedek kuyruktan taslak verir)'}`,
    `X Bağlantısı: ${getActiveXAuthMode()}`,
    state.lastPostedAt ? `Son paylaşım: ${state.lastPostedAt}` : 'Henüz paylaşım yapılmadı.',
  ];
  await tgSendMessage(token, chatId, lines.join('\n'));
}

async function handleQueueCommand(token, chatId) {
  const state = readState();
  const approved = state.approvedQueue || [];
  if (approved.length === 0) {
    await tgSendMessage(
      token,
      chatId,
      'Onaylı kuyruk şu an boş. /taslaklar veya /yeni yazarak taslak üretebilir, /yaz <metin> ile kendi tweetini ekleyebilirsin.'
    );
    return;
  }
  const lines = [`Onaylı Kuyruk (${approved.length} post):`, ''];
  approved.slice(0, 8).forEach((item, idx) => {
    lines.push(`${idx + 1}) ${item.text}`);
  });
  await tgSendMessage(token, chatId, lines.join('\n'));
}

async function handleCustomWriteCommand(token, chatId, rawText) {
  const text = String(rawText || '').trim();
  if (!text) {
    await tgSendMessage(
      token,
      chatId,
      'Kullanım: /yaz <tweet metnin>\nÖrnek: /yaz bu devirde iyi bir insan bulmak gerçekten zor.'
    );
    return;
  }

  const draft = {
    id: `mn-${crypto.randomBytes(4).toString('hex')}`,
    source: 'manual',
    category: 'ozel',
    text,
    createdAt: new Date().toISOString(),
  };

  if (text.length < 15 || text.length > 280) {
    await tgSendMessage(
      token,
      chatId,
      `Metin uzunluğu 15–280 karakter arasında olmalı (şu an ${text.length} karakter).`
    );
    return;
  }

  savePendingDraft(draft);
  await tgSendMessage(token, chatId, formatDraftMessage(draft, 'Özel Taslak'), {
    replyMarkup: buildDraftKeyboard(draft.id),
  });
}

async function handleCallbackQuery(token, adminChatId, cq) {
  const fromChatId = String(cq.message?.chat?.id || '');
  if (fromChatId !== String(adminChatId)) {
    return;
  }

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
    await tgAnswerCallbackQuery(token, cq.id, 'Bu taslak zaten işlenmiş veya süresi dolmuş.');
    return;
  }

  if (action === 'reject') {
    mutateStateLocked((s) => {
      delete s.pendingDrafts[draftId];
    });
    await tgAnswerCallbackQuery(token, cq.id, 'İptal edildi.');
    await tgEditMessageText(token, adminChatId, messageId, `İptal edildi.\n\n${draft.text}`);
    return;
  }

  if (action === 'regen') {
    await tgAnswerCallbackQuery(token, cq.id, 'Yeni taslak yazılıyor...');
    try {
      const nextDraft = await generateDraftWithAiOrFallback(readState(), {
        preferredCategory: draft.category === 'ozel' ? null : draft.category,
        excludeIds: new Set([draft.sourceId].filter(Boolean)),
      });
      nextDraft.id = draftId; // Aynı kart üzerinde güncellensin
      savePendingDraft(nextDraft);
      await tgEditMessageText(
        token,
        adminChatId,
        messageId,
        formatDraftMessage(nextDraft, 'Yenilenmiş Taslak'),
        { replyMarkup: buildDraftKeyboard(draftId) }
      );
    } catch (err) {
      await tgSendMessage(token, adminChatId, `Yeni taslak üretilemedi: ${err.message}`);
    }
    return;
  }

  if (action === 'approve') {
    let queuePos = 1;
    mutateStateLocked((s) => {
      const target = s.pendingDrafts[draftId];
      if (!target) return;
      delete s.pendingDrafts[draftId];
      s.approvedQueue.push({
        ...target,
        approvedAt: new Date().toISOString(),
      });
      queuePos = s.approvedQueue.length;
    });
    await tgAnswerCallbackQuery(token, cq.id, `Onaylandı (Sıra #${queuePos})`);
    await tgEditMessageText(
      token,
      adminChatId,
      messageId,
      `Onaylandı — sıradaki doğal saatte X'e atılacak (Sıra #${queuePos}).\n\n${draft.text}`
    );
    return;
  }

  if (action === 'now') {
    const errs = validatePostItem(draft);
    if (errs.length > 0 && draft.source !== 'manual') {
      await tgAnswerCallbackQuery(token, cq.id, `Doğrulama hatası: ${errs[0]}`);
      return;
    }
    await tgAnswerCallbackQuery(token, cq.id, "X'te paylaşılıyor...");
    try {
      const published = await publishTweetUnified({ text: draft.text });

      let replyTweetId = null;
      if (draft.replyText) {
        await sleep(5_000);
        try {
          const replyRes = await publishTweetUnified({
            text: draft.replyText,
            replyToTweetId: published.id,
          });
          replyTweetId = replyRes.id;
        } catch {
          // Ana tweet yayında
        }
      }

      const todayKey = getIstanbulDateKey();
      mutateStateLocked((s) => {
        delete s.pendingDrafts[draftId];
        const trackId = draft.sourceId || draft.id;
        if (!s.postedIds.includes(trackId)) s.postedIds.push(trackId);
        s.dailyCounts[todayKey] = Number(s.dailyCounts[todayKey] || 0) + 1;
        s.lastPostedAt = new Date().toISOString();
        s.history.push({
          id: trackId,
          text: draft.text,
          tweetId: published.id,
          replyTweetId,
          postedAt: s.lastPostedAt,
        });
        if (s.history.length > 200) s.history = s.history.slice(-200);
      });

      await tgEditMessageText(
        token,
        adminChatId,
        messageId,
        `X'te yayında!\nhttps://x.com/i/status/${published.id}\n\n${draft.text}`
      );
    } catch (err) {
      await tgSendMessage(token, adminChatId, `X paylaşım hatası: ${err.message}`);
    }
  }
}

async function handleTextMessage(token, adminChatId, msg) {
  const fromChatId = String(msg.chat?.id || '');
  if (fromChatId !== String(adminChatId)) {
    // Yetkisiz kişileri tamamen yoksay
    return;
  }

  const text = String(msg.text || '').trim();
  if (!text) return;

  if (text === '/start' || text === '/yardim' || text === '/help') {
    await tgSendMessage(
      token,
      adminChatId,
      [
        'BuDevir X Asistanı hazır.',
        '',
        'Komutlar:',
        '/taslaklar — 3 yeni taslak üret ve onaya sun',
        '/yeni — 1 yeni taslak üret',
        '/yaz <metnin> — Kendi yazdığın postu onay kartına çevir',
        '/kuyruk — Onaylanıp sırasını bekleyen postları gör',
        '/durum — Günlük istatistik ve kuyruk durumu',
      ].join('\n')
    );
    return;
  }

  if (text === '/durum' || text === '/status') {
    await handleStatusCommand(token, adminChatId);
    return;
  }

  if (text === '/kuyruk') {
    await handleQueueCommand(token, adminChatId);
    return;
  }

  if (text === '/yeni') {
    await sendBatchDrafts(token, adminChatId, 1, 'Yeni Taslak');
    return;
  }

  if (text === '/taslaklar') {
    await sendBatchDrafts(token, adminChatId, 3, 'Günün Taslağı');
    return;
  }

  if (text.startsWith('/yaz')) {
    const customBody = text.replace(/^\/yaz(@\w+)?\s*/i, '');
    await handleCustomWriteCommand(token, adminChatId, customBody);
    return;
  }

  // Komut olmadan düz metin yazıldıysa doğrudan özel taslak kartı oluştur
  if (!text.startsWith('/')) {
    await handleCustomWriteCommand(token, adminChatId, text);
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

async function runDailyBrief() {
  const { token, adminChatId } = getTelegramConfig({ requireChatId: true });
  const todayKey = getIstanbulDateKey();
  const state = readState();
  if (state.lastBriefDate === todayKey && !process.argv.includes('--force')) {
    console.log(`[BUDEVİR TG] Bugünün (${todayKey}) taslakları zaten gönderilmiş.`);
    return;
  }

  await tgSendMessage(
    token,
    adminChatId,
    `Günaydın! Bugün (${todayKey}) için 3 yeni X taslağı hazırladım. Beğendiklerini "Kuyruğa Al" dersen gün içinde doğal saatlerde otomatik paylaşılır:`
  );
  await sendBatchDrafts(token, adminChatId, 3, 'Günün Taslağı');
  mutateStateLocked((s) => {
    s.lastBriefDate = todayKey;
  });
  console.log(`[BUDEVİR TG] ${todayKey} için 3 taslak gönderildi.`);
}

async function runPollingLoop() {
  const { token, adminChatId } = getTelegramConfig({ requireChatId: true });
  console.log(`[BUDEVİR TG] Onay botu 7/24 dinlemeye başladı (Admin Chat ID: ${adminChatId}).`);

  let running = true;
  const stop = () => {
    running = false;
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);

  let offset = readState().telegramUpdateOffset || 0;

  while (running) {
    try {
      const updates = await tgGetUpdates(token, offset, 25);
      for (const u of updates || []) {
        offset = Number(u.update_id) + 1;
        mutateStateLocked((s) => {
          s.telegramUpdateOffset = offset;
        });

        if (u.callback_query) {
          await handleCallbackQuery(token, adminChatId, u.callback_query);
        } else if (u.message) {
          await handleTextMessage(token, adminChatId, u.message);
        }
      }
    } catch (err) {
      if (!running) break;
      console.error('[BUDEVİR TG] Polling hatası (5 sn sonra tekrar):', err.message);
      await sleep(5_000);
    }
  }
  console.log('[BUDEVİR TG] Bot temiz şekilde durduruldu.');
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has('--whoami')) {
    await runWhoami();
    return;
  }
  if (args.has('--send-daily-brief')) {
    await runDailyBrief();
    return;
  }
  await runPollingLoop();
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  main().catch((err) => {
    console.error('[BUDEVİR TG HATA]', err.message);
    process.exit(1);
  });
}
