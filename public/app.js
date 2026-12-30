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

// أرقام عربية هندية زي المنصة القديمة
const AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const ar = (n) => String(n == null ? 0 : n).replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]);
// نفس صيغة العدد في المنصة القديمة
const qWord = (n) => `${ar(n)} ${n >= 3 && n <= 10 ? 'أسئلة' : 'سؤالًا'}`;
// حجم الملف بصيغة القديم: ١٠ ميجا / ٨.٣ ميجا
const mbLabel = (bytes) => {
  const mb = bytes / (1024 * 1024);
  const txt = mb >= 10 ? String(Math.round(mb)) : (Math.round(mb * 10) / 10).toString();
  return `${ar(txt)} ميجا`;
};

// رسم كل مادة: نفس خطوط المنصة القديمة، مرسومة بالكود ومفيش أي طلب خارجي
const SUBJECT_MOTIFS = {
  arab: '<path d="M20 30a12 12 0 0 1 24 0"/><path d="M32 18v-5"/><path d="M32 9.6a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6"/><path d="M21 30l-3 5v11h28V35l-3-5"/><path d="M23 38a2.1 2.1 0 0 0 4.2 0"/><path d="M29.9 38a2.1 2.1 0 0 0 4.2 0"/><path d="M36.8 38a2.1 2.1 0 0 0 4.2 0"/><path d="M28 46v-7a4 4 0 0 1 8 0v7"/><path d="M12 46h40"/>',
  europe: '<path d="M12 26l20-13 20 13"/><path d="M10 26h44"/><path d="M32 19.8a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6"/><path d="M18 27.4v2"/><path d="M26 27.4v2"/><path d="M34 27.4v2"/><path d="M42 27.4v2"/><path d="M16 30h32"/><path d="M18 30v14"/><path d="M27.5 30v14"/><path d="M36.5 30v14"/><path d="M46 30v14"/><path d="M16.2 32h3.6"/><path d="M25.7 32h3.6"/><path d="M34.7 32h3.6"/><path d="M44.2 32h3.6"/><path d="M13 44h38"/><path d="M9 48h46"/>',
  west: '<path d="M9 48V33c0-9.5 4.5-15 11-15s11 5.5 11 15v15"/><path d="M14 30l-2.4-2"/><path d="M20 23.5l-1.4-2.6"/><path d="M26 30l2.4-2"/><path d="M31 40h25"/><path d="M37 40V22"/><path d="M51 40V22"/><path d="M34.4 22h5.2"/><path d="M48.4 22h5.2"/><path d="M37 40v8"/><path d="M51 40v8"/><path d="M37 22c2.5 7 4.5 10 7 10s4.5-3 7-10"/><path d="M40.6 26v14"/><path d="M47.4 26v14"/><path d="M7 48h51"/>',
  active: '<path d="M13 44c6.5-3.2 12.5-3.2 19 0v10c-6.5-3.2-12.5-3.2-19 0z"/><path d="M51 44c-6.5-3.2-12.5-3.2-19 0v10c6.5-3.2 12.5-3.2 19 0z"/><path d="M32 44v10"/><path d="M18 47v4.5"/><path d="M23 46.2v4.5"/><path d="M41 46.2v4.5"/><path d="M46 47v4.5"/><path d="M24 27a8 8 0 1 1 16 0c0 2.6-1.2 4-2.4 5.4-.6.7-1 1.6-1 2.5V36h-9.2v-1.1c0-.9-.4-1.8-1-2.5C25.2 31 24 29.6 24 27z"/><path d="M28 38h8"/><path d="M29 41h6"/><path d="M17 20l-2-3"/><path d="M47 20l2-3"/><path d="M32 14v-4"/>',
  maghreb: '<path d="M24 48c-3-2-5-5.5-5-9.5C19 31 24.8 25 32 25s13 6 13 13.5c0 4-2 7.5-5 9.5"/><path d="M32 25v-3"/><path d="M32 18.5a2.1 2.1 0 1 1 0 4.2 2.1 2.1 0 0 1 0-4.2"/><path d="M27 48v-7a5 5 0 0 1 10 0v7"/><path d="M14 48h36"/><path d="M20 33.5l3 3"/><path d="M44 33.5l-3 3"/>',
  africa: '<path d="M22 50c2-4 3-8 3-13 0-3 3-5 7-5s7 2 7 5c0 5 1 9 3 13"/><path d="M22 50h20"/><path d="M32 32l-7-6"/><path d="M32 32v-7"/><path d="M32 32l7-6"/><path d="M13 24c0-4 3-7 7-8 2-4 6-6 12-6s10 2 12 6c4 1 7 4 7 8"/><path d="M13 24c5-2 12-3 19-3s14 1 19 3"/><path d="M21 20a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6"/><path d="M32 17a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6"/><path d="M43 20a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6"/><path d="M14 50h36"/>',
  asia: '<path d="M12 44h40"/><path d="M16 44V32c0-2.6 2-4.6 4.6-4.6h22.8c2.6 0 4.6 2 4.6 4.6v12"/><path d="M22 27.4l-3-6"/><path d="M42 27.4l3-6"/><path d="M18 21.4h28"/><path d="M32 21.4V14"/><path d="M32 14a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4"/><path d="M26 44v-6h12v6"/><path d="M8 48h48"/>'
};

function motif(id) {
  const paths = SUBJECT_MOTIFS[id];
  if (!paths) return '';
  return `<span class="row-motif" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${paths}</svg></span>`;
}

function chev(on) {
  return `<span class="chev ${on || 'is-open'}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5 8 12 15 19"/></svg></span>`;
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

function syncShell(active) {
  document.body.classList.toggle('is-app', !!state.user);
  document.querySelectorAll('#nav .navlink').forEach((a) => {
    const href = a.getAttribute('href');
    const key = href === '#/' ? 'home' : href.replace('#/', '');
    a.classList.toggle('is-on', key === active);
  });
  const nm = document.getElementById('side-nm');
  if (nm) {
    const name = state.user ? state.user.name : 'زائر';
    nm.innerHTML = `${esc(name)}<small>${state.user && state.user.role === 'owner' ? 'المدرس' : 'طالب'}</small>`;
  }
  const dn = document.getElementById('drawer-nm');
  if (dn) dn.innerHTML = document.getElementById('side-nm') ? document.getElementById('side-nm').innerHTML : '';
  const adminLink = document.getElementById('admin-link');
  if (adminLink) adminLink.hidden = !(state.user && state.user.role === 'owner');
  const av = state.user && state.user.avatar;
  [['side-av'], ['drawer-av']].forEach(([id]) => {
    const el = document.getElementById(id);
    if (el) { if (av) { el.src = av; el.hidden = false; } else { el.hidden = true; el.removeAttribute('src'); } }
  });
}

function wireShell() {
  wireTheme();
  const out = document.getElementById('side-out');
  if (out) out.onclick = doLogout;
  document.querySelectorAll('[data-out]').forEach((b) => { b.onclick = doLogout; });
  const menu = document.getElementById('menu');
  const drawer = document.getElementById('drawer');
  const scrim = document.getElementById('scrim');
  const close = () => {
    if (drawer) { drawer.classList.remove('is-open'); drawer.setAttribute('aria-hidden', 'true'); }
    if (scrim) scrim.hidden = true;
    if (menu) menu.setAttribute('aria-expanded', 'false');
  };
  const bell = document.getElementById('bell');
  const notif = document.getElementById('notif');
  const closeNotif = () => { if (notif) notif.hidden = true; if (bell) bell.setAttribute('aria-expanded', 'false'); };
  if (bell && notif && !bell.dataset.wired) {
    bell.dataset.wired = '1';
    bell.onclick = async () => {
      const open = notif.hidden;
      notif.hidden = !open;
      bell.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) await fillNotifications();
    };
    const nc = document.getElementById('notif-close');
    if (nc) nc.onclick = closeNotif;
  }
  if (menu && drawer && !menu.dataset.wired) {
    menu.dataset.wired = '1';
    menu.onclick = () => {
      const open = !drawer.classList.contains('is-open');
      drawer.classList.toggle('is-open', open);
      drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
      if (scrim) scrim.hidden = !open;
      menu.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    if (scrim) scrim.onclick = close;
    drawer.querySelectorAll('a').forEach((a) => a.addEventListener('click', close));
  }
}

// ------------------------------------------------------------------ theme

const THEME_KEY = 'theme';
const systemTheme = () => (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
const currentTheme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

function applyTheme(theme, persist) {
  document.documentElement.dataset.theme = theme;
  if (persist) { try { localStorage.setItem(THEME_KEY, theme); } catch {} }
  const label = theme === 'light' ? 'الوضع الليلي' : 'الوضع النهاري';
  document.querySelectorAll('#theme-toggle span').forEach((el) => { el.textContent = label; });
}

function wireTheme() {
  const flip = () => applyTheme(currentTheme() === 'light' ? 'dark' : 'light', true);
  ['theme-toggle', 'theme-toggle-m'].forEach((id) => {
    const el = document.getElementById(id);
    if (el && !el.dataset.wired) { el.dataset.wired = '1'; el.onclick = flip; }
  });
  applyTheme(currentTheme(), false);
}

if (window.matchMedia) {
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  const onChange = () => { let saved = null; try { saved = localStorage.getItem(THEME_KEY); } catch {} if (!saved) applyTheme(systemTheme(), false); };
  if (mq.addEventListener) mq.addEventListener('change', onChange);
}

async function fillNotifications() {
  const body = document.getElementById('notif-body');
  if (!body) return;
  if (!state.user) { body.innerHTML = '<p class="hint">ادخل بحسابك عشان تشوف تنبيهاتك.</p>'; return; }
  body.innerHTML = '<p class="hint">بنجيب…</p>';
  try {
    const { results } = await api('GET', '/api/my/results');
    const recent = (results || []).slice(0, 6);
    const items = recent.map((r) => `<a class="notif-row" href="#/attempt/${esc(r.id)}">
        <span class="notif-t">${esc(r.exam_title)}</span>
        <span class="notif-s">${ar(r.score)} من ${ar(r.total)} · ${ar(r.percent)}٪ · ${fmtDate(r.submitted_at)}</span>
      </a>`).join('');
    if (items) body.innerHTML = items;
    else if (state.enrolled.length) body.innerHTML = '<p class="hint">مفيش نتايج لسه. أول امتحان تخلصه هيظهر هنا.</p>';
    else body.innerHTML = '<p class="hint">لسه مشترك في مادة — افتح المواد واشترك.</p>';
  } catch (err) {
    body.innerHTML = `<p class="hint">${esc(err.message)}</p>`;
  }
}

async function doLogout() {
  try { await api('POST', '/api/auth/logout', {}); } catch {}
  state.user = null;
  nav('#/auth');
}

function paint(active, html) {
  app.className = '';
  app.innerHTML = html;
  syncShell(active);
  wireShell();
}

// ------------------------------------------------------------------ auth view

// شاشة الدخول بشكل المنصة القديم: ختم الكتاب فوق، والفورم في كارت .body-auth
const AUTH_SEAL = `<header class="masthead">
      <span class="auth-seal"><svg class="auth-logo" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M50 30 C42 23 28 21 18 27 L18 66 C28 60 42 62 50 68"/><path d="M50 30 C58 23 72 21 82 27 L82 66 C72 60 58 62 50 68"/><path d="M50 30 V68"/></svg></span>
      <h1 class="cover-title"><span class="title-ink">منصة تاريخي</span></h1>
    </header>`;

const EYE = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M1.8 12S5.4 5.5 12 5.5 22.2 12 22.2 12 18.6 18.5 12 18.5 1.8 12 1.8 12Z" fill="none" stroke="currentColor" stroke-width="1.7"></path><circle cx="12" cy="12" r="3.1" fill="none" stroke="currentColor" stroke-width="1.7"></circle><line class="eye-slash" x1="3.6" y1="20.4" x2="20.4" y2="3.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"></line></svg>`;

function authView(mode = 'login') {
  app.className = 'card-plain';
  const isSignup = mode === 'signup';
  app.innerHTML = `
  <div class="view view-auth">
    ${AUTH_SEAL}
    <div class="body body-auth">
      <div class="group">
        <p class="group-label">حسابك</p>
        <h3 class="group-heading">${isSignup ? 'اعمل حسابك' : 'سجّل دخولك'}</h3>
      </div>
      <div id="auth-error"></div>
      <form id="auth-form">
        ${isSignup ? `
        <div class="field">
          <label class="field-label" for="name">الاسم</label>
          <input class="input" id="name" name="name" autocomplete="name" placeholder="حروف عربية - ثلاثي" required>
        </div>
        <div class="field">
          <label class="field-label" for="username">اسم المستخدم</label>
          <input class="input" id="username" name="username" autocomplete="username" placeholder="حروف إنجليزي أو أرقام" required>
        </div>
        <div class="field">
          <label class="field-label" for="phone">رقم الموبايل (اختياري)</label>
          <input class="input" id="phone" name="phone" type="tel" autocomplete="tel" placeholder="01xxxxxxxxx">
        </div>` : `
        <div class="field">
          <label class="field-label" for="username">الاسم</label>
          <input class="input" id="username" name="username" autocomplete="username" placeholder="اسمك" required>
        </div>`}
        <div class="field">
          <label class="field-label" for="password">الباسورد</label>
          <div class="pass-wrap">
            <input class="input" id="password" name="password" type="password" autocomplete="${isSignup ? 'new-password' : 'current-password'}" placeholder="باسورد خاص بيك" required>
            <button type="button" class="pass-toggle" data-pass-toggle="password" aria-label="إظهار الباسورد">${EYE}</button>
          </div>
        </div>
        <div class="field" id="totp-field" hidden>
          <label class="field-label" for="totp">كود المصادقة (6 أرقام) أو كود استرجاع</label>
          <input class="input" id="totp" name="totp" inputmode="numeric" autocomplete="one-time-code" placeholder="123456">
        </div>
        <div class="actions">
          <button class="btn is-primary" type="submit">${isSignup ? 'إنشاء حساب' : 'دخول'}</button>
          <button class="btn" type="button" data-mode="${isSignup ? 'login' : 'signup'}">${isSignup ? 'عندي حساب بالفعل' : 'حساب جديد'}</button>
        </div>
        ${isSignup ? '' : '<button type="button" class="linkbtn" data-go="reset">نسيت كلمة السر؟</button>'}
        ${isSignup ? '' : '<button type="button" class="linkbtn" data-go="admin-code">دخول كمسؤول</button>'}
      </form>
    </div>
  </div>`;

  syncShell('auth');
  wireShell();
  app.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => authView(b.dataset.mode); });
  const goReset = app.querySelector('[data-go="reset"]');
  if (goReset) goReset.onclick = () => nav('#/reset');
  const goAdmin = app.querySelector('[data-go="admin-code"]');
  if (goAdmin) goAdmin.onclick = () => nav('#/admin-code');
  wirePassToggle();
  const form = document.getElementById('auth-form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const body = { username: fd.get('username'), password: fd.get('password') };
    const otp = String(fd.get('totp') || '').trim();
    if (otp) { if (/^\d{6}$/.test(otp)) body.totp = otp; else body.recovery = otp; }
    if (isSignup) { body.name = fd.get('name'); body.phone = fd.get('phone') || undefined; }
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const data = await api('POST', isSignup ? '/api/auth/signup' : '/api/auth/login', body);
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

// زرار إظهار/إخفاء الباسورد زي القديم
function wirePassToggle() {
  document.querySelectorAll('[data-pass-toggle]').forEach((b) => {
    b.onclick = () => {
      const input = document.getElementById(b.dataset.passToggle);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      b.classList.toggle('is-on', show);
      b.setAttribute('aria-label', show ? 'إخفاء الباسورد' : 'إظهار الباسورد');
    };
  });
}

// شاشة «نسيت كلمة السر» زي المنصة القديمة بالحرف: اسم + طلب للمسؤول
function resetView() {
  app.className = 'card-plain';
  app.innerHTML = `
  <div class="view view-auth">
    ${AUTH_SEAL}
    <div class="body body-auth">
      <div class="group">
        <p class="group-label">حسابك</p>
        <h3 class="group-heading">نسيت كلمة السر</h3>
      </div>
      <div class="field">
        <label class="field-label" for="auth-name">الاسم</label>
        <input class="input" id="auth-name" placeholder="اسمك" autocomplete="username">
      </div>
      <p class="hint">اكتب اسمك اللي سجلت بيه، والطلب هيوصل لمسؤول المنصة وهو اللي بيحطلك باسورد جديد.</p>
      <div id="reset-error"></div>
      <form id="reset-form">
        <div class="actions">
          <button class="btn is-primary" type="submit">ابعت طلب لمسؤول المنصة</button>
          <button class="btn" type="button" data-go="login">رجوع لتسجيل الدخول</button>
        </div>
      </form>
    </div>
  </div>`;
  syncShell('auth');
  wireShell();
  const back = app.querySelector('[data-go="login"]');
  if (back) back.onclick = () => nav('#/auth');
  const form = document.getElementById('reset-form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = document.getElementById('auth-name').value.trim();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await api('POST', '/api/auth/request-reset', { name });
      document.getElementById('reset-error').innerHTML = '<div class="ok-box">تم إرسال الطلب للمسؤول.</div>';
      form.reset();
    } catch (err) {
      document.getElementById('reset-error').innerHTML = `<div class="error-box">${esc(err.message)}</div>`;
    }
    btn.disabled = false;
  };
}

// دخول كمسؤول بكود: بيفتح لوحة الإدارة بس
function adminCodeView() {
  app.className = 'card-plain';
  app.innerHTML = `
  <div class="view view-auth">
    ${AUTH_SEAL}
    <div class="body body-auth">
      <div class="group">
        <p class="group-label">لوحة الإدارة</p>
        <h3 class="group-heading">دخول كمسؤول</h3>
      </div>
      <div class="field">
        <label class="field-label" for="admin-code">الكود</label>
        <input class="input" id="admin-code" inputmode="numeric" autocomplete="off" placeholder="الكود">
      </div>
      <div id="admin-code-error"></div>
      <form id="admin-code-form">
        <div class="actions">
          <button class="btn is-primary" type="submit">دخول</button>
          <button class="btn" type="button" data-go="login">رجوع لتسجيل الدخول</button>
        </div>
      </form>
    </div>
  </div>`;
  syncShell('auth');
  wireShell();
  const back = app.querySelector('[data-go="login"]');
  if (back) back.onclick = () => nav('#/auth');
  const form = document.getElementById('admin-code-form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const r = await api('POST', '/api/auth/admin-code', { code: document.getElementById('admin-code').value.trim() });
      state.user = { id: 'owner', name: 'مسؤول', role: 'owner' };
      try { localStorage.setItem('tk_csrf', r.csrf || ''); } catch {}
      nav('#/admin');
    } catch (err) {
      document.getElementById('admin-code-error').innerHTML = `<div class="error-box">${esc(err.message)}</div>`;
      btn.disabled = false;
    }
  };
}

// مسار الكود القديم: متاح للمدرس من غير لينك ظاهر
function resetCodeView() {
  app.className = 'card-plain';
  app.innerHTML = `
  <div class="view view-auth">
    ${AUTH_SEAL}
    <div class="body body-auth">
      <div class="group">
        <p class="group-label">حسابك</p>
        <h3 class="group-heading">استعادة بكود</h3>
      </div>
      <div id="reset-error"></div>
      <form id="reset-form">
        <div class="field"><label class="field-label" for="username">الاسم أو اسم المستخدم</label><input class="input" id="username" name="username" required></div>
        <div class="field"><label class="field-label" for="code">الكود من المدرس</label><input class="input" id="code" name="code" required></div>
        <div class="field"><label class="field-label" for="password">الباسورد الجديد</label>
          <div class="pass-wrap">
            <input class="input" id="password" name="password" type="password" required>
            <button type="button" class="pass-toggle" data-pass-toggle="password" aria-label="إظهار الباسورد">${EYE}</button>
          </div>
        </div>
        <div class="actions">
          <button class="btn is-primary" type="submit">غيّر كلمة السر</button>
          <button class="btn" type="button" data-go="login">رجوع لتسجيل الدخول</button>
        </div>
      </form>
    </div>
  </div>`;
  syncShell('auth');
  wireShell();
  wirePassToggle();
  const back = app.querySelector('[data-go="login"]');
  if (back) back.onclick = () => nav('#/auth');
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
  const [{ subjects }, me, lib, examsRes] = await Promise.all([
    api('GET', '/api/subjects'),
    api('GET', '/api/me'),
    api('GET', '/api/library').catch(() => ({ items: [] })),
    api('GET', '/api/exams').catch(() => ({ exams: [] })),
  ]);
  state.enrolled = me.enrolled || [];
  const enrolledIds = new Set(state.enrolled.map((x) => x.id));
  const items = (lib && lib.items) || [];
  const allExams = (examsRes && examsRes.exams) || [];
  const countOf = (sid, kind) => items.filter((m) => m.subject_id === sid && m.kind === kind).length;

  const rows = subjects.map((sub) => {
    const joined = enrolledIds.has(sub.id);
    return `<div class="row" data-subject="${esc(sub.id)}" data-name="${esc(sub.title)}" role="button" tabindex="0" aria-label="${joined ? 'افتح' : 'اشترك في'} ${esc(sub.title)}">
      ${motif(sub.id)}
      <span class="txt">
        <span class="nm">${esc(sub.title)}</span>
        <span class="meta">
          <span class="mi">${ar(sub.exams)} امتحان</span><span class="msep">·</span>
          <span class="mi">${ar(countOf(sub.id, 'video'))} فيديو</span><span class="msep">·</span>
          <span class="mi">${ar(countOf(sub.id, 'book'))} كتاب</span>
        </span>
      </span>
      <span class="row-cta">${joined ? chev('is-open') : `<span class="cta-txt">اشتراك</span>${chev('is-off')}`}</span>
    </div>`;
  }).join('');

  paint('home', `
    <div class="view view-mat">
      <div class="h-row"><p class="h">المواد</p>
        <button type="button" class="mat-mag" id="mat-mag" aria-label="بحث" aria-expanded="false">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="6.6"/><path d="m16.1 16.1 4 4"/></svg>
        </button>
      </div>
      <div class="mat-search" id="mat-search" hidden>
        <input id="mat-q" type="search" placeholder="دوّر على مادة أو امتحان أو فيديو أو كتاب" autocomplete="off">
      </div>
      <div id="mat-list">${rows || '<p class="hint">مفيش مواد لسه.</p>'}</div>
      <div id="mat-found" hidden></div>
    </div>
  `);

  const list = document.getElementById('mat-list');
  const found = document.getElementById('mat-found');
  const mag = document.getElementById('mat-mag');
  const box = document.getElementById('mat-search');
  const input = document.getElementById('mat-q');

  const openSearch = (on) => {
    box.hidden = !on;
    mag.setAttribute('aria-expanded', on ? 'true' : 'false');
    mag.classList.toggle('is-on', on);
    if (on) { input.focus(); } else { input.value = ''; runSearch(''); }
  };

  function runSearch(q) {
    const term = q.trim();
    if (!term) { list.hidden = false; found.hidden = true; found.innerHTML = ''; return; }
    const norm = (t) => String(t || '').toLowerCase();
    const hitSubjects = subjects.filter((x) => norm(x.title).includes(norm(term)));
    const hitExams = allExams.filter((x) => norm(x.title).includes(norm(term)) || norm(x.subject_title).includes(norm(term))).slice(0, 12);
    const hitMedia = items.filter((x) => norm(x.title).includes(norm(term)) || norm(x.subject_title).includes(norm(term))).slice(0, 12);
    list.hidden = true;
    found.hidden = false;
    found.innerHTML = `
      ${hitSubjects.length ? `<p class="hint">مواد</p>${hitSubjects.map((sub) => `<div class="row" data-subject="${esc(sub.id)}" role="button" tabindex="0">
        ${motif(sub.id)}<span class="txt"><span class="nm">${esc(sub.title)}</span>
        <span class="meta"><span class="mi">${ar(sub.exams)} امتحان</span></span></span>
        <span class="row-cta">${chev('is-open')}</span></div>`).join('')}` : ''}
      ${hitExams.length ? `<p class="hint">امتحانات</p><div class="stack">${hitExams.map((e) => `<button type="button" class="mrow" data-exam-go="${esc(e.id)}">
        <span class="mrow-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h9l4 4v12H6z"/><path d="M9 12h6"/><path d="M9 16h4"/></svg></span>
        <span class="txt"><span class="nm">${esc(e.title)}</span><span class="meta"><span class="mi">${esc(e.subject_title)}</span><span class="msep">·</span><span class="mi">${ar(e.question_count)} سؤال</span></span></span>
        <span class="row-cta">${chev('is-open')}</span></button>`).join('')}</div>` : ''}
      ${hitMedia.length ? `<p class="hint">فيديوهات وكتب</p><div class="stack">${hitMedia.map(mediaRow).join('')}</div>` : ''}
      ${(!hitSubjects.length && !hitExams.length && !hitMedia.length) ? '<p class="hint">مفيش حاجة بالاسم ده.</p>' : ''}
    `;
    bindRows();
  }

  function bindRows() {
    app.querySelectorAll('[data-subject]').forEach((row) => {
      const go = () => nav(`#/subject/${row.dataset.subject}`);
      row.onclick = go;
      row.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
    });
    app.querySelectorAll('[data-exam-go]').forEach((b) => { b.onclick = () => nav(`#/exam/${b.dataset.examGo}`); });
    wireMedia();
  }

  mag.onclick = () => openSearch(box.hidden);
  input.oninput = () => runSearch(input.value);
  bindRows();
}

function mediaRow(m) {
  const isBook = m.kind === 'book';
  const off = m.available === 0;
  if (off) {
    return `<div class="mrow is-off" aria-disabled="true">
      <span class="mrow-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 7v6"/><path d="M12 17h.01"/><circle cx="12" cy="12" r="8.6"/></svg></span>
      <span class="txt">
        <span class="nm">${esc(m.title)}</span>
        <span class="meta"><span class="mi off-note">الملف مش متاح حاليًا</span></span>
      </span>
    </div>`;
  }
  return `<button type="button" class="mrow" data-media="${esc(m.id)}">
    <span class="mrow-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${isBook
      ? '<path d="M4 5.5h6.5A2.5 2.5 0 0 1 13 8v11a2 2 0 0 0-2-2H4z"/><path d="M20 5.5h-6.5A2.5 2.5 0 0 0 11 8v11a2 2 0 0 1 2-2h7z"/>'
      : '<circle cx="12" cy="12" r="8.6"/><path d="M10 8.6 16 12l-6 3.4z"/>'}</svg></span>
    <span class="txt">
      <span class="nm">${esc(m.title)}</span>
      <span class="meta"><span class="mi">${isBook ? 'كتاب PDF' : 'فيديو'}</span>${m.subject_title ? `<span class="msep">·</span><span class="mi">${esc(m.subject_title)}</span>` : ''}</span>
    </span>
    <span class="row-cta">${chev('is-open')}</span>
  </button>`;
}

function wireMedia() {
  app.querySelectorAll('[data-media]').forEach((b) => { b.onclick = () => nav(`#/watch/${encodeURIComponent(b.dataset.media)}`); });
}

let subjSeg = 'ex';
let subjSegFor = '';

async function subjectView(id) {
  paint('home', '<div class="loading">لحظة…</div>');
  const [{ subjects }, { exams }, { items }, me] = await Promise.all([
    api('GET', '/api/subjects'),
    api('GET', `/api/exams?subject=${encodeURIComponent(id)}`),
    api('GET', '/api/library'),
    api('GET', '/api/me'),
  ]);
  const subject = subjects.find((x) => x.id === id);
  if (!subject) return nav('#/');
  const enrolled = (me.enrolled || []).some((x) => x.id === id);
  const media = items.filter((m) => m.subject_id === id);
  const videos = media.filter((m) => m.kind === 'video');
  const books = media.filter((m) => m.kind === 'book');
  if (subjSegFor !== id) { subjSegFor = id; subjSeg = 'ex'; }
  if (!['ex', 'sh', 'bk'].includes(subjSeg)) subjSeg = 'ex';

  const segBtn = (key, label, n) => `<button type="button" role="tab" aria-selected="${subjSeg === key}" class="seg-btn${subjSeg === key ? ' is-on' : ''}" data-seg="${key}">${label} <span class="n">${ar(n)}</span></button>`;

  let body = '';
  if (subjSeg === 'ex') {
    body = exams.length
      ? (() => {
        const next = exams.find((x) => x.best_score == null);
        return exams.map((exam, i) => {
          const done = exam.best_score != null;
          const isNext = !done && next && next.id === exam.id;
          return `<button type="button" class="exrow${isNext ? ' is-next' : ''}${done ? ' is-done' : ''}" data-exam="${esc(exam.id)}">
          <span class="num">${ar(i + 1)}</span>
          <span class="b">
            <span class="t">${esc(exam.title)}</span>
            <span class="s">${esc(exam.description || exam.subtitle || '')}${(exam.description || exam.subtitle) ? ' · ' : ''}${qWord(exam.question_count)}</span>
            ${isNext ? '<span class="nx">كمّل من هنا</span>' : ''}
          </span>
          ${done
            ? `<span class="sc${exam.best_score >= 60 ? '' : ' low'}">${ar(exam.best_score)}٪</span>`
            : '<span class="sc new">لم تحله</span>'}
        </button>`;
        }).join('');
      })()
      : '<p class="hint">لسه مفيش امتحانات في المادة دي.</p>';
  } else if (subjSeg === 'sh') {
    body = videos.length ? `<div class="videos">${videos.map((m, i) => `
      <div class="video-card${m.available === 0 ? ' is-off' : ''}">
        <div class="video-head">
          <span class="video-num">${ar(i + 1)}</span>
          <span class="video-body">
            <span class="video-title">${esc(m.title)}</span>
            <span class="video-meta">${esc(m.meta || '')}</span>
          </span>
        </div>
        ${m.available === 0
          ? '<p class="hint">الملف مش متاح حاليًا</p>'
          : `<div class="vp-wrap">
              <video class="video-player" controls preload="metadata" playsinline webkit-playsinline data-src="${esc(m.id)}"></video>
              <button type="button" class="vp-hint" data-play="${esc(m.id)}">دوس للتشغيل${m.bytes ? ' · ' + mbLabel(m.bytes) : ''}</button>
            </div>
            <a class="video-dl" href="#" data-dl="${esc(m.id)}" hidden>تنزيل الفيديو</a>`}
      </div>`).join('')}</div>` : '<p class="hint">لسه مفيش فديوهات للمادة دي.</p>';
  } else {
    body = books.length ? `<div class="books">${books.map((m) => `
      <a class="book" href="#" data-book="${esc(m.id)}">
        <span class="book-name">${esc(m.title)}</span>
        <span class="book-meta">${esc(m.meta || '')}</span>
        <span class="book-dl">تحميل</span>
      </a>`).join('')}</div>` : '<p class="hint">لسه مفيش كتب للمادة دي.</p>';
  }

  paint('home', `
    <div class="view view-subj">
      <div class="user">
        <span class="user-name">${esc(subject.title)}</span>
        <span class="user-actions"><a class="linkbtn back-link" href="#/" aria-label="رجوع إلى المواد">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
          <span>رجوع</span></a></span>
      </div>
      <div class="seg" role="tablist">
        ${segBtn('ex', 'الامتحانات', exams.length)}
        ${segBtn('sh', 'الشرح', videos.length)}
        ${segBtn('bk', 'الكتاب', books.length)}
      </div>
      ${body}
    </div>
  `);
  app.querySelectorAll('[data-seg]').forEach((b) => { b.onclick = () => { subjSeg = b.dataset.seg; subjectView(id); }; });
  app.querySelectorAll('[data-exam]').forEach((b) => { b.onclick = () => nav(`#/exam/${b.dataset.exam}`); });
  wireMedia();
  const getLink = async (mediaId) => {
    try {
      return await api('POST', '/api/media/link', { media_id: mediaId });
    } catch (e1) {
      if (e1.status === 403) {
        await api('POST', '/api/enroll', { subject_id: subject.id });
        return await api('POST', '/api/media/link', { media_id: mediaId });
      }
      throw e1;
    }
  };

  app.querySelectorAll('[data-play]').forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.play;
      const card = btn.closest('.video-card');
      const video = card ? card.querySelector('video.video-player') : null;
      const dl = card ? card.querySelector('[data-dl]') : null;
      btn.disabled = true;
      btn.textContent = 'بنجهز الفيديو…';
      try {
        const link = await getLink(id);
        if (video) { video.src = link.url; video.play().catch(() => {}); }
        btn.hidden = true;
        if (dl) { dl.href = link.url; dl.hidden = false; }
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'دوس للتشغيل';
        toast(err.message, true);
      }
    };
  });

  // كتب المادة: لينك موقّع عند الضغط
  app.querySelectorAll('[data-book]').forEach((a) => {
    a.onclick = async (e) => {
      e.preventDefault();
      try {
        const link = await getLink(a.dataset.book);
        window.open(link.url, '_blank', 'noopener');
      } catch (err) { toast(err.message, true); }
    };
  });

  if (!enrolled) {
    const btn = document.getElementById('enroll');
    if (btn) btn.onclick = async () => {
      try { await api('POST', '/api/enroll', { subject_id: id }); toast('تم الاشتراك'); subjectView(id); }
      catch (err) { toast(err.message, true); }
    };
  }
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
  app.innerHTML = `
  <div class="view view-ex">
  <div class="exam-head">
    <div class="inner">
      <div class="timer" id="timer">--:--</div>
      <div class="progress"><i id="prog"></i></div>
      <span class="muted tiny" id="counter" dir="ltr">0 / ${total}</span>
    </div>
  </div>
    <div class="page-head"><div><div class="eyebrow">${esc(exam.title)}</div><h1 style="font-size:1.3rem">${ar(total)} سؤال</h1></div></div>
    <div id="questions">
      ${questions.map((q, i) => `
        <div class="card qcard" data-qid="${esc(q.id)}">
          <div class="qnum">سؤال ${ar(i + 1)} من ${ar(total)}</div>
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
  </div>`;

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
  syncShell('home');
  wireShell();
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
  const enrolledIds = new Set(((me && me.enrolled) || []).map((x) => x.id));
  const videos = items.filter((m) => m.kind === 'video');
  const books = items.filter((m) => m.kind === 'book');
  paint('library', `
    <div class="view view-mat">
      <div class="h-row"><p class="h">المكتبة</p><span class="muted tiny">${ar(videos.length)} فيديو · ${ar(books.length)} كتاب</span></div>
      <p class="hint">الفيديوهات</p>
      <div class="stack">${videos.map(mediaRow).join('') || '<p class="hint">مفيش فيديوهات.</p>'}</div>
      <p class="hint" style="margin-top:18px">الكتب</p>
      <div class="stack">${books.map(mediaRow).join('') || '<p class="hint">مفيش كتب.</p>'}</div>
    </div>
  `);
  wireMedia();
}

// ------------------------------------------------------------------ watch

async function watchView(id) {
  paint('library', '<div class="loading">بنجهز الرابط…</div>');
  let item = {};
  try {
    const { items } = await api('GET', '/api/library');
    item = (items || []).find((m) => m.id === id) || {};
  } catch {}
  let link;
  try {
    link = await api('POST', '/api/media/link', { media_id: id });
  } catch (err) {
    if (err.status === 409 || err.code === 'media_unavailable') {
      return paint('library', `
        <div class="view view-subj">
          <div class="user"><span class="user-name">${esc(item.title || 'الملف')}</span>
            <span class="user-actions"><a class="linkbtn back-link" href="#/library"><span>رجوع</span></a></span></div>
          <div class="card off-card">
            <p class="off-t">الملف مش متاح حاليًا</p>
            <p class="hint">هنرجّعه في أقرب وقت. لو محتاجه دلوقتي كلّم المدرس.</p>
          </div>
        </div>`);
    }
    const needEnroll = err.status === 403 && item.subject_id;
    paint('library', `
      <div class="view view-subj">
        <div class="user"><span class="user-name">${needEnroll ? 'الملف ده جوه مادة' : 'مش قادر أفتح الملف'}</span>
          <span class="user-actions"><a class="linkbtn back-link" href="#/library"><span>رجوع</span></a></span></div>
        <p class="hint">${esc(err.message)}</p>
        ${needEnroll ? `<button type="button" class="btn is-primary" id="enroll-then-watch">اشترك في ${esc(item.subject_title || 'المادة')} وشغّل الملف</button>` : ''}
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
    <div class="view view-subj">
      <div class="user"><span class="user-name">${esc(link.title)}</span>
        <span class="user-actions"><a class="linkbtn back-link" href="#/library"><span>رجوع</span></a></span></div>
      <p class="hint">الرابط ده صالح ١٠ دقايق وبعدها بيتقفل لوحده. <a class="linkbtn" href="${esc(link.url)}" target="_blank" rel="noopener">افتح في تاب جديد</a></p>
      ${link.kind === 'book'
        ? `<iframe src="${esc(link.url)}" class="reader" title="${esc(link.title)}"></iframe>`
        : `<video src="${esc(link.url)}" controls autoplay playsinline class="player"></video>`}
    </div>
  `);
}

// ------------------------------------------------------------------ account

async function accountView() {
  paint('account', '<div class="loading">لحظة…</div>');
  const me = await api('GET', '/api/me');
  state.user = me.user;
  const initials = String(me.user.name || '').trim().slice(0, 1) || '؟';
  paint('account', `
    <div class="view view-set">
      <div class="user">
        <span class="user-name">الإعدادات</span>
        <span class="user-actions"><a class="linkbtn" href="#/">رجوع</a></span>
      </div>

      <section class="set-card">
        <h3 class="set-t">الصورة الشخصية</h3>
        <div class="av-row">
          <span class="av-big" id="av-big">${me.user.avatar ? `<img src="${esc(me.user.avatar)}" alt="">` : esc(initials)}</span>
          <div class="av-acts">
            <button type="button" class="btn is-primary sm" id="av-pick">ارفع صورة</button>
            ${me.user.avatar ? '<button type="button" class="btn sm ghost" id="av-clear">شيلها</button>' : ''}
            <input type="file" id="av-file" accept="image/*" hidden>
            <p class="muted tiny">بتظهر في القايمة الجانبية والشريط العلوي.</p>
          </div>
        </div>
      </section>

      <section class="set-card">
        <h3 class="set-t">الاسم الظاهر</h3>
        <div id="name-msg"></div>
        <div class="field"><label for="set-name">الاسم</label>
          <input id="set-name" type="text" value="${esc(me.user.name)}" maxlength="60"></div>
        <button type="button" class="btn is-primary sm" id="name-save">حفظ الاسم</button>
      </section>

      <section class="set-card">
        <h3 class="set-t">كلمة السر</h3>
        <p class="muted tiny">لما تغيّرها، كل الأجهزة التانية بتخرج تلقائي.</p>
        <div id="pw-msg"></div>
        <form id="pw-form">
          <div class="field"><label>كلمة السر الحالية</label><input type="password" name="current" autocomplete="current-password" required></div>
          <div class="field"><label>كلمة السر الجديدة</label><input type="password" name="next" autocomplete="new-password" required></div>
          <div class="field"><label>تأكيد كلمة السر الجديدة</label><input type="password" name="confirm" autocomplete="new-password" required></div>
          <button class="btn sm" type="submit">تغيير كلمة السر</button>
        </form>
      </section>

      

      ${document.documentElement.dataset.dir ? '' : `<section class="set-card">
        <h3 class="set-t">المظهر</h3>
        <button type="button" class="theme-btn" id="theme-toggle-set">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 3v2"/><path d="M12 19v2"/><path d="M5 12H3"/><path d="M21 12h-2"/></svg>
          <span>${currentTheme() === 'light' ? 'الوضع الليلي' : 'الوضع النهاري'}</span>
        </button>
      </section>`}

      ${me.user.role === 'owner' ? `<section class="set-card">
        <h3 class="set-t">الأمان</h3>
        <p class="muted tiny">المصادقة الثنائية والجلسات والأجهزة المتصلة في لوحة الإدارة.</p>
        <a class="btn sm" href="#/admin">افتح الإدارة</a>
      </section>` : ''}
    </div>
  `);

  app.querySelectorAll('[data-dir-pick]').forEach((btn) => {
    btn.onclick = () => {
      const k = btn.dataset.dirPick;
      document.documentElement.dataset.dir = k === 'classic' ? 'classic' : k;
      try { localStorage.setItem('dir', k); } catch {}
      app.querySelectorAll('[data-dir-pick]').forEach((b2) => b2.classList.toggle('is-on', b2 === btn));
      toast('تم تغيير الاتجاه');
    };
  });

  const setThemeBtn = document.getElementById('theme-toggle-set');
  if (setThemeBtn) setThemeBtn.onclick = () => {
    applyTheme(currentTheme() === 'light' ? 'dark' : 'light', true);
    setThemeBtn.querySelector('span').textContent = currentTheme() === 'light' ? 'الوضع الليلي' : 'الوضع النهاري';
  };

  const nameSave = document.getElementById('name-save');
  nameSave.onclick = async () => {
    const val = document.getElementById('set-name').value.trim();
    const box = document.getElementById('name-msg');
    nameSave.disabled = true;
    try {
      const res = await api('POST', '/api/me/profile', { name: val });
      state.user = { ...state.user, name: res.user.name };
      syncShell('account');
      box.innerHTML = '';
      toast('تم حفظ الاسم');
    } catch (err) {
      box.innerHTML = `<div class="error-box">${esc(err.message)}</div>`;
    }
    nameSave.disabled = false;
  };

  const pick = document.getElementById('av-pick');
  const file = document.getElementById('av-file');
  pick.onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files && file.files[0];
    if (!f) return;
    pick.disabled = true;
    pick.textContent = 'بنرفع…';
    try {
      const data = await shrinkImage(f, 192);
      const res = await api('POST', '/api/me/avatar', { data });
      state.user = { ...state.user, avatar: res.avatar };
      document.getElementById('av-big').innerHTML = `<img src="${esc(res.avatar)}" alt="">`;
      syncShell('account');
      toast('تم تحديث الصورة');
    } catch (err) {
      toast(err.message, true);
    }
    pick.disabled = false;
    pick.textContent = 'ارفع صورة';
  };
  const clear = document.getElementById('av-clear');
  if (clear) clear.onclick = async () => {
    try {
      await api('DELETE', '/api/me/avatar');
      state.user = { ...state.user, avatar: null };
      syncShell('account');
      accountView();
    } catch (err) { toast(err.message, true); }
  };

  document.getElementById('pw-form').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (String(fd.get('next')) !== String(fd.get('confirm'))) {
      document.getElementById('pw-msg').innerHTML = '<div class="error-box">كلمة السر الجديدة وتأكيدها مش زي بعض</div>';
      return;
    }
    try {
      await api('POST', '/api/auth/password', { current: fd.get('current'), next: fd.get('next') });
      document.getElementById('pw-msg').innerHTML = '<div class="ok-box">تم التغيير، وكل الجلسات القديمة اتقفلت.</div>';
      e.target.reset();
    } catch (err) {
      document.getElementById('pw-msg').innerHTML = `<div class="error-box">${esc(err.message)}</div>`;
    }
  };
}

function shrinkImage(file, size) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('مش قادر أقرا الصورة'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('الصورة مش مقروءة'));
      img.onload = () => {
        const side = Math.min(img.width, img.height);
        const canvas = document.createElement('canvas');
        canvas.width = size; canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

// ------------------------------------------------------------------ router

const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const routes = [
  [/^#?\/?$/, () => (state.user ? homeView() : authView('login'))],
  [/^#\/auth$/, () => authView('login')],
  [/^#\/reset$/, () => resetView()],
    [/^#\/reset-code$/, () => resetCodeView()],
    [/^#\/admin-code$/, () => adminCodeView()],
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
  if (!state.user && hash !== '#/auth' && hash !== '#/reset' && hash !== '#/reset-code' && hash !== '#/admin-code' && hash !== '#/') {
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

function playIntroB() {
  const el = document.getElementById('intro-b');
  if (!el) return false;
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) return false;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('is-in'));
  setTimeout(() => el.classList.add('is-out'), 1500);
  setTimeout(() => el.remove(), 1900);
  return true;
}

function playIntro() {
  let variant = '';
  try { variant = localStorage.getItem('introVariant') || new URLSearchParams(location.search).get('intro') || ''; } catch {}
  if (variant === 'b') { playIntroB(); return; }
  const el = document.getElementById('intro');
  if (!el) return;
  let seen = false;
  try { seen = sessionStorage.getItem('introSeen') === '1'; } catch {}
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (seen || reduce) { el.remove(); return; }
  try { sessionStorage.setItem('introSeen', '1'); } catch {}
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('is-in'));
  setTimeout(() => { el.classList.add('is-out'); }, 780);
  setTimeout(() => el.remove(), 1180);
}

async function boot() {
  playIntro();
  try {
    const me = await api('GET', '/api/me');
    state.user = me.user;
  } catch { state.user = null; }
  window.addEventListener('hashchange', route);
  await route();
}

boot();
