// منصة تاريخي — الواجهة. كل الصلاحيات والحسابات والتصحيح على السيرفر؛
// المتصفح معه كوكي جلسة بس، ومفيش أي مفتاح بيكتب في قاعدة البيانات.

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
const state = { user: null, csrf: null, enrolled: [] };

// ------------------------------------------------------------------ helpers

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function cookie(name) {
  const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]) : '';
}

async function api(method, path, body, opts = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const csrf = cookie('tk_csrf');
  if (csrf && method !== 'GET') headers['x-csrf-token'] = csrf;
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' });
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = { message: text }; }
  if (!res.ok) {
    const err = new Error((data && data.message) || 'حصل خطأ');
    err.status = res.status;
    err.code = data && data.error;
    throw err;
  }
  return data;
}

let toastTimer = null;
function toast(msg, isErr = false) {
  toastEl.textContent = msg;
  toastEl.className = 'toast' + (isErr ? ' err' : '');
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 3800);
}

const fmtDate = (iso) => {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' });
  } catch { return ''; }
};

const nav = (hash) => { location.hash = hash; };

function loading() { app.className = ''; app.innerHTML = '<div class="loading">لحظة…</div>'; }

// ------------------------------------------------------------------ shell

function topbar(active) {
  const links = [
    ['#/', 'الرئيسية', 'home'],
    ['#/results', 'نتايجي', 'results'],
    ['#/library', 'المكتبة', 'library'],
  ];
  if (state.user && state.user.role === 'owner') links.push(['#/admin', 'الإدارة', 'admin']);
  return `
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="#/">
        <img src="/assets/icon-32.png" alt="">
        <span><b>منصة تاريخي</b><small>امتحانات ومحاضرات</small></span>
      </a>
      <nav class="topnav">
        ${links.map(([href, label, key]) => `<a href="${href}" class="${active === key ? 'active' : ''}">${label}</a>`).join('')}
        <a href="#/account" class="${active === 'account' ? 'active' : ''}">${esc((state.user && state.user.name) || 'حسابي')}</a>
        <button type="button" id="logout">خروج</button>
      </nav>
    </div>
  </header>`;
}

function paint(active, html) {
  app.className = '';
  app.innerHTML = topbar(active) + `<main class="page">${html}</main>`;
  const out = document.getElementById('logout');
  if (out) out.onclick = async () => {
    try { await api('POST', '/api/auth/logout', {}); } catch {}
    state.user = null;
    nav('#/auth');
  };
}

// ------------------------------------------------------------------ auth view

function authView(mode = 'login') {
  app.className = '';
  app.innerHTML = `
  <div class="auth">
    <div class="auth-art">
      <div class="art-glow"></div>
      <div class="art-copy art-enter">
        <div class="art-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="#eaf6f1" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 6.5C10.4 5.2 8.2 4.6 5.5 4.6c-.9 0-1.7.1-2.5.3v13.4c.8-.2 1.6-.3 2.5-.3 2.7 0 4.9.6 6.5 1.9"/>
            <path d="M12 6.5c1.6-1.3 3.8-1.9 6.5-1.9.9 0 1.7.1 2.5.3v13.4c-.8-.2-1.6-.3-2.5-.3-2.7 0-4.9.6-6.5 1.9"/>
            <path d="M12 6.5v13.4"/>
          </svg>
        </div>
        <h1>منصة تاريخي</h1>
        <div class="art-rule"></div>
        <p>محاضرات وامتحانات التاريخ في مكان واحد: سبع مواد، امتحانات بتصحّح على السيرفر، وكتب وفيديوهات محفوظة.</p>
      </div>
    </div>
    <div class="auth-form">
      <div class="auth-card">
        <div class="brandline">
          <img src="/assets/icon-180.png" alt="">
          <div><b style="font-family:var(--font-head)">منصة تاريخي</b><div class="muted tiny">دخول الطلاب والمدرس</div></div>
        </div>
        <div class="tabs-switch">
          <button type="button" data-mode="login" class="${mode === 'login' ? 'on' : ''}">دخول</button>
          <button type="button" data-mode="signup" class="${mode === 'signup' ? 'on' : ''}">حساب جديد</button>
        </div>
        <div id="auth-error"></div>
        <form id="auth-form">
          ${mode === 'signup' ? `
          <div class="field"><label for="name">الاسم بالكامل</label><input id="name" name="name" type="text" autocomplete="name" required></div>
          <div class="field"><label for="phone">رقم الموبايل (اختياري)</label><input id="phone" name="phone" type="tel" autocomplete="tel"></div>` : ''}
          <div class="field"><label for="username">اسم المستخدم</label><input id="username" name="username" type="text" autocomplete="username" required placeholder="حروف إنجليزي أو أرقام"></div>
          <div class="field"><label for="password">كلمة السر</label><input id="password" name="password" type="password" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" required></div>
          <div class="field" id="totp-field" hidden><label for="totp">كود المصادقة (6 أرقام) أو كود استرجاع</label><input id="totp" name="totp" type="text" inputmode="numeric" autocomplete="one-time-code" placeholder="123456"></div>
          <button class="btn" style="width:100%" type="submit">${mode === 'signup' ? 'أنشئ الحساب' : 'دخول'}</button>
        </form>
        <p class="muted tiny center" style="margin-top:14px">
          <a href="#/reset">نسيت كلمة السر؟</a>
        </p>
      </div>
    </div>
  </div>`;

  app.querySelectorAll('[data-mode]').forEach((b) => {
    b.onclick = () => authView(b.dataset.mode);
  });
  const form = document.getElementById('auth-form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const body = { username: fd.get('username'), password: fd.get('password') };
    const otp = String(fd.get('totp') || '').trim();
    if (otp) {
      if (/^\d{6}$/.test(otp)) body.totp = otp; else body.recovery = otp;
    }
    if (mode === 'signup') {
      body.name = fd.get('name');
      body.phone = fd.get('phone') || undefined;
    }
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const data = await api('POST', mode === 'signup' ? '/api/auth/signup' : '/api/auth/login', body);
      state.user = data.user;
      nav('#/');
    } catch (err) {
      if (err.code === 'totp_required') {
        const field = document.getElementById('totp-field');
        if (field) { field.hidden = false; const input = document.getElementById('totp'); if (input) input.focus(); }
      }
      document.getElementById('auth-error').innerHTML = `<div class="error-box">${esc(err.message)}</div>`;
      btn.disabled = false;
    }
  };
}

function resetView() {
  app.className = '';
  app.innerHTML = `
  <div class="auth">
    <div class="auth-art"><div class="art-copy"><h1>كلمة سر جديدة</h1><p>المدرس بيديك كود، والكود بيشتغل مرة واحدة وبيقفل كل الجلسات القديمة.</p></div></div>
    <div class="auth-form">
      <div class="auth-card">
        <h2 style="margin-bottom:14px">استعادة الحساب</h2>
        <div id="reset-error"></div>
        <form id="reset-form">
          <div class="field"><label for="username">اسم المستخدم</label><input id="username" name="username" required></div>
          <div class="field"><label for="code">الكود من المدرس</label><input id="code" name="code" required placeholder="مثال: A1B2C3D4"></div>
          <div class="field"><label for="password">كلمة السر الجديدة</label><input id="password" name="password" type="password" required></div>
          <button class="btn" style="width:100%" type="submit">غيّر كلمة السر</button>
        </form>
        <p class="muted tiny center" style="margin-top:14px"><a href="#/auth">رجوع للدخول</a></p>
      </div>
    </div>
  </div>`;
  const form = document.getElementById('reset-form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      await api('POST', '/api/auth/reset', { username: fd.get('username'), code: fd.get('code'), password: fd.get('password') });
      toast('تم تغيير كلمة السر، ادخل بالجديدة');
      nav('#/auth');
    } catch (err) {
      document.getElementById('reset-error').innerHTML = `<div class="error-box">${esc(err.message)}</div>`;
    }
  };
}

// ------------------------------------------------------------------ home

async function homeView() {
  paint('home', '<div class="loading">لحظة…</div>');
  const [{ subjects }, me, lib] = await Promise.all([api('GET', '/api/subjects'), api('GET', '/api/me'), api('GET', '/api/library')]);
  state.enrolled = me.enrolled || [];
  const enrolledIds = new Set(state.enrolled.map((s) => s.id));
  const totalExams = subjects.reduce((s, x) => s + x.exams, 0);
  const allMedia = (lib && lib.items) || [];
  const nVideos = allMedia.filter((m) => m.kind === 'video').length;
  const nBooks = allMedia.filter((m) => m.kind === 'book').length;
  const mediaCount = (sid) => allMedia.filter((m) => m.subject_id === sid).length;
  paint('home', `
    <div class="page-head">
      <div>
        <div class="eyebrow">أهلاً بيك</div>
        <h1>${esc(state.user.name)}</h1>
        <p>${subjects.length} مواد · ${totalExams} امتحان · ${nVideos} فيديو · ${nBooks} كتاب</p>
      </div>
      <a class="btn sm" href="#/library">شوف الفيديوهات والكتب (${nVideos + nBooks})</a>
    </div>
    <div class="grid cols-3">
      ${subjects.map((s) => `
        <a class="tile" href="#/subject/${esc(s.id)}">
          <div class="tile-title">${esc(s.title)}</div>
          <div class="tile-meta"><span>${s.exams} امتحان</span><span>${s.questions} سؤال</span><span>${mediaCount(s.id)} فيديو/كتاب</span></div>
          <div class="tile-foot">
            ${enrolledIds.has(s.id) ? '<span class="badge">مشترك</span>' : '<span class="badge grey">لسه مشتركت</span>'}
            <span class="spacer"></span>
            <span class="badge gold">افتح</span>
          </div>
        </a>`).join('')}
    </div>
    <p class="footer-note">كل حاجة محفوظة على السيرفر — مفيش حد يقدر يمسحها من المتصفح.</p>
  `);
}

// ------------------------------------------------------------------ subject

async function subjectView(id) {
  paint('home', '<div class="loading">لحظة…</div>');
  const [{ subjects }, { exams }, { items }, me] = await Promise.all([
    api('GET', '/api/subjects'),
    api('GET', `/api/exams?subject=${encodeURIComponent(id)}`),
    api('GET', '/api/library'),
    api('GET', '/api/me'),
  ]);
  const subject = subjects.find((s) => s.id === id);
  if (!subject) return nav('#/');
  const enrolled = (me.enrolled || []).some((s) => s.id === id);
  const media = items.filter((m) => m.subject_id === id);
  paint('home', `
    <div class="page-head">
      <div>
        <div class="eyebrow">مادة</div>
        <h1>${esc(subject.title)}</h1>
        <p>${exams.length} امتحان · ${media.length} ملف في المكتبة</p>
      </div>
      ${enrolled ? '<span class="badge">مشترك</span>' : `<button class="btn" id="enroll">اشترك في المادة</button>`}
    </div>
    <div class="grid cols-2">
      ${exams.length ? exams.map((e) => `
        <a class="tile" href="#/exam/${esc(e.id)}">
          <div class="tile-title">${esc(e.title)}</div>
          <div class="tile-meta"><span>${e.question_count} سؤال</span><span>${e.duration_minutes} دقيقة</span></div>
          <div class="tile-foot">
            ${e.best_score != null ? `<span class="badge">أحسن نتيجة ${e.best_score}/${e.best_total || '—'}</span>` : '<span class="badge grey">لسه ما امتحنتوش</span>'}
            <span class="spacer"></span><span class="badge gold">ابدأ</span>
          </div>
        </a>`).join('') : '<div class="empty card">مفيش امتحانات في المادة دي لسه.</div>'}
    </div>
    ${media.length ? `
      <h2 style="margin:26px 0 12px">مكتبة المادة</h2>
      <div class="grid cols-2">
        ${media.map((m) => `
          <a class="tile" href="#/watch/${encodeURIComponent(m.id)}">
            <div class="tile-title">${esc(m.title)}</div>
            <div class="tile-meta"><span>${m.kind === 'book' ? 'كتاب PDF' : 'فيديو'}</span></div>
            <div class="tile-foot"><span class="badge ${m.kind === 'book' ? 'gold' : ''}">${m.kind === 'book' ? 'افتح الكتاب' : 'شغّل الفيديو'}</span></div>
          </a>`).join('')}
      </div>` : ''}
  `);
  const btn = document.getElementById('enroll');
  if (btn) btn.onclick = async () => {
    try { await api('POST', '/api/enroll', { subject_id: id }); toast('تم الاشتراك'); subjectView(id); }
    catch (err) { toast(err.message, true); }
  };
}

// ------------------------------------------------------------------ exam

let examTimer = null;

async function examView(id) {
  paint('home', '<div class="loading">بنجهز الامتحان…</div>');
  let data;
  try {
    data = await api('POST', `/api/exams/${id}/start`, {});
  } catch (err) {
    if (err.status === 403 || err.status === 404 || err.status === 409) {
      return paint('home', `<div class="card center"><h2>مش قادر أفتح الامتحان</h2><p class="muted">${esc(err.message)}</p><a class="btn" href="#/">رجوع</a></div>`);
    }
    throw err;
  }
  const { attempt, exam, questions } = data;
  const answers = {};
  const total = questions.length;

  app.className = '';
  app.innerHTML = topbar('home') + `
  <div class="exam-head">
    <div class="inner">
      <div class="timer" id="timer">--:--</div>
      <div class="progress"><i id="prog"></i></div>
      <span class="muted tiny" id="counter" dir="ltr">0 / ${total}</span>
    </div>
  </div>
  <main class="page" style="padding-top:0">
    <div class="page-head"><div><div class="eyebrow">${esc(exam.title)}</div><h1 style="font-size:1.3rem">${total} سؤال</h1></div></div>
    <div id="questions">
      ${questions.map((q, i) => `
        <div class="card qcard" data-qid="${esc(q.id)}">
          <div class="qnum">سؤال ${i + 1} من ${total}</div>
          <div class="qprompt">${esc(q.prompt)}</div>
          ${q.kind === 'blank'
            ? `<input class="blank-input" type="text" data-blank="${esc(q.id)}" placeholder="اكتب الإجابة" autocomplete="off">`
            : `<div class="choices">
                 ${q.options.map((opt, oi) => `
                   <label class="choice" data-oi="${oi}">
                     <input type="radio" name="q_${esc(q.id)}" value="${oi}" data-mcq="${esc(q.id)}">
                     <span>${esc(opt)}</span>
                   </label>`).join('')}
               </div>`}
        </div>`).join('')}
    </div>
    <div class="card center" style="max-width:860px;margin:0 auto">
      <p class="muted tiny" id="submit-hint">لسه فاضل ${total} سؤال</p>
      <button class="btn" id="submit-exam">سلّم الامتحان</button>
    </div>
  </main>`;

  const out = document.getElementById('logout');
  if (out) out.onclick = async () => { try { await api('POST', '/api/auth/logout', {}); } catch {} location.hash = '#/auth'; };

  const updateProgress = () => {
    const answered = Object.keys(answers).filter((k) => answers[k] !== undefined && answers[k] !== '').length;
    document.getElementById('counter').textContent = `${answered} / ${total}`;
    document.getElementById('prog').style.width = `${(answered / total) * 100}%`;
    document.getElementById('submit-hint').textContent = answered === total ? 'جاوبت على كل الأسئلة' : `لسه فاضل ${total - answered} سؤال`;
  };

  app.querySelectorAll('[data-mcq]').forEach((input) => {
    input.onchange = () => {
      answers[input.dataset.mcq] = Number(input.value);
      app.querySelectorAll(`[data-qid="${CSS.escape(input.dataset.mcq)}"] .choice`).forEach((c) => c.classList.remove('sel'));
      input.closest('.choice').classList.add('sel');
      updateProgress();
    };
  });
  app.querySelectorAll('[data-blank]').forEach((input) => {
    input.oninput = () => { answers[input.dataset.blank] = input.value.trim(); updateProgress(); };
  });

  const endsAt = new Date(attempt.ends_at).getTime();
  const tick = () => {
    const left = Math.max(0, endsAt - Date.now());
    const m = Math.floor(left / 60000);
    const s = Math.floor((left % 60000) / 1000);
    const el = document.getElementById('timer');
    if (!el) return;
    el.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    el.classList.toggle('low', left < 5 * 60000);
    if (left <= 0) { clearInterval(examTimer); submit(true); }
  };
  clearInterval(examTimer);
  examTimer = setInterval(tick, 1000);
  tick();

  let submitting = false;
  async function submit(auto = false) {
    if (submitting) return;
    const answered = Object.keys(answers).filter((k) => answers[k] !== undefined && answers[k] !== '').length;
    if (!auto && answered < total && !confirm(`فاضل ${total - answered} سؤال من غير إجابة. تسلّم كده؟`)) return;
    submitting = true;
    const btn = document.getElementById('submit-exam');
    if (btn) { btn.disabled = true; btn.textContent = 'بنسلّم…'; }
    try {
      const res = await api('POST', `/api/attempts/${attempt.id}/submit`, { answers });
      clearInterval(examTimer);
      sessionStorage.setItem('lastResult', JSON.stringify({ ...res, exam_title: exam.title, attempt_id: attempt.id }));
      nav(`#/attempt/${attempt.id}`);
    } catch (err) {
      toast(err.message, true);
      submitting = false;
      if (btn) { btn.disabled = false; btn.textContent = 'سلّم الامتحان'; }
    }
  }
  document.getElementById('submit-exam').onclick = () => submit(false);
}

// ------------------------------------------------------------------ result

async function resultView(attemptId) {
  paint('home', '<div class="loading">بنحسب…</div>');
  let result = null;
  try {
    const cached = JSON.parse(sessionStorage.getItem('lastResult') || 'null');
    if (cached && cached.attempt_id === attemptId && cached.review) result = cached;
  } catch {}
  let meta;
  try {
    meta = await api('GET', `/api/attempts/${attemptId}`);
  } catch (err) {
    return paint('home', `<div class="card center"><h2>مش لاقي المحاولة</h2><p class="muted">${esc(err.message)}</p><a class="btn" href="#/results">نتايجي</a></div>`);
  }
  const a = meta.attempt;
  const percent = result ? result.percent : a.percent;
  const review = result ? result.review : null;
  paint('results', `
    <div class="card center" style="max-width:620px;margin:0 auto 18px">
      <div class="score-ring" style="--p:${percent}"><span>${percent}%</span></div>
      <h2>${esc(a.exam_title || (result && result.exam_title) || 'النتيجة')}</h2>
      <p class="muted">${result ? `${result.score} من ${result.total}` : `${a.score} من ${a.total}`} · النجاح من ${(result && result.pass_mark) || 60}%</p>
      ${percent >= 60 ? '<span class="badge">ناجح</span>' : '<span class="badge danger">محتاج مراجعة</span>'}
      ${(result && result.overtime) || a.overtime ? '<span class="badge gold">تسليم متأخر</span>' : ''}
      <div class="row center" style="justify-content:center;margin-top:16px">
        <a class="btn ghost" href="#/results">كل نتايجي</a>
        <a class="btn" href="#/">الرئيسية</a>
      </div>
    </div>
    ${review ? `
      <h2 style="max-width:860px;margin:0 auto 12px">مراجعة الأسئلة</h2>
      <div class="stack" style="max-width:860px;margin:0 auto">
        ${review.map((r, i) => `
          <div class="review-item ${r.correct ? 'ok' : 'bad'}">
            <div class="tiny muted">سؤال ${i + 1}</div>
            <div style="font-weight:600;margin:2px 0 6px">${esc(r.prompt)}</div>
            <div class="ans">إجابتك: ${esc(r.your_answer == null ? 'مفيش' : r.your_answer)} ${r.correct ? '✓' : ''}</div>
            ${r.correct ? '' : `<div class="ans">الإجابة الصح: ${esc(r.correct_answer)}</div>`}
            ${r.note ? `<div class="ans tiny" style="margin-top:4px">${esc(r.note)}</div>` : ''}
          </div>`).join('')}
      </div>` : '<p class="muted center">المراجعة بتظهر بعد التسليم على طول. لو رجعت للصفحة بعدين هتلاقي الدرجة بس.</p>'}
  `);
}

// ------------------------------------------------------------------ results list

async function resultsView() {
  paint('results', '<div class="loading">لحظة…</div>');
  const { results } = await api('GET', '/api/my/results');
  paint('results', `
    <div class="page-head"><div><div class="eyebrow">سجلّي</div><h1>نتايجي</h1><p>${results.length} محاولة</p></div></div>
    ${results.length ? `
    <div class="table-wrap">
      <table>
        <thead><tr><th>الامتحان</th><th>المادة</th><th>الدرجة</th><th>النسبة</th><th>التاريخ</th><th></th></tr></thead>
        <tbody>
          ${results.map((r) => `
            <tr>
              <td>${esc(r.exam_title)}</td>
              <td class="muted">${esc(r.subject_title)}</td>
              <td>${r.score} / ${r.total}</td>
              <td><span class="badge ${r.percent >= 60 ? '' : 'danger'}">${r.percent}%</span></td>
              <td class="muted tiny">${fmtDate(r.submitted_at)}</td>
              <td><a class="linkbtn" href="#/attempt/${esc(r.id)}">التفاصيل</a></td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>` : '<div class="empty card"><h3>لسه مفيش نتايج</h3><p class="muted">ابدأ أول امتحان من الرئيسية.</p></div>'}
  `);
}

// ------------------------------------------------------------------ library

async function libraryView() {
  paint('library', '<div class="loading">لحظة…</div>');
  const [{ items }, me] = await Promise.all([api('GET', '/api/library'), api('GET', '/api/me')]);
  const enrolledIds = new Set(((me && me.enrolled) || []).map((s) => s.id));
  const books = items.filter((i) => i.kind === 'book');
  const videos = items.filter((i) => i.kind === 'video');
  paint('library', `
    <div class="page-head"><div><div class="eyebrow">المكتبة</div><h1>الكتب والفيديوهات</h1><p>${books.length} كتاب · ${videos.length} فيديو</p></div></div>
    <h2 style="margin-bottom:12px">الفيديوهات <span class="muted tiny">(${videos.length})</span></h2>
    <div class="grid cols-3">
      ${videos.map((m) => `
        <a class="tile" href="#/watch/${encodeURIComponent(m.id)}">
          <div class="tile-title">${esc(m.title)}</div>
          <div class="tile-meta"><span>${esc(m.subject_title || '')}</span></div>
          <div class="tile-foot">${enrolledIds.has(m.subject_id) ? '' : '<span class="badge grey">محتاج اشتراك</span>'}<span class="spacer"></span><span class="badge">فيديو</span></div>
        </a>`).join('') || '<div class="empty card">مفيش فيديوهات.</div>'}
    </div>
    <h2 style="margin:26px 0 12px">الكتب <span class="muted tiny">(${books.length})</span></h2>
    <div class="grid cols-3">
      ${books.map((m) => `
        <a class="tile" href="#/watch/${encodeURIComponent(m.id)}">
          <div class="tile-title">${esc(m.title)}</div>
          <div class="tile-meta"><span>${esc(m.subject_title || '')}</span></div>
          <div class="tile-foot">${enrolledIds.has(m.subject_id) ? '' : '<span class="badge grey">محتاج اشتراك</span>'}<span class="spacer"></span><span class="badge gold">PDF</span></div>
        </a>`).join('') || '<div class="empty card">مفيش كتب.</div>'}
    </div>
  `);
}

// ------------------------------------------------------------------ watch

async function watchView(id) {
  paint('library', '<div class="loading">بنجهز الرابط…</div>');
  let item = {};
  try {
    const { items } = await api('GET', '/api/library');
    item = (items || []).find((m) => m.id === id) || {};
  } catch { /* the link call below reports the real problem */ }
  let link;
  try {
    link = await api('POST', '/api/media/link', { media_id: id });
  } catch (err) {
    const needEnroll = err.status === 403 && item.subject_id;
    paint('library', `
      <div class="card center">
        <h2>${needEnroll ? 'الملف ده جوه مادة لسه مشتركت فيها' : 'مش قادر أفتح الملف'}</h2>
        <p class="muted">${esc(err.message)}</p>
        ${needEnroll ? `<button class="btn" id="enroll-then-watch">اشترك في ${esc(item.subject_title || 'المادة')} وشغّل الملف</button>` : ''}
        <p style="margin-top:14px"><a class="btn ghost sm" href="#/library">رجوع للمكتبة</a></p>
      </div>`);
    const eb = document.getElementById('enroll-then-watch');
    if (eb) eb.onclick = async () => {
      eb.disabled = true;
      try { await api('POST', '/api/enroll', { subject_id: item.subject_id }); toast('تم الاشتراك'); watchView(id); }
      catch (e2) { eb.disabled = false; toast(e2.message, true); }
    };
    return;
  }
  paint('library', `
    <div class="page-head"><div><div class="eyebrow">${link.kind === 'book' ? 'كتاب' : 'فيديو'}</div><h1>${esc(link.title)}</h1>
      <p class="muted tiny">الرابط ده صالح ١٠ دقايق وبعدها بيتقفل لوحده.</p></div>
      <a class="btn ghost sm" href="${esc(link.url)}" target="_blank" rel="noopener">افتح في تاب جديد</a></div>
    ${link.kind === 'book'
      ? `<iframe src="${esc(link.url)}" style="width:100%;height:75vh;border:1px solid var(--line);border-radius:16px;background:#fff" title="${esc(link.title)}"></iframe>`
      : `<video src="${esc(link.url)}" controls autoplay playsinline style="width:100%;max-height:75vh;border-radius:16px;background:#000"></video>`}
  `);
}

// ------------------------------------------------------------------ account

async function accountView() {
  paint('account', '<div class="loading">لحظة…</div>');
  const me = await api('GET', '/api/me');
  paint('account', `
    <div class="page-head"><div><div class="eyebrow">حسابي</div><h1>${esc(me.user.name)}</h1><p>@${esc(me.user.username)} · ${me.user.role === 'owner' ? 'المدرس' : 'طالب'}</p></div></div>
    <div class="grid cols-2">
      <div class="card">
        <h2>تغيير كلمة السر</h2>
        <p class="muted tiny">لما تغيّرها، كل الأجهزة التانية بتخرج تلقائي.</p>
        <div id="pw-msg"></div>
        <form id="pw-form">
          <div class="field"><label>كلمة السر الحالية</label><input type="password" name="current" required></div>
          <div class="field"><label>كلمة السر الجديدة</label><input type="password" name="next" required></div>
          <button class="btn" type="submit">حفظ</button>
        </form>
      </div>
      <div class="card">
        <h2>المواد المشترك فيها</h2>
        ${me.enrolled.length ? `<div class="stack" style="margin-top:10px">${me.enrolled.map((s) => `<a class="tile tight" href="#/subject/${esc(s.id)}"><div class="tile-title">${esc(s.title)}</div></a>`).join('')}</div>` : '<p class="muted">مشتركتش في مواد لسه.</p>'}
      </div>
    </div>
  `);
  document.getElementById('pw-form').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api('POST', '/api/auth/password', { current: fd.get('current'), next: fd.get('next') });
      document.getElementById('pw-msg').innerHTML = '<div class="ok-box">تم التغيير، وكل الجلسات القديمة اتقفلت.</div>';
      e.target.reset();
    } catch (err) {
      document.getElementById('pw-msg').innerHTML = `<div class="error-box">${esc(err.message)}</div>`;
    }
  };
}

// ------------------------------------------------------------------ router

const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const routes = [
  [/^#?\/?$/, () => (state.user ? homeView() : authView('login'))],
  [/^#\/auth$/, () => authView('login')],
  [/^#\/reset$/, () => resetView()],
  [/^#\/subject\/([^/]+)$/, (m) => subjectView(dec(m[1]))],
  [/^#\/exam\/([^/]+)$/, (m) => examView(dec(m[1]))],
  [/^#\/attempt\/([^/]+)$/, (m) => resultView(dec(m[1]))],
  [/^#\/results$/, () => resultsView()],
  [/^#\/library$/, () => libraryView()],
  [/^#\/watch\/([^/]+)$/, (m) => watchView(dec(m[1]))],
  [/^#\/account$/, () => accountView()],
  [/^#\/admin$/, () => (window.adminView ? window.adminView(paint, api, state, toast, esc) : paint('admin', '<div class="card">الإدارة مش محمّلة.</div>'))],
];

async function route() {
  clearInterval(examTimer);
  const hash = location.hash || '#/';
  if (!state.user && hash !== '#/auth' && hash !== '#/reset' && hash !== '#/') {
    return authView('login');
  }
  for (const [re, fn] of routes) {
    const m = hash.match(re);
    if (m) {
      try { await fn(m); } catch (err) {
        if (err.status === 401) { state.user = null; return authView('login'); }
        console.error(err);
        paint('home', `<div class="card center"><h2>حصل خطأ</h2><p class="muted">${esc(err.message)}</p><a class="btn" href="#/">رجوع</a></div>`);
      }
      return;
    }
  }
  nav('#/');
}

async function boot() {
  try {
    const me = await api('GET', '/api/me');
    state.user = me.user;
  } catch { state.user = null; }
  window.addEventListener('hashchange', route);
  await route();
}

boot();
