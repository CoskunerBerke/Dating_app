#!/usr/bin/env node
// =============================================================================
// BUDEVİR — RESMİ X (TWITTER) KUYRUK PAYLAŞIM MOTORU
// Kullanım:
//   node scripts/x-autoposter/publish-next.mjs --status   (kuyruk ve günlük durum)
//   node scripts/x-autoposter/publish-next.mjs --dry-run  (X'e atmadan sıradaki postu test et)
//   node scripts/x-autoposter/publish-next.mjs --now      (bekleme olmadan sıradaki 1 postu at)
//   node scripts/x-autoposter/publish-next.mjs            (cron modu: insansı rastgele dakika bekleyip atar)
// =============================================================================

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { postTweetV2 } from './oauth1.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_QUEUE_PATH = path.join(__dirname, 'queue.json');
const DEFAULT_ENV_FILE = '/etc/budevir-x.env';

function loadEnvFileIfPresent(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env) || !process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvFileIfPresent(process.env.X_ENV_FILE || DEFAULT_ENV_FILE);

const QUEUE_PATH = process.env.X_QUEUE_PATH || DEFAULT_QUEUE_PATH;
const STATE_PATH =
  process.env.X_STATE_PATH ||
  (fs.existsSync('/var/lib/budevir-x')
    ? '/var/lib/budevir-x/state.json'
    : path.join(__dirname, '.x-state.json'));
const LOCK_PATH = `${STATE_PATH}.lock`;

const MAX_PER_DAY = Math.max(1, Math.min(5, Number(process.env.X_MAX_PER_DAY || 3)));
const MIN_GAP_MINUTES = Math.max(60, Number(process.env.X_MIN_GAP_MINUTES || 210)); // 3.5 saat
const SKIP_THIRD_PROB = Math.max(0, Math.min(0.8, Number(process.env.X_SKIP_THIRD_PROB ?? 0.35)));
const JITTER_MIN_MINUTES = Math.max(0, Number(process.env.X_JITTER_MIN_MINUTES ?? 4));
const JITTER_MAX_MINUTES = Math.max(
  JITTER_MIN_MINUTES,
  Number(process.env.X_JITTER_MAX_MINUTES ?? 47)
);

function getIstanbulDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export function validatePostItem(item) {
  const errors = [];
  if (!item || typeof item !== 'object') return ['Geçersiz post nesnesi'];
  const id = String(item.id || '').trim();
  const text = String(item.text || '').trim();
  if (!id) errors.push('Post id eksik');
  if (text.length < 15) errors.push(`${id}: Metin çok kısa (${text.length})`);
  if (text.length > 280) errors.push(`${id}: Metin 280 karakteri aşıyor (${text.length})`);
  if (/#[a-zA-Z0-9_ğüşıöçĞÜŞİÖÇ]+/.test(text)) {
    errors.push(`${id}: Bot kokan hashtag (#) tespit edildi`);
  }
  if (/!!+/.test(text)) {
    errors.push(`${id}: Aşırı ünlem (!!) tespit edildi`);
  }
  if (item.replyText) {
    const rText = String(item.replyText).trim();
    if (rText.length > 280) {
      errors.push(`${id}: Yanıt metni 280 karakteri aşıyor (${rText.length})`);
    }
  }
  return errors;
}

function readQueue() {
  if (!fs.existsSync(QUEUE_PATH)) {
    throw new Error(`Kuyruk dosyası bulunamadı: ${QUEUE_PATH}`);
  }
  const parsed = JSON.parse(fs.readFileSync(QUEUE_PATH, 'utf8'));
  if (!Array.isArray(parsed)) {
    throw new Error('queue.json bir dizi (array) olmalıdır.');
  }
  const seenIds = new Set();
  for (const item of parsed) {
    const errs = validatePostItem(item);
    if (errs.length > 0) {
      throw new Error(`Kuyruk doğrulama hatası: ${errs.join('; ')}`);
    }
    if (seenIds.has(item.id)) {
      throw new Error(`Tekrarlayan post ID: ${item.id}`);
    }
    seenIds.add(item.id);
  }
  return parsed;
}

function readState() {
  if (!fs.existsSync(STATE_PATH)) {
    return {
      postedIds: [],
      dailyCounts: {},
      lastPostedAt: null,
      history: [],
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    return {
      postedIds: Array.isArray(parsed.postedIds) ? parsed.postedIds : [],
      dailyCounts:
        parsed.dailyCounts && typeof parsed.dailyCounts === 'object' ? parsed.dailyCounts : {},
      lastPostedAt: parsed.lastPostedAt || null,
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return {
      postedIds: [],
      dailyCounts: {},
      lastPostedAt: null,
      history: [],
    };
  }
}

function saveStateAtomic(state) {
  const dir = path.dirname(STATE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const tmpPath = `${STATE_PATH}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(state, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmpPath, STATE_PATH);
}

function acquireLock() {
  const dir = path.dirname(LOCK_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  if (fs.existsSync(LOCK_PATH)) {
    const stat = fs.statSync(LOCK_PATH);
    const ageMs = Date.now() - stat.mtimeMs;
    // 90 dakikadan eski takılı kalmış kilit dosyasını temizle
    if (ageMs > 90 * 60_000) {
      fs.unlinkSync(LOCK_PATH);
    }
  }
  const fd = fs.openSync(LOCK_PATH, 'wx', 0o600);
  fs.writeFileSync(fd, `${process.pid}\n${new Date().toISOString()}\n`);
  fs.closeSync(fd);
}

function releaseLock() {
  try {
    if (fs.existsSync(LOCK_PATH)) fs.unlinkSync(LOCK_PATH);
  } catch {
    // Sessiz geç
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getCredentials() {
  const apiKey = (process.env.X_API_KEY || '').trim();
  const apiSecret = (process.env.X_API_SECRET || '').trim();
  const accessToken = (process.env.X_ACCESS_TOKEN || '').trim();
  const accessTokenSecret = (process.env.X_ACCESS_TOKEN_SECRET || '').trim();

  const missing = [];
  if (!apiKey) missing.push('X_API_KEY');
  if (!apiSecret) missing.push('X_API_SECRET');
  if (!accessToken) missing.push('X_ACCESS_TOKEN');
  if (!accessTokenSecret) missing.push('X_ACCESS_TOKEN_SECRET');

  if (missing.length > 0) {
    throw new Error(
      `Eksik X API anahtarları: ${missing.join(', ')}. Önce /etc/budevir-x.env dosyasına ekleyin.`
    );
  }

  return { apiKey, apiSecret, accessToken, accessTokenSecret };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const isStatus = args.has('--status');
  const isDryRun = args.has('--dry-run');
  const isImmediate = args.has('--now');

  const queue = readQueue();
  const state = readState();
  const postedSet = new Set(state.postedIds);
  const pending = queue.filter((item) => !postedSet.has(item.id));
  const todayKey = getIstanbulDateKey();
  const todayCount = Number(state.dailyCounts[todayKey] || 0);

  if (isStatus) {
    console.log(`[BUDEVİR X] Toplam kuyruk: ${queue.length} | Paylaşılan: ${postedSet.size} | Kalan: ${pending.length}`);
    console.log(`[BUDEVİR X] Bugün (${todayKey}, İstanbul): ${todayCount} / ${MAX_PER_DAY} post`);
    if (state.lastPostedAt) {
      console.log(`[BUDEVİR X] Son paylaşım: ${state.lastPostedAt}`);
    }
    if (pending[0]) {
      console.log(`[BUDEVİR X] Sıradaki post (${pending[0].id} · ${pending[0].category}):`);
      console.log(`  "${pending[0].text}"`);
      if (pending[0].replyText) {
        console.log(`  ↳ Alt yanıt: "${pending[0].replyText}"`);
      }
    } else {
      console.log('[BUDEVİR X] Kuyruk bitti! scripts/x-autoposter/queue.json içine yeni postlar ekleyin.');
    }
    return;
  }

  if (pending.length === 0) {
    console.log('[BUDEVİR X] Kuyrukta bekleyen yeni post yok. Yeni post eklenene kadar beklemede.');
    return;
  }

  const nextPost = pending[0];

  if (isDryRun) {
    console.log('[BUDEVİR X · DRY-RUN] Kuyruk doğrulaması başarılı (X API çağrılmadı).');
    console.log(`  ID       : ${nextPost.id} (${nextPost.category})`);
    console.log(`  Karakter : ${nextPost.text.length} / 280`);
    console.log(`  Post     : ${nextPost.text}`);
    if (nextPost.replyText) {
      console.log(`  Alt Yanıt: ${nextPost.replyText} (45–85 sn sonra kendi altına yanıt olarak atılır)`);
    }
    return;
  }

  // Aynı anda iki cron tetiklenmesini engelle
  try {
    acquireLock();
  } catch {
    console.log('[BUDEVİR X] Başka bir paylaşım işlemi zaten çalışıyor, bu tur atlandı.');
    return;
  }

  try {
    if (!isImmediate) {
      if (todayCount >= MAX_PER_DAY) {
        console.log(`[BUDEVİR X] Günlük üst sınır (${MAX_PER_DAY}) doldu, bu tur atlandı.`);
        return;
      }

      if (state.lastPostedAt) {
        const elapsedMin = (Date.now() - Date.parse(state.lastPostedAt)) / 60_000;
        if (Number.isFinite(elapsedMin) && elapsedMin < MIN_GAP_MINUTES) {
          console.log(
            `[BUDEVİR X] Son paylaşımdan henüz ${Math.round(elapsedMin)} dk geçti (alt sınır ${MIN_GAP_MINUTES} dk), atlandı.`
          );
          return;
        }
      }

      // Günde bazen 2, bazen 3 post atarak doğal insan ritmi yakala
      if (todayCount >= 2 && SKIP_THIRD_PROB > 0) {
        const roll = crypto.randomInt(0, 1000) / 1000;
        if (roll < SKIP_THIRD_PROB) {
          console.log('[BUDEVİR X] Doğal ritim (2-3 post/gün): Bugün 2 post yeterli, 3. slot atlandı.');
          return;
        }
      }

      // Saat başı robot gibi atmamak için 4-47 dk arası rastgele insansı bekleme
      if (JITTER_MAX_MINUTES > 0) {
        const jitterMin = crypto.randomInt(JITTER_MIN_MINUTES, JITTER_MAX_MINUTES + 1);
        const jitterSec = crypto.randomInt(0, 60);
        console.log(
          `[BUDEVİR X] İnsansı zamanlama: ${nextPost.id} paylaşımı için ${jitterMin} dk ${jitterSec} sn bekleniyor...`
        );
        await sleep((jitterMin * 60 + jitterSec) * 1000);
      }
    }

    const creds = getCredentials();
    const published = await postTweetV2({
      text: nextPost.text,
      ...creds,
    });
    console.log(`[BUDEVİR X] Paylaşıldı (${nextPost.id}) -> Tweet ID: ${published.id}`);

    let replyTweetId = null;
    if (nextPost.replyText) {
      const waitReplySec = isImmediate ? 6 : crypto.randomInt(45, 86);
      console.log(`[BUDEVİR X] Alt yanıt için ${waitReplySec} sn bekleniyor...`);
      await sleep(waitReplySec * 1000);
      try {
        const replyRes = await postTweetV2({
          text: nextPost.replyText,
          replyToTweetId: published.id,
          ...creds,
        });
        replyTweetId = replyRes.id;
        console.log(`[BUDEVİR X] Alt yanıt paylaşıldı -> Tweet ID: ${replyTweetId}`);
      } catch (replyErr) {
        console.error('[BUDEVİR X] Ana tweet atıldı ama alt yanıt gönderilemedi:', replyErr.message);
      }
    }

    // Durumu atomik olarak kaydet (aynı post bir daha asla atılmaz)
    const freshTodayKey = getIstanbulDateKey();
    state.postedIds.push(nextPost.id);
    state.dailyCounts[freshTodayKey] = Number(state.dailyCounts[freshTodayKey] || 0) + 1;
    state.lastPostedAt = new Date().toISOString();
    state.history.push({
      id: nextPost.id,
      tweetId: published.id,
      replyTweetId,
      postedAt: state.lastPostedAt,
    });
    // Eski gün sayaçlarını 14 günle sınırlı tut
    const dateKeys = Object.keys(state.dailyCounts).sort();
    while (dateKeys.length > 14) {
      const oldest = dateKeys.shift();
      if (oldest) delete state.dailyCounts[oldest];
    }
    if (state.history.length > 200) {
      state.history = state.history.slice(-200);
    }

    saveStateAtomic(state);
    console.log(`[BUDEVİR X] Kalan kuyruk: ${pending.length - 1} post.`);
  } finally {
    releaseLock();
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  main().catch((err) => {
    console.error('[BUDEVİR X HATA]', err.message);
    process.exit(1);
  });
}
