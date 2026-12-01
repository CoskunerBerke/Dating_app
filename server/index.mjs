import http from 'node:http';
import pg from 'pg';
import {
  assertCryptoKeysReady,
  computeIpSha256,
  decryptFieldAes256Gcm,
  encryptFieldAes256Gcm,
  generateCsprngCode6,
  generateSecureHex,
  hmacSha256Hex,
  signToken,
  timingSafeEqualStr,
  verifyToken,
} from './crypto.mjs';
import {
  isMutuallyBlockedByRedFilter,
  scoreLiveCandidateServerSide,
} from './matching.mjs';

// =============================================================================
// BUDEVİR (budevir.com) — %100 TÜRKİYE İÇİ SERTLEŞTİRİLMİŞ ÜRETİM API SUNUCUSU
// - Yalnızca 127.0.0.1 üzerinde dinler (Nginx TLS 1.3 ters vekili arkasında)
// - PostgreSQL 16 + Row-Level Security (RLS) + AES-256-GCM Sütun Şifreleme
// - Sıfır Özel Nitelikli Veri Sızıntısı: Uyum ve kırmızı çizgi elemesi %100 sunucu RAM'inde yapılır
// - Anti-Replay Tek Kullanımlık SMS Kanıtı + Sunucu Taraflı Oturum İptali (jti)
// - Çok Katmanlı IP/Telefon/Oturum Hız Sınırı + IDOR/Engelli Kullanıcı Koruması
// - Karşılıklı Eşleşmede "Bahsetmek İstemiyorum" Şeffaflık Bildirimi
// - TCK m.138 Uyumu: DELETE /api/account ile tek tıkla kalıcı veri imhası
// =============================================================================

assertCryptoKeysReady();

process.on('unhandledRejection', (err) => {
  console.error('[BUDEVİR TR-API] İşlenmeyen hata:', err instanceof Error ? err.message : 'unknown');
});

process.on('uncaughtException', (err) => {
  console.error('[BUDEVİR TR-API] Kritik istisna:', err instanceof Error ? err.message : 'unknown');
});

const PORT = Number(process.env.PORT || 4000);
const BIND_HOST = process.env.BIND_HOST || '127.0.0.1';
const ALLOWED_ORIGIN = String(process.env.ALLOWED_ORIGIN || '').trim();
const SERVER_REGION = process.env.SERVER_REGION || 'TR-ISTANBUL-DC1';

const VALID_QUESTION_IDS = new Set([
  'q_inanc',
  'q_cemaat_mezhep_ret',
  'q_siyasi_gorus',
  'q_meslek',
  'q_takim',
  'q_spor',
  'q_alkol_sosyal',
  'q_giyim',
  'q_kiskanclik_sinirlar',
]);

const { Pool } = pg;
const dbPool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.DATABASE_SSL === 'true'
      ? { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false' }
      : false,
  max: 20,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

// Canlı veritabanında sıfır kesintiyle çalışan idempotent şema & RLS göçü
async function ensureSchemaMigrations() {
  const client = await dbPool.connect();
  try {
    await client.query(`
      ALTER TABLE kullanici_profilleri
        ADD COLUMN IF NOT EXISTS phone_blind_hash VARCHAR(64);
    `);
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_kullanici_phone_blind_hash
        ON kullanici_profilleri (phone_blind_hash)
        WHERE phone_blind_hash IS NOT NULL;
    `);
    await client.query(`
      ALTER TABLE eslesme_ve_iletisim_onaylari
        ADD COLUMN IF NOT EXISTS action_status VARCHAR(16) NOT NULL DEFAULT 'interested';
    `);
    await client.query(`
      ALTER TABLE eslesme_ve_iletisim_onaylari
        ALTER COLUMN compatibility_score SET DEFAULT 0;
    `);

    await client.query(`
      DROP POLICY IF EXISTS rls_own_profile_isolation ON kullanici_profilleri;
      CREATE POLICY rls_own_profile_isolation ON kullanici_profilleri
        FOR ALL
        USING (
          blind_user_token = current_setting('app.current_blind_user_token', true)
          OR current_setting('app.server_query_scope', true) IN ('login_lookup', 'match_engine_read')
        )
        WITH CHECK (
          blind_user_token = current_setting('app.current_blind_user_token', true)
        );
    `);

    await client.query(`
      DROP POLICY IF EXISTS rls_own_answers_isolation ON kullanici_cevaplari;
      CREATE POLICY rls_own_answers_isolation ON kullanici_cevaplari
        FOR ALL
        USING (
          blind_user_token = current_setting('app.current_blind_user_token', true)
          OR current_setting('app.server_query_scope', true) = 'match_engine_read'
        )
        WITH CHECK (
          blind_user_token = current_setting('app.current_blind_user_token', true)
        );
    `);

    await client.query(`
      DROP POLICY IF EXISTS rls_matches_isolation ON eslesme_ve_iletisim_onaylari;
      CREATE POLICY rls_matches_isolation ON eslesme_ve_iletisim_onaylari
        FOR ALL
        USING (
          sender_alias = current_setting('app.current_alias_code', true)
          OR receiver_alias = current_setting('app.current_alias_code', true)
          OR current_setting('app.server_query_scope', true) = 'match_engine_read'
        )
        WITH CHECK (
          sender_alias = current_setting('app.current_alias_code', true)
          OR receiver_alias = current_setting('app.current_alias_code', true)
        );
    `);
  } finally {
    client.release();
  }
}

// =============================================================================
// ÇOK KATMANLI HIZ SINIRLAMA, ANTI-REPLAY VE OTURUM İPTAL DEPOLARI (SINIRLI RAM)
// =============================================================================
const ipGlobalRateMap = new Map();
const ipSmsSendRateMap = new Map();
const phoneSmsRateMap = new Map();
const ipAuthRateMap = new Map();
const sessionMatchReadRateMap = new Map();
const sessionMatchActionRateMap = new Map();
const otpChallengeMap = new Map();
const consumedProofMap = new Map();
const revokedSessionMap = new Map();
const MAX_MAP_SIZE = 5000;

function pruneMap(map) {
  const now = Date.now();
  if (map.size > MAX_MAP_SIZE) {
    for (const [k, v] of map.entries()) {
      const exp = typeof v === 'number' ? v : v?.resetAt || v?.expiresAt || 0;
      if (now > exp) map.delete(k);
    }
    if (map.size > MAX_MAP_SIZE) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
    }
  }
}

function allowRate(map, key, limit, windowMs) {
  pruneMap(map);
  const now = Date.now();
  const entry = map.get(key);
  if (!entry || now > entry.resetAt) {
    map.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

function isProofConsumed(cid) {
  pruneMap(consumedProofMap);
  const exp = consumedProofMap.get(cid);
  if (!exp) return false;
  if (Date.now() > exp) {
    consumedProofMap.delete(cid);
    return false;
  }
  return true;
}

function markProofConsumed(cid, expMs) {
  pruneMap(consumedProofMap);
  consumedProofMap.set(cid, Math.max(Date.now() + 15 * 60_000, Number(expMs) || 0));
}

function revokeSessionJti(jti, expMs) {
  if (!jti) return;
  pruneMap(revokedSessionMap);
  revokedSessionMap.set(jti, Math.max(Date.now() + 24 * 60 * 60_000, Number(expMs) || 0));
}

function isSessionRevoked(jti) {
  if (!jti) return true;
  const exp = revokedSessionMap.get(jti);
  if (!exp) return false;
  if (Date.now() > exp) {
    revokedSessionMap.delete(jti);
    return false;
  }
  return true;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    Pragma: 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  res.end(body);
}

function getClientIp(req) {
  const xRealIp = req.headers['x-real-ip'];
  const xFwd = req.headers['x-forwarded-for'];
  const raw =
    (typeof xRealIp === 'string' && xRealIp) ||
    (typeof xFwd === 'string' && xFwd.split(',')[0]) ||
    req.socket?.remoteAddress ||
    '127.0.0.1';
  return String(raw).trim().slice(0, 64);
}

// Katı CSRF ve Cross-Site Bot Koruması
function checkOriginAndClientCsrf(req, method) {
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }

  const clientHeader = String(req.headers['x-budevir-client'] || '');
  if (clientHeader !== 'web-v1') {
    return false;
  }

  const origin = String(req.headers.origin || '').trim();
  const isStateChanging = method === 'POST' || method === 'DELETE';

  if (ALLOWED_ORIGIN) {
    const allowedList = ALLOWED_ORIGIN.split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (isStateChanging && !origin) return false;
    if (origin && !allowedList.includes(origin.toLowerCase())) return false;
    return true;
  }

  if (!origin) return !isStateChanging;
  const host = req.headers.host;
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === String(host).toLowerCase();
  } catch {
    return false;
  }
}

// Özyinelemeli Prototype Pollution & Derinlik Koruması
function assertSafeJsonTree(node, depth = 0, counter = { nodes: 0 }) {
  if (depth > 5) return false;
  counter.nodes += 1;
  if (counter.nodes > 160) return false;
  if (node === null || typeof node !== 'object') return true;
  if (Array.isArray(node)) {
    if (node.length > 40) return false;
    for (const item of node) {
      if (!assertSafeJsonTree(item, depth + 1, counter)) return false;
    }
    return true;
  }
  const keys = Object.keys(node);
  if (keys.length > 40) return false;
  for (const key of keys) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return false;
    }
    if (!assertSafeJsonTree(node[key], depth + 1, counter)) return false;
  }
  return true;
}

function readJsonBody(req, maxBytes = 16_384) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject({ status: 413, message: 'İstek boyutu güvenlik sınırını aştı.' });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const str = Buffer.concat(chunks).toString('utf8');
        const parsed = str ? JSON.parse(str) : {};
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject({ status: 400, message: 'Geçersiz JSON gövdesi.' });
          return;
        }
        if (!assertSafeJsonTree(parsed)) {
          reject({ status: 400, message: 'Güvenlik ihlali: geçersiz JSON yapısı.' });
          return;
        }
        resolve(parsed);
      } catch {
        reject({ status: 400, message: 'JSON ayrıştırılamadı.' });
      }
    });
    req.on('error', () => reject({ status: 400, message: 'İstek okunamadı.' }));
  });
}

// Sunucu Taraflı Girdi Temizleme ve Katı Doğrulama
function cleanSafeText(raw, maxLen = 64) {
  return String(raw || '')
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069<>`]/g, '')
    .trim()
    .slice(0, maxLen);
}

function cleanSafeTokenId(raw) {
  const s = String(raw || '').trim();
  return /^[a-z0-9_]{1,64}$/.test(s) ? s : '';
}

function cleanStringArray(arr, maxItems = 15, maxLen = 40) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const item of arr.slice(0, maxItems)) {
    const cleaned = cleanSafeText(item, maxLen);
    if (cleaned) out.push(cleaned);
  }
  return out;
}

function normalizeTrPhone(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('5')) return '0' + d;
  if (d.length === 12 && d.startsWith('905')) return '0' + d.slice(2);
  return d;
}

function isValidTrPhone(norm) {
  return /^05[0-9]{9}$/.test(norm);
}

function isValidEmailAddress(raw) {
  const s = cleanSafeText(raw, 100).toLowerCase();
  if (s.includes('..')) return false;
  return /^[a-z0-9._%+-]{2,64}@[a-z0-9.-]{2,63}\.[a-z]{2,12}$/.test(s);
}

// Takvim doğrulamalı 18+ yaş kontrolü (31 Şubat gibi sahte tarihleri reddeder)
function calculateVerifiedAdultAge(birthDateIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(birthDateIso || ''))) return null;
  const [y, m, d] = String(birthDateIso).split('-').map(Number);
  if (y < 1936 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const parsed = new Date(Date.UTC(y, m - 1, d));
  if (
    parsed.getUTCFullYear() !== y ||
    parsed.getUTCMonth() !== m - 1 ||
    parsed.getUTCDate() !== d
  ) {
    return null;
  }
  const today = new Date();
  let age = today.getFullYear() - y;
  const monthDiff = today.getMonth() + 1 - m;
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < d)) {
    age -= 1;
  }
  if (age < 18 || age > 90) return null;
  return age;
}

function getBearerSession(req) {
  const auth = String(req.headers.authorization || '');
  if (!auth.startsWith('Bearer ')) return null;
  const payload = verifyToken(auth.slice(7).trim());
  if (
    !payload ||
    payload.typ !== 'session' ||
    !payload.jti ||
    !payload.blindUserToken ||
    !payload.aliasCode ||
    isSessionRevoked(payload.jti)
  ) {
    return null;
  }
  return payload;
}

async function writeAuditLog(client, blindUserToken, actionType, ipHash) {
  await client.query(
    `INSERT INTO erisim_denetim_loglari (blind_user_token, action_type, client_ip_sha256, server_region)
     VALUES ($1, $2, $3, $4)`,
    [blindUserToken, actionType, ipHash, SERVER_REGION]
  );
}

function decryptChosenContact(profileRow) {
  const platform = profileRow.preferred_contact_platform || 'whatsapp';
  if (platform === 'instagram') {
    const val = decryptFieldAes256Gcm(profileRow.encrypted_instagram);
    return { platform: 'instagram', value: val || '' };
  }
  if (platform === 'email') {
    const val = decryptFieldAes256Gcm(profileRow.encrypted_email);
    return { platform: 'email', value: val || '' };
  }
  const val = decryptFieldAes256Gcm(profileRow.encrypted_phone_number);
  return { platform: 'whatsapp', value: val || '' };
}

function extractPreferNotToSayTopics(answerRows) {
  const topics = new Set();
  for (const a of answerRows || []) {
    if (a.selected_option_id === 'prefer_not_to_say' && a.question_id) {
      topics.add(String(a.question_id));
    }
    if (a.follow_up_answers && typeof a.follow_up_answers === 'object') {
      for (const [fuId, val] of Object.entries(a.follow_up_answers)) {
        if (val === 'prefer_not_to_say' && fuId) {
          topics.add(String(fuId));
        }
      }
    }
  }
  return Array.from(topics);
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const path = urlObj.pathname;
  const method = req.method || 'GET';
  const clientIp = getClientIp(req);
  const ipHash = computeIpSha256(clientIp);

  if (!allowRate(ipGlobalRateMap, clientIp, 60, 60_000)) {
    return sendJson(res, 429, {
      ok: false,
      error: 'Çok fazla istek gönderildi. Lütfen 1 dakika bekleyin.',
    });
  }

  // 1. Sağlık Kontrolü (Yerel izleme için origin başlığı gerektirmez)
  if (method === 'GET' && path === '/api/health') {
    try {
      await dbPool.query('SELECT 1');
      return sendJson(res, 200, {
        ok: true,
        region: SERVER_REGION,
        database: 'connected',
        kvkkResidency: 'TURKIYE',
      });
    } catch {
      return sendJson(res, 503, {
        ok: false,
        region: SERVER_REGION,
        database: 'unreachable',
      });
    }
  }

  if (!checkOriginAndClientCsrf(req, method)) {
    return sendJson(res, 403, { ok: false, error: 'Geçersiz kaynak veya istemci isteği.' });
  }

  // =========================================================================
  // 2. GET /api/matches (Sıfır Özel Nitelikli Veri Sızıntılı Sunucu İçi Eşleşme)
  // =========================================================================
  if (method === 'GET' && path === '/api/matches') {
    const session = getBearerSession(req);
    if (!session) {
      return sendJson(res, 401, { ok: false, error: 'Oturum gerekli.' });
    }
    if (!allowRate(sessionMatchReadRateMap, session.aliasCode, 20, 5 * 60_000)) {
      return sendJson(res, 429, {
        ok: false,
        error: 'Aday listesi çok sık yenilendi. Lütfen kısa süre bekleyin.',
      });
    }

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        session.blindUserToken,
      ]);
      await client.query(`SELECT set_config('app.current_alias_code', $1, true)`, [
        session.aliasCode,
      ]);
      await client.query(`SELECT set_config('app.server_query_scope', 'match_engine_read', true)`);

      const selfRes = await client.query(
        `SELECT alias_code, looking_for, city, hometown, interests
         FROM kullanici_profilleri WHERE blind_user_token = $1 LIMIT 1`,
        [session.blindUserToken]
      );
      if (selfRes.rows.length === 0) {
        await client.query('COMMIT');
        return sendJson(res, 404, { ok: false, error: 'Profil bulunamadı.' });
      }
      const selfProfile = selfRes.rows[0];

      const selfAnsRes = await client.query(
        `SELECT question_id, selected_option_id, follow_up_answers, excluded_red_ids
         FROM kullanici_cevaplari WHERE blind_user_token = $1`,
        [session.blindUserToken]
      );
      const selfAnswers = selfAnsRes.rows;

      const candRes = await client.query(
        `SELECT
           p.alias_code, p.blind_user_token, p.first_name, p.gender, p.age,
           p.height_cm, p.body_type, p.city, p.hometown, p.character_traits,
           p.interests, p.preferred_contact_platform,
           p.encrypted_phone_number, p.encrypted_instagram, p.encrypted_email
         FROM kullanici_profilleri p
         WHERE p.gender = $1 AND p.blind_user_token <> $2
         ORDER BY p.created_at DESC
         LIMIT 50`,
        [selfProfile.looking_for, session.blindUserToken]
      );

      const candTokens = candRes.rows.map((r) => r.blind_user_token);
      const answersByToken = new Map();
      if (candTokens.length > 0) {
        const ansRes = await client.query(
          `SELECT blind_user_token, question_id, selected_option_id, follow_up_answers, excluded_red_ids
           FROM kullanici_cevaplari
           WHERE blind_user_token = ANY($1::varchar[])`,
          [candTokens]
        );
        for (const row of ansRes.rows) {
          if (!answersByToken.has(row.blind_user_token)) {
            answersByToken.set(row.blind_user_token, []);
          }
          answersByToken.get(row.blind_user_token).push(row);
        }
      }

      const relRes = await client.query(
        `SELECT sender_alias, receiver_alias, action_status, mutual_contact_unlocked
         FROM eslesme_ve_iletisim_onaylari
         WHERE sender_alias = $1 OR receiver_alias = $1`,
        [session.aliasCode]
      );

      const outgoingMap = new Map();
      const incomingMap = new Map();
      for (const r of relRes.rows) {
        if (r.sender_alias === session.aliasCode) {
          outgoingMap.set(r.receiver_alias, r);
        } else if (r.receiver_alias === session.aliasCode) {
          incomingMap.set(r.sender_alias, r);
        }
      }

      const matches = [];
      for (const row of candRes.rows) {
        const outgoing = outgoingMap.get(row.alias_code);
        if (outgoing && (outgoing.action_status === 'passed' || outgoing.action_status === 'blocked')) {
          continue;
        }
        const incoming = incomingMap.get(row.alias_code);
        if (incoming && incoming.action_status === 'blocked') {
          continue;
        }

        const candAnswers = answersByToken.get(row.blind_user_token) || [];
        const analysis = scoreLiveCandidateServerSide(
          selfProfile,
          selfAnswers,
          row,
          candAnswers
        );

        // KRİTİK KVKK & GİZLİLİK KURALI:
        // Kırmızı çizgisi uyuşmayan adaylar sunucuda tamamen elenir; tarayıcıya ASLA gönderilmez!
        if (analysis.isBlockedByRedFilter) {
          continue;
        }

        const isMutual = Boolean(
          outgoing?.mutual_contact_unlocked || incoming?.mutual_contact_unlocked
        );
        const relationState = isMutual
          ? 'mutual_unlocked'
          : outgoing?.action_status === 'interested'
          ? 'requested'
          : 'none';

        const unlockedContact = isMutual ? decryptChosenContact(row) : null;
        const preferNotToSayTopics = isMutual
          ? extractPreferNotToSayTopics(candAnswers)
          : undefined;

        const candidate = {
          id: row.alias_code,
          poolCode: row.alias_code,
          isRealUser: true,
          firstName: row.first_name,
          lastNameInitial: '',
          gender: row.gender,
          age: row.age,
          birthYear: new Date().getFullYear() - row.age,
          hometown: row.hometown,
          heightCm: row.height_cm,
          bodyType: row.body_type,
          city: row.city,
          profession: 'Üye',
          personaTitle: `${row.city}`,
          relationshipDynamic: 'Ciddi Tanışma',
          shortIntro: '',
          characterTraits: row.character_traits || [],
          interests: row.interests || [],
          favoriteVibe: '',
          preferredContactPlatform: row.preferred_contact_platform || 'whatsapp',
          whatsappNumber: unlockedContact?.platform === 'whatsapp' ? unlockedContact.value : '',
          instagramHandle: unlockedContact?.platform === 'instagram' ? unlockedContact.value : '',
          emailAddress: unlockedContact?.platform === 'email' ? unlockedContact.value : '',
          encryptedContactHandle: 'Karşılıklı onayda açılır',
          smsVerified: true,
          relationState,
          ...(isMutual ? { preferNotToSayTopics } : {}),
          tags: {
            inanc: '',
            mezhep: '',
            cemaat: '',
            siyaset: '',
            takim: '',
            spor: '',
            alkol: '',
            giyim: '',
          },
          // SIFIR SIZINTI: Diğer kullanıcıların ham özel nitelikli yanıt ID'leri asla tarayıcıya iletilmez
          allTraitIds: [],
          excludedTraitIds: [],
        };

        matches.push({
          candidate,
          ...analysis,
        });
      }

      matches.sort((a, b) => b.overallScore - a.overallScore);

      await client.query('COMMIT');
      return sendJson(res, 200, { ok: true, matches });
    } catch {
      await client.query('ROLLBACK');
      return sendJson(res, 500, { ok: false, error: 'Aday listesi yüklenemedi.' });
    } finally {
      client.release();
    }
  }

  if (method !== 'POST' && method !== 'DELETE') {
    return sendJson(res, 405, { ok: false, error: 'Desteklenmeyen HTTP metodu.' });
  }

  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (method === 'POST' && !contentType.includes('application/json')) {
    return sendJson(res, 415, { ok: false, error: 'Sadece application/json kabul edilir.' });
  }

  let body = {};
  if (method === 'POST') {
    try {
      body = await readJsonBody(req);
    } catch (e) {
      return sendJson(res, e.status || 400, { ok: false, error: e.message });
    }
  }

  // =========================================================================
  // 3. POST /api/logout (Sunucu Taraflı Oturum İptali)
  // =========================================================================
  if (method === 'POST' && path === '/api/logout') {
    const session = getBearerSession(req);
    if (session) {
      revokeSessionJti(session.jti, session.exp);
    }
    return sendJson(res, 200, { ok: true, loggedOut: true });
  }

  // =========================================================================
  // 4. POST /api/verify-sms-otp (Netgsm TR Canlı SMS + Anti-Bombing + HMAC)
  // =========================================================================
  if (method === 'POST' && path === '/api/verify-sms-otp') {
    const action = String(body.action || '');
    const normPhone = normalizeTrPhone(body.phoneNumber);
    if (!isValidTrPhone(normPhone)) {
      return sendJson(res, 400, { ok: false, error: 'Geçersiz Türkiye cep telefonu numarası.' });
    }
    const phoneHash = hmacSha256Hex('PHONE-BLIND-V2', normPhone);

    if (action === 'send') {
      if (!allowRate(ipSmsSendRateMap, ipHash, 5, 15 * 60_000)) {
        return sendJson(res, 429, {
          ok: false,
          error: 'Bu bağlantıdan çok fazla SMS istendi. Lütfen 15 dakika sonra tekrar deneyin.',
        });
      }
      if (!allowRate(phoneSmsRateMap, phoneHash, 3, 10 * 60_000)) {
        return sendJson(res, 429, {
          ok: false,
          error: 'Bu numara için çok fazla SMS istendi. Lütfen 10 dakika bekleyin.',
        });
      }

      pruneMap(otpChallengeMap);
      const cid = `SMS-TR-${generateSecureHex(6)}`;
      const salt = generateSecureHex(16);
      const otpCode = generateCsprngCode6();
      const commitment = hmacSha256Hex('OTP-COMMIT-V2', `${salt}|${phoneHash}|${otpCode}`);
      const exp = Date.now() + 120_000;

      otpChallengeMap.set(cid, { attempts: 0, consumed: false, expiresAt: exp });
      const challengeToken = signToken({ cid, ph: phoneHash, s: salt, c: commitment, exp });

      const hasNetgsm = Boolean(
        process.env.NETGSM_USERCODE && process.env.NETGSM_PASSWORD && process.env.NETGSM_MSGHEADER
      );
      if (hasNetgsm) {
        try {
          const params = new URLSearchParams({
            usercode: String(process.env.NETGSM_USERCODE),
            password: String(process.env.NETGSM_PASSWORD),
            gsmno: normPhone,
            message: `BuDevir tek kullanimlik dogrulama kodunuz: ${otpCode}. Kimseyle paylasmayiniz.`,
            msgheader: String(process.env.NETGSM_MSGHEADER),
            dil: 'TR',
          });
          const netgsmResp = await fetch(
            `https://api.netgsm.com.tr/sms/send/get?${params.toString()}`,
            { signal: AbortSignal.timeout(8_000) }
          );
          const netgsmBody = (await netgsmResp.text()).trim();
          if (!netgsmResp.ok || !netgsmBody.startsWith('00')) {
            console.error('[BUDEVİR TR-API] Netgsm gönderim reddedildi, kod:', netgsmBody.slice(0, 12));
            return sendJson(res, 502, {
              ok: false,
              error: 'SMS doğrulama kodu operatör üzerinden iletilemedi. Lütfen tekrar deneyin.',
            });
          }
        } catch {
          return sendJson(res, 502, { ok: false, error: 'Türkiye SMS operatörüne ulaşılamadı.' });
        }
      }

      const allowSandbox = !hasNetgsm && process.env.SMS_SANDBOX_MODE === 'true';
      return sendJson(res, 200, {
        ok: true,
        challengeId: cid,
        challengeToken,
        expiresInSec: 120,
        gatewayMode: hasNetgsm ? 'live_tr_operator' : 'sandbox_preview',
        ...(allowSandbox ? { sandboxPreviewCode: otpCode } : {}),
      });
    }

    if (action === 'verify') {
      if (!allowRate(ipAuthRateMap, ipHash, 15, 15 * 60_000)) {
        return sendJson(res, 429, {
          ok: false,
          error: 'Çok fazla doğrulama denemesi yapıldı. Lütfen 15 dakika bekleyin.',
        });
      }
      const code = String(body.code || '').replace(/\D/g, '').slice(0, 6);
      const decoded = verifyToken(String(body.challengeToken || ''));
      if (!decoded || !decoded.cid) {
        return sendJson(res, 400, { ok: false, error: 'SMS oturumu geçersiz veya süresi doldu.' });
      }
      if (!timingSafeEqualStr(decoded.ph, phoneHash)) {
        return sendJson(res, 400, { ok: false, error: 'Telefon numarası uyuşmuyor.' });
      }

      const st = otpChallengeMap.get(decoded.cid);
      if (!st || st.consumed) {
        return sendJson(res, 400, { ok: false, error: 'Kod daha önce kullanıldı veya geçersiz.' });
      }
      if (st.attempts >= 3) {
        return sendJson(res, 429, { ok: false, lockedOut: true, error: '3 hatalı deneme; yeni kod isteyin.' });
      }

      const candidateCommit = hmacSha256Hex('OTP-COMMIT-V2', `${decoded.s}|${phoneHash}|${code}`);
      if (!timingSafeEqualStr(candidateCommit, decoded.c)) {
        st.attempts += 1;
        otpChallengeMap.set(decoded.cid, st);
        const rem = Math.max(0, 3 - st.attempts);
        return sendJson(res, 400, {
          ok: false,
          lockedOut: rem === 0,
          remainingAttempts: rem,
          error: rem === 0 ? 'Güvenlik kilidi devreye girdi.' : `Hatalı kod. Kalan hak: ${rem}`,
        });
      }

      st.consumed = true;
      otpChallengeMap.set(decoded.cid, st);

      const verificationProof = signToken({
        typ: 'sms_proof',
        cid: decoded.cid,
        ph: phoneHash,
        exp: Date.now() + 15 * 60_000,
      });

      return sendJson(res, 200, {
        ok: true,
        verified: true,
        verificationId: decoded.cid,
        verificationProof,
      });
    }

    return sendJson(res, 400, { ok: false, error: 'Geçersiz SMS işlemi.' });
  }

  // =========================================================================
  // 5. POST /api/login (Kayıtlı Üye Telefon + Tek Kullanımlık SMS Kanıtıyla Giriş)
  // =========================================================================
  if (method === 'POST' && path === '/api/login') {
    if (!allowRate(ipAuthRateMap, ipHash, 15, 15 * 60_000)) {
      return sendJson(res, 429, {
        ok: false,
        error: 'Çok fazla giriş denemesi yapıldı. Lütfen 15 dakika bekleyin.',
      });
    }

    const smsProof = verifyToken(String(body.smsVerificationProof || ''));
    if (!smsProof || smsProof.typ !== 'sms_proof' || !smsProof.cid) {
      return sendJson(res, 401, { ok: false, error: 'Geçerli SMS doğrulaması zorunludur.' });
    }
    if (isProofConsumed(smsProof.cid)) {
      return sendJson(res, 401, { ok: false, error: 'Bu doğrulama kanıtı daha önce kullanıldı. Yeni SMS kodu isteyin.' });
    }

    const normPhone = normalizeTrPhone(body.phoneNumber);
    const phoneHash = hmacSha256Hex('PHONE-BLIND-V2', normPhone);
    if (!timingSafeEqualStr(smsProof.ph, phoneHash)) {
      return sendJson(res, 401, { ok: false, error: 'Telefon numarası doğrulama ile uyuşmuyor.' });
    }

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.server_query_scope', 'login_lookup', true)`);

      const userRes = await client.query(
        `SELECT * FROM kullanici_profilleri WHERE phone_blind_hash = $1 LIMIT 1`,
        [phoneHash]
      );

      if (userRes.rows.length === 0) {
        await client.query('COMMIT');
        return sendJson(res, 404, {
          ok: false,
          notRegistered: true,
          error: 'Bu telefon numarasıyla kayıtlı hesap bulunamadı. Yeni kayıt oluşturabilirsiniz.',
        });
      }

      const row = userRes.rows[0];
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        row.blind_user_token,
      ]);

      const ansRes = await client.query(
        `SELECT question_id, selected_option_id, custom_text, follow_up_answers, excluded_red_ids
         FROM kullanici_cevaplari WHERE blind_user_token = $1`,
        [row.blind_user_token]
      );

      await writeAuditLog(client, row.blind_user_token, 'USER_LOGGED_IN_SMS', ipHash);
      await client.query('COMMIT');

      markProofConsumed(smsProof.cid, smsProof.exp);

      const sessionToken = signToken({
        typ: 'session',
        jti: generateSecureHex(12),
        blindUserToken: row.blind_user_token,
        aliasCode: row.alias_code,
        exp: Date.now() + 24 * 60 * 60_000,
      });

      const answersMap = {};
      for (const a of ansRes.rows) {
        answersMap[a.question_id] = {
          questionId: a.question_id,
          selectedOptionId: a.selected_option_id,
          customOtherText: a.custom_text || '',
          followUpSingleAnswers: a.follow_up_answers || {},
          followUpCustomTexts: {},
          excludedRedIds: a.excluded_red_ids || [],
        };
      }

      const decryptedPhone = decryptFieldAes256Gcm(row.encrypted_phone_number) || normPhone;
      const decryptedEmail = decryptFieldAes256Gcm(row.encrypted_email) || '';
      const decryptedLastName = decryptFieldAes256Gcm(row.encrypted_last_name) || '';
      const decryptedBirthDate = decryptFieldAes256Gcm(row.encrypted_birth_date) || '';
      const decryptedInstagram = decryptFieldAes256Gcm(row.encrypted_instagram) || '';

      return sendJson(res, 200, {
        ok: true,
        sessionToken,
        profile: {
          aliasCode: row.alias_code,
          firstName: row.first_name,
          lastName: decryptedLastName,
          phoneNumber: decryptedPhone,
          whatsappNumber: decryptedPhone,
          email: decryptedEmail,
          birthDate: decryptedBirthDate,
          hometown: row.hometown,
          city: row.city,
          gender: row.gender,
          lookingFor: row.looking_for,
          age: row.age,
          heightCm: row.height_cm,
          bodyType: row.body_type,
          instagramHandle: decryptedInstagram,
          characterTraits: row.character_traits || [],
          interests: row.interests || [],
          preferredContactPlatform: row.preferred_contact_platform || 'whatsapp',
          smsVerified: true,
          smsVerificationId: smsProof.cid,
          registrationCompleted: true,
        },
        answers: answersMap,
      });
    } catch {
      await client.query('ROLLBACK');
      return sendJson(res, 500, { ok: false, error: 'Giriş işlemi sırasında hata oluştu.' });
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 6. POST /api/register (AES-256-GCM Şifreli Kayıt + Sunucu İçi 18+ Doğrulama)
  // =========================================================================
  if (method === 'POST' && path === '/api/register') {
    if (!allowRate(ipAuthRateMap, ipHash, 15, 15 * 60_000)) {
      return sendJson(res, 429, {
        ok: false,
        error: 'Çok fazla kayıt denemesi yapıldı. Lütfen 15 dakika bekleyin.',
      });
    }

    const smsProof = verifyToken(String(body.smsVerificationProof || ''));
    if (!smsProof || smsProof.typ !== 'sms_proof' || !smsProof.cid) {
      return sendJson(res, 401, { ok: false, error: 'Geçerli SMS doğrulama kanıtı zorunludur.' });
    }
    if (isProofConsumed(smsProof.cid)) {
      return sendJson(res, 401, { ok: false, error: 'Bu doğrulama kanıtı daha önce kullanıldı. Yeni SMS kodu isteyin.' });
    }

    const normPhone = normalizeTrPhone(body.phoneNumber);
    if (!isValidTrPhone(normPhone)) {
      return sendJson(res, 400, { ok: false, error: 'Geçersiz cep telefonu numarası.' });
    }
    const phoneHash = hmacSha256Hex('PHONE-BLIND-V2', normPhone);
    if (!timingSafeEqualStr(smsProof.ph, phoneHash)) {
      return sendJson(res, 401, { ok: false, error: 'SMS doğrulaması ile telefon numarası uyuşmuyor.' });
    }

    if (body.kvkkAccepted !== true) {
      return sendJson(res, 400, { ok: false, error: 'KVKK aydınlatma ve açık rıza onayı zorunludur.' });
    }

    const firstName = cleanSafeText(body.firstName, 35);
    const lastName = cleanSafeText(body.lastName, 40);
    const email = cleanSafeText(body.email, 100).toLowerCase();
    const birthDate = cleanSafeText(body.birthDate, 10);
    const verifiedAge = calculateVerifiedAdultAge(birthDate);
    const hometown = cleanSafeText(body.hometown, 40);
    const city = cleanSafeText(body.city, 40);
    const instagramHandle = cleanSafeText(body.instagramHandle, 35).replace(/^@+/, '');

    if (firstName.length < 2 || lastName.length < 2) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli ad ve soyad zorunludur.' });
    }
    if (!isValidEmailAddress(email)) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli e-posta adresi zorunludur.' });
    }
    if (verifiedAge === null) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli doğum tarihi (18 yaş ve üzeri) zorunludur.' });
    }
    if (city.length < 2 || hometown.length < 2) {
      return sendJson(res, 400, { ok: false, error: 'Şehir ve memleket bilgisi zorunludur.' });
    }

    const preferredContact = ['whatsapp', 'instagram', 'email'].includes(body.preferredContactPlatform)
      ? body.preferredContactPlatform
      : 'whatsapp';
    if (preferredContact === 'instagram' && !/^[a-zA-Z0-9._]{2,30}$/.test(instagramHandle)) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli Instagram kullanıcı adı zorunludur.' });
    }

    const blindUserToken = `BLIND-TR-${hmacSha256Hex('USER-BLIND-V1', `${phoneHash}|${birthDate}`).slice(0, 32).toUpperCase()}`;
    const aliasCode = `UYE-${generateSecureHex(4)}`;
    const consentCode = `KVKK-TR-${new Date().getFullYear()}-${generateSecureHex(4)}`;

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.server_query_scope', 'login_lookup', true)`);
      const existingPhone = await client.query(
        `SELECT blind_user_token FROM kullanici_profilleri WHERE phone_blind_hash = $1 LIMIT 1`,
        [phoneHash]
      );
      if (
        existingPhone.rows.length > 0 &&
        existingPhone.rows[0].blind_user_token !== blindUserToken
      ) {
        await client.query('ROLLBACK');
        return sendJson(res, 409, {
          ok: false,
          alreadyRegistered: true,
          error:
            'Bu telefon numarasıyla zaten kayıtlı bir hesap bulunuyor. Lütfen "Giriş Yap" ekranından devam edin.',
        });
      }
      await client.query(`SELECT set_config('app.server_query_scope', '', true)`);
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        blindUserToken,
      ]);

      await client.query(
        `INSERT INTO kvkk_acik_riza_kayitlari (
          consent_code, blind_user_token, general_illumination_accepted,
          special_category_explicit_consent, zero_retention_pdf_accepted,
          tr_server_residency_accepted, client_ip_sha256, server_region
        ) VALUES ($1, $2, TRUE, TRUE, TRUE, TRUE, $3, $4)`,
        [consentCode, blindUserToken, ipHash, SERVER_REGION]
      );

      const upsertRes = await client.query(
        `INSERT INTO kullanici_profilleri (
          alias_code, blind_user_token, phone_blind_hash, first_name,
          encrypted_last_name, encrypted_phone_number, encrypted_email,
          encrypted_birth_date, encrypted_instagram,
          hometown, city, gender, looking_for, age, height_cm, body_type,
          character_traits, interests, preferred_contact_platform,
          sms_verified, sms_verification_id
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9,
          $10, $11, $12, $13, $14, $15, $16,
          $17, $18, $19, TRUE, $20
        )
        ON CONFLICT (blind_user_token) DO UPDATE SET
          phone_blind_hash = EXCLUDED.phone_blind_hash,
          first_name = EXCLUDED.first_name,
          encrypted_last_name = EXCLUDED.encrypted_last_name,
          encrypted_email = EXCLUDED.encrypted_email,
          encrypted_instagram = EXCLUDED.encrypted_instagram,
          city = EXCLUDED.city,
          hometown = EXCLUDED.hometown,
          gender = EXCLUDED.gender,
          looking_for = EXCLUDED.looking_for,
          age = EXCLUDED.age,
          height_cm = EXCLUDED.height_cm,
          body_type = EXCLUDED.body_type,
          character_traits = EXCLUDED.character_traits,
          interests = EXCLUDED.interests,
          preferred_contact_platform = EXCLUDED.preferred_contact_platform,
          updated_at = NOW()
        RETURNING alias_code`,
        [
          aliasCode,
          blindUserToken,
          phoneHash,
          firstName,
          encryptFieldAes256Gcm(lastName),
          encryptFieldAes256Gcm(normPhone),
          encryptFieldAes256Gcm(email),
          encryptFieldAes256Gcm(birthDate),
          instagramHandle ? encryptFieldAes256Gcm(instagramHandle) : null,
          hometown,
          city,
          body.gender === 'kadin' ? 'kadin' : 'erkek',
          body.gender === 'kadin' ? 'erkek' : 'kadin',
          verifiedAge,
          Math.max(145, Math.min(220, Number(body.heightCm) || 175)),
          cleanSafeText(body.bodyType || 'Orta yapılı', 40),
          cleanStringArray(body.characterTraits, 15, 40),
          cleanStringArray(body.interests, 15, 40),
          preferredContact,
          String(smsProof.cid),
        ]
      );

      const finalAlias = upsertRes.rows[0]?.alias_code || aliasCode;
      await writeAuditLog(client, blindUserToken, 'USER_REGISTERED_AES256', ipHash);
      await client.query('COMMIT');

      markProofConsumed(smsProof.cid, smsProof.exp);

      const sessionToken = signToken({
        typ: 'session',
        jti: generateSecureHex(12),
        blindUserToken,
        aliasCode: finalAlias,
        exp: Date.now() + 24 * 60 * 60_000,
      });

      return sendJson(res, 201, {
        ok: true,
        aliasCode: finalAlias,
        consentCode,
        sessionToken,
        serverRegion: SERVER_REGION,
      });
    } catch {
      await client.query('ROLLBACK');
      return sendJson(res, 500, { ok: false, error: 'Kayıt işlemi Türkiye sunucusunda tamamlanamadı.' });
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 7. POST /api/profile (Oturumlu Üye Profil Güncelleme — Yeni SMS Gerektirmez)
  // =========================================================================
  if (method === 'POST' && path === '/api/profile') {
    const session = getBearerSession(req);
    if (!session) {
      return sendJson(res, 401, { ok: false, error: 'Profil güncellemek için aktif oturum gereklidir.' });
    }

    const firstName = cleanSafeText(body.firstName, 35);
    const lastName = cleanSafeText(body.lastName, 40);
    const email = cleanSafeText(body.email, 100).toLowerCase();
    const birthDate = cleanSafeText(body.birthDate, 10);
    const verifiedAge = calculateVerifiedAdultAge(birthDate);
    const hometown = cleanSafeText(body.hometown, 40);
    const city = cleanSafeText(body.city, 40);
    const instagramHandle = cleanSafeText(body.instagramHandle, 35).replace(/^@+/, '');

    if (firstName.length < 2 || lastName.length < 2) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli ad ve soyad zorunludur.' });
    }
    if (!isValidEmailAddress(email)) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli e-posta adresi zorunludur.' });
    }
    if (verifiedAge === null) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli doğum tarihi (18 yaş ve üzeri) zorunludur.' });
    }
    if (city.length < 2 || hometown.length < 2) {
      return sendJson(res, 400, { ok: false, error: 'Şehir ve memleket bilgisi zorunludur.' });
    }

    const preferredContact = ['whatsapp', 'instagram', 'email'].includes(body.preferredContactPlatform)
      ? body.preferredContactPlatform
      : 'whatsapp';
    if (preferredContact === 'instagram' && !/^[a-zA-Z0-9._]{2,30}$/.test(instagramHandle)) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli Instagram kullanıcı adı zorunludur.' });
    }

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        session.blindUserToken,
      ]);

      await client.query(
        `UPDATE kullanici_profilleri SET
           first_name = $2,
           encrypted_last_name = $3,
           encrypted_email = $4,
           encrypted_birth_date = $5,
           encrypted_instagram = $6,
           hometown = $7,
           city = $8,
           gender = $9,
           looking_for = $10,
           age = $11,
           height_cm = $12,
           body_type = $13,
           character_traits = $14,
           interests = $15,
           preferred_contact_platform = $16,
           updated_at = NOW()
         WHERE blind_user_token = $1`,
        [
          session.blindUserToken,
          firstName,
          encryptFieldAes256Gcm(lastName),
          encryptFieldAes256Gcm(email),
          encryptFieldAes256Gcm(birthDate),
          instagramHandle ? encryptFieldAes256Gcm(instagramHandle) : null,
          hometown,
          city,
          body.gender === 'kadin' ? 'kadin' : 'erkek',
          body.gender === 'kadin' ? 'erkek' : 'kadin',
          verifiedAge,
          Math.max(145, Math.min(220, Number(body.heightCm) || 175)),
          cleanSafeText(body.bodyType || 'Orta yapılı', 40),
          cleanStringArray(body.characterTraits, 15, 40),
          cleanStringArray(body.interests, 15, 40),
          preferredContact,
        ]
      );

      await writeAuditLog(client, session.blindUserToken, 'USER_PROFILE_UPDATED', ipHash);
      await client.query('COMMIT');
      return sendJson(res, 200, { ok: true, updated: true });
    } catch {
      await client.query('ROLLBACK');
      return sendJson(res, 500, { ok: false, error: 'Profil güncellenemedi.' });
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 8. POST /api/answers (9 Özel Nitelikli Soru — Beyaz Liste & İzole Tablo)
  // =========================================================================
  if (method === 'POST' && path === '/api/answers') {
    const session = getBearerSession(req);
    if (!session) {
      return sendJson(res, 401, { ok: false, error: 'Yetkisiz istek. Önce kayıt tamamlanmalıdır.' });
    }

    const answersList = Array.isArray(body.answers) ? body.answers.slice(0, 9) : [];
    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        session.blindUserToken,
      ]);

      let savedCount = 0;
      for (const item of answersList) {
        if (!item || typeof item !== 'object') continue;
        const qId = String(item.questionId || '');
        if (!VALID_QUESTION_IDS.has(qId)) continue;
        const optId = cleanSafeTokenId(item.selectedOptionId);
        if (!optId) continue;

        const safeFollowUps = {};
        if (item.followUpSingleAnswers && typeof item.followUpSingleAnswers === 'object') {
          for (const [k, v] of Object.entries(item.followUpSingleAnswers).slice(0, 8)) {
            const fk = cleanSafeTokenId(k);
            const fv = cleanSafeTokenId(v);
            if (fk && fv) safeFollowUps[fk] = fv;
          }
        }

        const safeRedIds = Array.isArray(item.excludedRedIds)
          ? item.excludedRedIds.slice(0, 20).map(cleanSafeTokenId).filter(Boolean)
          : [];

        await client.query(
          `INSERT INTO kullanici_cevaplari (
            blind_user_token, question_id, selected_option_id,
            custom_text, follow_up_answers, excluded_red_ids
          ) VALUES ($1, $2, $3, $4, $5::jsonb, $6)
          ON CONFLICT (blind_user_token, question_id) DO UPDATE SET
            selected_option_id = EXCLUDED.selected_option_id,
            custom_text = EXCLUDED.custom_text,
            follow_up_answers = EXCLUDED.follow_up_answers,
            excluded_red_ids = EXCLUDED.excluded_red_ids,
            updated_at = NOW()`,
          [
            session.blindUserToken,
            qId,
            optId,
            item.customOtherText ? cleanSafeText(item.customOtherText, 140) : null,
            JSON.stringify(safeFollowUps),
            safeRedIds,
          ]
        );
        savedCount += 1;
      }

      await writeAuditLog(client, session.blindUserToken, 'SPECIAL_CATEGORY_ANSWERS_SAVED', ipHash);
      await client.query('COMMIT');
      return sendJson(res, 200, { ok: true, savedCount });
    } catch {
      await client.query('ROLLBACK');
      return sendJson(res, 500, { ok: false, error: 'Cevaplar kaydedilemedi.' });
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 9. POST /api/match-action (IDOR, Engel & Kırmızı Çizgi Korumalı Karşılıklı Onay)
  // =========================================================================
  if (method === 'POST' && path === '/api/match-action') {
    const session = getBearerSession(req);
    if (!session) {
      return sendJson(res, 401, { ok: false, error: 'Oturum gerekli.' });
    }
    if (!allowRate(sessionMatchActionRateMap, session.aliasCode, 30, 10 * 60_000)) {
      return sendJson(res, 429, {
        ok: false,
        error: 'Çok hızlı eşleşme işlemi yapıldı. Lütfen birkaç dakika bekleyin.',
      });
    }

    const targetAlias = cleanSafeText(body.targetAliasCode, 32);
    const actionStatus = String(body.action || '');
    const score = Math.max(0, Math.min(100, Number(body.compatibilityScore) || 0));

    if (
      !/^UYE-[A-F0-9]{6,16}$/.test(targetAlias) ||
      targetAlias === session.aliasCode ||
      !['interested', 'passed', 'blocked'].includes(actionStatus)
    ) {
      return sendJson(res, 400, { ok: false, error: 'Geçersiz eşleşme işlemi.' });
    }

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        session.blindUserToken,
      ]);
      await client.query(`SELECT set_config('app.current_alias_code', $1, true)`, [
        session.aliasCode,
      ]);
      await client.query(`SELECT set_config('app.server_query_scope', 'match_engine_read', true)`);

      const selfRes = await client.query(
        `SELECT looking_for FROM kullanici_profilleri WHERE blind_user_token = $1 LIMIT 1`,
        [session.blindUserToken]
      );
      const targetProfileRes = await client.query(
        `SELECT blind_user_token, gender, preferred_contact_platform,
                encrypted_phone_number, encrypted_instagram, encrypted_email
         FROM kullanici_profilleri WHERE alias_code = $1 LIMIT 1`,
        [targetAlias]
      );
      if (
        selfRes.rows.length === 0 ||
        targetProfileRes.rows.length === 0 ||
        targetProfileRes.rows[0].gender !== selfRes.rows[0].looking_for
      ) {
        await client.query('ROLLBACK');
        return sendJson(res, 404, { ok: false, error: 'Hedef profil bulunamadı.' });
      }

      const blockedCheck = await client.query(
        `SELECT id FROM eslesme_ve_iletisim_onaylari
         WHERE sender_alias = $1 AND receiver_alias = $2 AND action_status = 'blocked'
         LIMIT 1`,
        [targetAlias, session.aliasCode]
      );
      if (blockedCheck.rows.length > 0 && actionStatus === 'interested') {
        await client.query('ROLLBACK');
        return sendJson(res, 403, { ok: false, error: 'Bu işlem gerçekleştirilemiyor.' });
      }

      // Sunucu içi çift yönlü kırmızı çizgi kontrolü (Sahte alias ile atlatılamaz)
      const [selfAnsRes, targetAnsRes] = await Promise.all([
        client.query(
          `SELECT question_id, selected_option_id, follow_up_answers, excluded_red_ids
           FROM kullanici_cevaplari WHERE blind_user_token = $1`,
          [session.blindUserToken]
        ),
        client.query(
          `SELECT question_id, selected_option_id, follow_up_answers, excluded_red_ids
           FROM kullanici_cevaplari WHERE blind_user_token = $1`,
          [targetProfileRes.rows[0].blind_user_token]
        ),
      ]);

      if (
        actionStatus === 'interested' &&
        isMutuallyBlockedByRedFilter(selfAnsRes.rows, targetAnsRes.rows)
      ) {
        await client.query('ROLLBACK');
        return sendJson(res, 403, { ok: false, error: 'Kırmızı çizgi filtresi nedeniyle işlem reddedildi.' });
      }

      await client.query(
        `INSERT INTO eslesme_ve_iletisim_onaylari (
          sender_alias, receiver_alias, action_status, compatibility_score
        ) VALUES ($1, $2, $3, $4)
        ON CONFLICT (sender_alias, receiver_alias) DO UPDATE SET
          action_status = EXCLUDED.action_status,
          compatibility_score = EXCLUDED.compatibility_score`,
        [session.aliasCode, targetAlias, actionStatus, score]
      );

      let resultStatus = actionStatus === 'interested' ? 'requested' : actionStatus;
      let unlockedContact = null;
      let preferNotToSayTopics = null;

      if (actionStatus === 'interested') {
        const reciprocal = await client.query(
          `SELECT id FROM eslesme_ve_iletisim_onaylari
           WHERE sender_alias = $1 AND receiver_alias = $2 AND action_status = 'interested'
           LIMIT 1`,
          [targetAlias, session.aliasCode]
        );

        if (reciprocal.rows.length > 0) {
          await client.query(
            `UPDATE eslesme_ve_iletisim_onaylari
             SET mutual_contact_unlocked = TRUE, unlocked_at = NOW()
             WHERE (sender_alias = $1 AND receiver_alias = $2)
                OR (sender_alias = $2 AND receiver_alias = $1)`,
            [session.aliasCode, targetAlias]
          );

          unlockedContact = decryptChosenContact(targetProfileRes.rows[0]);
          preferNotToSayTopics = extractPreferNotToSayTopics(targetAnsRes.rows);

          resultStatus = 'mutual_unlocked';
          await writeAuditLog(client, session.blindUserToken, 'MUTUAL_MATCH_UNLOCKED', ipHash);
        }
      }

      await client.query('COMMIT');
      return sendJson(res, 200, {
        ok: true,
        status: resultStatus,
        ...(unlockedContact ? { unlockedContact } : {}),
        ...(preferNotToSayTopics !== null ? { preferNotToSayTopics } : {}),
      });
    } catch {
      await client.query('ROLLBACK');
      return sendJson(res, 500, { ok: false, error: 'Eşleşme işlemi kaydedilemedi.' });
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 10. DELETE /api/account (TCK m.138 — Kalıcı Veri İmhası + RLS Cascade + Oturum İptali)
  // =========================================================================
  if (method === 'DELETE' && path === '/api/account') {
    const session = getBearerSession(req);
    if (!session) {
      return sendJson(res, 401, { ok: false, error: 'Geçersiz oturum.' });
    }

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        session.blindUserToken,
      ]);
      await client.query(`SELECT set_config('app.current_alias_code', $1, true)`, [
        session.aliasCode,
      ]);

      await client.query(
        `DELETE FROM kullanici_profilleri WHERE blind_user_token = $1`,
        [session.blindUserToken]
      );

      await client.query(
        `INSERT INTO imha_denetim_kayitlari (destroyed_token_sha256, destruction_reason, client_ip_sha256)
         VALUES ($1, 'USER_REQUESTED_TCK_138_ERASURE', $2)`,
        [hmacSha256Hex('ERASED', session.blindUserToken), ipHash]
      );

      await client.query('COMMIT');
      revokeSessionJti(session.jti, session.exp);

      return sendJson(res, 200, {
        ok: true,
        erased: true,
        erasedAt: new Date().toISOString(),
      });
    } catch {
      await client.query('ROLLBACK');
      return sendJson(res, 500, { ok: false, error: 'Hesap imha işlemi başarısız oldu.' });
    } finally {
      client.release();
    }
  }

  return sendJson(res, 404, { ok: false, error: 'Uç nokta bulunamadı.' });
});

server.requestTimeout = 10_000;
server.headersTimeout = 5_000;
server.keepAliveTimeout = 5_000;
server.maxHeadersCount = 40;

ensureSchemaMigrations()
  .then(() => {
    server.listen(PORT, BIND_HOST, () => {
      console.log(`[BUDEVİR TR-API] ${SERVER_REGION} üzerinde http://${BIND_HOST}:${PORT} dinleniyor.`);
    });
  })
  .catch((err) => {
    console.error('[BUDEVİR TR-API] Veritabanı göç hatası:', err.message);
    process.exit(1);
  });
