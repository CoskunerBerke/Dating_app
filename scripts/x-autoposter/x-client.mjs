// =============================================================================
// BUDEVİR — BİRLEŞİK X API v2 GÖNDERİCİ (OAUTH 2.0 ÖNCELİKLİ + OAUTH 1.0a YEDEK)
// =============================================================================

import { postTweetV2 as postTweetV2OAuth1 } from './oauth1.mjs';
import { hasOAuth2Configured, postTweetV2OAuth2 } from './oauth2.mjs';
import { getXCredentials, readState } from './state-store.mjs';

export function getActiveXAuthMode() {
  if (hasOAuth2Configured()) {
    const tokens = readState().oauth2Tokens;
    return tokens?.accessToken ? 'oauth2_ready' : 'oauth2_needs_auth';
  }
  const has1 = Boolean(
    (process.env.X_API_KEY || '').trim() &&
      (process.env.X_API_SECRET || '').trim() &&
      (process.env.X_ACCESS_TOKEN || '').trim() &&
      (process.env.X_ACCESS_TOKEN_SECRET || '').trim()
  );
  return has1 ? 'oauth1_ready' : 'unconfigured';
}

export async function publishTweetUnified({ text, replyToTweetId = null }) {
  if (hasOAuth2Configured()) {
    return postTweetV2OAuth2({ text, replyToTweetId });
  }
  const creds = getXCredentials();
  return postTweetV2OAuth1({ text, replyToTweetId, ...creds });
}
