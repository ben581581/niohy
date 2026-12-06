/* 學員端：瀏覽時段 → 預約／候補 → 管理我的課程 */
(() => {
  const { $, $$, esc, icon, ballSvg, brandLogo, niohySvg, heroMotifSvg, D, makeApi, toast, sheet, confirmSheet, balls, initials, downloadIcs, fmtPhone } = TB;
  const DAYS = 21;
  const S = {
    token: localStorage.getItem('tb_token') || '',
    me: null, settings: { coachName: '網球課', capacity: 4, cutoffHours: 24, location: '', contact: '' },
    today: D.today(), slots: [], mine: [], selected: null, tab: 'book', view: 'day',
    skew: 0, loaded: false, isDemo: false, demoClients: [],
  };
  const api = makeApi(() => (S.token ? { Authorization: `Bearer ${S.token}` } : {}));
  const now = () => Date.now() + S.skew;
  const H = () => S.settings.cutoffHours;

  const setToken = (t) => { S.token = t; t ? localStorage.setItem('tb_token', t) : localStorage.removeItem('tb_token'); };

  /* ---------- 狀態判斷：所有畫面共用同一套規則 ---------- */
  function stateOf(s) {
    const n = now();
    const locked = s.locked || n >= s.cutoffMs;
    const past = s.past || n >= s.startMs;
    if (s.status === 'cancelled') return 'cancelled';
    if (past) return 'past';
    if (s.my && s.my.status === 'booked') return locked ? 'mine-locked' : 'mine';
    if (s.my && s.my.status === 'waitlist') return locked ? 'wait-expired' : 'waiting';
    if (locked) return 'locked';
    if (s.bookedCount >= s.capacity) return 'full';
    return 'open';
  }
  const STATE_TEXT = {
    open: '可預約', full: '已額滿，可候補', locked: '已截止', mine: '你已預約', 'mine-locked': '你已預約，名單已鎖定',
    waiting: '候補中', 'wait-expired': '候補未遞補', cancelled: '教練已取消', past: '已結束',
  };

  const visibleOn = (day) => S.slots.filter((s) => s.date === day && (s.my || (s.status === 'open' && !(s.past || now() >= s.startMs))));
  const findSlot = (id) => S.slots.find((s) => s.id === id) || (S.mine.find((b) => b.slot.id === id) || {}).slot;

  /* ---------- 資料 ---------- */
  async function refresh(first) {
    try {
      const to = D.add(S.today, DAYS - 1);
      const [sl, mine] = await Promise.all([
        api.get(`/api/slots?from=${S.today}&to=${to}`),
        S.me ? api.get('/api/me/bookings') : Promise.resolve({ bookings: [] }),
      ]);
      S.slots = sl.slots; S.skew = sl.now - Date.now();
      if (sl.today !== S.today) S.today = sl.today;
      S.mine = mine.bookings;
      S.loaded = true;
      if (first || !S.selected) S.selected = pickDefaultDay();
      render();
    } catch (e) {
      if (e.status === 401) { setToken(''); S.me = null; renderUser(); }
      toast(e.message, 'error');
    }
  }
  function pickDefaultDay() {
    for (let i = 0; i < DAYS; i++) {
      const d = D.add(S.today, i);
      if (visibleOn(d).some((s) => ['open', 'mine', 'waiting'].includes(stateOf(s)))) return d;
    }
    return S.today;
  }

  /* ---------- Render ---------- */
  function render() { renderStrip(); renderSlots(); renderMine(); renderNextBanner(); }

  function applySettings() {
    const st = S.settings;
    $('#coachName').textContent = st.coachName;
    if ($('#coachHandle')) $('#coachHandle').textContent = st.handle || '@hsinchu_niohy_tennis';
    document.title = `${st.coachName}｜預約排課`;
    const badges = st.bioBadges || ['PTR 國際認證', '中華網協 B 級', '10 年教學經驗', '零基礎友善 · 可借拍'];
    const courts = st.courts || [];
    if ($('#coachCard')) {
      $('#coachCard').innerHTML = `
        <div class="bento-studio">
          <div class="bento-top">
            <div class="bento-bio">
              <div class="bento-eyebrow">COACH PROFILE · 教學資歷</div>
              <strong>${esc(st.tagline || '隨時能開始 · 分享網球的樂趣')}</strong>
              <div class="bento-creds">${badges.map(esc).join(' · ')}</div>
            </div>
            ${st.lineUrl ? `<a class="bento-line-cta" href="${esc(st.lineUrl)}" target="_blank" rel="noopener"><i></i>LINE 諮詢 ${icon('arrowUpRight')}</a>` : ''}
          </div>
          ${courts.length ? `<div class="bento-courts">
            ${courts.map((c, i) => `<a class="bento-court" href="${esc(c.mapUrl)}" target="_blank" rel="noopener">
              <div><small>COURT 0${i + 1} · ${i === 0 ? '預設主場' : '週五傍晚'}</small><span><i class="c-dot ${i > 0 ? 'alt' : ''}"></i>${esc(c.short || c.name)}</span></div>
              ${icon('arrowUpRight')}</a>`).join('')}
          </div>` : ''}
        </div>`;
    }
    $('#siteFoot').innerHTML = `
      ${st.contact ? `<div>${icon('message')}${st.lineUrl ? `<a href="${esc(st.lineUrl)}" target="_blank" rel="noopener">${esc(st.contact)}</a>` : esc(st.contact)}</div>` : ''}
      ${st.threadsUrl ? `<div>${icon('arrowUpRight')}<a href="${esc(st.threadsUrl)}" target="_blank" rel="noopener">Threads ${esc(st.handle || '@hsinchu_niohy_tennis')}</a></div>` : ''}
      <div><a href="/admin">教練管理後台</a></div>`;
  }

  function renderUser() {
    const b = $('#userBtn');
    if (S.me) {
      b.className = 'user-chip';
      b.innerHTML = `<span class="avatar">${esc(initials(S.me.name))}</span>${esc(S.me.name)}`;
      b.setAttribute('aria-label', `帳號：${S.me.name}`);
      $('#greet').innerHTML = `嗨，${esc(S.me.name)}，<br><em>今天想打哪一堂？</em>`;
    } else {
      b.className = 'user-chip guest';
      b.textContent = '登入';
      b.removeAttribute('aria-label');
      $('#greet').innerHTML = '現在開始學網球，<br><em>隨時都能上場。</em>';
    }
  }

  function renderStrip() {
    const strip = $('#daystrip');
    let html = '', prevMonth = null;
    for (let i = 0; i < DAYS; i++) {
      const d = D.add(S.today, i);
      const m = +d.slice(5, 7);
      if (prevMonth !== null && m !== prevMonth) html += `<span class="month-sep">${m}月</span>`;
      prevMonth = m;
      const list = visibleOn(d);
      const states = list.map(stateOf);
      const avail = states.includes('open');
      const mine = states.some((x) => x === 'mine' || x === 'mine-locked');
      const wd = D.wd(d);
      const label = `${D.long(d)}，${list.length ? (avail ? '有空位' : '目前無空位') : '沒有課'}${mine ? '，有你的課' : ''}`;
      html += `<button class="day ${list.length ? '' : 'empty-day'} ${wd === 0 || wd === 6 ? 'weekend' : ''}" data-date="${d}"
        aria-pressed="${d === S.selected}" aria-label="${label}">
        <small>${D.rel(d, S.today) || '週' + D.WK[wd]}</small><strong>${+d.slice(8)}</strong>
        <i class="dot ${avail ? 'avail' : list.length ? 'full' : ''}"></i>${mine ? ballSvg('mine-mark') : ''}</button>`;
    }
    strip.innerHTML = html;
    const sel = S.selected;
    $('#monthLabel').textContent = `${sel.slice(0, 4)} 年 ${+sel.slice(5, 7)} 月`;
  }

  function scrollToSelected(smooth) {
    const el = $(`.day[data-date="${S.selected}"]`);
    if (el) el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', inline: 'center', block: 'nearest' });
  }

  function renderSlots() {
    const daySec = $('#daySection');
    const box = $('#slotList');
    $$('.vpill').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === S.view)));
    if (S.view === 'avail') {
      daySec.hidden = true;
      const openList = S.slots.filter((s) => stateOf(s) === 'open');
      $('#monthLabel').textContent = `近期可預約時段（${openList.length} 堂）`;
      if (!openList.length) {
        box.innerHTML = `<div class="empty">${ballSvg('art')}<h3>近期時段皆已額滿或截止</h3><p>可以切回「依日期」選擇額滿課程加入候補！</p><button class="btn btn-court" data-viewgo="day">依日期查看候補</button></div>`;
        return;
      }
      let html = '', curDate = '';
      for (const s of openList) {
        if (s.date !== curDate) {
          curDate = s.date;
          const rel = D.rel(curDate, S.today);
          html += `<div class="date-group-hd">${rel ? `<b>${rel}</b> · ` : ''}${D.long(curDate)}</div>`;
        }
        html += slotCard(s);
      }
      box.innerHTML = html;
      return;
    }
    daySec.hidden = false;
    const day = S.selected;
    $('#monthLabel').textContent = `${day.slice(0, 4)} 年 ${+day.slice(5, 7)} 月`;
    const list = visibleOn(day);
    const rel = D.rel(day, S.today);
    $('#dayLabel').textContent = `${rel ? rel + ' · ' : ''}${D.long(day)}`;
    const availN = list.filter((s) => stateOf(s) === 'open').length;
    $('#dayCount').textContent = list.length ? `${list.length} 個時段 · ${availN} 個可預約` : '';
    if (!list.length) {
      let next = null;
      for (let i = 0; i < DAYS; i++) { const d = D.add(S.today, i); if (d > day && visibleOn(d).some((s) => stateOf(s) === 'open')) { next = d; break; } }
      box.innerHTML = `<div class="empty">
        <svg class="art" viewBox="0 0 120 90" aria-hidden="true"><rect x="10" y="20" width="100" height="56" rx="6" fill="#e6f0ea"/><path d="M60 20v56M10 48h100M26 20v56M94 20v56" stroke="#fff" stroke-width="2"/><circle cx="84" cy="22" r="12" fill="#d9f24a"/><path d="M76 15c4 3 5 8 4 14M92 15c-4 3-5 8-4 14" stroke="#fff" stroke-width="1.6" fill="none"/></svg>
        <h3>這天沒有開放的時段</h3><p>教練這天休息，看看其他日子吧！</p>
        ${next ? `<button class="btn btn-court" data-jump="${next}">跳到 ${D.short(next)} ${icon('right')}</button>` : ''}</div>`;
      return;
    }
    box.innerHTML = list.map(slotCard).join('');
  }

  function slotCard(s) {
    const st = stateOf(s);
    const remain = s.capacity - s.bookedCount;
    const mineBooked = st === 'mine' || st === 'mine-locked';
    let tag = '', cta = '', foot = '';
    switch (st) {
      case 'open':
        tag = remain === 1 ? '<span class="tag tag-last">最後 1 位</span>' : `<span class="tag tag-open">剩 ${remain} 位</span>`;
        cta = '<span class="btn btn-ball btn-sm cta">預約</span>'; break;
      case 'full':
        tag = `<span class="tag tag-full">已額滿</span>${s.waitCount ? `<span class="muted">${s.waitCount} 人候補</span>` : ''}`;
        cta = '<span class="btn btn-outline btn-sm cta">候補</span>'; break;
      case 'locked':
        tag = `<span class="tag tag-lock">${icon('lock')}已截止</span>`;
        cta = `<span class="cta-lock">${icon('lock')}</span>`; break;
      case 'mine':
        tag = `<span class="tag tag-mine">${icon('check')}已預約</span>`;
        cta = '<span class="btn btn-ghost btn-sm cta">換時段 / 查看</span>';
        foot = `${icon('unlock')}<span><b>${D.msLabel(s.cutoffMs)}</b> 前可換時段或取消 · 還有 ${D.span(s.cutoffMs - now())}</span>`; break;
      case 'mine-locked':
        tag = `<span class="tag tag-mine">${icon('check')}已預約</span>`;
        cta = `<span class="cta-lock">${icon('lock')}已鎖定</span>`;
        foot = `${icon('lock')}<span>開課前 ${H()}h 名單已鎖定不可改 · ${D.span(s.startMs - now())}後開課</span>`; break;
      case 'waiting':
        tag = `<span class="tag tag-wait">${icon('hourglass')}候補第 ${s.my.position} 位</span>`;
        cta = '<span class="btn btn-ghost btn-sm cta">查看</span>';
        foot = `${icon('info')}<span>截止前有人取消將自動遞補，請留意「我的課程」或教練 LINE</span>`; break;
      case 'wait-expired':
        tag = `<span class="tag tag-lock">${icon('hourglass')}候補未遞補</span>`; break;
      case 'cancelled':
        tag = `<span class="tag tag-cancel">${icon('ban')}教練已取消</span>`;
        foot = `${icon('info')}<span>這堂課已取消，不需前往</span>`; break;
      case 'past':
        tag = '<span class="tag tag-lock">已結束</span>'; break;
    }
    const eyebrow = s.courtShort
      ? `<div class="slot-eyebrow ${s.isAltCourt ? 'alt' : ''}"><i class="c-dot ${s.isAltCourt ? 'alt' : ''}"></i><span>${esc(s.courtShort)}</span></div>`
      : '';
    const cls = { mine: 'is-mine', 'mine-locked': 'is-mine is-locked-mine', waiting: 'is-wait', locked: 'is-locked', full: 'is-full', cancelled: 'is-cancel', past: 'is-locked', 'wait-expired': 'is-locked' }[st] || '';
    return `<div class="slot ${cls}" role="button" tabindex="0" data-slot="${s.id}"
        aria-label="${s.start} 到 ${s.end}，${esc(s.title)}，${esc(s.court || '')}，${s.bookedCount}/${s.capacity} 人，${STATE_TEXT[st]}">
      <div class="time"><b>${s.start}</b><span>${s.end}</span></div>
      <div class="info">${eyebrow}<h3>${esc(s.title)}</h3><div class="meta">${balls(s.capacity, s.bookedCount, { mine: mineBooked })}${tag}</div></div>
      ${cta || '<span></span>'}
      ${foot ? `<div class="foot">${foot}</div>` : ''}
    </div>`;
  }

  function splitMine() {
    const n = now();
    const live = (b) => b.slot.status === 'open' && n < b.slot.startMs;
    return {
      upcoming: S.mine.filter((b) => b.status === 'booked' && live(b)),
      waiting: S.mine.filter((b) => b.status === 'waitlist' && live(b)),
      coachCancelled: S.mine.filter((b) => b.slot.status === 'cancelled' && n < b.slot.startMs),
      past: S.mine.filter((b) => b.status === 'booked' && b.slot.status === 'open' && n >= b.slot.startMs).reverse(),
    };
  }

  function renderNextBanner() {
    const box = $('#nextBanner');
    if (!S.me) { box.innerHTML = ''; return; }
    const { upcoming } = splitMine();
    const b = upcoming[0];
    box.innerHTML = b ? `<div class="next-banner" role="button" tabindex="0" data-slot="${b.slot.id}">
      ${icon('calendar')}<span>下一堂：<b>${D.rel(b.slot.date, S.today) || D.short(b.slot.date)} ${b.slot.start}</b> · ${esc(b.slot.title)}</span>${icon('right', 'go')}</div>` : '';
  }

  function mineItem(b, kind) {
    const s = b.slot;
    const st = stateOf(s);
    let line = '', tag = '', dcls = '';
    if (kind === 'past') { dcls = 'past'; line = `${icon('check')}已完成`; }
    else if (kind === 'cancel') { dcls = 'past'; tag = `<span class="tag tag-cancel">已取消</span>`; line = `${icon('ban')}教練已取消此堂`; }
    else if (st === 'waiting' || st === 'wait-expired') {
      dcls = 'wait';
      tag = `<span class="tag tag-wait">候補 #${s.my ? s.my.position : '-'}</span>`;
      line = st === 'waiting' ? `${icon('hourglass')}有人取消將自動遞補` : `${icon('lock')}已過截止時間`;
    } else if (st === 'mine-locked') { tag = `<span class="tag tag-lock">${icon('lock')}鎖定</span>`; line = `${icon('clock')}${D.span(s.startMs - now())}後開課`; }
    else { tag = b.promoted ? '<span class="tag tag-mine">候補成功</span>' : ''; line = `${icon('unlock')}${D.msLabel(s.cutoffMs)} 前可取消`; }
    return `<div class="mine-item" role="button" tabindex="0" data-slot="${s.id}">
      <div class="date-block ${dcls}"><small>${+s.date.slice(5, 7)}月 週${D.WK[D.wd(s.date)]}</small><b>${+s.date.slice(8)}</b></div>
      <div><h3>${s.start}–${s.end} · ${esc(s.title)}</h3><p>${line}</p></div>${tag || '<span></span>'}</div>`;
  }

  function renderMine() {
    const box = $('#tabMine');
    const badge = $('#mineBadge');
    if (!S.me) {
      badge.hidden = true;
      box.innerHTML = `<div class="empty" style="padding-top:48px">${ballSvg('art')}<h3>登入後查看你的課程</h3>
        <p>只需要姓名與手機號碼，不用記密碼。</p><button class="btn btn-ball" data-login>登入 / 開始使用</button></div>`;
      return;
    }
    const { upcoming, waiting, coachCancelled, past } = splitMine();
    const cnt = upcoming.length + waiting.length;
    badge.hidden = !cnt; badge.textContent = cnt;
    if (!upcoming.length && !waiting.length && !coachCancelled.length && !past.length) {
      box.innerHTML = `<div class="empty" style="padding-top:48px">${ballSvg('art')}<h3>還沒有預約任何課程</h3>
        <p>挑一個喜歡的時段，教練在球場等你！</p><button class="btn btn-ball" data-tabgo="book">去預約</button></div>`;
      return;
    }
    let html = '';
    const nx = upcoming[0];
    if (nx) {
      const s = nx.slot; const locked = now() >= s.cutoffMs;
      html += `<div class="next-card" role="button" tabindex="0" data-slot="${s.id}">
        <small>NEXT · 下一堂課</small>
        <strong>${D.rel(s.date, S.today) ? D.rel(s.date, S.today) + ' · ' : ''}${D.long(s.date)}</strong>
        <div class="num" style="font-size:28px;font-weight:600;line-height:1.1">${s.start} – ${s.end}</div>
        <div>${esc(s.title)}${s.courtShort ? ` · ${esc(s.courtShort)}` : ''}</div>
        <div class="nc-row"><span>${icon('clock')}${D.span(s.startMs - now())}後開課</span>
        <span>${locked ? `${icon('lock')}名單已鎖定` : `${icon('unlock')}${D.msLabel(s.cutoffMs)} 前可取消`}</span></div></div>`;
    }
    if (upcoming.length > 1) html += `<div class="section-title"><h2>即將上課</h2><span>${upcoming.length} 堂</span></div>${upcoming.slice(1).map((b) => mineItem(b)).join('')}`;
    if (waiting.length) html += `<div class="section-title"><h2>候補中</h2><span>有人取消會自動遞補</span></div>${waiting.map((b) => mineItem(b)).join('')}`;
    if (coachCancelled.length) html += `<div class="section-title"><h2>教練取消</h2></div>${coachCancelled.map((b) => mineItem(b, 'cancel')).join('')}`;
    if (past.length) html += `<div class="section-title"><h2>上課紀錄</h2><span>共 ${past.length} 堂</span></div>
      <details class="history"><summary>${icon('right')}展開紀錄</summary>${past.slice(0, 30).map((b) => mineItem(b, 'past')).join('')}</details>`;
    box.innerHTML = html;
  }

  /* ---------- 時段詳情 Sheet ---------- */
  function timeline(s) {
    const c = D.fromMs(s.cutoffMs), st = D.fromMs(s.startMs);
    return `<div class="timeline" role="img" aria-label="現在到 ${D.msLabel(s.cutoffMs)} 可以自由預約或取消，之後到開課前名單鎖定">
      <div class="tl-node"><i class="tl-dot"></i><b>現在</b><span>&nbsp;<br>&nbsp;</span></div>
      <div class="tl-link free"><em>可改 · 剩 ${D.span(s.cutoffMs - now())}</em></div>
      <div class="tl-node"><i class="tl-dot cut"></i><b>截止</b><span>${D.md(c.date)}<br>${c.time}</span></div>
      <div class="tl-link lock"><em>${H()}h 鎖定</em></div>
      <div class="tl-node"><i class="tl-dot go"></i><b>開課</b><span>${D.md(st.date)}<br>${st.time}</span></div>
    </div>`;
  }

  function openSlot(id) {
    const s = findSlot(id);
    if (!s) return;
    const st = stateOf(s);
    const contact = S.settings.lineUrl
      ? `（<a href="${esc(S.settings.lineUrl)}" target="_blank" rel="noopener" style="font-weight:800;text-decoration:underline">${esc(S.settings.contact || '點此加 LINE')}</a>）`
      : S.settings.contact ? `（${esc(S.settings.contact)}）` : '';
    const cut = `<b>${D.msLabel(s.cutoffMs)}</b>`;
    const notes = {
      open: `<div class="note note-info">${icon('unlock')}<div>預約後，${cut} 前都可以自行取消；之後名單鎖定，<b>無法取消或更改</b>。</div></div>`,
      full: `<div class="note note-warn">${icon('hourglass')}<div>目前額滿。加入候補後你是 <b>第 ${s.waitCount + 1} 位</b>，截止前若有人取消，系統會<b>自動遞補</b>你並顯示在「我的課程」（教練也會透過 LINE 聯繫確認）。截止時仍未遞補則候補失效。</div></div>`,
      locked: `<div class="note note-lock">${icon('lock')}<div>已進入開課前 ${H()} 小時，預約已截止。想臨時加入請直接聯繫教練${contact}。</div></div>`,
      mine: `<div class="note note-info">${icon('check')}<div>${s.my && s.my.promoted ? '你已從候補<b>遞補成功</b>！' : '你已預約成功！'}在 ${cut} 前都可以一鍵<b>換時段</b>或<b>取消預約</b>。</div></div>`,
      'mine-locked': `<div class="note note-lock">${icon('lock')}<div>已進入開課前 ${H()} 小時，名單已鎖定，<b>無法換時段或取消</b>。臨時有狀況請直接聯繫教練${contact}。</div></div>`,
      waiting: `<div class="note note-warn">${icon('hourglass')}<div>你目前是 <b>候補第 ${s.my ? s.my.position : '-'} 位</b>。截止（${D.msLabel(s.cutoffMs)}）前有人取消就會自動遞補，可隨時回「我的課程」查看或留意教練 LINE 訊息。</div></div>`,
      'wait-expired': `<div class="note note-lock">${icon('lock')}<div>已過截止時間，這堂沒有遞補成功。下次可以早點預約喔！</div></div>`,
      cancelled: `<div class="note note-danger">${icon('ban')}<div>教練已取消這堂課，不需前往。如有疑問請聯繫教練${contact}。</div></div>`,
      past: '<div class="note note-lock">這堂課已結束。</div>',
    };
    const showTimeline = ['open', 'full', 'mine', 'waiting'].includes(st);
    const rel = D.rel(s.date, S.today);
    const body = `
      <div class="slot-hero">
        <div class="when">${rel ? rel + ' · ' : ''}${D.long(s.date)}</div>
        <div class="big">${s.start} – ${s.end}</div>
        <div style="font-weight:700">${esc(s.title)}</div>
        ${(s.court || S.settings.location) ? `<div class="where">${icon('pin')}<span>${esc(s.court || S.settings.location)}</span>${s.mapUrl ? ` <a href="${esc(s.mapUrl)}" target="_blank" rel="noopener" style="color:var(--court-700);font-weight:700;margin-left:4px">地圖導航 ↗</a>` : ''}</div>` : ''}
        ${s.note ? `<div class="where">${icon('info')}${esc(s.note)}</div>` : ''}
      </div>
      <div class="cap-row"><div><div class="lbl">目前名額</div><div class="val num">${s.bookedCount} / ${s.capacity} 人${s.waitCount ? ` <span class="muted" style="font-weight:500">· 候補 ${s.waitCount}</span>` : ''}</div></div>
        ${balls(s.capacity, s.bookedCount, { lg: true, mine: st === 'mine' || st === 'mine-locked' })}</div>
      ${showTimeline ? timeline(s) : ''}
      <div style="margin-top:12px">${notes[st]}</div>`;

    let foot = '';
    if (st === 'open') foot = `<div class="sheet-foot two" style="padding:0;border:0"><button class="btn btn-ghost btn-block" data-close>再想想</button><button class="btn btn-ball btn-block" data-act="book">確認預約</button></div>`;
    else if (st === 'full') foot = `<div class="sheet-foot two" style="padding:0;border:0"><button class="btn btn-ghost btn-block" data-close>再想想</button><button class="btn btn-court btn-block" data-act="wait">加入候補</button></div>`;
    else if (st === 'mine') foot = `
      <div class="sheet-foot two" style="padding:0;border:0">
        <button class="btn btn-outline btn-block" data-act="reschedule">${icon('repeat')}換時段</button>
        <button class="btn btn-court btn-block" data-act="ics">${icon('calPlus')}加入行事曆</button>
      </div>
      <button class="btn btn-text" data-act="cancel" style="color:var(--clay);justify-self:center">取消這堂預約</button>`;
    else if (st === 'mine-locked') foot = `<div class="sheet-foot two" style="padding:0;border:0"><button class="btn btn-ghost btn-block" data-act="ics">${icon('calPlus')}加入行事曆</button><button class="btn btn-court btn-block" data-close>知道了</button></div>`;
    else if (st === 'waiting') foot = `<div class="sheet-foot two" style="padding:0;border:0"><button class="btn btn-ghost btn-block" data-act="leave" style="color:var(--clay)">退出候補</button><button class="btn btn-court btn-block" data-close>知道了</button></div>`;
    else foot = '<button class="btn btn-court btn-block" data-close>知道了</button>';

    const titles = { open: '預約這堂課', full: '這堂已額滿', locked: '預約已截止', mine: '我的預約', 'mine-locked': '我的預約', waiting: '候補中', 'wait-expired': '候補結果', cancelled: '課程已取消', past: '課程紀錄' };
    const sh = sheet({ title: titles[st], body, foot });
    sh.el.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'book' || act === 'wait') {
        if (!S.me) { sh.close(); openLogin(() => doBook(s.id, act === 'wait')); return; }
        btn.disabled = true;
        await doBook(s.id, act === 'wait', sh);
        btn.disabled = false;
      } else if (act === 'reschedule') {
        sh.close();
        openReschedule(s);
      } else if (act === 'cancel') {
        const ok = await confirmSheet({
          title: '確定取消這堂課？',
          body: `<div class="slot-hero"><div class="when">${D.long(s.date)}</div><div class="big">${s.start} – ${s.end}</div><div>${esc(s.title)}</div></div>
                 <div class="note note-warn">${icon('info')}<div>取消後名額會立即釋出給其他學員。之後若想再上，需要重新預約（額滿則只能候補）。</div></div>`,
          confirmText: '確認取消', cancelText: '保留預約', danger: true,
        });
        if (!ok) return;
        try { await api.del(`/api/bookings/${s.my.id}`); sh.close(); toast('已取消預約，名額已釋出'); await refresh(); }
        catch (err) { toast(err.message, 'error'); sh.close(); await refresh(); }
      } else if (act === 'leave') {
        const ok = await confirmSheet({ title: '退出候補？', body: '<p>退出後你會失去目前的候補順位。</p>', confirmText: '退出候補', cancelText: '繼續候補', danger: true });
        if (!ok) return;
        try { await api.del(`/api/bookings/${s.my.id}`); sh.close(); toast('已退出候補'); await refresh(); }
        catch (err) { toast(err.message, 'error'); }
      } else if (act === 'ics') {
        downloadIcs({ title: `${S.settings.coachName}｜${s.title}`, date: s.date, start: s.start, end: s.end, location: s.court || S.settings.location, desc: `開課前 ${H()} 小時名單鎖定${s.mapUrl ? ' · 地圖：' + s.mapUrl : ''}` });
      }
    });
  }

  function openReschedule(fromSlot) {
    const candidates = S.slots.filter((x) => x.id !== fromSlot.id && stateOf(x) === 'open');
    let listHtml = '';
    if (!candidates.length) {
      listHtml = `<div class="empty" style="padding:24px 12px"><p>目前未來 ${DAYS} 天內沒有其他尚有空位的時段可更換。</p></div>`;
    } else {
      let cur = '';
      for (const x of candidates) {
        if (x.date !== cur) {
          cur = x.date;
          const rel = D.rel(cur, S.today);
          listHtml += `<div class="date-group-hd">${rel ? `<b>${rel}</b> · ` : ''}${D.long(cur)}</div>`;
        }
        const rem = x.capacity - x.bookedCount;
        listHtml += `<button type="button" class="resched-row" data-to="${x.id}">
          <div class="num" style="font-weight:700;font-size:16px">${x.start}–${x.end}</div>
          <div style="flex:1;min-width:0;text-align:left"><div style="font-weight:700">${esc(x.title)}</div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:3px">${balls(x.capacity, x.bookedCount)}<span class="muted" style="font-size:12.5px">剩 ${rem} 位</span>${x.courtShort ? `<span class="court-pill ${x.isAltCourt ? 'alt' : ''}">${icon('pin')}${esc(x.courtShort)}</span>` : ''}</div></div>
          <span class="btn btn-ball btn-sm" style="pointer-events:none">換這堂</span></button>`;
      }
    }
    const sh = sheet({
      title: '換時段（改期）',
      sub: `原預約：${D.short(fromSlot.date)} ${fromSlot.start} ${fromSlot.title}`,
      body: `<div class="note note-info" style="margin-bottom:12px">${icon('repeat')}<div>選擇新時段後，系統會<b>同時幫你預約新時段並釋出原名額</b>（若新時段額滿，原預約會安全保留）。</div></div>
             <div class="resched-list">${listHtml}</div>`,
      foot: '<button class="btn btn-ghost btn-block" data-close>取消改期</button>',
    });
    sh.el.addEventListener('click', async (e) => {
      const row = e.target.closest('[data-to]');
      if (!row) return;
      const target = findSlot(row.dataset.to);
      if (!target) return;
      const ok = await confirmSheet({
        title: '確認更換時段？',
        body: `<div class="slot-hero" style="margin-bottom:10px">
                 <div class="muted" style="font-size:12.5px">原時段（將釋出）</div>
                 <div style="text-decoration:line-through;color:var(--muted)">${D.long(fromSlot.date)} ${fromSlot.start}–${fromSlot.end} · ${esc(fromSlot.title)}</div>
                 <div style="border-top:1px dashed var(--line);margin:8px 0"></div>
                 <div style="font-size:12.5px;color:var(--court-700);font-weight:800">新時段</div>
                 <div class="when">${D.long(target.date)}</div>
                 <div class="big">${target.start} – ${target.end}</div>
                 <div style="font-weight:700">${esc(target.title)}</div>
               </div>`,
        confirmText: '確認改期', cancelText: '返回',
      });
      if (!ok) return;
      try {
        await api.post(`/api/bookings/${fromSlot.my.id}/reschedule`, { toSlotId: target.id });
        sh.close();
        S.selected = target.date;
        await refresh();
        toast(`已改期至 ${D.short(target.date)} ${target.start}！`);
      } catch (err) {
        toast(err.message, 'error');
        await refresh();
      }
    });
  }

  async function doBook(slotId, waitlist, sh) {
    try {
      const r = await api.post('/api/bookings', { slotId, waitlist });
      sh && sh.close();
      await refresh();
      showSuccess(findSlot(slotId) || r.slot, r.booking.status);
    } catch (e) {
      sh && sh.close();
      await refresh();
      if (e.code === 'FULL') { toast('剛剛被訂走了！你可以改為加入候補', 'error'); openSlot(slotId); }
      else toast(e.message, 'error');
    }
  }

  function showSuccess(s, status) {
    const isWait = status === 'waitlist';
    const sh = sheet({
      title: isWait ? '已加入候補' : '預約成功！',
      body: `<div style="text-align:center;padding:6px 0 14px">${ballSvg('')}</div>
        <div class="slot-hero" style="text-align:center"><div class="when">${D.long(s.date)}</div><div class="big">${s.start} – ${s.end}</div><div>${esc(s.title)}</div></div>
        ${isWait
          ? `<div class="note note-warn">${icon('hourglass')}<div>你是 <b>候補第 ${s.my ? s.my.position : ''} 位</b>。有人取消時會自動遞補，請留意「我的課程」。</div></div>`
          : `<div class="note note-info">${icon('unlock')}<div>${D.msLabel(s.cutoffMs)} 前可以免費取消；之後名單鎖定。到時候球場見！</div></div>`}`,
      foot: isWait ? '<button class="btn btn-court btn-block" data-close>好的</button>'
        : `<div class="sheet-foot two" style="padding:0;border:0"><button class="btn btn-ghost btn-block" data-ics>${icon('calPlus')}加入行事曆</button><button class="btn btn-ball btn-block" data-close>完成</button></div>`,
    });
    const svg = sh.body.querySelector('svg');
    if (svg) { svg.style.width = '72px'; svg.style.height = '72px'; svg.animate([{ transform: 'translateY(-30px) scale(.6)', opacity: 0 }, { transform: 'translateY(6px) scale(1.05)', opacity: 1 }, { transform: 'none' }], { duration: 600, easing: 'cubic-bezier(.2,.8,.2,1)' }); }
    const ics = sh.el.querySelector('[data-ics]');
    if (ics) ics.addEventListener('click', () => downloadIcs({ title: `${S.settings.coachName}｜${s.title}`, date: s.date, start: s.start, end: s.end, location: s.court || S.settings.location }));
  }

  /* ---------- 登入 / 帳號 ---------- */
  function openLogin(after) {
    const demoHtml = S.isDemo && S.demoClients.length ? `
      <div class="demo-box">
        <div class="demo-title">${icon('sparkle')}示範體驗：點一下快速帶入學員身分</div>
        <div class="demo-pills">
          ${S.demoClients.map((c, idx) => `<button type="button" class="demo-pill" data-demo-name="${esc(c.name)}" data-demo-phone="${esc(c.phone)}">
            <b>${esc(c.name)}</b>${idx === 0 ? '<small>含鎖定/可改/候補</small>' : ''}</button>`).join('')}
        </div>
      </div>` : '';
    const sh = sheet({
      title: '開始預約',
      sub: '只需要姓名和手機，不用密碼',
      body: `<form id="loginForm" novalidate>
        <label class="field"><span>姓名</span><input name="name" autocomplete="name" maxlength="20" placeholder="例如：王小明" autofocus required></label>
        <label class="field"><span>手機號碼</span><input name="phone" type="tel" inputmode="numeric" autocomplete="tel" maxlength="15" placeholder="0912 345 678" required>
          <small>同一支手機號碼 = 同一位學員，換手機或電腦也能看到你的預約。</small></label>
        <div class="field-error note note-danger" hidden></div>
        ${demoHtml}</form>`,
      foot: '<button class="btn btn-ball btn-block" type="submit" form="loginForm">繼續</button>',
    });
    const form = sh.el.querySelector('#loginForm');
    const err = sh.el.querySelector('.field-error');
    form.addEventListener('click', (e) => {
      const dp = e.target.closest('[data-demo-phone]');
      if (!dp) return;
      form.querySelector('[name=name]').value = dp.dataset.demoName;
      form.querySelector('[name=phone]').value = dp.dataset.demoPhone;
      form.requestSubmit();
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const nameEl = form.querySelector('[name=name]');
      const phoneEl = form.querySelector('[name=phone]');
      const name = nameEl.value.trim();
      const phone = phoneEl.value.replace(/\D/g, '');
      const showErr = (m, el) => { err.hidden = false; err.textContent = m; el.focus(); };
      if (!name) return showErr('請輸入姓名', nameEl);
      if (phone.length < 8) return showErr('請輸入正確的手機號碼', phoneEl);
      const btn = sh.el.querySelector('[type=submit]'); btn.disabled = true;
      try {
        const r = await api.post('/api/client/login', { name, phone });
        setToken(r.token); S.me = r.client;
        sh.close();
        renderUser();
        toast(r.client.name !== name ? `歡迎回來，${r.client.name}` : `歡迎，${r.client.name}！`);
        await refresh();
        if (after) after();
      } catch (ex) { showErr(ex.message); btn.disabled = false; }
    });
  }

  function openAccount() {
    const sh = sheet({
      title: '我的帳號',
      body: `<div style="display:flex;align-items:center;gap:14px;padding:6px 0 16px">
          <span class="avatar lg">${esc(initials(S.me.name))}</span>
          <div><div style="font-weight:800;font-size:17px">${esc(S.me.name)}</div><div class="muted num">${esc(fmtPhone(S.me.phone))}</div></div></div>
        <div class="note note-info">${icon('info')}<div>預約與取消規則：開課前 <b>${H()} 小時</b>截止。若資料有誤，請聯繫教練協助修改。</div></div>`,
      foot: `<div class="sheet-foot two" style="padding:0;border:0"><button class="btn btn-ghost btn-block" data-logout>${icon('logout')}登出</button><button class="btn btn-court btn-block" data-close>關閉</button></div>`,
    });
    sh.el.querySelector('[data-logout]').addEventListener('click', async () => {
      try { await api.post('/api/client/logout'); } catch { /* ignore */ }
      setToken(''); S.me = null; S.mine = []; sh.close(); renderUser(); toast('已登出'); refresh();
    });
  }

  /* ---------- Tabs ---------- */
  function setTab(t) {
    S.tab = t;
    $$('.seg [role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
    $('#tabBook').hidden = t !== 'book';
    $('#tabMine').hidden = t !== 'mine';
    history.replaceState(null, '', t === 'mine' ? '#mine' : location.pathname);
  }

  /* ---------- 事件 ---------- */
  function bind() {
    $('#userBtn').addEventListener('click', () => (S.me ? openAccount() : openLogin()));
    $$('.seg [role=tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
    $('#daystrip').addEventListener('click', (e) => {
      const d = e.target.closest('[data-date]'); if (!d) return;
      S.selected = d.dataset.date; renderStrip(); renderSlots(); scrollToSelected(true);
    });
    $$('.vpill').forEach((b) => b.addEventListener('click', () => {
      S.view = b.dataset.view;
      renderSlots();
    }));
    document.addEventListener('click', (e) => {
      const slot = e.target.closest('[data-slot]');
      if (slot && !e.target.closest('.sheet')) { openSlot(slot.dataset.slot); return; }
      const jump = e.target.closest('[data-jump]');
      if (jump) { S.selected = jump.dataset.jump; renderStrip(); renderSlots(); scrollToSelected(true); return; }
      const vg = e.target.closest('[data-viewgo]');
      if (vg) { S.view = vg.dataset.viewgo; renderSlots(); return; }
      if (e.target.closest('[data-login]')) { openLogin(); return; }
      const tg = e.target.closest('[data-tabgo]');
      if (tg) setTab(tg.dataset.tabgo);
    });
    document.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role=button][data-slot]')) { e.preventDefault(); openSlot(e.target.dataset.slot); }
    });
    // 方向鍵切換日期（無障礙）
    $('#daystrip').addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const btns = $$('.day'); const i = btns.indexOf(document.activeElement); if (i < 0) return;
      const n = btns[i + (e.key === 'ArrowRight' ? 1 : -1)]; if (n) { n.focus(); n.click(); }
    });
  }

  async function init() {
    $('#brandBall').innerHTML = brandLogo();
    $('#heroBall').innerHTML = heroMotifSvg('hero-ball');
    bind();
    try {
      const r = await api.get('/api/settings');
      S.settings = r.settings; S.today = r.today; S.skew = r.now - Date.now();
      S.isDemo = !!r.isDemo; S.demoClients = r.demoClients || [];
    } catch (e) { toast(e.message, 'error'); }
    applySettings();
    if (S.token) {
      try { S.me = (await api.get('/api/me')).client; } catch { setToken(''); }
    }
    renderUser();
    if (location.hash === '#mine') setTab('mine');
    await refresh(true);
    scrollToSelected(false);
    setInterval(() => refresh(), 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  }

  init();
})();
