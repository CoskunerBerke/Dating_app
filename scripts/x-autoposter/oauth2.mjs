// =============================================================================
// BUDEVİR — RESMİ X API v2 OAUTH 2.0 (PKCE + OTOMATİK REFRESH TOKEN ROTASYONU)
// 1 Aralık 2026 sonrası tüm X Developer uygulamaları için resmi kimlik doğrulama.
// Sıfır harici npm bağımlılığı (saf Node.js crypto + fetch).
// =============================================================================

import crypto from 'node:crypto';
import { mutateStateLocked, readState } from './state-store.mjs';

const X_AUTHORIZE_URL = 'https://x.com/i/oauth2/authorize';
const X_TOKEN_URL = 'https://api.x.com/2/oauth2/token';
const X_SCOPES = 'tweet.read tweet.write users.read offline.access';

export function getOAuth2ClientConfig() {
  const clientId = (process.env.X_OAUTH2_CLIENT_ID || '').trim();
  const clientSecret = (process.env.X_OAUTH2_CLIENT_SECRET || '').trim();
  const redirectUri = (process.env.X_OAUTH2_REDIRECT_URI || 'https://budevir.com').trim();
  return { clientId, clientSecret, redirectUri };
}

export function hasOAuth2Configured() {
  const { clientId } = getOAuth2ClientConfig();
  return Boolean(clientId);
}

export function createPkceChallenge() {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');
  const state = crypto.randomBytes(16).toString('hex');
  return { codeVerifier, codeChallenge, state };
}

export function buildAuthorizeUrl({ clientId, redirectUri, state, codeChallenge }) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: X_SCOPES,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });
  return `${X_AUTHORIZE_URL}?${params.toString()}`;
}

function buildTokenHeaders(clientId, clientSecret) {
  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
    'User-Agent': 'BuDevirPublisher/2.0',
  };
  if (clientSecret) {
    const basic = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');
    headers.Authorization = `Basic ${basic}`;
  }
  return headers;
}

export async function exchangeCodeForTokens({
  code,
  codeVerifier,
  clientId,
  clientSecret,
  redirectUri,
}) {
  const form = new URLSearchParams({
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  });
  if (!clientSecret) {
    form.set('client_id', clientId);
  }

  const resp = await fetch(X_TOKEN_URL, {
    method: 'POST',
    headers: buildTokenHeaders(clientId, clientSecret),
    body: form.toString(),
    signal: AbortSignal.timeout(15_000),
  });

  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.access_token) {
    const detail = data?.error_description || data?.error || `HTTP ${resp.status}`;
    throw new Error(`X OAuth 2.0 token alımı başarısız: ${detail}`);
  }

  const expiresInSec = Number(data.expires_in || 7200);
  return {
    accessToken: String(data.access_token),
    refreshToken: data.refresh_token ? String(data.refresh_token) : '',
    scope: String(data.scope || X_SCOPES),
    expiresAt: Date.now() + Math.max(300, expiresInSec - 120) * 1000,
    updatedAt: new Date().toISOString(),
  };
}

export async function refreshOAuth2Tokens({ refreshToken, clientId, clientSecret }) {
  const form = new URLSearchParams({
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  if (!clientSecret) {
    form.set('client_id', clientId);
  }

  const resp = await fetch(X_TOKEN_URL, {
    method: 'POST',
    headers: buildTokenHeaders(clientId, clientSecret),
    body: form.toString(),
    signal: AbortSignal.timeout(15_000),
  });

  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.access_token) {
    const detail = data?.error_description || data?.error || `HTTP ${resp.status}`;
    throw new Error(`X OAuth 2.0 token yenileme başarısız: ${detail}`);
  }

  const expiresInSec = Number(data.expires_in || 7200);
  return {
    accessToken: String(data.access_token),
    refreshToken: data.refresh_token ? String(data.refresh_token) : refreshToken,
    scope: String(data.scope || X_SCOPES),
    expiresAt: Date.now() + Math.max(300, expiresInSec - 120) * 1000,
    updatedAt: new Date().toISOString(),
  };
}

export async function getValidOAuth2AccessToken() {
  const { clientId, clientSecret } = getOAuth2ClientConfig();
  if (!clientId) {
    throw new Error('X_OAUTH2_CLIENT_ID tanımlı değil (/etc/budevir-x.env).');
  }

  const state = readState();
  const tokens = state.oauth2Tokens;
  if (!tokens?.accessToken) {
    throw new Error(
      'X OAuth 2.0 bağlantısı henüz tamamlanmadı. Önce x-oauth2-auth.mjs --start ile X hesabını tek seferlik bağlayın.'
    );
  }

  // Süre bitimine 5 dakikadan fazla varsa mevcut access token'ı doğrudan kullan
  if (Number(tokens.expiresAt || 0) > Date.now() + 5 * 60_000) {
    return tokens.accessToken;
  }

  if (!tokens.refreshToken) {
    throw new Error(
      'X OAuth 2.0 access token süresi doldu ve refresh_token yok. x-oauth2-auth.mjs --start ile yeniden bağlayın.'
    );
  }

  const refreshed = await refreshOAuth2Tokens({
    refreshToken: tokens.refreshToken,
    clientId,
    clientSecret,
  });

  mutateStateLocked((s) => {
    s.oauth2Tokens = refreshed;
  });

  return refreshed.accessToken;
}

export async function postTweetV2OAuth2({ text, replyToTweetId = null }) {
  const accessToken = await getValidOAuth2AccessToken();
  const endpoint = 'https://api.x.com/2/tweets';
  const payload = replyToTweetId
    ? { text, reply: { in_reply_to_tweet_id: String(replyToTweetId) } }
    : { text };

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      'User-Agent': 'BuDevirPublisher/2.0',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  });

  const rawText = await resp.text();
  let data = null;
  try {
    data = JSON.parse(rawText);
  } catch {
    data = null;
  }

  if (!resp.ok || !data?.data?.id) {
    const detail =
      data?.detail || data?.title || data?.errors?.[0]?.message || rawText.slice(0, 240);
    throw new Error(`X API v2 hatası (HTTP ${resp.status}): ${detail}`);
  }

  return {
    id: String(data.data.id),
    text: String(data.data.text || text),
  };
}
