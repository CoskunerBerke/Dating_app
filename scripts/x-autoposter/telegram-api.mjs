// =============================================================================
// BUDEVİR — SAF NODE.JS TELEGRAM BOT API İSTEMCİSİ (SIFIR BAĞIMLILIK)
// =============================================================================

export function escapeTelegramHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function scrubBotToken(text) {
  return String(text || '').replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot[REDACTED]');
}

async function callTelegram(token, method, payload = {}, timeoutMs = 15_000, abortSignal = null) {
  const url = `https://api.telegram.org/bot${token}/${method}`;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const combinedSignal = abortSignal
    ? AbortSignal.any([timeoutSignal, abortSignal])
    : timeoutSignal;
  let resp;
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: combinedSignal,
    });
  } catch (err) {
    throw new Error(`Telegram ağ hatası (${method}): ${scrubBotToken(err?.message || 'bağlantı hatası')}`);
  }
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.ok) {
    throw new Error(
      `Telegram API hatası (${method} · HTTP ${resp.status}): ${scrubBotToken(data?.description || 'Bilinmeyen hata')}`
    );
  }
  return data.result;
}

export function getTelegramConfig({ requireChatId = true } = {}) {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const adminChatId = (process.env.TELEGRAM_ADMIN_CHAT_ID || '').trim();
  if (!token) {
    throw new Error('TELEGRAM_BOT_TOKEN tanımlı değil (/etc/budevir-x.env).');
  }
  if (requireChatId && !adminChatId) {
    throw new Error(
      'TELEGRAM_ADMIN_CHAT_ID tanımlı değil. Öğrenmek için bota /start yazıp --whoami çalıştırın.'
    );
  }
  return { token, adminChatId };
}

export async function tgSendMessage(
  token,
  chatId,
  text,
  {
    replyMarkup = null,
    disableNotification = false,
    disableWebPagePreview = true,
    parseMode = null,
  } = {}
) {
  return callTelegram(token, 'sendMessage', {
    chat_id: chatId,
    text,
    disable_notification: disableNotification,
    disable_web_page_preview: disableWebPagePreview,
    ...(parseMode ? { parse_mode: parseMode } : {}),
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

export async function tgEditMessageText(
  token,
  chatId,
  messageId,
  text,
  { replyMarkup = null, disableWebPagePreview = true, parseMode = null } = {}
) {
  return callTelegram(token, 'editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text,
    disable_web_page_preview: disableWebPagePreview,
    ...(parseMode ? { parse_mode: parseMode } : {}),
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

export async function tgAnswerCallbackQuery(token, callbackQueryId, text = '') {
  return callTelegram(token, 'answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
  });
}

export async function tgGetUpdates(token, offset = 0, pollTimeoutSec = 25, abortSignal = null) {
  return callTelegram(
    token,
    'getUpdates',
    {
      offset,
      timeout: pollTimeoutSec,
      allowed_updates: ['message', 'callback_query'],
    },
    (pollTimeoutSec + 10) * 1000,
    abortSignal
  );
}

export async function notifyTelegramSilent(text) {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (process.env.TELEGRAM_ADMIN_CHAT_ID || '').trim();
  if (!token || !chatId) return;
  try {
    await tgSendMessage(token, chatId, text, { disableNotification: true });
  } catch {
    // Bildirim gitmese bile devam et
  }
}
