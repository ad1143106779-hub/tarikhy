// Tarikhy v2 API. One fetch-style handler: runs on Node (adapters/node.js) and,
// unchanged, on any runtime that speaks Request/Response with a SQLite-shaped
// database (D1 included). Nothing in here trusts the client.

import * as U from './util.js';
import * as A from './auth.js';
import { signMediaUrl, verifyMediaSig } from './media.js';
import { handleAdmin } from './admin.js';
import { verifyTotp, generateSecret, otpauthUri } from './totp.js';
import { PASS_MARK, audit, bad, withCookies, throttleCheck, throttleFail, USERNAME_RE, normalizeUsername } from './helpers.js';

export async function handle(req, env) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = req.method.toUpperCase();

  if (path.startsWith('/media/')) return serveMedia(req, env, url, path);

  if (!path.startsWith('/api/')) return U.json({ error: 'not_found' }, 404);

  let session = await A.currentSession(env, req);

  // CSRF for every state-changing call. Login and signup are exempt only in the
  // sense that they also require the double-submit pair once a cookie exists.
  if (method !== 'GET' && method !== 'HEAD') {
    const ok = await A.csrfValid(env, req, session);
    const csrfExempt = path === '/api/auth/login' || path === '/api/auth/signup' || path === '/api/auth/reset' || path === '/api/auth/request-reset' || path === '/api/auth/admin-code' || path === '/api/setup';
    if (!ok && !csrfExempt) {
      return U.fail(403, 'csrf', 'الطلب مرفوض: رمز الحماية غير صحيح');
    }
  }

  const ctx = { req, env, url, session, method, path };

  try {
    // ---- public ----
    if (path === '/api/health' && method === 'GET') return U.json({ ok: true, time: U.nowISO() });
    if (path === '/api/auth/signup' && method === 'POST') return await signup(ctx);
    if (path === '/api/auth/login' && method === 'POST') return await login(ctx);
    if (path === '/api/auth/reset' && method === 'POST') return await resetWithCode(ctx);
    if (path === '/api/auth/request-reset' && method === 'POST') return await requestReset(ctx);
    if (path === '/api/auth/admin-code' && method === 'POST') return await adminCodeLogin(ctx);
    if (path === '/api/setup' && method === 'POST') return await setupOwner(ctx);
    if (path === '/api/public/info' && method === 'GET') return await publicInfo(ctx);
    if (path === '/api/alerts' && method === 'GET') return await alertsFeed(ctx);

    // ---- authenticated ----
    if (!session) return U.fail(401, 'auth', 'لازم تسجل دخول');

    // جلسة كود المسؤول: لوحة الإدارة وبس
    if (session.scope === 'admin') {
      const allowed = path.startsWith('/api/admin/') || path === '/api/me' || path === '/api/auth/logout';
      if (!allowed) return U.fail(403, 'admin_scope', 'الجلسة دي للوحة الإدارة بس');
    }

    if (path === '/api/me' && method === 'GET') return await me(ctx);
    if (path === '/api/me/profile' && method === 'POST') return await updateProfile(ctx);
    if (path === '/api/me/avatar' && method === 'POST') return await updateAvatar(ctx);
    if (path === '/api/me/avatar' && method === 'DELETE') return await clearAvatar(ctx);
    if (path === '/api/auth/logout' && method === 'POST') return await logout(ctx);
    if (path === '/api/auth/password' && method === 'POST') return await changePassword(ctx);

    if (path.startsWith('/api/admin/')) {
      if (!session) return U.fail(401, 'auth', 'لازم تسجل دخول');
      if (session.user.role !== 'owner') return U.fail(403, 'forbidden', 'مش مسموح');
      return await handleAdmin(ctx);
    }

    if (path === '/api/subjects' && method === 'GET') return await listSubjects(ctx);
    if (path === '/api/enroll' && method === 'POST') return await enroll(ctx);
    if (path === '/api/exams' && method === 'GET') return await listExams(ctx);
    if (path === '/api/my/results' && method === 'GET') return await myResults(ctx);
    if (path === '/api/library' && method === 'GET') return await library(ctx);
    if (path === '/api/media/link' && method === 'POST') return await mediaLink(ctx);

    let m;
    if ((m = path.match(/^\/api\/exams\/([\w-]+)$/)) && method === 'GET') return await examMeta(ctx, m[1]);
    if ((m = path.match(/^\/api\/exams\/([\w-]+)\/start$/)) && method === 'POST') return await startAttempt(ctx, m[1]);
    if ((m = path.match(/^\/api\/attempts\/([\w-]+)\/submit$/)) && method === 'POST') return await submitAttempt(ctx, m[1]);
    if ((m = path.match(/^\/api\/attempts\/([\w-]+)$/)) && method === 'GET') return await getAttempt(ctx, m[1]);

    return U.fail(404, 'not_found', 'المسار غير موجود');
  } catch (err) {
    if (err && err.userMessage) return U.fail(err.status || 400, 'bad_request', err.userMessage);
    console.error('unhandled', err && err.stack ? err.stack : err);
    return U.fail(500, 'server', 'حصل خطأ في السيرفر');
  }
}

// ---------------------------------------------------------------- auth

async function publicInfo(ctx) {
  const owner = await ctx.env.db.get("SELECT name FROM users WHERE role='owner' AND status='active' LIMIT 1");
  const counts = await ctx.env.db.get(
    `SELECT (SELECT CAST(COUNT(*) AS INTEGER) FROM subjects WHERE is_hidden=0) AS subjects,
            (SELECT CAST(COUNT(*) AS INTEGER) FROM exams WHERE is_hidden=0) AS exams,
            (SELECT CAST(COUNT(*) AS INTEGER) FROM questions) AS questions,
            (SELECT CAST(COUNT(*) AS INTEGER) FROM users WHERE role='student' AND status='active') AS students`,
  );
  return U.json({
    platform: 'منصة تاريخي',
    owner: owner ? owner.name : null,
    counts: counts || { subjects: 0, exams: 0, questions: 0, students: 0 },
    signupOpen: true,
  });
}

async function signup(ctx) {
  const { env, req } = ctx;
  const body = await U.readJson(req);
  const name = U.str(body.name, 80);
  const username = normalizeUsername(body.username);
  const password = body.password;
  const phone = U.str(body.phone, 30);

  if (name.length < 3) throw bad('اكتب اسمك كامل');
  if (!USERNAME_RE.test(username)) throw bad('اسم المستخدم لازم حروف إنجليزي أو أرقام، من 3 لـ 32');
  const pwProblem = A.passwordProblem(password);
  if (pwProblem) throw bad(pwProblem);

  await throttleCheck(env, `signup:${U.clientIp(req)}`, 8, 60);

  const exists = await env.db.get('SELECT id FROM users WHERE username = ?', [username]);
  if (exists) throw bad('اسم المستخدم محجوز، جرب غيره', 409);

  const now = U.nowISO();
  const id = U.newId('u');
  const hash = await A.hashPassword(password);
  await env.db.run(
    "INSERT INTO users (id, name, username, phone, role, status, password_hash, password_changed_at, created_at) VALUES (?,?,?,?,'student','active',?,?,?)",
    [id, name, username, phone || null, hash, now, now],
  );
  const s = await A.createSession(env, id, req);
  ctx.session = { user: { id, name, username, role: 'student' }, csrf: s.csrf };
  await audit(ctx, 'signup', 'user', id, { username });
  return withCookies({ user: { id, name, username, role: 'student' }, csrf: s.csrf }, s.cookies, 201);
}

async function login(ctx) {
  const { env, req } = ctx;
  const body = await U.readJson(req);
  const username = normalizeUsername(body.username);
  const password = body.password;
  const ip = U.clientIp(req);

  await throttleCheck(env, `login:${ip}`, 10, 15);
  let user = await env.db.get('SELECT * FROM users WHERE username = ?', [username]);
  if (!user && username.length >= 3) {
    const byName = await env.db.all('SELECT * FROM users WHERE lower(name) = lower(?)', [U.str(body.username, 80)]);
    if (byName.length === 1) user = byName[0];
    else if (byName.length > 1) throw bad('في أكتر من حساب بالاسم ده، استخدم اسم المستخدم', 409);
  }
  if (user && (user.password_hash === 'none' || user.must_reset === 1)) {
    throw bad('الحساب ده محتاج كود تفعيل من المدرس الأول، من صفحة «نسيت كلمة السر»', 403);
  }
  const ok = user ? await A.verifyPassword(password, user.password_hash) : false;
  if (!user || !ok) {
    await throttleFail(env, `login:${ip}`);
    await throttleFail(env, `login-user:${username}`);
    await audit({ ...ctx, session: { user: { id: user ? user.id : null, name: user ? user.name : username } } },
      'login_failed', 'user', user ? user.id : null, { username, ip });
    throw bad('اسم المستخدم أو كلمة السر غلط', 401);
  }
  if (user.status !== 'active') throw bad('الحساب موقوف، كلم المدرس', 403);

  // Second factor for the owner only.
  if (user.role === 'owner' && user.totp_enabled) {
    const code = U.str(body.totp, 20);
    const recovery = U.str(body.recovery, 40);
    let passed = false;
    if (code) passed = await verifyTotp(user.totp_secret, code);
    if (!passed && recovery) passed = await consumeRecoveryCode(env, user.id, recovery);
    if (!passed) {
      await throttleFail(env, `login:${ip}`);
      await audit({ ...ctx, session: { user: { id: user.id, name: user.name } } }, 'login_second_factor_failed', 'user', user.id, { ip });
      return U.fail(401, 'totp_required', code || recovery ? 'الكود غلط' : 'اكتب كود المصادقة');
    }
  }

  await env.db.run('UPDATE users SET last_login_at = ? WHERE id = ?', [U.nowISO(), user.id]);
  const s = await A.createSession(env, user.id, req);
  const u = { id: user.id, name: user.name, username: user.username, role: user.role };
  ctx.session = { user: u, csrf: s.csrf };
  await audit(ctx, 'login', 'user', user.id, { ip });
  return withCookies({ user: u, csrf: s.csrf }, s.cookies);
}

async function logout(ctx) {
  await A.revokeCurrent(ctx.env, ctx.req);
  const secure = U.isHttps(ctx.req);
  return withCookies({ ok: true }, [
    U.setCookie('tk_sid', '', { maxAge: 0, httpOnly: true, secure }),
    U.setCookie('tk_csrf', '', { maxAge: 0, httpOnly: false, secure }),
  ]);
}

async function me(ctx) {
  const { session } = ctx;
  const enrolled = await ctx.env.db.all(
    `SELECT s.id, s.title FROM enrollments e JOIN subjects s ON s.id = e.subject_id WHERE e.user_id = ? ORDER BY s.sort_order`,
    [session.user.id],
  );
  return U.json({ user: session.user, csrf: session.csrf, enrolled });
}

async function updateProfile(ctx) {
  const body = await U.readJson(ctx.req);
  const name = String(body.name == null ? '' : body.name).trim().replace(/\s+/g, ' ');
  if (name.length < 3 || name.length > 60) throw bad('الاسم لازم يكون بين ٣ و٦٠ حرف');
  await ctx.env.db.run('UPDATE users SET name = ? WHERE id = ?', [name, ctx.session.user.id]);
  await audit(ctx, 'profile_update', 'user', ctx.session.user.id, { name });
  return U.json({ ok: true, user: { ...ctx.session.user, name } });
}

async function updateAvatar(ctx) {
  const body = await U.readJson(ctx.req);
  const data = String(body.data || '');
  const m = data.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw bad('الصورة لازم تكون JPEG أو PNG أو WebP');
  const bytes = Math.floor((m[2].length * 3) / 4);
  if (bytes > 180 * 1024) throw bad('الصورة كبيرة — خليها أصغر من ١٨٠ كيلوبايت');
  await ctx.env.db.run('UPDATE users SET avatar = ? WHERE id = ?', [data, ctx.session.user.id]);
  await audit(ctx, 'avatar_update', 'user', ctx.session.user.id, { bytes });
  return U.json({ ok: true, avatar: data });
}

async function clearAvatar(ctx) {
  await ctx.env.db.run('UPDATE users SET avatar = NULL WHERE id = ?', [ctx.session.user.id]);
  await audit(ctx, 'avatar_clear', 'user', ctx.session.user.id, {});
  return U.json({ ok: true });
}

async function changePassword(ctx) {
  const body = await U.readJson(ctx.req);
  const user = await ctx.env.db.get('SELECT * FROM users WHERE id = ?', [ctx.session.user.id]);
  if (!user) return U.fail(401, 'auth', 'لازم تسجل دخول');
  const ok = await A.verifyPassword(body.current, user.password_hash);
  if (!ok) throw bad('كلمة السر الحالية غلط', 403);
  const pwProblem = A.passwordProblem(body.next);
  if (pwProblem) throw bad(pwProblem);
  const hash = await A.hashPassword(body.next);
  await ctx.env.db.run('UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?', [hash, U.nowISO(), user.id]);
  await A.revokeAllForUser(ctx.env, user.id);
  await A.revokeAdminCodeSessions(ctx.env, user.id);
  await audit(ctx, 'password_change', 'user', user.id, {});
  const s = await A.createSession(ctx.env, user.id, ctx.req);
  return withCookies({ ok: true, csrf: s.csrf }, s.cookies);
}

// دخول كمسؤول بكود ثابت: الكود متخزن مشفّر في الداتابيز، والحد ٥ محاولات في ١٥ دقيقة
async function adminCodeLogin(ctx) {
  const { env, req } = ctx;
  const body = await U.readJson(req);
  const code = U.str(body.code, 40).replace(/\s+/g, '');
  const ip = U.clientIp(req);

  await A.ensureAdminCodeTables(env);
  await throttleCheck(env, `admincode:${ip}`, 5, 15);
  await throttleCheck(env, 'admincode:all', 30, 15);

  const stored = await A.getSetting(env, 'admin_code_hash');
  if (!stored) throw bad('كود المسؤول مش متظبط على السيرفر', 503);

  const ok = code.length > 0 && (await A.verifyPassword(code, stored));
  if (!ok) {
    await throttleFail(env, `admincode:${ip}`);
    await throttleFail(env, 'admincode:all');
    await audit({ ...ctx, session: { user: { id: null, name: 'كود مسؤول' } } }, 'admin_code_failed', 'user', null, { ip });
    throw bad('الكود غلط', 401);
  }

  const owner = await env.db.get("SELECT id, name, username, role, status FROM users WHERE role='owner' ORDER BY created_at LIMIT 1");
  if (!owner || owner.status !== 'active') throw bad('مفيش حساب مسؤول شغّال', 503);

  const s = await A.createAdminCodeSession(env, owner.id, req);
  await audit({ ...ctx, session: { user: { id: owner.id, name: owner.name } } }, 'admin_code_login', 'user', owner.id, { ip });
  return withCookies({ ok: true, csrf: s.csrf, expires_at: s.expiresAt }, s.cookies);
}

// طلب استعادة كلمة السر زي المنصة القديمة: الطالب بيكتب اسمه والطلب بيوصل للمدرس
let resetReqTableReady = false;
async function ensureResetRequests(env) {
  if (resetReqTableReady) return;
  await env.db.exec(`CREATE TABLE IF NOT EXISTS reset_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    name TEXT NOT NULL,
    username TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    handled_at TEXT
  )`);
  resetReqTableReady = true;
}

async function requestReset(ctx) {
  const { env, req } = ctx;
  const body = await U.readJson(req);
  const typed = U.str(body.name, 80).trim();
  if (typed.length < 3) throw bad('اكتب اسمك زي ما سجلت بيه');
  await throttleCheck(env, `reqreset:${U.clientIp(req)}`, 6, 60);
  await ensureResetRequests(env);
  const byUser = await env.db.get('SELECT id, name, username FROM users WHERE lower(username)=lower(?)', [typed]);
  const byName = byUser ? null : await env.db.all('SELECT id, name, username FROM users WHERE lower(name)=lower(?)', [typed]);
  const user = byUser || (byName && byName.length === 1 ? byName[0] : null);
  await env.db.run(
    'INSERT INTO reset_requests (user_id, name, username, status, created_at) VALUES (?,?,?,?,?)',
    [user ? user.id : null, typed, user ? user.username : null, 'pending', U.nowISO()],
  );
  await audit({ ...ctx, session: { user: { id: user ? user.id : null, name: typed } } }, 'reset_request', 'user', user ? user.id : null, { typed });
  return U.json({ ok: true });
}

async function resetWithCode(ctx) {
  const body = await U.readJson(ctx.req);
  const username = normalizeUsername(body.username);
  const code = U.str(body.code, 40).toUpperCase();
  const pwProblem = A.passwordProblem(body.password);
  if (pwProblem) throw bad(pwProblem);
  await throttleCheck(ctx.env, `reset:${U.clientIp(ctx.req)}`, 10, 30);
  const account = await resolveAccount(ctx.env, body.username);
  if (!account) {
    await throttleFail(ctx.env, `reset:${U.clientIp(ctx.req)}`);
    throw bad('الكود غلط أو انتهت صلاحيته', 400);
  }
  const codeHash = await U.sha256Hex(`reset:${account.username}:${code}`);
  const row = await ctx.env.db.get(
    `SELECT r.code_hash, r.expires_at, r.used_at, u.id, u.status FROM reset_codes r JOIN users u ON u.id = r.user_id WHERE r.code_hash = ?`,
    [codeHash],
  );
  if (!row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) {
    await throttleFail(ctx.env, `reset:${U.clientIp(ctx.req)}`);
    throw bad('الكود غلط أو انتهت صلاحيته', 400);
  }
  if (row.status !== 'active') throw bad('الحساب موقوف', 403);
  const hash = await A.hashPassword(body.password);
  await ctx.env.db.run('UPDATE users SET password_hash = ?, password_changed_at = ?, must_reset = 0 WHERE id = ?', [hash, U.nowISO(), row.id]);
  await ctx.env.db.run('UPDATE reset_codes SET used_at = ? WHERE code_hash = ?', [U.nowISO(), codeHash]);
  await A.revokeAllForUser(ctx.env, row.id);
  await audit(ctx, 'password_reset_used', 'user', row.id, { username: account.username });
  return U.json({ ok: true });
}

async function setupOwner(ctx) {
  const { env } = ctx;
  const token = env.SETUP_TOKEN;
  if (!token) return U.fail(404, 'not_found', 'غير متاح');
  const existing = await env.db.get("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM users WHERE role='owner'");
  if (existing && existing.n > 0) return U.fail(409, 'exists', 'المالك موجود بالفعل');
  const given = ctx.req.headers.get('x-setup-token') || '';
  if (!U.safeEqual(token, given)) return U.fail(403, 'forbidden', 'رمز الإعداد غلط');
  const body = await U.readJson(ctx.req);
  const pwProblem = A.passwordProblem(body.password);
  if (pwProblem) throw bad(pwProblem);
  const username = normalizeUsername(body.username);
  if (!USERNAME_RE.test(username)) throw bad('اسم المستخدم غير صالح');
  const id = U.newId('u');
  const now = U.nowISO();
  await env.db.run(
    "INSERT INTO users (id, name, username, role, status, password_hash, password_changed_at, created_at) VALUES (?,?,?,'owner','active',?,?,?)",
    [id, U.str(body.name, 80) || 'المدرس', username, await A.hashPassword(body.password), now, now],
  );
  await audit({ ...ctx, session: { user: { id, name: 'setup', role: 'owner' } } }, 'owner_created', 'user', id, { username });
  return U.json({ ok: true, user: { id, username, role: 'owner' } }, 201);
}

async function consumeRecoveryCode(env, userId, code) {
  const hash = await U.sha256Hex(`recovery:${userId}:${String(code).trim().toUpperCase()}`);
  const row = await env.db.get('SELECT code_hash, used_at FROM recovery_codes WHERE code_hash = ? AND user_id = ?', [hash, userId]);
  if (!row || row.used_at) return false;
  await env.db.run('UPDATE recovery_codes SET used_at = ? WHERE code_hash = ?', [U.nowISO(), hash]);
  return true;
}

export async function alertsFeed(ctx) {
  const { env, req, url } = ctx;
  const expected = env.ALERTS_TOKEN || '';
  const given = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!expected || !U.safeEqual(expected, given)) return U.fail(403, 'forbidden', 'ممنوع');
  const sinceId = U.int(url.searchParams.get('since_id'), 0);
  const limit = Math.min(U.int(url.searchParams.get('limit'), 50), 100);
  const rows = sinceId
    ? await env.db.all('SELECT * FROM audit_log WHERE id > ? ORDER BY id DESC LIMIT ?', [sinceId, limit])
    : await env.db.all('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?', [limit]);
  return U.json({
    count: rows.length,
    latest_id: rows.length ? rows[0].id : sinceId,
    events: rows.map((r) => ({
      id: r.id,
      ts: r.ts,
      kind: r.action,
      actor: r.actor_name,
      ip: r.ip,
      user_agent: r.user_agent || null,
      target: [r.target_type, r.target_id].filter(Boolean).join(':'),
      detail: r.detail ? JSON.parse(r.detail) : null,
    })),
  });
}

async function resolveAccount(env, raw) {
  const asUsername = normalizeUsername(raw);
  let user = await env.db.get('SELECT id, username, name, status FROM users WHERE username = ?', [asUsername]);
  if (!user) {
    const byName = await env.db.all('SELECT id, username, name, status FROM users WHERE lower(name) = lower(?)', [U.str(raw, 80)]);
    if (byName.length === 1) user = byName[0];
  }
  return user || null;
}

// ---------------------------------------------------------------- content

async function listSubjects(ctx) {
  const rows = await ctx.env.db.all(
    `SELECT s.id, s.title,
            (SELECT CAST(COUNT(*) AS INTEGER) FROM exams e WHERE e.subject_id = s.id AND e.is_hidden = 0) AS exams,
            (SELECT CAST(COUNT(*) AS INTEGER) FROM questions q JOIN exams e2 ON e2.id = q.exam_id WHERE e2.subject_id = s.id AND e2.is_hidden = 0) AS questions,
            EXISTS(SELECT 1 FROM enrollments en WHERE en.user_id = ? AND en.subject_id = s.id) AS enrolled
       FROM subjects s WHERE s.is_hidden = 0 ORDER BY s.sort_order, s.title`,
    [ctx.session.user.id],
  );
  return U.json({ subjects: rows });
}

async function enroll(ctx) {
  const body = await U.readJson(ctx.req);
  const subjectId = U.str(body.subject_id, 40);
  const subject = await ctx.env.db.get('SELECT id FROM subjects WHERE id = ? AND is_hidden = 0', [subjectId]);
  if (!subject) throw bad('المادة غير موجودة', 404);
  await ctx.env.db.run('INSERT INTO enrollments (user_id, subject_id, created_at) VALUES (?,?,?) ON CONFLICT DO NOTHING', [ctx.session.user.id, subjectId, U.nowISO()]);
  await audit(ctx, 'enroll', 'subject', subjectId, {});
  return U.json({ ok: true });
}

async function listExams(ctx) {
  const subjectId = ctx.url.searchParams.get('subject');
  const uid = ctx.session.user.id;
  const params = [uid];
  let where = 'e.is_hidden = 0 AND s.is_hidden = 0';
  if (subjectId) {
    where += ' AND e.subject_id = ?';
    params.push(subjectId);
  }
  const rows = await ctx.env.db.all(
    `SELECT e.id, e.title, e.description, e.duration_minutes, e.subject_id, s.title AS subject_title,
            (SELECT CAST(COUNT(*) AS INTEGER) FROM questions q WHERE q.exam_id = e.id) AS question_count,
            (SELECT MAX(a.score) FROM attempts a WHERE a.exam_id = e.id AND a.user_id = ? AND a.status = 'submitted') AS best_score,
            (SELECT a.total FROM attempts a WHERE a.exam_id = e.id AND a.user_id = ? AND a.status = 'submitted' ORDER BY a.score DESC LIMIT 1) AS best_total,
            (SELECT CAST(COUNT(*) AS INTEGER) FROM attempts a WHERE a.exam_id = e.id AND a.user_id = ? AND a.status = 'submitted') AS attempts
       FROM exams e JOIN subjects s ON s.id = e.subject_id
      WHERE ${where} ORDER BY s.sort_order, e.sort_order`,
    [uid, uid, uid, ...params.slice(1)],
  );
  return U.json({ exams: rows });
}

async function examMeta(ctx, examId) {
  const exam = await ctx.env.db.get(
    `SELECT e.id, e.title, e.description, e.duration_minutes, e.subject_id, s.title AS subject_title,
            (SELECT CAST(COUNT(*) AS INTEGER) FROM questions q WHERE q.exam_id = e.id) AS question_count
       FROM exams e JOIN subjects s ON s.id = e.subject_id
      WHERE e.id = ? AND e.is_hidden = 0 AND s.is_hidden = 0`,
    [examId],
  );
  if (!exam) return U.fail(404, 'not_found', 'الامتحان غير موجود');
  return U.json({ exam });
}

async function startAttempt(ctx, examId) {
  const { env } = ctx;
  const uid = ctx.session.user.id;
  const exam = await env.db.get(
    `SELECT e.* FROM exams e JOIN subjects s ON s.id = e.subject_id
      WHERE e.id = ? AND e.is_hidden = 0 AND s.is_hidden = 0`,
    [examId],
  );
  if (!exam) return U.fail(404, 'not_found', 'الامتحان غير موجود');

  const questions = await env.db.all(
    'SELECT id, kind, prompt, options, points, sort_order FROM questions WHERE exam_id = ? ORDER BY sort_order, id',
    [examId],
  );
  if (!questions.length) return U.fail(409, 'empty', 'الامتحان مافيهوش أسئلة');

  const now = Date.now();
  let attempt = await env.db.get(
    "SELECT * FROM attempts WHERE user_id = ? AND exam_id = ? AND status = 'open' ORDER BY started_at DESC LIMIT 1",
    [uid, examId],
  );
  const deadlineOf = (a) => new Date(a.started_at).getTime() + exam.duration_minutes * 60000 + 5 * 60000;
  if (attempt && deadlineOf(attempt) < now) {
    await env.db.run("UPDATE attempts SET status = 'submitted', submitted_at = ?, score = 0, total = ?, overtime = 1 WHERE id = ?", [U.nowISO(), questions.reduce((s, q) => s + q.points, 0), attempt.id]);
    attempt = null;
  }
  if (!attempt) {
    const id = U.newId('a');
    await env.db.run('INSERT INTO attempts (id, user_id, exam_id, started_at, status) VALUES (?,?,?,?,\'open\')', [id, uid, examId, U.nowISO()]);
    attempt = await env.db.get('SELECT * FROM attempts WHERE id = ?', [id]);
  }

  return U.json({
    attempt: {
      id: attempt.id,
      exam_id: examId,
      started_at: attempt.started_at,
      ends_at: new Date(deadlineOf(attempt)).toISOString(),
    },
    exam: { id: exam.id, title: exam.title, duration_minutes: exam.duration_minutes },
    questions: questions.map((q) => ({
      id: q.id,
      kind: q.kind,
      prompt: q.prompt,
      options: q.kind === 'blank' ? [] : JSON.parse(q.options || '[]'),
      points: q.points,
    })),
  });
}

function normalizeArabic(value) {
  return String(value == null ? '' : value)
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toLowerCase();
}

async function submitAttempt(ctx, attemptId) {
  const { env } = ctx;
  const uid = ctx.session.user.id;
  const attempt = await env.db.get('SELECT * FROM attempts WHERE id = ?', [attemptId]);
  if (!attempt) return U.fail(404, 'not_found', 'المحاولة غير موجودة');
  if (attempt.user_id !== uid) return U.fail(403, 'forbidden', 'المحاولة دي مش بتاعتك');
  if (attempt.status !== 'open') return U.fail(409, 'closed', 'المحاولة اتسلّمت قبل كده');

  const exam = await env.db.get('SELECT * FROM exams WHERE id = ?', [attempt.exam_id]);
  const questions = await env.db.all('SELECT * FROM questions WHERE exam_id = ? ORDER BY sort_order, id', [attempt.exam_id]);
  const body = await U.readJson(ctx.req, 500_000);
  const answers = body.answers && typeof body.answers === 'object' ? body.answers : {};

  const startedAt = new Date(attempt.started_at).getTime();
  const deadline = startedAt + exam.duration_minutes * 60000;
  const overtime = Date.now() > deadline + 5 * 60000 ? 1 : 0;
  if (overtime && Date.now() > deadline + 60 * 60000) {
    return U.fail(409, 'expired', 'انتهى وقت الامتحان');
  }

  let score = 0;
  let total = 0;
  const review = [];
  const stored = {};
  for (const q of questions) {
    total += q.points;
    const given = answers[q.id];
    const opts = q.kind === 'blank' ? [] : JSON.parse(q.options || '[]');
    let correct = false;
    let correctAnswer = null;
    let yourAnswer = null;
    if (q.kind === 'mcq' || q.kind === 'tf') {
      const idx = Number.isInteger(given) ? given : Number.parseInt(given, 10);
      correct = Number.isFinite(idx) && idx === q.answer_index;
      correctAnswer = opts[q.answer_index] != null ? opts[q.answer_index] : q.answer_index;
      yourAnswer = Number.isFinite(idx) && opts[idx] != null ? opts[idx] : null;
      stored[q.id] = Number.isFinite(idx) ? idx : null;
    } else {
      const accepted = [q.display || '', ...(JSON.parse(q.accept || '[]'))].filter(Boolean);
      const norm = normalizeArabic(given);
      correct = norm.length > 0 && accepted.some((a) => normalizeArabic(a) === norm);
      correctAnswer = q.display || (accepted[0] || '');
      yourAnswer = U.str(given, 200);
      stored[q.id] = U.str(given, 200);
    }
    if (correct) score += q.points;
    review.push({
      question_id: q.id,
      prompt: q.prompt,
      correct,
      your_answer: yourAnswer,
      correct_answer: correctAnswer,
      note: q.note || null,
    });
  }

  await env.db.run(
    "UPDATE attempts SET status='submitted', submitted_at=?, score=?, total=?, answers=?, overtime=? WHERE id=?",
    [U.nowISO(), score, total, JSON.stringify(stored), overtime, attemptId],
  );
  await audit(ctx, 'exam_submitted', 'attempt', attemptId, { exam_id: attempt.exam_id, score, total });
  const percent = total ? Math.round((score / total) * 100) : 0;
  return U.json({ attempt_id: attemptId, score, total, percent, passed: percent >= PASS_MARK, pass_mark: PASS_MARK, overtime: !!overtime, review });
}

async function getAttempt(ctx, attemptId) {
  const attempt = await ctx.env.db.get('SELECT * FROM attempts WHERE id = ?', [attemptId]);
  if (!attempt) return U.fail(404, 'not_found', 'المحاولة غير موجودة');
  if (attempt.user_id !== ctx.session.user.id && ctx.session.user.role !== 'owner') {
    return U.fail(403, 'forbidden', 'المحاولة دي مش بتاعتك');
  }
  const exam = await ctx.env.db.get('SELECT title, duration_minutes FROM exams WHERE id = ?', [attempt.exam_id]);
  const percent = attempt.total ? Math.round((attempt.score / attempt.total) * 100) : 0;
  return U.json({
    attempt: {
      id: attempt.id,
      exam_id: attempt.exam_id,
      exam_title: exam ? exam.title : '',
      status: attempt.status,
      started_at: attempt.started_at,
      submitted_at: attempt.submitted_at,
      score: attempt.score,
      total: attempt.total,
      percent,
      passed: percent >= PASS_MARK,
    },
  });
}

async function myResults(ctx) {
  const rows = await ctx.env.db.all(
    `SELECT a.id, a.exam_id, e.title AS exam_title, s.title AS subject_title, a.score, a.total, a.submitted_at,
            (SELECT MAX(a2.score) FROM attempts a2 WHERE a2.exam_id = a.exam_id AND a2.user_id = a.user_id AND a2.status='submitted') AS best_score
       FROM attempts a JOIN exams e ON e.id = a.exam_id JOIN subjects s ON s.id = e.subject_id
      WHERE a.user_id = ? AND a.status = 'submitted'
      ORDER BY a.submitted_at DESC LIMIT 200`,
    [ctx.session.user.id],
  );
  return U.json({ results: rows.map((r) => ({ ...r, percent: r.total ? Math.round((r.score / r.total) * 100) : 0 })) });
}

async function library(ctx) {
  const rows = await ctx.env.db.all(
    `SELECT m.id, m.title, m.kind, m.subject_id, m.bytes, m.meta, s.title AS subject_title,
            COALESCE(m.available, 1) AS available
       FROM media m LEFT JOIN subjects s ON s.id = m.subject_id
      WHERE m.is_hidden = 0 ORDER BY s.sort_order, m.sort_order, m.title`,
  );
  return U.json({ items: rows.map((r) => ({ ...r, locked: false })) });
}

async function mediaLink(ctx) {
  const body = await U.readJson(ctx.req);
  const mediaId = U.str(body.media_id, 60);
  const row = await ctx.env.db.get('SELECT * FROM media WHERE id = ? AND is_hidden = 0', [mediaId]);
  if (!row) return U.fail(404, 'not_found', 'الملف غير موجود');
  if (row.available === 0) return U.fail(409, 'media_unavailable', 'الملف مش متاح حاليًا — هنرجّعه في أقرب وقت');
  const user = ctx.session.user;
  if (user.role !== 'owner' && row.subject_id) {
    const enrolled = await ctx.env.db.get('SELECT 1 AS ok FROM enrollments WHERE user_id = ? AND subject_id = ?', [user.id, row.subject_id]);
    if (!enrolled) return U.fail(403, 'forbidden', 'لازم تكون مشترك في المادة');
  }
  const signed = await signMediaUrl(ctx.env, row.id, 600);
  await audit(ctx, 'media_link', 'media', row.id, {});
  return U.json({ url: signed.url, expires_at: signed.expiresAt, title: row.title, kind: row.kind });
}

async function serveMedia(req, env, url, path) {
  const id = decodeURIComponent(path.slice('/media/'.length));
  const exp = url.searchParams.get('exp');
  const sig = url.searchParams.get('sig');
  if (!(await verifyMediaSig(env, id, exp, sig))) {
    return new Response('الرابط انتهت صلاحيته. افتح الملف من المنصة من جديد.', { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
  const row = await env.db.get('SELECT * FROM media WHERE id = ? AND is_hidden = 0', [id]);
  if (!row) return new Response('الملف غير موجود', { status: 404 });
  const range = req.headers.get('range') || undefined;
  const file = await env.files.open(row.storage_key, { range, upstream: row.upstream });
  if (!file) return new Response('الملف غير موجود', { status: 404 });
  const headers = new Headers({
    'content-type': row.mime || 'application/octet-stream',
    'cache-control': 'private, max-age=300',
    'accept-ranges': 'bytes',
    'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(row.title || id)}`,
    'x-content-type-options': 'nosniff',
  });
  if (file.contentRange) headers.set('content-range', file.contentRange);
  if (file.length != null) headers.set('content-length', String(file.length));
  return new Response(file.body, { status: file.status || 200, headers });
}
