import * as U from './util.js';

export const PASS_MARK = 60;
export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;

export function normalizeUsername(raw) {
  return U.str(raw, 64).toLowerCase();
}

export function bad(message, status = 400) {
  const e = new Error(message);
  e.userMessage = message;
  e.status = status;
  return e;
}

export async function audit(ctx, action, targetType, targetId, detail) {
  const { env, req, session } = ctx;
  await env.db.run(
    'INSERT INTO audit_log (ts, actor_id, actor_name, action, target_type, target_id, detail, ip, user_agent) VALUES (?,?,?,?,?,?,?,?,?)',
    [
      U.nowISO(),
      session ? session.user.id : null,
      session ? session.user.name : null,
      action,
      targetType || null,
      targetId || null,
      detail ? JSON.stringify(detail).slice(0, 4000) : null,
      U.clientIp(req),
      String(req.headers.get('user-agent') || '').slice(0, 200),
    ],
  );
}

export function withCookies(body, cookies, status = 200) {
  const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  for (const c of cookies) headers.append('set-cookie', c);
  return new Response(JSON.stringify(body), { status, headers });
}

export async function throttleCheck(env, key, limit, windowMinutes) {
  const row = await env.db.get('SELECT * FROM login_throttle WHERE key = ?', [key]);
  if (!row) return;
  if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
    throw bad('محاولات كتير، استنى شوية وجرب تاني', 429);
  }
  const first = new Date(row.first_failure_at).getTime();
  if (Date.now() - first > windowMinutes * 60000) {
    await env.db.run('DELETE FROM login_throttle WHERE key = ?', [key]);
    return;
  }
  if (row.failures >= limit) {
    const until = new Date(Date.now() + windowMinutes * 60000).toISOString();
    await env.db.run('UPDATE login_throttle SET locked_until = ? WHERE key = ?', [until, key]);
    throw bad('محاولات كتير، استنى شوية وجرب تاني', 429);
  }
}

export async function throttleFail(env, key) {
  const now = U.nowISO();
  const row = await env.db.get('SELECT * FROM login_throttle WHERE key = ?', [key]);
  if (!row) {
    await env.db.run('INSERT INTO login_throttle (key, failures, first_failure_at) VALUES (?,1,?)', [key, now]);
    return;
  }
  await env.db.run('UPDATE login_throttle SET failures = failures + 1 WHERE key = ?', [key]);
}
