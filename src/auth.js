import { nowISO, randomToken, sha256Hex, safeEqual, parseCookies, setCookie, clientIp, utf8, bytesToB64u, b64uToBytes } from './util.js';

const PBKDF2_ITERATIONS = 210000;
const SESSION_DAYS = 30;
const SESSION_COOKIE = 'tk_sid';
const CSRF_COOKIE = 'tk_csrf';

async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', utf8(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return new Uint8Array(bits);
}

// Format: pbkdf2-sha256$iterations$salt_b64u$hash_b64u
export async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${bytesToB64u(salt)}$${bytesToB64u(hash)}`;
}

export async function verifyPassword(password, stored) {
  try {
    const [scheme, iterStr, saltB64, hashB64] = String(stored).split('$');
    if (scheme !== 'pbkdf2-sha256') return false;
    const iterations = Number.parseInt(iterStr, 10);
    if (!Number.isFinite(iterations) || iterations < 10000) return false;
    const salt = b64uToBytes(saltB64);
    const expected = b64uToBytes(hashB64);
    const actual = await pbkdf2(password, salt, iterations);
    if (actual.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
    return diff === 0;
  } catch {
    return false;
  }
}

export function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < 8) return 'كلمة السر لازم 8 حروف على الأقل';
  if (password.length > 200) return 'كلمة السر طويلة زيادة';
  return null;
}

export async function createSession(env, userId, req) {
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400000);
  await env.db.run(
    'INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, ip, user_agent) VALUES (?,?,?,?,?,?,?)',
    [tokenHash, userId, now.toISOString(), now.toISOString(), expires.toISOString(), clientIp(req), String(req.headers.get('user-agent') || '').slice(0, 200)],
  );
  const csrf = randomToken(24);
  const secure = (await import('./util.js')).isHttps(req);
  const cookies = [
    setCookie(SESSION_COOKIE, token, { maxAge: SESSION_DAYS * 86400, httpOnly: true, secure, sameSite: 'Lax' }),
    setCookie(CSRF_COOKIE, csrf, { maxAge: SESSION_DAYS * 86400, httpOnly: false, secure, sameSite: 'Lax' }),
  ];
  return { token, csrf, cookies, expiresAt: expires.toISOString() };
}

export async function currentSession(env, req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token || token.length < 20) return null;
  const tokenHash = await sha256Hex(token);
  const row = await env.db.get(
    `SELECT s.token_hash, s.expires_at, s.revoked_at, u.id AS user_id, u.name, u.username, u.role, u.status, u.avatar
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`,
    [tokenHash],
  );
  if (!row) return null;
  if (row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  if (row.status !== 'active') return null;
  // Sliding last_seen, at most once a minute, keeps writes cheap.
  await env.db.run('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?', [nowISO(), tokenHash]);
  return {
    tokenHash,
    user: { id: row.user_id, name: row.name, username: row.username, role: row.role, avatar: row.avatar || null },
    csrf: cookies[CSRF_COOKIE] || '',
  };
}

export async function revokeCurrent(env, req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token) return;
  const tokenHash = await sha256Hex(token);
  await env.db.run('UPDATE sessions SET revoked_at = ? WHERE token_hash = ?', [nowISO(), tokenHash]);
}

export async function revokeAllForUser(env, userId) {
  await env.db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [nowISO(), userId]);
}

export function clearCookies(req) {
  const secure = (await_https(req));
  return [
    setCookie(SESSION_COOKIE, '', { maxAge: 0, httpOnly: true, secure }),
    setCookie(CSRF_COOKIE, '', { maxAge: 0, httpOnly: false, secure }),
  ];
}

function await_https(req) {
  const proto = req.headers.get('x-forwarded-proto');
  if (proto) return proto.split(',')[0].trim() === 'https';
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

// CSRF: the cookie is readable by our own JS, and every mutating request must
// echo it in X-CSRF-Token. Cross-site requests cannot read the cookie value.
export async function csrfValid(env, req, session) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const cookies = parseCookies(req);
  const fromCookie = cookies[CSRF_COOKIE] || '';
  const fromHeader = req.headers.get('x-csrf-token') || '';
  if (!fromCookie || !fromHeader) return false;
  if (!safeEqual(fromCookie, fromHeader)) return false;
  if (session && session.csrf && !safeEqual(fromCookie, session.csrf)) return false;
  const origin = req.headers.get('origin');
  if (origin) {
    const host = req.headers.get('host');
    try {
      if (new URL(origin).host !== host) return false;
    } catch {
      return false;
    }
  }
  return true;
}

export const COOKIE_NAMES = { SESSION_COOKIE, CSRF_COOKIE };
