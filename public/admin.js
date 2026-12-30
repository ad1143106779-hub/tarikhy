// لوحة الإدارة — للمدرس بس. السيرفر بيرفض أي حد تاني قبل ما الكود ده يشتغل.

window.adminView = async function adminView(paint, api, state, toast, esc) {
  let tab = sessionStorage.getItem('adminTab') || 'overview';
  const setTab = (t) => { tab = t; sessionStorage.setItem('adminTab', t); render(); };

  function tabs() {
    const items = [
      ['overview', 'نظرة عامة'], ['students', 'الطلاب'], ['results', 'النتايج'],
      ['content', 'المحتوى'], ['media', 'المكتبة'], ['audit', 'السجل'], ['security', 'الأمان'],
      ['requests', 'طلبات كلمة السر'],
    ];
    return `<div class="tabbar">${items.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  }

  async function render() {
    paint('admin', '<div class="loading">لحظة…</div>');
    let body = '';
    try {
      if (tab === 'overview') body = await overview();
      else if (tab === 'students') body = await students();
      else if (tab === 'results') body = await results();
      else if (tab === 'content') body = await content();
      else if (tab === 'media') body = await media();
      else if (tab === 'audit') body = await audit();
      else if (tab === 'security') body = await security();
      else if (tab === 'requests') body = await requests();
    } catch (err) {
      body = `<div class="card"><div class="error-box">${esc(err.message)}</div></div>`;
    }
    paint('admin', `<div class="page-head"><div><div class="eyebrow">إدارة</div><h1>لوحة التحكم</h1>
      <p>كل حركة هنا بتتسجل باسمك ووقتها.</p></div></div>${tabs()}${body}`);
    document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });
    wire();
  }

  async function overview() {
    const d = await api('GET', '/api/admin/overview');
    const c = d.counts;
    return `
      <div class="grid cols-4" style="margin-bottom:16px">
        ${[['الطلاب', c.students], ['امتحانات', c.exams], ['أسئلة', c.questions], ['تسليمات', c.submissions]]
          .map(([l, v]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('')}
      </div>
      <div class="grid cols-2">
        <div class="card">
          <h2>آخر التسليمات</h2>
          ${d.recent.length ? `<div class="stack" style="margin-top:10px">${d.recent.map((r) => `
            <div class="row"><span>${esc(r.student)}</span><span class="muted tiny">${esc(r.exam_title)}</span><span class="spacer"></span>
            <span class="badge ${r.total && r.score / r.total >= .6 ? '' : 'danger'}">${r.score}/${r.total}</span></div>`).join('')}</div>` : '<p class="muted">مفيش تسليمات لسه.</p>'}
        </div>
        <div class="card">
          <h2>آخر الحركات</h2>
          <div class="stack" style="margin-top:10px">
            ${d.audit.map((a) => `<div class="row tiny"><span class="muted">${new Date(a.ts).toLocaleString('ar-EG')}</span><span>${esc(a.actor_name || '—')}</span><span class="badge grey">${esc(a.action)}</span></div>`).join('')}
          </div>
        </div>
      </div>`;
  }

  async function students() {
    const { students } = await api('GET', '/api/admin/students');
    return `
      <div class="card" style="margin-bottom:16px">
        <h2>إضافة طالب</h2>
        <form id="add-student" class="row" style="margin-top:10px;align-items:flex-end">
          <div class="field" style="flex:1;min-width:160px;margin:0"><label>الاسم</label><input name="name" required></div>
          <div class="field" style="flex:1;min-width:160px;margin:0"><label>اسم المستخدم</label><input name="username" required></div>
          <div class="field" style="flex:1;min-width:160px;margin:0"><label>كلمة السر</label><input name="password" type="password" required></div>
          <button class="btn" type="submit">أضف</button>
        </form>
      </div>
      <div class="row" style="margin-bottom:10px"><span class="muted tiny">الحسابات المستوردة من المنصة القديمة محتاجة كود تفعيل، لأن كلمات سرها اتكشفت.</span><span class="spacer"></span>
        <button class="btn ghost sm" id="bulk-codes">أكواد تفعيل لكل المستوردين</button></div>
      <div class="table-wrap"><table>
        <thead><tr><th>الاسم</th><th>اسم المستخدم</th><th>الحالة</th><th>تسليمات</th><th>متوسط</th><th>آخر دخول</th><th></th></tr></thead>
        <tbody>${students.map((s) => `
          <tr>
            <td>${esc(s.name)}</td>
            <td class="muted">${esc(s.username)}</td>
            <td>${s.status === 'active' ? '<span class="badge">شغال</span>' : '<span class="badge danger">موقوف</span>'}</td>
            <td>${s.submissions}</td>
            <td>${s.avg_percent == null ? '—' : s.avg_percent + '%'}</td>
            <td class="muted tiny">${s.last_login_at ? new Date(s.last_login_at).toLocaleDateString('ar-EG') : '—'}</td>
            <td class="row">
              <button class="btn ghost sm" data-toggle="${esc(s.id)}" data-status="${s.status}">${s.status === 'active' ? 'أوقف' : 'شغّل'}</button>
              <button class="btn ghost sm" data-reset="${esc(s.id)}">كود دخول</button>
            </td>
          </tr>`).join('')}</tbody>
      </table></div>`;
  }

  async function results() {
    const { results } = await api('GET', '/api/admin/results');
    return `<div class="table-wrap"><table>
      <thead><tr><th>الطالب</th><th>الامتحان</th><th>المادة</th><th>الدرجة</th><th>النسبة</th><th>التاريخ</th></tr></thead>
      <tbody>${results.map((r) => `
        <tr>
          <td>${esc(r.student)}</td><td>${esc(r.exam_title)}</td><td class="muted">${esc(r.subject_title)}</td>
          <td>${r.score}/${r.total}</td><td><span class="badge ${r.percent >= 60 ? '' : 'danger'}">${r.percent}%</span></td>
          <td class="muted tiny">${new Date(r.submitted_at).toLocaleString('ar-EG')}</td>
        </tr>`).join('') || '<tr><td colspan="6" class="muted">مفيش نتايج.</td></tr>'}</tbody>
    </table></div>`;
  }

  async function content() {
    const [{ subjects }, { exams }] = await Promise.all([api('GET', '/api/admin/subjects'), api('GET', '/api/admin/exams')]);
    const openExam = sessionStorage.getItem('adminExam');
    let questions = null;
    let examRow = null;
    if (openExam) {
      const d = await api('GET', `/api/admin/exams/${openExam}`);
      questions = d.questions;
      examRow = d.exam;
    }
    return `
      <div class="grid cols-2">
        <div class="card">
          <h2>المواد (${subjects.length})</h2>
          <div class="stack" style="margin-top:10px">
            ${subjects.map((s) => `<div class="row"><span>${esc(s.title)}</span><span class="muted tiny">${exams.filter((e) => e.subject_id === s.id).length} امتحان</span><span class="spacer"></span>
              <button class="btn ghost sm" data-hide-subject="${esc(s.id)}" data-hidden="${s.is_hidden}">${s.is_hidden ? 'إظهار' : 'إخفاء'}</button></div>`).join('')}
          </div>
        </div>
        <div class="card">
          <h2>الامتحانات (${exams.length})</h2>
          <div class="stack" style="margin-top:10px;max-height:340px;overflow:auto">
            ${exams.map((e) => `<div class="row"><a href="#" data-open-exam="${esc(e.id)}">${esc(e.title)}</a><span class="spacer"></span>
              <span class="badge grey">${esc(e.subject_id)}</span></div>`).join('')}
          </div>
        </div>
      </div>
      ${examRow ? `
        <div class="card" style="margin-top:16px">
          <div class="row"><h2>${esc(examRow.title)}</h2><span class="spacer"></span>
            <button class="btn ghost sm" data-hide-exam="${esc(examRow.id)}" data-hidden="${examRow.is_hidden}">${examRow.is_hidden ? 'إظهار الامتحان' : 'إخفاء الامتحان'}</button></div>
          <p class="muted tiny">${questions.length} سؤال · ${examRow.duration_minutes} دقيقة</p>
          <form id="add-question" class="stack" style="margin:12px 0;border-top:1px solid var(--line);padding-top:12px">
            <div class="field"><label>نص السؤال</label><textarea name="prompt" required></textarea></div>
            <div class="row">
              <div class="field" style="min-width:140px"><label>النوع</label>
                <select name="kind"><option value="mcq">اختيار من متعدد</option><option value="tf">صح / خطأ</option><option value="blank">إكمال</option></select></div>
              <div class="field" style="flex:1;min-width:200px"><label>الاختيارات (سطر لكل اختيار)</label><textarea name="options" placeholder="اختيار ١&#10;اختيار ٢"></textarea></div>
              <div class="field" style="min-width:120px"><label>رقم الإجابة الصح (من 1)</label><input name="answer" type="number" min="1" value="1"></div>
            </div>
            <div class="field"><label>الإجابة الصحيحة لسؤال الإكمال (اختياري)</label><input name="display"></div>
            <button class="btn sm" type="submit">أضف السؤال</button>
          </form>
          <div class="stack">
            ${questions.map((q, i) => `
              <div class="review-item">
                <div class="tiny muted">سؤال ${i + 1} · ${esc(q.kind)}</div>
                <div style="font-weight:600">${esc(q.prompt)}</div>
                <div class="ans">${q.kind === 'blank' ? `الإجابة: ${esc(q.display || JSON.parse(q.accept || '[]').join(' / '))}` : `الصح: ${esc((JSON.parse(q.options || '[]'))[q.answer_index] ?? '')}`}</div>
                <button class="btn ghost sm" data-del-question="${esc(q.id)}" style="margin-top:6px">امسح</button>
              </div>`).join('')}
          </div>
        </div>` : ''}
    `;
  }

  async function media() {
    const { media } = await api('GET', '/api/admin/media');
    return `
      <div class="card" style="margin-bottom:16px">
        <h2>رفع ملف</h2>
        <form id="upload" class="row" style="margin-top:10px;align-items:flex-end">
          <div class="field" style="flex:1;min-width:160px;margin:0"><label>العنوان</label><input name="title" required></div>
          <div class="field" style="min-width:120px;margin:0"><label>النوع</label><select name="kind"><option value="book">كتاب</option><option value="video">فيديو</option></select></div>
          <div class="field" style="flex:1;min-width:180px;margin:0"><label>الملف</label><input name="file" type="file" required></div>
          <button class="btn" type="submit">ارفع</button>
        </form>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>العنوان</th><th>النوع</th><th>الحجم</th><th>المادة</th><th></th></tr></thead>
        <tbody>${media.map((m) => `
          <tr><td>${esc(m.title)}</td><td>${m.kind === 'book' ? 'كتاب' : 'فيديو'}</td>
          <td class="muted tiny">${m.bytes ? (m.bytes / 1048576).toFixed(1) + ' MB' : '—'}</td>
          <td class="muted tiny">${esc(m.subject_id || '')}</td>
          <td><button class="btn ghost sm" data-hide-media="${esc(m.id)}" data-hidden="${m.is_hidden}">${m.is_hidden ? 'إظهار' : 'إخفاء'}</button></td></tr>`).join('')}</tbody>
      </table></div>`;
  }

  async function requests() {
    const { requests } = await api('GET', '/api/admin/reset-requests');
    if (!requests.length) return '<div class="card"><h2>طلبات كلمة السر</h2><p class="muted" style="margin-top:8px">مفيش طلبات مفتوحة دلوقتي.</p></div>';
    return `
      <div class="card">
        <h2>طلبات كلمة السر</h2>
        <p class="muted tiny" style="margin-top:6px">كل طالب بعت طلب من شاشة «نسيت كلمة السر». اكتب له باسورد جديد هنا وهو يقدر يدخل بيه على طول.</p>
        <div class="stack" style="margin-top:12px">
          ${requests.map((r) => `
            <div class="row" style="align-items:flex-end;gap:10px;flex-wrap:wrap">
              <div style="min-width:140px">
                <b>${esc(r.user_name || r.name)}</b>
                <div class="muted tiny">${r.username ? esc(r.username) : 'مفيش حساب مطابق'} · ${new Date(r.created_at).toLocaleString('ar-EG')}</div>
              </div>
              <span class="spacer"></span>
              <div class="field" style="margin:0;min-width:170px">
                <label>باسورد جديد</label>
                <input type="password" data-pw-for="${r.id}" autocomplete="new-password">
              </div>
              <button class="btn sm" data-set-pw="${r.id}">حط الباسورد</button>
            </div>`).join('')}
        </div>
      </div>`;
  }

  async function audit() {
    const { audit } = await api('GET', '/api/admin/audit?limit=300');
    return `<div class="table-wrap"><table>
      <thead><tr><th>الوقت</th><th>مين</th><th>الحركة</th><th>الهدف</th><th>تفاصيل</th><th>IP</th></tr></thead>
      <tbody>${audit.map((a) => `
        <tr><td class="muted tiny">${new Date(a.ts).toLocaleString('ar-EG')}</td><td>${esc(a.actor_name || '—')}</td>
        <td><span class="badge grey">${esc(a.action)}</span></td><td class="muted tiny">${esc(a.target_type || '')} ${esc(a.target_id || '')}</td>
        <td class="muted tiny">${esc(a.detail || '')}</td><td class="muted tiny">${esc(a.ip || '')}</td></tr>`).join('')}</tbody>
    </table></div>`;
  }

  async function security() {
    const [state, sessions] = await Promise.all([api('GET', '/api/admin/security'), api('GET', '/api/admin/sessions')]);
    return `
      <div class="grid cols-2">
        <div class="card">
          <h2>المصادقة الثنائية</h2>
          <p class="muted tiny">${state.totp_enabled ? 'مفعّلة على حسابك. الدخول محتاج كلمة السر وكود من التطبيق.' : 'مش مفعّلة. تفعيلها بيخلي أي حد معاه كلمة سرك ما يقدرش يدخل.'}</p>
          ${state.totp_enabled
            ? `<p class="muted tiny">كودات الاسترجاع المتبقية: ${state.recovery_remaining}</p>
               <button class="btn ghost sm" id="totp-disable">تعطيل</button>`
            : `<button class="btn" id="totp-start">فعّل المصادقة الثنائية</button>`}
          <div id="totp-box" style="margin-top:12px"></div>
        </div>
        <div class="card">
          <h2>الجلسات المفتوحة</h2>
          <p class="muted tiny">${sessions.sessions.length} جلسة. أي جلسة مش عارفها، اقفلها.</p>
          <div class="stack" style="margin-top:10px;max-height:320px;overflow:auto">
            ${sessions.sessions.map((s) => `
              <div class="review-item">
                <div class="row"><b>${esc(s.user)}</b><span class="badge grey">${esc(s.username)}</span>${s.current ? '<span class="badge">الجلسة دي</span>' : ''}</div>
                <div class="ans tiny">${esc(s.ip || '')} · ${esc((s.user_agent || '').slice(0, 60))}</div>
                <div class="ans tiny">آخر ظهور: ${new Date(s.last_seen_at).toLocaleString('ar-EG')}</div>
                <button class="btn ghost sm" data-revoke="${esc(s.token_hash)}" style="margin-top:6px">اقفل الجلسة</button>
              </div>`).join('')}
          </div>
        </div>
      </div>`;
  }

  function wire() {
    document.querySelectorAll('[data-set-pw]').forEach((b) => {
      b.onclick = async () => {
        const id = b.dataset.setPw;
        const input = document.querySelector(`[data-pw-for="${id}"]`);
        const password = input ? input.value : '';
        if (!password || password.length < 6) { toast('اكتب باسورد ٦ حروف على الأقل', true); return; }
        try {
          const r = await api('POST', `/api/admin/reset-requests/${id}/password`, { password });
          toast(`اتحط باسورد جديد لـ ${r.name}`);
          render();
        } catch (err) { toast(err.message, true); }
      };
    });
    const totpStart = document.getElementById('totp-start');
    if (totpStart) totpStart.onclick = async () => {
      try {
        const r = await api('POST', '/api/admin/security/totp/start', {});
        document.getElementById('totp-box').innerHTML = `
          <div class="ok-box">١. افتح تطبيق المصادقة (Google Authenticator أو أي تطبيق TOTP).<br>٢. اكتب المفتاح ده أو استخدم الرابط.</div>
          <div class="field"><label>المفتاح</label><input value="${esc(r.secret)}" readonly dir="ltr" onclick="this.select()"></div>
          <div class="field"><label>الرابط للتطبيق</label><input value="${esc(r.uri)}" readonly dir="ltr" onclick="this.select()"></div>
          <div class="field"><label>الكود اللي ظهر في التطبيق</label><input id="totp-code" inputmode="numeric" maxlength="6"></div>
          <button class="btn sm" id="totp-confirm">تأكيد وتفعيل</button>`;
        document.getElementById('totp-confirm').onclick = async () => {
          try {
            const c = await api('POST', '/api/admin/security/totp/confirm', { code: document.getElementById('totp-code').value });
            document.getElementById('totp-box').innerHTML = `
              <div class="ok-box">اتفعّلت. الكودات دي للاسترجاع لو ضاع التطبيق، كل واحد بيشتغل مرة واحدة. احفظهم في مكان آمن دلوقتي.</div>
              <pre dir="ltr" style="background:#f6f5f0;padding:12px;border-radius:12px;overflow:auto">${c.recovery_codes.join('\n')}</pre>
              <button class="btn ghost sm" onclick="location.reload()">تم</button>`;
          } catch (err) { toast(err.message, true); }
        };
      } catch (err) { toast(err.message, true); }
    };
    const totpDisable = document.getElementById('totp-disable');
    if (totpDisable) totpDisable.onclick = async () => {
      const code = prompt('اكتب الكود الحالي من التطبيق لتعطيل المصادقة');
      if (!code) return;
      try { await api('POST', '/api/admin/security/totp/disable', { code }); render(); } catch (err) { toast(err.message, true); }
    };
    document.querySelectorAll('[data-revoke]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('تقفل الجلسة دي؟')) return;
        try { const r = await api('POST', '/api/admin/sessions/revoke', { token_hash: b.dataset.revoke }); if (r.self) { location.hash = '#/auth'; location.reload(); } else render(); }
        catch (err) { toast(err.message, true); }
      };
    });
    const add = document.getElementById('add-student');
    if (add) add.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(add);
      try {
        await api('POST', '/api/admin/students', { name: fd.get('name'), username: fd.get('username'), password: fd.get('password') });
        toast('تمت إضافة الطالب'); render();
      } catch (err) { toast(err.message, true); }
    };
    document.querySelectorAll('[data-toggle]').forEach((b) => {
      b.onclick = async () => {
        const next = b.dataset.status === 'active' ? 'disabled' : 'active';
        try { await api('PATCH', `/api/admin/students/${b.dataset.toggle}`, { status: next }); render(); }
        catch (err) { toast(err.message, true); }
      };
    });
    const bulk = document.getElementById('bulk-codes');
    if (bulk) bulk.onclick = async () => {
      try {
        const r = await api('POST', '/api/admin/students/activation-codes', {});
        if (!r.codes.length) return toast('مفيش حسابات محتاجة تفعيل');
        const lines = r.codes.map((c) => `${c.name}\t${c.username}\t${c.code}`).join('\n');
        const blob = new Blob(['الاسم\tاسم المستخدم\tالكود\n' + lines], { type: 'text/plain;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'tarikhy-activation-codes.txt';
        a.click();
        toast(`اتعمل ${r.codes.length} كود، صالحين ٣٠ يوم`);
      } catch (err) { toast(err.message, true); }
    };
    document.querySelectorAll('[data-reset]').forEach((b) => {
      b.onclick = async () => {
        try {
          const r = await api('POST', `/api/admin/students/${b.dataset.reset}/reset-code`, {});
          alert(`كود دخول لـ ${r.username}: ${r.code}\nصالح ٢٤ ساعة ومرة واحدة.`);
        } catch (err) { toast(err.message, true); }
      };
    });
    document.querySelectorAll('[data-open-exam]').forEach((a) => {
      a.onclick = (e) => { e.preventDefault(); sessionStorage.setItem('adminExam', a.dataset.openExam); render(); };
    });
    document.querySelectorAll('[data-hide-exam]').forEach((b) => {
      b.onclick = async () => {
        try { await api('PATCH', `/api/admin/exams/${b.dataset.hideExam}`, { is_hidden: b.dataset.hidden !== '1' }); render(); }
        catch (err) { toast(err.message, true); }
      };
    });
    document.querySelectorAll('[data-hide-subject]').forEach((b) => {
      b.onclick = async () => {
        try { await api('PATCH', `/api/admin/subjects/${b.dataset.hideSubject}`, { is_hidden: b.dataset.hidden !== '1' }); render(); }
        catch (err) { toast(err.message, true); }
      };
    });
    document.querySelectorAll('[data-del-question]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('تمسح السؤال؟')) return;
        try { await api('DELETE', `/api/admin/questions/${b.dataset.delQuestion}`); render(); }
        catch (err) { toast(err.message, true); }
      };
    });
    document.querySelectorAll('[data-hide-media]').forEach((b) => {
      b.onclick = async () => {
        try { await api('PATCH', `/api/admin/media/${b.dataset.hideMedia}`, { is_hidden: b.dataset.hidden !== '1' }); render(); }
        catch (err) { toast(err.message, true); }
      };
    });
    const addQ = document.getElementById('add-question');
    if (addQ) addQ.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(addQ);
      const kind = fd.get('kind');
      const opts = String(fd.get('options') || '').split('\n').map((s) => s.trim()).filter(Boolean);
      const body = { prompt: fd.get('prompt'), kind };
      if (kind === 'mcq') { body.options = opts; body.answer_index = Math.max(0, Number(fd.get('answer') || 1) - 1); }
      if (kind === 'tf') { body.options = ['صح', 'خطأ']; body.answer_index = Math.max(0, Number(fd.get('answer') || 1) - 1); }
      if (kind === 'blank') { body.display = fd.get('display'); body.accept = fd.get('display') ? [fd.get('display')] : []; }
      try {
        await api('POST', `/api/admin/exams/${sessionStorage.getItem('adminExam')}/questions`, body);
        toast('تمت إضافة السؤال'); render();
      } catch (err) { toast(err.message, true); }
    };
    const up = document.getElementById('upload');
    if (up) up.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(up);
      const file = fd.get('file');
      if (!file || !file.size) return toast('اختار ملف', true);
      try {
        await fetch(`/api/admin/media?title=${encodeURIComponent(fd.get('title'))}&kind=${fd.get('kind')}&mime=${encodeURIComponent(file.type || 'application/octet-stream')}&filename=${encodeURIComponent(file.name)}`, {
          method: 'PUT',
          headers: { 'x-csrf-token': document.cookie.match(/tk_csrf=([^;]+)/)?.[1] || '' },
          body: file,
        }).then(async (r) => { if (!r.ok) throw new Error((await r.json()).message || 'فشل الرفع'); });
        toast('تم الرفع'); render();
      } catch (err) { toast(err.message, true); }
    };
  }

  await render();
};
