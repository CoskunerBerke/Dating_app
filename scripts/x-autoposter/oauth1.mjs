// =============================================================================
// BUDEVİR — RESMİ X API v2 (OAuth 1.0a HMAC-SHA1) İSTEMCİSİ
// Sıfır harici npm bağımlılığı: yalnızca Node.js yerleşik crypto + fetch kullanır.
// =============================================================================

import crypto from 'node:crypto';

export function encodeRFC3986(str) {
  return encodeURIComponent(String(str)).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

export function buildOAuth1Header({
  method,
  url,
  apiKey,
  apiSecret,
  accessToken,
  accessTokenSecret,
  timestamp = String(Math.floor(Date.now() / 1000)),
  nonce = crypto.randomBytes(16).toString('hex'),
}) {
  const parsedUrl = new URL(url);
  const baseUrl = `${parsedUrl.origin}${parsedUrl.pathname}`;

  const oauthParams = {
    oauth_consumer_key: apiKey,
    oauth_nonce: nonce,
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: timestamp,
    oauth_token: accessToken,
    oauth_version: '1.0',
  };

  // RFC 5849: Yalnızca query parametreleri + oauth_* parametreleri imzalanır (JSON gövde dahil edilmez)
  const sigPairs = [];
  for (const [k, v] of parsedUrl.searchParams.entries()) {
    sigPairs.push([encodeRFC3986(k), encodeRFC3986(v)]);
  }
  for (const [k, v] of Object.entries(oauthParams)) {
    sigPairs.push([encodeRFC3986(k), encodeRFC3986(v)]);
  }

  sigPairs.sort((a, b) => {
    if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
    return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0;
  });

  const paramString = sigPairs.map(([k, v]) => `${k}=${v}`).join('&');
  const baseString = [
    method.toUpperCase(),
    encodeRFC3986(baseUrl),
    encodeRFC3986(paramString),
  ].join('&');

  const signingKey = `${encodeRFC3986(apiSecret)}&${encodeRFC3986(accessTokenSecret)}`;
  const signature = crypto
    .createHmac('sha1', signingKey)
    .update(baseString)
    .digest('base64');

  const headerParams = {
    ...oauthParams,
    oauth_signature: signature,
  };

  const headerValue = Object.keys(headerParams)
    .sort()
    .map((k) => `${encodeRFC3986(k)}="${encodeRFC3986(headerParams[k])}"`)
    .join(', ');

  return `OAuth ${headerValue}`;
}

export async function postTweetV2({
  text,
  replyToTweetId = null,
  apiKey,
  apiSecret,
  accessToken,
  accessTokenSecret,
}) {
  const endpoint = 'https://api.x.com/2/tweets';
  const payload = replyToTweetId
    ? { text, reply: { in_reply_to_tweet_id: String(replyToTweetId) } }
    : { text };

  const authHeader = buildOAuth1Header({
    method: 'POST',
    url: endpoint,
    apiKey,
    apiSecret,
    accessToken,
    accessTokenSecret,
  });

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
      'User-Agent': 'BuDevirPublisher/1.0',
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
    throw new Error(`X API hatası (HTTP ${resp.status}): ${detail}`);
  }

  return {
    id: String(data.data.id),
    text: String(data.data.text || text),
  };
}
