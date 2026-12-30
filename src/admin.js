// Owner-only endpoints. Every call here is behind the role check in app.js, and
// every mutation writes an audit row before it returns.

import * as U from './util.js';
import * as A from './auth.js';
import { audit, bad, PASS_MARK, USERNAME_RE, normalizeUsername } from './helpers.js';
import { generateSecret, otpauthUri, verifyTotp } from './totp.js';

export async function handleAdmin(ctx) {
  const { method, path, env } = ctx;
  const q = ctx.url.searchParams;
  let m;

  if (path === '/api/admin/overview' && method === 'GET') {
    const counts = await env.db.get(
      `SELECT (SELECT CAST(COUNT(*) AS INTEGER) FROM subjects) AS subjects,
              (SELECT CAST(COUNT(*) AS INTEGER) FROM exams) AS exams,
              (SELECT CAST(COUNT(*) AS INTEGER) FROM questions) AS questions,
              (SELECT CAST(COUNT(*) AS INTEGER) FROM media) AS media,
              (SELECT CAST(COUNT(*) AS INTEGER) FROM users WHERE role='student') AS students,
              (SELECT CAST(COUNT(*) AS INTEGER) FROM users WHERE role='student' AND status='active') AS active_students,
              (SELECT CAST(COUNT(*) AS INTEGER) FROM attempts WHERE status='submitted') AS submissions`,
    );
    const recent = await env.db.all(
      `SELECT a.id, a.submitted_at, a.score, a.total, e.title AS exam_title, u.name AS student
         FROM attempts a JOIN exams e ON e.id=a.exam_id JOIN users u ON u.id=a.user_id
        WHERE a.status='submitted' ORDER BY a.submitted_at DESC LIMIT 8`,
    );
    const log = await env.db.all('SELECT * FROM audit_log ORDER BY id DESC LIMIT 10');
    return U.json({ counts, recent, audit: log });
  }

  // ---- security: second factor and sessions
  if (path === '/api/admin/security' && method === 'GET') {
    const me = await env.db.get('SELECT totp_enabled, totp_secret FROM users WHERE id = ?', [ctx.session.user.id]);
    const remaining = await env.db.get('SELECT CAST(COUNT(*) AS INTEGER) n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL', [ctx.session.user.id]);
    return U.json({ totp_enabled: !!(me && me.totp_enabled), totp_pending: !!(me && me.totp_secret && !me.totp_enabled), recovery_remaining: remaining ? remaining.n : 0 });
  }

  if (path === '/api/admin/security/totp/start' && method === 'POST') {
    const secret = generateSecret();
    await env.db.run('UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?', [secret, ctx.session.user.id]);
    await audit(ctx, 'totp_enrollment_started', 'user', ctx.session.user.id, {});
    return U.json({ secret, uri: otpauthUri(secret, ctx.session.user.username, 'Tarikhy') });
  }

  if (path === '/api/admin/security/totp/confirm' && method === 'POST') {
    const body = await U.readJson(ctx.req);
    const me = await env.db.get('SELECT totp_secret FROM users WHERE id = ?', [ctx.session.user.id]);
    if (!me || !me.totp_secret) return U.fail(409, 'no_secret', 'ابدأ التسجيل الأول');
    if (!(await verifyTotp(me.totp_secret, U.str(body.code, 10)))) throw bad('الكود غلط، جرب الكود اللي في التطبيق دلوقتي', 400);
    await env.db.run('UPDATE users SET totp_enabled = 1 WHERE id = ?', [ctx.session.user.id]);
    await env.db.run('DELETE FROM recovery_codes WHERE user_id = ?', [ctx.session.user.id]);
    const codes = [];
    for (let i = 0; i < 10; i++) {
      const code = U.randomToken(9).replace(/[^A-Za-z0-9]/g, '').slice(0, 10).toUpperCase();
      await env.db.run('INSERT INTO recovery_codes (code_hash, user_id, created_at) VALUES (?,?,?)',
        [await U.sha256Hex(`recovery:${ctx.session.user.id}:${code}`), ctx.session.user.id, U.nowISO()]);
      codes.push(code);
    }
    await audit(ctx, 'totp_enabled', 'user', ctx.session.user.id, {});
    return U.json({ ok: true, recovery_codes: codes, note: 'الكودات دي بتظهر مرة واحدة بس' });
  }

  if (path === '/api/admin/security/totp/disable' && method === 'POST') {
    const body = await U.readJson(ctx.req);
    const me = await env.db.get('SELECT totp_secret, totp_enabled FROM users WHERE id = ?', [ctx.session.user.id]);
    if (!me || !me.totp_enabled) return U.json({ ok: true, already: true });
    if (!(await verifyTotp(me.totp_secret, U.str(body.code, 10)))) throw bad('الكود غلط', 400);
    await env.db.run('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?', [ctx.session.user.id]);
    await env.db.run('DELETE FROM recovery_codes WHERE user_id = ?', [ctx.session.user.id]);
    await audit(ctx, 'totp_disabled', 'user', ctx.session.user.id, {});
    return U.json({ ok: true });
  }

  if (path === '/api/admin/sessions' && method === 'GET') {
    const rows = await env.db.all(
      `SELECT s.token_hash, s.created_at, s.last_seen_at, s.expires_at, s.ip, s.user_agent, s.revoked_at, u.name, u.username, u.role
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.revoked_at IS NULL AND s.expires_at > ?
        ORDER BY s.last_seen_at DESC LIMIT 100`,
      [U.nowISO()],
    );
    return U.json({
      sessions: rows.map((r) => ({
        token_hash: r.token_hash,
        user: r.name,
        username: r.username,
        role: r.role,
        ip: r.ip,
        user_agent: r.user_agent,
        created_at: r.created_at,
        last_seen_at: r.last_seen_at,
        expires_at: r.expires_at,
        current: r.token_hash === ctx.session.tokenHash,
      })),
    });
  }

  if (path === '/api/admin/sessions/revoke' && method === 'POST') {
    const body = await U.readJson(ctx.req);
    const hash = U.str(body.token_hash, 80);
    const target = await env.db.get('SELECT token_hash, user_id FROM sessions WHERE token_hash = ?', [hash]);
    if (!target) return U.fail(404, 'not_found', 'الجلسة غير موجودة');
    await env.db.run('UPDATE sessions SET revoked_at = ? WHERE token_hash = ?', [U.nowISO(), hash]);
    const self = hash === ctx.session.tokenHash;
    if (self) await A.revokeAllForUser(env, ctx.session.user.id);
    await audit(ctx, 'session_revoked', 'session', hash.slice(0, 12), { self, user_id: target.user_id });
    return U.json({ ok: true, self });
  }

  // ---- students
  // ---- طلبات استعادة كلمة السر ----
  if (path === '/api/admin/reset-requests' && method === 'GET') {
    await env.db.exec(`CREATE TABLE IF NOT EXISTS reset_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, name TEXT NOT NULL,
      username TEXT, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL, handled_at TEXT)`);
    const rows = await env.db.all(
      `SELECT r.id, r.name, r.username, r.created_at, r.user_id, u.name AS user_name
         FROM reset_requests r LEFT JOIN users u ON u.id=r.user_id
        WHERE r.status='pending' ORDER BY r.id DESC LIMIT 100`,
    );
    return U.json({ requests: rows });
  }

  if ((m = path.match(/^\/api\/admin\/reset-requests\/(\d+)\/password$/)) && method === 'POST') {
    const body = await U.readJson(ctx.req);
    const reqRow = await env.db.get('SELECT * FROM reset_requests WHERE id=?', [Number(m[1])]);
    if (!reqRow) throw bad('الطلب مش موجود');
    let user = reqRow.user_id ? await env.db.get('SELECT * FROM users WHERE id=?', [reqRow.user_id]) : null;
    if (!user && reqRow.username) user = await env.db.get('SELECT * FROM users WHERE lower(username)=lower(?)', [reqRow.username]);
    if (!user) {
      const same = await env.db.all("SELECT * FROM users WHERE lower(name)=lower(?) AND role='student'", [reqRow.name]);
      if (same.length > 1) throw bad('فيه أكتر من حساب بالاسم ده، اكتب الباسورد من صفحة الطلاب باسم المستخدم');
      user = same[0] || null;
    }
    if (!user) throw bad('مفيش حساب بالاسم ده، اكتب الاسم زي ما هو مسجل');
    const pwProblem = A.passwordProblem(body.password);
    if (pwProblem) throw bad(pwProblem);
    const hash = await A.hashPassword(body.password);
    await env.db.run("UPDATE users SET password_hash=?, must_reset=0, password_changed_at=? WHERE id=?", [hash, U.nowISO(), user.id]);
    await A.revokeAllForUser(env, user.id);
    await env.db.run("UPDATE reset_requests SET status='done', handled_at=? WHERE id=?", [U.nowISO(), reqRow.id]);
    await audit(ctx, 'reset_request_handled', 'user', user.id, { request: reqRow.id });
    return U.json({ ok: true, name: user.name, username: user.username });
  }

  if (path === '/api/admin/students' && method === 'GET') {
    const rows = await env.db.all(
      `SELECT u.id, u.name, u.username, u.phone, u.status, u.created_at, u.last_login_at,
              (SELECT CAST(COUNT(*) AS INTEGER) FROM attempts a WHERE a.user_id=u.id AND a.status='submitted') AS submissions,
              (SELECT CAST(ROUND(AVG(CASE WHEN a.total>0 THEN 100.0*a.score/a.total END),1) AS REAL) FROM attempts a WHERE a.user_id=u.id AND a.status='submitted') AS avg_percent
         FROM users u WHERE u.role='student' ORDER BY u.name`,
    );
    return U.json({ students: rows });
  }

  if (path === '/api/admin/students' && method === 'POST') {
    const body = await U.readJson(ctx.req);
    const name = U.str(body.name, 80);
    const username = normalizeUsername(body.username);
    if (name.length < 3) throw bad('اكتب الاسم');
    if (!USERNAME_RE.test(username)) throw bad('اسم المستخدم غير صالح');
    const pw = A.passwordProblem(body.password);
    if (pw) throw bad(pw);
    const exists = await env.db.get('SELECT id FROM users WHERE username = ?', [username]);
    if (exists) throw bad('اسم المستخدم محجوز', 409);
    const id = U.newId('u');
    const now = U.nowISO();
    await env.db.run(
      "INSERT INTO users (id,name,username,phone,role,status,password_hash,password_changed_at,created_at) VALUES (?,?,?,?,'student','active',?,?,?)",
      [id, name, username, U.str(body.phone, 30) || null, await A.hashPassword(body.password), now, now],
    );
    await audit(ctx, 'student_created', 'user', id, { name, username });
    return U.json({ ok: true, id }, 201);
  }

  if ((m = path.match(/^\/api\/admin\/students\/([\w-]+)$/)) && method === 'PATCH') {
    const body = await U.readJson(ctx.req);
    const status = body.status === 'disabled' ? 'disabled' : 'active';
    const target = await env.db.get("SELECT id, name FROM users WHERE id = ? AND role='student'", [m[1]]);
    if (!target) return U.fail(404, 'not_found', 'الطالب غير موجود');
    await env.db.run('UPDATE users SET status = ? WHERE id = ?', [status, m[1]]);
    if (status === 'disabled') await A.revokeAllForUser(env, m[1]);
    await audit(ctx, status === 'disabled' ? 'student_disabled' : 'student_enabled', 'user', m[1], { name: target.name });
    return U.json({ ok: true });
  }

  if ((m = path.match(/^\/api\/admin\/students\/([\w-]+)\/reset-code$/)) && method === 'POST') {
    const target = await env.db.get("SELECT id, name, username FROM users WHERE id = ? AND role='student'", [m[1]]);
    if (!target) return U.fail(404, 'not_found', 'الطالب غير موجود');
    const code = U.randomToken(9).replace(/[^A-Za-z0-9]/g, '').slice(0, 10).toUpperCase();
    const codeHash = await U.sha256Hex(`reset:${target.username}:${code}`);
    const now = new Date();
    await env.db.run('INSERT INTO reset_codes (code_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)', [
      codeHash, target.id, now.toISOString(), new Date(now.getTime() + 24 * 3600 * 1000).toISOString(),
    ]);
    await audit(ctx, 'student_reset_code', 'user', target.id, { username: target.username });
    return U.json({ ok: true, code, username: target.username, expires_in_hours: 24 });
  }

  if (path === '/api/admin/students/activation-codes' && method === 'POST') {
    const rows = await env.db.all(
      "SELECT id, name, username FROM users WHERE role='student' AND (must_reset=1 OR password_hash='none') ORDER BY name",
    );
    const out = [];
    const now = new Date();
    for (const r of rows) {
      const code = U.randomToken(9).replace(/[^A-Za-z0-9]/g, '').slice(0, 10).toUpperCase();
      const codeHash = await U.sha256Hex(`reset:${r.username}:${code}`);
      await env.db.run('INSERT INTO reset_codes (code_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)', [
        codeHash, r.id, now.toISOString(), new Date(now.getTime() + 30 * 24 * 3600 * 1000).toISOString(),
      ]);
      out.push({ name: r.name, username: r.username, code });
    }
    await audit(ctx, 'activation_codes_issued', 'user', null, { count: out.length });
    return U.json({ codes: out, expires_in_days: 30 });
  }

  // ---- results
  if (path === '/api/admin/results' && method === 'GET') {
    const examId = q.get('exam_id');
    const params = [];
    let where = "a.status='submitted'";
    if (examId) {
      where += ' AND a.exam_id = ?';
      params.push(examId);
    }
    const rows = await env.db.all(
      `SELECT a.id, a.submitted_at, a.score, a.total, a.overtime, e.title AS exam_title, e.id AS exam_id, s.title AS subject_title, u.name AS student, u.username
         FROM attempts a JOIN exams e ON e.id=a.exam_id JOIN subjects s ON s.id=e.subject_id JOIN users u ON u.id=a.user_id
        WHERE ${where} ORDER BY a.submitted_at DESC LIMIT 500`,
      params,
    );
    return U.json({ results: rows.map((r) => ({ ...r, percent: r.total ? Math.round((100 * r.score) / r.total) : 0 })) });
  }

  // ---- subjects
  if (path === '/api/admin/subjects' && method === 'GET') {
    return U.json({ subjects: await env.db.all('SELECT * FROM subjects ORDER BY sort_order, title') });
  }
  if (path === '/api/admin/subjects' && method === 'POST') {
    const body = await U.readJson(ctx.req);
    const title = U.str(body.title, 120);
    if (!title) throw bad('اكتب اسم المادة');
    const id = U.str(body.id, 40) || U.newId('s');
    await env.db.run('INSERT INTO subjects (id,title,sort_order,is_hidden,created_at) VALUES (?,?,?,?,?)', [
      id, title, U.int(body.sort_order, 0), U.bool(body.is_hidden) ? 1 : 0, U.nowISO(),
    ]);
    await audit(ctx, 'subject_created', 'subject', id, { title });
    return U.json({ ok: true, id }, 201);
  }
  if ((m = path.match(/^\/api\/admin\/subjects\/([\w-]+)$/)) && method === 'PATCH') {
    const body = await U.readJson(ctx.req);
    const row = await env.db.get('SELECT * FROM subjects WHERE id = ?', [m[1]]);
    if (!row) return U.fail(404, 'not_found', 'المادة غير موجودة');
    const title = body.title !== undefined ? U.str(body.title, 120) : row.title;
    const sort = body.sort_order !== undefined ? U.int(body.sort_order, row.sort_order) : row.sort_order;
    const hidden = body.is_hidden !== undefined ? (U.bool(body.is_hidden) ? 1 : 0) : row.is_hidden;
    await env.db.run('UPDATE subjects SET title=?, sort_order=?, is_hidden=? WHERE id=?', [title, sort, hidden, m[1]]);
    await audit(ctx, 'subject_updated', 'subject', m[1], { title, sort_order: sort, is_hidden: hidden });
    return U.json({ ok: true });
  }
  if ((m = path.match(/^\/api\/admin\/subjects\/([\w-]+)$/)) && method === 'DELETE') {
    const row = await env.db.get('SELECT title FROM subjects WHERE id = ?', [m[1]]);
    if (!row) return U.fail(404, 'not_found', 'المادة غير موجودة');
    await env.db.run('UPDATE subjects SET is_hidden = 1 WHERE id = ?', [m[1]]);
    await audit(ctx, 'subject_hidden', 'subject', m[1], { title: row.title });
    return U.json({ ok: true, note: 'تم الإخفاء، البيانات لسه موجودة' });
  }

  // ---- exams
  if (path === '/api/admin/exams' && method === 'GET') {
    const subjectId = q.get('subject_id');
    const rows = subjectId
      ? await env.db.all('SELECT * FROM exams WHERE subject_id = ? ORDER BY sort_order, title', [subjectId])
      : await env.db.all('SELECT * FROM exams ORDER BY subject_id, sort_order, title');
    return U.json({ exams: rows });
  }
  if ((m = path.match(/^\/api\/admin\/exams\/([\w-]+)$/)) && method === 'GET') {
    const exam = await env.db.get('SELECT * FROM exams WHERE id = ?', [m[1]]);
    if (!exam) return U.fail(404, 'not_found', 'الامتحان غير موجود');
    const questions = await env.db.all('SELECT * FROM questions WHERE exam_id = ? ORDER BY sort_order, id', [m[1]]);
    return U.json({ exam, questions });
  }
  if (path === '/api/admin/exams' && method === 'POST') {
    const body = await U.readJson(ctx.req);
    const subjectId = U.str(body.subject_id, 40);
    const subject = await env.db.get('SELECT id FROM subjects WHERE id = ?', [subjectId]);
    if (!subject) throw bad('المادة غير موجودة');
    const id = U.str(body.id, 60) || U.newId('e');
    await env.db.run(
      'INSERT INTO exams (id,subject_id,title,description,duration_minutes,pass_score,is_hidden,sort_order,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [id, subjectId, U.str(body.title, 160) || 'امتحان', U.str(body.description, 400), U.int(body.duration_minutes, 60), U.int(body.pass_score, PASS_MARK), U.bool(body.is_hidden) ? 1 : 0, U.int(body.sort_order, 0), U.nowISO()],
    );
    await audit(ctx, 'exam_created', 'exam', id, { subject_id: subjectId, title: body.title });
    return U.json({ ok: true, id }, 201);
  }
  if ((m = path.match(/^\/api\/admin\/exams\/([\w-]+)$/)) && method === 'PATCH') {
    const body = await U.readJson(ctx.req);
    const row = await env.db.get('SELECT * FROM exams WHERE id = ?', [m[1]]);
    if (!row) return U.fail(404, 'not_found', 'الامتحان غير موجود');
    const next = {
      title: body.title !== undefined ? U.str(body.title, 160) : row.title,
      description: body.description !== undefined ? U.str(body.description, 400) : row.description,
      duration_minutes: body.duration_minutes !== undefined ? U.int(body.duration_minutes, row.duration_minutes) : row.duration_minutes,
      is_hidden: body.is_hidden !== undefined ? (U.bool(body.is_hidden) ? 1 : 0) : row.is_hidden,
      sort_order: body.sort_order !== undefined ? U.int(body.sort_order, row.sort_order) : row.sort_order,
    };
    await env.db.run('UPDATE exams SET title=?, description=?, duration_minutes=?, is_hidden=?, sort_order=? WHERE id=?', [
      next.title, next.description, next.duration_minutes, next.is_hidden, next.sort_order, m[1],
    ]);
    await audit(ctx, 'exam_updated', 'exam', m[1], next);
    return U.json({ ok: true });
  }
  if ((m = path.match(/^\/api\/admin\/exams\/([\w-]+)$/)) && method === 'DELETE') {
    const row = await env.db.get('SELECT title FROM exams WHERE id = ?', [m[1]]);
    if (!row) return U.fail(404, 'not_found', 'الامتحان غير موجود');
    await env.db.run('UPDATE exams SET is_hidden = 1 WHERE id = ?', [m[1]]);
    await audit(ctx, 'exam_hidden', 'exam', m[1], { title: row.title });
    return U.json({ ok: true, note: 'تم الإخفاء، البيانات لسه موجودة' });
  }

  // ---- questions
  if ((m = path.match(/^\/api\/admin\/exams\/([\w-]+)\/questions$/)) && method === 'POST') {
    const body = await U.readJson(ctx.req);
    const exam = await env.db.get('SELECT id FROM exams WHERE id = ?', [m[1]]);
    if (!exam) return U.fail(404, 'not_found', 'الامتحان غير موجود');
    const id = await insertQuestion(env, m[1], body);
    await audit(ctx, 'question_created', 'question', id, { exam_id: m[1] });
    return U.json({ ok: true, id }, 201);
  }
  if ((m = path.match(/^\/api\/admin\/questions\/([\w-]+)$/)) && method === 'PATCH') {
    const body = await U.readJson(ctx.req);
    const row = await env.db.get('SELECT * FROM questions WHERE id = ?', [m[1]]);
    if (!row) return U.fail(404, 'not_found', 'السؤال غير موجود');
    const merged = { ...row, ...body };
    await env.db.run('UPDATE questions SET prompt=?, kind=?, options=?, answer_index=?, accept=?, display=?, note=?, points=? WHERE id=?', [
      U.str(merged.prompt, 1000),
      ['mcq', 'tf', 'blank'].includes(merged.kind) ? merged.kind : row.kind,
      JSON.stringify(Array.isArray(merged.options) ? merged.options : JSON.parse(row.options || '[]')),
      U.int(merged.answer_index, row.answer_index),
      JSON.stringify(Array.isArray(merged.accept) ? merged.accept : JSON.parse(row.accept || '[]')),
      U.str(merged.display, 200),
      U.str(merged.note, 1000),
      U.int(merged.points, 1),
      m[1],
    ]);
    await audit(ctx, 'question_updated', 'question', m[1], {});
    return U.json({ ok: true });
  }
  if ((m = path.match(/^\/api\/admin\/questions\/([\w-]+)$/)) && method === 'DELETE') {
    const row = await env.db.get('SELECT exam_id FROM questions WHERE id = ?', [m[1]]);
    if (!row) return U.fail(404, 'not_found', 'السؤال غير موجود');
    await env.db.run('DELETE FROM questions WHERE id = ?', [m[1]]);
    await audit(ctx, 'question_deleted', 'question', m[1], { exam_id: row.exam_id });
    return U.json({ ok: true });
  }

  // ---- media
  if (path === '/api/admin/media' && method === 'GET') {
    const rows = await env.db.all('SELECT * FROM media ORDER BY kind, sort_order, title');
    return U.json({ media: rows });
  }
  if (path === '/api/admin/media' && method === 'PUT') {
    const title = U.str(q.get('title'), 200);
    const kind = q.get('kind') === 'video' ? 'video' : 'book';
    const subjectId = U.str(q.get('subject_id'), 40) || null;
    const mime = U.str(q.get('mime'), 100) || 'application/octet-stream';
    if (!title) throw bad('اكتب اسم الملف');
    const bytes = new Uint8Array(await ctx.req.arrayBuffer());
    if (bytes.length === 0) throw bad('الملف فاضي');
    if (bytes.length > 400 * 1024 * 1024) throw bad('الملف كبير زيادة');
    const id = U.newId('m');
    const key = `${kind}/${id}-${(U.str(q.get('filename'), 80) || 'file').replace(/[^\w.\-]/g, '_')}`;
    await env.files.put(key, bytes, mime);
    await env.db.run('INSERT INTO media (id,title,kind,storage_key,bytes,mime,subject_id,is_hidden,sort_order,created_at) VALUES (?,?,?,?,?,?,?,0,?,?)', [
      id, title, kind, key, bytes.length, mime, subjectId, U.int(q.get('sort_order'), 0), U.nowISO(),
    ]);
    await audit(ctx, 'media_uploaded', 'media', id, { title, kind, bytes: bytes.length });
    return U.json({ ok: true, id, bytes: bytes.length }, 201);
  }
  if ((m = path.match(/^\/api\/admin\/media\/([\w-]+)$/)) && method === 'PATCH') {
    const body = await U.readJson(ctx.req);
    const row = await env.db.get('SELECT * FROM media WHERE id = ?', [m[1]]);
    if (!row) return U.fail(404, 'not_found', 'الملف غير موجود');
    const title = body.title !== undefined ? U.str(body.title, 200) : row.title;
    const hidden = body.is_hidden !== undefined ? (U.bool(body.is_hidden) ? 1 : 0) : row.is_hidden;
    const subjectId = body.subject_id !== undefined ? (U.str(body.subject_id, 40) || null) : row.subject_id;
    await env.db.run('UPDATE media SET title=?, is_hidden=?, subject_id=? WHERE id=?', [title, hidden, subjectId, m[1]]);
    await audit(ctx, 'media_updated', 'media', m[1], { title, is_hidden: hidden });
    return U.json({ ok: true });
  }
  if ((m = path.match(/^\/api\/admin\/media\/([\w-]+)$/)) && method === 'DELETE') {
    const row = await env.db.get('SELECT title FROM media WHERE id = ?', [m[1]]);
    if (!row) return U.fail(404, 'not_found', 'الملف غير موجود');
    await env.db.run('UPDATE media SET is_hidden = 1 WHERE id = ?', [m[1]]);
    await audit(ctx, 'media_hidden', 'media', m[1], { title: row.title });
    return U.json({ ok: true });
  }

  // ---- audit
  if (path === '/api/admin/audit' && method === 'GET') {
    const limit = Math.min(U.int(q.get('limit'), 100), 500);
    const rows = await env.db.all('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?', [limit]);
    return U.json({ audit: rows });
  }

  return U.fail(404, 'not_found', 'المسار غير موجود');
}

async function insertQuestion(env, examId, body) {
  const kind = ['mcq', 'tf', 'blank'].includes(body.kind) ? body.kind : 'mcq';
  const id = U.str(body.id, 60) || U.newId('q');
  const sort = body.sort_order !== undefined ? U.int(body.sort_order, 0) : await nextSort(env, examId);
  await env.db.run(
    'INSERT INTO questions (id,exam_id,prompt,kind,options,answer_index,accept,display,note,points,sort_order) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    [
      id, examId, U.str(body.prompt, 1000), kind,
      JSON.stringify(Array.isArray(body.options) ? body.options : []),
      U.int(body.answer_index, 0),
      JSON.stringify(Array.isArray(body.accept) ? body.accept : []),
      U.str(body.display, 200), U.str(body.note, 1000), U.int(body.points, 1), sort,
    ],
  );
  return id;
}

async function nextSort(env, examId) {
  const row = await env.db.get('SELECT COALESCE(MAX(sort_order),0)+1 AS n FROM questions WHERE exam_id = ?', [examId]);
  return row ? row.n : 1;
}
