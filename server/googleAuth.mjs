import crypto from 'node:crypto';

const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const VALID_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

let cachedKeys = new Map();
let cacheExpiresAt = 0;

function decodeBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

function parseJsonBase64Url(str) {
  return JSON.parse(decodeBase64Url(str).toString('utf8'));
}

async function fetchGoogleJwks(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedKeys.size > 0 && now < cacheExpiresAt) {
    return cachedKeys;
  }

  const res = await fetch(GOOGLE_CERTS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Google JWKS fetch failed (${res.status})`);
  }

  const data = await res.json();
  const nextKeys = new Map();
  for (const jwk of data.keys || []) {
    if (jwk.kid) {
      nextKeys.set(jwk.kid, jwk);
    }
  }
  if (nextKeys.size === 0) {
    throw new Error('Google JWKS returned no signing keys');
  }

  const cc = res.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
  cachedKeys = nextKeys;
  cacheExpiresAt = now + maxAgeSec * 1000;
  return cachedKeys;
}

export async function verifyGoogleIdToken(idToken, expectedClientId) {
  if (!expectedClientId) {
    throw new Error('Serverda GOOGLE_CLIENT_ID sozlanmagan');
  }
  if (typeof idToken !== 'string') {
    throw new Error('Google token yaroqsiz');
  }

  const parts = idToken.trim().split('.');
  if (parts.length !== 3) {
    throw new Error('Google JWT formati noto‘g‘ri');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header;
  let payload;
  try {
    header = parseJsonBase64Url(headerB64);
    payload = parseJsonBase64Url(payloadB64);
  } catch {
    throw new Error('Google tokenni o‘qib bo‘lmadi');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Google token algoritmi qo‘llab-quvvatlanmaydi');
  }

  let keys = await fetchGoogleJwks(false);
  let jwk = keys.get(header.kid);
  if (!jwk) {
    keys = await fetchGoogleJwks(true);
    jwk = keys.get(header.kid);
  }
  if (!jwk) {
    throw new Error('Google imzo kaliti topilmadi');
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = decodeBase64Url(sigB64);
  const verified = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);
  if (!verified) {
    throw new Error('Google token imzosi tasdiqlanmadi');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!VALID_ISSUERS.has(String(payload.iss || ''))) {
    throw new Error('Google token manbasi noto‘g‘ri');
  }
  if (String(payload.aud || '') !== expectedClientId) {
    throw new Error('Google Client ID mos kelmadi');
  }
  if (typeof payload.exp !== 'number' || payload.exp < nowSec - 30) {
    throw new Error('Google sessiyasi muddati tugagan. Qayta kiring.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Google foydalanuvchi identifikatori topilmadi');
  }
  if (payload.email && payload.email_verified === false) {
    throw new Error('Google elektron pochtasi tasdiqlanmagan');
  }

  const picture =
    typeof payload.picture === 'string' && payload.picture.startsWith('https://')
      ? payload.picture.slice(0, 512)
      : null;

  return {
    sub: payload.sub,
    email: typeof payload.email === 'string' ? payload.email.slice(0, 160) : null,
    name: typeof payload.given_name === 'string' && payload.given_name.trim()
      ? payload.given_name.trim()
      : typeof payload.name === 'string' && payload.name.trim()
        ? payload.name.trim()
        : 'PLAYER',
    picture,
  };
}
