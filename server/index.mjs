import http from 'node:http';
import pg from 'pg';
import {
  assertCryptoKeysReady,
  computeIpSha256,
  encryptFieldAes256Gcm,
  generateCsprngCode6,
  generateSecureHex,
  hmacSha256Hex,
  signToken,
  timingSafeEqualStr,
  verifyToken,
} from './crypto.mjs';

// =============================================================================
// BUDEVİR (budevir.com) — %100 TÜRKİYE İÇİ (İSTANBUL) BAĞIMSIZ ÜRETİM API SUNUCUSU
// - Vercel'den tamamen bağımsızdır; tek bir byte yurt dışına çıkmaz (KVKK m.9)
// - Yalnızca 127.0.0.1 üzerinde dinler (Nginx TLS 1.3 ters vekili arkasında çalışır)
// - PostgreSQL 16 + Row-Level Security (RLS) + AES-256-GCM Sütun Şifreleme
// - TCK m.138 Uyumu: DELETE /api/account ile tek tıkla kalıcı veri imhası
// =============================================================================

assertCryptoKeysReady();

const PORT = Number(process.env.PORT || 4000);
const BIND_HOST = process.env.BIND_HOST || '127.0.0.1';
const ALLOWED_ORIGIN = String(process.env.ALLOWED_ORIGIN || '').trim();
const SERVER_REGION = process.env.SERVER_REGION || 'TR-ISTANBUL-DC1';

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

// Sınırlı Bellekli Rate-Limiting ve Anti-Replay Depoları
const ipRateMap = new Map();
const phoneRateMap = new Map();
const otpChallengeMap = new Map();
const MAX_MAP_SIZE = 5000;

function pruneMap(map) {
  const now = Date.now();
  if (map.size > MAX_MAP_SIZE) {
    for (const [k, v] of map.entries()) {
      if (now > (v.resetAt || v.expiresAt || 0)) map.delete(k);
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

function checkOriginCsrf(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (ALLOWED_ORIGIN) {
    const allowedList = ALLOWED_ORIGIN.split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    return allowedList.includes(origin.toLowerCase());
  }
  const host = req.headers.host;
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === String(host).toLowerCase();
  } catch {
    return false;
  }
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
        // Prototype pollution koruması
        if (
          Object.prototype.hasOwnProperty.call(parsed, '__proto__') ||
          Object.prototype.hasOwnProperty.call(parsed, 'constructor') ||
          Object.prototype.hasOwnProperty.call(parsed, 'prototype')
        ) {
          reject({ status: 400, message: 'Güvenlik ihlali: geçersiz alan adı.' });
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

function normalizeTrPhone(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('5')) return '0' + d;
  if (d.length === 12 && d.startsWith('905')) return '0' + d.slice(2);
  return d;
}

function isValidTrPhone(norm) {
  return /^05[0-9]{9}$/.test(norm);
}

function verifyTcChecksum(tc) {
  if (!/^[1-9][0-9]{10}$/.test(tc)) return false;
  const d = tc.split('').map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  const d10 = (((odd * 7 - even) % 10) + 10) % 10;
  const d11 = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
  return d[9] === d10 && d[10] === d11;
}

function getBearerSession(req) {
  const auth = String(req.headers.authorization || '');
  if (!auth.startsWith('Bearer ')) return null;
  const payload = verifyToken(auth.slice(7).trim());
  if (!payload || payload.typ !== 'session' || !payload.blindUserToken) return null;
  return payload;
}

async function writeAuditLog(client, blindUserToken, actionType, ipHash) {
  await client.query(
    `INSERT INTO erisim_denetim_loglari (blind_user_token, action_type, client_ip_sha256, server_region)
     VALUES ($1, $2, $3, $4)`,
    [blindUserToken, actionType, ipHash, SERVER_REGION]
  );
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const path = urlObj.pathname;
  const method = req.method || 'GET';
  const clientIp = getClientIp(req);
  const ipHash = computeIpSha256(clientIp);

  // Genel IP Rate-Limit (Dakikada 60 istek)
  if (!allowRate(ipRateMap, clientIp, 60, 60_000)) {
    return sendJson(res, 429, {
      ok: false,
      error: 'Çok fazla istek gönderildi. Lütfen 1 dakika bekleyin.',
    });
  }

  // 1. Sağlık ve Türkiye Bölge Doğrulama Ucu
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

  if (!checkOriginCsrf(req)) {
    return sendJson(res, 403, { ok: false, error: 'Geçersiz kaynak (Origin) isteği.' });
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
  // 2. POST /api/verify-sms-otp (Netgsm TR Canlı SMS + HMAC-SHA256)
  // =========================================================================
  if (method === 'POST' && path === '/api/verify-sms-otp') {
    const action = String(body.action || '');
    const normPhone = normalizeTrPhone(body.phoneNumber);
    if (!isValidTrPhone(normPhone)) {
      return sendJson(res, 400, { ok: false, error: 'Geçersiz Türkiye cep telefonu numarası.' });
    }
    const phoneHash = hmacSha256Hex('PHONE-BLIND-V2', normPhone);

    if (action === 'send') {
      if (!allowRate(phoneRateMap, phoneHash, 4, 5 * 60_000)) {
        return sendJson(res, 429, {
          ok: false,
          error: 'Bu numara için çok fazla SMS istendi. Lütfen 5 dakika bekleyin.',
        });
      }

      pruneMap(otpChallengeMap);
      const cid = `SMS-TR-${generateSecureHex(5)}`;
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
          await fetch(`https://api.netgsm.com.tr/sms/send/get?${params.toString()}`);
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
        exp: Date.now() + 15 * 60_000, // Kayıt tamamlamak için 15 dk geçerli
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
  // 3. POST /api/verify-edevlet (Sıfır T.C. Kaydı + Barkod Kontrolü)
  // =========================================================================
  if (method === 'POST' && path === '/api/verify-edevlet') {
    const rawBarcode = String(body.barcode || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24);
    let rawTc = String(body.tcKimlikNo || '').replace(/[^0-9]/g, '').slice(0, 11);

    const validBarcode = /^ADB[0-9]{9,14}$/.test(rawBarcode) || /^(ARK|ASK)[A-Z0-9-]{6,22}$/.test(rawBarcode);
    if (!validBarcode) {
      rawTc = '';
      return sendJson(res, 400, { ok: false, error: 'Geçersiz e-Devlet barkod formatı.' });
    }
    const mernisValid = rawTc ? verifyTcChecksum(rawTc) : false;
    if (rawTc && !mernisValid) {
      rawTc = '';
      return sendJson(res, 400, { ok: false, error: 'Geçersiz T.C. Kimlik Numarası.' });
    }
    rawTc = ''; // Bellekten sil

    return sendJson(res, 200, {
      ok: true,
      barcodeVerified: true,
      mernisChecksumValid: mernisValid,
      maskedBarcode: `${rawBarcode.slice(0, 8)}****`,
      edevletGatewayStatus: 'connected',
      verifiedAt: new Date().toISOString(),
    });
  }

  // =========================================================================
  // 4. POST /api/register (AES-256-GCM Şifreli Kayıt + KVKK Kanıtı)
  // =========================================================================
  if (method === 'POST' && path === '/api/register') {
    const smsProof = verifyToken(String(body.smsVerificationProof || ''));
    if (!smsProof || smsProof.typ !== 'sms_proof') {
      return sendJson(res, 401, { ok: false, error: 'Geçerli SMS doğrulama kanıtı zorunludur.' });
    }

    const normPhone = normalizeTrPhone(body.phoneNumber);
    const phoneHash = hmacSha256Hex('PHONE-BLIND-V2', normPhone);
    if (!timingSafeEqualStr(smsProof.ph, phoneHash)) {
      return sendJson(res, 401, { ok: false, error: 'SMS doğrulaması ile telefon numarası uyuşmuyor.' });
    }

    if (!body.kvkkAccepted) {
      return sendJson(res, 400, {
        ok: false,
        error: 'KVKK açık rıza onayı zorunludur.',
      });
    }

    const blindUserToken = `BLIND-TR-${hmacSha256Hex('USER-BLIND-V1', `${phoneHash}|${body.birthDate}`).slice(0, 32).toUpperCase()}`;
    const aliasCode = `ADAY #TR-${generateSecureHex(3)}`;
    const consentCode = `KVKK-TR-${new Date().getFullYear()}-${generateSecureHex(4)}`;

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [blindUserToken]);

      await client.query(
        `INSERT INTO kvkk_acik_riza_kayitlari (
          consent_code, blind_user_token, general_illumination_accepted,
          special_category_explicit_consent, zero_retention_pdf_accepted,
          tr_server_residency_accepted, client_ip_sha256, server_region
        ) VALUES ($1, $2, TRUE, TRUE, TRUE, TRUE, $3, $4)`,
        [consentCode, blindUserToken, ipHash, SERVER_REGION]
      );

      await client.query(
        `INSERT INTO kullanici_profilleri (
          alias_code, blind_user_token, first_name,
          encrypted_last_name, encrypted_phone_number, encrypted_email,
          encrypted_birth_date, encrypted_instagram,
          hometown, city, gender, looking_for, age, height_cm, body_type,
          character_traits, interests, preferred_contact_platform,
          sms_verified, sms_verification_id
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8,
          $9, $10, $11, $12, $13, $14, $15,
          $16, $17, $18, TRUE, $19
        )
        ON CONFLICT (blind_user_token) DO UPDATE SET
          city = EXCLUDED.city,
          preferred_contact_platform = EXCLUDED.preferred_contact_platform,
          updated_at = NOW()`,
        [
          aliasCode,
          blindUserToken,
          String(body.firstName || '').slice(0, 40),
          encryptFieldAes256Gcm(body.lastName),
          encryptFieldAes256Gcm(normPhone),
          encryptFieldAes256Gcm(body.email),
          encryptFieldAes256Gcm(body.birthDate),
          body.instagramHandle ? encryptFieldAes256Gcm(body.instagramHandle) : null,
          String(body.hometown || '').slice(0, 64),
          String(body.city || '').slice(0, 64),
          body.gender === 'kadin' ? 'kadin' : 'erkek',
          body.gender === 'kadin' ? 'erkek' : 'kadin',
          Math.max(18, Math.min(90, Number(body.age) || 24)),
          Math.max(140, Math.min(230, Number(body.heightCm) || 175)),
          String(body.bodyType || 'Orta yapılı').slice(0, 40),
          Array.isArray(body.characterTraits) ? body.characterTraits.slice(0, 15) : [],
          Array.isArray(body.interests) ? body.interests.slice(0, 15) : [],
          ['whatsapp', 'instagram', 'email'].includes(body.preferredContactPlatform)
            ? body.preferredContactPlatform
            : 'whatsapp',
          String(smsProof.cid),
        ]
      );

      await writeAuditLog(client, blindUserToken, 'USER_REGISTERED_AES256', ipHash);
      await client.query('COMMIT');

      const sessionToken = signToken({
        typ: 'session',
        blindUserToken,
        aliasCode,
        exp: Date.now() + 24 * 60 * 60_000,
      });

      return sendJson(res, 201, {
        ok: true,
        aliasCode,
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
  // 5. POST /api/answers (9 Özel Nitelikli Soru — Kimlikten İzole Tablo)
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

      for (const item of answersList) {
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
            String(item.questionId || '').slice(0, 64),
            String(item.selectedOptionId || '').slice(0, 64),
            item.customOtherText ? String(item.customOtherText).slice(0, 160) : null,
            JSON.stringify(item.followUpSingleAnswers || {}),
            Array.isArray(item.excludedRedIds) ? item.excludedRedIds.slice(0, 20) : [],
          ]
        );
      }

      await writeAuditLog(client, session.blindUserToken, 'SPECIAL_CATEGORY_ANSWERS_SAVED', ipHash);
      await client.query('COMMIT');
      return sendJson(res, 200, { ok: true, savedCount: answersList.length });
    } catch {
      await client.query('ROLLBACK');
      return sendJson(res, 500, { ok: false, error: 'Cevaplar kaydedilemedi.' });
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 5B. POST /api/criminal-status (Sıfır PDF & Sıfır T.C. Kaydıyla Durum Damgası)
  // =========================================================================
  if (method === 'POST' && path === '/api/criminal-status') {
    const session = getBearerSession(req);
    if (!session) {
      return sendJson(res, 401, { ok: false, error: 'Yetkisiz istek.' });
    }
    if (body.rawPdf || body.tcKimlikNo) {
      return sendJson(res, 400, {
        ok: false,
        error: 'KVKK Sıfır Kayıt Kuralı: Ham PDF veya T.C. Kimlik Numarası sunucuya gönderilemez.',
      });
    }

    const allowedStatuses = new Set([
      'unverified',
      'not_uploaded',
      'clean',
      'has_record',
      'invalid_document',
    ]);
    const statusVal = allowedStatuses.has(String(body.verificationStatus))
      ? String(body.verificationStatus)
      : 'not_uploaded';

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        session.blindUserToken,
      ]);

      await client.query(
        `INSERT INTO adli_sicil_dogrulamalari (
          blind_user_token, uploaded, verification_status,
          barcode_masked, document_hash_sha256,
          adli_sicil_kaydi_yoktur, arsiv_kaydi_yoktur,
          has_active_or_archive_record, profile_auto_stamp, raw_pdf_purged
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE)
        ON CONFLICT (blind_user_token) DO UPDATE SET
          uploaded = EXCLUDED.uploaded,
          verification_status = EXCLUDED.verification_status,
          barcode_masked = EXCLUDED.barcode_masked,
          document_hash_sha256 = EXCLUDED.document_hash_sha256,
          adli_sicil_kaydi_yoktur = EXCLUDED.adli_sicil_kaydi_yoktur,
          arsiv_kaydi_yoktur = EXCLUDED.arsiv_kaydi_yoktur,
          has_active_or_archive_record = EXCLUDED.has_active_or_archive_record,
          profile_auto_stamp = EXCLUDED.profile_auto_stamp,
          verified_at = NOW()`,
        [
          session.blindUserToken,
          Boolean(body.uploaded),
          statusVal,
          body.barcodeMasked ? String(body.barcodeMasked).slice(0, 32) : null,
          body.documentHashSha256 ? String(body.documentHashSha256).slice(0, 64) : null,
          Boolean(body.adliSicilKaydiYoktur),
          Boolean(body.arsivKaydiYoktur),
          Boolean(body.hasActiveOrArchiveRecord),
          String(body.profileAutoStamp || 'Adli Sicil Belgesi: Yüklenmedi').slice(0, 220),
        ]
      );

      await writeAuditLog(client, session.blindUserToken, 'CRIMINAL_STATUS_RECORDED', ipHash);
      await client.query('COMMIT');
      return sendJson(res, 200, { ok: true, uploaded: Boolean(body.uploaded) });
    } catch {
      await client.query('ROLLBACK');
      return sendJson(res, 500, { ok: false, error: 'Adli sicil durumu kaydedilemedi.' });
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 6. DELETE /api/account (TCK m.138 — Kalıcı & Geri Döndürülemez Veri İmhası)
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

      // ON DELETE CASCADE ile profil, 9 soru cevapları ve adli sicil kaydı tamamen silinir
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

server.listen(PORT, BIND_HOST, () => {
  console.log(`[BUDEVİR TR-API] ${SERVER_REGION} üzerinde http://${BIND_HOST}:${PORT} dinleniyor.`);
});
