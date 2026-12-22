import http from 'node:http';
import net from 'node:net';
import pg from 'pg';
import {
  assertCryptoKeysReady,
  computeIpSha256,
  decryptFieldAes256Gcm,
  encryptFieldAes256Gcm,
  generateCsprngCode6,
  generateSecureHex,
  hmacSha256Hex,
  isBufferRsa2048Envelope,
  isRsa2048VaultActive,
  purgeExpiredDekCache,
  signToken,
  timingSafeEqualStr,
  verifyToken,
  zeroizeDekCache,
} from './crypto.mjs';
import {
  VALID_FOLLOWUPS_BY_QUESTION,
  VALID_FOLLOWUP_OPTIONS,
  VALID_OPTIONS_BY_QUESTION,
  VALID_REDS_BY_QUESTION,
  compareMatchResults,
  deriveMatchRelationState,
  isMutuallyBlockedByRedFilter,
  scoreLiveCandidateServerSide,
} from './matching.mjs';
import {
  canonicalizeEmailForBlindHash,
  isDisposableEmailDomain,
  isSmtpConfigured,
  isValidStrictEmail,
  normalizeEmailInput,
  sendBuDevirNewMatchAlertEmail,
  sendBuDevirOtpEmail,
} from './mailer.mjs';

// =============================================================================
// BUDEVİR (budevir.com) — %100 TÜRKİYE İÇİ SERTLEŞTİRİLMİŞ ÜRETİM API SUNUCUSU
// - Yalnızca 127.0.0.1 üzerinde dinler (Nginx TLS 1.3 ters vekili arkasında)
// - PostgreSQL 16 + Row-Level Security (RLS) + AES-256-GCM Sütun Şifreleme
// - Türkiye İçi Kurumsal SMTP (İsimtescil TR TLS 465) 6 Haneli E-posta Doğrulama
// - Kalıcı PostgreSQL İptal/Anti-Replay Tablosu (Yeniden başlatmada / DDoS'ta fail-closed)
// - Küresel E-posta & SMS Devre Kesici (Botnet saldırı ve kota tüketme koruması)
// - Sunucu İçi 9 Soru Kapısı + Beyaz Listeli Seçenek Doğrulaması + Sıfır Veri Sızıntısı
// - O(1) DDoS Hız Sınırı + 5sn DB Sorgu Zaman Aşımı + TCK m.138 Kalıcı Veri İmhası
// =============================================================================

assertCryptoKeysReady();

process.on('unhandledRejection', (err) => {
  console.error('[BUDEVİR TR-API] İşlenmeyen hata:', err instanceof Error ? err.message : 'unknown');
});

process.on('uncaughtException', (err) => {
  console.error('[BUDEVİR TR-API] Kritik istisna, güvenli yeniden başlatma:', err instanceof Error ? err.message : 'unknown');
  process.exit(1);
});

function parseBoundedIntEnv(name, fallback, min, max) {
  const raw = String(process.env[name] ?? '').trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

const PORT = parseBoundedIntEnv('PORT', 4000, 1, 65535);
const BIND_HOST = process.env.BIND_HOST || '127.0.0.1';
const ALLOWED_ORIGIN = String(process.env.ALLOWED_ORIGIN || '').trim();
const ALLOWED_ORIGIN_LIST = ALLOWED_ORIGIN
  ? ALLOWED_ORIGIN.split(',')
      .map((s) => s.trim().toLowerCase().replace(/\/+$/, ''))
      .filter(Boolean)
  : [];
const SERVER_REGION = process.env.SERVER_REGION || 'TR-ISTANBUL-DC1';
const SMS_AUTH_ENABLED = process.env.SMS_AUTH_ENABLED === 'true';
const EMAIL_OTP_LOGIN_HOURLY_CAP = parseBoundedIntEnv('EMAIL_OTP_GLOBAL_HOURLY_CAP', 60, 10, 5000);
const EMAIL_OTP_LOGIN_DAILY_CAP = parseBoundedIntEnv('EMAIL_OTP_GLOBAL_DAILY_CAP', 300, 20, 50000);
const EMAIL_OTP_REGISTER_HOURLY_CAP = parseBoundedIntEnv('EMAIL_OTP_REGISTER_HOURLY_CAP', 40, 10, 5000);
const EMAIL_OTP_REGISTER_DAILY_CAP = parseBoundedIntEnv('EMAIL_OTP_REGISTER_DAILY_CAP', 200, 20, 50000);
const SMS_GLOBAL_HOURLY_CAP = parseBoundedIntEnv('SMS_GLOBAL_HOURLY_CAP', 40, 5, 2000);
const SMS_GLOBAL_DAILY_CAP = parseBoundedIntEnv('SMS_GLOBAL_DAILY_CAP', 200, 10, 10000);

const { Pool } = pg;
function createDbPoolConfig(overrides = {}) {
  return {
    ...(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {}),
    ssl:
      process.env.DATABASE_SSL === 'true'
        ? { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false' }
        : false,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
    query_timeout: 5_000,
    ...overrides,
  };
}

let dbPool = new Pool(createDbPoolConfig());

function attachPoolErrorHandler(pool) {
  pool.on('error', (err) => {
    console.error('[BUDEVİR TR-API] PostgreSQL havuz uyarısı:', err.message);
  });
}
attachPoolErrorHandler(dbPool);

// Canlı veritabanında sıfır kesintiyle çalışan idempotent şema & RLS göçü
async function ensureSchemaMigrations() {
  const adminPool = dbPool;
  let shouldDropToRuntimeUser = false;
  let runtimeDbPassword = '';
  const client = await adminPool.connect();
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
      ALTER TABLE kullanici_profilleri
        ADD COLUMN IF NOT EXISTS email_blind_hash VARCHAR(64);
    `);
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_kullanici_email_blind_hash
        ON kullanici_profilleri (email_blind_hash)
        WHERE email_blind_hash IS NOT NULL;
    `);
    await client.query(`
      ALTER TABLE kullanici_profilleri
        ADD COLUMN IF NOT EXISTS bio VARCHAR(260) NOT NULL DEFAULT '';
    `);
    await client.query(`
      ALTER TABLE kullanici_profilleri
        ADD COLUMN IF NOT EXISTS notify_on_match_email BOOLEAN NOT NULL DEFAULT FALSE;
    `);
    await client.query(`
      ALTER TABLE kullanici_profilleri
        ADD COLUMN IF NOT EXISTS last_match_notify_at TIMESTAMPTZ;
    `);
    await client.query(`
      ALTER TABLE kullanici_profilleri
        ADD COLUMN IF NOT EXISTS first_completed_at TIMESTAMPTZ;
    `);
    await client.query(`
      ALTER TABLE kullanici_cevaplari
        ADD COLUMN IF NOT EXISTS encrypted_payload BYTEA;
    `);
    await client.query(`
      ALTER TABLE eslesme_ve_iletisim_onaylari
        ADD COLUMN IF NOT EXISTS action_status VARCHAR(16) NOT NULL DEFAULT 'interested';
    `);
    await client.query(`
      ALTER TABLE eslesme_ve_iletisim_onaylari
        ALTER COLUMN compatibility_score SET DEFAULT 0;
    `);
    // Legacy zero_retention_pdf_accepted kısıtını geçmiş satırlara dokunmadan gerçek toplanan 3 onayla hizala
    await client.query(`
      ALTER TABLE kvkk_acik_riza_kayitlari
        ALTER COLUMN zero_retention_pdf_accepted SET DEFAULT FALSE;
      ALTER TABLE kvkk_acik_riza_kayitlari
        DROP CONSTRAINT IF EXISTS chk_all_kvkk_consents_true;
      ALTER TABLE kvkk_acik_riza_kayitlari
        ADD CONSTRAINT chk_all_kvkk_consents_true CHECK (
          general_illumination_accepted = TRUE AND
          special_category_explicit_consent = TRUE AND
          tr_server_residency_accepted = TRUE
        );
    `);

    // Kalıcı Oturum İptal ve Tek Kullanımlık SMS Kanıtı Tablosu (Fail-Closed / Anti-Eviction)
    await client.query(`
      CREATE TABLE IF NOT EXISTS guvenlik_iptal_kayitlari (
        token_key VARCHAR(96) PRIMARY KEY,
        token_type VARCHAR(24) NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL
      );
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_guvenlik_iptal_exp
        ON guvenlik_iptal_kayitlari (expires_at);
    `);

    // Kalıcı Saatlik E-posta Bildirim Kotası Tablosu (Yeniden Başlatmada Sıfırlanmaz)
    await client.query(`
      CREATE TABLE IF NOT EXISTS bildirim_kota_sayaclari (
        bucket_key VARCHAR(32) PRIMARY KEY,
        sent_count INTEGER NOT NULL DEFAULT 0,
        expires_at TIMESTAMPTZ NOT NULL
      );
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_bildirim_kota_exp
        ON bildirim_kota_sayaclari (expires_at);
    `);

    await client.query(`
      ALTER TABLE kvkk_acik_riza_kayitlari ENABLE ROW LEVEL SECURITY;
      ALTER TABLE kvkk_acik_riza_kayitlari FORCE ROW LEVEL SECURITY;
      ALTER TABLE kullanici_profilleri ENABLE ROW LEVEL SECURITY;
      ALTER TABLE kullanici_profilleri FORCE ROW LEVEL SECURITY;
      ALTER TABLE kullanici_cevaplari ENABLE ROW LEVEL SECURITY;
      ALTER TABLE kullanici_cevaplari FORCE ROW LEVEL SECURITY;
      ALTER TABLE adli_sicil_dogrulamalari ENABLE ROW LEVEL SECURITY;
      ALTER TABLE adli_sicil_dogrulamalari FORCE ROW LEVEL SECURITY;
      ALTER TABLE eslesme_ve_iletisim_onaylari ENABLE ROW LEVEL SECURITY;
      ALTER TABLE eslesme_ve_iletisim_onaylari FORCE ROW LEVEL SECURITY;

      DROP POLICY IF EXISTS rls_own_profile_isolation ON kullanici_profilleri;
      DROP POLICY IF EXISTS rls_profile_select ON kullanici_profilleri;
      DROP POLICY IF EXISTS rls_profile_insert ON kullanici_profilleri;
      DROP POLICY IF EXISTS rls_profile_update ON kullanici_profilleri;
      DROP POLICY IF EXISTS rls_profile_delete ON kullanici_profilleri;
      CREATE POLICY rls_profile_select ON kullanici_profilleri
        FOR SELECT
        USING (
          blind_user_token = current_setting('app.current_blind_user_token', true)
          OR current_setting('app.server_query_scope', true) IN ('login_lookup', 'match_engine_read')
        );
      CREATE POLICY rls_profile_insert ON kullanici_profilleri
        FOR INSERT
        WITH CHECK (
          blind_user_token = current_setting('app.current_blind_user_token', true)
        );
      CREATE POLICY rls_profile_update ON kullanici_profilleri
        FOR UPDATE
        USING (
          blind_user_token = current_setting('app.current_blind_user_token', true)
        )
        WITH CHECK (
          blind_user_token = current_setting('app.current_blind_user_token', true)
        );
      CREATE POLICY rls_profile_delete ON kullanici_profilleri
        FOR DELETE
        USING (
          blind_user_token = current_setting('app.current_blind_user_token', true)
        );
    `);

    await client.query(`
      DROP POLICY IF EXISTS rls_own_answers_isolation ON kullanici_cevaplari;
      DROP POLICY IF EXISTS rls_answers_select ON kullanici_cevaplari;
      DROP POLICY IF EXISTS rls_answers_insert ON kullanici_cevaplari;
      DROP POLICY IF EXISTS rls_answers_update ON kullanici_cevaplari;
      DROP POLICY IF EXISTS rls_answers_delete ON kullanici_cevaplari;
      CREATE POLICY rls_answers_select ON kullanici_cevaplari
        FOR SELECT
        USING (
          blind_user_token = current_setting('app.current_blind_user_token', true)
          OR current_setting('app.server_query_scope', true) = 'match_engine_read'
        );
      CREATE POLICY rls_answers_insert ON kullanici_cevaplari
        FOR INSERT
        WITH CHECK (
          blind_user_token = current_setting('app.current_blind_user_token', true)
        );
      CREATE POLICY rls_answers_update ON kullanici_cevaplari
        FOR UPDATE
        USING (
          blind_user_token = current_setting('app.current_blind_user_token', true)
        )
        WITH CHECK (
          blind_user_token = current_setting('app.current_blind_user_token', true)
        );
      CREATE POLICY rls_answers_delete ON kullanici_cevaplari
        FOR DELETE
        USING (
          blind_user_token = current_setting('app.current_blind_user_token', true)
        );
    `);

    await client.query(`
      DROP POLICY IF EXISTS rls_matches_isolation ON eslesme_ve_iletisim_onaylari;
      DROP POLICY IF EXISTS rls_matches_select ON eslesme_ve_iletisim_onaylari;
      DROP POLICY IF EXISTS rls_matches_insert ON eslesme_ve_iletisim_onaylari;
      DROP POLICY IF EXISTS rls_matches_update ON eslesme_ve_iletisim_onaylari;
      DROP POLICY IF EXISTS rls_matches_delete ON eslesme_ve_iletisim_onaylari;
      CREATE POLICY rls_matches_select ON eslesme_ve_iletisim_onaylari
        FOR SELECT
        USING (
          sender_alias = current_setting('app.current_alias_code', true)
          OR receiver_alias = current_setting('app.current_alias_code', true)
          OR current_setting('app.server_query_scope', true) = 'match_engine_read'
        );
      CREATE POLICY rls_matches_insert ON eslesme_ve_iletisim_onaylari
        FOR INSERT
        WITH CHECK (
          sender_alias = current_setting('app.current_alias_code', true)
        );
      CREATE POLICY rls_matches_update ON eslesme_ve_iletisim_onaylari
        FOR UPDATE
        USING (
          sender_alias = current_setting('app.current_alias_code', true)
          OR receiver_alias = current_setting('app.current_alias_code', true)
        )
        WITH CHECK (
          sender_alias = current_setting('app.current_alias_code', true)
          OR receiver_alias = current_setting('app.current_alias_code', true)
        );
      CREATE POLICY rls_matches_delete ON eslesme_ve_iletisim_onaylari
        FOR DELETE
        USING (
          sender_alias = current_setting('app.current_alias_code', true)
          OR receiver_alias = current_setting('app.current_alias_code', true)
        );
    `);

    await client.query(`
      DROP POLICY IF EXISTS rls_own_kvkk_consent_isolation ON kvkk_acik_riza_kayitlari;
      CREATE POLICY rls_own_kvkk_consent_isolation ON kvkk_acik_riza_kayitlari
        FOR ALL
        USING (blind_user_token = current_setting('app.current_blind_user_token', true))
        WITH CHECK (blind_user_token = current_setting('app.current_blind_user_token', true));
    `);

    // Değiştirilemezlik (Append-Only) tetikleyicileri & performans indeksleri
    await client.query(`
      CREATE OR REPLACE FUNCTION prevent_audit_mutation() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'KVKK 2018/10 & TCK 138: Denetim, açık rıza ve imha kayıtları değiştirilemez veya silinemez!';
      END;
      $$ LANGUAGE plpgsql;
      DROP TRIGGER IF EXISTS trg_immutable_access_log ON erisim_denetim_loglari;
      CREATE TRIGGER trg_immutable_access_log
        BEFORE UPDATE OR DELETE ON erisim_denetim_loglari
        FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
      DROP TRIGGER IF EXISTS trg_immutable_access_log_truncate ON erisim_denetim_loglari;
      CREATE TRIGGER trg_immutable_access_log_truncate
        BEFORE TRUNCATE ON erisim_denetim_loglari
        FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_mutation();
      DROP TRIGGER IF EXISTS trg_immutable_destruction_log ON imha_denetim_kayitlari;
      CREATE TRIGGER trg_immutable_destruction_log
        BEFORE UPDATE OR DELETE ON imha_denetim_kayitlari
        FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
      DROP TRIGGER IF EXISTS trg_immutable_destruction_log_truncate ON imha_denetim_kayitlari;
      CREATE TRIGGER trg_immutable_destruction_log_truncate
        BEFORE TRUNCATE ON imha_denetim_kayitlari
        FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_mutation();
      DROP TRIGGER IF EXISTS trg_immutable_kvkk_consent ON kvkk_acik_riza_kayitlari;
      CREATE TRIGGER trg_immutable_kvkk_consent
        BEFORE UPDATE OR DELETE ON kvkk_acik_riza_kayitlari
        FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
      DROP TRIGGER IF EXISTS trg_immutable_kvkk_consent_truncate ON kvkk_acik_riza_kayitlari;
      CREATE TRIGGER trg_immutable_kvkk_consent_truncate
        BEFORE TRUNCATE ON kvkk_acik_riza_kayitlari
        FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_mutation();
      CREATE INDEX IF NOT EXISTS idx_kullanici_gender_looking_created
        ON kullanici_profilleri (gender, looking_for, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_eslesme_receiver_sender
        ON eslesme_ve_iletisim_onaylari (receiver_alias, sender_alias);
      CREATE INDEX IF NOT EXISTS idx_erisim_log_token_date
        ON erisim_denetim_loglari (blind_user_token, logged_at DESC);
      CREATE INDEX IF NOT EXISTS idx_kvkk_consent_token
        ON kvkk_acik_riza_kayitlari (blind_user_token);
    `);

    // Gerçek RLS izolasyonu için süper kullanıcı OLMAYAN (NOBYPASSRLS) çalışma rolü
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'budevir_runtime') THEN
          CREATE ROLE budevir_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
        ELSIF EXISTS (
          SELECT 1 FROM pg_roles
          WHERE rolname = 'budevir_runtime'
            AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls)
        ) THEN
          ALTER ROLE budevir_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
        END IF;
        IF NOT pg_has_role(current_user, 'budevir_runtime', 'MEMBER') THEN
          EXECUTE format('GRANT budevir_runtime TO %I', current_user);
        END IF;
      END
      $$;
      REVOKE ALL ON ALL TABLES IN SCHEMA public FROM budevir_runtime;
      GRANT USAGE ON SCHEMA public TO budevir_runtime;
      GRANT SELECT, INSERT, UPDATE, DELETE ON
        kullanici_profilleri,
        kullanici_cevaplari,
        eslesme_ve_iletisim_onaylari,
        adli_sicil_dogrulamalari,
        guvenlik_iptal_kayitlari,
        bildirim_kota_sayaclari
      TO budevir_runtime;
      GRANT SELECT, INSERT ON kvkk_acik_riza_kayitlari TO budevir_runtime;
      GRANT INSERT ON erisim_denetim_loglari, imha_denetim_kayitlari TO budevir_runtime;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO budevir_runtime;
    `);

    // Fail-closed RSA-2048 kontrolü: Veritabanında BDR2 satırı varken RSA anahtarları eksikse sunucuyu AÇMA
    if (!isRsa2048VaultActive()) {
      await client.query('BEGIN');
      let hasBdr2 = false;
      try {
        await client.query(`SELECT set_config('app.server_query_scope', 'match_engine_read', true)`);
        const bdr2Check = await client.query(`
          SELECT 1 FROM kullanici_profilleri
          WHERE substring(encrypted_email from 1 for 4) = decode('42445232', 'hex')
             OR substring(encrypted_last_name from 1 for 4) = decode('42445232', 'hex')
             OR substring(encrypted_phone_number from 1 for 4) = decode('42445232', 'hex')
             OR substring(encrypted_birth_date from 1 for 4) = decode('42445232', 'hex')
             OR (encrypted_instagram IS NOT NULL AND substring(encrypted_instagram from 1 for 4) = decode('42445232', 'hex'))
          LIMIT 1
        `);
        const bdr2AnsCheck = await client.query(`
          SELECT 1 FROM kullanici_cevaplari
          WHERE encrypted_payload IS NOT NULL
            AND substring(encrypted_payload from 1 for 4) = decode('42445232', 'hex')
          LIMIT 1
        `);
        hasBdr2 = bdr2Check.rows.length > 0 || bdr2AnsCheck.rows.length > 0;
        await client.query('COMMIT');
      } catch (checkErr) {
        await client.query('ROLLBACK').catch(() => {});
        throw checkErr;
      }
      if (hasBdr2) {
        throw new Error(
          'KRİTİK GÜVENLİK HATASI: Veritabanında RSA-2048 (BDR2) şifreli kayıtlar var ancak VAULT_RSA_* anahtarları tanımlı değil. Sunucu fail-closed durduruldu.'
        );
      }
    }

    // Mevcut tüm profillerde email_blind_hash değerini güncel RFC 5233 kanonikleştirme kuralıyla hizala
    // (eski sürümde özel alan adlarındaki '+' etiketleri birleşmişse güvenli biçimde ayrıştırılır)
    await client.query('BEGIN');
    try {
      await client.query(`SELECT set_config('app.server_query_scope', 'login_lookup', true)`);
      const allEmailRes = await client.query(
        `SELECT id, blind_user_token, email_blind_hash, encrypted_email
         FROM kullanici_profilleri`
      );
      let emailMigrationFailures = 0;
      for (const row of allEmailRes.rows) {
        await client.query('SAVEPOINT sp_email_bf');
        try {
          const decEmail = decryptFieldAes256Gcm(row.encrypted_email);
          const clean = normalizeEmailInput(decEmail);
          if (!isValidStrictEmail(clean)) {
            await client.query('RELEASE SAVEPOINT sp_email_bf');
            continue;
          }
          const eHash = hmacSha256Hex('EMAIL-BLIND-V1', canonicalizeEmailForBlindHash(clean));
          if (row.email_blind_hash === eHash) {
            await client.query('RELEASE SAVEPOINT sp_email_bf');
            continue;
          }
          await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
            row.blind_user_token,
          ]);
          await client.query(
            `UPDATE kullanici_profilleri SET email_blind_hash = $1 WHERE id = $2`,
            [eHash, row.id]
          );
          await client.query('RELEASE SAVEPOINT sp_email_bf');
        } catch {
          emailMigrationFailures += 1;
          await client.query('ROLLBACK TO SAVEPOINT sp_email_bf');
          await client.query('RELEASE SAVEPOINT sp_email_bf');
        }
      }
      if (emailMigrationFailures > 0 && process.env.NODE_ENV === 'production') {
        throw new Error(
          `KRİTİK GÖÇ HATASI: ${emailMigrationFailures} profilin email_blind_hash güncellemesi başarısız oldu (fail-closed).`
        );
      }
      // Eski düz metin 9 soru cevapları varsa otomatik AES-256-GCM şifreleyip düz metin sütunları temizle
      await client.query(`SELECT set_config('app.server_query_scope', 'match_engine_read', true)`);
      const plainAnswersRes = await client.query(
        `SELECT id, blind_user_token, question_id, selected_option_id,
                custom_text, follow_up_answers, excluded_red_ids
         FROM kullanici_cevaplari
         WHERE encrypted_payload IS NULL`
      );
      for (const aRow of plainAnswersRes.rows) {
        await client.query('SAVEPOINT sp_plain_ans');
        try {
          const cipherBuf = encryptFieldAes256Gcm(
            JSON.stringify({
              selectedOptionId: aRow.selected_option_id || '',
              customOtherText: aRow.custom_text || '',
              followUpSingleAnswers: aRow.follow_up_answers || {},
              followUpCustomTexts: {},
              excludedRedIds: Array.isArray(aRow.excluded_red_ids) ? aRow.excluded_red_ids : [],
            })
          );
          await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
            aRow.blind_user_token,
          ]);
          await client.query(
            `UPDATE kullanici_cevaplari
             SET encrypted_payload = $1,
                 selected_option_id = 'ENC_AES256_GCM',
                 custom_text = NULL,
                 follow_up_answers = '{}'::jsonb,
                 excluded_red_ids = '{}'
             WHERE id = $2`,
            [cipherBuf, aRow.id]
          );
          await client.query('RELEASE SAVEPOINT sp_plain_ans');
        } catch {
          // Yalnızca hatalı satırı geri al, tüm göç işlemini bozma
          await client.query('ROLLBACK TO SAVEPOINT sp_plain_ans');
          await client.query('RELEASE SAVEPOINT sp_plain_ans');
        }
      }

      // RSA-2048 (BDR2) aktifse yalnızca henüz yükseltilmemiş eski AES-256-GCM satırlarını toplu yükselt
      if (isRsa2048VaultActive()) {
        await client.query(`SELECT set_config('app.server_query_scope', 'login_lookup', true)`);
        const profRows = await client.query(
          `SELECT id, blind_user_token, encrypted_last_name, encrypted_phone_number,
                  encrypted_email, encrypted_birth_date, encrypted_instagram
           FROM kullanici_profilleri
           WHERE substring(encrypted_email from 1 for 4) <> decode('42445232', 'hex')
              OR substring(encrypted_last_name from 1 for 4) <> decode('42445232', 'hex')
              OR substring(encrypted_phone_number from 1 for 4) <> decode('42445232', 'hex')
              OR substring(encrypted_birth_date from 1 for 4) <> decode('42445232', 'hex')
              OR (encrypted_instagram IS NOT NULL AND substring(encrypted_instagram from 1 for 4) <> decode('42445232', 'hex'))
           LIMIT 200`
        );
        for (const pRow of profRows.rows) {
          await client.query('SAVEPOINT sp_rsa_prof');
          try {
            const needsUpgrade =
              !isBufferRsa2048Envelope(pRow.encrypted_last_name) ||
              !isBufferRsa2048Envelope(pRow.encrypted_phone_number) ||
              !isBufferRsa2048Envelope(pRow.encrypted_email) ||
              !isBufferRsa2048Envelope(pRow.encrypted_birth_date) ||
              (pRow.encrypted_instagram && !isBufferRsa2048Envelope(pRow.encrypted_instagram));
            if (!needsUpgrade) {
              await client.query('RELEASE SAVEPOINT sp_rsa_prof');
              continue;
            }

            const upgradeRequiredCol = (buf, fallbackIfEmpty = null) => {
              if (!buf || isBufferRsa2048Envelope(buf)) return buf;
              const plain = decryptFieldAes256Gcm(buf);
              if (plain === null) return buf;
              if (!plain) {
                return fallbackIfEmpty !== null ? encryptFieldAes256Gcm(fallbackIfEmpty) : buf;
              }
              return encryptFieldAes256Gcm(plain);
            };
            const upgradeOptionalCol = (buf) => {
              if (!buf || isBufferRsa2048Envelope(buf)) return buf;
              const plain = decryptFieldAes256Gcm(buf);
              if (plain === null) return buf;
              return plain ? encryptFieldAes256Gcm(plain) : null;
            };

            await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
              pRow.blind_user_token,
            ]);
            await client.query(
              `UPDATE kullanici_profilleri
               SET encrypted_last_name = $2,
                   encrypted_phone_number = $3,
                   encrypted_email = $4,
                   encrypted_birth_date = $5,
                   encrypted_instagram = $6
               WHERE id = $1`,
              [
                pRow.id,
                upgradeRequiredCol(pRow.encrypted_last_name),
                upgradeRequiredCol(pRow.encrypted_phone_number, 'BELIRTILMEDI'),
                upgradeRequiredCol(pRow.encrypted_email),
                upgradeRequiredCol(pRow.encrypted_birth_date),
                upgradeOptionalCol(pRow.encrypted_instagram),
              ]
            );
            await client.query('RELEASE SAVEPOINT sp_rsa_prof');
          } catch {
            // Yalnızca hatalı satırı geri al, tüm göç işlemini bozma
            await client.query('ROLLBACK TO SAVEPOINT sp_rsa_prof');
            await client.query('RELEASE SAVEPOINT sp_rsa_prof');
          }
        }

        await client.query(`SELECT set_config('app.server_query_scope', 'match_engine_read', true)`);
        const ansRows = await client.query(
          `SELECT id, blind_user_token, encrypted_payload
           FROM kullanici_cevaplari
           WHERE encrypted_payload IS NOT NULL
             AND substring(encrypted_payload from 1 for 4) <> decode('42445232', 'hex')
           LIMIT 500`
        );
        for (const aRow of ansRows.rows) {
          await client.query('SAVEPOINT sp_rsa_ans');
          try {
            if (isBufferRsa2048Envelope(aRow.encrypted_payload)) {
              await client.query('RELEASE SAVEPOINT sp_rsa_ans');
              continue;
            }
            const plain = decryptFieldAes256Gcm(aRow.encrypted_payload);
            if (!plain) {
              await client.query('RELEASE SAVEPOINT sp_rsa_ans');
              continue;
            }
            const upgraded = encryptFieldAes256Gcm(plain);
            await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
              aRow.blind_user_token,
            ]);
            await client.query(
              `UPDATE kullanici_cevaplari SET encrypted_payload = $1 WHERE id = $2`,
              [upgraded, aRow.id]
            );
            await client.query('RELEASE SAVEPOINT sp_rsa_ans');
          } catch {
            // Yalnızca hatalı satırı geri al, tüm göç işlemini bozma
            await client.query('ROLLBACK TO SAVEPOINT sp_rsa_ans');
            await client.query('RELEASE SAVEPOINT sp_rsa_ans');
          }
        }
      }
      // Mevcut 9/9 geçerli yanıtı olan profillerde first_completed_at alanını bir kez doldur (yalnızca isActiveValidAnswer >= 9)
      await client.query('SAVEPOINT sp_first_comp_bf');
      try {
        await client.query(`SELECT set_config('app.server_query_scope', 'match_engine_read', true)`);
        const completedProfRes = await client.query(
          `SELECT p.id, p.blind_user_token, p.updated_at
           FROM kullanici_profilleri p
           WHERE p.first_completed_at IS NULL
             AND (SELECT COUNT(*) FROM kullanici_cevaplari c WHERE c.blind_user_token = p.blind_user_token) >= 9`
        );
        if (completedProfRes.rows.length > 0) {
          const candTokens = completedProfRes.rows.map((r) => r.blind_user_token);
          const candAnsRes = await client.query(
            `SELECT blind_user_token, question_id, selected_option_id, custom_text, follow_up_answers, excluded_red_ids, encrypted_payload
             FROM kullanici_cevaplari
             WHERE blind_user_token = ANY($1::varchar[])`,
            [candTokens]
          );
          const validCountByToken = new Map();
          for (const rawAns of candAnsRes.rows) {
            const decoded = decodeStoredAnswerRow(rawAns);
            if (!isActiveValidAnswer(decoded)) continue;
            const seen = validCountByToken.get(rawAns.blind_user_token) || new Set();
            seen.add(decoded.question_id);
            validCountByToken.set(rawAns.blind_user_token, seen);
          }
          for (const cRow of completedProfRes.rows) {
            const validCount = validCountByToken.get(cRow.blind_user_token)?.size || 0;
            if (validCount < 9) continue;
            await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
              cRow.blind_user_token,
            ]);
            await client.query(
              `UPDATE kullanici_profilleri
               SET first_completed_at = COALESCE($2, NOW())
               WHERE id = $1 AND first_completed_at IS NULL`,
              [cRow.id, cRow.updated_at]
            );
          }
        }
        await client.query('RELEASE SAVEPOINT sp_first_comp_bf');
      } catch {
        await client.query('ROLLBACK TO SAVEPOINT sp_first_comp_bf');
        await client.query('RELEASE SAVEPOINT sp_first_comp_bf');
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      if (process.env.NODE_ENV === 'production') {
        throw err;
      }
      console.error(
        '[BUDEVİR TR-API] Veri göçü uyarısı:',
        err && typeof err === 'object' && 'code' in err ? String(err.code) : 'MIGRATION_WARN'
      );
    }

    // Süper kullanıcı OLMAYAN (NOSUPERUSER NOBYPASSRLS) API çalışma hesabını hazırla ve göç sonrası bağlantıyı buna düşür
    // Üretimde (NODE_ENV=production) bu geçiş ZORUNLUDUR (DISABLE_RUNTIME_ROLE_DROP veya DATABASE_URL ile atlanamaz)
    const isProdEnv = process.env.NODE_ENV === 'production';
    const allowSkipRoleDrop = !isProdEnv && process.env.DISABLE_RUNTIME_ROLE_DROP === 'true';
    let dbPasswordSeed = process.env.PGPASSWORD || '';
    if (!dbPasswordSeed && process.env.DATABASE_URL) {
      try {
        dbPasswordSeed = decodeURIComponent(new URL(process.env.DATABASE_URL).password || '');
      } catch {
        dbPasswordSeed = '';
      }
    }

    if (!allowSkipRoleDrop && dbPasswordSeed && process.env.VAULT_MASTER_KEY_HEX) {
      runtimeDbPassword = hmacSha256Hex(
        'PG-RUNTIME-API-USER-V1',
        `${dbPasswordSeed}|${process.env.VAULT_MASTER_KEY_HEX}`
      ).slice(0, 48);
      if (/^[0-9a-f]{48}$/.test(runtimeDbPassword)) {
        try {
          await client.query(`
            DO $$
            BEGIN
              IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'budevir_api_user') THEN
                EXECUTE format(
                  'CREATE ROLE budevir_api_user LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT PASSWORD %L',
                  '${runtimeDbPassword}'
                );
              ELSE
                EXECUTE format(
                  'ALTER ROLE budevir_api_user LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT PASSWORD %L',
                  '${runtimeDbPassword}'
                );
              END IF;
              GRANT budevir_runtime TO budevir_api_user;
              EXECUTE format('GRANT CONNECT ON DATABASE %I TO budevir_api_user', current_database());
            END
            $$;
          `);
          shouldDropToRuntimeUser = true;
        } catch (roleErr) {
          if (isProdEnv) {
            throw new Error(
              `KRİTİK GÜVENLİK HATASI: budevir_api_user (NOSUPERUSER NOBYPASSRLS) oluşturulamadı: ${roleErr?.message || 'ERR'}`
            );
          }
          console.warn(
            '[BUDEVİR TR-API] budevir_api_user ayrımı atlandı (SET LOCAL ROLE budevir_runtime aktif):',
            roleErr?.message || 'ERR'
          );
        }
      }
    } else if (isProdEnv) {
      throw new Error(
        'KRİTİK GÜVENLİK HATASI: Üretim ortamında veritabanı parolası/VAULT_MASTER_KEY_HEX eksik olduğu için budevir_api_user rol geçişi yapılamadı.'
      );
    }
  } finally {
    client.release();
  }

  if (shouldDropToRuntimeUser && runtimeDbPassword) {
    const isProdEnv = process.env.NODE_ENV === 'production';
    let runtimeOverrides = {
      user: 'budevir_api_user',
      password: runtimeDbPassword,
    };
    if (process.env.DATABASE_URL) {
      try {
        const parsedUrl = new URL(process.env.DATABASE_URL);
        parsedUrl.searchParams.delete('user');
        parsedUrl.searchParams.delete('password');
        parsedUrl.username = 'budevir_api_user';
        parsedUrl.password = runtimeDbPassword;
        runtimeOverrides = {
          connectionString: parsedUrl.toString(),
          user: 'budevir_api_user',
          password: runtimeDbPassword,
        };
      } catch (urlErr) {
        if (isProdEnv) {
          throw new Error(
            `KRİTİK GÜVENLİK HATASI: DATABASE_URL runtime kullanıcı dönüşümü başarısız: ${urlErr?.message || 'ERR'}`
          );
        }
      }
    }
    const runtimePool = new Pool(createDbPoolConfig(runtimeOverrides));
    attachPoolErrorHandler(runtimePool);
    try {
      const verifyClient = await runtimePool.connect();
      try {
        await verifyClient.query('BEGIN');
        const roleInfo = await verifyClient.query(
          `SELECT current_user AS active_user, session_user AS sess_user, rolsuper, rolbypassrls
           FROM pg_roles
           WHERE rolname = session_user`
        );
        const r = roleInfo.rows[0];
        if (
          !r ||
          r.active_user !== 'budevir_api_user' ||
          r.sess_user !== 'budevir_api_user' ||
          r.rolsuper === true ||
          r.rolbypassrls === true
        ) {
          throw new Error('RUNTIME_ROLE_NOT_RESTRICTED');
        }
        await verifyClient.query('SET LOCAL ROLE budevir_runtime');
        await verifyClient.query('SELECT 1 FROM guvenlik_iptal_kayitlari LIMIT 1');
        await verifyClient.query('SELECT 1 FROM bildirim_kota_sayaclari LIMIT 1');
        await verifyClient.query('SELECT 1 FROM kullanici_profilleri LIMIT 1');
        await verifyClient.query('COMMIT');
      } catch (verifyErr) {
        await verifyClient.query('ROLLBACK').catch(() => {});
        throw verifyErr;
      } finally {
        verifyClient.release();
      }
      dbPool = runtimePool;
      await adminPool.end().catch(() => {});
    } catch (connErr) {
      await runtimePool.end().catch(() => {});
      if (isProdEnv) {
        throw new Error(
          `KRİTİK GÜVENLİK HATASI: budevir_api_user yetki/bağlantı doğrulaması başarısız (fail-closed): ${connErr?.message || 'ERR'}`
        );
      }
      console.warn(
        '[BUDEVİR TR-API] budevir_api_user bağlantısı doğrulanamadı (SET LOCAL ROLE aktif):',
        connErr?.message || 'ERR'
      );
    }
  }
}

// =============================================================================
// O(1) ANTI-DDOS HIZ SINIRLAMA & KÜRESEL E-POSTA/SMS DEVRE KESİCİ
// =============================================================================
const MAX_RATE_MAP_SIZE = 5000;

function createRateStore() {
  return { map: new Map(), lastSweepAt: 0 };
}

const ipGlobalRate = createRateStore();
const ipEmailOtpSendRate = createRateStore();
const emailOtpRate = createRateStore();
const ipSmsSendRate = createRateStore();
const phoneSmsRate = createRateStore();
const ipAuthRate = createRateStore();
const sessionMatchReadRate = createRateStore();
const sessionMatchActionRate = createRateStore();
const sessionWriteRate = createRateStore();
const sessionCompletedAnswerEditRate = createRateStore();

const ALL_RATE_STORES = [
  ipGlobalRate,
  ipEmailOtpSendRate,
  emailOtpRate,
  ipSmsSendRate,
  phoneSmsRate,
  ipAuthRate,
  sessionMatchReadRate,
  sessionMatchActionRate,
  sessionWriteRate,
  sessionCompletedAnswerEditRate,
];

const otpChallengeMap = new Map();
const activeEmailChallengeByHash = new Map();
const activeSmsChallengeByHash = new Map();
let lastOtpSweepAt = 0;

// Ayrıştırılmış Küresel E-posta OTP Devre Kesicileri (Kayıt spam'i mevcut üye girişlerini kilitleyemez)
let emailLoginHourlyWindow = { count: 0, resetAt: Date.now() + 60 * 60_000 };
let emailLoginDailyWindow = { count: 0, resetAt: Date.now() + 24 * 60 * 60_000 };
let emailRegHourlyWindow = { count: 0, resetAt: Date.now() + 60 * 60_000 };
let emailRegDailyWindow = { count: 0, resetAt: Date.now() + 24 * 60 * 60_000 };

function allowGlobalEmailOtpCircuit(purpose) {
  const now = Date.now();
  const isLogin = purpose === 'login';
  let hWin = isLogin ? emailLoginHourlyWindow : emailRegHourlyWindow;
  let dWin = isLogin ? emailLoginDailyWindow : emailRegDailyWindow;
  const hCap = isLogin ? EMAIL_OTP_LOGIN_HOURLY_CAP : EMAIL_OTP_REGISTER_HOURLY_CAP;
  const dCap = isLogin ? EMAIL_OTP_LOGIN_DAILY_CAP : EMAIL_OTP_REGISTER_DAILY_CAP;

  if (now > hWin.resetAt) {
    hWin = { count: 0, resetAt: now + 60 * 60_000 };
    if (isLogin) emailLoginHourlyWindow = hWin;
    else emailRegHourlyWindow = hWin;
  }
  if (now > dWin.resetAt) {
    dWin = { count: 0, resetAt: now + 24 * 60 * 60_000 };
    if (isLogin) emailLoginDailyWindow = dWin;
    else emailRegDailyWindow = dWin;
  }
  if (hWin.count >= hCap || dWin.count >= dCap) return false;
  hWin.count += 1;
  dWin.count += 1;
  return true;
}

function refundGlobalEmailOtpCircuit(purpose) {
  const isLogin = purpose === 'login';
  const hWin = isLogin ? emailLoginHourlyWindow : emailRegHourlyWindow;
  const dWin = isLogin ? emailLoginDailyWindow : emailRegDailyWindow;
  if (hWin.count > 0) hWin.count -= 1;
  if (dWin.count > 0) dWin.count -= 1;
}

function refundRate(store, key) {
  const entry = store.map.get(key);
  if (entry && entry.count > 0) {
    entry.count -= 1;
  }
}

// Küresel SMS Finansal Devre Kesici (İleride SMS açılırsa bakiye sınırı)
let smsHourlyWindow = { count: 0, resetAt: Date.now() + 60 * 60_000 };
let smsDailyWindow = { count: 0, resetAt: Date.now() + 24 * 60 * 60_000 };

function allowGlobalSmsCircuit() {
  const now = Date.now();
  if (now > smsHourlyWindow.resetAt) {
    smsHourlyWindow = { count: 0, resetAt: now + 60 * 60_000 };
  }
  if (now > smsDailyWindow.resetAt) {
    smsDailyWindow = { count: 0, resetAt: now + 24 * 60 * 60_000 };
  }
  if (smsHourlyWindow.count >= SMS_GLOBAL_HOURLY_CAP) return false;
  if (smsDailyWindow.count >= SMS_GLOBAL_DAILY_CAP) return false;
  smsHourlyWindow.count += 1;
  smsDailyWindow.count += 1;
  return true;
}

function refundGlobalSmsCircuit() {
  if (smsHourlyWindow.count > 0) smsHourlyWindow.count -= 1;
  if (smsDailyWindow.count > 0) smsDailyWindow.count -= 1;
}

function allowRate(store, key, limit, windowMs) {
  const now = Date.now();
  if (store.map.size >= MAX_RATE_MAP_SIZE) {
    if (now - store.lastSweepAt > 30_000) {
      store.lastSweepAt = now;
      for (const [k, v] of store.map.entries()) {
        if (now > v.resetAt) store.map.delete(k);
      }
    }
    if (store.map.size >= MAX_RATE_MAP_SIZE) {
      const oldest = store.map.keys().next().value;
      if (oldest !== undefined) store.map.delete(oldest);
    }
  }
  const entry = store.map.get(key);
  if (!entry || now > entry.resetAt) {
    if (entry) store.map.delete(key);
    store.map.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

function sweepOtpChallenges(force = false) {
  const now = Date.now();
  if (!force && otpChallengeMap.size < 200 && now - lastOtpSweepAt < 30_000) return;
  lastOtpSweepAt = now;
  for (const [k, v] of otpChallengeMap.entries()) {
    if (now > v.expiresAt) otpChallengeMap.delete(k);
  }
  while (otpChallengeMap.size > 1000) {
    const oldest = otpChallengeMap.keys().next().value;
    if (oldest === undefined) break;
    otpChallengeMap.delete(oldest);
  }
  for (const [eh, cid] of activeEmailChallengeByHash.entries()) {
    if (!otpChallengeMap.has(cid)) activeEmailChallengeByHash.delete(eh);
  }
  for (const [ph, cid] of activeSmsChallengeByHash.entries()) {
    if (!otpChallengeMap.has(cid)) activeSmsChallengeByHash.delete(ph);
  }
}

function sweepAllRateStores() {
  const now = Date.now();
  for (const store of ALL_RATE_STORES) {
    store.lastSweepAt = now;
    for (const [k, v] of store.map.entries()) {
      if (now > v.resetAt) store.map.delete(k);
    }
  }
}

// =============================================================================
// KALICI POSTGRESQL İPTAL & ANTI-REPLAY KATMANI (FAIL-CLOSED)
// =============================================================================
const localRevokedCache = new Map();

function cacheRevokedLocally(tokenKey, expMs) {
  const now = Date.now();
  const safeExp = Math.max(now + 15 * 60_000, Number(expMs) || 0);
  if (localRevokedCache.has(tokenKey)) {
    localRevokedCache.delete(tokenKey);
  } else if (localRevokedCache.size >= 4000) {
    for (const [k, v] of localRevokedCache.entries()) {
      if (now > v) localRevokedCache.delete(k);
    }
    if (localRevokedCache.size >= 4000) {
      const oldest = localRevokedCache.keys().next().value;
      if (oldest !== undefined) localRevokedCache.delete(oldest);
    }
  }
  localRevokedCache.set(tokenKey, safeExp);
}

async function checkTokenBlacklistStatus(tokenKey) {
  if (!tokenKey) return 'revoked';
  const cachedExp = localRevokedCache.get(tokenKey);
  if (cachedExp && Date.now() <= cachedExp) return 'revoked';
  try {
    const res = await dbPool.query(
      `SELECT 1 FROM guvenlik_iptal_kayitlari WHERE token_key = $1 AND expires_at > NOW() LIMIT 1`,
      [tokenKey]
    );
    if (res.rows.length > 0) {
      cacheRevokedLocally(tokenKey, Date.now() + 10 * 60_000);
      return 'revoked';
    }
    return 'clean';
  } catch {
    return 'db_error';
  }
}

async function blacklistToken(tokenKey, tokenType, expMs, clientOverride = null) {
  if (!tokenKey) return;
  const safeExp = Math.max(Date.now() + 15 * 60_000, Number(expMs) || 0);
  const runner = clientOverride || dbPool;
  await runner.query(
    `INSERT INTO guvenlik_iptal_kayitlari (token_key, token_type, expires_at)
     VALUES ($1, $2, to_timestamp($3 / 1000.0))
     ON CONFLICT (token_key) DO UPDATE SET expires_at = GREATEST(guvenlik_iptal_kayitlari.expires_at, EXCLUDED.expires_at)`,
    [tokenKey, String(tokenType || 'revoked').slice(0, 24), safeExp]
  );
  // İşlemsiz (oto-commit) çağrılarda hemen önbellekle; işlemli çağrılarda COMMIT sonrası önbelleklenir
  if (!clientOverride) {
    cacheRevokedLocally(tokenKey, safeExp);
  }
}

async function consumeProofAtomically(client, tokenKey, tokenType, expMs) {
  const safeExp = Math.max(Date.now() + 30 * 60_000, Number(expMs) || 0);
  const ins = await client.query(
    `INSERT INTO guvenlik_iptal_kayitlari (token_key, token_type, expires_at)
     VALUES ($1, $2, to_timestamp($3 / 1000.0))
     ON CONFLICT (token_key) DO NOTHING
     RETURNING token_key`,
    [tokenKey, String(tokenType || 'proof').slice(0, 24), safeExp]
  );
  return ins.rows.length > 0;
}

async function purgeExpiredBlacklists() {
  const now = Date.now();
  for (const [k, exp] of localRevokedCache.entries()) {
    if (now > exp) localRevokedCache.delete(k);
  }
  sweepAllRateStores();
  sweepOtpChallenges(true);
  purgeExpiredDekCache();
  try {
    await dbPool.query(`DELETE FROM guvenlik_iptal_kayitlari WHERE expires_at < NOW()`);
    await dbPool.query(`DELETE FROM bildirim_kota_sayaclari WHERE expires_at < NOW()`);
  } catch {
    // Bir sonraki döngüde tekrar denenir
  }
}

const cleanupInterval = setInterval(() => {
  void purgeExpiredBlacklists();
}, 15 * 60_000);
cleanupInterval.unref();

const SESSION_COOKIE_NAME = 'budevir_session';
const SESSION_TTL_SEC = 7 * 24 * 60 * 60; // 7 gün
const SESSION_TTL_MS = SESSION_TTL_SEC * 1000;

function isSecureRequest(req) {
  const xfProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (xfProto === 'https') return true;
  if (ALLOWED_ORIGIN_LIST.some((o) => o.startsWith('https://'))) return true;
  return process.env.NODE_ENV === 'production';
}

function buildSessionCookieHeader(req, sessionToken) {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${SESSION_TTL_SEC}`,
  ];
  if (isSecureRequest(req)) attrs.push('Secure');
  return attrs.join('; ');
}

function buildClearSessionCookieHeader(req) {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0',
  ];
  if (isSecureRequest(req)) attrs.push('Secure');
  return attrs.join('; ');
}

function parseCookieValue(req, name) {
  const raw = String(req.headers.cookie || '');
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return '';
      }
    }
  }
  return '';
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    Pragma: 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
    ...extraHeaders,
  });
  res.end(body);
}

// Yalnızca yerel Nginx/Docker ters vekilinden gelen geçerli X-Real-IP veya soket IP'sine güven
function isTrustedProxyPeer(remoteAddr) {
  const raw = String(remoteAddr || '').trim().toLowerCase();
  if (!raw) return false;
  const ip = raw.startsWith('::ffff:') ? raw.slice(7) : raw;
  if (ip === '127.0.0.1' || ip === '::1') return true;
  if (ip.startsWith('10.') || ip.startsWith('192.168.')) return true;
  if (ip.startsWith('172.')) {
    const second = Number(ip.split('.')[1]);
    if (Number.isInteger(second) && second >= 16 && second <= 31) return true;
  }
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
  return false;
}

function getClientIp(req) {
  const peerAddr = req.socket?.remoteAddress || '127.0.0.1';
  const xRealIp = typeof req.headers['x-real-ip'] === 'string' ? req.headers['x-real-ip'].trim() : '';
  if (xRealIp && isTrustedProxyPeer(peerAddr) && net.isIP(xRealIp) !== 0) {
    return xRealIp.slice(0, 64);
  }
  return String(peerAddr).trim().slice(0, 64);
}

function checkOriginAndClientCsrf(req, method) {
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }

  const clientHeader = String(req.headers['x-budevir-client'] || '');
  if (clientHeader !== 'web-v1') {
    return false;
  }

  const origin = String(req.headers.origin || '').trim().replace(/\/+$/, '');
  const isStateChanging = method === 'POST' || method === 'DELETE';

  if (ALLOWED_ORIGIN_LIST.length > 0) {
    if (isStateChanging && !origin) return false;
    if (origin && !ALLOWED_ORIGIN_LIST.includes(origin.toLowerCase())) return false;
    return true;
  }

  if (!origin) return !isStateChanging;
  const host = req.headers.host;
  if (!host) return false;
  try {
    const parsedOrigin = new URL(origin);
    const expectedProto = isSecureRequest(req) ? 'https:' : 'http:';
    return (
      parsedOrigin.protocol === expectedProto &&
      parsedOrigin.host.toLowerCase() === String(host).toLowerCase()
    );
  } catch {
    return false;
  }
}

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
    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      req.pause();
      reject({ status: 413, message: 'İstek boyutu güvenlik sınırını aştı.' });
      return;
    }
    const chunks = [];
    let total = 0;
    let settled = false;
    const finishReject = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        finishReject({ status: 413, message: 'İstek boyutu güvenlik sınırını aştı.' });
        req.pause();
        return;
      }
      chunks.push(chunk);
    });
    req.on('aborted', () => finishReject({ status: 400, message: 'Bağlantı yarıda kesildi.' }));
    req.on('error', () => finishReject({ status: 400, message: 'İstek okunamadı.' }));
    req.on('end', () => {
      if (settled) return;
      try {
        const str = Buffer.concat(chunks).toString('utf8');
        const parsed = str ? JSON.parse(str) : {};
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          finishReject({ status: 400, message: 'Geçersiz JSON gövdesi.' });
          return;
        }
        if (!assertSafeJsonTree(parsed)) {
          finishReject({ status: 400, message: 'Güvenlik ihlali: geçersiz JSON yapısı.' });
          return;
        }
        settled = true;
        resolve(parsed);
      } catch {
        finishReject({ status: 400, message: 'JSON ayrıştırılamadı.' });
      }
    });
  });
}

function cleanSafeText(raw, maxLen = 64, allowNewlines = false) {
  let s = String(raw || '').normalize('NFC');
  if (allowNewlines) {
    s = s
      .replace(/\r\n?/g, '\n')
      .replace(/\t+/g, ' ')
      .replace(/[\u0000-\u0009\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069<>`]/g, '')
      .replace(/\n{3,}/g, '\n\n');
  } else {
    s = s
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069<>`]/g, '');
  }
  return s.trim().slice(0, maxLen);
}

function normalizeTrPhone(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('5')) return '0' + d;
  if (d.length === 12 && d.startsWith('905')) return '0' + d.slice(2);
  if (d.length === 14 && d.startsWith('00905')) return '0' + d.slice(4);
  return d;
}

function isValidTrPhone(norm) {
  if (!/^05[0-9]{9}$/.test(norm)) return false;
  // Tekrarlı sahte numaraları (05000000000, 05555555555 vb.) reddet
  if (/^05(\d)\1{8}$/.test(norm)) return false;
  return true;
}

function isValidInstagramHandleServer(handle) {
  if (!handle || typeof handle !== 'string') return false;
  if (handle.startsWith('.') || handle.endsWith('.') || handle.includes('..')) return false;
  return /^[a-zA-Z0-9._]{2,30}$/.test(handle);
}

function calculateVerifiedAdultAge(birthDateIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(birthDateIso || ''))) return null;
  const [y, m, d] = String(birthDateIso).split('-').map(Number);
  if (y < 1900 || m < 1 || m > 12 || d < 1 || d > 31) return null;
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
  if (age < 18 || age > 99) return null;
  return age;
}

function assertExpectedSessionAlias(req, res, session) {
  const expectedAlias = cleanSafeText(req.headers['x-budevir-alias'], 32);
  if (!expectedAlias || !timingSafeEqualStr(expectedAlias, session.aliasCode)) {
    sendJson(res, 409, {
      ok: false,
      code: 'session_account_mismatch',
      sessionMismatch: true,
      error:
        'Başka bir sekmede farklı bir hesaba geçildiği veya sekme oturumu güncellendiği için bu işlem iptal edildi. Lütfen sayfayı yenileyin.',
    });
    return false;
  }
  return true;
}

// Salt HttpOnly çerez oturum doğrulaması (Bearer/JS bellek erişimi kapalı + hesap bazlı iptal kontrolü)
async function getVerifiedSession(req) {
  const rawToken = parseCookieValue(req, SESSION_COOKIE_NAME);
  if (!rawToken) return { status: 'unauth', session: null };
  const payload = verifyToken(rawToken);
  if (
    !payload ||
    payload.typ !== 'session' ||
    !payload.jti ||
    !payload.blindUserToken ||
    !payload.aliasCode
  ) {
    return { status: 'unauth', session: null };
  }
  const jtiStatus = await checkTokenBlacklistStatus(`jti:${payload.jti}`);
  if (jtiStatus === 'db_error') return { status: 'db_error', session: null };
  if (jtiStatus === 'revoked') return { status: 'unauth', session: null };

  const userStatus = await checkTokenBlacklistStatus(`user:${payload.blindUserToken}`);
  if (userStatus === 'db_error') return { status: 'db_error', session: null };
  if (userStatus === 'revoked') return { status: 'unauth', session: null };

  return { status: 'ok', session: payload };
}

async function isEmailRegisteredInDb(emailBlindHash) {
  const client = await dbPool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE budevir_runtime');
    await client.query(`SELECT set_config('app.server_query_scope', 'login_lookup', true)`);
    const res = await client.query(
      `SELECT 1 FROM kullanici_profilleri WHERE email_blind_hash = $1 LIMIT 1`,
      [emailBlindHash]
    );
    await client.query('COMMIT');
    return res.rows.length > 0;
  } catch {
    await client.query('ROLLBACK').catch(() => {});
    return null;
  } finally {
    client.release();
  }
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
  return { platform: 'whatsapp', value: val && val !== 'BELIRTILMEDI' ? val : '' };
}

const VALID_TURKIYE_ILLER = new Set(
  [
    'İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Antalya', 'Adana', 'Konya', 'Gaziantep', 'Kocaeli',
    'Mersin', 'Kayseri', 'Eskişehir', 'Samsun', 'Trabzon', 'Diyarbakır', 'Sakarya', 'Tekirdağ',
    'Muğla', 'Aydın', 'Balıkesir', 'Manisa', 'Denizli', 'Hatay', 'Şanlıurfa', 'Malatya', 'Erzurum',
    'Sivas', 'Kahramanmaraş', 'Van', 'Elazığ', 'Ordu', 'Giresun', 'Rize', 'Çanakkale', 'Edirne',
    'Kırklareli', 'Zonguldak', 'Bolu', 'Düzce', 'Afyonkarahisar', 'Kütahya', 'Uşak', 'Isparta',
    'Burdur', 'Aksaray', 'Nevşehir', 'Niğde', 'Kırıkkale', 'Kırşehir', 'Yozgat', 'Çorum', 'Amasya',
    'Tokat', 'Sinop', 'Kastamonu', 'Çankırı', 'Karabük', 'Bartın', 'Artvin', 'Gümüşhane', 'Bayburt',
    'Erzincan', 'Tunceli', 'Bingöl', 'Muş', 'Bitlis', 'Hakkâri', 'Şırnak', 'Mardin', 'Batman',
    'Siirt', 'Adıyaman', 'Osmaniye', 'Kilis', 'Karaman', 'Yalova', 'Bilecik', 'Ağrı', 'Kars',
    'Iğdır', 'Ardahan',
  ].map((s) => s.normalize('NFC'))
);

const VALID_BODY_TYPES = new Set(
  [
    'Orta yapılı',
    'Atletik / Fit',
    'İnce yapılı',
    'Yapılı / Sportif',
    'Dolgun / Balık etli',
  ].map((s) => s.normalize('NFC'))
);

const VALID_CHARACTER_TRAITS = new Set(
  [
    'Aile bağlarına düşkün',
    'Özgürlükçü ve esnek',
    'Bağımsız',
    'Açık sözlü',
    'Sabırlı',
    'Titiz ve bakımlı',
    'Düzenli',
    'Sakin mizaçlı',
    'Anlayışlı',
    'Esprili ve neşeli',
    'Planlı ve net',
    'Romantik ve ilgili',
    'Girişken ve sosyal',
    'Sadık ve güvenilir',
  ].map((s) => s.normalize('NFC'))
);

const VALID_INTERESTS = new Set(
  [
    'Film / dizi',
    'Seyahat',
    'Tarih / müze gezmek',
    'Arkadaşlarla sohbet',
    'Kahve & yeni mekanlar',
    'Spor / antrenman',
    'Kitap / edebiyat',
    'Kamp / doğa yürüyüşü',
    'Konser / tiyatro',
    'Mutfak / yemek yapmak',
    'Teknoloji / girişim',
    'Sanat / fotoğrafçılık',
    'Oyun / e-spor',
    'Evcil hayvanlar',
  ].map((s) => s.normalize('NFC'))
);

const MANDATORY_SINGLE_FOLLOWUPS_BY_QUESTION = new Map([
  ['q_iliski_amaci', ['f_aile_cocuk']],
  ['q_haftasonu_enerji', ['f_sosyal_tempo']],
  ['q_iletisim_tarzi', ['f_mesajlasma_sikligi']],
  ['q_aliskanliklar', ['f_sigara_durumu']],
  ['q_kariyer_paylasim', ['f_sehir_yasam']],
  ['q_hobi_kultur', ['f_evcil_hayvan']],
  ['q_iliski_sinirlari', []],
  ['q_giyim_estetik', ['f_karsi_giyim_beklentisi']],
  ['q_yasam_dunya', ['f_dunya_gorusu']],
]);

function isValidPersonNameServer(name) {
  if (!name || typeof name !== 'string') return false;
  const trimmed = name.normalize('NFC').trim();
  if (trimmed.length < 2 || trimmed.length > 40) return false;
  if (!/^[a-zA-ZçÇğĞıİöÖşŞüÜâÂîÎûÛ\s'-]+$/.test(trimmed)) return false;
  const letterCount = trimmed.replace(/[^a-zA-ZçÇğĞıİöÖşŞüÜâÂîÎûÛ]/g, '').length;
  return letterCount >= 2;
}

function filterWhitelistedStrings(arr, whitelistSet, maxItems = 15) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seen = new Set();
  for (const item of arr.slice(0, maxItems * 2)) {
    if (typeof item !== 'string') continue;
    const cleaned = cleanSafeText(item, 48);
    if (!cleaned || !whitelistSet.has(cleaned) || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

function normalizeContactPlatform(raw, fallback = 'email') {
  return ['whatsapp', 'instagram', 'email'].includes(raw) ? raw : fallback;
}

function isHonestSmsVerified(smsVerificationId) {
  const id = String(smsVerificationId || '').trim();
  return Boolean(id && !id.startsWith('EMAIL-'));
}

function logSafeRouteError(routeLabel, err) {
  const code =
    err && typeof err === 'object' && 'code' in err && err.code
      ? String(err.code).slice(0, 32)
      : 'INTERNAL';
  console.error(`[BUDEVİR TR-API] ${routeLabel} hatası:`, code);
}

function sanitizeDecodedAnswerRow(rawObj) {
  const qId = String(rawObj?.question_id || '');
  const allowedOpts = VALID_OPTIONS_BY_QUESTION.get(qId);
  const rawOpt = String(rawObj?.selected_option_id || '');
  const optId = allowedOpts && allowedOpts.has(rawOpt) ? rawOpt : '';
  const allowedFollowUpsForQ = VALID_FOLLOWUPS_BY_QUESTION.get(qId) || new Set();
  const allowedRedsForQ = VALID_REDS_BY_QUESTION.get(qId) || new Set();

  const safeFollowUps = {};
  let hasRedNeutralMode = false;
  if (rawObj?.follow_up_answers && typeof rawObj.follow_up_answers === 'object') {
    for (const [k, v] of Object.entries(rawObj.follow_up_answers)) {
      const fk = String(k);
      if (!allowedFollowUpsForQ.has(fk)) continue;
      const isRedKey = fk.startsWith('red_');
      if (optId === 'prefer_not_to_say' && !isRedKey) continue;
      const allowedFu = VALID_FOLLOWUP_OPTIONS.get(fk);
      const fv = String(v || '').trim();
      if (allowedFu && allowedFu.has(fv)) {
        safeFollowUps[fk] = fv;
        if (isRedKey && (fv === 'no_restriction' || fv === 'prefer_not_to_say')) {
          hasRedNeutralMode = true;
        }
      }
    }
  }

  const safeFollowUpCustomTexts = {};
  if (rawObj?.follow_up_custom_texts && typeof rawObj.follow_up_custom_texts === 'object') {
    for (const [k, v] of Object.entries(rawObj.follow_up_custom_texts)) {
      const fk = String(k);
      if (safeFollowUps[fk] === 'other_custom') {
        const cleaned = cleanSafeText(v, 140);
        if (cleaned) safeFollowUpCustomTexts[fk] = cleaned;
      }
    }
  }

  const safeRedIds =
    !hasRedNeutralMode && Array.isArray(rawObj?.excluded_red_ids)
      ? Array.from(
          new Set(
            rawObj.excluded_red_ids
              .map((r) => String(r || '').trim())
              .filter((r) => allowedRedsForQ.has(r))
          )
        )
      : [];

  return {
    question_id: qId,
    selected_option_id: optId,
    custom_text: optId === 'other_custom' ? cleanSafeText(rawObj?.custom_text || '', 140) : '',
    follow_up_answers: safeFollowUps,
    follow_up_custom_texts: safeFollowUpCustomTexts,
    excluded_red_ids: safeRedIds,
  };
}

function decodeStoredAnswerRow(row) {
  if (row && row.encrypted_payload) {
    try {
      const plainJson = decryptFieldAes256Gcm(row.encrypted_payload);
      if (plainJson) {
        const parsed = JSON.parse(plainJson);
        return sanitizeDecodedAnswerRow({
          question_id: row.question_id,
          selected_option_id: String(parsed.selectedOptionId || ''),
          custom_text: String(parsed.customOtherText || ''),
          follow_up_answers:
            parsed.followUpSingleAnswers && typeof parsed.followUpSingleAnswers === 'object'
              ? parsed.followUpSingleAnswers
              : {},
          follow_up_custom_texts:
            parsed.followUpCustomTexts && typeof parsed.followUpCustomTexts === 'object'
              ? parsed.followUpCustomTexts
              : {},
          excluded_red_ids: Array.isArray(parsed.excludedRedIds) ? parsed.excludedRedIds : [],
        });
      }
    } catch {
      // Çözülemeyen bozuk satırda güvenli boş nesneye düş
    }
    return {
      question_id: row.question_id,
      selected_option_id: '',
      custom_text: '',
      follow_up_answers: {},
      follow_up_custom_texts: {},
      excluded_red_ids: [],
    };
  }
  return sanitizeDecodedAnswerRow({
    question_id: row.question_id,
    selected_option_id: row.selected_option_id === 'ENC_AES256_GCM' ? '' : row.selected_option_id || '',
    custom_text: row.custom_text || '',
    follow_up_answers: row.follow_up_answers || {},
    follow_up_custom_texts: {},
    excluded_red_ids: Array.isArray(row.excluded_red_ids) ? row.excluded_red_ids : [],
  });
}

function isBasicValidAnswer(a) {
  if (!a || !a.question_id) return false;
  const allowedOpts = VALID_OPTIONS_BY_QUESTION.get(a.question_id);
  return Boolean(allowedOpts && allowedOpts.has(a.selected_option_id));
}

// Arayüzdeki isSingleQuestionValid ile %100 eşdeğer tam yanıt doğrulaması (9 soru kapısı)
function isActiveValidAnswer(a) {
  if (!isBasicValidAnswer(a)) return false;
  if (a.selected_option_id === 'other_custom' && !String(a.custom_text || '').trim()) {
    return false;
  }
  if (a.selected_option_id !== 'prefer_not_to_say') {
    const mandatoryFollowUps = MANDATORY_SINGLE_FOLLOWUPS_BY_QUESTION.get(a.question_id) || [];
    for (const fuId of mandatoryFollowUps) {
      const subVal = a.follow_up_answers?.[fuId];
      const allowedFu = VALID_FOLLOWUP_OPTIONS.get(fuId);
      if (!subVal || !allowedFu || !allowedFu.has(subVal)) {
        return false;
      }
      if (subVal === 'other_custom' && !String(a.follow_up_custom_texts?.[fuId] || '').trim()) {
        return false;
      }
    }
  }
  return true;
}

function extractPreferNotToSayTopics(answerRows) {
  const topics = new Set();
  for (const a of answerRows || []) {
    if (!isActiveValidAnswer(a)) continue;
    if (a.selected_option_id === 'prefer_not_to_say' && a.question_id) {
      topics.add(String(a.question_id));
    }
    if (a.follow_up_answers && typeof a.follow_up_answers === 'object') {
      for (const [fuId, val] of Object.entries(a.follow_up_answers)) {
        if (val === 'prefer_not_to_say' && fuId && VALID_FOLLOWUP_OPTIONS.has(String(fuId))) {
          topics.add(String(fuId));
        }
      }
    }
  }
  return Array.from(topics);
}

const MATCH_ALERT_HOURLY_CAP = parseBoundedIntEnv('MATCH_ALERT_HOURLY_CAP', 40, 5, 500);
const MAX_MATCH_ALERTS_PER_JOIN = 15;
const MATCH_ALERT_SCAN_BATCH_SIZE = 50;
const MATCH_ALERT_MAX_SCAN_BATCHES = 10;

function getCurrentMatchAlertHourBucketKey() {
  return `hour:${new Date().toISOString().slice(0, 13)}`;
}

// Yeni bir üye ilk kez 9 soruyu tamamladığında, e-posta bildirimi açık ve kırmızı çizgisi uyumlu bekleyenlere bilgi ver
async function notifyWaitingCompatibleUsersAsync(newBlindUserToken, newAliasCode) {
  if (!isSmtpConfigured()) return;

  const client = await dbPool.connect().catch(() => null);
  if (!client) return;

  const recipientsToNotify = [];
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE budevir_runtime');
    await client.query(`SELECT set_config('app.server_query_scope', 'match_engine_read', true)`);
    await client.query(`SELECT set_config('app.current_alias_code', $1, true)`, [newAliasCode]);

    const newUserRes = await client.query(
      `SELECT alias_code, blind_user_token, gender, looking_for
       FROM kullanici_profilleri
       WHERE blind_user_token = $1 AND alias_code = $2
       LIMIT 1`,
      [newBlindUserToken, newAliasCode]
    );
    if (newUserRes.rows.length === 0) {
      await client.query('COMMIT');
      return;
    }
    const newUser = newUserRes.rows[0];

    const newAnsRes = await client.query(
      `SELECT question_id, selected_option_id, custom_text, follow_up_answers, excluded_red_ids, encrypted_payload
       FROM kullanici_cevaplari
       WHERE blind_user_token = $1`,
      [newBlindUserToken]
    );
    const newAnswers = newAnsRes.rows.map(decodeStoredAnswerRow).filter(isActiveValidAnswer);
    if (newAnswers.length < 9) {
      await client.query('COMMIT');
      return;
    }

    // Kırmızı çizgiler ilk 50 adayı elerse 51. uygun üye kaçmasın diye kayıpsız mikrosaniye ISO metin cursor ile tara
    let cursorCreatedAtIso = null;
    let cursorAlias = '';
    for (let batch = 0; batch < MATCH_ALERT_MAX_SCAN_BATCHES; batch += 1) {
      if (recipientsToNotify.length >= MAX_MATCH_ALERTS_PER_JOIN) break;

      const waitingRes = await client.query(
        `SELECT p.alias_code, p.blind_user_token, p.first_name, p.encrypted_email,
                to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at_iso
         FROM kullanici_profilleri p
         WHERE p.gender = $1
           AND p.looking_for = $2
           AND p.blind_user_token <> $3
           AND p.notify_on_match_email = TRUE
           AND (p.last_match_notify_at IS NULL OR p.last_match_notify_at < NOW() - INTERVAL '24 hours')
           AND (SELECT COUNT(*) FROM kullanici_cevaplari c WHERE c.blind_user_token = p.blind_user_token) >= 9
           AND NOT EXISTS (
             SELECT 1 FROM eslesme_ve_iletisim_onaylari r
             WHERE (r.sender_alias = $4 AND r.receiver_alias = p.alias_code AND r.action_status IN ('passed', 'blocked'))
                OR (r.sender_alias = p.alias_code AND r.receiver_alias = $4 AND r.action_status IN ('passed', 'blocked'))
           )
           AND (
             $5::timestamptz IS NULL
             OR (p.created_at, p.alias_code) > ($5::timestamptz, $6::varchar)
           )
         ORDER BY p.created_at ASC, p.alias_code ASC
         LIMIT $7`,
        [
          newUser.looking_for,
          newUser.gender,
          newBlindUserToken,
          newAliasCode,
          cursorCreatedAtIso,
          cursorAlias,
          MATCH_ALERT_SCAN_BATCH_SIZE,
        ]
      );

      if (waitingRes.rows.length === 0) break;

      const lastRow = waitingRes.rows[waitingRes.rows.length - 1];
      cursorCreatedAtIso = lastRow.created_at_iso;
      cursorAlias = lastRow.alias_code;

      const waitingTokens = waitingRes.rows.map((r) => r.blind_user_token);
      const waitAnsRes = await client.query(
        `SELECT blind_user_token, question_id, selected_option_id, custom_text, follow_up_answers, excluded_red_ids, encrypted_payload
         FROM kullanici_cevaplari
         WHERE blind_user_token = ANY($1::varchar[])`,
        [waitingTokens]
      );
      const answersByToken = new Map();
      for (const row of waitAnsRes.rows) {
        if (!answersByToken.has(row.blind_user_token)) {
          answersByToken.set(row.blind_user_token, []);
        }
        answersByToken.get(row.blind_user_token).push(decodeStoredAnswerRow(row));
      }

      for (const wRow of waitingRes.rows) {
        if (recipientsToNotify.length >= MAX_MATCH_ALERTS_PER_JOIN) break;
        const wAnswers = (answersByToken.get(wRow.blind_user_token) || []).filter(isActiveValidAnswer);
        if (wAnswers.length < 9) continue;
        if (isMutuallyBlockedByRedFilter(newAnswers, wAnswers)) continue;
        recipientsToNotify.push(wRow);
      }

      if (waitingRes.rows.length < MATCH_ALERT_SCAN_BATCH_SIZE) break;
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    logSafeRouteError('notifyWaitingCompatibleUsersAsync.select', err);
    return;
  } finally {
    client.release();
  }

  // Her uygun bekleyen için 24 saatlik bildirim slotunu + kalıcı saatlik kotayı tek atomik işlemde rezerve et
  for (const target of recipientsToNotify) {
    const decEmail = normalizeEmailInput(decryptFieldAes256Gcm(target.encrypted_email) || '');
    if (!isValidStrictEmail(decEmail)) continue;

    const claimClient = await dbPool.connect().catch(() => null);
    if (!claimClient) break;
    let claimed = false;
    let quotaExhausted = false;
    let prevNotifyIso = null;
    let claimedAtIso = null;
    const hourBucketKey = getCurrentMatchAlertHourBucketKey();

    try {
      await claimClient.query('BEGIN');
      await claimClient.query('SET LOCAL ROLE budevir_runtime');
      await claimClient.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        target.blind_user_token,
      ]);
      await claimClient.query(`SELECT set_config('app.current_alias_code', $1, true)`, [
        target.alias_code,
      ]);

      // Gönderim öncesi izin, 24 saat kuralı ve arada eklenmiş engel/geçme kararını kilitli olarak yeniden doğrula
      const lockRes = await claimClient.query(
        `SELECT to_char(p.last_match_notify_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS prev_notify_iso
         FROM kullanici_profilleri p
         WHERE p.blind_user_token = $1
           AND p.alias_code = $2
           AND p.notify_on_match_email = TRUE
           AND (p.last_match_notify_at IS NULL OR p.last_match_notify_at < NOW() - INTERVAL '24 hours')
           AND NOT EXISTS (
             SELECT 1 FROM eslesme_ve_iletisim_onaylari r
             WHERE (r.sender_alias = $3 AND r.receiver_alias = p.alias_code AND r.action_status IN ('passed', 'blocked'))
                OR (r.sender_alias = p.alias_code AND r.receiver_alias = $3 AND r.action_status IN ('passed', 'blocked'))
           )
         FOR UPDATE`,
        [target.blind_user_token, target.alias_code, newAliasCode]
      );

      if (lockRes.rowCount === 0) {
        await claimClient.query('ROLLBACK').catch(() => {});
        continue;
      }

      prevNotifyIso = lockRes.rows[0].prev_notify_iso ?? null;

      const quotaRes = await claimClient.query(
        `INSERT INTO bildirim_kota_sayaclari (bucket_key, sent_count, expires_at)
         VALUES ($1, 1, NOW() + INTERVAL '2 hours')
         ON CONFLICT (bucket_key) DO UPDATE
           SET sent_count = bildirim_kota_sayaclari.sent_count + 1,
               expires_at = GREATEST(bildirim_kota_sayaclari.expires_at, EXCLUDED.expires_at)
           WHERE bildirim_kota_sayaclari.sent_count < $2
         RETURNING sent_count`,
        [hourBucketKey, MATCH_ALERT_HOURLY_CAP]
      );

      if (quotaRes.rowCount === 0) {
        await claimClient.query('ROLLBACK').catch(() => {});
        quotaExhausted = true;
      } else {
        const claimRes = await claimClient.query(
          `UPDATE kullanici_profilleri
           SET last_match_notify_at = NOW()
           WHERE blind_user_token = $1
             AND alias_code = $2
             AND notify_on_match_email = TRUE
             AND (last_match_notify_at IS NULL OR last_match_notify_at < NOW() - INTERVAL '24 hours')
           RETURNING to_char(last_match_notify_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS claimed_at_iso`,
          [target.blind_user_token, target.alias_code]
        );
        if (claimRes.rowCount === 0) {
          await claimClient.query('ROLLBACK').catch(() => {});
        } else {
          const tentativeClaimedIso = claimRes.rows[0].claimed_at_iso;
          await claimClient.query('COMMIT');
          // YALNIZCA başarılı COMMIT sonrası gönderime izin ver
          claimedAtIso = tentativeClaimedIso;
          claimed = true;
        }
      }
    } catch (err) {
      await claimClient.query('ROLLBACK').catch(() => {});
      logSafeRouteError('notifyWaitingCompatibleUsersAsync.claim', err);
      claimed = false;
      continue;
    } finally {
      claimClient.release();
    }

    if (quotaExhausted) break;
    if (!claimed) continue;

    try {
      await sendBuDevirNewMatchAlertEmail(decEmail, target.first_name);
    } catch (err) {
      logSafeRouteError('notifyWaitingCompatibleUsersAsync.smtp', err);
      // Geçici SMTP hatasında 24 saatlik slotu kayıpsız mikrosaniye ISO ile geri al; yalnızca slot gerçekten geri alındıysa kotayı iade et
      const revertClient = await dbPool.connect().catch(() => null);
      if (revertClient) {
        try {
          await revertClient.query('BEGIN');
          await revertClient.query('SET LOCAL ROLE budevir_runtime');
          await revertClient.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
            target.blind_user_token,
          ]);
          const revertProfRes = await revertClient.query(
            `UPDATE kullanici_profilleri
             SET last_match_notify_at = $3::timestamptz
             WHERE blind_user_token = $1
               AND alias_code = $2
               AND last_match_notify_at = $4::timestamptz`,
            [target.blind_user_token, target.alias_code, prevNotifyIso, claimedAtIso]
          );
          if (revertProfRes.rowCount > 0) {
            await revertClient.query(
              `UPDATE bildirim_kota_sayaclari
               SET sent_count = GREATEST(0, sent_count - 1)
               WHERE bucket_key = $1`,
              [hourBucketKey]
            );
          }
          await revertClient.query('COMMIT');
        } catch {
          await revertClient.query('ROLLBACK').catch(() => {});
        } finally {
          revertClient.release();
        }
      }
    }
  }
}

async function handleApiRequest(req, res) {
  let path = '/';
  try {
    path = new URL(req.url || '/', 'http://localhost').pathname;
  } catch {
    return sendJson(res, 400, { ok: false, error: 'Geçersiz istek adresi.' });
  }
  const method = req.method || 'GET';
  const clientIp = getClientIp(req);
  const ipHash = computeIpSha256(clientIp);

  if (!allowRate(ipGlobalRate, ipHash, 60, 60_000)) {
    return sendJson(res, 429, {
      ok: false,
      error: 'Çok fazla istek gönderildi. Lütfen 1 dakika bekleyin.',
    });
  }

  // 1. Sağlık Kontrolü (Yerel/dış uptime izleme için GET ve HEAD destekler, origin gerektirmez)
  if ((method === 'GET' || method === 'HEAD') && path === '/api/health') {
    const healthHeaders = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      Pragma: 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin',
    };
    try {
      await dbPool.query('SELECT 1');
      if (method === 'HEAD') {
        res.writeHead(200, healthHeaders);
        res.end();
        return;
      }
      return sendJson(res, 200, {
        ok: true,
        region: SERVER_REGION,
        database: 'connected',
        smtpConfigured: isSmtpConfigured(),
        kvkkResidency: 'TURKIYE',
      });
    } catch {
      if (method === 'HEAD') {
        res.writeHead(503, healthHeaders);
        res.end();
        return;
      }
      return sendJson(res, 503, {
        ok: false,
        region: SERVER_REGION,
        database: 'unreachable',
        smtpConfigured: isSmtpConfigured(),
      });
    }
  }

  if (!checkOriginAndClientCsrf(req, method)) {
    return sendJson(res, 403, { ok: false, error: 'Geçersiz kaynak veya istemci isteği.' });
  }

  // =========================================================================
  // 1B. GET /api/me (HttpOnly Oturum Çereziyle Sayfa Yenilemede Oturumu Sürdür)
  // =========================================================================
  if (method === 'GET' && path === '/api/me') {
    const authRes = await getVerifiedSession(req);
    if (authRes.status === 'db_error') {
      return sendJson(res, 503, { ok: false, error: 'Oturum kontrolü şu an yapılamadı.' });
    }
    const session = authRes.session;
    if (!session) {
      // Başka sekmede az önce tamamlanan yeni giriş çerezini yarışla silmemek için GET /api/me 401 yanıtında Set-Cookie gönderilmez
      return sendJson(res, 401, { ok: false, authenticated: false });
    }

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE budevir_runtime');
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        session.blindUserToken,
      ]);

      const userRes = await client.query(
        `SELECT * FROM kullanici_profilleri WHERE blind_user_token = $1 AND alias_code = $2 LIMIT 1`,
        [session.blindUserToken, session.aliasCode]
      );
      if (userRes.rows.length === 0) {
        await client.query('COMMIT');
        return sendJson(res, 401, { ok: false, authenticated: false });
      }

      const row = userRes.rows[0];
      const ansRes = await client.query(
        `SELECT question_id, selected_option_id, custom_text, follow_up_answers, excluded_red_ids, encrypted_payload
         FROM kullanici_cevaplari WHERE blind_user_token = $1`,
        [row.blind_user_token]
      );
      const consentRes = await client.query(
        `SELECT consent_code, approved_at FROM kvkk_acik_riza_kayitlari
         WHERE blind_user_token = $1 ORDER BY approved_at DESC LIMIT 1`,
        [row.blind_user_token]
      );

      const decryptedPhoneRaw = decryptFieldAes256Gcm(row.encrypted_phone_number) || '';
      const decryptedPhone = decryptedPhoneRaw === 'BELIRTILMEDI' ? '' : decryptedPhoneRaw;
      const decryptedEmail = decryptFieldAes256Gcm(row.encrypted_email) || '';
      const decryptedLastName = decryptFieldAes256Gcm(row.encrypted_last_name) || '';
      const decryptedBirthDate = decryptFieldAes256Gcm(row.encrypted_birth_date) || '';
      const decryptedInstagram = decryptFieldAes256Gcm(row.encrypted_instagram) || '';
      const liveAge = calculateVerifiedAdultAge(decryptedBirthDate) ?? row.age;

      // Doğum günü geçtiyse veritabanındaki saklı yaşı tazele (böylece /api/matches birth_date çözmeden güncel yaş kullanır)
      if (liveAge !== Number(row.age) && liveAge >= 18 && liveAge <= 99) {
        await client.query(
          `UPDATE kullanici_profilleri SET age = $1 WHERE blind_user_token = $2 AND alias_code = $3`,
          [liveAge, row.blind_user_token, row.alias_code]
        );
      }
      await client.query('COMMIT');

      const answersMap = {};
      for (const rawAns of ansRes.rows) {
        const a = decodeStoredAnswerRow(rawAns);
        if (!isBasicValidAnswer(a)) continue;
        answersMap[a.question_id] = {
          questionId: a.question_id,
          selectedOptionId: a.selected_option_id,
          customOtherText: a.custom_text || '',
          followUpSingleAnswers: a.follow_up_answers || {},
          followUpCustomTexts: a.follow_up_custom_texts || {},
          excludedRedIds: a.excluded_red_ids || [],
        };
      }

      return sendJson(res, 200, {
        ok: true,
        authenticated: true,
        ...(consentRes.rows[0]?.consent_code
          ? {
              consentCode: consentRes.rows[0].consent_code,
              consentTimestamp: consentRes.rows[0].approved_at,
            }
          : {}),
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
          age: liveAge,
          heightCm: row.height_cm,
          bodyType: row.body_type,
          instagramHandle: decryptedInstagram,
          characterTraits: row.character_traits || [],
          interests: row.interests || [],
          bio: row.bio || '',
          preferredContactPlatform: normalizeContactPlatform(row.preferred_contact_platform, 'email'),
          emailVerified: true,
          ...(String(row.sms_verification_id || '').startsWith('EMAIL-')
            ? { emailVerificationId: String(row.sms_verification_id) }
            : {}),
          smsVerified: isHonestSmsVerified(row.sms_verification_id),
          ...(isHonestSmsVerified(row.sms_verification_id)
            ? { smsVerificationId: String(row.sms_verification_id) }
            : {}),
          registrationCompleted: true,
          serverAuthenticated: true,
          notifyOnMatchEmail: Boolean(row.notify_on_match_email),
        },
        answers: answersMap,
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      logSafeRouteError('GET /api/me', err);
      return sendJson(res, 500, { ok: false, error: 'Oturum bilgisi okunamadı.' });
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 2. GET /api/matches (9 Soru Kapılı + Sıfır Veri Sızıntılı Sunucu Eşleşme)
  // =========================================================================
  if (method === 'GET' && path === '/api/matches') {
    const authRes = await getVerifiedSession(req);
    if (authRes.status === 'db_error') {
      return sendJson(res, 503, { ok: false, error: 'Sunucu geçici olarak meşgul. Lütfen tekrar deneyin.' });
    }
    const session = authRes.session;
    if (!session) {
      return sendJson(res, 401, { ok: false, error: 'Oturum gerekli.' });
    }
    if (!assertExpectedSessionAlias(req, res, session)) {
      return;
    }
    if (!allowRate(sessionMatchReadRate, session.aliasCode, 20, 5 * 60_000)) {
      return sendJson(res, 429, {
        ok: false,
        error: 'Aday listesi çok sık yenilendi. Lütfen kısa süre bekleyin.',
      });
    }

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE budevir_runtime');
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        session.blindUserToken,
      ]);
      await client.query(`SELECT set_config('app.current_alias_code', $1, true)`, [
        session.aliasCode,
      ]);
      await client.query(`SELECT set_config('app.server_query_scope', 'match_engine_read', true)`);

      const selfRes = await client.query(
        `SELECT alias_code, gender, looking_for, city, hometown, interests
         FROM kullanici_profilleri WHERE blind_user_token = $1 LIMIT 1`,
        [session.blindUserToken]
      );
      if (selfRes.rows.length === 0) {
        await client.query('COMMIT');
        return sendJson(res, 404, { ok: false, error: 'Profil bulunamadı.' });
      }
      const selfProfile = selfRes.rows[0];

      const selfAnsRes = await client.query(
        `SELECT question_id, selected_option_id, follow_up_answers, excluded_red_ids, encrypted_payload
         FROM kullanici_cevaplari WHERE blind_user_token = $1`,
        [session.blindUserToken]
      );
      const selfAnswers = selfAnsRes.rows
        .map(decodeStoredAnswerRow)
        .filter(isActiveValidAnswer);

      // SUNUCU İÇİ 9 SORU KAPISI: 9 soruyu tamamlamadan üye havuzu kazınamaz!
      if (selfAnswers.length < 9) {
        await client.query('COMMIT');
        return sendJson(res, 403, {
          ok: false,
          error: 'Adayları görebilmek için önce 9 sorunun tamamını yanıtlamalısınız.',
        });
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

      // Küçük sayfalarda (100 aday) kademeli tarama: ilk grup kırmızı çizgiyle elense dahi sonraki uygun adaylar
      // kaybolmaz ve gruplar arasında event loop nefes alır.
      const MATCHES_BATCH_SIZE = 100;
      const MATCHES_MAX_BATCHES = 6;
      const MATCHES_TARGET_COUNT = 60;
      const matches = [];
      const seenAliases = new Set();

      for (let page = 0; page < MATCHES_MAX_BATCHES; page += 1) {
        if (matches.length >= MATCHES_TARGET_COUNT) break;

        const candRes = await client.query(
          `SELECT
             p.alias_code, p.blind_user_token, p.first_name, p.gender, p.age,
             p.height_cm, p.body_type, p.city, p.hometown,
             p.character_traits, p.interests, p.bio, p.preferred_contact_platform,
             p.sms_verification_id,
             p.encrypted_phone_number, p.encrypted_instagram, p.encrypted_email
           FROM kullanici_profilleri p
           WHERE p.gender = $1
             AND p.looking_for = $3
             AND p.blind_user_token <> $2
             AND (SELECT COUNT(*) FROM kullanici_cevaplari c WHERE c.blind_user_token = p.blind_user_token) >= 9
             AND NOT EXISTS (
               SELECT 1 FROM eslesme_ve_iletisim_onaylari r
               WHERE (r.sender_alias = $4 AND r.receiver_alias = p.alias_code AND r.action_status IN ('passed', 'blocked'))
                  OR (r.sender_alias = p.alias_code AND r.receiver_alias = $4 AND r.action_status IN ('passed', 'blocked'))
             )
           ORDER BY
             CASE
               WHEN EXISTS (
                 SELECT 1 FROM eslesme_ve_iletisim_onaylari eo
                 JOIN eslesme_ve_iletisim_onaylari ei
                   ON ei.sender_alias = eo.receiver_alias
                  AND ei.receiver_alias = eo.sender_alias
                 WHERE eo.sender_alias = $4
                   AND eo.receiver_alias = p.alias_code
                   AND eo.action_status = 'interested'
                   AND ei.action_status = 'interested'
                   AND eo.mutual_contact_unlocked = TRUE
                   AND ei.mutual_contact_unlocked = TRUE
               ) THEN 0
               WHEN EXISTS (
                 SELECT 1 FROM eslesme_ve_iletisim_onaylari e
                 WHERE e.sender_alias = p.alias_code
                   AND e.receiver_alias = $4
                   AND e.action_status = 'interested'
               ) THEN 1
               WHEN EXISTS (
                 SELECT 1 FROM eslesme_ve_iletisim_onaylari e
                 WHERE e.sender_alias = $4
                   AND e.receiver_alias = p.alias_code
                   AND e.action_status = 'interested'
               ) THEN 2
               ELSE 3
             END,
             p.created_at DESC,
             p.alias_code ASC
           LIMIT $5 OFFSET $6`,
          [
            selfProfile.looking_for,
            session.blindUserToken,
            selfProfile.gender,
            session.aliasCode,
            MATCHES_BATCH_SIZE,
            page * MATCHES_BATCH_SIZE,
          ]
        );

        if (candRes.rows.length === 0) break;

        const candTokens = candRes.rows.map((r) => r.blind_user_token);
        const answersByToken = new Map();
        const ansRes = await client.query(
          `SELECT blind_user_token, question_id, selected_option_id, follow_up_answers, excluded_red_ids, encrypted_payload
           FROM kullanici_cevaplari
           WHERE blind_user_token = ANY($1::varchar[])`,
          [candTokens]
        );
        for (const row of ansRes.rows) {
          if (!answersByToken.has(row.blind_user_token)) {
            answersByToken.set(row.blind_user_token, []);
          }
          answersByToken.get(row.blind_user_token).push(decodeStoredAnswerRow(row));
        }

        for (const row of candRes.rows) {
          if (seenAliases.has(row.alias_code)) continue;
          seenAliases.add(row.alias_code);

          const outgoing = outgoingMap.get(row.alias_code);
          const incoming = incomingMap.get(row.alias_code);
          const rel = deriveMatchRelationState(outgoing, incoming);
          if (rel.excluded) {
            continue;
          }

          const candAnswers = (answersByToken.get(row.blind_user_token) || []).filter(
            isActiveValidAnswer
          );
          // 9 soruyu henüz bitirmemiş yarım profilleri havuzda gösterme
          if (candAnswers.length < 9) {
            continue;
          }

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

          const { isMutual, relationState } = rel;

          const unlockedContact = isMutual ? decryptChosenContact(row) : null;
          const preferNotToSayTopics = isMutual
            ? extractPreferNotToSayTopics(candAnswers)
            : undefined;

          const candLiveAge = Number(row.age) || 18;

          const candidate = {
            id: row.alias_code,
            poolCode: row.alias_code,
            isRealUser: true,
            firstName: row.first_name,
            lastNameInitial: '',
            gender: row.gender,
            age: candLiveAge,
            birthYear: new Date().getFullYear() - candLiveAge,
            hometown: row.hometown,
            heightCm: row.height_cm,
            bodyType: row.body_type,
            city: row.city,
            profession: 'Üye',
            personaTitle: `${row.city}`,
            relationshipDynamic: 'Ciddi Tanışma',
            shortIntro: row.bio || '',
            characterTraits: row.character_traits || [],
            interests: row.interests || [],
            favoriteVibe: '',
            preferredContactPlatform:
              unlockedContact?.platform || normalizeContactPlatform(row.preferred_contact_platform, 'whatsapp'),
            whatsappNumber: unlockedContact?.platform === 'whatsapp' ? unlockedContact.value : '',
            instagramHandle: unlockedContact?.platform === 'instagram' ? unlockedContact.value : '',
            emailAddress: unlockedContact?.platform === 'email' ? unlockedContact.value : '',
            encryptedContactHandle: 'Karşılıklı onayda açılır',
            smsVerified: isHonestSmsVerified(row.sms_verification_id),
            relationState,
            ...(isMutual ? { preferNotToSayTopics } : {}),
            tags: {
              iliski: '',
              ritim: '',
              iletisim: '',
              aliskanlik: '',
              duzen: '',
              hobi: '',
              giyim: '',
              yasamTarzi: '',
            },
            allTraitIds: [],
            excludedTraitIds: [],
          };

          matches.push({
            candidate,
            ...analysis,
          });
        }

        if (candRes.rows.length < MATCHES_BATCH_SIZE) break;
        await new Promise((resolve) => setImmediate(resolve));
      }

      matches.sort(compareMatchResults);

      await client.query('COMMIT');
      return sendJson(res, 200, { ok: true, matches });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      logSafeRouteError('GET /api/matches', err);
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
      body = await readJsonBody(
        req,
        path === '/api/match-notifications' ? 4096 : 16384
      );
    } catch (e) {
      const status = e.status || 400;
      return sendJson(
        res,
        status,
        { ok: false, error: e.message },
        status === 413 ? { Connection: 'close' } : {}
      );
    }
  }

  // =========================================================================
  // 3. POST /api/logout (Kalıcı PostgreSQL Oturum İptali + HttpOnly Çerez Silme)
  // =========================================================================
  if (method === 'POST' && path === '/api/logout') {
    const authRes = await getVerifiedSession(req);
    if (authRes.status === 'db_error') {
      return sendJson(res, 503, { ok: false, error: 'Çıkış işlemi şu an doğrulanamadı. Lütfen tekrar deneyin.' });
    }
    const session = authRes.session;
    if (session) {
      if (!assertExpectedSessionAlias(req, res, session)) {
        return;
      }
      try {
        await blacklistToken(`jti:${session.jti}`, 'session_logout', session.exp);
      } catch {
        return sendJson(res, 503, { ok: false, error: 'Oturum iptali tamamlanamadı. Lütfen tekrar deneyin.' });
      }
    }
    return sendJson(
      res,
      200,
      { ok: true, loggedOut: true },
      { 'Set-Cookie': buildClearSessionCookieHeader(req) }
    );
  }

  // =========================================================================
  // 4A. POST /api/verify-email-otp (Türkiye İçi SMTP TLS + Çift Kayıt Koruması)
  // =========================================================================
  if (method === 'POST' && path === '/api/verify-email-otp') {
    const action = String(body.action || '');
    const purpose = body.purpose === 'register' || body.purpose === 'login' ? body.purpose : '';
    const email = normalizeEmailInput(body.email);
    if (!isValidStrictEmail(email)) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli bir e-posta adresi giriniz.' });
    }
    if (isDisposableEmailDomain(email)) {
      return sendJson(res, 400, {
        ok: false,
        error: 'Tek kullanımlık veya geçici e-posta adresleri güvenlik nedeniyle kabul edilmez.',
      });
    }
    const canonicalEmail = canonicalizeEmailForBlindHash(email);
    const emailBlindHash = hmacSha256Hex('EMAIL-BLIND-V1', canonicalEmail);
    const emailExactHash = hmacSha256Hex('EMAIL-EXACT-V1', email);

    if (action === 'send') {
      if (!allowRate(ipEmailOtpSendRate, ipHash, 5, 15 * 60_000)) {
        return sendJson(res, 429, {
          ok: false,
          error: 'Bu bağlantıdan çok fazla doğrulama kodu istendi. Lütfen 15 dakika sonra tekrar deneyin.',
        });
      }

      if (purpose !== 'register' && purpose !== 'login') {
        return sendJson(res, 400, {
          ok: false,
          error: 'Geçersiz doğrulama amacı. Lütfen kayıt veya giriş ekranından tekrar deneyin.',
        });
      }

      // Kayıt / Giriş ayrımı: Zaten aktif olan e-posta ile tekrar kayıt koduna kesinlikle izin verme (fail-closed)
      if (purpose === 'register') {
        const exists = await isEmailRegisteredInDb(emailBlindHash);
        if (exists === null) {
          return sendJson(res, 503, {
            ok: false,
            error: 'Hesap kontrolü şu an yapılamadı. Lütfen birkaç saniye sonra tekrar deneyin.',
          });
        }
        if (exists === true) {
          return sendJson(res, 409, {
            ok: false,
            alreadyRegistered: true,
            error:
              'Bu e-posta adresi zaten aktif bir hesapta kayıtlı. Aynı e-posta ile tekrar kayıt olunamaz — lütfen "Giriş Yap" ekranından devam et.',
          });
        }
      } else if (purpose === 'login') {
        const exists = await isEmailRegisteredInDb(emailBlindHash);
        if (exists === null) {
          return sendJson(res, 503, {
            ok: false,
            error: 'Hesap kontrolü şu an yapılamadı. Lütfen birkaç saniye sonra tekrar deneyin.',
          });
        }
        if (exists === false) {
          return sendJson(res, 404, {
            ok: false,
            notRegistered: true,
            error:
              'Bu e-posta adresiyle kayıtlı bir hesap bulunamadı. "Yeni Üyelik Oluştur" ekranından hemen kayıt olabilirsin.',
          });
        }
      }

      if (!allowRate(emailOtpRate, emailBlindHash, 3, 10 * 60_000)) {
        refundRate(ipEmailOtpSendRate, ipHash);
        return sendJson(res, 429, {
          ok: false,
          error: 'Bu e-posta adresi için çok fazla kod istendi. Lütfen 10 dakika bekleyin.',
        });
      }

      const hasSmtp = isSmtpConfigured();
      // Üretimde (NODE_ENV=production) sandbox modu KESİNLİKLE kapalıdır (fail-closed)
      const allowSandbox =
        !hasSmtp &&
        process.env.NODE_ENV !== 'production' &&
        process.env.OTP_SANDBOX_MODE === 'true';

      if (!hasSmtp && !allowSandbox) {
        refundRate(ipEmailOtpSendRate, ipHash);
        refundRate(emailOtpRate, emailBlindHash);
        return sendJson(res, 503, {
          ok: false,
          error: 'E-posta doğrulama servisi şu an yapılandırılmamış. Lütfen daha sonra tekrar deneyin.',
        });
      }

      if (!allowGlobalEmailOtpCircuit(purpose)) {
        refundRate(ipEmailOtpSendRate, ipHash);
        refundRate(emailOtpRate, emailBlindHash);
        return sendJson(res, 429, {
          ok: false,
          error: 'Sistem yoğunluğu nedeniyle e-posta doğrulaması geçici olarak sınırlandı. Lütfen daha sonra tekrar deneyin.',
        });
      }

      sweepOtpChallenges();
      const cid = `EMAIL-TR-${generateSecureHex(6)}`;
      const salt = generateSecureHex(16);
      const otpCode = generateCsprngCode6();
      const commitment = hmacSha256Hex('OTP-EMAIL-COMMIT-V1', `${salt}|${emailBlindHash}|${otpCode}`);

      if (hasSmtp) {
        try {
          await sendBuDevirOtpEmail(email, otpCode);
        } catch (err) {
          refundRate(ipEmailOtpSendRate, ipHash);
          refundRate(emailOtpRate, emailBlindHash);
          refundGlobalEmailOtpCircuit(purpose);
          const errCode = err && typeof err === 'object' && 'code' in err ? String(err.code) : 'SMTP_ERR';
          console.error('[BUDEVİR TR-API] E-posta OTP gönderim hatası:', errCode);
          return sendJson(res, 502, {
            ok: false,
            error: 'Doğrulama e-postası gönderilemedi. E-posta adresini kontrol edip tekrar deneyin.',
          });
        }
      }

      const exp = Date.now() + 120_000;
      // Önceki kullanılmamış kodu YALNIZCA yeni e-posta başarıyla iletildikten sonra geçersiz kıl
      const prevCid = activeEmailChallengeByHash.get(emailBlindHash);
      if (prevCid) {
        const prevState = otpChallengeMap.get(prevCid);
        if (prevState) prevState.consumed = true;
      }

      otpChallengeMap.set(cid, { attempts: 0, consumed: false, expiresAt: exp });
      activeEmailChallengeByHash.set(emailBlindHash, cid);
      const challengeToken = signToken({
        typ: 'email_challenge',
        purpose,
        cid,
        eh: emailBlindHash,
        ee: emailExactHash,
        s: salt,
        c: commitment,
        exp,
      });

      return sendJson(res, 200, {
        ok: true,
        challengeId: cid,
        challengeToken,
        expiresInSec: 120,
        gatewayMode: hasSmtp ? 'live_tr_smtp' : 'sandbox_preview',
        ...(allowSandbox ? { sandboxPreviewCode: otpCode } : {}),
      });
    }

    if (action === 'verify') {
      if (!allowRate(ipAuthRate, ipHash, 15, 15 * 60_000)) {
        return sendJson(res, 429, {
          ok: false,
          error: 'Çok fazla doğrulama denemesi yapıldı. Lütfen 15 dakika bekleyin.',
        });
      }
      const code = String(body.code || '').replace(/\D/g, '').slice(0, 6);
      if (code.length !== 6) {
        return sendJson(res, 400, {
          ok: false,
          error: 'Lütfen 6 haneli doğrulama kodunu eksiksiz girin.',
        });
      }
      const decoded = verifyToken(String(body.challengeToken || ''));
      if (
        !decoded ||
        decoded.typ !== 'email_challenge' ||
        (decoded.purpose !== 'login' && decoded.purpose !== 'register') ||
        !decoded.cid
      ) {
        return sendJson(res, 400, {
          ok: false,
          lockedOut: true,
          error: 'Doğrulama oturumu geçersiz veya süresi doldu. Lütfen yeni kod isteyin.',
        });
      }
      if (
        !decoded.ee ||
        !timingSafeEqualStr(decoded.eh, emailBlindHash) ||
        !timingSafeEqualStr(decoded.ee, emailExactHash)
      ) {
        return sendJson(res, 400, { ok: false, error: 'E-posta adresi doğrulama ile uyuşmuyor.' });
      }

      const st = otpChallengeMap.get(decoded.cid);
      if (!st || st.consumed) {
        return sendJson(res, 400, {
          ok: false,
          lockedOut: true,
          error: 'Kod daha önce kullanıldı veya geçersiz. Lütfen yeni kod isteyin.',
        });
      }
      if (st.attempts >= 3) {
        return sendJson(res, 429, {
          ok: false,
          lockedOut: true,
          error: '3 hatalı deneme yapıldı; lütfen yeni kod isteyin.',
        });
      }

      const candidateCommit = hmacSha256Hex('OTP-EMAIL-COMMIT-V1', `${decoded.s}|${emailBlindHash}|${code}`);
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

      // Eşzamanlı çift doğrulama yarışını (race) engellemek için await öncesinde tüketildi işaretle
      st.consumed = true;
      otpChallengeMap.set(decoded.cid, st);
      if (activeEmailChallengeByHash.get(emailBlindHash) === decoded.cid) {
        activeEmailChallengeByHash.delete(emailBlindHash);
      }

      const existsCheck = await isEmailRegisteredInDb(emailBlindHash);
      if (existsCheck === null) {
        if (Date.now() <= st.expiresAt) {
          st.consumed = false;
          otpChallengeMap.set(decoded.cid, st);
          if (!activeEmailChallengeByHash.has(emailBlindHash)) {
            activeEmailChallengeByHash.set(emailBlindHash, decoded.cid);
          }
        }
        return sendJson(res, 503, {
          ok: false,
          error: 'Hesap kontrolü şu an yapılamadı. Lütfen birkaç saniye sonra tekrar deneyin.',
        });
      }

      const alreadyRegistered = existsCheck === true;
      const proofPurpose = decoded.purpose;
      if (proofPurpose === 'register' && alreadyRegistered) {
        return sendJson(res, 200, {
          ok: true,
          verified: true,
          alreadyRegistered: true,
          verificationId: decoded.cid,
        });
      }

      const verificationProof = signToken({
        typ: 'email_proof',
        purpose: proofPurpose,
        cid: decoded.cid,
        eh: emailBlindHash,
        ee: emailExactHash,
        exp: Date.now() + 30 * 60_000,
      });

      return sendJson(res, 200, {
        ok: true,
        verified: true,
        alreadyRegistered,
        verificationId: decoded.cid,
        verificationProof,
      });
    }

    return sendJson(res, 400, { ok: false, error: 'Geçersiz doğrulama işlemi.' });
  }

  // =========================================================================
  // 4B. POST /api/verify-sms-otp (İsteğe Bağlı Gelecek SMS Modülü — Varsayılan Kapalı)
  // =========================================================================
  if (method === 'POST' && path === '/api/verify-sms-otp') {
    if (!SMS_AUTH_ENABLED) {
      return sendJson(res, 410, {
        ok: false,
        error: 'SMS doğrulaması şu an devre dışıdır. Lütfen e-posta doğrulama kodunu kullanın.',
      });
    }
    const action = String(body.action || '');
    const normPhone = normalizeTrPhone(body.phoneNumber);
    if (!isValidTrPhone(normPhone)) {
      return sendJson(res, 400, { ok: false, error: 'Geçersiz Türkiye cep telefonu numarası.' });
    }
    const phoneHash = hmacSha256Hex('PHONE-BLIND-V2', normPhone);

    if (action === 'send') {
      if (!allowRate(ipSmsSendRate, ipHash, 5, 15 * 60_000)) {
        return sendJson(res, 429, {
          ok: false,
          error: 'Bu bağlantıdan çok fazla SMS istendi. Lütfen 15 dakika sonra tekrar deneyin.',
        });
      }
      if (!allowRate(phoneSmsRate, phoneHash, 3, 10 * 60_000)) {
        refundRate(ipSmsSendRate, ipHash);
        return sendJson(res, 429, {
          ok: false,
          error: 'Bu numara için çok fazla SMS istendi. Lütfen 10 dakika bekleyin.',
        });
      }

      const hasNetgsm = Boolean(
        process.env.NETGSM_USERCODE && process.env.NETGSM_PASSWORD && process.env.NETGSM_MSGHEADER
      );
      const allowSandbox =
        !hasNetgsm &&
        process.env.NODE_ENV !== 'production' &&
        process.env.SMS_SANDBOX_MODE === 'true';

      if (!hasNetgsm && !allowSandbox) {
        refundRate(ipSmsSendRate, ipHash);
        refundRate(phoneSmsRate, phoneHash);
        return sendJson(res, 503, {
          ok: false,
          error: 'SMS doğrulama servisi şu an yapılandırılmamış.',
        });
      }

      if (!allowGlobalSmsCircuit()) {
        refundRate(ipSmsSendRate, ipHash);
        refundRate(phoneSmsRate, phoneHash);
        return sendJson(res, 429, {
          ok: false,
          error: 'Sistem yoğunluğu nedeniyle SMS doğrulaması geçici olarak sınırlandı. Lütfen daha sonra tekrar deneyin.',
        });
      }

      sweepOtpChallenges();
      const cid = `SMS-TR-${generateSecureHex(6)}`;
      const salt = generateSecureHex(16);
      const otpCode = generateCsprngCode6();
      const commitment = hmacSha256Hex('OTP-COMMIT-V2', `${salt}|${phoneHash}|${otpCode}`);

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
            refundRate(ipSmsSendRate, ipHash);
            refundRate(phoneSmsRate, phoneHash);
            refundGlobalSmsCircuit();
            console.error('[BUDEVİR TR-API] Netgsm gönderim reddedildi, kod:', netgsmBody.slice(0, 12));
            return sendJson(res, 502, {
              ok: false,
              error: 'SMS doğrulama kodu operatör üzerinden iletilemedi. Lütfen tekrar deneyin.',
            });
          }
        } catch {
          refundRate(ipSmsSendRate, ipHash);
          refundRate(phoneSmsRate, phoneHash);
          refundGlobalSmsCircuit();
          return sendJson(res, 502, { ok: false, error: 'Türkiye SMS operatörüne ulaşılamadı.' });
        }
      }

      const exp = Date.now() + 120_000;
      const prevSmsCid = activeSmsChallengeByHash.get(phoneHash);
      if (prevSmsCid) {
        const prevState = otpChallengeMap.get(prevSmsCid);
        if (prevState) prevState.consumed = true;
      }

      otpChallengeMap.set(cid, { attempts: 0, consumed: false, expiresAt: exp });
      activeSmsChallengeByHash.set(phoneHash, cid);
      const challengeToken = signToken({
        typ: 'sms_challenge',
        cid,
        ph: phoneHash,
        s: salt,
        c: commitment,
        exp,
      });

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
      if (!allowRate(ipAuthRate, ipHash, 15, 15 * 60_000)) {
        return sendJson(res, 429, {
          ok: false,
          error: 'Çok fazla doğrulama denemesi yapıldı. Lütfen 15 dakika bekleyin.',
        });
      }
      const code = String(body.code || '').replace(/\D/g, '').slice(0, 6);
      if (code.length !== 6) {
        return sendJson(res, 400, { ok: false, error: 'Lütfen 6 haneli kodu eksiksiz girin.' });
      }
      const decoded = verifyToken(String(body.challengeToken || ''));
      if (!decoded || decoded.typ !== 'sms_challenge' || !decoded.cid) {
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
      if (activeSmsChallengeByHash.get(phoneHash) === decoded.cid) {
        activeSmsChallengeByHash.delete(phoneHash);
      }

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
  // 5. POST /api/login (Kayıtlı Üye E-posta + Atomik Anti-Replay OTP Kanıtı)
  // =========================================================================
  if (method === 'POST' && path === '/api/login') {
    if (!allowRate(ipAuthRate, ipHash, 15, 15 * 60_000)) {
      return sendJson(res, 429, {
        ok: false,
        error: 'Çok fazla giriş denemesi yapıldı. Lütfen 15 dakika bekleyin.',
      });
    }

    const emailProof = verifyToken(String(body.emailVerificationProof || ''));
    if (
      !emailProof ||
      emailProof.typ !== 'email_proof' ||
      emailProof.purpose !== 'login' ||
      !emailProof.cid
    ) {
      return sendJson(res, 401, { ok: false, error: 'Geçerli giriş e-posta doğrulaması zorunludur.' });
    }

    const email = normalizeEmailInput(body.email);
    if (!isValidStrictEmail(email)) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli bir e-posta adresi giriniz.' });
    }
    const emailBlindHash = hmacSha256Hex('EMAIL-BLIND-V1', canonicalizeEmailForBlindHash(email));
    const emailExactHash = hmacSha256Hex('EMAIL-EXACT-V1', email);
    if (
      !emailProof.ee ||
      !timingSafeEqualStr(emailProof.eh, emailBlindHash) ||
      !timingSafeEqualStr(emailProof.ee, emailExactHash)
    ) {
      return sendJson(res, 401, { ok: false, error: 'E-posta adresi doğrulama ile uyuşmuyor.' });
    }

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE budevir_runtime');
      await client.query(`SELECT set_config('app.server_query_scope', 'login_lookup', true)`);

      const userRes = await client.query(
        `SELECT * FROM kullanici_profilleri WHERE email_blind_hash = $1 LIMIT 1`,
        [emailBlindHash]
      );

      if (userRes.rows.length === 0) {
        await client.query('COMMIT');
        return sendJson(res, 404, {
          ok: false,
          notRegistered: true,
          error: 'Bu e-posta adresiyle kayıtlı hesap bulunamadı. Yeni üyelik oluşturabilirsiniz.',
        });
      }

      const row = userRes.rows[0];
      // Kayıtlı şifreli e-posta ile doğrulanan adresin güncel RFC 5233 kanonik eşitliğini zorunlu doğrula
      // (eski göçsüz bir '+' kaydının farklı posta kutusuyla açılmasını kesin olarak engeller)
      const registeredEmailRaw = decryptFieldAes256Gcm(row.encrypted_email);
      const registeredEmail = normalizeEmailInput(registeredEmailRaw || '');
      if (
        !isValidStrictEmail(registeredEmail) ||
        !timingSafeEqualStr(
          canonicalizeEmailForBlindHash(registeredEmail),
          canonicalizeEmailForBlindHash(email)
        )
      ) {
        await client.query('ROLLBACK').catch(() => {});
        return sendJson(res, 404, {
          ok: false,
          notRegistered: true,
          error: 'Bu e-posta adresiyle kayıtlı hesap bulunamadı. Yeni üyelik oluşturabilirsiniz.',
        });
      }

      // Atomik tek-kullanımlık kanıt tüketimi (yarış koşullu çift giriş replay'ini imkansız kılar)
      const consumed = await consumeProofAtomically(
        client,
        `proof:${emailProof.cid}`,
        'email_proof_login',
        emailProof.exp
      );
      if (!consumed) {
        await client.query('ROLLBACK').catch(() => {});
        return sendJson(res, 401, {
          ok: false,
          error: 'Bu doğrulama kanıtı daha önce kullanıldı. Lütfen yeni doğrulama kodu isteyin.',
        });
      }

      await client.query(`SELECT set_config('app.server_query_scope', '', true)`);
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        row.blind_user_token,
      ]);

      const ansRes = await client.query(
        `SELECT question_id, selected_option_id, custom_text, follow_up_answers, excluded_red_ids, encrypted_payload
         FROM kullanici_cevaplari WHERE blind_user_token = $1`,
        [row.blind_user_token]
      );
      const consentRes = await client.query(
        `SELECT consent_code, approved_at FROM kvkk_acik_riza_kayitlari
         WHERE blind_user_token = $1 ORDER BY approved_at DESC LIMIT 1`,
        [row.blind_user_token]
      );

      const decryptedPhoneRaw = decryptFieldAes256Gcm(row.encrypted_phone_number) || '';
      const decryptedPhone = decryptedPhoneRaw === 'BELIRTILMEDI' ? '' : decryptedPhoneRaw;
      const decryptedEmail = decryptFieldAes256Gcm(row.encrypted_email) || email;
      const decryptedLastName = decryptFieldAes256Gcm(row.encrypted_last_name) || '';
      const decryptedBirthDate = decryptFieldAes256Gcm(row.encrypted_birth_date) || '';
      const decryptedInstagram = decryptFieldAes256Gcm(row.encrypted_instagram) || '';
      const liveAge = calculateVerifiedAdultAge(decryptedBirthDate) ?? row.age;

      if (liveAge !== Number(row.age) && liveAge >= 18 && liveAge <= 99) {
        await client.query(
          `UPDATE kullanici_profilleri SET age = $1 WHERE blind_user_token = $2 AND alias_code = $3`,
          [liveAge, row.blind_user_token, row.alias_code]
        );
      }

      await writeAuditLog(client, row.blind_user_token, 'USER_LOGGED_IN_EMAIL', ipHash);
      await client.query('COMMIT');

      const sessionToken = signToken({
        typ: 'session',
        jti: generateSecureHex(12),
        blindUserToken: row.blind_user_token,
        aliasCode: row.alias_code,
        exp: Date.now() + SESSION_TTL_MS,
      });

      const answersMap = {};
      for (const rawAns of ansRes.rows) {
        const a = decodeStoredAnswerRow(rawAns);
        if (!isBasicValidAnswer(a)) continue;
        answersMap[a.question_id] = {
          questionId: a.question_id,
          selectedOptionId: a.selected_option_id,
          customOtherText: a.custom_text || '',
          followUpSingleAnswers: a.follow_up_answers || {},
          followUpCustomTexts: a.follow_up_custom_texts || {},
          excludedRedIds: a.excluded_red_ids || [],
        };
      }

      return sendJson(
        res,
        200,
        {
          ok: true,
          authenticated: true,
          ...(consentRes.rows[0]?.consent_code
            ? {
                consentCode: consentRes.rows[0].consent_code,
                consentTimestamp: consentRes.rows[0].approved_at,
              }
            : {}),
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
            age: liveAge,
            heightCm: row.height_cm,
            bodyType: row.body_type,
            instagramHandle: decryptedInstagram,
            characterTraits: row.character_traits || [],
            interests: row.interests || [],
            bio: row.bio || '',
            preferredContactPlatform: normalizeContactPlatform(row.preferred_contact_platform, 'email'),
            emailVerified: true,
            emailVerificationId: emailProof.cid,
            smsVerified: isHonestSmsVerified(row.sms_verification_id),
            ...(isHonestSmsVerified(row.sms_verification_id)
              ? { smsVerificationId: String(row.sms_verification_id) }
              : {}),
            registrationCompleted: true,
            serverAuthenticated: true,
            notifyOnMatchEmail: Boolean(row.notify_on_match_email),
          },
          answers: answersMap,
        },
        { 'Set-Cookie': buildSessionCookieHeader(req, sessionToken) }
      );
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      logSafeRouteError('POST /api/login', err);
      return sendJson(res, 500, { ok: false, error: 'Giriş işlemi sırasında hata oluştu.' });
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 6. POST /api/register (RSA-2048/AES-256-GCM Şifreli Kayıt + Tekil E-posta)
  // =========================================================================
  if (method === 'POST' && path === '/api/register') {
    if (!allowRate(ipAuthRate, ipHash, 15, 15 * 60_000)) {
      return sendJson(res, 429, {
        ok: false,
        error: 'Çok fazla kayıt denemesi yapıldı. Lütfen 15 dakika bekleyin.',
      });
    }

    const emailProof = verifyToken(String(body.emailVerificationProof || ''));
    if (
      !emailProof ||
      emailProof.typ !== 'email_proof' ||
      emailProof.purpose !== 'register' ||
      !emailProof.cid
    ) {
      return sendJson(res, 401, { ok: false, error: 'Geçerli kayıt e-posta doğrulama kanıtı zorunludur.' });
    }

    const email = normalizeEmailInput(body.email);
    if (!isValidStrictEmail(email) || isDisposableEmailDomain(email)) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli bir e-posta adresi zorunludur.' });
    }
    const emailBlindHash = hmacSha256Hex('EMAIL-BLIND-V1', canonicalizeEmailForBlindHash(email));
    const emailExactHash = hmacSha256Hex('EMAIL-EXACT-V1', email);
    if (
      !emailProof.ee ||
      !timingSafeEqualStr(emailProof.eh, emailBlindHash) ||
      !timingSafeEqualStr(emailProof.ee, emailExactHash)
    ) {
      return sendJson(res, 401, { ok: false, error: 'E-posta doğrulaması ile girilen adres uyuşmuyor.' });
    }

    if (body.kvkkAccepted !== true) {
      return sendJson(res, 400, { ok: false, error: 'KVKK aydınlatma ve açık rıza onayı zorunludur.' });
    }

    if (body.gender !== 'kadin' && body.gender !== 'erkek') {
      return sendJson(res, 400, { ok: false, error: 'Geçerli cinsiyet seçimi zorunludur.' });
    }
    const safeGender = body.gender;
    const safeLookingFor = safeGender === 'kadin' ? 'erkek' : 'kadin';
    const rawHeight = Number(body.heightCm);
    const safeHeightCm = Number.isFinite(rawHeight)
      ? Math.max(145, Math.min(220, Math.round(rawHeight)))
      : 175;

    const firstName = cleanSafeText(body.firstName, 35)
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/\s{2,}/g, ' ');
    const lastName = cleanSafeText(body.lastName, 40)
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/\s{2,}/g, ' ');
    const birthDate = cleanSafeText(body.birthDate, 10);
    const verifiedAge = calculateVerifiedAdultAge(birthDate);
    const hometown = cleanSafeText(body.hometown, 40);
    const city = cleanSafeText(body.city, 40);
    const rawBodyType = cleanSafeText(body.bodyType, 40);
    const safeBodyType = VALID_BODY_TYPES.has(rawBodyType) ? rawBodyType : 'Orta yapılı';
    const safeCharacterTraits = filterWhitelistedStrings(
      body.characterTraits,
      VALID_CHARACTER_TRAITS,
      15
    );
    const safeInterests = filterWhitelistedStrings(body.interests, VALID_INTERESTS, 15);
    const safeBio = cleanSafeText(body.bio || '', 240, true);
    const instagramHandle = cleanSafeText(body.instagramHandle, 35).replace(/^@+/, '');

    if (!isValidPersonNameServer(firstName) || !isValidPersonNameServer(lastName)) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli ad ve soyad zorunludur.' });
    }
    if (verifiedAge === null) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli doğum tarihi (18 yaş ve üzeri) zorunludur.' });
    }
    if (!VALID_TURKIYE_ILLER.has(city) || !VALID_TURKIYE_ILLER.has(hometown)) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli Türkiye ili (şehir ve memleket) seçimi zorunludur.' });
    }
    if (safeCharacterTraits.length < 2 || safeInterests.length < 2) {
      return sendJson(res, 400, {
        ok: false,
        error: 'En az 2 kişisel özellik ve 2 ilgi alanı seçimi zorunludur.',
      });
    }

    const preferredContact = ['whatsapp', 'instagram', 'email'].includes(body.preferredContactPlatform)
      ? body.preferredContactPlatform
      : 'email';

    const rawPhone = String(body.phoneNumber || '').trim();
    const normPhone = rawPhone ? normalizeTrPhone(rawPhone) : '';
    if (preferredContact === 'whatsapp' && !isValidTrPhone(normPhone)) {
      return sendJson(res, 400, {
        ok: false,
        error: 'WhatsApp iletişimi için geçerli bir Türkiye cep telefonu numarası zorunludur.',
      });
    }
    if (rawPhone && !isValidTrPhone(normPhone)) {
      return sendJson(res, 400, { ok: false, error: 'Geçersiz cep telefonu numarası.' });
    }
    if (preferredContact === 'instagram' && !isValidInstagramHandleServer(instagramHandle)) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli Instagram kullanıcı adı zorunludur.' });
    }
    if (instagramHandle && !isValidInstagramHandleServer(instagramHandle)) {
      return sendJson(res, 400, { ok: false, error: 'Geçersiz Instagram kullanıcı adı.' });
    }

    const phoneHash = normPhone ? hmacSha256Hex('PHONE-BLIND-V2', normPhone) : null;
    // Her yeni hesap için benzersiz CSPRNG blindUserToken (silinip yeniden kayıt olan hesap eski oturumları diriltemez)
    const blindUserToken = `BLIND-TR-${generateSecureHex(16)}`;
    const aliasCode = `UYE-${generateSecureHex(6)}`;
    const consentCode = `KVKK-TR-${new Date().getFullYear()}-${generateSecureHex(5)}`;

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE budevir_runtime');
      await client.query(`SELECT set_config('app.server_query_scope', 'login_lookup', true)`);

      const existingEmail = await client.query(
        `SELECT alias_code FROM kullanici_profilleri WHERE email_blind_hash = $1 LIMIT 1`,
        [emailBlindHash]
      );
      if (existingEmail.rows.length > 0) {
        await client.query('ROLLBACK').catch(() => {});
        return sendJson(res, 409, {
          ok: false,
          alreadyRegistered: true,
          error:
            'Bu e-posta adresi zaten aktif bir hesapta kayıtlı. Aynı e-posta ile tekrar kayıt olunamaz — lütfen "Giriş Yap" ekranından devam edin.',
        });
      }

      if (phoneHash) {
        const existingPhone = await client.query(
          `SELECT alias_code FROM kullanici_profilleri WHERE phone_blind_hash = $1 LIMIT 1`,
          [phoneHash]
        );
        if (existingPhone.rows.length > 0) {
          await client.query('ROLLBACK').catch(() => {});
          return sendJson(res, 409, {
            ok: false,
            error: 'Bu cep telefonu numarası başka bir hesapta kayıtlı.',
          });
        }
      }

      const consumed = await consumeProofAtomically(
        client,
        `proof:${emailProof.cid}`,
        'email_proof_register',
        emailProof.exp
      );
      if (!consumed) {
        await client.query('ROLLBACK').catch(() => {});
        return sendJson(res, 401, {
          ok: false,
          error: 'Bu doğrulama kanıtı daha önce kullanıldı. Lütfen yeni doğrulama kodu isteyin.',
        });
      }

      await client.query(`SELECT set_config('app.server_query_scope', '', true)`);
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        blindUserToken,
      ]);

      // Yeni kayıtlarda PDF yükleme/onay adımı olmadığı için legacy zero_retention_pdf_accepted = FALSE yazılır
      const consentInsertRes = await client.query(
        `INSERT INTO kvkk_acik_riza_kayitlari (
          consent_code, blind_user_token, general_illumination_accepted,
          special_category_explicit_consent, zero_retention_pdf_accepted,
          tr_server_residency_accepted, client_ip_sha256, server_region
        ) VALUES ($1, $2, TRUE, TRUE, FALSE, TRUE, $3, $4)
        RETURNING approved_at`,
        [consentCode, blindUserToken, ipHash, SERVER_REGION]
      );
      const consentTimestamp =
        consentInsertRes.rows[0]?.approved_at instanceof Date
          ? consentInsertRes.rows[0].approved_at.toISOString()
          : consentInsertRes.rows[0]?.approved_at || new Date().toISOString();

      const rawEmailCid = String(emailProof.cid || '').trim();
      const storedEmailVerificationId = (
        rawEmailCid.startsWith('EMAIL-') ? rawEmailCid : `EMAIL-${rawEmailCid}`
      ).slice(0, 32);

      // Eski chk_mandatory_sms_verification DB kısıtıyla geriye dönük uyum için sms_verified = TRUE tutulur;
      // e-posta doğrulamaları EMAIL-* önekiyle saklanır ve API yanıtlarında smsVerified: false olarak dürüstçe dönülür.
      await client.query(
        `INSERT INTO kullanici_profilleri (
          alias_code, blind_user_token, phone_blind_hash, email_blind_hash, first_name,
          encrypted_last_name, encrypted_phone_number, encrypted_email,
          encrypted_birth_date, encrypted_instagram,
          hometown, city, gender, looking_for, age, height_cm, body_type,
          character_traits, interests, bio, preferred_contact_platform,
          sms_verified, sms_verification_id
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
          $11, $12, $13, $14, $15, $16, $17,
          $18, $19, $20, $21, TRUE, $22
        )`,
        [
          aliasCode,
          blindUserToken,
          phoneHash,
          emailBlindHash,
          firstName,
          encryptFieldAes256Gcm(lastName),
          encryptFieldAes256Gcm(normPhone || 'BELIRTILMEDI'),
          encryptFieldAes256Gcm(email),
          encryptFieldAes256Gcm(birthDate),
          instagramHandle ? encryptFieldAes256Gcm(instagramHandle) : null,
          hometown,
          city,
          safeGender,
          safeLookingFor,
          verifiedAge,
          safeHeightCm,
          safeBodyType,
          safeCharacterTraits,
          safeInterests,
          safeBio,
          preferredContact,
          storedEmailVerificationId,
        ]
      );

      await writeAuditLog(client, blindUserToken, 'USER_REGISTERED_EMAIL_AES256', ipHash);
      await client.query('COMMIT');

      const sessionToken = signToken({
        typ: 'session',
        jti: generateSecureHex(12),
        blindUserToken,
        aliasCode,
        exp: Date.now() + SESSION_TTL_MS,
      });

      return sendJson(
        res,
        201,
        {
          ok: true,
          authenticated: true,
          aliasCode,
          consentCode,
          consentTimestamp,
          serverRegion: SERVER_REGION,
          emailVerified: true,
          smsVerified: false,
        },
        { 'Set-Cookie': buildSessionCookieHeader(req, sessionToken) }
      );
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      if (err && typeof err === 'object' && err.code === '23505') {
        const constraint = String(err.constraint || '');
        if (constraint.includes('email_blind_hash')) {
          return sendJson(res, 409, {
            ok: false,
            alreadyRegistered: true,
            error:
              'Bu e-posta adresi zaten aktif bir hesapta kayıtlı. Aynı e-posta ile tekrar kayıt olunamaz — lütfen "Giriş Yap" ekranından devam edin.',
          });
        }
        if (constraint.includes('phone_blind_hash')) {
          return sendJson(res, 409, {
            ok: false,
            error: 'Bu cep telefonu numarası başka bir aktif hesapta kayıtlı.',
          });
        }
      }
      logSafeRouteError('POST /api/register', err);
      return sendJson(res, 500, { ok: false, error: 'Kayıt işlemi Türkiye sunucusunda tamamlanamadı.' });
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 7. POST /api/profile (Oturumlu Üye Profil Güncelleme + E-posta & Cinsiyet Kilitli)
  // =========================================================================
  if (method === 'POST' && path === '/api/profile') {
    const authRes = await getVerifiedSession(req);
    if (authRes.status === 'db_error') {
      return sendJson(res, 503, { ok: false, error: 'Sunucu geçici olarak meşgul. Lütfen tekrar deneyin.' });
    }
    const session = authRes.session;
    if (!session) {
      return sendJson(res, 401, { ok: false, error: 'Profil güncellemek için aktif oturum gereklidir.' });
    }
    if (!assertExpectedSessionAlias(req, res, session)) {
      return;
    }
    if (!allowRate(sessionWriteRate, `prof:${session.aliasCode}`, 10, 15 * 60_000)) {
      return sendJson(res, 429, { ok: false, error: 'Çok sık profil güncellemesi yapıldı. Lütfen bekleyin.' });
    }

    const firstName = cleanSafeText(body.firstName, 35)
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/\s{2,}/g, ' ');
    const lastName = cleanSafeText(body.lastName, 40)
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/\s{2,}/g, ' ');
    const birthDate = cleanSafeText(body.birthDate, 10);
    const verifiedAge = calculateVerifiedAdultAge(birthDate);
    const hometown = cleanSafeText(body.hometown, 40);
    const city = cleanSafeText(body.city, 40);
    const rawBodyType = cleanSafeText(body.bodyType, 40);
    const safeBodyType = VALID_BODY_TYPES.has(rawBodyType) ? rawBodyType : 'Orta yapılı';
    const safeCharacterTraits = filterWhitelistedStrings(
      body.characterTraits,
      VALID_CHARACTER_TRAITS,
      15
    );
    const safeInterests = filterWhitelistedStrings(body.interests, VALID_INTERESTS, 15);
    const safeBio = cleanSafeText(body.bio || '', 240, true);
    const instagramHandle = cleanSafeText(body.instagramHandle, 35).replace(/^@+/, '');
    const rawHeight = Number(body.heightCm);
    const safeHeightCm = Number.isFinite(rawHeight)
      ? Math.max(145, Math.min(220, Math.round(rawHeight)))
      : 175;

    if (!isValidPersonNameServer(firstName) || !isValidPersonNameServer(lastName)) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli ad ve soyad zorunludur.' });
    }
    if (verifiedAge === null) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli doğum tarihi (18 yaş ve üzeri) zorunludur.' });
    }
    if (!VALID_TURKIYE_ILLER.has(city) || !VALID_TURKIYE_ILLER.has(hometown)) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli Türkiye ili (şehir ve memleket) seçimi zorunludur.' });
    }
    if (safeCharacterTraits.length < 2 || safeInterests.length < 2) {
      return sendJson(res, 400, {
        ok: false,
        error: 'En az 2 kişisel özellik ve 2 ilgi alanı seçimi zorunludur.',
      });
    }

    const preferredContact = ['whatsapp', 'instagram', 'email'].includes(body.preferredContactPlatform)
      ? body.preferredContactPlatform
      : 'email';

    const rawPhone = String(body.phoneNumber || '').trim();
    const normPhone = rawPhone ? normalizeTrPhone(rawPhone) : '';
    if (preferredContact === 'whatsapp' && !isValidTrPhone(normPhone)) {
      return sendJson(res, 400, {
        ok: false,
        error: 'WhatsApp iletişimi için geçerli bir Türkiye cep telefonu numarası zorunludur.',
      });
    }
    if (rawPhone && !isValidTrPhone(normPhone)) {
      return sendJson(res, 400, { ok: false, error: 'Geçersiz cep telefonu numarası.' });
    }
    if (preferredContact === 'instagram' && !isValidInstagramHandleServer(instagramHandle)) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli Instagram kullanıcı adı zorunludur.' });
    }
    if (instagramHandle && !isValidInstagramHandleServer(instagramHandle)) {
      return sendJson(res, 400, { ok: false, error: 'Geçersiz Instagram kullanıcı adı.' });
    }

    const phoneHash = normPhone ? hmacSha256Hex('PHONE-BLIND-V2', normPhone) : null;

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE budevir_runtime');
      if (phoneHash) {
        await client.query(`SELECT set_config('app.server_query_scope', 'login_lookup', true)`);
        const conflictPhone = await client.query(
          `SELECT alias_code FROM kullanici_profilleri
           WHERE phone_blind_hash = $1 AND blind_user_token <> $2
           LIMIT 1`,
          [phoneHash, session.blindUserToken]
        );
        if (conflictPhone.rows.length > 0) {
          await client.query('ROLLBACK').catch(() => {});
          return sendJson(res, 409, {
            ok: false,
            error: 'Bu cep telefonu numarası başka bir hesapta kayıtlı.',
          });
        }
        await client.query(`SELECT set_config('app.server_query_scope', '', true)`);
      }

      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        session.blindUserToken,
      ]);

      // Kayıt sonrası cinsiyet/havuz değiştirme kapalıdır (karşı havuzu kazıma & engel atlatma koruması)
      const updateRes = await client.query(
        `UPDATE kullanici_profilleri SET
           first_name = $2,
           encrypted_last_name = $3,
           phone_blind_hash = $4,
           encrypted_phone_number = $5,
           encrypted_birth_date = $6,
           encrypted_instagram = $7,
           hometown = $8,
           city = $9,
           age = $10,
           height_cm = $11,
           body_type = $12,
           character_traits = $13,
           interests = $14,
           bio = $15,
           preferred_contact_platform = $16,
           updated_at = NOW()
         WHERE blind_user_token = $1 AND alias_code = $17`,
        [
          session.blindUserToken,
          firstName,
          encryptFieldAes256Gcm(lastName),
          phoneHash,
          encryptFieldAes256Gcm(normPhone || 'BELIRTILMEDI'),
          encryptFieldAes256Gcm(birthDate),
          instagramHandle ? encryptFieldAes256Gcm(instagramHandle) : null,
          hometown,
          city,
          verifiedAge,
          safeHeightCm,
          safeBodyType,
          safeCharacterTraits,
          safeInterests,
          safeBio,
          preferredContact,
          session.aliasCode,
        ]
      );

      if (updateRes.rowCount === 0) {
        await client.query('ROLLBACK').catch(() => {});
        return sendJson(res, 401, { ok: false, error: 'Hesap oturumu artık geçerli değil.' });
      }

      await writeAuditLog(client, session.blindUserToken, 'USER_PROFILE_UPDATED', ipHash);
      await client.query('COMMIT');
      return sendJson(res, 200, { ok: true, updated: true });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      if (err && typeof err === 'object' && err.code === '23505') {
        const constraint = String(err.constraint || '');
        if (constraint.includes('phone_blind_hash')) {
          return sendJson(res, 409, {
            ok: false,
            error: 'Bu cep telefonu numarası başka bir hesapta kayıtlı.',
          });
        }
      }
      logSafeRouteError('POST /api/profile', err);
      return sendJson(res, 500, { ok: false, error: 'Profil güncellenemedi.' });
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 8. POST /api/answers (Soru Bazlı Katı Beyaz Listeli 9 Soru Kaydı)
  // =========================================================================
  if (method === 'POST' && path === '/api/answers') {
    const authRes = await getVerifiedSession(req);
    if (authRes.status === 'db_error') {
      return sendJson(res, 503, { ok: false, error: 'Sunucu geçici olarak meşgul. Lütfen tekrar deneyin.' });
    }
    const session = authRes.session;
    if (!session) {
      return sendJson(res, 401, { ok: false, error: 'Yetkisiz istek. Önce kayıt tamamlanmalıdır.' });
    }
    if (!assertExpectedSessionAlias(req, res, session)) {
      return;
    }
    if (!allowRate(sessionWriteRate, `ans:${session.aliasCode}`, 20, 15 * 60_000)) {
      return sendJson(res, 429, { ok: false, error: 'Çok sık yanıt kaydı yapıldı. Lütfen bekleyin.' });
    }

    const answersList = Array.isArray(body.answers) ? body.answers.slice(0, 18) : [];
    const preparedItems = [];
    const seenQuestionIds = new Set();
    for (const item of answersList) {
      if (!item || typeof item !== 'object') continue;
      const qId = String(item.questionId || '');
      if (seenQuestionIds.has(qId)) continue;
      const allowedOpts = VALID_OPTIONS_BY_QUESTION.get(qId);
      if (!allowedOpts) continue;

      const optId = String(item.selectedOptionId || '').trim();
      if (!allowedOpts.has(optId)) continue;
      seenQuestionIds.add(qId);

      const allowedFollowUpsForQ = VALID_FOLLOWUPS_BY_QUESTION.get(qId) || new Set();
      const allowedRedsForQ = VALID_REDS_BY_QUESTION.get(qId) || new Set();

      const safeFollowUps = {};
      let hasRedNeutralMode = false;
      if (item.followUpSingleAnswers && typeof item.followUpSingleAnswers === 'object') {
        for (const [k, v] of Object.entries(item.followUpSingleAnswers).slice(0, 10)) {
          const fk = String(k);
          if (!allowedFollowUpsForQ.has(fk)) continue;
          const isRedKey = fk.startsWith('red_');
          if (optId === 'prefer_not_to_say' && !isRedKey) continue;
          const allowedFu = VALID_FOLLOWUP_OPTIONS.get(fk);
          const fv = String(v || '').trim();
          if (allowedFu && allowedFu.has(fv)) {
            safeFollowUps[fk] = fv;
            if (isRedKey && (fv === 'no_restriction' || fv === 'prefer_not_to_say')) {
              hasRedNeutralMode = true;
            }
          }
        }
      }

      const safeFollowUpCustomTexts = {};
      if (item.followUpCustomTexts && typeof item.followUpCustomTexts === 'object') {
        for (const [k, v] of Object.entries(item.followUpCustomTexts).slice(0, 8)) {
          const fk = String(k);
          if (safeFollowUps[fk] === 'other_custom') {
            const cleaned = cleanSafeText(v, 140);
            if (cleaned) safeFollowUpCustomTexts[fk] = cleaned;
          }
        }
      }

      const safeRedIds =
        !hasRedNeutralMode && Array.isArray(item.excludedRedIds)
          ? Array.from(
              new Set(
                item.excludedRedIds
                  .slice(0, 25)
                  .map((r) => String(r || '').trim())
                  .filter((r) => allowedRedsForQ.has(r))
              )
            )
          : [];

      const safeCustomText =
        optId === 'other_custom' && item.customOtherText ? cleanSafeText(item.customOtherText, 140) : '';

      preparedItems.push({
        qId,
        optId,
        safeCustomText,
        safeFollowUps,
        safeFollowUpCustomTexts,
        safeRedIds,
      });
    }

    if (preparedItems.length === 0) {
      return sendJson(res, 400, { ok: false, error: 'Geçerli bir soru yanıtı bulunamadı.' });
    }

    // Deterministik kilit sırası: aynı üyenin eşzamanlı sekmelerindeki deadlock riskini sıfırlar
    preparedItems.sort((a, b) => a.qId.localeCompare(b.qId));

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE budevir_runtime');
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        session.blindUserToken,
      ]);

      // Profil satırını kilitle: eşzamanlı 9/9 kayıtta çift bildirim yarışını ve sonradan yeniden tetiklemeyi önler
      const profLockRes = await client.query(
        `SELECT first_completed_at
         FROM kullanici_profilleri
         WHERE blind_user_token = $1 AND alias_code = $2
         FOR UPDATE`,
        [session.blindUserToken, session.aliasCode]
      );
      if (profLockRes.rowCount === 0) {
        await client.query('ROLLBACK').catch(() => {});
        return sendJson(res, 401, { ok: false, error: 'Hesap oturumu artık geçerli değil.' });
      }
      const alreadyFirstCompleted = Boolean(profLockRes.rows[0].first_completed_at);

      // 9 sorusu zaten tamamlanmış hesaplarda seri kırmızı çizgi taramasını (oracle probing) yavaşlat
      const existingAnsRes = await client.query(
        `SELECT question_id, selected_option_id, custom_text, follow_up_answers, excluded_red_ids, encrypted_payload
         FROM kullanici_cevaplari WHERE blind_user_token = $1`,
        [session.blindUserToken]
      );
      const existingCompleteCount = existingAnsRes.rows
        .map(decodeStoredAnswerRow)
        .filter(isActiveValidAnswer).length;

      if (
        (existingCompleteCount >= 9 || alreadyFirstCompleted) &&
        !allowRate(sessionCompletedAnswerEditRate, session.aliasCode, 6, 15 * 60_000)
      ) {
        await client.query('ROLLBACK').catch(() => {});
        return sendJson(res, 429, {
          ok: false,
          error: 'Yanıtlar kısa sürede çok sık değiştirildi. Lütfen birkaç dakika bekleyip tekrar deneyin.',
        });
      }

      let savedCount = 0;
      for (const pItem of preparedItems) {
        // KVKK Madde 6: Tüm özel nitelikli 9 soru + alt soru + kırmızı çizgi verisi diskte RSA-2048/AES-256-GCM şifreli tutulur
        const encryptedAnswerBuf = encryptFieldAes256Gcm(
          JSON.stringify({
            selectedOptionId: pItem.optId,
            customOtherText: pItem.safeCustomText,
            followUpSingleAnswers: pItem.safeFollowUps,
            followUpCustomTexts: pItem.safeFollowUpCustomTexts,
            excludedRedIds: pItem.safeRedIds,
          })
        );

        await client.query(
          `INSERT INTO kullanici_cevaplari (
            blind_user_token, question_id, selected_option_id,
            custom_text, follow_up_answers, excluded_red_ids, encrypted_payload
          ) VALUES ($1, $2, 'ENC_AES256_GCM', NULL, '{}'::jsonb, '{}', $3)
          ON CONFLICT (blind_user_token, question_id) DO UPDATE SET
            selected_option_id = 'ENC_AES256_GCM',
            custom_text = NULL,
            follow_up_answers = '{}'::jsonb,
            excluded_red_ids = '{}',
            encrypted_payload = EXCLUDED.encrypted_payload,
            updated_at = NOW()`,
          [session.blindUserToken, pItem.qId, encryptedAnswerBuf]
        );
        savedCount += 1;
      }

      await client.query(
        `DELETE FROM kullanici_cevaplari
         WHERE blind_user_token = $1
           AND NOT (question_id = ANY($2::varchar[]))`,
        [session.blindUserToken, Array.from(VALID_OPTIONS_BY_QUESTION.keys())]
      );

      const finalAnsRes = await client.query(
        `SELECT question_id, selected_option_id, custom_text, follow_up_answers, excluded_red_ids, encrypted_payload
         FROM kullanici_cevaplari WHERE blind_user_token = $1`,
        [session.blindUserToken]
      );
      const finalCompleteCount = finalAnsRes.rows
        .map(decodeStoredAnswerRow)
        .filter(isActiveValidAnswer).length;

      let didClaimFirstCompletion = false;
      if (!alreadyFirstCompleted && finalCompleteCount >= 9) {
        const firstCompRes = await client.query(
          `UPDATE kullanici_profilleri
           SET first_completed_at = NOW()
           WHERE blind_user_token = $1
             AND alias_code = $2
             AND first_completed_at IS NULL
           RETURNING first_completed_at`,
          [session.blindUserToken, session.aliasCode]
        );
        didClaimFirstCompletion = firstCompRes.rowCount > 0;
      }

      await writeAuditLog(client, session.blindUserToken, 'SPECIAL_CATEGORY_ANSWERS_SAVED', ipHash);
      await client.query('COMMIT');

      // Yalnızca COMMIT başarılı olduysa ve üye ömründe ilk kez 9/9 tamamladıysa uyumlu bekleyenlere haber ver
      if (didClaimFirstCompletion) {
        void notifyWaitingCompatibleUsersAsync(session.blindUserToken, session.aliasCode);
      }

      return sendJson(res, 200, { ok: true, savedCount });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      logSafeRouteError('POST /api/answers', err);
      return sendJson(res, 500, { ok: false, error: 'Cevaplar kaydedilemedi.' });
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 8B. POST /api/match-notifications (Uygun Yeni Üye E-posta Bildirimi Tercihi)
  // =========================================================================
  if (method === 'POST' && path === '/api/match-notifications') {
    const authRes = await getVerifiedSession(req);
    if (authRes.status === 'db_error') {
      return sendJson(res, 503, { ok: false, error: 'Sunucu geçici olarak meşgul. Lütfen tekrar deneyin.' });
    }
    const session = authRes.session;
    if (!session) {
      return sendJson(res, 401, { ok: false, error: 'Oturum geçersiz.' });
    }
    if (!assertExpectedSessionAlias(req, res, session)) {
      return;
    }

    if (!allowRate(sessionWriteRate, `match-notif:${session.aliasCode}`, 20, 15 * 60_000)) {
      return sendJson(res, 429, {
        ok: false,
        error: 'Bildirim tercihi çok sık değiştirildi. Lütfen kısa süre bekleyip tekrar deneyin.',
      });
    }

    if (typeof body.enabled !== 'boolean') {
      return sendJson(res, 400, { ok: false, error: 'Geçersiz bildirim tercihi.' });
    }

    const enabled = body.enabled;
    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE budevir_runtime');
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        session.blindUserToken,
      ]);

      const upRes = await client.query(
        `UPDATE kullanici_profilleri
         SET notify_on_match_email = $2,
             updated_at = NOW()
         WHERE blind_user_token = $1 AND alias_code = $3
         RETURNING notify_on_match_email`,
        [session.blindUserToken, enabled, session.aliasCode]
      );
      if (upRes.rowCount === 0) {
        await client.query('ROLLBACK').catch(() => {});
        return sendJson(res, 404, { ok: false, error: 'Hesap bulunamadı.' });
      }

      await writeAuditLog(
        client,
        session.blindUserToken,
        enabled ? 'MATCH_EMAIL_ALERT_ENABLED' : 'MATCH_EMAIL_ALERT_DISABLED',
        ipHash
      );
      await client.query('COMMIT');
      return sendJson(res, 200, {
        ok: true,
        notifyOnMatchEmail: Boolean(upRes.rows[0].notify_on_match_email),
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      logSafeRouteError('POST /api/match-notifications', err);
      return sendJson(res, 500, { ok: false, error: 'Bildirim tercihi güncellenemedi.' });
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 9. POST /api/match-action (Çift Yönlü Kilitli, Yarış Korumalı, Engel İptalli)
  // =========================================================================
  if (method === 'POST' && path === '/api/match-action') {
    const authRes = await getVerifiedSession(req);
    if (authRes.status === 'db_error') {
      return sendJson(res, 503, { ok: false, error: 'Sunucu geçici olarak meşgul. Lütfen tekrar deneyin.' });
    }
    const session = authRes.session;
    if (!session) {
      return sendJson(res, 401, { ok: false, error: 'Oturum gerekli.' });
    }
    if (!assertExpectedSessionAlias(req, res, session)) {
      return;
    }
    if (!allowRate(sessionMatchActionRate, session.aliasCode, 30, 10 * 60_000)) {
      return sendJson(res, 429, {
        ok: false,
        error: 'Çok hızlı eşleşme işlemi yapıldı. Lütfen birkaç dakika bekleyin.',
      });
    }

    const targetAlias = cleanSafeText(body.targetAliasCode, 32);
    const actionStatus = String(body.action || '');

    if (
      !/^UYE-[A-F0-9]{6,16}$/.test(targetAlias) ||
      targetAlias === session.aliasCode ||
      !['interested', 'passed', 'blocked', 'withdraw'].includes(actionStatus)
    ) {
      return sendJson(res, 400, { ok: false, error: 'Geçersiz eşleşme işlemi.' });
    }

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE budevir_runtime');
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        session.blindUserToken,
      ]);
      await client.query(`SELECT set_config('app.current_alias_code', $1, true)`, [
        session.aliasCode,
      ]);
      await client.query(`SELECT set_config('app.server_query_scope', 'match_engine_read', true)`);

      // Çift bazlı işlem kilidi: eşzamanlı engel/onay yarışlarını ve deadlock'u kesin olarak önler
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtextextended(LEAST($1::text, $2::text) || '|' || GREATEST($1::text, $2::text), 0::bigint))`,
        [session.aliasCode, targetAlias]
      );

      const selfRes = await client.query(
        `SELECT gender, looking_for, city, hometown, interests
         FROM kullanici_profilleri WHERE blind_user_token = $1 LIMIT 1`,
        [session.blindUserToken]
      );
      const targetProfileRes = await client.query(
        `SELECT blind_user_token, first_name, gender, looking_for, city, hometown, interests,
                preferred_contact_platform, encrypted_phone_number,
                encrypted_instagram, encrypted_email
         FROM kullanici_profilleri WHERE alias_code = $1 LIMIT 1`,
        [targetAlias]
      );
      if (selfRes.rows.length === 0 || targetProfileRes.rows.length === 0) {
        await client.query('ROLLBACK').catch(() => {});
        return sendJson(res, 404, { ok: false, error: 'Hedef profil bulunamadı.' });
      }

      // İki yönlü ilişki satırlarını işlem kilidi altında FOR UPDATE ile deterministik sırayla oku
      const pairRowsRes = await client.query(
        `SELECT sender_alias, receiver_alias, action_status, mutual_contact_unlocked
         FROM eslesme_ve_iletisim_onaylari
         WHERE (sender_alias = $1 AND receiver_alias = $2)
            OR (sender_alias = $2 AND receiver_alias = $1)
         ORDER BY sender_alias ASC, receiver_alias ASC
         FOR UPDATE`,
        [session.aliasCode, targetAlias]
      );
      const outgoingRow =
        pairRowsRes.rows.find(
          (r) => r.sender_alias === session.aliasCode && r.receiver_alias === targetAlias
        ) || null;
      const incomingRow =
        pairRowsRes.rows.find(
          (r) => r.sender_alias === targetAlias && r.receiver_alias === session.aliasCode
        ) || null;

      // Engelleme işlemi cinsiyet veya 9 soru şartına takılmadan her zaman çalışır
      if (actionStatus === 'blocked') {
        await client.query(
          `INSERT INTO eslesme_ve_iletisim_onaylari (
            sender_alias, receiver_alias, action_status, compatibility_score, mutual_contact_unlocked, unlocked_at
          ) VALUES ($1, $2, 'blocked', 0, FALSE, NULL)
          ON CONFLICT (sender_alias, receiver_alias) DO UPDATE SET
            action_status = 'blocked',
            mutual_contact_unlocked = FALSE,
            unlocked_at = NULL`,
          [session.aliasCode, targetAlias]
        );
        await client.query(
          `UPDATE eslesme_ve_iletisim_onaylari
           SET mutual_contact_unlocked = FALSE, unlocked_at = NULL
           WHERE (sender_alias = $1 AND receiver_alias = $2)
              OR (sender_alias = $2 AND receiver_alias = $1)`,
          [session.aliasCode, targetAlias]
        );
        await writeAuditLog(client, session.blindUserToken, 'MATCH_USER_BLOCKED', ipHash);
        await client.query('COMMIT');
        return sendJson(res, 200, { ok: true, status: 'blocked' });
      }

      // Bekleyen tek taraflı tanışma isteğini atomik olarak geri çek (karşılıklı açılmış eşleşmeyi asla silmez)
      if (actionStatus === 'withdraw') {
        if (outgoingRow?.mutual_contact_unlocked === true || incomingRow?.mutual_contact_unlocked === true) {
          await client.query('ROLLBACK').catch(() => {});
          return sendJson(res, 409, {
            ok: false,
            code: 'already_mutual',
            status: 'mutual_unlocked',
            error: 'Bu sırada karşılıklı eşleştiniz; istek geri çekilemez.',
          });
        }
        const delRes = await client.query(
          `DELETE FROM eslesme_ve_iletisim_onaylari
           WHERE sender_alias = $1
             AND receiver_alias = $2
             AND action_status = 'interested'
             AND mutual_contact_unlocked = FALSE
           RETURNING sender_alias`,
          [session.aliasCode, targetAlias]
        );
        if (delRes.rowCount > 0) {
          await writeAuditLog(client, session.blindUserToken, 'MATCH_REQUEST_WITHDRAWN', ipHash);
        }
        await client.query('COMMIT');
        return sendJson(res, 200, { ok: true, status: 'withdrawn' });
      }

      if (
        targetProfileRes.rows[0].gender !== selfRes.rows[0].looking_for ||
        targetProfileRes.rows[0].looking_for !== selfRes.rows[0].gender
      ) {
        await client.query('ROLLBACK').catch(() => {});
        return sendJson(res, 404, { ok: false, error: 'Hedef profil bulunamadı.' });
      }

      if (incomingRow?.action_status === 'blocked' && actionStatus === 'interested') {
        await client.query('ROLLBACK').catch(() => {});
        return sendJson(res, 403, { ok: false, error: 'Bu işlem şu an gerçekleştirilemiyor.' });
      }

      // Mevcut bir engelleme kaydını yanlışlıkla 'passed' veya 'interested' ile düşürme
      if (outgoingRow?.action_status === 'blocked') {
        await client.query('ROLLBACK').catch(() => {});
        return sendJson(res, 403, { ok: false, error: 'Bu işlem şu an gerçekleştirilemiyor.' });
      }

      // Önceden 'passed' işaretlenen bir adaya bayat/tekrarlı 'interested' isteğiyle geri dönülüp iletişim açılamaz
      if (outgoingRow?.action_status === 'passed' && actionStatus === 'interested') {
        await client.query('ROLLBACK').catch(() => {});
        return sendJson(res, 409, {
          ok: false,
          code: 'already_passed',
          status: 'passed',
          error: 'Daha önce geçtiğin bir aday için bu işlem yapılamaz.',
        });
      }

      // Karşı taraf zaten 'passed' işaretlediyse cevap/kırmızı-çizgi kontrolünden önce
      // ret oracle'ı oluşturmadan ve yeni satır yazmadan sessiz 'requested' dön
      if (actionStatus === 'interested' && incomingRow?.action_status === 'passed') {
        await client.query('COMMIT');
        return sendJson(res, 200, { ok: true, status: 'requested' });
      }

      const selfAnsRes = await client.query(
        `SELECT question_id, selected_option_id, follow_up_answers, excluded_red_ids, encrypted_payload
         FROM kullanici_cevaplari WHERE blind_user_token = $1`,
        [session.blindUserToken]
      );
      const targetAnsRes = await client.query(
        `SELECT question_id, selected_option_id, follow_up_answers, excluded_red_ids, encrypted_payload
         FROM kullanici_cevaplari WHERE blind_user_token = $1`,
        [targetProfileRes.rows[0].blind_user_token]
      );

      const decodedSelfAnswers = selfAnsRes.rows
        .map(decodeStoredAnswerRow)
        .filter(isActiveValidAnswer);
      const decodedTargetAnswers = targetAnsRes.rows
        .map(decodeStoredAnswerRow)
        .filter(isActiveValidAnswer);

      if (decodedSelfAnswers.length < 9 || decodedTargetAnswers.length < 9) {
        await client.query('ROLLBACK').catch(() => {});
        return sendJson(res, 403, {
          ok: false,
          error: 'Eşleşme işlemi için 9 sorunun tamamlanmış olması gerekir.',
        });
      }

      if (
        actionStatus === 'interested' &&
        isMutuallyBlockedByRedFilter(decodedSelfAnswers, decodedTargetAnswers)
      ) {
        await client.query('ROLLBACK').catch(() => {});
        // Gizlilik oracle'ını kapatmak için engel ve kırmızı çizgi reddinde tek ortak mesaj dönülür
        return sendJson(res, 403, { ok: false, error: 'Bu işlem şu an gerçekleştirilemiyor.' });
      }

      const serverScore = scoreLiveCandidateServerSide(
        selfRes.rows[0],
        decodedSelfAnswers,
        targetProfileRes.rows[0],
        decodedTargetAnswers
      ).overallScore;

      await client.query(
        `INSERT INTO eslesme_ve_iletisim_onaylari (
          sender_alias, receiver_alias, action_status, compatibility_score, mutual_contact_unlocked, unlocked_at
        ) VALUES ($1, $2, $3, $4, FALSE, NULL)
        ON CONFLICT (sender_alias, receiver_alias) DO UPDATE SET
          action_status = EXCLUDED.action_status,
          compatibility_score = EXCLUDED.compatibility_score,
          mutual_contact_unlocked = CASE
            WHEN EXCLUDED.action_status IN ('blocked', 'passed') THEN FALSE
            ELSE eslesme_ve_iletisim_onaylari.mutual_contact_unlocked
          END,
          unlocked_at = CASE
            WHEN EXCLUDED.action_status IN ('blocked', 'passed') THEN NULL
            ELSE eslesme_ve_iletisim_onaylari.unlocked_at
          END`,
        [session.aliasCode, targetAlias, actionStatus, serverScore]
      );

      // Geçme (passed) halinde önceden açılmış karşılıklı iletişim kilidini iki yönde iptal et;
      // karşı tarafın geçmiş 'interested' satırı korunur ve iki yönlü GET filtresi her iki tarafta adayı gizler.
      if (actionStatus === 'passed') {
        await client.query(
          `UPDATE eslesme_ve_iletisim_onaylari
           SET mutual_contact_unlocked = FALSE, unlocked_at = NULL
           WHERE (sender_alias = $1 AND receiver_alias = $2)
              OR (sender_alias = $2 AND receiver_alias = $1)`,
          [session.aliasCode, targetAlias]
        );
      }

      let resultStatus = actionStatus === 'interested' ? 'requested' : actionStatus;
      let unlockedContact = null;
      let preferNotToSayTopics = null;

      if (actionStatus === 'interested' && incomingRow?.action_status === 'interested') {
        const unlockRes = await client.query(
          `UPDATE eslesme_ve_iletisim_onaylari
           SET mutual_contact_unlocked = TRUE, unlocked_at = COALESCE(unlocked_at, NOW())
           WHERE action_status = 'interested'
             AND ((sender_alias = $1 AND receiver_alias = $2)
               OR (sender_alias = $2 AND receiver_alias = $1))
           RETURNING sender_alias`,
          [session.aliasCode, targetAlias]
        );

        if (unlockRes.rowCount !== 2) {
          await client.query('ROLLBACK').catch(() => {});
          return sendJson(res, 500, { ok: false, error: 'Karşılıklı eşleşme doğrulanamadı.' });
        }

        unlockedContact = decryptChosenContact(targetProfileRes.rows[0]);
        preferNotToSayTopics = extractPreferNotToSayTopics(decodedTargetAnswers);

        resultStatus = 'mutual_unlocked';
        await writeAuditLog(client, session.blindUserToken, 'MUTUAL_MATCH_UNLOCKED', ipHash);
      }

      await client.query('COMMIT');
      return sendJson(res, 200, {
        ok: true,
        status: resultStatus,
        ...(unlockedContact ? { unlockedContact } : {}),
        ...(preferNotToSayTopics !== null ? { preferNotToSayTopics } : {}),
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      logSafeRouteError('POST /api/match-action', err);
      return sendJson(res, 500, { ok: false, error: 'Eşleşme işlemi kaydedilemedi.' });
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 10. DELETE /api/account (TCK m.138 — Kalıcı Veri İmhası + Tüm Cihazlarda Oturum İptali)
  // =========================================================================
  if (method === 'DELETE' && path === '/api/account') {
    const authRes = await getVerifiedSession(req);
    if (authRes.status === 'db_error') {
      return sendJson(res, 503, { ok: false, error: 'Sunucu geçici olarak meşgul. Lütfen tekrar deneyin.' });
    }
    const session = authRes.session;
    if (!session) {
      return sendJson(res, 401, { ok: false, error: 'Geçersiz oturum.' });
    }
    if (!assertExpectedSessionAlias(req, res, session)) {
      return;
    }

    const client = await dbPool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE budevir_runtime');
      await client.query(`SELECT set_config('app.current_blind_user_token', $1, true)`, [
        session.blindUserToken,
      ]);
      await client.query(`SELECT set_config('app.current_alias_code', $1, true)`, [
        session.aliasCode,
      ]);

      const deleteRes = await client.query(
        `DELETE FROM kullanici_profilleri WHERE blind_user_token = $1 AND alias_code = $2`,
        [session.blindUserToken, session.aliasCode]
      );

      if (deleteRes.rowCount > 0) {
        await client.query(
          `INSERT INTO imha_denetim_kayitlari (destroyed_token_sha256, destruction_reason, client_ip_sha256)
           VALUES ($1, 'USER_REQUESTED_TCK_138_ERASURE', $2)`,
          [hmacSha256Hex('ERASED', session.blindUserToken), ipHash]
        );
      }

      // Kullanıcının TÜM cihazlardaki açık oturumlarını kalıcı olarak geçersiz kıl
      const revokeAllExp = Date.now() + SESSION_TTL_MS + 24 * 60 * 60_000;
      await blacklistToken(`jti:${session.jti}`, 'account_erased', revokeAllExp, client);
      await blacklistToken(`user:${session.blindUserToken}`, 'account_erased_all', revokeAllExp, client);

      await client.query('COMMIT');
      // Yerel RAM iptal önbelleğini YALNIZCA veritabanı COMMIT başarısından sonra güncelle
      cacheRevokedLocally(`jti:${session.jti}`, revokeAllExp);
      cacheRevokedLocally(`user:${session.blindUserToken}`, revokeAllExp);

      return sendJson(
        res,
        200,
        {
          ok: true,
          erased: true,
          erasedAt: new Date().toISOString(),
        },
        { 'Set-Cookie': buildClearSessionCookieHeader(req) }
      );
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      logSafeRouteError('DELETE /api/account', err);
      return sendJson(res, 500, { ok: false, error: 'Hesap imha işlemi başarısız oldu.' });
    } finally {
      client.release();
    }
  }

  return sendJson(res, 404, { ok: false, error: 'Uç nokta bulunamadı.' });
}

const server = http.createServer((req, res) => {
  handleApiRequest(req, res).catch(() => {
    if (!res.headersSent) {
      sendJson(res, 500, { ok: false, error: 'Sunucu isteği işleyemedi.' });
    }
  });
});

server.requestTimeout = 10_000;
server.headersTimeout = 5_000;
server.keepAliveTimeout = 5_000;
server.maxHeadersCount = 40;

function gracefulShutdown() {
  clearInterval(cleanupInterval);
  zeroizeDekCache();
  server.close(() => {
    void dbPool.end().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 5_000).unref();
}

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

ensureSchemaMigrations()
  .then(() => {
    server.listen(PORT, BIND_HOST, () => {
      const vaultMode = isRsa2048VaultActive()
        ? 'RSA-2048-OAEP-SHA256 + AES-256-GCM (BDR2)'
        : 'AES-256-GCM (RSA-2048 anahtarı bekleniyor)';
      console.log(
        `[BUDEVİR TR-API] ${SERVER_REGION} üzerinde http://${BIND_HOST}:${PORT} dinleniyor | Kasa: ${vaultMode}`
      );
    });
  })
  .catch((err) => {
    console.error('[BUDEVİR TR-API] Veritabanı göç hatası:', err.message);
    process.exit(1);
  });
