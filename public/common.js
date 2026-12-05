/* 共用工具：API、日期、圖示、Sheet、Toast */
(function () {
  const HOUR = 3600e3;
  const WK = ['日', '一', '二', '三', '四', '五', '六'];

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- 圖示（Lucide 風格線條） ---------- */
  const P = {
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    unlock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    calPlus: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M12 14v4M10 16h4"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    hourglass: '<path d="M5 22h14M5 2h14M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    up: '<path d="m5 12 7-7 7 7M12 19V5"/>',
    repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    edit: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
    ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4M12 17h.01"/>',
    external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    trend: '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
    sparkle: '<path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2Z"/>',
    message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    arrowUpRight: '<path d="M7 17 17 7M8 7h9v9"/>',
  };
  const icon = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`;
  const brandLogo = (cls = '') => `<img class="brand-logo ${cls}" src="/logo.jpg" alt="Niohy Tennis 圖標">`;
  const niohySvg = (cls = '') => `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="47" fill="#090B0A" stroke="rgba(255,255,255,.18)" stroke-width="1.5"/>
    <path d="M22 14 C 46 2, 78 10, 88 38 C 95 58, 86 79, 70 89 C 83 77, 89 58, 84 39 C 76 14, 47 7, 22 14 Z" fill="#fff"/>
    <path d="M17 19 C 35 33, 62 33, 81 19" fill="none" stroke="#fff" stroke-width="4.6" stroke-linecap="round"/>
    <path d="M19 80 C 39 67, 65 67, 85 82" fill="none" stroke="#fff" stroke-width="4.6" stroke-linecap="round"/>
    <path d="M31.5 70 L 42 44.5 L 57.5 62.5 C 56 51, 59 43, 68 27.5" fill="none" stroke="#D4F938" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
  const heroMotifSvg = (cls = '') => `<svg class="${cls}" viewBox="0 0 240 240" fill="none" aria-hidden="true">
    <circle cx="120" cy="120" r="114" stroke="rgba(255,255,255,.07)" stroke-width="1"/>
    <circle cx="120" cy="120" r="88" stroke="rgba(255,255,255,.12)" stroke-width="1"/>
    <path d="M68 48 C 114 24, 176 40, 196 96 C 210 136, 192 178, 160 198 C 186 174, 198 136, 188 98 C 172 48, 116 34, 68 48 Z" fill="rgba(255,255,255,.11)"/>
    <path d="M56 58 C 92 86, 144 86, 182 58" stroke="rgba(255,255,255,.22)" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M60 180 C 100 154, 150 154, 190 184" stroke="rgba(255,255,255,.22)" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M84 160 L 105 109 L 136 145 C 133 122, 139 106, 157 75" stroke="#D4F938" stroke-opacity=".55" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;

  /* ---------- 日期（一律以台灣時間處理） ---------- */
  const D = {
    WK,
    fromMs(ms) { const iso = new Date(ms + 8 * HOUR).toISOString(); return { date: iso.slice(0, 10), time: iso.slice(11, 16) }; },
    today() { return D.fromMs(Date.now()).date; },
    add(d, n) { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); },
    wd(d) { return new Date(`${d}T00:00:00Z`).getUTCDay(); },
    md(d) { return `${+d.slice(5, 7)}/${+d.slice(8, 10)}`; },
    short(d) { return `${D.md(d)} (${WK[D.wd(d)]})`; },
    long(d) { return `${+d.slice(5, 7)}月${+d.slice(8, 10)}日 週${WK[D.wd(d)]}`; },
    rel(d, today = D.today()) {
      const diff = Math.round((Date.parse(d) - Date.parse(today)) / (24 * HOUR));
      return diff === 0 ? '今天' : diff === 1 ? '明天' : diff === 2 ? '後天' : null;
    },
    msLabel(ms) { const { date, time } = D.fromMs(ms); return `${D.short(date)} ${time}`; },
    weekStart(d) { const w = D.wd(d); return D.add(d, w === 0 ? -6 : 1 - w); },
    /** 距離描述：「2 天 3 小時」「45 分鐘」 */
    span(ms) {
      if (ms <= 0) return '0 分鐘';
      const m = Math.floor(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24);
      if (d >= 1) return h % 24 ? `${d} 天 ${h % 24} 小時` : `${d} 天`;
      if (h >= 1) return m % 60 ? `${h} 小時 ${m % 60} 分` : `${h} 小時`;
      return `${m} 分鐘`;
    },
  };

  /* ---------- API ---------- */
  function makeApi(getHeaders) {
    async function req(method, url, body) {
      let res;
      try {
        res = await fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json', ...getHeaders() },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch {
        const e = new Error('網路連線異常，請稍後再試'); e.status = 0; throw e;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { const e = new Error(data.error || '發生錯誤'); e.status = res.status; e.code = data.code; throw e; }
      return data;
    }
    return {
      get: (u) => req('GET', u), post: (u, b) => req('POST', u, b || {}), put: (u, b) => req('PUT', u, b),
      patch: (u, b) => req('PATCH', u, b), del: (u) => req('DELETE', u),
    };
  }

  /* ---------- Toast ---------- */
  function toast(msg, type = 'ok', ms = 3200) {
    let root = $('#toastRoot');
    if (!root) { root = document.createElement('div'); root.id = 'toastRoot'; document.body.appendChild(root); }
    const el = document.createElement('div');
    el.className = `toast ${type === 'error' ? 'error' : ''}`;
    el.setAttribute('role', 'status');
    el.innerHTML = `${icon(type === 'error' ? 'alert' : 'check')}<span>${esc(msg)}</span>`;
    root.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, ms);
  }

  /* ---------- Sheet（行動版底部抽屜／桌機置中或側邊） ---------- */
  let openCount = 0;
  function sheet({ title, sub = '', body = '', foot = '', drawer = false, onClose, label } = {}) {
    const back = document.createElement('div');
    back.className = 'backdrop';
    const el = document.createElement('section');
    el.className = `sheet ${drawer ? 'drawer' : ''}`;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', label || title || '對話框');
    el.innerHTML = `
      <div class="sheet-grip"></div>
      <header class="sheet-head"><div><h2>${title || ''}</h2>${sub ? `<div class="sub">${sub}</div>` : ''}</div>
        <button class="icon-btn" data-close aria-label="關閉">${icon('x')}</button></header>
      <div class="sheet-body">${body}</div>
      ${foot ? `<footer class="sheet-foot">${foot}</footer>` : ''}`;
    document.body.append(back, el);
    openCount++;
    document.body.style.overflow = 'hidden';
    const prevFocus = document.activeElement;
    requestAnimationFrame(() => { back.classList.add('show'); el.classList.add('show'); });
    setTimeout(() => { const f = el.querySelector('[autofocus]') || el.querySelector('[data-close]'); f && f.focus({ preventScroll: true }); }, 60);

    let closed = false;
    const close = (val) => {
      if (closed) return; closed = true;
      back.classList.remove('show'); el.classList.remove('show');
      document.removeEventListener('keydown', onKey);
      setTimeout(() => { back.remove(); el.remove(); }, 320);
      openCount--; if (!openCount) document.body.style.overflow = '';
      prevFocus && prevFocus.focus && prevFocus.focus({ preventScroll: true });
      onClose && onClose(val);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Tab') { // 焦點鎖定在對話框內
        const f = $$('button:not(:disabled), a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])', el).filter((x) => x.offsetParent);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', () => close());
    el.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
    // 行動版（< 720px 底部抽屜）：向下拖曳把手關閉
    const grip = el.querySelector('.sheet-grip'); let y0 = null;
    const head = el.querySelector('.sheet-head');
    [grip, head].forEach((h) => {
      h.addEventListener('touchstart', (e) => { if (window.innerWidth < 720) y0 = e.touches[0].clientY; }, { passive: true });
      h.addEventListener('touchmove', (e) => { if (y0 == null) return; const dy = e.touches[0].clientY - y0; if (dy > 0) el.style.transform = `translate(-50%, ${dy}px)`; }, { passive: true });
      h.addEventListener('touchend', (e) => { if (y0 == null) return; const dy = e.changedTouches[0].clientY - y0; el.style.transform = ''; y0 = null; if (dy > 90) close(); });
    });
    return { el, close, body: el.querySelector('.sheet-body'), foot: el.querySelector('.sheet-foot') };
  }

  function confirmSheet({ title, body, confirmText = '確定', cancelText = '取消', danger = false }) {
    return new Promise((resolve) => {
      let result = false;
      const s = sheet({
        title, body,
        foot: `<div class="sheet-foot two" style="padding:0;border:0"><button class="btn btn-ghost btn-block" data-close>${cancelText}</button>
               <button class="btn ${danger ? 'btn-danger' : 'btn-court'} btn-block" data-ok>${confirmText}</button></div>`,
        onClose: () => resolve(result),
      });
      s.el.querySelector('[data-ok]').addEventListener('click', () => { result = true; s.close(); });
    });
  }

  /* ---------- 容量小球 ---------- */
  function balls(cap, booked, { mine = false, lg = false } = {}) {
    if (cap > 10) {
      const pct = Math.min(100, Math.round((booked / cap) * 100));
      return `<div class="cap-bar ${booked >= cap ? 'full' : ''}" style="width:${lg ? 160 : 70}px" aria-hidden="true"><i style="width:${pct}%"></i></div>`;
    }
    let h = '';
    for (let i = 0; i < cap; i++) {
      const cls = i < booked ? (mine && i === booked - 1 ? 'on me' : 'on') : '';
      h += `<i class="ball ${cls} ${lg ? 'big' : ''}"></i>`;
    }
    return `<span class="balls ${lg ? 'lg' : ''}" aria-hidden="true">${h}</span>`;
  }

  const initials = (name) => {
    const n = String(name || '?').trim() || '?';
    if (/^[A-Za-z]/.test(n)) return n[0].toUpperCase();
    return n.length > 2 ? n.slice(-2) : n;
  };

  /* ---------- 加入行事曆 (.ics) ---------- */
  function downloadIcs({ title, date, start, end, location, desc }) {
    const toUtc = (d, t) => new Date(`${d}T${t}:00+08:00`).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TennisBooking//TW', 'BEGIN:VEVENT',
      `UID:${date}-${start}-${Math.random().toString(36).slice(2)}@tennis`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`,
      `DTSTART:${toUtc(date, start)}`, `DTEND:${toUtc(date, end)}`,
      `SUMMARY:${title}`, `LOCATION:${location || ''}`, `DESCRIPTION:${desc || ''}`,
      'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:網球課提醒', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    a.download = `tennis-${date}-${start.replace(':', '')}.ics`;
    document.body.appendChild(a); a.click(); a.remove();
  }

  const fmtPhone = (p) => (p && p.length === 10 ? `${p.slice(0, 4)}-${p.slice(4, 7)}-${p.slice(7)}` : p || '');

  async function copyText(text, okMsg = '已複製到剪貼簿') {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    if (okMsg) toast(okMsg);
  }

  const ballSvg = niohySvg;
  window.TB = { $, $$, esc, icon, ballSvg, brandLogo, niohySvg, heroMotifSvg, D, makeApi, toast, sheet, confirmSheet, balls, initials, downloadIcs, fmtPhone, copyText, HOUR };
})();
