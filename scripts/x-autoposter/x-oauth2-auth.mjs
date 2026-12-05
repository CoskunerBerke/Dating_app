#!/usr/bin/env node
// =============================================================================
// BUDEVİR — TEK SEFERLİK X OAUTH 2.0 HESAP BAĞLAMA YARDIMCISI
// Kullanım:
//   1) node scripts/x-autoposter/x-oauth2-auth.mjs --start
//      (Ekrana çıkan X izin linkini tarayıcıda açıp "Authorize app" de)
//   2) node scripts/x-autoposter/x-oauth2-auth.mjs --finish "https://budevir.com/?state=...&code=..."
//      (Tarayıcı adres çubuğundaki yönlendirme linkini tırnak içinde yapıştır -> sonsuz refresh_token kaydedilir!)
// =============================================================================

import crypto from 'node:crypto';
import {
  loadEnvFileIfPresent,
  mutateStateLocked,
  readState,
} from './state-store.mjs';
import {
  buildAuthorizeUrl,
  createPkceChallenge,
  exchangeCodeForTokens,
  getOAuth2ClientConfig,
} from './oauth2.mjs';

loadEnvFileIfPresent();

async function main() {
  const args = process.argv.slice(2);
  const { clientId, clientSecret, redirectUri } = getOAuth2ClientConfig();

  if (!clientId) {
    throw new Error(
      'X_OAUTH2_CLIENT_ID eksik! Önce /etc/budevir-x.env dosyasına Client ID ve Client Secret ekleyin.'
    );
  }

  if (args.includes('--start')) {
    const pkce = createPkceChallenge();
    mutateStateLocked((s) => {
      s.oauth2Pending = {
        codeVerifier: pkce.codeVerifier,
        state: pkce.state,
        createdAt: new Date().toISOString(),
      };
    });

    const url = buildAuthorizeUrl({
      clientId,
      redirectUri,
      state: pkce.state,
      codeChallenge: pkce.codeChallenge,
    });

    console.log('\n1) Bu linki BuDevir X hesabının açık olduğu tarayıcıda aç ve "Authorize app" de:\n');
    console.log(url);
    console.log('\n2) Onayladıktan sonra tarayıcı seni https://budevir.com/?state=...&code=... adresine yönlendirecek.');
    console.log('   Adres çubuğundaki TAM linki kopyalayıp budevir-x kullanıcısıyla şu komutla yapıştır:\n');
    console.log('   sudo -u budevir-x node /var/www/mizan/scripts/x-autoposter/x-oauth2-auth.mjs --finish "YAPIŞTIRILAN_LINK"\n');
    return;
  }

  const finishIdx = args.indexOf('--finish');
  if (finishIdx !== -1) {
    const rawInput = String(args[finishIdx + 1] || '').trim();
    if (!rawInput) {
      throw new Error('--finish parametresinden sonra yönlendirme linkini (veya code değerini) yazın.');
    }

    const state = readState();
    const pending = state.oauth2Pending;
    if (!pending?.codeVerifier || !pending?.state) {
      throw new Error('Aktif OAuth 2.0 oturumu yok. Önce --start komutunu çalıştırın.');
    }

    const pendingAgeMs = Date.now() - Date.parse(String(pending.createdAt || ''));
    if (!Number.isFinite(pendingAgeMs) || pendingAgeMs < 0 || pendingAgeMs > 15 * 60_000) {
      mutateStateLocked((s) => {
        s.oauth2Pending = null;
      });
      throw new Error('OAuth 2.0 oturumu 15 dakika süresini aştığı için iptal edildi. Lütfen --start ile yeni link oluşturun.');
    }

    let code = rawInput;
    if (rawInput.startsWith('http://') || rawInput.startsWith('https://')) {
      const parsed = new URL(rawInput);
      const oauthErr = parsed.searchParams.get('error');
      if (oauthErr) {
        const errDesc = parsed.searchParams.get('error_description') || oauthErr;
        throw new Error(`X OAuth 2.0 yetkilendirmesi reddedildi: ${errDesc}`);
      }
      code = parsed.searchParams.get('code') || '';
      const returnedState = parsed.searchParams.get('state') || '';
      const expectedBuf = Buffer.from(String(pending.state), 'utf8');
      const actualBuf = Buffer.from(String(returnedState), 'utf8');
      if (
        expectedBuf.length === 0 ||
        expectedBuf.length !== actualBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, actualBuf)
      ) {
        throw new Error('OAuth state uyuşmuyor! Lütfen --start ile yeni link oluşturup tekrar deneyin.');
      }
    }

    if (!code) {
      throw new Error('Link içinde ?code=... parametresi bulunamadı.');
    }

    const tokens = await exchangeCodeForTokens({
      code,
      codeVerifier: pending.codeVerifier,
      clientId,
      clientSecret,
      redirectUri,
    });

    mutateStateLocked((s) => {
      s.oauth2Tokens = tokens;
      s.oauth2Pending = null;
    });

    console.log('\nTAMAM! X OAuth 2.0 bağlantısı kalıcı olarak kaydedildi!');
    console.log(`  Refresh Token : ${tokens.refreshToken ? 'Mevcut (7/24 otomatik yenilenir)' : 'YOK (offline.access izni gerekli)'}`);
    console.log(`  İzinler       : ${tokens.scope}`);
    return;
  }

  console.log('Kullanım (sunucuda state.json sahipliği için budevir-x kullanıcısıyla çalıştırın):');
  console.log('  sudo -u budevir-x node /var/www/mizan/scripts/x-autoposter/x-oauth2-auth.mjs --start');
  console.log('  sudo -u budevir-x node /var/www/mizan/scripts/x-autoposter/x-oauth2-auth.mjs --finish "https://budevir.com/?state=...&code=..."');
}

main().catch((err) => {
  console.error('[BUDEVİR X OAUTH2 HATA]', err.message);
  process.exit(1);
});
