-- =============================================================================
-- BUDEVİR (budevir.com) — TÜRKİYE YURT İÇİ SIFIR SIZINTI VERİTABANI ŞEMASI (POSTGRESQL 16+)
-- Fiziksel Konum Şartı: Türkiye Cumhuriyeti Sınırları İçi (İstanbul / Ankara TIER-III Veri Merkezi)
-- Uyumluluk: 6698 Sayılı KVKK Madde 6 (Özel Nitelikli Veri), Madde 9 (Yurt İçi Veri Yerleşikliği) & TCK 135-138
-- Güvenlik Mimarisi:
--   1. TLS 1.3 Aktarım + Sunucu AES-256-GCM / İsteğe Bağlı RSA-2048-OAEP Hibrit (BDR2) Sütun Şifreleme
--   2. Kör İndeks (HMAC-SHA256 blind_user_token) ile Kimlik Tablosu ve 9 Soru Cevap Tablosunun Fiziksel Ayrımı
--   3. PostgreSQL Row-Level Security (RLS) Zorunluluğu (FORCE ROW LEVEL SECURITY)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. KVKK AÇIK RIZA VE DENETİM KAYITLARI TABLOSU (Değiştirilemez Hukuki Kanıt Tablosu)
CREATE TABLE IF NOT EXISTS kvkk_acik_riza_kayitlari (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    consent_code VARCHAR(40) UNIQUE NOT NULL,           -- Örn: KVKK-TR-2026-849102
    blind_user_token VARCHAR(64) NOT NULL,              -- Örn: BLIND-TR-9F8A...
    general_illumination_accepted BOOLEAN NOT NULL DEFAULT TRUE,
    special_category_explicit_consent BOOLEAN NOT NULL DEFAULT TRUE,
    -- Legacy sütun: kayıt akışında PDF onayı toplanmadığından yeni kayıtlarda FALSE kaydedilir; geçmiş kayıtlar korunur
    zero_retention_pdf_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    tr_server_residency_accepted BOOLEAN NOT NULL DEFAULT TRUE,
    agreement_version VARCHAR(20) NOT NULL DEFAULT '2026.11-TR',
    client_ip_sha256 CHAR(64) NOT NULL,                 -- Ham IP yerine tek yönlü SHA-256 özet
    server_region VARCHAR(32) NOT NULL DEFAULT 'TR-ISTANBUL-DC1',
    approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_all_kvkk_consents_true CHECK (
        general_illumination_accepted = TRUE AND
        special_category_explicit_consent = TRUE AND
        tr_server_residency_accepted = TRUE
    )
);

-- 2. KULLANICI KİMLİK VE ŞİFRELİ İLETİŞİM KASASI TABLOSU
-- (Özel nitelikli 9 soru cevaplarından fiziksel ve kriptografik olarak ayrıştırılmış tablo)
CREATE TABLE IF NOT EXISTS kullanici_profilleri (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    alias_code VARCHAR(32) UNIQUE NOT NULL,             -- Örn: ADAY #TR-8941
    blind_user_token VARCHAR(64) UNIQUE NOT NULL,       -- HMAC-SHA256 Kör İndeks (Cevap tablosuyla tek bağ)
    phone_blind_hash VARCHAR(64) UNIQUE,                -- İsteğe bağlı WhatsApp/telefon kör özeti
    email_blind_hash VARCHAR(64) UNIQUE,                -- E-posta OTP ile tekrar giriş (Login) için tek yönlü HMAC özeti
    first_name VARCHAR(40) NOT NULL,                    -- Örn: Can, Zeynep (Aday kartında görünen ad)
    -- Soyisim, Telefon, E-posta, Doğum Tarihi ve Instagram AES-256-GCM / pgp_sym_encrypt ile şifreli saklanır
    encrypted_last_name BYTEA NOT NULL,
    encrypted_phone_number BYTEA NOT NULL,
    encrypted_email BYTEA NOT NULL,
    encrypted_birth_date BYTEA NOT NULL,
    encrypted_instagram BYTEA,
    client_aes_gcm_envelope JSONB,                      -- Tarayıcıda mühürlenen AES-256-GCM zarfı (iv + ciphertext)
    hometown VARCHAR(64) NOT NULL,                      -- Nereli olduğu (Memleket - 81 İl)
    city VARCHAR(64) NOT NULL,                          -- Yaşadığı Şehir (81 İl)
    gender VARCHAR(10) NOT NULL CHECK (gender IN ('erkek', 'kadin')),
    looking_for VARCHAR(10) NOT NULL CHECK (looking_for IN ('erkek', 'kadin')),
    age SMALLINT NOT NULL CHECK (age >= 18 AND age <= 99),
    height_cm SMALLINT NOT NULL CHECK (height_cm >= 140 AND height_cm <= 230),
    body_type VARCHAR(40) NOT NULL DEFAULT 'Orta yapılı',
    character_traits TEXT[] NOT NULL DEFAULT '{}',
    interests TEXT[] NOT NULL DEFAULT '{}',
    bio VARCHAR(260) NOT NULL DEFAULT '',
    preferred_contact_platform VARCHAR(16) NOT NULL CHECK (
        preferred_contact_platform IN ('whatsapp', 'instagram', 'email', 'both')
    ),
    contact_preference_confirmed BOOLEAN NOT NULL DEFAULT TRUE,
    -- Doğrulama Kanıtı (E-posta OTP EMAIL-* önekiyle saklanır; geriye dönük uyumluluk için legacy sms_verified kısıtı korunur, kamera/biyometrik veri toplanmaz)
    sms_verified BOOLEAN NOT NULL DEFAULT TRUE,
    sms_verification_id VARCHAR(32) NOT NULL,
    notify_on_match_email BOOLEAN NOT NULL DEFAULT FALSE,
    last_match_notify_at TIMESTAMPTZ,
    first_completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_mandatory_sms_verification CHECK (sms_verified = TRUE)
);

-- 3. ÖZEL NİTELİKLİ 9 SORU CEVAPLARI VE KIRMIZI KUTUCUK FİLTRELERİ TABLOSU
-- (İsim, Soyisim, Telefon veya E-posta İÇERMEZ; yalnızca blind_user_token ile eşleşir)
CREATE TABLE IF NOT EXISTS kullanici_cevaplari (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    blind_user_token VARCHAR(64) NOT NULL REFERENCES kullanici_profilleri(blind_user_token) ON DELETE CASCADE,
    question_id VARCHAR(64) NOT NULL,
    selected_option_id VARCHAR(64) NOT NULL,
    custom_text VARCHAR(160),
    follow_up_answers JSONB NOT NULL DEFAULT '{}'::jsonb,
    excluded_red_ids TEXT[] NOT NULL DEFAULT '{}',
    encrypted_payload BYTEA,                            -- AES-256-GCM şifreli tüm 9 soru/alt-soru/kırmızı-çizgi paketi
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (blind_user_token, question_id)
);

-- 4. e-DEVLET ADLİ SİCİL BELGESİ YÜKLEME VE DOĞRULAMA TABLOSU
-- (T.C. Kimlik No ve PDF dosyası ASLA saklanmaz; profilde "Yüklendi" veya "Yüklenmedi" durumu tutulur)
CREATE TABLE IF NOT EXISTS adli_sicil_dogrulamalari (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    blind_user_token VARCHAR(64) UNIQUE NOT NULL REFERENCES kullanici_profilleri(blind_user_token) ON DELETE CASCADE,
    uploaded BOOLEAN NOT NULL DEFAULT FALSE,            -- TRUE: "Adli Sicil Belgesi: Yüklendi", FALSE: "Adli Sicil Belgesi: Yüklenmedi"
    verification_status VARCHAR(24) NOT NULL CHECK (
        verification_status IN ('unverified', 'not_uploaded', 'clean', 'has_record', 'invalid_document')
    ),
    barcode_masked VARCHAR(32),                         -- Örn: ADB02889****
    document_hash_sha256 CHAR(64),
    adli_sicil_kaydi_yoktur BOOLEAN NOT NULL DEFAULT FALSE,
    arsiv_kaydi_yoktur BOOLEAN NOT NULL DEFAULT FALSE,
    has_active_or_archive_record BOOLEAN NOT NULL DEFAULT FALSE,
    profile_auto_stamp TEXT NOT NULL DEFAULT 'Adli Sicil Belgesi: Yüklenmedi',
    extracted_record_details TEXT,
    raw_pdf_purged BOOLEAN NOT NULL DEFAULT TRUE,
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_zero_pdf_retention CHECK (raw_pdf_purged = TRUE)
);

-- 5. KARŞILIKLI EŞLEŞME, ÜCRETLİ SİCİL DETAY GÖRÜNTÜLEME VE İLETİŞİM ONAYLARI TABLOSU
CREATE TABLE IF NOT EXISTS eslesme_ve_iletisim_onaylari (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sender_alias VARCHAR(32) NOT NULL REFERENCES kullanici_profilleri(alias_code) ON DELETE CASCADE,
    receiver_alias VARCHAR(32) NOT NULL REFERENCES kullanici_profilleri(alias_code) ON DELETE CASCADE,
    action_status VARCHAR(16) NOT NULL DEFAULT 'interested' CHECK (action_status IN ('interested', 'passed', 'blocked')),
    compatibility_score SMALLINT NOT NULL DEFAULT 0 CHECK (compatibility_score >= 0 AND compatibility_score <= 100),
    criminal_report_paid_unlocked BOOLEAN NOT NULL DEFAULT FALSE,
    sender_accepted_receiver_criminal_record BOOLEAN NOT NULL DEFAULT FALSE,
    receiver_accepted_sender_criminal_record BOOLEAN NOT NULL DEFAULT FALSE,
    mutual_contact_unlocked BOOLEAN NOT NULL DEFAULT FALSE,
    unlocked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (sender_alias, receiver_alias)
);

-- =============================================================================
-- 6. SATIR DÜZEYİNDE GÜVENLİK (ROW-LEVEL SECURITY / RLS) POLİTİKALARI
-- (Her kullanıcı yalnızca kendi oturum anahtarına ait satırı okuyabilir / güncelleyebilir)
-- =============================================================================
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
CREATE POLICY rls_profile_select ON kullanici_profilleri
    FOR SELECT
    USING (
        blind_user_token = current_setting('app.current_blind_user_token', true)
        OR current_setting('app.server_query_scope', true) IN ('login_lookup', 'match_engine_read')
    );

DROP POLICY IF EXISTS rls_profile_insert ON kullanici_profilleri;
CREATE POLICY rls_profile_insert ON kullanici_profilleri
    FOR INSERT
    WITH CHECK (blind_user_token = current_setting('app.current_blind_user_token', true));

DROP POLICY IF EXISTS rls_profile_update ON kullanici_profilleri;
CREATE POLICY rls_profile_update ON kullanici_profilleri
    FOR UPDATE
    USING (blind_user_token = current_setting('app.current_blind_user_token', true))
    WITH CHECK (blind_user_token = current_setting('app.current_blind_user_token', true));

DROP POLICY IF EXISTS rls_profile_delete ON kullanici_profilleri;
CREATE POLICY rls_profile_delete ON kullanici_profilleri
    FOR DELETE
    USING (blind_user_token = current_setting('app.current_blind_user_token', true));

DROP POLICY IF EXISTS rls_own_answers_isolation ON kullanici_cevaplari;
DROP POLICY IF EXISTS rls_answers_select ON kullanici_cevaplari;
CREATE POLICY rls_answers_select ON kullanici_cevaplari
    FOR SELECT
    USING (
        blind_user_token = current_setting('app.current_blind_user_token', true)
        OR current_setting('app.server_query_scope', true) = 'match_engine_read'
    );

DROP POLICY IF EXISTS rls_answers_insert ON kullanici_cevaplari;
CREATE POLICY rls_answers_insert ON kullanici_cevaplari
    FOR INSERT
    WITH CHECK (blind_user_token = current_setting('app.current_blind_user_token', true));

DROP POLICY IF EXISTS rls_answers_update ON kullanici_cevaplari;
CREATE POLICY rls_answers_update ON kullanici_cevaplari
    FOR UPDATE
    USING (blind_user_token = current_setting('app.current_blind_user_token', true))
    WITH CHECK (blind_user_token = current_setting('app.current_blind_user_token', true));

DROP POLICY IF EXISTS rls_answers_delete ON kullanici_cevaplari;
CREATE POLICY rls_answers_delete ON kullanici_cevaplari
    FOR DELETE
    USING (blind_user_token = current_setting('app.current_blind_user_token', true));

DROP POLICY IF EXISTS rls_own_criminal_record_isolation ON adli_sicil_dogrulamalari;
CREATE POLICY rls_own_criminal_record_isolation ON adli_sicil_dogrulamalari
    FOR ALL
    USING (blind_user_token = current_setting('app.current_blind_user_token', true))
    WITH CHECK (blind_user_token = current_setting('app.current_blind_user_token', true));

DROP POLICY IF EXISTS rls_own_kvkk_consent_isolation ON kvkk_acik_riza_kayitlari;
CREATE POLICY rls_own_kvkk_consent_isolation ON kvkk_acik_riza_kayitlari
    FOR ALL
    USING (blind_user_token = current_setting('app.current_blind_user_token', true))
    WITH CHECK (blind_user_token = current_setting('app.current_blind_user_token', true));

DROP POLICY IF EXISTS rls_matches_isolation ON eslesme_ve_iletisim_onaylari;
DROP POLICY IF EXISTS rls_matches_select ON eslesme_ve_iletisim_onaylari;
CREATE POLICY rls_matches_select ON eslesme_ve_iletisim_onaylari
    FOR SELECT
    USING (
        sender_alias = current_setting('app.current_alias_code', true)
        OR receiver_alias = current_setting('app.current_alias_code', true)
        OR current_setting('app.server_query_scope', true) = 'match_engine_read'
    );

DROP POLICY IF EXISTS rls_matches_insert ON eslesme_ve_iletisim_onaylari;
CREATE POLICY rls_matches_insert ON eslesme_ve_iletisim_onaylari
    FOR INSERT
    WITH CHECK (sender_alias = current_setting('app.current_alias_code', true));

DROP POLICY IF EXISTS rls_matches_update ON eslesme_ve_iletisim_onaylari;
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

DROP POLICY IF EXISTS rls_matches_delete ON eslesme_ve_iletisim_onaylari;
CREATE POLICY rls_matches_delete ON eslesme_ve_iletisim_onaylari
    FOR DELETE
    USING (
        sender_alias = current_setting('app.current_alias_code', true)
        OR receiver_alias = current_setting('app.current_alias_code', true)
    );

-- =============================================================================
-- 7. KVKK 2018/10 DEĞİŞTİRİLEMEZ ERİŞİM LOGLARI & TCK m.138 İMHA KANIT TABLOLARI
-- =============================================================================
CREATE TABLE IF NOT EXISTS erisim_denetim_loglari (
    id BIGSERIAL PRIMARY KEY,
    blind_user_token VARCHAR(64) NOT NULL,
    action_type VARCHAR(64) NOT NULL,
    client_ip_sha256 CHAR(64) NOT NULL,
    server_region VARCHAR(32) NOT NULL DEFAULT 'TR-ISTANBUL-DC1',
    logged_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS imha_denetim_kayitlari (
    id BIGSERIAL PRIMARY KEY,
    destroyed_token_sha256 CHAR(64) NOT NULL,
    destruction_reason VARCHAR(64) NOT NULL DEFAULT 'USER_REQUESTED_TCK_138_ERASURE',
    client_ip_sha256 CHAR(64) NOT NULL,
    destroyed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Log, Açık Rıza ve İmha Kanıt Tablolarında UPDATE / DELETE / TRUNCATE Engeli (Append-Only)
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

-- 8. KALICI OTURUM İPTALİ & TEK KULLANIMLIK OTP KANITI (ANTI-REPLAY) TABLOSU
CREATE TABLE IF NOT EXISTS guvenlik_iptal_kayitlari (
    token_key VARCHAR(96) PRIMARY KEY,
    token_type VARCHAR(24) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_guvenlik_iptal_exp ON guvenlik_iptal_kayitlari (expires_at);

-- 8B. KALICI SAATLİK E-POSTA BİLDİRİM KOTASI TABLOSU (Restart'larda Sıfırlanmaz)
CREATE TABLE IF NOT EXISTS bildirim_kota_sayaclari (
    bucket_key VARCHAR(32) PRIMARY KEY,
    sent_count INTEGER NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bildirim_kota_exp ON bildirim_kota_sayaclari (expires_at);

-- 9. PERFORMANS & ANTI-FULL-SCAN İNDEKSLERİ
CREATE INDEX IF NOT EXISTS idx_kullanici_gender_looking_created
    ON kullanici_profilleri (gender, looking_for, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_eslesme_receiver_sender
    ON eslesme_ve_iletisim_onaylari (receiver_alias, sender_alias);
CREATE INDEX IF NOT EXISTS idx_erisim_log_token_date
    ON erisim_denetim_loglari (blind_user_token, logged_at DESC);
CREATE INDEX IF NOT EXISTS idx_kvkk_consent_token
    ON kvkk_acik_riza_kayitlari (blind_user_token);

-- 10. GERÇEK RLS İZOLASYONU İÇİN SÜPER KULLANICI OLMAYAN ÇALIŞMA ROLÜ (Yedek geri yükleme uyumlu)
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
