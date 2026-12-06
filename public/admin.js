/* 教練後台：總覽 / 課表 / 學員 / 設定 */
(() => {
  const { $, $$, esc, icon, ballSvg, brandLogo, D, makeApi, toast, sheet, confirmSheet, balls, initials, fmtPhone, copyText } = TB;

  const A = {
    token: localStorage.getItem('tb_admin') || '',
    settings: null, page: 'overview', weekStart: null, today: D.today(), skew: 0,
    clients: [], slotCache: new Map(), pinDefault: false, pin: '',
  };
  const api = makeApi(() => (A.token ? { 'X-Admin-Token': A.token } : {}));
  const now = () => Date.now() + A.skew;
  const NAV = [
    ['overview', '總覽', 'grid'], ['schedule', '課表', 'calendar'], ['clients', '學員', 'users'], ['settings', '設定', 'sliders'],
  ];

  /* 共用錯誤處理：401 自動回登入 */
  async function call(fn, okMsg) {
    try { const r = await fn(); if (okMsg) toast(okMsg); return r; }
    catch (e) {
      if (e.status === 401) { logout(true); toast('登入已過期，請重新輸入 PIN', 'error'); }
      else toast(e.message, 'error');
      throw e;
    }
  }
  const quiet = (p) => p.catch(() => null);

  /* ================= 登入 ================= */
  function renderPin(state) {
    const len = Math.max(4, A.pin.length);
    $('#pinDots').innerHTML = Array.from({ length: len }, (_, i) => `<i class="${i < A.pin.length ? 'on' : ''}"></i>`).join('');
    $('#pinDots').setAttribute('aria-label', `已輸入 ${A.pin.length} 位`);
    if (state === 'error') { const d = $('#pinDots'); d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); }
  }
  function pressKey(k) {
    if (k === 'del') A.pin = A.pin.slice(0, -1);
    else if (k === 'go') return submitPin();
    else if (A.pin.length < 8) A.pin += k;
    renderPin();
  }
  async function submitPin() {
    if (A.pin.length < 4) { renderPin('error'); return; }
    try {
      const r = await api.post('/api/admin/login', { pin: A.pin });
      A.token = r.token; localStorage.setItem('tb_admin', r.token);
      A.pin = ''; enterApp();
    } catch (e) {
      A.pin = ''; renderPin('error'); $('#loginSub').textContent = e.message || 'PIN 碼錯誤';
    }
  }
  function showLogin() {
    $('#app').hidden = true; $('#login').hidden = false; A.pin = ''; renderPin();
    $('#loginSub').textContent = '輸入 PIN 碼進入管理模式';
    $('#loginHint').innerHTML = A.pinDefault ? '首次使用預設 PIN：<b>1234</b>（登入後請到設定修改）' : '';
  }
  function logout(silent) {
    A.token = ''; localStorage.removeItem('tb_admin');
    $$('.sheet, .backdrop').forEach((x) => x.remove()); document.body.style.overflow = '';
    showLogin(); if (!silent) toast('已登出');
  }

  async function enterApp() {
    try { A.settings = (await api.get('/api/admin/settings')).settings; }
    catch (e) { if (e.status === 401) return logout(true); toast(e.message, 'error'); return; }
    $('#login').hidden = true; $('#app').hidden = false;
    $('#sideName').textContent = A.settings.coachName;
    if ($('#mobName')) $('#mobName').textContent = A.settings.coachName;
    document.title = `教練後台｜${A.settings.coachName}`;
    route();
  }

  /* ================= 路由 / 外框 ================= */
  function renderNav() {
    const item = ([k, label, ic]) => `<a class="nav-item" href="#${k}" ${A.page === k ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`;
    $('#sideNav').innerHTML = NAV.map(item).join('');
    $('#bottomNav').innerHTML = NAV.map(item).join('');
  }
  function setHead(title, sub, actions = '') {
    $('#pageTitle').textContent = title;
    $('#pageSub').innerHTML = sub || '';
    $('#pageActions').innerHTML = actions;
  }
  function route() {
    const p = (location.hash || '#overview').slice(1);
    A.page = NAV.some((n) => n[0] === p) ? p : 'overview';
    renderNav();
    renderPage();
    window.scrollTo(0, 0);
  }
  function renderPage() {
    return ({ overview: pageOverview, schedule: pageSchedule, clients: pageClients, settings: pageSettings })[A.page]();
  }
  const loading = () => { $('#page').innerHTML = '<div class="skeleton" style="height:120px"></div><div class="skeleton" style="height:260px;margin-top:16px"></div>'; };

  async function fetchSlots(from, to) {
    const r = await call(() => api.get(`/api/admin/slots?from=${from}&to=${to}`));
    A.skew = r.now - Date.now(); A.today = r.today;
    r.slots.forEach((s) => A.slotCache.set(s.id, s));
    return r.slots;
  }
  async function ensureClients(force) {
    if (force || !A.clients.length) A.clients = (await call(() => api.get('/api/admin/clients'))).clients;
    return A.clients;
  }
  const isLocked = (s) => now() >= s.cutoffMs;
  const isPast = (s) => now() >= s.startMs;

  function buildPromoteMsg(s, person) {
    const courtLine = s.court || (A.settings && A.settings.location) || '';
    return [
      `🎾 哈囉 ${person.name}！好消息～`,
      `你候補的【${D.short(s.date)} ${s.start}–${s.end}｜${s.title}】剛剛有空位，系統已幫你自動遞補進正式名單囉！`,
      courtLine ? `📍 球場：${courtLine}${s.mapUrl ? `（${s.mapUrl}）` : ''}` : '',
      `⏰ 開課前 ${A.settings.cutoffHours} 小時以前若臨時無法上課，可到預約網自行換時段或取消：`,
      `${location.origin}/`,
      `到時候球場見！`,
    ].filter(Boolean).join('\n');
  }

  /* ================= 總覽 ================= */
  function lessonRow(s) {
    const empty = Math.max(0, s.capacity - s.roster.length);
    return `<div class="lesson-row" role="button" tabindex="0" data-action="open-slot" data-id="${s.id}">
      <div class="t">${s.start}<small>${s.end}</small></div>
      <div><h4>${esc(s.title)} ${s.courtShort ? `<span class="court-pill ${s.isAltCourt ? 'alt' : ''}" style="margin-left:4px">${icon('pin')}${esc(s.courtShort)}</span>` : ''}${isLocked(s) && !isPast(s) ? `<span class="tag tag-lock" style="margin-left:4px">${icon('lock')}名單鎖定</span>` : ''}${isPast(s) ? '<span class="tag tag-lock" style="margin-left:4px">已結束</span>' : ''}</h4>
        <div class="names">${s.roster.map((p) => `<span class="name-chip">${esc(p.name)}</span>`).join('')}
        ${s.capacity <= 10 ? '<span class="name-chip empty">空位</span>'.repeat(empty) : ''}
        ${s.waitlist.map((p) => `<span class="name-chip wait">候補 ${esc(p.name)}</span>`).join('')}</div></div>
      <div class="num" style="font-weight:600;font-size:16px">${s.bookedCount}<span class="muted">/${s.capacity}</span></div></div>`;
  }

  async function pageOverview() {
    const hr = +D.fromMs(now()).time.slice(0, 2);
    const hello = hr < 11 ? '早安' : hr < 18 ? '午安' : '晚安';
    setHead(`${hello}，教練`, `${D.long(A.today)} · 這是未來 7 天的概況`,
      `<button class="btn btn-ghost" data-action="copy-open">${icon('copy')}複製空位公告</button><button class="btn btn-ghost" data-action="batch">${icon('repeat')}批次排課</button><button class="btn btn-ball" data-action="new-slot">${icon('plus')}新增時段</button>`);
    loading();
    const end = D.add(A.today, 6);
    const [slots, clients, nextWeekSlots] = await Promise.all([
      fetchSlots(A.today, end),
      ensureClients(true),
      fetchSlots(D.add(A.today, 7), D.add(A.today, 13)),
    ]);
    const allOpen = [...slots, ...nextWeekSlots].filter((s) => s.status === 'open' && !isPast(s));
    const pendingNotify = [];
    allOpen.forEach((s) => {
      s.roster.forEach((p) => {
        if (p.promoted && !p.notifiedAt) pendingNotify.push({ s, p });
      });
    });
    const open = slots.filter((s) => s.status === 'open');
    const todayS = open.filter((s) => s.date === A.today);
    const tmrS = open.filter((s) => s.date === D.add(A.today, 1));
    const future = open.filter((s) => !isPast(s));
    const cap = future.reduce((a, s) => a + s.capacity, 0);
    const booked = future.reduce((a, s) => a + s.bookedCount, 0);
    const waits = future.reduce((a, s) => a + s.waitCount, 0);
    const fullN = future.filter((s) => s.bookedCount >= s.capacity).length;
    const fill = cap ? Math.round((booked / cap) * 100) : 0;
    const todayPeople = todayS.reduce((a, s) => a + s.bookedCount, 0);

    // 需要注意的事項：協助教練決策
    const alerts = [];
    future.forEach((s) => {
      const when = `${D.rel(s.date, A.today) || D.short(s.date)} ${s.start}`;
      if (s.waitCount && !isLocked(s)) alerts.push([s, 'trend', 'var(--amber)', `<b>${when} ${esc(s.title)}</b> 額滿且有 ${s.waitCount} 人候補，可考慮加開或擴編`]);
      else if (isLocked(s) && s.bookedCount === 0) alerts.push([s, 'alert', 'var(--clay)', `<b>${when} ${esc(s.title)}</b> 已截止但 0 人預約，可考慮取消`]);
      else if (!isLocked(s) && s.startMs - now() < 72 * TB.HOUR && s.bookedCount <= 1) alerts.push([s, 'info', 'var(--muted)', `<b>${when} ${esc(s.title)}</b> 目前只有 ${s.bookedCount} 人，快截止了`]);
    });

    const notifyHtml = pendingNotify.map(({ s, p }) => {
      const when = `${D.rel(s.date, A.today) || D.short(s.date)} ${s.start}`;
      return `<div class="alert-row notify-row" role="button" tabindex="0" data-action="open-slot" data-id="${s.id}">
        <span style="color:var(--amber)">${icon('message')}</span>
        <span style="flex:1;min-width:0"><span class="tag tag-wait" style="margin-right:6px">遞補待通知</span><b>${esc(p.name)}</b> 已補進 <b>${when} ${esc(s.title)}</b></span>
        <span class="actions" style="flex:none">
          <button type="button" class="btn btn-ball btn-sm" data-action="copy-notify" data-slot-id="${s.id}" data-booking-id="${p.bookingId}">${icon('copy')}複製 LINE 通知</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="mark-notified" data-booking-id="${p.bookingId}" title="標記為已通知">${icon('check')}已通知</button>
        </span>
      </div>`;
    }).join('');

    $('#page').innerHTML = `
      ${A.pinDefault ? `<div class="note note-warn banner">${icon('alert')}<div>你還在使用預設 PIN <b>1234</b>，任何人都能進入後台。<a href="#settings" style="font-weight:800">立即修改 →</a></div></div>` : ''}
      <div class="kpis">
        <div class="kpi accent"><div class="k-lbl">${icon('calendar')}今日課程</div><div class="k-val">${todayS.length}<small>堂</small></div><div class="k-sub">共 ${todayPeople} 位學員</div></div>
        <div class="kpi"><div class="k-lbl">${icon('users')}7 天預約率</div><div class="k-val">${fill}<small>%</small></div><div class="k-sub">${booked} / ${cap} 名額 · ${fullN} 堂額滿</div></div>
        <div class="kpi"><div class="k-lbl">${icon('hourglass')}候補人數</div><div class="k-val">${waits}<small>人</small></div><div class="k-sub">${waits ? '需求旺盛，可考慮加開' : '目前沒有人候補'}</div></div>
        <div class="kpi"><div class="k-lbl">${icon('userPlus')}學員總數</div><div class="k-val">${clients.length}<small>位</small></div><div class="k-sub">${clients.filter((c) => c.upcoming).length} 位有即將上的課</div></div>
      </div>
      <div class="grid-2">
        <section class="card"><div class="card-head"><h2>${icon('clock')}今天 · ${D.short(A.today)}</h2><span class="muted">${todayS.length} 堂</span></div>
          ${todayS.length ? todayS.map(lessonRow).join('') : '<div class="empty" style="padding:24px">今天沒有課，好好休息 🎾</div>'}</section>
        <section class="card"><div class="card-head"><h2>${icon('lock')}明天 · ${D.short(D.add(A.today, 1))}</h2><span class="muted">${tmrS.length} 堂</span></div>
          ${tmrS.length ? tmrS.map(lessonRow).join('') : '<div class="empty" style="padding:24px">明天沒有排課</div>'}</section>
      </div>
      <section class="card"><div class="card-head"><h2>${icon('sparkle')}需要注意</h2><span class="muted">未來 7 天${pendingNotify.length ? ` · ${pendingNotify.length} 位待通知` : ''}</span></div>
        ${notifyHtml}${alerts.length ? alerts.slice(0, 8).map(([s, ic, col, txt]) => `<div class="alert-row" role="button" tabindex="0" data-action="open-slot" data-id="${s.id}"><span style="color:${col}">${icon(ic)}</span><span>${txt}</span><span style="margin-left:auto;color:var(--muted)">${icon('right')}</span></div>`).join('')
          : (!notifyHtml ? `<div class="alert-row" style="cursor:default">${icon('check')}<span>一切順利，沒有需要處理的事項</span></div>` : '')}
      </section>`;
  }

  /* ================= 課表 ================= */
  async function pageSchedule() {
    if (!A.weekStart) A.weekStart = D.weekStart(A.today);
    const ws = A.weekStart, we = D.add(ws, 6);
    const isThis = ws === D.weekStart(A.today);
    setHead('課表', '點任一時段可查看名單、加人、修改或取消',
      `<div class="week-nav"><button class="icon-btn" data-action="week-prev" aria-label="上一週">${icon('left')}</button>
        <span class="lbl">${D.md(ws)} – ${D.md(we)}</span>
        <button class="icon-btn" data-action="week-next" aria-label="下一週">${icon('right')}</button></div>
      ${isThis ? '' : '<button class="btn btn-ghost btn-sm" data-action="week-today">回本週</button>'}
      <button class="btn btn-ghost" data-action="copy-open">${icon('copy')}空位公告</button>
      <button class="btn btn-ghost" data-action="export">${icon('download')}匯出</button>
      <button class="btn btn-ghost" data-action="batch">${icon('repeat')}批次排課</button>
      <button class="btn btn-ball" data-action="new-slot">${icon('plus')}新增時段</button>`);
    loading();
    const slots = await fetchSlots(ws, we);
    let html = '<div class="week">';
    for (let i = 0; i < 7; i++) {
      const d = D.add(ws, i);
      const list = slots.filter((s) => s.date === d);
      const openL = list.filter((s) => s.status === 'open');
      const b = openL.reduce((a, s) => a + s.bookedCount, 0), c = openL.reduce((a, s) => a + s.capacity, 0);
      const past = d < A.today;
      html += `<div class="wcol ${d === A.today ? 'today' : ''} ${past ? 'past' : ''}">
        <div class="whead"><small>週${D.WK[D.wd(d)]}${d === A.today ? ' · 今天' : ''}</small><b>${D.md(d)}</b>
          <span class="wsum">${openL.length ? `${openL.length} 堂 · ${b}/${c} 人` : '休息'}</span></div>
        ${list.map(wslot).join('')}
        ${past ? '' : `<button class="wadd" data-action="new-slot" data-date="${d}">${icon('plus')}新增</button>`}
      </div>`;
    }
    $('#page').innerHTML = html + '</div>';
  }

  function wslot(s) {
    const full = s.bookedCount >= s.capacity;
    const pct = Math.min(100, Math.round((s.bookedCount / s.capacity) * 100));
    const names = s.roster.map((p) => esc(p.name));
    return `<div class="wslot ${full && s.status === 'open' ? 'full' : ''} ${s.status === 'cancelled' ? 'cancel' : ''}" role="button" tabindex="0" data-action="open-slot" data-id="${s.id}"
        aria-label="${s.date} ${s.start} ${esc(s.title)} ${s.bookedCount}/${s.capacity} 人">
      <div class="wt"><b>${s.start}–${s.end}</b>${s.status === 'cancelled' ? `<span class="tag tag-cancel" style="padding:1px 6px">已取消</span>` : isLocked(s) && !isPast(s) ? icon('lock') : ''}</div>
      <div class="wtitle">${esc(s.title)}</div>
      ${s.courtShort ? `<div><span class="court-pill ${s.isAltCourt ? 'alt' : ''}" style="font-size:11px;padding:1px 6px">${icon('pin')}${esc(s.courtShort)}</span></div>` : ''}
      <div class="cap-bar ${full ? 'full' : ''}"><i style="width:${pct}%"></i></div>
      <div class="wcount"><span><b>${s.bookedCount}</b>/${s.capacity}${full ? ' 額滿' : ''}</span>${s.waitCount ? `<span style="color:var(--amber);font-weight:700">+${s.waitCount} 候補</span>` : ''}</div>
      <div class="wnames">${names.length ? names.join('、') : '<span class="muted">尚無人預約</span>'}</div>
    </div>`;
  }

  /* ================= 時段抽屜 ================= */
  function openSlotDrawer(id) {
    let s = A.slotCache.get(id);
    if (!s) return;
    const sh = sheet({ title: ' ', sub: ' ', drawer: true, body: '', label: '時段詳情' });
    let query = '';

    const refreshAfter = async (newSlot, msg) => {
      if (newSlot) { s = newSlot; A.slotCache.set(s.id, s); }
      draw();
      if (msg) toast(msg);
      quiet(renderPage());
      quiet(ensureClients(true));
    };

    function seat(p, i, wait) {
      const needNotify = !wait && p.promoted && !p.notifiedAt;
      const meta = wait
        ? `登記於 ${D.msLabel(p.createdAt)}`
        : `${p.by === 'admin' ? '教練代訂' : p.promoted ? (p.notifiedAt ? '候補遞補（已通知）' : '候補遞補') : '自行預約'} · ${D.msLabel(p.createdAt)}`;
      return `<div class="seat ${wait || needNotify ? 'wait' : ''}">
        <span class="seat-num">${wait ? '#' : ''}${i + 1}</span><span class="avatar soft">${esc(initials(p.name))}</span>
        <div class="who"><b>${esc(p.name)}${needNotify ? ' <span class="tag tag-wait" style="margin-left:4px">待通知</span>' : ''}</b><small><a href="tel:${esc(p.phone)}">${esc(fmtPhone(p.phone))}</a> · ${meta}</small></div>
        ${needNotify ? `<button class="btn btn-sm btn-ball" data-notify-copy="${p.bookingId}">${icon('copy')}複製通知</button>` : ''}
        ${wait ? `<button class="btn btn-sm btn-court" data-promote="${p.bookingId}">${icon('up')}遞補</button>` : ''}
        <button class="icon-btn danger" data-remove="${p.bookingId}" data-name="${esc(p.name)}" aria-label="移除 ${esc(p.name)}">${icon('x')}</button></div>`;
    }

    function draw() {
      const locked = isLocked(s), past = isPast(s), cancelled = s.status === 'cancelled';
      const courtList = (A.settings.courts || []).map((c) => c.name);
      sh.el.querySelector('.sheet-head h2').textContent = `${D.short(s.date)} ${s.start}–${s.end}`;
      sh.el.querySelector('.sheet-head .sub').innerHTML = `${esc(s.title)} · <span class="court-pill ${s.isAltCourt ? 'alt' : ''}">${icon('pin')}${esc(s.courtShort || s.court)}</span> · ${cancelled ? '<span class="tag tag-cancel">已取消</span>' : past ? '<span class="tag tag-lock">已結束</span>' : locked ? `<span class="tag tag-lock">${icon('lock')}名單已鎖定</span>` : '<span class="tag tag-open">開放預約中</span>'}`;
      const empty = Math.max(0, s.capacity - s.roster.length);
      sh.body.innerHTML = `
        ${cancelled ? `<div class="note note-danger" style="margin-bottom:16px">${icon('ban')}<div>此堂課已取消，學員端會顯示「教練已取消」。請記得另行通知學員。</div></div>`
          : locked && !past ? `<div class="note note-lock" style="margin-bottom:16px">${icon('lock')}<div>已進入開課前 ${A.settings.cutoffHours} 小時：學員<b>無法自行</b>預約或取消，候補不再自動遞補；教練仍可手動調整。</div></div>` : ''}
        <div class="drawer-sec">
          <h3><span>正式名單 <span class="num" style="margin-left:6px">${s.bookedCount} / ${s.capacity}</span></span>
            <button type="button" class="btn btn-ghost btn-sm" data-copy-reminder>${icon('copy')}複製 LINE 上課提醒</button></h3>
          <div class="roster">${s.roster.map((p, i) => seat(p, i)).join('')}
            ${s.capacity <= 12 ? Array.from({ length: empty }, () => '<div class="seat empty">空位</div>').join('') : empty ? `<div class="seat empty">尚有 ${empty} 個空位</div>` : ''}</div>
        </div>
        <div class="drawer-sec">
          <h3><span class="h3-lbl">${icon('userPlus')}幫學員報名</span></h3>
          <div class="search">${icon('search')}<input class="input" id="addQ" placeholder="搜尋姓名 / 電話，或輸入新學員" autocomplete="off" value="${esc(query)}"></div>
          <div id="addResults"></div>
        </div>
        ${s.waitlist.length ? `<div class="drawer-sec"><h3><span>候補名單</span><span>${s.waitlist.length} 人</span></h3>
          <div class="roster">${s.waitlist.map((p, i) => seat(p, i, true)).join('')}</div></div>` : ''}
        <div class="drawer-sec">
          <h3><span class="h3-lbl">${icon('edit')}時段設定</span></h3>
          <form id="editForm">
            <label class="field"><span>課程名稱</span><input name="title" value="${esc(s.title)}" maxlength="30"></label>
            <label class="field"><span>上課球場</span><input name="court" list="editCourtList" value="${esc(s.court || '')}" maxlength="60">
              <datalist id="editCourtList">${courtList.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
            <div class="row">
              <label class="field"><span>日期</span><input type="date" name="date" value="${s.date}"></label>
              <div class="field"><span>人數上限</span><div class="stepper"><button type="button" data-step="-1" aria-label="減少">−</button><output name="cap">${s.capacity}</output><button type="button" data-step="1" aria-label="增加">+</button></div></div>
            </div>
            <div class="row">
              <label class="field"><span>開始</span><input type="time" name="start" value="${s.start}" step="300"></label>
              <label class="field"><span>結束</span><input type="time" name="end" value="${s.end}" step="300"></label>
            </div>
            <label class="field"><span>備註（學員看得到）</span><input name="note" value="${esc(s.note || '')}" maxlength="200" placeholder="例如：請自備球拍、雨天改室內"></label>
            <button class="btn btn-court" type="submit">${icon('check')}儲存變更</button>
          </form>
        </div>
        <div class="drawer-sec">
          <h3>其他操作</h3>
          <div class="actions">
            ${cancelled ? `<button class="btn btn-outline" data-reopen>${icon('refresh')}重新開放</button>` : `<button class="btn btn-ghost" data-cancel-slot style="color:var(--clay)">${icon('ban')}取消這堂課</button>`}
            <button class="btn btn-ghost" data-delete ${s.roster.length || s.waitlist.length ? 'disabled title="已有學員，請改用取消課程"' : ''}>${icon('trash')}刪除時段</button>
          </div>
        </div>`;
      drawResults();
      const q = sh.body.querySelector('#addQ');
      q.addEventListener('input', () => { query = q.value; drawResults(); });
    }

    function drawResults() {
      const box = sh.body.querySelector('#addResults');
      const q = query.trim();
      if (!q) { box.innerHTML = ''; return; }
      const digits = q.replace(/\D/g, '');
      const taken = new Set([...s.roster, ...s.waitlist].map((p) => p.clientId));
      const matches = A.clients.filter((c) => !taken.has(c.id) && (c.name.includes(q) || (digits.length >= 3 && c.phone.includes(digits)))).slice(0, 6);
      const isPhone = digits.length >= 3 && digits.length === q.replace(/[\s-]/g, '').length;
      box.innerHTML = `<div class="search-results">
        ${matches.map((c) => `<button type="button" data-add-client="${c.id}"><span class="avatar soft">${esc(initials(c.name))}</span><b>${esc(c.name)}</b><small>${esc(fmtPhone(c.phone))}</small></button>`).join('')}
        <button type="button" data-new-client>${icon('plus')}<span>新增學員${isPhone ? '' : `「${esc(q)}」`}</span></button></div>
        <form id="newClientForm" hidden style="margin-top:10px">
          <div class="row"><label class="field"><span>姓名</span><input name="n" value="${isPhone ? '' : esc(q)}" maxlength="20"></label>
          <label class="field"><span>手機</span><input name="p" type="tel" inputmode="numeric" value="${isPhone ? esc(digits) : ''}"></label></div>
          <button class="btn btn-court btn-sm" type="submit">加入名單</button></form>`;
    }

    async function addBooking(payload) {
      try {
        const r = await api.post(`/api/admin/slots/${s.id}/bookings`, payload);
        query = ''; refreshAfter(r.slot, '已加入名單');
      } catch (e) {
        if (e.code !== 'FULL') { if (e.status === 401) logout(true); toast(e.message, 'error'); return; }
        const mode = await choice({
          title: '這堂已額滿', body: `<p>目前 ${s.bookedCount}/${s.capacity} 人。要怎麼處理？</p>`,
          options: [['waitlist', '加入候補', 'btn-court'], ['force', `超額加入（第 ${s.bookedCount + 1} 位）`, 'btn-ghost']],
        });
        if (!mode) return;
        const r = await call(() => api.post(`/api/admin/slots/${s.id}/bookings`, { ...payload, mode }));
        query = ''; refreshAfter(r.slot, mode === 'waitlist' ? '已加入候補' : '已超額加入');
      }
    }

    sh.el.addEventListener('click', async (e) => {
      const t = e.target;
      const step = t.closest('[data-step]');
      if (step) {
        const out = sh.body.querySelector('output[name=cap]');
        out.textContent = Math.max(1, Math.min(30, +out.textContent + +step.dataset.step));
        return;
      }
      if (t.closest('[data-copy-reminder]')) {
        const names = s.roster.length ? s.roster.map((p) => p.name).join('、') : '尚無學員';
        const rem = Math.max(0, s.capacity - s.bookedCount);
        const courtLine = s.court || A.settings.location;
        const lines = [
          `🎾【上課提醒】${D.short(s.date)} ${s.start}–${s.end}｜${s.title}`,
          courtLine ? `📍 球場：${courtLine}${s.mapUrl ? `（地圖：${s.mapUrl}）` : ''}` : '',
          `👥 名單（${s.bookedCount}/${s.capacity}）：${names}${rem && !isLocked(s) && s.status === 'open' ? `（尚有 ${rem} 位可報！）` : ''}`,
          s.note ? `💡 備註：${s.note}` : '',
          `請提前 5–10 分鐘到場暖身，球場見！`,
        ].filter(Boolean).join('\n');
        return copyText(lines, '已複製 LINE 上課提醒文案');
      }
      const addC = t.closest('[data-add-client]');
      if (addC) return addBooking({ clientId: addC.dataset.addClient });
      if (t.closest('[data-new-client]')) {
        const f = sh.body.querySelector('#newClientForm'); f.hidden = false;
        (f.elements.n.value ? f.elements.p : f.elements.n).focus(); return;
      }
      const rm = t.closest('[data-remove]');
      if (rm) {
        const inWait = s.waitlist.some((p) => p.bookingId === rm.dataset.remove);
        const nextUp = !inWait && s.waitlist[0] && !isLocked(s) ? `<div class="note note-info">${icon('up')}<div>候補第 1 位 <b>${esc(s.waitlist[0].name)}</b> 將自動遞補。</div></div>` : '';
        const ok = await confirmSheet({ title: `將 ${rm.dataset.name} 移出${inWait ? '候補' : '名單'}？`, body: `<p>${D.short(s.date)} ${s.start} ${esc(s.title)}</p>${nextUp}`, confirmText: '移除', danger: true });
        if (!ok) return;
        const r = await call(() => api.del(`/api/admin/bookings/${rm.dataset.remove}`));
        return refreshAfter(r.slot, r.promoted ? `已移除，並自動遞補 ${r.promoted} 位候補` : '已移除');
      }
      const nc = t.closest('[data-notify-copy]');
      if (nc) {
        const p = s.roster.find((x) => x.bookingId === nc.dataset.notifyCopy);
        if (!p) return;
        await copyText(buildPromoteMsg(s, p), null);
        const r = await call(() => api.post(`/api/admin/bookings/${p.bookingId}/notify`, {}));
        return refreshAfter(r.slot, `已複製 ${p.name} 的 LINE 遞補通知，並標記為已通知`);
      }
      const pr = t.closest('[data-promote]');
      if (pr) {
        try {
          const r = await api.post(`/api/admin/bookings/${pr.dataset.promote}/promote`, {});
          return refreshAfter(r.slot, '已遞補進正式名單');
        } catch (er) {
          if (er.code !== 'FULL') return toast(er.message, 'error');
          const ok = await confirmSheet({ title: '名額已滿', body: `<p>確定要超額遞補嗎？遞補後將變成 ${s.bookedCount + 1}/${s.capacity} 人。</p>`, confirmText: '超額遞補' });
          if (!ok) return;
          const r = await call(() => api.post(`/api/admin/bookings/${pr.dataset.promote}/promote`, { force: true }));
          return refreshAfter(r.slot, '已超額遞補');
        }
      }
      if (t.closest('[data-cancel-slot]')) {
        const names = s.roster.map((p) => `${esc(p.name)}（${esc(fmtPhone(p.phone))}）`).join('<br>');
        const ok = await confirmSheet({
          title: '取消這堂課？',
          body: `<p><b>${D.long(s.date)} ${s.start}–${s.end}</b> ${esc(s.title)}</p>
            ${s.roster.length ? `<div class="note note-warn">${icon('alert')}<div>目前有 ${s.roster.length} 位學員已預約，學員端會顯示「教練已取消」，<b>請記得另行通知</b>：<br>${names}</div></div>` : '<p class="muted">目前沒有學員預約。</p>'}`,
          confirmText: '取消課程', cancelText: '返回', danger: true,
        });
        if (!ok) return;
        const r = await call(() => api.patch(`/api/admin/slots/${s.id}`, { status: 'cancelled' }));
        return refreshAfter(r.slot, '已取消這堂課');
      }
      if (t.closest('[data-reopen]')) {
        const r = await call(() => api.patch(`/api/admin/slots/${s.id}`, { status: 'open' }));
        return refreshAfter(r.slot, '已重新開放');
      }
      if (t.closest('[data-delete]')) {
        const ok = await confirmSheet({ title: '刪除這個時段？', body: '<p>此操作無法復原。</p>', confirmText: '刪除', danger: true });
        if (!ok) return;
        await call(() => api.del(`/api/admin/slots/${s.id}`));
        A.slotCache.delete(s.id); sh.close(); toast('已刪除時段'); renderPage();
      }
    });

    sh.el.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      if (f.id === 'newClientForm') {
        const name = f.elements.n.value.trim(), phone = f.elements.p.value.replace(/\D/g, '');
        if (!name || phone.length < 8) return toast('請填寫姓名與正確的手機號碼', 'error');
        return addBooking({ name, phone });
      }
      if (f.id === 'editForm') {
        const el = f.elements;
        const body = {
          title: el.title.value, court: el.court.value, date: el.date.value, start: el.start.value, end: el.end.value,
          capacity: +sh.body.querySelector('output[name=cap]').textContent, note: el.note.value,
        };
        const r = await call(() => api.patch(`/api/admin/slots/${s.id}`, body));
        refreshAfter(r.slot, r.promoted ? `已儲存，並自動遞補 ${r.promoted} 位候補` : '已儲存變更');
      }
    });

    ensureClients().then(() => drawResults()).catch(() => {});
    draw();
  }

  /** 多選項 Sheet */
  function choice({ title, body, options }) {
    return new Promise((resolve) => {
      let val = null;
      const sh = sheet({
        title, body,
        foot: options.map(([v, label, cls]) => `<button class="btn ${cls} btn-block" data-v="${v}">${label}</button>`).join('') + '<button class="btn btn-text" data-close>取消</button>',
        onClose: () => resolve(val),
      });
      sh.el.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { val = b.dataset.v; sh.close(); } });
    });
  }

  /* ================= 新增 / 批次 ================= */
  const addMin = (t, m) => { const [h, mm] = t.split(':').map(Number); const x = Math.min(23 * 60 + 59, h * 60 + mm + m); return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
  const minutesBetween = (a, b) => { const [h1, m1] = a.split(':').map(Number); const [h2, m2] = b.split(':').map(Number); return h2 * 60 + m2 - (h1 * 60 + m1); };
  const lastDur = () => +localStorage.getItem('tb_dur') || 60;
  const titleList = () => [...new Set([...A.slotCache.values()].map((s) => s.title))].slice(0, 20);
  const courtNames = () => (A.settings && A.settings.courts ? A.settings.courts.map((c) => c.name) : ['景觀大道網球場（橋下半室內）', '天公壇球場（公六網球場）']);

  function stepperHtml(name, val) {
    return `<div class="stepper"><button type="button" data-st="-1" aria-label="減少">−</button><output name="${name}">${val}</output><button type="button" data-st="1" aria-label="增加">+</button></div>`;
  }
  function bindStepper(root) {
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-st]'); if (!b) return;
      const o = b.parentElement.querySelector('output');
      o.textContent = Math.max(1, Math.min(30, +o.textContent + +b.dataset.st));
      o.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  function openNewSlot(date) {
    const d = date && date >= A.today ? date : A.today;
    const start = '20:00';
    const courts = courtNames();
    const sh = sheet({
      title: '新增時段', sub: '單一堂課；固定課表請用「批次排課」',
      body: `<form id="newSlot">
        <label class="field"><span>日期</span><input type="date" name="date" value="${d}" min="${A.today}" required></label>
        <div class="row">
          <label class="field"><span>開始</span><input type="time" name="start" value="${start}" step="300" required></label>
          <label class="field"><span>結束</span><input type="time" name="end" value="${addMin(start, lastDur())}" step="300" required></label>
        </div>
        <label class="field"><span>課程名稱</span><input name="title" list="titleList" placeholder="例如：網球發球初級班、零基礎小班團體" maxlength="30">
          <datalist id="titleList">${titleList().map((t) => `<option value="${esc(t)}">`).join('')}</datalist></label>
        <label class="field"><span>上課球場</span><input name="court" list="newCourtList" value="${esc(courts[0] || '')}" maxlength="60">
          <datalist id="newCourtList">${courts.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
        <div class="field"><span>人數上限</span>${stepperHtml('cap', A.settings.capacity)}<small>預設為 ${A.settings.capacity} 人，可在設定中修改</small></div>
        <label class="field"><span>備註（選填，學員看得到）</span><input name="note" maxlength="200" placeholder="例如：零基礎友善・可借拍體驗"></label>
      </form>`,
      foot: '<div class="sheet-foot two" style="padding:0;border:0"><button class="btn btn-ghost btn-block" data-close>取消</button><button class="btn btn-ball btn-block" type="submit" form="newSlot">建立時段</button></div>',
    });
    const f = sh.el.querySelector('#newSlot');
    bindStepper(f);
    const el = f.elements;
    let endTouched = false;
    el.end.addEventListener('input', () => { endTouched = true; });
    el.start.addEventListener('change', () => { if (!endTouched && el.start.value) el.end.value = addMin(el.start.value, lastDur()); });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = { date: el.date.value, start: el.start.value, end: el.end.value, title: el.title.value || '小班團體課', court: el.court.value, capacity: +f.querySelector('output').textContent, note: el.note.value };
      const r = await call(() => api.post('/api/admin/slots', body));
      localStorage.setItem('tb_dur', String(minutesBetween(body.start, body.end)));
      sh.close(); toast(`已新增 ${D.short(r.slot.date)} ${r.slot.start} 的時段`);
      if (A.page === 'schedule') A.weekStart = D.weekStart(r.slot.date);
      renderPage();
    });
  }

  function openBatch() {
    const wdOrder = [1, 2, 3, 4, 5, 6, 0];
    const courts = courtNames();
    const rowHtml = (st = '20:00', en, title = '') => `<div class="time-row">
      <input type="time" data-f="start" value="${st}" step="300" aria-label="開始時間">
      <input type="time" data-f="end" value="${en || addMin(st, lastDur())}" step="300" aria-label="結束時間">
      <input data-f="title" value="${esc(title)}" placeholder="課程名稱" list="titleList2" aria-label="課程名稱">
      <button type="button" class="icon-btn danger" data-delrow aria-label="刪除此時段">${icon('x')}</button></div>`;
    const sh = sheet({
      title: '批次排課', sub: '設定一次，自動產生每週固定時段',
      body: `<form id="batchForm">
        <div class="row">
          <label class="field"><span>從</span><input type="date" name="startDate" value="${A.today}" min="${A.today}"></label>
          <label class="field"><span>到</span><input type="date" name="endDate" value="${D.add(A.today, 27)}" min="${A.today}"></label>
        </div>
        <div class="field"><span>每週哪幾天
          <span style="float:right;font-weight:600"><button type="button" class="btn-text btn" data-preset="wk">平日</button><button type="button" class="btn-text btn" data-preset="we">週末</button><button type="button" class="btn-text btn" data-preset="all">每天</button></span></span>
          <div class="wd-chips">${wdOrder.map((w) => `<label><input type="checkbox" name="wd" value="${w}" ${[1, 3, 5].includes(w) ? 'checked' : ''}><span>${D.WK[w]}</span></label>`).join('')}</div></div>
        <label class="field"><span>上課球場</span><input name="court" list="batchCourtList" value="${esc(courts[0] || '')}" maxlength="60">
          <datalist id="batchCourtList">${courts.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
        <div class="field"><span>每天的時段</span>
          <div id="rows">${rowHtml('20:00', '21:00', '零基礎小班團體')}</div>
          <datalist id="titleList2">${titleList().map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
          <button type="button" class="btn btn-text" data-addrow style="justify-self:start">${icon('plus')}再加一個時段</button></div>
        <div class="field"><span>每堂人數上限</span>${stepperHtml('cap', A.settings.capacity)}</div>
        <div class="preview-count" id="preview"></div>
      </form>`,
      foot: '<div class="sheet-foot two" style="padding:0;border:0"><button class="btn btn-ghost btn-block" data-close>取消</button><button class="btn btn-ball btn-block" type="submit" form="batchForm" id="batchGo">建立</button></div>',
    });
    const f = sh.el.querySelector('#batchForm');
    bindStepper(f);
    const readRows = () => $$('.time-row', f).map((r) => ({ start: r.querySelector('[data-f=start]').value, end: r.querySelector('[data-f=end]').value, title: r.querySelector('[data-f=title]').value.trim() })).filter((t) => t.start && t.end && t.end > t.start);
    const wds = () => $$('input[name=wd]:checked', f).map((x) => +x.value);
    function preview() {
      const a = f.elements.startDate.value, b = f.elements.endDate.value, w = wds(), rows = readRows();
      let days = 0;
      if (a && b && a <= b) for (let d = a; d <= b; d = D.add(d, 1)) if (w.includes(D.wd(d))) days++;
      const n = days * rows.length;
      $('#preview', sh.el).innerHTML = n ? `${icon('calendar')} 將建立 <b class="num">${n}</b> 個時段（${days} 天 × ${rows.length} 個時段）<br><small class="muted">已存在的相同日期與時間會自動略過，不會重複</small>` : '請選擇日期區間、星期與至少一個時段';
      $('#batchGo', sh.el).textContent = n ? `建立 ${n} 個時段` : '建立';
      $('#batchGo', sh.el).disabled = !n;
    }
    f.addEventListener('input', preview);
    f.addEventListener('change', preview);
    f.addEventListener('click', (e) => {
      if (e.target.closest('[data-addrow]')) { const rs = readRows(); const last = rs[rs.length - 1]; f.querySelector('#rows').insertAdjacentHTML('beforeend', rowHtml(last ? last.end : '18:30')); preview(); }
      const del = e.target.closest('[data-delrow]'); if (del) { del.closest('.time-row').remove(); preview(); }
      const pre = e.target.closest('[data-preset]');
      if (pre) {
        const set = { wk: [1, 2, 3, 4, 5], we: [6, 0], all: [0, 1, 2, 3, 4, 5, 6] }[pre.dataset.preset];
        $$('input[name=wd]', f).forEach((x) => { x.checked = set.includes(+x.value); }); preview();
      }
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = { startDate: f.elements.startDate.value, endDate: f.elements.endDate.value, weekdays: wds(), times: readRows(), court: f.elements.court.value, capacity: +f.querySelector('output').textContent, title: '小班團體課' };
      const r = await call(() => api.post('/api/admin/slots/batch', body));
      sh.close();
      toast(`已建立 ${r.created} 個時段${r.skipped ? `，略過 ${r.skipped} 個重複` : ''}`);
      renderPage();
    });
    preview();
  }

  /* ================= 學員 ================= */
  async function pageClients() {
    setHead('學員', '點選學員可查看上課紀錄與備註', '');
    loading();
    const clients = await ensureClients(true);
    $('#pageSub').textContent = `共 ${clients.length} 位學員 · 學員第一次預約時會自動建立`;
    $('#page').innerHTML = `
      <div class="toolbar"><div class="search">${icon('search')}<input class="input" id="cq" placeholder="搜尋姓名、電話或備註" autocomplete="off"></div></div>
      <div id="clientTable"></div>`;
    const draw = (q = '') => {
      const d = q.replace(/\D/g, '');
      const list = clients.filter((c) => !q || c.name.includes(q) || (c.note || '').includes(q) || (d.length >= 3 && c.phone.includes(d)));
      $('#clientTable').innerHTML = list.length ? `<table class="table"><thead><tr><th>學員</th><th>電話</th><th>即將上課</th><th>已上課</th><th class="hide-sm">取消</th><th class="hide-sm">最近上課</th><th class="hide-sm">備註</th></tr></thead><tbody>
        ${list.map((c) => `<tr data-action="open-client" data-id="${c.id}" tabindex="0" role="button">
          <td><div class="person"><span class="avatar soft">${esc(initials(c.name))}</span>${esc(c.name)}</div></td>
          <td class="num">${esc(fmtPhone(c.phone))}</td>
          <td>${c.upcoming ? `<span class="tag tag-open">${c.upcoming} 堂</span>` : '<span class="muted">—</span>'}</td>
          <td class="num">${c.attended}</td>
          <td class="num hide-sm">${c.cancelled || '<span class="muted">0</span>'}</td>
          <td class="hide-sm">${c.last ? D.short(D.fromMs(c.last).date) : '<span class="muted">—</span>'}</td>
          <td class="hide-sm muted" style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.note || '')}</td></tr>`).join('')}
        </tbody></table>` : `<div class="empty"><h3>${q ? '找不到符合的學員' : '還沒有學員'}</h3><p>${q ? '換個關鍵字試試' : '把學員預約頁網址分享出去，學員第一次預約時會自動出現在這裡。'}</p></div>`;
    };
    draw();
    $('#cq').addEventListener('input', (e) => draw(e.target.value.trim()));
  }

  async function openClient(id) {
    const r = await call(() => api.get(`/api/admin/clients/${id}`));
    const c = r.client;
    const n = now();
    const upcoming = r.history.filter((h) => h.status === 'booked' && h.slot.startMs > n && h.slot.status === 'open').length;
    const attended = r.history.filter((h) => h.status === 'booked' && h.slot.startMs <= n && h.slot.status === 'open').length;
    const cancelled = r.history.filter((h) => h.status === 'cancelled').length;
    const statusTag = (h) => {
      if (h.slot.status === 'cancelled') return '<span class="tag tag-cancel">課程取消</span>';
      if (h.status === 'cancelled') return `<span class="tag tag-lock">${h.cancelledBy === 'admin' ? '教練移除' : '自行取消'}</span>`;
      if (h.status === 'waitlist') return '<span class="tag tag-wait">候補</span>';
      return h.slot.startMs <= n ? '<span class="tag tag-full">已上課</span>' : '<span class="tag tag-open">已預約</span>';
    };
    const sh = sheet({
      title: esc(c.name), sub: `<a href="tel:${esc(c.phone)}" class="num" style="color:var(--court-700)">${esc(fmtPhone(c.phone))}</a> · 加入於 ${D.short(D.fromMs(c.createdAt).date)}`, drawer: true,
      body: `
        <div class="kpis" style="grid-template-columns:repeat(3,1fr);gap:10px">
          <div class="kpi"><div class="k-lbl">即將上課</div><div class="k-val">${upcoming}</div></div>
          <div class="kpi"><div class="k-lbl">已上課</div><div class="k-val">${attended}</div></div>
          <div class="kpi"><div class="k-lbl">取消</div><div class="k-val">${cancelled}</div></div>
        </div>
        <form id="clientForm" class="drawer-sec">
          <div class="row"><label class="field"><span>姓名</span><input name="name" value="${esc(c.name)}" maxlength="20"></label>
          <label class="field"><span>手機</span><input name="phone" type="tel" value="${esc(c.phone)}"></label></div>
          <label class="field"><span>教練備註（僅教練可見）</span><textarea name="note" placeholder="例如：反手需加強、右膝舊傷、已繳 10 堂課費">${esc(c.note)}</textarea></label>
          <button class="btn btn-court" type="submit">${icon('check')}儲存</button>
        </form>
        <div class="drawer-sec"><h3>上課紀錄</h3>
          ${r.history.length ? r.history.map((h) => `<div class="hist-item"><span class="d">${D.short(h.slot.date)} ${h.slot.start}</span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(h.slot.title)}</span>${statusTag(h)}</div>`).join('') : '<p class="muted">尚無紀錄</p>'}
        </div>`,
    });
    sh.el.querySelector('#clientForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const el = e.target.elements;
      await call(() => api.patch(`/api/admin/clients/${c.id}`, { name: el.name.value, phone: el.phone.value, note: el.note.value }), '已儲存學員資料');
      await ensureClients(true);
      if (A.page === 'clients') renderPage();
    });
  }

  /* ================= 設定 ================= */
  async function pageSettings() {
    setHead('設定', '學員頁的顯示資訊與預約規則', '');
    const s = A.settings;
    const share = `${location.origin}/`;
    $('#page').innerHTML = `
      <div class="settings-grid">
        <form class="card" id="basicForm">
          <div class="card-head"><h2>${icon('edit')}基本資訊</h2></div>
          <label class="field"><span>教練 / 品牌名稱</span><input name="coachName" value="${esc(s.coachName)}" maxlength="40"></label>
          <label class="field"><span>主要球場說明</span><input name="location" value="${esc(s.location)}" maxlength="60"></label>
          <div class="row">
            <label class="field"><span>LINE 顯示文字</span><input name="contact" value="${esc(s.contact)}" maxlength="60" placeholder="LINE 官方帳號：@053vwbkl"></label>
            <label class="field"><span>LINE 加好友連結</span><input name="lineUrl" value="${esc(s.lineUrl || '')}" maxlength="120" placeholder="https://lin.ee/YsKFp2T"></label>
          </div>
          <label class="field"><span>Threads 連結</span><input name="threadsUrl" value="${esc(s.threadsUrl || '')}" maxlength="120" placeholder="https://www.threads.com/@hsinchu_niohy_tennis"><small>超過截止時間無法取消或想詢問體驗時，學員可直接點連結加 LINE</small></label>
          <div class="card-head" style="margin-top:20px"><h2>${icon('lock')}預約規則</h2></div>
          <div class="row">
            <div class="field"><span>新時段預設人數</span>${stepperHtml('capacity', s.capacity)}</div>
            <label class="field"><span>截止時間（開課前）</span><select name="cutoffHours">
              ${[6, 12, 24, 36, 48, 72].map((h) => `<option value="${h}" ${+s.cutoffHours === h ? 'selected' : ''}>${h} 小時</option>`).join('')}
              ${[6, 12, 24, 36, 48, 72].includes(+s.cutoffHours) ? '' : `<option value="${s.cutoffHours}" selected>${s.cutoffHours} 小時</option>`}</select></label>
          </div>
          <div class="note note-info" style="margin-bottom:14px">${icon('info')}<div>截止時間一改就套用到<b>所有</b>時段；人數上限只影響<b>之後新增</b>的時段（既有時段請在課表中個別調整）。</div></div>
          <button class="btn btn-ball" type="submit">${icon('check')}儲存設定</button>
        </form>
        <div style="display:grid;gap:16px">
          <section class="card">
            <div class="card-head"><h2>${icon('external')}分享給學員</h2></div>
            <p class="muted" style="margin:0 0 10px">把這個網址貼到 LINE 群組或 IG 簡介，學員就能直接預約：</p>
            <div class="row" style="align-items:center"><input class="input num" value="${share}" readonly id="shareUrl"><button class="btn btn-court" data-copy style="flex:none">複製</button></div>
          </section>
          <form class="card" id="pinForm">
            <div class="card-head"><h2>${icon('lock')}後台 PIN 碼</h2>${A.pinDefault ? '<span class="tag tag-last">仍為預設值</span>' : ''}</div>
            <div class="row">
              <label class="field"><span>新 PIN（4–8 位數字）</span><input name="p1" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label>
              <label class="field"><span>再輸入一次</span><input name="p2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label>
            </div>
            <button class="btn btn-court" type="submit">更新 PIN</button>
          </form>
          <section class="card danger-zone">
            <div class="card-head"><h2 style="color:var(--clay)">${icon('alert')}資料管理</h2></div>
            <p class="muted" style="margin:0 0 12px">正式使用前，建議先清空示範資料。</p>
            <div class="actions"><button class="btn btn-ghost" data-reset="demo">${icon('refresh')}重置為示範資料</button><button class="btn btn-danger" data-reset="empty">${icon('trash')}清空所有資料</button></div>
          </section>
        </div>
      </div>`;
    const bf = $('#basicForm');
    bindStepper(bf);
    bf.addEventListener('submit', async (e) => {
      e.preventDefault();
      const el = bf.elements;
      const r = await call(() => api.put('/api/admin/settings', {
        coachName: el.coachName.value, location: el.location.value, contact: el.contact.value,
        lineUrl: el.lineUrl.value, threadsUrl: el.threadsUrl.value,
        capacity: +bf.querySelector('output').textContent, cutoffHours: +el.cutoffHours.value,
      }), '設定已儲存');
      A.settings = r.settings;
      $('#sideName').textContent = r.settings.coachName;
      if ($('#mobName')) $('#mobName').textContent = r.settings.coachName;
    });
    const pf = $('#pinForm');
    pf.addEventListener('submit', async (e) => {
      e.preventDefault();
      const p1 = pf.elements.p1.value, p2 = pf.elements.p2.value;
      if (!/^\d{4,8}$/.test(p1)) return toast('PIN 需為 4–8 位數字', 'error');
      if (p1 !== p2) return toast('兩次輸入的 PIN 不一致', 'error');
      await call(() => api.put('/api/admin/settings', { newPin: p1 }), 'PIN 已更新，請記住新的 PIN');
      A.pinDefault = p1 === '1234'; pf.reset(); renderPage();
    });
    $('[data-copy]').addEventListener('click', () => copyText(share, '已複製網址'));
    $$('[data-reset]').forEach((b) => b.addEventListener('click', async () => {
      const demo = b.dataset.reset === 'demo';
      const ok = await confirmSheet({
        title: demo ? '重置為示範資料？' : '清空所有資料？',
        body: `<div class="note note-danger">${icon('alert')}<div>所有時段、預約與學員資料都會${demo ? '被示範資料取代' : '<b>永久刪除</b>'}，設定與 PIN 會保留。此操作無法復原。</div></div>`,
        confirmText: demo ? '重置' : '永久清空', danger: true,
      });
      if (!ok) return;
      await call(() => api.post('/api/admin/reset', { mode: demo ? 'demo' : 'empty' }), demo ? '已重置為示範資料' : '已清空，可以開始排正式課表了');
      A.slotCache.clear(); A.clients = [];
    }));
  }

  /* ================= 全域事件 ================= */
  function bind() {
    $('#loginBall').innerHTML = brandLogo();
    $('#sideBall').innerHTML = brandLogo();
    if ($('#mobBall')) $('#mobBall').innerHTML = brandLogo();
    $$('[data-ico]').forEach((el) => { el.outerHTML = icon(el.dataset.ico); });
    $('#keypad').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) pressKey(b.dataset.k); });
    document.addEventListener('keydown', (e) => {
      if (!$('#login').hidden) {
        if (/^\d$/.test(e.key)) pressKey(e.key);
        else if (e.key === 'Backspace') pressKey('del');
        else if (e.key === 'Enter') pressKey('go');
        return;
      }
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button][data-action]')) { e.preventDefault(); e.target.click(); }
    });
    $('#app').addEventListener('click', async (e) => {
      const el = e.target.closest('[data-action]');
      if (!el) return;
      const a = el.dataset.action;
      if (a === 'open-slot') openSlotDrawer(el.dataset.id);
      else if (a === 'copy-notify') {
        e.stopPropagation();
        const s = A.slotCache.get(el.dataset.slotId);
        const p = s && s.roster.find((x) => x.bookingId === el.dataset.bookingId);
        if (!s || !p) return;
        await copyText(buildPromoteMsg(s, p), null);
        await call(() => api.post(`/api/admin/bookings/${p.bookingId}/notify`, {}));
        toast(`已複製 ${p.name} 的 LINE 遞補通知，並標記為已通知`);
        renderPage();
      } else if (a === 'mark-notified') {
        e.stopPropagation();
        await call(() => api.post(`/api/admin/bookings/${el.dataset.bookingId}/notify`, {}), '已標記為已通知');
        renderPage();
      } else if (a === 'open-client') openClient(el.dataset.id);
      else if (a === 'new-slot') openNewSlot(el.dataset.date);
      else if (a === 'batch') openBatch();
      else if (a === 'week-prev') { A.weekStart = D.add(A.weekStart, -7); pageSchedule(); }
      else if (a === 'week-next') { A.weekStart = D.add(A.weekStart, 7); pageSchedule(); }
      else if (a === 'week-today') { A.weekStart = D.weekStart(A.today); pageSchedule(); }
      else if (a === 'copy-open') {
        const from = A.page === 'schedule' && A.weekStart ? A.weekStart : A.today;
        const to = D.add(from, A.page === 'schedule' ? 6 : 13);
        const slots = await fetchSlots(from, to);
        const avail = slots.filter((s) => s.status === 'open' && !isLocked(s) && s.bookedCount < s.capacity);
        if (!avail.length) return toast('這段期間沒有尚有空位的時段', 'error');
        const lines = [
          `🎾【新竹網球開班時間表｜零基礎友善】`,
          `未特別標示皆在「景觀大道網球場」（橋下半室內，遮陽避雨）`,
          '',
          ...avail.map((s) => `・${D.short(s.date)} ${s.start}–${s.end}｜${s.title}${s.isAltCourt ? `（${s.courtShort}）` : ''} — 招生中（剩 ${s.capacity - s.bookedCount} 位）`),
          '',
          `⏰ 開課前 ${A.settings.cutoffHours} 小時截止預約／改期`,
          A.settings.lineUrl ? `💬 詢問費用、借拍體驗：${A.settings.lineUrl}（${A.settings.contact}）` : '',
          `👉 線上排課卡位：${location.origin}/`,
        ].filter((x, i, arr) => x !== '' || arr[i - 1] !== '').join('\n');
        copyText(lines, `已複製 ${avail.length} 個開放時段公告，可直接貼到 Threads 或 LINE！`);
      } else if (a === 'export') {
        const ws = A.weekStart || D.weekStart(A.today);
        location.href = `/api/admin/export?from=${ws}&to=${D.add(ws, 27)}&token=${encodeURIComponent(A.token)}`;
        toast('已匯出 4 週名單（CSV，可用 Excel 開啟）');
      } else if (a === 'logout') logout();
    });
    window.addEventListener('hashchange', () => { if (A.token) route(); });
    // 回到分頁時自動更新
    document.addEventListener('visibilitychange', () => { if (!document.hidden && A.token && !$('#app').hidden && !$('.sheet')) quiet(renderPage()); });
  }

  async function init() {
    bind();
    try { const r = await api.get('/api/settings'); A.pinDefault = r.pinIsDefault; A.today = r.today; A.skew = r.now - Date.now(); } catch { /* ignore */ }
    if (A.token) enterApp(); else showLogin();
  }
  init();
})();
