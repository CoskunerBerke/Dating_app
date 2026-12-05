#!/usr/bin/env node
// =============================================================================
// BUDEVİR — HİBRİT X (TWITTER) PAYLAŞIM MOTORU (TELEGRAM ONAYLI + YEDEK KUYRUK)
// Öncelik sırası:
//   1) Telegram'dan onayladığın postlar (state.approvedQueue)
//   2) Onaylı post yoksa ve X_FALLBACK_TO_QUEUE=true ise 60'lık yedek queue.json
//
// Kullanım:
//   node scripts/x-autoposter/publish-next.mjs --status   (kuyruk & onay durumu)
//   node scripts/x-autoposter/publish-next.mjs --dry-run  (X'e atmadan test et)
//   node scripts/x-autoposter/publish-next.mjs --now      (bekleme olmadan sıradakini at)
//   node scripts/x-autoposter/publish-next.mjs            (cron modu: 4-47 dk insansı bekleme)
// =============================================================================

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getActiveXAuthMode, publishTweetUnified } from './x-client.mjs';
import {
  getIstanbulDateKey,
  getStatePath,
  loadEnvFileIfPresent,
  mutateStateLocked,
  readFallbackQueue,
  readState,
  validatePostItem,
} from './state-store.mjs';
import { notifyTelegramSilent } from './telegram-api.mjs';

loadEnvFileIfPresent();

export { validatePostItem };

const __filename = fileURLToPath(import.meta.url);

function parseBoundedNumEnv(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined || String(raw).trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

const MAX_PER_DAY = Math.floor(parseBoundedNumEnv('X_MAX_PER_DAY', 3, 1, 5));
const MIN_GAP_MINUTES = Math.floor(parseBoundedNumEnv('X_MIN_GAP_MINUTES', 210, 60, 1440)); // 3.5 saat
const SKIP_THIRD_PROB = parseBoundedNumEnv('X_SKIP_THIRD_PROB', 0.35, 0, 0.8);
const JITTER_MIN_MINUTES = Math.floor(parseBoundedNumEnv('X_JITTER_MIN_MINUTES', 4, 0, 120));
const JITTER_MAX_MINUTES = Math.max(
  JITTER_MIN_MINUTES,
  Math.floor(parseBoundedNumEnv('X_JITTER_MAX_MINUTES', 47, 0, 180))
);
const ALLOW_FALLBACK_QUEUE = process.env.X_FALLBACK_TO_QUEUE !== 'false';

let activePublishLockToken = null;

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function getPublishLockPath() {
  return `${getStatePath()}.publish.lock`;
}

function acquirePublishLock() {
  const lockPath = getPublishLockPath();
  const dir = path.dirname(lockPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  if (fs.existsSync(lockPath)) {
    try {
      const stat = fs.statSync(lockPath);
      const raw = fs.readFileSync(lockPath, 'utf8');
      const ownerPid = Number(String(raw).split(/\s+/)[0]);
      const ageMs = Date.now() - stat.mtimeMs;
      const expired = ageMs > 90 * 60_000;
      if (expired || (ageMs > 1_000 && Number.isInteger(ownerPid) && ownerPid > 0 && !isPidAlive(ownerPid))) {
        fs.unlinkSync(lockPath);
      }
    } catch {
      // Başka süreç eşzamanlı silmiş olabilir
    }
  }
  const token = `${process.pid}:${crypto.randomUUID()}`;
  const fd = fs.openSync(lockPath, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, `${process.pid}\n${token}\n${new Date().toISOString()}\n`);
  } finally {
    fs.closeSync(fd);
  }
  activePublishLockToken = token;
}

function releasePublishLock() {
  if (!activePublishLockToken) return;
  try {
    const lockPath = getPublishLockPath();
    if (fs.existsSync(lockPath)) {
      const raw = fs.readFileSync(lockPath, 'utf8');
      if (raw.includes(activePublishLockToken)) {
        fs.unlinkSync(lockPath);
      }
    }
  } catch {
    // Sessiz geç
  } finally {
    activePublishLockToken = null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function peekNextCandidate(state, fallbackQueue) {
  if (Array.isArray(state.approvedQueue) && state.approvedQueue.length > 0) {
    return { post: state.approvedQueue[0], origin: 'telegram_approved' };
  }
  if (!ALLOW_FALLBACK_QUEUE) {
    return { post: null, origin: 'none' };
  }
  const postedSet = new Set(state.postedIds || []);
  const nextFallback = fallbackQueue.find((item) => !postedSet.has(item.id));
  if (!nextFallback) {
    return { post: null, origin: 'none' };
  }
  return { post: nextFallback, origin: 'fallback_queue' };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const isStatus = args.has('--status');
  const isDryRun = args.has('--dry-run');
  const isImmediate = args.has('--now');

  const fallbackQueue = readFallbackQueue();
  const state = readState();
  const postedSet = new Set(state.postedIds || []);
  const fallbackRemaining = fallbackQueue.filter((item) => !postedSet.has(item.id));
  const todayKey = getIstanbulDateKey();
  const todayCount = Number(state.dailyCounts?.[todayKey] || 0);
  const { post: nextPost, origin } = peekNextCandidate(state, fallbackQueue);

  if (isStatus) {
    console.log(
      `[BUDEVİR X] Onaylı kuyruk: ${(state.approvedQueue || []).length} | Yedek kuyruk kalan: ${fallbackRemaining.length}/${fallbackQueue.length} | Toplam paylaşılan: ${postedSet.size}`
    );
    console.log(
      `[BUDEVİR X] Bugün (${todayKey}, İstanbul): ${todayCount} / ${MAX_PER_DAY} post | Yedek mod: ${
        ALLOW_FALLBACK_QUEUE ? 'Açık' : 'Kapalı'
      } | X Auth: ${getActiveXAuthMode()}`
    );
    if (state.lastPostedAt) {
      console.log(`[BUDEVİR X] Son paylaşım: ${state.lastPostedAt}`);
    }
    if (nextPost) {
      const originLabel =
        origin === 'telegram_approved' ? 'Telegram Onaylı' : 'Yedek Kuyruk';
      console.log(
        `[BUDEVİR X] Sıradaki post (${nextPost.id} · ${nextPost.category} · ${originLabel}):`
      );
      console.log(`  "${nextPost.text}"`);
      if (nextPost.replyText) {
        console.log(`  ↳ Alt yanıt: "${nextPost.replyText}"`);
      }
    } else {
      console.log('[BUDEVİR X] Paylaşılmayı bekleyen post yok.');
    }
    return;
  }

  if (!nextPost) {
    console.log('[BUDEVİR X] Onaylı veya yedek kuyrukta bekleyen post yok, atlandı.');
    return;
  }

  if (isDryRun) {
    console.log('[BUDEVİR X · DRY-RUN] Hibrit kuyruk doğrulaması başarılı (X API çağrılmadı).');
    console.log(`  Kaynak   : ${origin === 'telegram_approved' ? 'Telegram Onaylı' : 'Yedek Kuyruk'}`);
    console.log(`  ID       : ${nextPost.id} (${nextPost.category})`);
    console.log(`  Karakter : ${nextPost.text.length} / 280`);
    console.log(`  Post     : ${nextPost.text}`);
    if (nextPost.replyText) {
      console.log(`  Alt Yanıt: ${nextPost.replyText} (45–85 sn sonra kendi altına yanıt olarak atılır)`);
    }
    return;
  }

  try {
    acquirePublishLock();
  } catch (err) {
    if (err?.code === 'EEXIST') {
      console.log('[BUDEVİR X] Başka bir paylaşım süreci zaten çalışıyor, bu tur atlandı.');
      return;
    }
    throw err;
  }

  const onTermSignal = () => {
    releasePublishLock();
    process.exit(143);
  };
  process.once('SIGTERM', onTermSignal);
  process.once('SIGINT', onTermSignal);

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

      // Onaylı kuyrukta birikmiş post yoksa 3. slotta %35 doğal mola (günde 2-3 ritmi)
      if (
        todayCount >= 2 &&
        (state.approvedQueue || []).length === 0 &&
        SKIP_THIRD_PROB > 0
      ) {
        const roll = crypto.randomInt(0, 1000) / 1000;
        if (roll < SKIP_THIRD_PROB) {
          console.log(
            '[BUDEVİR X] Doğal ritim (2-3 post/gün): Bugün 2 post yeterli, 3. slot atlandı.'
          );
          return;
        }
      }

      // Saat başı robot gibi atmamak için 4-47 dk arası rastgele bekleme
      // Not: Bu bekleme sırasında state.lock tutulmaz; Telegram butonları anlık çalışmaya devam eder!
      if (JITTER_MAX_MINUTES > 0) {
        const jitterMin = crypto.randomInt(JITTER_MIN_MINUTES, JITTER_MAX_MINUTES + 1);
        const jitterSec = crypto.randomInt(0, 60);
        console.log(
          `[BUDEVİR X] İnsansı zamanlama: ${jitterMin} dk ${jitterSec} sn bekleniyor...`
        );
        await sleep((jitterMin * 60 + jitterSec) * 1000);
      }
    }

    // Bekleme bittikten sonra taze durumu oku (bu sırada Telegram'dan yeni onay veya manuel paylaşım gelmiş olabilir!)
    const freshState = readState();
    const freshTodayKey = getIstanbulDateKey();
    if (!isImmediate && Number(freshState.dailyCounts?.[freshTodayKey] || 0) >= MAX_PER_DAY) {
      console.log('[BUDEVİR X] Bekleme sırasında günlük sınır dolmuş, atlandı.');
      return;
    }
    if (!isImmediate && freshState.lastPostedAt) {
      const freshElapsedMin = (Date.now() - Date.parse(freshState.lastPostedAt)) / 60_000;
      if (Number.isFinite(freshElapsedMin) && freshElapsedMin < MIN_GAP_MINUTES) {
        console.log(
          `[BUDEVİR X] Bekleme sırasında yeni paylaşım yapılmış (${Math.round(freshElapsedMin)} dk önce), bu tur atlandı.`
        );
        return;
      }
    }

    const picked = peekNextCandidate(freshState, fallbackQueue);
    if (!picked.post) {
      console.log('[BUDEVİR X] Bekleme sonrası paylaşılacak post kalmadı.');
      return;
    }

    const published = await publishTweetUnified({
      text: picked.post.text,
    });
    console.log(
      `[BUDEVİR X] Paylaşıldı (${picked.post.id} · ${picked.origin}) -> Tweet ID: ${published.id}`
    );

    // Ana tweet gönderilir gönderilmez durumu kalıcı kaydet (alt yanıt beklemesinde SIGTERM gelirse çift post önlenir)
    mutateStateLocked((s) => {
      if (picked.origin === 'telegram_approved') {
        s.approvedQueue = (s.approvedQueue || []).filter((x) => x.id !== picked.post.id);
      }
      const trackId = picked.post.sourceId || picked.post.id;
      if (!s.postedIds.includes(trackId)) s.postedIds.push(trackId);
      const dayKey = getIstanbulDateKey();
      s.dailyCounts[dayKey] = Number(s.dailyCounts[dayKey] || 0) + 1;
      s.lastPostedAt = new Date().toISOString();
      s.history.push({
        id: trackId,
        origin: picked.origin,
        text: picked.post.text,
        tweetId: published.id,
        replyTweetId: null,
        postedAt: s.lastPostedAt,
      });
      const dateKeys = Object.keys(s.dailyCounts).sort();
      while (dateKeys.length > 30) {
        const oldest = dateKeys.shift();
        if (oldest) delete s.dailyCounts[oldest];
      }
      if (s.history.length > 200) {
        s.history = s.history.slice(-200);
      }
    });

    if (picked.post.replyText) {
      const waitReplySec = isImmediate ? 6 : crypto.randomInt(45, 86);
      console.log(`[BUDEVİR X] Alt yanıt için ${waitReplySec} sn bekleniyor...`);
      await sleep(waitReplySec * 1000);
      try {
        const replyRes = await publishTweetUnified({
          text: picked.post.replyText,
          replyToTweetId: published.id,
        });
        const replyTweetId = replyRes.id;
        console.log(`[BUDEVİR X] Alt yanıt paylaşıldı -> Tweet ID: ${replyTweetId}`);
        mutateStateLocked((s) => {
          const entry = (s.history || []).find((h) => h.tweetId === published.id);
          if (entry) entry.replyTweetId = replyTweetId;
        });
      } catch (replyErr) {
        console.error('[BUDEVİR X] Ana tweet atıldı ama alt yanıt gönderilemedi:', replyErr.message);
      }
    }

    const originNote =
      picked.origin === 'telegram_approved' ? 'Onayladığın post' : 'Yedek kuyruktan post';
    await notifyTelegramSilent(
      `${originNote} X'te yayında:\nhttps://x.com/i/status/${published.id}\n\n${picked.post.text}`
    );
  } finally {
    process.removeListener('SIGTERM', onTermSignal);
    process.removeListener('SIGINT', onTermSignal);
    releasePublishLock();
  }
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
    console.error('[BUDEVİR X HATA]', err.message);
    process.exit(1);
  });
}
