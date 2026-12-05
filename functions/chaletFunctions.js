/**
 * Шале (hostel3) — публичные точки для сайта и бот шале. Логика — ./chalet.js.
 *
 *  GET  getChaletAvailability?from=YYYY-MM-DD&to=YYYY-MM-DD
 *       → { ok, chalets:[{id,name,capacity,price,weekendPrice,minNightsWeekend}],
 *           busy:{ chalet1:['2026-12-20',…] }, checkInHour, checkOutHour, holdHours,
 *           depositAmount, maxNights, currency:'UZS', bot:'username'|null } — только даты, без ПД.
 *       Занято: живущие, подтверждённые брони и брони с сайта, ждущие оплаты (holdUntil не прошёл).
 *  POST createChaletBooking { chaletId, checkIn, checkOut, guests, fullName, phone,
 *       comment?, extras?:[ids], promo?:'offer', lang? }
 *       → { ok:true, code:'SH-XXXXXX', total, nights, deposit, prepay, holdUntil, checkUrl|null }
 *       | { ok:false, error: busy|min_nights|bad_dates|too_many_guests|bad_request|rate_limited|closed }
 *       Цена — только на сервере. Даты держатся holdHours (5 ч), пока бронь не подтвердят
 *       оплатой в программе (confirmedAt); не подтвердили — chaletHoldSweep снимает её.
 *  Двойная бронь: каждая запись дома идёт через документ-замок chaletLocks/{дом} в транзакции
 *  (и с сайта, и с кассы), поэтому две одновременные брони одного дома не проходят обе.
 *
 *  Бот шале (SHALE_BOT_TOKEN): уведомления персоналу (settings/telegram.shale.chatIds) с кнопкой
 *  «Проверить актуальность»; гость пишет боту /start SH-XXXXXX (ссылка checkUrl) — видит статус
 *  брони и получает сообщение, когда её подтвердят или снимут.
 *
 * Контракт согласован с сессией сайта шале 05.12.2026 — менять только вместе.
 */
const functions = require('firebase-functions/v1');
const crypto = require('crypto');
const chalet = require('./chalet');

const BASE = 'artifacts/hostella-multi-v4/public/data';
const fdb = () => require('firebase-admin/firestore').getFirestore('hostella');
const { Timestamp, FieldValue } = require('firebase-admin/firestore');

// Ключ бота шале — секрет SHALE_BOT_TOKEN (создан владельцем 05.12.2026). Он же в sendTelegramMessage (index.js).
const SHALE_SECRETS = ['SHALE_BOT_TOKEN'];
const TG_API = () => String(process.env.SHALE_TG_API || 'https://api.telegram.org').replace(/\/$/, '');

const ORIGINS = new Set([
  'https://hostella.uz', 'https://myshale.uz', 'https://www.myshale.uz',
  'http://127.0.0.1:8765', 'http://localhost:8765',
]);
const cors = (req, res, methods) => {
  const o = String(req.headers.origin || '');
  if (ORIGINS.has(o)) { res.set('Access-Control-Allow-Origin', o); res.set('Vary', 'Origin'); }
  res.set('Access-Control-Allow-Methods', `${methods}, OPTIONS`);
  res.set('Access-Control-Allow-Headers', 'Content-Type');
};

const todayTashkent = () => chalet.tashkentDay(new Date().toISOString());
const readConfig = async (db) => {
  const s = await db.doc(`${BASE}/settings/hostelConfig`).get();
  return chalet.chaletConfig(s.exists ? s.data() : {});
};
const staysQuery = (db) => db.collection(`${BASE}/guests`).where('hostelId', '==', chalet.HOSTEL_ID);
const chaletStays = async (db, tx) => {
  const snap = tx ? await tx.get(staysQuery(db)) : await staysQuery(db).get();
  return snap.docs.map(d => ({ ...(d.data() || {}), id: d.id }));
};
const lockRef = (db, roomId) => db.doc(`${BASE}/chaletLocks/${roomId}`);
/** Календарь замка: занимающие дом записи → { id: { in, out } } (ночи [in, out)). */
const lockStays = (stays, roomId, now) => Object.fromEntries(stays
  .filter(g => g.roomId === roomId && chalet.occupies(g, now))
  .map(g => { const n = chalet.stayNights(g, now); return n.length ? [g.id, { in: n[0], out: addDay(n[n.length - 1]) }] : null; })
  .filter(Boolean));
const addDay = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const money = (n) => (Number(n) || 0).toLocaleString('ru-RU').replace(/\s/g, ' ');
const dm = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
const hm = (iso) => new Date(Date.parse(iso) + 5 * 3600e3).toISOString().slice(11, 16);
const dmy = (iso) => { const d = chalet.tashkentDay(iso); return d ? `${dm(d)}.${d.slice(0, 4)}` : '—'; };

// ── Telegram ────────────────────────────────────────────────────────────────
const tg = async (method, body) => {
  const token = String(process.env.SHALE_BOT_TOKEN || '').trim();
  if (!token) return null;
  try {
    const r = await fetch(`${TG_API()}/bot${token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const j = await r.json();
    if (!j.ok) console.error(`[shaleBot] ${method}: ${j.error_code} ${j.description}`);
    return j;
  } catch (e) { console.error('[shaleBot]', method, e.message); return null; }
};
const checkButton = (code) => ({ inline_keyboard: [[{ text: '🔄 Проверить актуальность', callback_data: `chk:${code}` }]] });

/** Сообщение в бот шале (всем из settings/telegram.shale.chatIds). Ошибки не роняют вызов. */
const sendShale = async (db, text, replyMarkup) => {
  if (!String(process.env.SHALE_BOT_TOKEN || '').trim()) return;
  try {
    const s = await db.doc(`${BASE}/settings/telegram`).get();
    const sh = (s.exists && s.data().shale) || {};
    if (sh.active === false) return;
    const ids = (Array.isArray(sh.chatIds) ? sh.chatIds : []).map(x => String(x || '').trim()).filter(Boolean);
    for (const chat_id of ids) {
      await tg('sendMessage', { chat_id, text, parse_mode: 'HTML', disable_web_page_preview: true, ...(replyMarkup ? { reply_markup: replyMarkup } : {}) });
    }
  } catch (e) { console.error('[shaleBot]', e.message); }
};

const STATE_TEXT = {
  hold: '⏳ ждёт оплаты',
  expired: '⌛ снята — не оплачена вовремя, даты свободны',
  confirmed: '✅ подтверждена',
  living: '🏡 гости живут',
  done: '🚪 гости выехали',
  cancelled: '❌ отменена',
  unknown: '❓ не найдена',
};

/**
 * Карточка брони для бота. staff — персоналу (телефон, оплачено); гостю — без телефона.
 */
const bookingCard = (g, { staff = false, now = Date.now() } = {}) => {
  if (!g) return '❓ Бронь не найдена. Проверьте код (вида SH-XXXXXX).';
  const st = chalet.bookingState(g, now);
  const a = chalet.tashkentDay(g.checkInDate), b = chalet.tashkentDay(g.checkOutDate);
  const paid = (Number(g.amountPaid) || 0);
  const total = Number(g.totalPrice) || 0;
  const lines = [
    `🔖 <b>${esc(g.bookingCode || '')}</b> · ${STATE_TEXT[st] || st}`,
    `🏠 ${esc(g.roomNumber || g.roomId || '')} · ${a ? dm(a) : '—'} → ${b ? dm(b) : '—'}${g.days ? ` (${g.days} ноч.)` : ''}`,
    staff ? `👤 ${esc(g.fullName || '')} · ${esc(g.phone || '')} · гостей ${g.guestsCount || 1}` : `👤 ${esc(String(g.fullName || '').split(/\s+/)[0] || '')} · гостей ${g.guestsCount || 1}`,
    `💰 ${money(total)} сум${paid ? ` · оплачено ${money(paid)}` : ''}`,
  ];
  if (st === 'hold') {
    lines.push(`⏳ Даты держим до <b>${hm(g.holdUntil)}</b> (${dmy(g.holdUntil)}). ${staff ? 'Примите предоплату и подтвердите бронь в программе.' : `Для подтверждения внесите предоплату ${money(g.prepayPlanned)} сум — менеджер свяжется с вами.`}`);
  }
  if (st === 'expired' && !staff) lines.push('Чтобы забронировать снова, оформите бронь на сайте.');
  lines.push(`🕒 проверено ${hm(new Date(now).toISOString())}`);
  return lines.join('\n');
};

/** Найти бронь по коду: главная запись (не спутник), самая свежая. */
const findByCode = async (db, code) => {
  const snap = await db.collection(`${BASE}/guests`).where('bookingCode', '==', code).limit(10).get();
  const list = snap.docs.map(d => ({ ...d.data(), id: d.id, _ref: d.ref })).filter(g => !g.chaletCompanion);
  const rank = (g) => ({ active: 4, booking: 3, checked_out: 2, cancelled: 1 }[g.status] || 0);
  return list.sort((x, y) => rank(y) - rank(x))[0] || null;
};

const CODE_RE = /SH-[A-HJ-NP-Z2-9]{6}/;
const hookKeyOf = (secret) => crypto.createHash('sha256').update('hook:' + secret).digest('hex').slice(0, 12);

/**
 * Подключить вебхук бота, если ещё не подключён (или ключ бота сменили). Вызывается снятием броней
 * каждые 10 минут — владельцу ничего нажимать не надо. В настройках — только отпечаток, не ключ.
 */
async function ensureWebhook(db) {
  const secret = webhookSecret();
  if (!secret) return null;
  const ref = db.doc(`${BASE}/settings/telegram`);
  const s = await ref.get();
  const sh = (s.exists && s.data().shale) || {};
  const key = hookKeyOf(secret);
  if (sh.hookKey === key && sh.botUsername) return sh.botUsername;
  const project = process.env.GCLOUD_PROJECT || 'hostella-app-a1e07';
  const me = await tg('getMe', {});
  const hook = await tg('setWebhook', {
    url: `https://us-central1-${project}.cloudfunctions.net/shaleBotWebhook`,
    secret_token: secret, allowed_updates: ['message', 'callback_query', 'my_chat_member'], drop_pending_updates: true,
  });
  if (!me?.ok || !hook?.ok) return null;
  await ref.set({ shale: { botUsername: me.result.username, hookKey: key, hookAt: new Date().toISOString() } }, { merge: true });
  return me.result.username;
}

/** Запомнить чат, писавший боту / добавивший его в группу, — чтобы супер выбрал получателей. */
async function rememberChat(db, chat, staffIds) {
  if (!chat || staffIds.has(String(chat.id))) return;
  const title = chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || '';
  await db.doc(`${BASE}/settings/telegram`).set({ shale: { seenChats: { [String(chat.id)]: {
    title: String(title).slice(0, 80), type: chat.type || '', at: new Date().toISOString() } } } }, { merge: true }).catch(() => {});
}
const webhookSecret = () => {
  const t = String(process.env.SHALE_BOT_TOKEN || '').trim();
  return t ? crypto.createHash('sha256').update('shale-webhook:' + t).digest('hex').slice(0, 48) : '';
};

module.exports = ({ rateLimit, trustedClientIp, alertOwnerError }) => {
  const out = {};

  out.getChaletAvailability = functions.https.onRequest(async (req, res) => {
    cors(req, res, 'GET');
    if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
    try {
      const db = fdb();
      const cfg = await readConfig(db);
      const today = todayTashkent();
      const okDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
      const from = okDay(req.query.from) ? String(req.query.from) : today;
      const to = okDay(req.query.to) ? String(req.query.to)
        : new Date(Date.parse(`${today}T00:00:00Z`) + 180 * 864e5).toISOString().slice(0, 10);
      const busy = chalet.busyNights(await chaletStays(db), from, to, Date.now());
      const chalets = Object.values(cfg.chalets).filter(c => c.active).map(c => ({
        id: c.id, name: c.name, capacity: c.capacity, price: c.price, weekendPrice: c.weekendPrice,
        minNightsWeekend: parseInt(cfg.minNightsWeekend) || 1,
      }));
      for (const c of chalets) busy[c.id] = busy[c.id] || [];
      const tgs = await db.doc(`${BASE}/settings/telegram`).get();
      // Коротко: после брони/снятия сайт должен видеть даты почти сразу
      res.set('Cache-Control', 'public, max-age=10');
      res.json({
        ok: true, active: cfg.active !== false, chalets, busy,
        checkInHour: cfg.checkInHour, checkOutHour: cfg.checkOutHour, holdHours: Number(cfg.holdHours) || 5,
        depositAmount: parseInt(cfg.depositAmount) || 0, maxNights: parseInt(cfg.maxNights) || 21, currency: 'UZS',
        bot: (tgs.exists && tgs.data().shale?.botUsername) || null,
      });
    } catch (e) {
      console.error('getChaletAvailability', e);
      res.status(500).json({ ok: false });
    }
  });

  out.createChaletBooking = functions.runWith({ secrets: SHALE_SECRETS }).https.onRequest(async (req, res) => {
    cors(req, res, 'POST');
    if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
    if (req.method !== 'POST') { res.status(405).json({ ok: false, error: 'bad_request' }); return; }
    const lim = await rateLimit('chalet_' + trustedClientIp(req), 10, 10 * 60 * 1000);
    if (!lim.allowed) {
      res.set('Retry-After', String(lim.retryAfterSec));
      res.status(429).json({ ok: false, error: 'rate_limited' });
      return;
    }
    try {
      const d = req.body || {};
      const fullName = String(d.fullName || '').trim().slice(0, 120);
      const phone = chalet.normPhone(d.phone);
      if (!fullName || !phone) { res.status(400).json({ ok: false, error: 'bad_request' }); return; }
      const db = fdb();
      const cfg = await readConfig(db);
      if (cfg.active === false) { res.status(409).json({ ok: false, error: 'closed' }); return; }
      const q = chalet.quoteChalet(cfg, {
        chaletId: String(d.chaletId || ''), checkIn: String(d.checkIn || ''), checkOut: String(d.checkOut || ''),
        guests: d.guests, extras: d.extras, promo: d.promo === 'offer' ? 'offer' : undefined,
      }, todayTashkent());
      if (!q.ok) { res.status(400).json(q); return; }

      const ch = cfg.chalets[d.chaletId];
      const code = chalet.bookingCode();
      const nowMs = Date.now();
      const now = new Date(nowMs).toISOString();
      const holdUntil = chalet.holdUntilFrom(cfg, nowMs);
      const ref = db.collection(`${BASE}/guests`).doc();
      const doc = {
        fullName, phone, status: 'booking', source: 'shaleuz', createdBy: 'shaleuz', createdAt: now, updatedAt: Timestamp.now(),
        hostelId: chalet.HOSTEL_ID, roomId: ch.id, roomNumber: ch.name, bedId: '1', kind: 'chalet',
        guestsCount: Math.floor(Number(d.guests)), bookingCode: code, holdUntil,
        checkInDate: chalet.stayIso(d.checkIn, parseInt(cfg.checkInHour) || 15),
        checkOutDate: chalet.stayIso(d.checkOut, parseInt(cfg.checkOutHour) || 12),
        days: q.nights, totalPrice: q.total, pricePerNight: Math.round(q.total / q.nights),
        priceLines: q.lines, extras: q.extras, promo: d.promo === 'offer' ? 'offer' : null,
        depositPlanned: q.deposit, prepayPlanned: q.prepay,
        paidCash: 0, paidCard: 0, paidQR: 0, amountPaid: 0,
        comment: String(d.comment || '').slice(0, 500), lang: ['ru', 'uz', 'en'].includes(d.lang) ? d.lang : 'ru',
      };
      // Замок дома + все записи шале в одной транзакции: две брони одного дома не пройдут обе
      const busy = await db.runTransaction(async (tx) => {
        const lk = await tx.get(lockRef(db, ch.id));
        const stays = await chaletStays(db, tx);
        if (chalet.conflictOf(stays, ch.id, q.nightDates, Date.now())) return true;
        tx.set(ref, doc);
        tx.set(lockRef(db, ch.id), {
          rev: ((lk.exists && lk.data().rev) || 0) + 1, updatedAt: now, by: 'site',
          stays: { ...lockStays(stays, ch.id, Date.now()), [ref.id]: { in: q.nightDates[0], out: d.checkOut } },
        });
        return false;
      });
      if (busy) { res.status(409).json({ ok: false, error: 'busy' }); return; }

      const tgs = await db.doc(`${BASE}/settings/telegram`).get();
      const botName = (tgs.exists && tgs.data().shale?.botUsername) || '';
      const extrasTxt = q.extras.map(id => cfg.extras[id]?.name).filter(Boolean).join(', ');
      await sendShale(db, [
        '🏔 <b>Бронь с сайта шале</b>',
        `🏠 ${esc(ch.name)} · ${dm(d.checkIn)} → ${dm(d.checkOut)} (${q.nights} ноч.)`,
        `👤 ${esc(fullName)} · ${esc(phone)} · гостей ${doc.guestsCount}`,
        `💰 <b>${money(q.total)} сум</b> · предоплата: ${money(q.prepay)} · залог ${money(q.deposit)}`,
        extrasTxt ? `➕ ${esc(extrasTxt)}` : '',
        doc.comment ? `💬 ${esc(doc.comment)}` : '',
        `⏳ Даты держим до <b>${hm(holdUntil)}</b> — позвонить, принять предоплату и подтвердить в программе, иначе бронь снимется сама`,
        `🔖 ${code}`,
      ].filter(Boolean).join('\n'), checkButton(code));

      res.json({
        ok: true, code, total: q.total, nights: q.nights, deposit: q.deposit, prepay: q.prepay, holdUntil,
        checkUrl: botName ? `https://t.me/${botName}?start=${code}` : null,
      });
    } catch (e) {
      console.error('createChaletBooking', e);
      try { await alertOwnerError('Бронь шале (createChaletBooking)', e); } catch { /* */ }
      res.status(500).json({ ok: false, error: 'server' });
    }
  });

  /**
   * Снять брони с сайта, не подтверждённые оплатой за holdHours. Запись не удаляется:
   * status 'cancelled', cancelReason 'unpaid' (история и бот видят «снята»).
   * Сайт перестаёт показывать даты занятыми сразу по holdUntil — эта функция лишь наводит порядок.
   */
  out.chaletHoldSweep = functions.runWith({ secrets: SHALE_SECRETS, timeoutSeconds: 120 })
    .pubsub.schedule('every 10 minutes').timeZone('Asia/Tashkent')
    .onRun(async () => {
      const db = fdb();
      try { await ensureWebhook(db); } catch (e) { console.error('[shaleBot] webhook', e.message); }
      await sweepHolds(db);
      return null;
    });

  /** Гостю — сообщение, когда бронь подтвердили (confirmedAt появился), если он писал боту. */
  out.chaletBookingWatch = functions.runWith({ secrets: SHALE_SECRETS })
    .firestore.database('hostella').document(`${BASE}/guests/{id}`)
    .onUpdate(async (change) => {
      const a = change.before.data() || {}, b = change.after.data() || {};
      if (b.hostelId !== chalet.HOSTEL_ID || !b.guestChatId || !b.bookingCode) return null;
      if (!a.confirmedAt && b.confirmedAt && b.status === 'booking') {
        await tg('sendMessage', { chat_id: b.guestChatId, parse_mode: 'HTML',
          text: `✅ <b>Бронь подтверждена</b>\n\n${bookingCard(b)}`, reply_markup: checkButton(b.bookingCode) });
      }
      // Отменил менеджер (снятие за неуплату сообщает chaletHoldSweep)
      if (a.status === 'booking' && b.status === 'cancelled' && b.cancelReason === 'rejected') {
        await tg('sendMessage', { chat_id: b.guestChatId, parse_mode: 'HTML',
          text: `❌ <b>Бронь отменена</b> — по вопросам свяжитесь с менеджером шале.\n\n${bookingCard(b)}` });
      }
      return null;
    });

  /** Вебхук бота шале. Telegram шлёт секрет в заголовке — без него запрос отклоняется. */
  out.shaleBotWebhook = functions.runWith({ secrets: SHALE_SECRETS }).https.onRequest(async (req, res) => {
    const secret = webhookSecret();
    if (!secret || req.get('X-Telegram-Bot-Api-Secret-Token') !== secret) { res.status(403).send(''); return; }
    try {
      await handleUpdate(fdb(), req.body || {}, rateLimit);
    } catch (e) { console.error('shaleBotWebhook', e); }
    res.status(200).send('ok');
  });

  /** Подключить вебхук бота (только супер). Ключ бота не покидает сервер. → { ok, username } */
  out.shaleBotSetup = functions.runWith({ secrets: SHALE_SECRETS }).https.onCall(async (data, context) => {
    if (!context.auth || context.auth.token?.hostellaRole !== 'super') throw new functions.https.HttpsError('permission-denied', 'Только супер');
    if (!webhookSecret()) throw new functions.https.HttpsError('failed-precondition', 'Нет ключа бота шале (SHALE_BOT_TOKEN)');
    const project = process.env.GCLOUD_PROJECT || 'hostella-app-a1e07';
    const me = await tg('getMe', {});
    const hook = await tg('setWebhook', {
      url: `https://us-central1-${project}.cloudfunctions.net/shaleBotWebhook`,
      secret_token: webhookSecret(), allowed_updates: ['message', 'callback_query', 'my_chat_member'], drop_pending_updates: true,
    });
    if (!me?.ok || !hook?.ok) throw new functions.https.HttpsError('internal', 'Telegram не принял настройку');
    await fdb().doc(`${BASE}/settings/telegram`).set({ shale: { botUsername: me.result.username } }, { merge: true });
    return { ok: true, username: me.result.username };
  });

  return out;
};

/** Снятие просроченных броней (вынесено для проверки на эмуляторе). */
async function sweepHolds(db, now = Date.now()) {
  const snap = await db.collection(`${BASE}/guests`).where('hostelId', '==', chalet.HOSTEL_ID).where('status', '==', 'booking').get();
  const expired = snap.docs.filter(d => chalet.holdExpired(d.data(), now));
  for (const d of expired) {
    // В транзакции: пока шла выборка, бронь могли подтвердить оплатой
    const g = await db.runTransaction(async (tx) => {
      const s = await tx.get(d.ref);
      const x = s.data();
      if (!s.exists || !chalet.holdExpired(x, Date.now())) return null;
      tx.update(d.ref, { status: 'cancelled', cancelReason: 'unpaid', cancelledAt: new Date().toISOString(), updatedAt: Timestamp.now() });
      return { ...x, status: 'cancelled', cancelReason: 'unpaid' };
    });
    if (!g) continue;
    await sendShale(db, `⌛ <b>Бронь снята — не оплачена вовремя</b>\n${bookingCard(g, { staff: true })}`, checkButton(g.bookingCode));
    if (g.guestChatId) await tg('sendMessage', { chat_id: g.guestChatId, parse_mode: 'HTML', text: `⌛ <b>Бронь снята</b> — предоплата не поступила вовремя.\n\n${bookingCard(g)}` });
  }
  return expired.length;
}

/** Обработка сообщения / нажатия кнопки бота шале. */
async function handleUpdate(db, u, rateLimit) {
  const s = await db.doc(`${BASE}/settings/telegram`).get();
  const staffIds = new Set((((s.exists && s.data().shale) || {}).chatIds || []).map(String));
  if (u.my_chat_member) {
    const st = u.my_chat_member.new_chat_member?.status;
    if (st === 'member' || st === 'administrator') await rememberChat(db, u.my_chat_member.chat, staffIds);
    return;
  }
  if (u.callback_query) {
    const cq = u.callback_query;
    const chatId = String(cq.message?.chat?.id || cq.from?.id || '');
    const m = /^chk:(SH-[A-Z0-9]{6})$/.exec(String(cq.data || ''));
    if (!m) { await tg('answerCallbackQuery', { callback_query_id: cq.id }); return; }
    const lim = await rateLimit('shbot_' + chatId, 30, 10 * 60 * 1000);
    if (!lim.allowed) { await tg('answerCallbackQuery', { callback_query_id: cq.id, text: 'Слишком часто — подождите минуту' }); return; }
    const g = await findByCode(db, m[1]);
    const staff = staffIds.has(chatId);
    const st = chalet.bookingState(g);
    await tg('answerCallbackQuery', { callback_query_id: cq.id, text: g ? `${m[1]}: ${STATE_TEXT[st]}` : 'Бронь не найдена' });
    if (cq.message) {
      const head = String(cq.message.text || '').split('\n')[0];
      await tg('editMessageText', { chat_id: cq.message.chat.id, message_id: cq.message.message_id, parse_mode: 'HTML',
        text: `${esc(head)}\n\n${bookingCard(g, { staff })}`, reply_markup: checkButton(m[1]) });
    }
    return;
  }
  const msg = u.message;
  if (!msg || !msg.chat) return;
  const chatId = String(msg.chat.id);
  const text = String(msg.text || '').toUpperCase();
  const m = CODE_RE.exec(text);
  if (!m && msg.chat.type !== 'private') { await rememberChat(db, msg.chat, staffIds); return; }
  if (!m) {
    await rememberChat(db, msg.chat, staffIds);
    await tg('sendMessage', { chat_id: chatId, text: 'Здравствуйте! Это бот шале. Пришлите код брони (вида SH-XXXXXX) — покажу её статус.' });
    return;
  }
  const lim = await rateLimit('shbot_' + chatId, 30, 10 * 60 * 1000);
  if (!lim.allowed) return;
  const g = await findByCode(db, m[0]);
  const staff = staffIds.has(chatId);
  // Гость (личный чат) — запомнить, чтобы сообщить о подтверждении / снятии
  if (g && !staff && msg.chat.type === 'private' && g._ref && g.guestChatId !== chatId) {
    await g._ref.update({ guestChatId: chatId }).catch(() => {});
  }
  await tg('sendMessage', { chat_id: chatId, parse_mode: 'HTML', text: bookingCard(g, { staff }), ...(g ? { reply_markup: checkButton(m[0]) } : {}) });
}

module.exports.sendShale = sendShale;
module.exports._test = { bookingCard, sweepHolds, handleUpdate, webhookSecret, lockStays, ensureWebhook };
