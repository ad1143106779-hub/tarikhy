// Small helpers shared by the API. No dependencies: works on Node 22 and on
// Workers (Web Crypto, TextEncoder, btoa/atob are available in both).

export const nowISO = () => new Date().toISOString();

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  });
}

export const fail = (status, code, message) => json({ error: code, message }, status);

export function bytesToB64u(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64uToBytes(str) {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomToken(nbytes = 32) {
  const b = new Uint8Array(nbytes);
  crypto.getRandomValues(b);
  return bytesToB64u(b);
}

export function newId(prefix) {
  return `${prefix}_${randomToken(12)}`;
}

const enc = new TextEncoder();
export const utf8 = (s) => enc.encode(s);

export async function sha256Hex(str) {
  const d = await crypto.subtle.digest('SHA-256', utf8(str));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Constant-time comparison for short ASCII strings (hex, b64u).
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function parseCookies(req) {
  const header = req.headers.get('cookie') || '';
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k) continue;
    out[k] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function setCookie(name, value, opts = {}) {
  const bits = [`${name}=${encodeURIComponent(value)}`, 'Path=/'];
  if (opts.maxAge != null) bits.push(`Max-Age=${opts.maxAge}`);
  if (opts.httpOnly !== false) bits.push('HttpOnly');
  bits.push(`SameSite=${opts.sameSite || 'Lax'}`);
  if (opts.secure) bits.push('Secure');
  if (opts.expires) bits.push(`Expires=${new Date(opts.expires).toUTCString()}`);
  return bits.join('; ');
}

export function clientIp(req) {
  return (
    req.headers.get('cf-connecting-ip') ||
    (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    req.headers.get('x-real-ip') ||
    'local'
  );
}

export function isHttps(req) {
  const proto = req.headers.get('x-forwarded-proto');
  if (proto) return proto.split(',')[0].trim() === 'https';
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function str(v, max = 500) {
  if (v == null) return '';
  return String(v).trim().slice(0, max);
}

export function int(v, def = 0) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : def;
}

export function bool(v) {
  return v === true || v === 'true' || v === 1 || v === '1';
}

export async function readJson(req, limit = 1_000_000) {
  const text = await req.text();
  if (text.length > limit) throw new Error('body too large');
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('invalid json');
  }
}
