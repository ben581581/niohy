/**
 * Niohy Tennis (@hsinchu_niohy_tennis) — 新竹網球教練預約排課系統
 * 支援本機執行（node server.js → data/db.json）與 Vercel Serverless（Express + Upstash Redis 雲端持久化）
 */
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { Redis } from '@upstash/redis';
import { put as blobPut, get as blobGet } from '@vercel/blob';
import * as vercelFunctions from '@vercel/functions';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_VERCEL = Boolean(process.env.VERCEL);
const TZ = '+08:00'; // 台灣時間
const DATA_DIR = IS_VERCEL ? '/tmp' : path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'niohy-db.json');
const LEGACY_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const REDIS_KEY = process.env.NIOHY_REDIS_KEY || 'niohy:db:v1';
const BLOB_PATH = process.env.NIOHY_BLOB_PATH || 'niohy/db-v1.json';
const HOUR = 3600 * 1000;

function emitMetric(name, value, tags) {
  try {
    if (typeof vercelFunctions.metric === 'function') {
      vercelFunctions.metric(name, value, tags);
    }
  } catch { /* no-op outside supported runtime */ }
}

function hasBlob() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || (process.env.VERCEL_OIDC_TOKEN && process.env.BLOB_STORE_ID));
}
let db = null;
let _redis = null;

function getRedis() {
  if (!_redis && process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    _redis = new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
    });
  }
  return _redis;
}

const uid = (p) => `${p}_${crypto.randomBytes(5).toString('hex')}`;
const token = () => crypto.randomBytes(24).toString('hex');
const normPhone = (s) => String(s || '').replace(/\D/g, '');
const todayTW = () => new Date(Date.now() + 8 * HOUR).toISOString().slice(0, 10);
const addDays = (d, n) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const slotStartMs = (s) => Date.parse(`${s.date}T${s.start}:00${TZ}`);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');

function defaultSettings() {
  return {
    coachName: '新竹網球教練｜現在開始學網球',
    handle: '@hsinchu_niohy_tennis',
    threadsUrl: 'https://www.threads.com/@hsinchu_niohy_tennis',
    tagline: '隨時能開始 · 分享網球的樂趣',
    bioBadges: ['PTR 國際認證', '中華網協 B 級', '10 年教學經驗', '零基礎友善 · 可借拍'],
    bioDetail: '現職學校社團教練｜曾任私人俱樂部、醫院社團、兒童才藝班、暑期夏令營教練',
    location: '新竹 · 景觀大道網球場（橋下半室內｜遮陽避雨）',
    contact: 'LINE 官方帳號：@053vwbkl',
    lineUrl: 'https://lin.ee/YsKFp2T',
    courts: [
      {
        name: '景觀大道網球場（橋下半室內）',
        short: '景觀大道球場·遮陽避雨',
        mapUrl: 'https://maps.app.goo.gl/DSpeiH3RYyseYK9i7',
      },
      {
        name: '天公壇球場（公六網球場）',
        short: '天公壇球場',
        mapUrl: 'https://maps.app.goo.gl/LrjJDUAKByqmZZzx8',
      },
    ],
    capacity: 4,
    cutoffHours: 24,
    adminPin: process.env.ADMIN_DEFAULT_PIN || '1234',
  };
}

function normalizeDb(raw) {
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const defaults = defaultSettings();
  const settings = { ...defaults, ...(parsed.settings || {}) };
  if (Array.isArray(settings.courts)) {
    settings.courts = settings.courts.map((c) => {
      if (c.mapUrl === 'https://share.google/h2YObmdqWFNQwAsWL' || c.short === '景觀大道・橋下遮雨') {
        return { ...c, short: defaults.courts[0].short, mapUrl: defaults.courts[0].mapUrl };
      }
      if (c.mapUrl && c.mapUrl.includes('ChIJn6s0XZE1aDQRMKGDSn2hqLE')) {
        return { ...c, mapUrl: defaults.courts[1].mapUrl };
      }
      return c;
    });
  }
  return {
    isDemo: Boolean(parsed.isDemo),
    settings,
    slots: parsed.slots || [],
    bookings: parsed.bookings || [],
    clients: parsed.clients || [],
    adminSessions: parsed.adminSessions || [],
  };
}

async function load() {
  const t0 = performance.now();
  const redis = getRedis();
  if (redis) {
    const remote = await redis.get(REDIS_KEY);
    emitMetric('storage.duration_ms', performance.now() - t0, { backend: 'redis', op: 'load' });
    if (remote) {
      db = normalizeDb(remote);
      return;
    }
    db = seed();
    await save();
    return;
  }
  if (hasBlob()) {
    const res = await blobGet(BLOB_PATH, { access: 'private', useCache: false });
    emitMetric('storage.duration_ms', performance.now() - t0, { backend: 'blob', op: 'load' });
    if (res && res.statusCode === 200 && res.stream) {
      const text = await new Response(res.stream).text();
      db = normalizeDb(text);
      return;
    }
    db = seed();
    await save();
    return;
  }
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const target = fs.existsSync(DATA_FILE) ? DATA_FILE : fs.existsSync(LEGACY_FILE) ? LEGACY_FILE : null;
  if (target) {
    db = normalizeDb(fs.readFileSync(target, 'utf8'));
  } else {
    db = seed();
    await save();
  }
}

async function save() {
  const t0 = performance.now();
  const redis = getRedis();
  if (redis) {
    await redis.set(REDIS_KEY, db);
    emitMetric('storage.duration_ms', performance.now() - t0, { backend: 'redis', op: 'save' });
    return;
  }
  if (hasBlob()) {
    await blobPut(BLOB_PATH, JSON.stringify(db), {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
    });
    emitMetric('storage.duration_ms', performance.now() - t0, { backend: 'blob', op: 'save' });
    return;
  }
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DATA_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

function emptyDb() {
  return { isDemo: false, settings: defaultSettings(), slots: [], bookings: [], clients: [], adminSessions: [] };
}

/** 示範資料：依 @hsinchu_niohy_tennis 置頂開班時間表（週一、三、五、六）建立未來 3 週課表 */
function seed(keepSettings) {
  const d = emptyDb();
  d.isDemo = true;
  if (keepSettings) d.settings = { ...defaultSettings(), ...keepSettings };
  const JG = '景觀大道網球場（橋下半室內）';
  const TG = '天公壇球場（公六網球場）';
  const names = [
    ['王小明', '0912345678', '零基礎第 3 堂 · 平擊發球拋球練習 · 需借拍'],
    ['陳怡君', '0922111333', '零基礎體驗轉正期 · 右手持拍 · 需借拍'],
    ['林志豪', '0933222444', '園區工程師 · 正反拍底線對拉穩定度'],
    ['張雅婷', '0955666777', '週六固定班 · 加強發球與網前截擊'],
    ['李承恩', '0966777888', '週一固定小班 · 自備球拍'],
    ['黃詩涵', '0977888999', '右腕曾扭傷 · 建議使用輕量球拍'],
    ['吳冠廷', '0988111222', '天公壇週五班固定學員'],
    ['劉佳穎', '0911222333', '零基礎入門 · 培養運動習慣'],
  ];
  d.clients = names.map(([name, phone, note]) => ({
    id: uid('c'), name, phone, note, tokens: [], createdAt: Date.now() - 14 * 24 * HOUR,
  }));
  const today = todayTW();
  const others = d.clients.slice(1);
  let r = 11;
  const rand = () => ((r = (r * 9301 + 49297) % 233280) / 233280);

  for (let i = 0; i < 21; i++) {
    const date = addDays(today, i);
    const wd = weekday(date);
    let defs = [];
    if (wd === 1) {
      defs = [['20:00', '21:00', '小班團體課', JG, '橋下半室內遮陽避雨 · 4人精緻小班', 4]];
    } else if (wd === 3) {
      defs = [['20:00', '21:00', '零基礎小班團體', JG, '零基礎友善 · 可免費借拍體驗', i <= 7 ? 4 : 2]];
    } else if (wd === 5) {
      defs = [
        ['17:00', '18:00', '小班團體課', TG, '注意：本時段於「天公壇球場（公六）」上課', i <= 7 ? 4 : 2],
        ['18:00', '19:00', '小班團體課', TG, '注意：本時段於「天公壇球場（公六）」上課', 4],
        ['20:00', '21:00', '晚間小班團體', JG, '景觀大道橋下半室內 · 遮陽避雨', i <= 7 ? 4 : 2],
      ];
    } else if (wd === 6) {
      defs = [
        ['14:00', '15:00', '網球發球初級班｜零基礎友善', JG, '平擊發球：從不會到能進行簡易發球 · 可借拍體驗', 2],
        ['15:00', '16:00', '零基礎入門班｜招生中', JG, '隨時能開始 · 分享網球的樂趣 · 可借拍體驗', 1],
        ['16:00', '17:00', '週末小班團體', JG, '橋下半室內遮陽避雨 · 固定小班', 4],
        ['17:00', '18:00', '週末小班團體', JG, '橋下半室內遮陽避雨 · 固定小班', 4],
      ];
    } else if (i === 1) {
      defs = [['15:00', '16:00', '週末借拍體驗加開班', JG, '橋下半室內遮陽避雨 · 開課前 24h 名單鎖定', 2]];
    }
    for (const [start, end, title, court, note, fillCount] of defs) {
      const slot = {
        id: uid('s'), date, start, end, title, court, note,
        capacity: d.settings.capacity, status: 'open', createdAt: Date.now(),
      };
      d.slots.push(slot);
      const pool = [...others].sort(() => rand() - 0.5);
      const n = Math.min(fillCount, slot.capacity, pool.length);
      for (let k = 0; k < n; k++) {
        d.bookings.push({
          id: uid('b'), slotId: slot.id, clientId: pool[k].id, status: 'booked',
          by: 'client', createdAt: Date.now() - (n - k + 4) * HOUR,
        });
      }
      if (n === 4 && wd === 6 && start === '16:00' && pool[4]) {
        d.bookings.push({
          id: uid('b'), slotId: slot.id, clientId: pool[4].id, status: 'waitlist',
          by: 'client', createdAt: Date.now() - 2 * HOUR,
        });
      }
    }
  }
  const now = Date.now();
  const cutH = d.settings.cutoffHours * HOUR;
  const c0 = d.clients[0];
  const bookedOf = (sid) => d.bookings.filter((b) => b.slotId === sid && b.status === 'booked');
  const lockedSlot = d.slots.find((s) => slotStartMs(s) > now && now >= slotStartMs(s) - cutH && bookedOf(s.id).length < s.capacity);
  if (lockedSlot) {
    d.bookings.push({ id: uid('b'), slotId: lockedSlot.id, clientId: c0.id, status: 'booked', by: 'client', createdAt: now - 30 * HOUR });
  }
  const openSlot = d.slots.find((s) => now < slotStartMs(s) - cutH && bookedOf(s.id).length < s.capacity && bookedOf(s.id).length >= 1 && bookedOf(s.id).length < s.capacity - 1)
    || d.slots.find((s) => now < slotStartMs(s) - cutH && bookedOf(s.id).length < s.capacity);
  if (openSlot) {
    d.bookings.push({ id: uid('b'), slotId: openSlot.id, clientId: c0.id, status: 'booked', by: 'client', createdAt: now - 12 * HOUR });
  }
  const fullSlot = d.slots.find((s) => s.id !== (openSlot && openSlot.id) && s.id !== (lockedSlot && lockedSlot.id) && now < slotStartMs(s) - cutH && bookedOf(s.id).length >= s.capacity);
  if (fullSlot) {
    d.bookings.unshift({ id: uid('b'), slotId: fullSlot.id, clientId: c0.id, status: 'waitlist', by: 'client', createdAt: now - 5 * HOUR });
  }
  if (openSlot) {
    const samplePromoted = bookedOf(openSlot.id).find((b) => b.clientId !== c0.id);
    if (samplePromoted) samplePromoted.promotedAt = now - 2 * HOUR;
  }
  return d;
}

/* ---------------- 業務規則 ---------------- */
const cutoffMs = (slot) => slotStartMs(slot) - db.settings.cutoffHours * HOUR;
const activeOf = (slotId) => db.bookings.filter((b) => b.slotId === slotId && b.status === 'booked')
  .sort((a, b) => a.createdAt - b.createdAt);
const waitOf = (slotId) => db.bookings.filter((b) => b.slotId === slotId && b.status === 'waitlist')
  .sort((a, b) => a.createdAt - b.createdAt);

function promote(slot) {
  if (slot.status !== 'open' || Date.now() >= cutoffMs(slot)) return [];
  const promoted = [];
  let booked = activeOf(slot.id).length;
  const wl = waitOf(slot.id);
  while (booked < slot.capacity && wl.length) {
    const b = wl.shift();
    b.status = 'booked';
    b.promotedAt = Date.now();
    b.notifiedAt = null;
    promoted.push(b);
    booked++;
  }
  return promoted;
}

function resolveCourt(slot) {
  const courts = db.settings.courts || [];
  const def = courts[0] || { name: db.settings.location || '', short: db.settings.location || '', mapUrl: '' };
  const raw = slot.court || def.name;
  const hit = courts.find((c) => c.name === raw || c.short === raw || (raw && c.name.includes(raw)));
  return {
    court: raw,
    courtShort: hit ? hit.short : raw.replace(/（.*?）/g, ''),
    mapUrl: hit ? hit.mapUrl : '',
    isAltCourt: hit ? courts.indexOf(hit) > 0 : (raw !== def.name),
  };
}

function slotView(slot, clientId, now = Date.now()) {
  const booked = activeOf(slot.id);
  const wl = waitOf(slot.id);
  const start = slotStartMs(slot);
  const cut = cutoffMs(slot);
  const ct = resolveCourt(slot);
  let my = null;
  if (clientId) {
    const b = booked.find((x) => x.clientId === clientId);
    const w = wl.findIndex((x) => x.clientId === clientId);
    if (b) my = { id: b.id, status: 'booked', promoted: !!b.promotedAt };
    else if (w >= 0) my = { id: wl[w].id, status: 'waitlist', position: w + 1 };
  }
  return {
    id: slot.id, date: slot.date, start: slot.start, end: slot.end, title: slot.title,
    court: ct.court, courtShort: ct.courtShort, mapUrl: ct.mapUrl, isAltCourt: ct.isAltCourt,
    note: slot.note, capacity: slot.capacity, status: slot.status,
    bookedCount: booked.length, waitCount: wl.length,
    startMs: start, cutoffMs: cut, locked: now >= cut, past: now >= start, my,
  };
}

function clientById(id) { return db.clients.find((c) => c.id === id); }

function adminSlotView(slot) {
  const v = slotView(slot);
  const person = (b) => {
    const c = clientById(b.clientId) || { name: '（已刪除）', phone: '' };
    return {
      bookingId: b.id, clientId: b.clientId, name: c.name, phone: c.phone,
      createdAt: b.createdAt, by: b.by, promoted: Boolean(b.promotedAt), notifiedAt: b.notifiedAt || null,
    };
  };
  v.roster = activeOf(slot.id).map(person);
  v.waitlist = waitOf(slot.id).map(person);
  return v;
}

function findOrCreateClient(name, phone) {
  const p = normPhone(phone);
  const n = String(name || '').trim().slice(0, 20);
  if (p.length < 8 || p.length > 15) throw httpErr(400, '請輸入正確的手機號碼');
  let c = db.clients.find((x) => x.phone === p);
  if (!c) {
    if (!n) throw httpErr(400, '請輸入姓名');
    c = { id: uid('c'), name: n, phone: p, note: '', tokens: [], createdAt: Date.now() };
    db.clients.push(c);
  }
  return c;
}

function httpErr(status, message, code) {
  const e = new Error(message);
  e.status = status;
  e.code = code;
  return e;
}

function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : '';
}
function getClient(req) {
  const t = bearer(req);
  return t ? db.clients.find((c) => (c.tokens || []).includes(t)) : null;
}
function requireClient(req) {
  const c = getClient(req);
  if (!c) throw httpErr(401, '請先登入');
  return c;
}
function requireAdmin(req) {
  const t = req.headers['x-admin-token'] || req.query.token;
  if (!t || !db.adminSessions.some((s) => s.token === t)) {
    throw httpErr(401, '教練身分驗證失敗，請重新登入');
  }
}

function rangeSlots(req, defDays = 21) {
  const from = isDate(req.query.from) ? req.query.from : todayTW();
  const to = isDate(req.query.to) ? req.query.to : addDays(from, defDays - 1);
  return db.slots.filter((s) => s.date >= from && s.date <= to)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

const publicSettings = () => {
  const { adminPin, ...pub } = db.settings;
  return pub;
};

function validateSlotInput(b, partial) {
  const out = {};
  if (!partial || b.date !== undefined) { if (!isDate(b.date)) throw httpErr(400, '日期格式錯誤'); out.date = b.date; }
  if (!partial || b.start !== undefined) { if (!isTime(b.start)) throw httpErr(400, '開始時間格式錯誤'); out.start = b.start; }
  if (!partial || b.end !== undefined) { if (!isTime(b.end)) throw httpErr(400, '結束時間格式錯誤'); out.end = b.end; }
  if (out.start && out.end && out.end <= out.start) throw httpErr(400, '結束時間必須晚於開始時間');
  if (b.capacity !== undefined || !partial) {
    const cap = Number(b.capacity ?? db.settings.capacity);
    if (!Number.isInteger(cap) || cap < 1 || cap > 30) throw httpErr(400, '人數上限需介於 1–30');
    out.capacity = cap;
  }
  if (b.title !== undefined || !partial) out.title = String(b.title || '小班團體課').trim().slice(0, 30) || '小班團體課';
  if (b.court !== undefined || !partial) {
    const defCourt = (db.settings.courts && db.settings.courts[0] && db.settings.courts[0].name) || db.settings.location || '';
    out.court = String(b.court || defCourt).trim().slice(0, 60) || defCourt;
  }
  if (b.note !== undefined) out.note = String(b.note || '').trim().slice(0, 200);
  return out;
}

/* ---------------- Express App ---------------- */
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// 確保每次 API 請求皆同步最新雲端或檔案狀態
app.use('/api', async (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    await load();
    next();
  } catch (err) {
    next(err);
  }
});

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

// ---- 公開 / 學員 ----
app.get('/api/settings', wrap(async (_req, res) => {
  res.json({
    settings: publicSettings(),
    now: Date.now(),
    today: todayTW(),
    pinIsDefault: String(db.settings.adminPin) === '1234',
    isDemo: Boolean(db.isDemo),
    demoClients: db.isDemo ? db.clients.slice(0, 3).map((c) => ({ name: c.name, phone: c.phone })) : [],
  });
}));

app.post('/api/client/login', wrap(async (req, res) => {
  const c = findOrCreateClient(req.body?.name, req.body?.phone);
  const t = token();
  c.tokens = [...(c.tokens || []), t].slice(-10);
  await save();
  emitMetric('clients.login', 1, { outcome: 'success' });
  res.json({ token: t, client: { id: c.id, name: c.name, phone: c.phone } });
}));

app.post('/api/client/logout', wrap(async (req, res) => {
  const c = getClient(req);
  if (c) {
    c.tokens = c.tokens.filter((t) => t !== bearer(req));
    await save();
  }
  res.json({ ok: true });
}));

app.get('/api/me', wrap(async (req, res) => {
  const c = requireClient(req);
  res.json({ client: { id: c.id, name: c.name, phone: c.phone } });
}));

app.get('/api/slots', wrap(async (req, res) => {
  const c = getClient(req);
  const now = Date.now();
  const slots = rangeSlots(req).map((s) => slotView(s, c && c.id, now));
  res.json({ slots, now, today: todayTW() });
}));

app.get('/api/me/bookings', wrap(async (req, res) => {
  const c = requireClient(req);
  const now = Date.now();
  const list = db.bookings
    .filter((b) => b.clientId === c.id && (b.status === 'booked' || b.status === 'waitlist'))
    .map((b) => {
      const s = db.slots.find((x) => x.id === b.slotId);
      return s ? { bookingId: b.id, status: b.status, promoted: Boolean(b.promotedAt), slot: slotView(s, c.id, now) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.slot.startMs - b.slot.startMs);
  res.json({ bookings: list, now });
}));

app.post('/api/bookings', wrap(async (req, res) => {
  const c = requireClient(req);
  const body = req.body || {};
  const slot = db.slots.find((s) => s.id === body.slotId);
  if (!slot) throw httpErr(404, '找不到這個時段');
  if (slot.status !== 'open') throw httpErr(409, '教練已取消此時段');
  const now = Date.now();
  if (now >= slotStartMs(slot)) throw httpErr(409, '此課程已開始');
  if (now >= cutoffMs(slot)) throw httpErr(409, `開課前 ${db.settings.cutoffHours} 小時內已截止預約`, 'LOCKED');
  const exist = db.bookings.find((b) => b.slotId === slot.id && b.clientId === c.id && (b.status === 'booked' || b.status === 'waitlist'));
  if (exist) throw httpErr(409, exist.status === 'booked' ? '你已預約這個時段' : '你已在候補名單中');
  const full = activeOf(slot.id).length >= slot.capacity;
  if (full && !body.waitlist) throw httpErr(409, '這個時段剛剛額滿了，可以改為加入候補', 'FULL');
  const status = full ? 'waitlist' : 'booked';
  const b = { id: uid('b'), slotId: slot.id, clientId: c.id, status, by: 'client', createdAt: now };
  db.bookings.push(b);
  await save();
  emitMetric('bookings.created', 1, { outcome: status });
  res.json({ booking: b, slot: slotView(slot, c.id) });
}));

app.post('/api/bookings/:id/reschedule', wrap(async (req, res) => {
  const c = requireClient(req);
  const body = req.body || {};
  const b = db.bookings.find((x) => x.id === req.params.id && x.clientId === c.id && x.status === 'booked');
  if (!b) throw httpErr(404, '找不到這筆預約');
  const oldSlot = db.slots.find((s) => s.id === b.slotId);
  const newSlot = db.slots.find((s) => s.id === body.toSlotId);
  if (!newSlot) throw httpErr(404, '找不到目標時段');
  if (oldSlot && oldSlot.id === newSlot.id) throw httpErr(400, '請選擇不同的時段');
  const now = Date.now();
  if (oldSlot && now >= cutoffMs(oldSlot)) {
    throw httpErr(403, `原時段已進入開課前 ${db.settings.cutoffHours} 小時，無法更改時段。如有特殊狀況請直接聯繫教練。`, 'LOCKED');
  }
  if (newSlot.status !== 'open') throw httpErr(409, '目標時段已取消');
  if (now >= slotStartMs(newSlot)) throw httpErr(409, '目標課程已開始');
  if (now >= cutoffMs(newSlot)) throw httpErr(409, `目標時段已進入開課前 ${db.settings.cutoffHours} 小時，已截止預約`, 'LOCKED');
  if (db.bookings.some((x) => x.slotId === newSlot.id && x.clientId === c.id && (x.status === 'booked' || x.status === 'waitlist'))) {
    throw httpErr(409, '你已經在目標時段的名單或候補中');
  }
  if (activeOf(newSlot.id).length >= newSlot.capacity) {
    throw httpErr(409, '目標時段剛剛額滿了，請選擇其他時段', 'FULL');
  }
  b.status = 'cancelled'; b.cancelledAt = now; b.cancelledBy = 'client'; b.rescheduledTo = newSlot.id;
  const nb = { id: uid('b'), slotId: newSlot.id, clientId: c.id, status: 'booked', by: 'client', rescheduledFrom: oldSlot ? oldSlot.id : null, createdAt: now };
  db.bookings.push(nb);
  if (oldSlot) promote(oldSlot);
  await save();
  emitMetric('bookings.rescheduled', 1, { outcome: 'success' });
  res.json({ booking: nb, oldSlot: oldSlot ? slotView(oldSlot, c.id) : null, newSlot: slotView(newSlot, c.id) });
}));

app.delete('/api/bookings/:id', wrap(async (req, res) => {
  const c = requireClient(req);
  const b = db.bookings.find((x) => x.id === req.params.id && x.clientId === c.id);
  if (!b || b.status === 'cancelled') throw httpErr(404, '找不到這筆預約');
  const slot = db.slots.find((s) => s.id === b.slotId);
  if (b.status === 'booked' && slot && Date.now() >= cutoffMs(slot)) {
    throw httpErr(403, `已進入開課前 ${db.settings.cutoffHours} 小時，無法自行取消。如有特殊狀況請直接聯繫教練。`, 'LOCKED');
  }
  b.status = 'cancelled'; b.cancelledAt = Date.now(); b.cancelledBy = 'client';
  if (slot) promote(slot);
  await save();
  emitMetric('bookings.cancelled', 1, { actor: 'client' });
  res.json({ ok: true, slot: slot ? slotView(slot, c.id) : null });
}));

// ---- 教練後台 ----
app.post('/api/admin/login', wrap(async (req, res) => {
  if (String(req.body?.pin || '') !== String(db.settings.adminPin)) throw httpErr(401, 'PIN 碼錯誤');
  const t = token();
  db.adminSessions = [...db.adminSessions, { token: t, createdAt: Date.now() }].slice(-20);
  await save();
  res.json({ token: t });
}));

app.get('/api/admin/slots', wrap(async (req, res) => {
  requireAdmin(req);
  res.json({ slots: rangeSlots(req, 7).map(adminSlotView), now: Date.now(), today: todayTW() });
}));

app.post('/api/admin/slots', wrap(async (req, res) => {
  requireAdmin(req);
  const v = validateSlotInput(req.body || {});
  if (db.slots.some((s) => s.date === v.date && s.start === v.start && s.status === 'open')) {
    throw httpErr(409, '這個日期與時間已經有時段了');
  }
  const slot = { id: uid('s'), note: '', ...v, status: 'open', createdAt: Date.now() };
  db.slots.push(slot);
  await save();
  res.json({ slot: adminSlotView(slot) });
}));

app.post('/api/admin/slots/batch', wrap(async (req, res) => {
  requireAdmin(req);
  const b = req.body || {};
  if (!isDate(b.startDate) || !isDate(b.endDate) || b.endDate < b.startDate) throw httpErr(400, '請選擇正確的日期區間');
  const days = (Date.parse(b.endDate) - Date.parse(b.startDate)) / (24 * HOUR);
  if (days > 180) throw httpErr(400, '一次最多排 180 天');
  const wds = (b.weekdays || []).map(Number);
  if (!wds.length) throw httpErr(400, '請至少選一個星期');
  const times = (b.times || []).filter((t) => isTime(t.start) && isTime(t.end) && t.end > t.start);
  if (!times.length) throw httpErr(400, '請至少設定一個時段');
  let created = 0, skipped = 0;
  for (let d = b.startDate; d <= b.endDate; d = addDays(d, 1)) {
    if (!wds.includes(weekday(d))) continue;
    for (const t of times) {
      if (db.slots.some((s) => s.date === d && s.start === t.start && s.status === 'open')) { skipped++; continue; }
      const v = validateSlotInput({ date: d, start: t.start, end: t.end, capacity: b.capacity, title: t.title || b.title, court: t.court || b.court, note: b.note });
      db.slots.push({ id: uid('s'), note: '', ...v, status: 'open', createdAt: Date.now() });
      created++;
    }
  }
  await save();
  res.json({ created, skipped });
}));

app.patch('/api/admin/slots/:id', wrap(async (req, res) => {
  requireAdmin(req);
  const slot = db.slots.find((s) => s.id === req.params.id);
  if (!slot) throw httpErr(404, '找不到時段');
  const body = req.body || {};
  const v = validateSlotInput(body, true);
  const merged = { ...slot, ...v };
  if (merged.end <= merged.start) throw httpErr(400, '結束時間必須晚於開始時間');
  if (body.status && ['open', 'cancelled'].includes(body.status)) merged.status = body.status;
  if (merged.status === 'open' && db.slots.some((s) => s.id !== slot.id && s.date === merged.date && s.start === merged.start && s.status === 'open')) {
    throw httpErr(409, '這個日期與時間已經有另一個開放時段了');
  }
  const booked = activeOf(slot.id).length;
  if (v.capacity !== undefined && v.capacity < booked) throw httpErr(409, `目前已有 ${booked} 人預約，上限不能低於 ${booked}`);
  Object.assign(slot, merged);
  const promoted = promote(slot);
  await save();
  res.json({ slot: adminSlotView(slot), promoted: promoted.length });
}));

app.delete('/api/admin/slots/:id', wrap(async (req, res) => {
  requireAdmin(req);
  const slot = db.slots.find((s) => s.id === req.params.id);
  if (!slot) throw httpErr(404, '找不到時段');
  const active = db.bookings.filter((b) => b.slotId === slot.id && (b.status === 'booked' || b.status === 'waitlist'));
  if (active.length) throw httpErr(409, '此時段已有學員，請改用「取消課程」以保留紀錄');
  db.slots = db.slots.filter((s) => s.id !== slot.id);
  db.bookings = db.bookings.filter((b) => b.slotId !== slot.id);
  await save();
  res.json({ ok: true });
}));

app.post('/api/admin/slots/:id/bookings', wrap(async (req, res) => {
  requireAdmin(req);
  const slot = db.slots.find((s) => s.id === req.params.id);
  if (!slot) throw httpErr(404, '找不到時段');
  const body = req.body || {};
  const c = body.clientId ? clientById(body.clientId) : findOrCreateClient(body.name, body.phone);
  if (!c) throw httpErr(404, '找不到學員');
  const exist = db.bookings.find((b) => b.slotId === slot.id && b.clientId === c.id && (b.status === 'booked' || b.status === 'waitlist'));
  if (exist) throw httpErr(409, `${c.name} 已在${exist.status === 'booked' ? '名單' : '候補'}中`);
  const full = activeOf(slot.id).length >= slot.capacity;
  if (full && !body.mode) throw httpErr(409, '此時段已額滿', 'FULL');
  const status = full && body.mode === 'waitlist' ? 'waitlist' : 'booked';
  db.bookings.push({ id: uid('b'), slotId: slot.id, clientId: c.id, status, by: 'admin', createdAt: Date.now() });
  await save();
  emitMetric('bookings.created', 1, { outcome: status });
  res.json({ slot: adminSlotView(slot) });
}));

app.post('/api/admin/bookings/:id/promote', wrap(async (req, res) => {
  requireAdmin(req);
  const b = db.bookings.find((x) => x.id === req.params.id && x.status === 'waitlist');
  if (!b) throw httpErr(404, '找不到候補紀錄');
  const slot = db.slots.find((s) => s.id === b.slotId);
  const body = req.body || {};
  if (activeOf(slot.id).length >= slot.capacity && !body.force) throw httpErr(409, '名額已滿，確定要超額加入嗎？', 'FULL');
  b.status = 'booked'; b.promotedAt = Date.now(); b.notifiedAt = null;
  await save();
  res.json({ slot: adminSlotView(slot) });
}));

app.post('/api/admin/bookings/:id/notify', wrap(async (req, res) => {
  requireAdmin(req);
  const b = db.bookings.find((x) => x.id === req.params.id && x.status === 'booked');
  if (!b) throw httpErr(404, '找不到預約紀錄');
  b.notifiedAt = Date.now();
  await save();
  const slot = db.slots.find((s) => s.id === b.slotId);
  res.json({ ok: true, slot: slot ? adminSlotView(slot) : null });
}));

app.delete('/api/admin/bookings/:id', wrap(async (req, res) => {
  requireAdmin(req);
  const b = db.bookings.find((x) => x.id === req.params.id && x.status !== 'cancelled');
  if (!b) throw httpErr(404, '找不到預約');
  b.status = 'cancelled'; b.cancelledAt = Date.now(); b.cancelledBy = 'admin';
  const slot = db.slots.find((s) => s.id === b.slotId);
  const promoted = slot ? promote(slot) : [];
  await save();
  emitMetric('bookings.cancelled', 1, { actor: 'admin' });
  res.json({ slot: slot ? adminSlotView(slot) : null, promoted: promoted.length });
}));

app.get('/api/admin/clients', wrap(async (req, res) => {
  requireAdmin(req);
  const now = Date.now();
  const slotMap = new Map(db.slots.map((s) => [s.id, s]));
  const clients = db.clients.map((c) => {
    let attended = 0, upcoming = 0, cancelled = 0, last = null, next = null;
    for (const b of db.bookings) {
      if (b.clientId !== c.id) continue;
      const s = slotMap.get(b.slotId); if (!s) continue;
      const st = slotStartMs(s);
      if (b.status === 'cancelled') { cancelled++; continue; }
      if (b.status !== 'booked' || s.status !== 'open') continue;
      if (st < now) { attended++; if (!last || st > last) last = st; }
      else { upcoming++; if (!next || st < next) next = st; }
    }
    return { id: c.id, name: c.name, phone: c.phone, note: c.note || '', createdAt: c.createdAt, attended, upcoming, cancelled, last, next };
  }).sort((a, b) => (b.upcoming - a.upcoming) || (b.attended - a.attended));
  res.json({ clients });
}));

app.get('/api/admin/clients/:id', wrap(async (req, res) => {
  requireAdmin(req);
  const c = clientById(req.params.id);
  if (!c) throw httpErr(404, '找不到學員');
  const history = db.bookings.filter((b) => b.clientId === c.id).map((b) => {
    const s = db.slots.find((x) => x.id === b.slotId);
    return s ? { bookingId: b.id, status: b.status, by: b.by, cancelledBy: b.cancelledBy, createdAt: b.createdAt, slot: slotView(s) } : null;
  }).filter(Boolean).sort((a, b) => b.slot.startMs - a.slot.startMs);
  res.json({ client: { id: c.id, name: c.name, phone: c.phone, note: c.note || '', createdAt: c.createdAt }, history });
}));

app.patch('/api/admin/clients/:id', wrap(async (req, res) => {
  requireAdmin(req);
  const c = clientById(req.params.id);
  if (!c) throw httpErr(404, '找不到學員');
  const b = req.body || {};
  if (b.name !== undefined) { const n = String(b.name).trim().slice(0, 20); if (!n) throw httpErr(400, '姓名不可空白'); c.name = n; }
  if (b.note !== undefined) c.note = String(b.note).slice(0, 300);
  if (b.phone !== undefined) {
    const ph = normPhone(b.phone);
    if (ph.length < 8) throw httpErr(400, '手機號碼格式錯誤');
    if (db.clients.some((x) => x.phone === ph && x.id !== c.id)) throw httpErr(409, '此號碼已屬於其他學員');
    c.phone = ph;
  }
  await save();
  res.json({ ok: true });
}));

app.get('/api/admin/settings', wrap(async (req, res) => {
  requireAdmin(req);
  const { adminPin, ...rest } = db.settings;
  res.json({ settings: rest });
}));

app.put('/api/admin/settings', wrap(async (req, res) => {
  requireAdmin(req);
  const b = req.body || {};
  const s = db.settings;
  if (b.coachName !== undefined) s.coachName = String(b.coachName).trim().slice(0, 40) || s.coachName;
  if (b.location !== undefined) s.location = String(b.location).trim().slice(0, 60);
  if (b.contact !== undefined) s.contact = String(b.contact).trim().slice(0, 60);
  if (b.lineUrl !== undefined) s.lineUrl = String(b.lineUrl).trim().slice(0, 120);
  if (b.threadsUrl !== undefined) s.threadsUrl = String(b.threadsUrl).trim().slice(0, 120);
  if (b.capacity !== undefined) { const n = Number(b.capacity); if (!Number.isInteger(n) || n < 1 || n > 30) throw httpErr(400, '預設人數需介於 1–30'); s.capacity = n; }
  if (b.cutoffHours !== undefined) { const n = Number(b.cutoffHours); if (!Number.isFinite(n) || n < 0 || n > 168) throw httpErr(400, '截止時間需介於 0–168 小時'); s.cutoffHours = n; }
  if (b.newPin) {
    if (!/^\d{4,8}$/.test(String(b.newPin))) throw httpErr(400, 'PIN 需為 4–8 位數字');
    s.adminPin = String(b.newPin);
  }
  await save();
  const { adminPin, ...rest } = s;
  res.json({ settings: rest });
}));

app.post('/api/admin/reset', wrap(async (req, res) => {
  requireAdmin(req);
  const b = req.body || {};
  const sessions = db.adminSessions;
  const settings = db.settings;
  db = b.mode === 'demo' ? seed(settings) : { ...emptyDb(), settings };
  db.adminSessions = sessions;
  await save();
  res.json({ ok: true });
}));

app.get('/api/admin/export', wrap(async (req, res) => {
  requireAdmin(req);
  const escCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['日期', '星期', '開始', '結束', '課程', '球場', '狀態', '學員', '電話', '名單狀態', '登記時間']];
  const wk = '日一二三四五六';
  for (const s of rangeSlots(req, 28)) {
    const v = adminSlotView(s);
    const base = [s.date, wk[weekday(s.date)], s.start, s.end, s.title, v.court, s.status === 'open' ? '開放' : '已取消'];
    const people = [...v.roster.map((x) => [x, '正取']), ...v.waitlist.map((x) => [x, '候補'])];
    if (!people.length) rows.push([...base, '', '', '（無人預約）', '']);
    for (const [x, st] of people) rows.push([...base, x.name, x.phone, st, new Date(x.createdAt + 8 * HOUR).toISOString().slice(0, 16).replace('T', ' ')]);
  }
  const csv = '\ufeff' + rows.map((r) => r.map(escCsv).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="niohy-schedule-${todayTW()}.csv"`);
  res.send(csv);
}));

app.use('/api', (_req, res) => {
  res.status(404).json({ error: '找不到 API' });
});

// ---- 靜態頁面 ----
app.get(['/admin', '/admin/'], (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'admin.html'));
});
app.use(express.static(PUBLIC_DIR, { etag: true, maxAge: 0 }));

// ---- 全域錯誤處理 ----
app.use((err, _req, res, _next) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.message || '伺服器錯誤', code: err.code });
});

if (!IS_VERCEL) {
  load().then(() => {
    app.listen(PORT, () => {
      console.log(`\n  🎾 Niohy Tennis 排課系統已啟動`);
      console.log(`  學員預約： http://localhost:${PORT}`);
      console.log(`  教練後台： http://localhost:${PORT}/admin\n`);
    });
  });
}

export default app;
