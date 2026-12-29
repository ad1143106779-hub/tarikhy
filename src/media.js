import { utf8, safeEqual, bytesToB64u } from './util.js';

const enc = utf8;

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc(msg));
  return bytesToB64u(new Uint8Array(sig));
}

// Signed, expiring media URLs. The token covers the media id and the expiry,
// so a link cannot be edited or reused after it lapses.
export async function signMediaUrl(env, mediaId, ttlSeconds = 600) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = await hmac(env.SECRET, `media:${mediaId}:${exp}`);
  return { url: `/media/${encodeURIComponent(mediaId)}?exp=${exp}&sig=${sig}`, expiresAt: new Date(exp * 1000).toISOString(), ttl: ttlSeconds };
}

export async function verifyMediaSig(env, mediaId, exp, sig) {
  const expNum = Number.parseInt(exp, 10);
  if (!Number.isFinite(expNum)) return false;
  if (expNum * 1000 < Date.now()) return false;
  if (expNum * 1000 > Date.now() + 1000 * 60 * 60 * 24) return false;
  const expected = await hmac(env.SECRET, `media:${mediaId}:${expNum}`);
  return safeEqual(expected, String(sig || ''));
}
