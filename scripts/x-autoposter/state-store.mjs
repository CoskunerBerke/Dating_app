// =============================================================================
// BUDEVİR — ORTAK ORTAM YÜKLEYİCİ, DOĞRULAMA & ATOMİK DURUM DEPOSU
// =============================================================================

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_QUEUE_PATH = path.join(__dirname, 'queue.json');
export const DEFAULT_ENV_FILE = '/etc/budevir-x.env';

export function loadEnvFileIfPresent(filePath = process.env.X_ENV_FILE || DEFAULT_ENV_FILE) {
  if (!filePath || !fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim().replace(/^export\s+/, '');
    if (!key) continue;
    let val = line.slice(eqIdx + 1).trim();
    if (
      val.length >= 2 &&
      ((val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'")))
    ) {
      val = val.slice(1, -1);
    } else {
      const commentIdx = val.search(/\s+#/);
      if (commentIdx !== -1) {
        val = val.slice(0, commentIdx).trim();
      }
    }
    if (!(key in process.env) || !process.env[key]) {
      process.env[key] = val;
    }
  }
}

export function getQueuePath() {
  return process.env.X_QUEUE_PATH || DEFAULT_QUEUE_PATH;
}

export function getStatePath() {
  return (
    process.env.X_STATE_PATH ||
    (fs.existsSync('/var/lib/budevir-x')
      ? '/var/lib/budevir-x/state.json'
      : path.join(__dirname, '.x-state.json'))
  );
}

export function getIstanbulDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export function getIstanbulHour(date = new Date()) {
  const h = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Istanbul',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(date);
  const n = Number(h);
  return Number.isFinite(n) ? n % 24 : 12;
}

export function validatePostItem(item) {
  const errors = [];
  if (!item || typeof item !== 'object') return ['Geçersiz post nesnesi'];
  const id = String(item.id || '').trim();
  const text = String(item.text || '').trim();
  if (!id) errors.push('Post id eksik');
  if (text.length < 15) errors.push(`${id}: Metin çok kısa (${text.length})`);
  if (text.length > 280) errors.push(`${id}: Metin 280 karakteri aşıyor (${text.length})`);
  const hashtags = text.match(/#[a-zA-Z0-9_ğüşıöçĞÜŞİÖÇ]+/g) || [];
  if (hashtags.length > 3) {
    errors.push(`${id}: Çok fazla hashtag (${hashtags.length}) bot gibi durur`);
  }
  if (/!!+/.test(text)) {
    errors.push(`${id}: Aşırı ünlem (!!) tespit edildi`);
  }
  if (/\p{Extended_Pictographic}/u.test(text)) {
    errors.push(`${id}: Emoji tespit edildi`);
  }
  if (/(?:https?:\/\/|www\.)/i.test(text)) {
    errors.push(`${id}: Ana metin içinde URL bulunmamalı (link alt yanıtta verilir)`);
  }
  if (item.replyText) {
    const rText = String(item.replyText).trim();
    if (rText.length > 280) {
      errors.push(`${id}: Yanıt metni 280 karakteri aşıyor (${rText.length})`);
    }
  }
  return errors;
}

export function readFallbackQueue() {
  const queuePath = getQueuePath();
  if (!fs.existsSync(queuePath)) {
    throw new Error(`Kuyruk dosyası bulunamadı: ${queuePath}`);
  }
  const parsed = JSON.parse(fs.readFileSync(queuePath, 'utf8'));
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

function emptyState() {
  return {
    postedIds: [],
    approvedQueue: [],
    pendingDrafts: {},
    dailyCounts: {},
    lastPostedAt: null,
    lastBriefDate: null,
    telegramUpdateOffset: 0,
    oauth2Tokens: null,
    oauth2Pending: null,
    history: [],
  };
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

export function readState() {
  const statePath = getStatePath();
  let raw;
  try {
    raw = fs.readFileSync(statePath, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') return emptyState();
    throw err;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('state.json kök nesnesi geçersiz');
    }
  } catch (parseErr) {
    try {
      const backupPath = `${statePath}.corrupt.${Date.now()}`;
      fs.copyFileSync(statePath, backupPath);
      fs.chmodSync(backupPath, 0o600);
    } catch {
      // Yedekleme başarısız olsa bile sessiz sıfırlama YAPMA
    }
    throw new Error(
      `state.json bozulmuş olduğu için fail-closed durduruldu (mevcut dosya yedeklendi): ${parseErr.message}`
    );
  }

  return {
    postedIds: Array.isArray(parsed.postedIds) ? parsed.postedIds : [],
    approvedQueue: Array.isArray(parsed.approvedQueue) ? parsed.approvedQueue : [],
    pendingDrafts:
      parsed.pendingDrafts && typeof parsed.pendingDrafts === 'object'
        ? parsed.pendingDrafts
        : {},
    dailyCounts:
      parsed.dailyCounts && typeof parsed.dailyCounts === 'object'
        ? parsed.dailyCounts
        : {},
    lastPostedAt: parsed.lastPostedAt || null,
    lastBriefDate: parsed.lastBriefDate || null,
    telegramUpdateOffset: Number(parsed.telegramUpdateOffset || 0),
    oauth2Tokens:
      parsed.oauth2Tokens && typeof parsed.oauth2Tokens === 'object'
        ? parsed.oauth2Tokens
        : null,
    oauth2Pending:
      parsed.oauth2Pending && typeof parsed.oauth2Pending === 'object'
        ? parsed.oauth2Pending
        : null,
    history: Array.isArray(parsed.history) ? parsed.history : [],
  };
}

export function saveStateAtomic(state) {
  const statePath = getStatePath();
  const dir = path.dirname(statePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const tmpPath = `${statePath}.tmp.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.writeFileSync(tmpPath, `${JSON.stringify(state, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmpPath, statePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Geçici dosya temizliği başarısız olsa bile asıl hatayı fırlat
    }
    throw err;
  }
}

function sleepSync(ms) {
  const sab = new SharedArrayBuffer(4);
  const ia = new Int32Array(sab);
  Atomics.wait(ia, 0, 0, ms);
}

// Kısa süreli durum kilidi: Telegram botu ve cron aynı anda state.json yazarken çakışmayı önler
export function mutateStateLocked(mutatorFn) {
  const statePath = getStatePath();
  const lockPath = `${statePath}.state.lock`;
  const dir = path.dirname(lockPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }

  const ownerToken = `${process.pid}:${crypto.randomUUID()}`;
  let acquired = false;
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    try {
      if (fs.existsSync(lockPath)) {
        try {
          const stat = fs.statSync(lockPath);
          const lockRaw = fs.readFileSync(lockPath, 'utf8');
          const lockPid = Number(String(lockRaw).split(/[:\s]+/)[0]);
          const ageMs = Date.now() - stat.mtimeMs;
          if (
            ageMs > 30_000 ||
            (ageMs > 1_000 && Number.isInteger(lockPid) && lockPid > 0 && !isPidAlive(lockPid))
          ) {
            fs.unlinkSync(lockPath);
          }
        } catch {
          // Eşzamanlı süreç silmiş olabilir
        }
      }
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      try {
        fs.writeFileSync(fd, `${ownerToken}\n`);
      } finally {
        fs.closeSync(fd);
      }
      acquired = true;
      break;
    } catch (err) {
      if (err?.code !== 'EEXIST') {
        throw err;
      }
      sleepSync(60);
    }
  }

  if (!acquired) {
    throw new Error('Durum kilidi (state.lock) alınamadı.');
  }

  try {
    const state = readState();
    const result = mutatorFn(state);
    saveStateAtomic(state);
    return { state, result };
  } finally {
    try {
      if (fs.existsSync(lockPath)) {
        const current = fs.readFileSync(lockPath, 'utf8').trim();
        if (current === ownerToken) {
          fs.unlinkSync(lockPath);
        }
      }
    } catch {
      // Sessiz geç
    }
  }
}

export function getXCredentials() {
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
