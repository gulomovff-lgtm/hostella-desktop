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
const click = require('./click');

const BASE = 'artifacts/hostella-multi-v4/public/data';
const fdb = () => require('firebase-admin/firestore').getFirestore('hostella');
const { Timestamp, FieldValue } = require('firebase-admin/firestore');

// Ключ бота шале — секрет SHALE_BOT_TOKEN (создан владельцем 05.12.2026). Он же в sendTelegramMessage (index.js).
const SHALE_SECRETS = ['SHALE_BOT_TOKEN'];
// Регион функций — рядом с базой (eur3). Вебхук бота шале смотрит сюда же (07.12.2026).
const FN_REGION = 'europe-west1';
// Click: ссылка на оплату в ответах брони + приём оплаты (functions/click.js). Пока значения «-» — Click выключен.
const PAY_SECRETS = [...SHALE_SECRETS, ...click.CLICK_SECRETS];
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
// Короткий кэш настроек для API бота (shaleBotApi): база в eur3; пока функция была в us-central1, каждое чтение
// ~0,1–0,2 с через океан. Цены и получатели меняются редко; бронь всё равно проверяется свежими данными
// в транзакции (placeBooking), поэтому 30 с устаревания безопасны.
const SETTINGS_TTL = 30 * 1000;
const memo = new Map();
const cached = (key, load) => {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < SETTINGS_TTL) return hit.p;
  const p = load().catch((e) => { memo.delete(key); throw e; });
  memo.set(key, { at: Date.now(), p });
  return p;
};
const readConfigCached = (db) => cached('cfg', () => readConfig(db));
const readShaleTg = (db) => cached('tg', async () => {
  const tgs = await db.doc(`${BASE}/settings/telegram`).get();
  return (tgs.exists && tgs.data().shale) || {};
});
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

/**
 * Получатели бота шале: settings/telegram.shale.recipients = [{ chatId, name, active, off:[типы] }]
 * (настраиваются в программе: Настройки → шале → «Бот шале»). Старый список chatIds — тоже получатели.
 */
const recipientsOf = (sh = {}) => {
  const list = (Array.isArray(sh.recipients) ? sh.recipients : [])
    .map(r => ({ chatId: String(r?.chatId || '').trim(), active: r?.active !== false, off: new Set(Array.isArray(r?.off) ? r.off : []) }))
    .filter(r => /^-?\d+$/.test(r.chatId));
  const have = new Set(list.map(r => r.chatId));
  for (const id of (Array.isArray(sh.chatIds) ? sh.chatIds : [])) {
    const c = String(id || '').trim();
    if (/^-?\d+$/.test(c) && !have.has(c)) { list.push({ chatId: c, active: true, off: new Set() }); have.add(c); }
  }
  return list;
};
const staffIdsOf = (sh) => new Set(recipientsOf(sh).map(r => r.chatId));

/** Сообщение персоналу шале: только включённым получателям, у кого этот тип не выключен. */
const sendShale = async (db, text, replyMarkup, type = 'other', photoFileId = '', documentFileId = '') => {
  if (!String(process.env.SHALE_BOT_TOKEN || '').trim()) return 0;
  let sent = 0;
  try {
    const s = await db.doc(`${BASE}/settings/telegram`).get();
    const sh = (s.exists && s.data().shale) || {};
    if (sh.active === false) return 0;
    if ((sh.disabledTypes || []).includes(type)) return 0;
    for (const r of recipientsOf(sh)) {
      if (!r.active || r.off.has(type)) continue;
      const extra = replyMarkup ? { reply_markup: replyMarkup } : {};
      const j = documentFileId
        ? await tg('sendDocument', { chat_id: r.chatId, document: documentFileId, caption: text.slice(0, 1000), parse_mode: 'HTML', ...extra })
        : photoFileId
        ? await tg('sendPhoto', { chat_id: r.chatId, photo: photoFileId, caption: text.slice(0, 1000), parse_mode: 'HTML', ...extra })
        : await tg('sendMessage', { chat_id: r.chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
      if (j?.ok) sent++;
    }
  } catch (e) { console.error('[shaleBot]', e.message); }
  return sent;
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
  // Только шале: брони хостелов боту шале не видны (владелец 05.12.2026 — системы раздельные)
  const list = snap.docs.map(d => ({ ...d.data(), id: d.id, _ref: d.ref }))
    .filter(g => g.hostelId === chalet.HOSTEL_ID && !g.chaletCompanion);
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
  const project = process.env.GCLOUD_PROJECT || 'hostella-app-a1e07';
  const url = `https://${FN_REGION}-${project}.cloudfunctions.net/shaleBotWebhook`;
  // Только при смене ключа бота. Адрес НЕ сверяем: вебхук @Shaleuzbot ведёт PHP-бот сайта шале
  // (hostella.uz/myshale.uz/bot/shale-bot.php) — перехватывать его нельзя (07.12.2026).
  if (sh.hookKey === key && sh.botUsername) return sh.botUsername;
  const me = await tg('getMe', {});
  const hook = await tg('setWebhook', {
    url,
    secret_token: secret, allowed_updates: ['message', 'callback_query', 'my_chat_member'], drop_pending_updates: true,
  });
  if (!me?.ok || !hook?.ok) return null;
  await ref.set({ shale: { botUsername: me.result.username, hookKey: key, hookUrl: url, hookAt: new Date().toISOString() } }, { merge: true });
  return me.result.username;
}

/** Запомнить чат, писавший боту / добавивший его в группу, — чтобы супер выбрал получателей. */
async function rememberChat(db, chat, staffIds) {
  if (!chat || staffIds.has(String(chat.id))) return;
  const title = chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || '';
  await db.doc(`${BASE}/settings/telegram`).set({ shale: { seenChats: { [String(chat.id)]: {
    title: String(title).slice(0, 80), type: chat.type || '', at: new Date().toISOString() } } } }, { merge: true }).catch(() => {});
}
/** Ключ API для бота шале на сайте: тот же токен бота, отдельный секрет не нужен. */
const apiKey = () => {
  const t = String(process.env.SHALE_BOT_TOKEN || '').trim();
  return t ? crypto.createHash('sha256').update('shale-api:' + t).digest('hex').slice(0, 48) : '';
};
const sameKey = (a, b) => {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};
/** Бронь для бота: без лишних полей (паспорта, оплаты по видам не отдаём). */
const briefOf = (g, now = Date.now()) => g && ({
  code: g.bookingCode || '', state: chalet.bookingState(g, now), chaletId: g.roomId, house: g.roomNumber || '',
  checkIn: chalet.tashkentDay(g.checkInDate), checkOut: chalet.tashkentDay(g.checkOutDate), nights: g.days || 0,
  guests: g.guestsCount || 1, total: Number(g.totalPrice) || 0, prepay: Number(g.prepayPlanned) || 0,
  paid: paidOf(g), deposit: Number(g.depositPlanned) || 0, holdUntil: g.holdUntil || null,
  name: String(g.fullName || '').split(/\s+/)[0] || '', cancelRequested: !!g.cancelRequestedAt,
  rescheduleRequest: g.rescheduleRequest ? { checkIn: g.rescheduleRequest.checkIn, checkOut: g.rescheduleRequest.checkOut, chaletId: g.rescheduleRequest.chaletId } : null,
});

/** Внесено по брони: amountPaid или сумма оплат по видам (что больше). */
function paidOf(g) {
  return Math.max(Number(g?.amountPaid) || 0, (Number(g?.paidCash) || 0) + (Number(g?.paidCard) || 0) + (Number(g?.paidQR) || 0));
}

/**
 * Отмена гостем (бот): только своя бронь (чат привязан), только пока не заселились, только БЕЗ предоплаты.
 * Запись не удаляется — status 'cancelled', cancelReason 'guest'; из замка дома выходит, даты свободны,
 * в программе бронь пропадает из списка. Персоналу — уведомление.
 * С предоплатой (владелец 05.12.2026) — только администратор: бронь остаётся, cancelRequestedAt,
 * персоналу просьба; отменяют в программе «Отменить бронь» (гостю сообщит chaletBookingWatch).
 */
async function cancelByGuest(db, code, chatId) {
  const g = await findByCode(db, code);
  if (!g) return { ok: false, error: 'not_found' };
  if (String(g.guestChatId || '') !== String(chatId)) return { ok: false, error: 'not_yours' };
  const r = await db.runTransaction(async (tx) => {
    const s = await tx.get(g._ref);
    const x = s.data() || {};
    if (!s.exists || x.status !== 'booking') return { error: x.status === 'cancelled' ? 'already_cancelled' : 'not_cancellable' };
    if (paidOf(x) > 0) {
      if (x.cancelRequestedAt) return { error: 'needs_admin', again: true, g: x };
      tx.update(g._ref, { cancelRequestedAt: new Date().toISOString(), updatedAt: Timestamp.now() });
      return { error: 'needs_admin', g: { ...x, cancelRequestedAt: new Date().toISOString() } };
    }
    const lk = await tx.get(lockRef(db, x.roomId));
    tx.update(g._ref, { status: 'cancelled', cancelReason: 'guest', cancelledAt: new Date().toISOString(), cancelledBy: 'guest_bot', updatedAt: Timestamp.now() });
    if (lk.exists) {
      const stays = { ...(lk.data().stays || {}) };
      delete stays[s.id];
      tx.set(lk.ref, { rev: (lk.data().rev || 0) + 1, stays, updatedAt: new Date().toISOString(), by: 'bot' });
    }
    return { g: { ...x, status: 'cancelled', cancelReason: 'guest' } };
  });
  if (r.error === 'needs_admin') {
    if (!r.again) {
      await sendShale(db, [
        '🙋 <b>Гость просит отменить бронь с предоплатой</b>',
        bookingCard(r.g, { staff: true }),
        `💸 Внесено <b>${money(paidOf(r.g))} сум</b>. Сам гость отменить не может.`,
        'Согласны — откройте бронь в программе и нажмите «Отменить бронь» (гостю придёт сообщение), возврат — отдельно. Не согласны — свяжитесь с гостем.',
      ].join('\n'), checkButton(r.g.bookingCode), 'bookingCancelled');
    }
    return { ok: false, error: 'needs_admin', paid: paidOf(r.g), booking: briefOf(r.g) };
  }
  if (r.error) return { ok: false, error: r.error };
  await sendShale(db, ['🚫 <b>Гость отменил бронь через бот</b>', bookingCard(r.g, { staff: true })].join('\n'), null, 'bookingCancelled');
  return { ok: true, booking: briefOf(r.g) };
}

/** Кнопки под сообщением персоналу от бота сайта шале: ряды { text, callback_data ≤64 байт | url https }. */
const cleanButtons = (rows) => {
  if (!Array.isArray(rows)) return null;
  const out = rows.slice(0, 6).map(row => (Array.isArray(row) ? row : []).slice(0, 4).map(b => {
    const text = String(b?.text || '').slice(0, 64);
    if (!text) return null;
    if (b.url && /^https:\/\/[^\s]{3,500}$/.test(String(b.url))) return { text, url: String(b.url) };
    const cd = String(b?.callback_data || '');
    if (cd && Buffer.byteLength(cd) <= 64) return { text, callback_data: cd };
    return null;
  }).filter(Boolean)).filter(r => r.length);
  return out.length ? { inline_keyboard: out } : null;
};

/**
 * Отмена администратором из бота (кнопка под чеком) — как «Отменить бронь» в программе:
 * status 'cancelled', cancelReason 'rejected', замок освобождается, гостю пишет chaletBookingWatch.
 */
async function cancelByStaff(db, code, staffName, reason) {
  const g = await findByCode(db, code);
  if (!g) return { ok: false, error: 'not_found' };
  const nowIso = new Date().toISOString();
  const r = await db.runTransaction(async (tx) => {
    const s = await tx.get(g._ref);
    const x = s.data() || {};
    if (!s.exists || x.status !== 'booking') return { error: x.status === 'cancelled' ? 'already_cancelled' : 'not_cancellable' };
    const lk = await tx.get(lockRef(db, x.roomId));
    tx.update(g._ref, { status: 'cancelled', cancelReason: 'rejected', cancelledAt: nowIso,
      cancelledBy: 'bot:' + (staffName || 'персонал'), ...(reason ? { cancelNote: reason } : {}), updatedAt: Timestamp.now() });
    if (lk.exists) {
      const stays = { ...(lk.data().stays || {}) };
      delete stays[s.id];
      tx.set(lk.ref, { rev: (lk.data().rev || 0) + 1, stays, updatedAt: nowIso, by: 'bot' });
    }
    return { g: x };
  });
  if (r.error) return { ok: false, error: r.error };
  // Журнал действий — в том же виде, что пишет программа (utils/auditLog.js)
  await db.collection(`${BASE}/auditLog`).add({
    action: 'booking_reject',
    details: { guestId: g.id, guestName: r.g.fullName || '', bookingCode: code, via: 'shale_bot', reason: reason || '' },
    userId: 'shalebot', userName: `${staffName || 'персонал'} (бот шале)`, userRole: 'bot', hostelId: chalet.HOSTEL_ID,
    timestamp: nowIso,
  }).catch(() => {});
  return { ok: true, paid: paidOf(r.g) };
}

/**
 * «Оплата пришла — подтвердить» из бота (владелец 05.12.2026: «пусть записывает на открытую смену»).
 * Как «Подтвердить оплатой» в программе: бронь confirmedAt, запись в кассу — ПЕРЕВОДОМ (чек от гостя) на
 * кассира открытой смены шале (settings/shiftLocks.hostel3 → shifts/{id} без endTime): staffId кассира и
 * время сейчас — в его отчёт смены попадает как обычная оплата. Нет открытой смены — no_open_shift.
 * amount не задан — prepayPlanned. Снятую за неуплату бронь можно вернуть, если даты свободны.
 */
async function confirmPaymentByStaff(db, code, staffName, amountIn) {
  const g = await findByCode(db, code);
  if (!g) return { ok: false, error: 'not_found' };
  const nowIso = new Date().toISOString();
  const payRef = db.collection(`${BASE}/payments`).doc();
  const by = 'bot:' + (staffName || 'персонал');
  const r = await db.runTransaction(async (tx) => {
    const s = await tx.get(g._ref);
    const x = s.data() || {};
    if (!s.exists) return { error: 'not_found' };
    const revive = x.status === 'cancelled' && x.cancelReason === 'unpaid';
    if (x.status === 'booking' && x.confirmedAt) return { error: 'already_confirmed' };
    if (x.status !== 'booking' && !revive) return { error: 'not_confirmable' };
    const locks = await tx.get(db.doc(`${BASE}/settings/shiftLocks`));
    const sl = (locks.exists && locks.data()[chalet.HOSTEL_ID]) || null;
    const shift = sl?.shiftId ? await tx.get(db.doc(`${BASE}/shifts/${sl.shiftId}`)) : null;
    if (!shift?.exists || shift.data().endTime) return { error: 'no_open_shift' };
    const sh = shift.data();
    const cashierId = sh.staffId || sl.staffId || sh.staffLogin;
    if (!cashierId) return { error: 'no_open_shift' };
    const lk = await tx.get(lockRef(db, x.roomId));
    const stays = await chaletStays(db, tx);
    const nights = chalet.nightsOf(chalet.tashkentDay(x.checkInDate), chalet.tashkentDay(x.checkOutDate));
    if (revive && chalet.conflictOf(stays, x.roomId, nights, Date.now(), [s.id])) return { error: 'busy' };
    const amount = Math.round(Number(amountIn) > 0 ? Number(amountIn) : (Number(x.prepayPlanned) || 0));
    if (!(amount > 0) || amount > 1e9) return { error: 'bad_amount' };
    tx.set(payRef, {
      guestId: s.id, staffId: cashierId, guestName: x.fullName || '', roomId: x.roomId, roomNumber: x.roomNumber || '',
      amount, cash: 0, card: 0, qr: 0, transfer: amount, balance: 0, date: nowIso,
      type: 'income', category: 'accommodation', comment: `${x.fullName || ''} · предоплата по чеку (бот шале)`,
      purpose: 'booking', days: x.days || nights.length, untilDate: x.checkOutDate, hostelId: chalet.HOSTEL_ID,
      admin: by, method: 'transfer', via: 'shale_bot', confirmedBy: staffName || '',
    });
    tx.update(g._ref, {
      status: 'booking', confirmedAt: nowIso, confirmedBy: by,
      holdUntil: FieldValue.delete(), cancelReason: FieldValue.delete(), cancelledAt: FieldValue.delete(),
      paidTransfer: (Number(x.paidTransfer) || 0) + amount, amountPaid: (Number(x.amountPaid) || 0) + amount,
      updatedAt: Timestamp.now(),
    });
    const rest = { ...lockStays(stays, x.roomId, Date.now()) };
    tx.set(lockRef(db, x.roomId), { rev: ((lk.exists && lk.data().rev) || 0) + 1, updatedAt: nowIso, by: 'bot',
      stays: { ...rest, [s.id]: { in: nights[0], out: chalet.tashkentDay(x.checkOutDate) } } });
    return { g: { ...x, status: 'booking', confirmedAt: nowIso, amountPaid: (Number(x.amountPaid) || 0) + amount },
      amount, cashier: sh.staffName || sl.staffName || '' };
  });
  if (r.error) return { ok: false, error: r.error };
  await db.collection(`${BASE}/auditLog`).add({
    action: 'booking_accept',
    details: { guestId: g.id, guestName: r.g.fullName || '', bookingCode: code, amount: r.amount, paymentIds: [payRef.id],
      method: 'transfer', shiftCashier: r.cashier, via: 'shale_bot', chalet: true },
    userId: 'shalebot', userName: `${staffName || 'персонал'} (бот шале)`, userRole: 'bot', hostelId: chalet.HOSTEL_ID,
    timestamp: nowIso,
  }).catch(() => {});
  await sendShale(db, [
    '✅ <b>Предоплата подтверждена через бот</b>',
    bookingCard(r.g, { staff: true }),
    `💳 Перевод <b>${money(r.amount)} сум</b> записан на смену: ${esc(r.cashier || '—')} · подтвердил: ${esc(staffName || '—')}`,
  ].join('\n'), checkButton(code), 'bookingAccepted');
  return { ok: true, amount: r.amount, cashier: r.cashier, booking: briefOf(r.g) };
}

/** Гость переносит бронь сам не позже чем за столько дней до заезда; ближе — только администратор. */
const MOVE_MIN_DAYS = 7;
const dayDiff = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 864e5);

/**
 * Перенос гостем (бот), владелец 05.12.2026: до заезда ≥ 7 дней — сам (новые даты/дом свободны, цена
 * пересчитывается, внесённое сохраняется); ближе — просьба rescheduleRequest, персоналу сообщение,
 * переносит администратор в программе (кнопка «Перенести»). d: { code, checkIn, checkOut, chaletId? }.
 */
async function rescheduleByGuest(db, d, chatId) {
  const code = (CODE_RE.exec(String(d.code || '').toUpperCase()) || [''])[0];
  const g = code ? await findByCode(db, code) : null;
  if (!g) return { ok: false, error: 'not_found' };
  if (String(g.guestChatId || '') !== String(chatId)) return { ok: false, error: 'not_yours' };
  const cfg = await readConfig(db);
  const today = todayTashkent();
  const chaletId = String(d.chaletId || g.roomId || '');
  const q = chalet.quoteChalet(cfg, { chaletId, checkIn: String(d.checkIn || ''), checkOut: String(d.checkOut || ''),
    guests: g.guestsCount || 1, extras: Array.isArray(g.extras) ? g.extras : [] }, today);
  if (!q.ok) return { ok: false, error: q.error };
  const ch = cfg.chalets[chaletId];
  const nowIso = new Date().toISOString();
  const r = await db.runTransaction(async (tx) => {
    const s = await tx.get(g._ref);
    const x = s.data() || {};
    if (!s.exists || x.status !== 'booking') return { error: 'not_reschedulable' };
    const lk = await tx.get(lockRef(db, chaletId));
    const oldLk = x.roomId && x.roomId !== chaletId ? await tx.get(lockRef(db, x.roomId)) : null;
    const stays = await chaletStays(db, tx);
    if (chalet.conflictOf(stays, chaletId, q.nightDates, Date.now(), [s.id])) return { error: 'busy' };
    const before = dayDiff(chalet.tashkentDay(x.checkInDate), today);
    if (before < MOVE_MIN_DAYS) {
      const req = { checkIn: d.checkIn, checkOut: d.checkOut, chaletId, at: nowIso };
      const same = x.rescheduleRequest && x.rescheduleRequest.checkIn === req.checkIn
        && x.rescheduleRequest.checkOut === req.checkOut && x.rescheduleRequest.chaletId === chaletId;
      if (!same) tx.update(g._ref, { rescheduleRequest: req, updatedAt: Timestamp.now() });
      return { error: 'needs_admin', again: same, g: { ...x, rescheduleRequest: req }, daysBefore: before };
    }
    const paid = paidOf(x);
    tx.update(g._ref, {
      roomId: ch.id, roomNumber: ch.name,
      checkInDate: chalet.stayIso(d.checkIn, parseInt(cfg.checkInHour) || 15),
      checkOutDate: chalet.stayIso(d.checkOut, parseInt(cfg.checkOutHour) || 12),
      days: q.nights, totalPrice: q.total, pricePerNight: Math.round(q.total / q.nights), priceLines: q.lines,
      prepayPlanned: paid > 0 ? (Number(x.prepayPlanned) || q.prepay) : q.prepay,
      movedAt: nowIso, movedBy: 'guest_bot',
      movedFrom: { roomNumber: x.roomNumber || '', checkInDate: x.checkInDate || '', checkOutDate: x.checkOutDate || '' },
      rescheduleRequest: FieldValue.delete(), updatedAt: Timestamp.now(),
    });
    const rest = { ...lockStays(stays, chaletId, Date.now()) };
    delete rest[s.id];
    tx.set(lockRef(db, chaletId), { rev: ((lk.exists && lk.data().rev) || 0) + 1, updatedAt: nowIso, by: 'bot',
      stays: { ...rest, [s.id]: { in: q.nightDates[0], out: d.checkOut } } });
    if (oldLk?.exists) {
      const o = { ...(oldLk.data().stays || {}) };
      delete o[s.id];
      tx.set(oldLk.ref, { rev: (oldLk.data().rev || 0) + 1, stays: o, updatedAt: nowIso, by: 'bot' });
    }
    return { g: x, oldTotal: Number(x.totalPrice) || 0 };
  });
  if (r.error === 'needs_admin') {
    if (!r.again) {
      await sendShale(db, [
        '🔁 <b>Гость просит перенести бронь</b>',
        bookingCard(r.g, { staff: true }),
        `➡️ Хочет: <b>${esc(ch.name)} · ${dm(d.checkIn)} → ${dm(d.checkOut)}</b> (${q.nights} ноч., ${money(q.total)} сум) — даты свободны.`,
        `До заезда ${r.daysBefore} дн. (меньше ${MOVE_MIN_DAYS}) — сам перенести не может.`,
        'Согласны — откройте бронь в программе: «Подставить» → «Перенести». Не согласны — свяжитесь с гостем.',
      ].join('\n'), checkButton(code), 'reschedule');
    }
    return { ok: false, error: 'needs_admin', minDays: MOVE_MIN_DAYS, daysBefore: r.daysBefore, booking: briefOf(r.g) };
  }
  if (r.error) return { ok: false, error: r.error };
  const after = (await g._ref.get()).data();
  await sendShale(db, [
    '🔁 <b>Гость перенёс бронь через бот</b>',
    `было: ${esc(r.g.roomNumber || '')} · ${dmy(r.g.checkInDate)} → ${dmy(r.g.checkOutDate)} · ${money(r.oldTotal)} сум`,
    bookingCard({ ...after, id: g.id }, { staff: true }),
  ].join('\n'), checkButton(code), 'reschedule');
  return { ok: true, booking: briefOf(after), oldTotal: r.oldTotal, total: q.total, diff: q.total - r.oldTotal };
}

const webhookSecret = () => {
  const t = String(process.env.SHALE_BOT_TOKEN || '').trim();
  return t ? crypto.createHash('sha256').update('shale-webhook:' + t).digest('hex').slice(0, 48) : '';
};

const SOURCE_TITLE = { shaleuz: 'Бронь с сайта шале', shalebot: 'Бронь через бот шале' };
/**
 * Создать бронь дома (сайт и бот шале). d — как в createChaletBooking; opts.source 'shaleuz' | 'shalebot',
 * opts.guestChatId — чат гостя в боте (ему сообщим о подтверждении / снятии).
 * → { ok:true, code, total, nights, deposit, prepay, holdUntil, checkUrl } | { ok:false, error }
 */
async function placeBooking(db, d, { source = 'shaleuz', guestChatId = '' } = {}) {
  const fullName = String(d.fullName || '').trim().slice(0, 120);
  const phone = chalet.normPhone(d.phone);
  if (!fullName || !phone) return { ok: false, error: 'bad_request' };
  const cfg = await readConfig(db);
  if (cfg.active === false) return { ok: false, error: 'closed' };
  const q = chalet.quoteChalet(cfg, {
    chaletId: String(d.chaletId || ''), checkIn: String(d.checkIn || ''), checkOut: String(d.checkOut || ''),
    guests: d.guests, extras: d.extras, promo: d.promo === 'offer' ? 'offer' : undefined,
  }, todayTashkent());
  if (!q.ok) return q;

  const ch = cfg.chalets[d.chaletId];
  const code = chalet.bookingCode();
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const holdUntil = chalet.holdUntilFrom(cfg, nowMs);
  const ref = db.collection(`${BASE}/guests`).doc();
  const doc = {
    fullName, phone, status: 'booking', source, createdBy: source, createdAt: now, updatedAt: Timestamp.now(),
    hostelId: chalet.HOSTEL_ID, roomId: ch.id, roomNumber: ch.name, bedId: '1', kind: 'chalet',
    guestsCount: Math.floor(Number(d.guests)), bookingCode: code, holdUntil,
    checkInDate: chalet.stayIso(d.checkIn, parseInt(cfg.checkInHour) || 15),
    checkOutDate: chalet.stayIso(d.checkOut, parseInt(cfg.checkOutHour) || 12),
    days: q.nights, totalPrice: q.total, pricePerNight: Math.round(q.total / q.nights),
    priceLines: q.lines, extras: q.extras, promo: d.promo === 'offer' ? 'offer' : null,
    depositPlanned: q.deposit, prepayPlanned: q.prepay,
    paidCash: 0, paidCard: 0, paidQR: 0, amountPaid: 0,
    comment: String(d.comment || '').slice(0, 500), lang: ['ru', 'uz', 'en'].includes(d.lang) ? d.lang : 'ru',
    ...(/^\d+$/.test(String(guestChatId)) ? { guestChatId: String(guestChatId) } : {}),
  };
  // Замок дома + все записи шале в одной транзакции: две брони одного дома не пройдут обе
  const busy = await db.runTransaction(async (tx) => {
    const lk = await tx.get(lockRef(db, ch.id));
    const stays = await chaletStays(db, tx);
    if (chalet.conflictOf(stays, ch.id, q.nightDates, Date.now())) return true;
    tx.set(ref, doc);
    tx.set(lockRef(db, ch.id), {
      rev: ((lk.exists && lk.data().rev) || 0) + 1, updatedAt: now, by: source === 'shalebot' ? 'bot' : 'site',
      stays: { ...lockStays(stays, ch.id, Date.now()), [ref.id]: { in: q.nightDates[0], out: d.checkOut } },
    });
    return false;
  });
  if (busy) return { ok: false, error: 'busy' };

  const tgs = await db.doc(`${BASE}/settings/telegram`).get();
  const botName = (tgs.exists && tgs.data().shale?.botUsername) || '';
  const extrasTxt = q.extras.map(id => cfg.extras[id]?.name).filter(Boolean).join(', ');
  await sendShale(db, [
    `🏔 <b>${SOURCE_TITLE[source] || 'Бронь шале'}</b>`,
    `🏠 ${esc(ch.name)} · ${dm(d.checkIn)} → ${dm(d.checkOut)} (${q.nights} ноч.)`,
    `👤 ${esc(fullName)} · ${esc(phone)} · гостей ${doc.guestsCount}`,
    `💰 <b>${money(q.total)} сум</b> · предоплата: ${money(q.prepay)} · залог ${money(q.deposit)}`,
    extrasTxt ? `➕ ${esc(extrasTxt)}` : '',
    doc.comment ? `💬 ${esc(doc.comment)}` : '',
    `⏳ Даты держим до <b>${hm(holdUntil)}</b> — позвонить, принять предоплату и подтвердить в программе, иначе бронь снимется сама`,
    `🔖 ${code}`,
  ].filter(Boolean).join('\n'), checkButton(code), 'newBooking');

  return {
    ok: true, code, total: q.total, nights: q.nights, deposit: q.deposit, prepay: q.prepay, holdUntil,
    checkUrl: botName ? `https://t.me/${botName}?start=${code}` : null,
    payUrl: click.payUrlOf(click.clickConfig(), code, q.prepay, d.returnUrl),
  };
}

// ── Онлайн-оплата Click (functions/click.js — протокол) ─────────────────────
const CLICK_HOLD_MS = 30 * 60 * 1000; // на время оплаты бронь держим ещё 30 мин
const clickTxRef = (db, id) => db.doc(`${BASE}/clickTransactions/${id}`);

/**
 * Prepare (action=0): бронь есть, ждёт оплаты, срок не прошёл, сумма = prepayPlanned.
 * Транзакция clickTransactions/{click_trans_id} — повтор того же Prepare отдаёт тот же merchant_prepare_id.
 * → ответ Click (reply).
 */
async function clickPrepare(db, p, cfg = click.clickConfig(), now = Date.now()) {
  const E = click.ERR;
  let err = click.precheck(p, cfg);
  if (!err && String(p.action) !== '0') err = E.ACTION;
  if (err) return click.reply(p, err);
  const code = String(p.merchant_trans_id).toUpperCase();
  const g = click.CODE_RE.test(code) ? await findByCode(db, code) : null;
  if (!g) return click.reply(p, E.NOT_FOUND);
  const amount = click.amountSum(p.amount);
  const r = await db.runTransaction(async (tx) => {
    const tref = clickTxRef(db, String(p.click_trans_id));
    const [ts, s, seq] = [await tx.get(tref), await tx.get(g._ref), await tx.get(db.doc(`${BASE}/settings/clickSeq`))];
    if (ts.exists) {
      const t = ts.data();
      if (t.code !== code) return { error: E.BAD_REQUEST };
      if (t.status === 'completed') return { error: E.ALREADY_PAID };
      if (t.status === 'cancelled') return { error: E.CANCELLED };
      return { error: E.OK, prepareId: t.prepareId };
    }
    const x = s.data() || {};
    if (!s.exists || x.deleted === true || x.hostelId !== chalet.HOSTEL_ID) return { error: E.NOT_FOUND };
    if (x.status === 'booking' && x.confirmedAt) return { error: E.ALREADY_PAID };
    if (x.status !== 'booking' || chalet.holdExpired(x, now)) return { error: E.NOT_FOUND };
    if (amount !== Math.round(Number(x.prepayPlanned) || 0)) return { error: E.AMOUNT };
    const prepareId = ((seq.exists && Number(seq.data().n)) || 0) + 1;
    const nowIso = new Date(now).toISOString();
    tx.set(db.doc(`${BASE}/settings/clickSeq`), { n: prepareId }, { merge: true });
    tx.set(tref, {
      code, guestId: s.id, amount, prepareId, status: 'prepared', clickPaydocId: String(p.click_paydoc_id || ''),
      serviceId: String(p.service_id), preparedAt: nowIso,
    });
    const hold = Math.max(Date.parse(x.holdUntil || 0) || 0, now + CLICK_HOLD_MS);
    if (x.holdUntil) tx.update(g._ref, { holdUntil: new Date(hold).toISOString(), clickPendingAt: nowIso, updatedAt: Timestamp.now() });
    return { error: E.OK, prepareId };
  });
  return click.reply(p, r.error, r.error === E.OK ? { merchant_prepare_id: r.prepareId } : {});
}

/**
 * Complete (action=1): деньги списаны — записать оплату как «подтвердить оплатой» (перевод с пометкой
 * «онлайн Click», на кассира открытой смены шале; нет смены — staffId 'click'), бронь confirmedAt.
 * Повтор того же Complete — тот же ответ. Click сообщил ошибку (error<0) — аннулируем, -9.
 * Услугу дать нельзя (бронь отменили, даты заняли) — -9: Click сам вернёт деньги; персоналу — тревога.
 * → { res: ответ Click, done?: { g, amount, cashier, paymentId }, failed?: { code, why } }
 */
async function clickComplete(db, p, cfg = click.clickConfig(), now = Date.now()) {
  const E = click.ERR;
  let err = click.precheck(p, cfg);
  if (!err && String(p.action) !== '1') err = E.ACTION;
  if (err) return { res: click.reply(p, err) };
  const code = String(p.merchant_trans_id).toUpperCase();
  const tref = clickTxRef(db, String(p.click_trans_id));
  const payRef = db.collection(`${BASE}/payments`).doc();
  const nowIso = new Date(now).toISOString();
  const clickErr = Number(p.error) || 0;
  const r = await db.runTransaction(async (tx) => {
    const ts = await tx.get(tref);
    if (!ts.exists) return { error: E.TRANS_NOT_FOUND };
    const t = ts.data();
    if (t.code !== code || String(t.prepareId) !== String(p.merchant_prepare_id)) return { error: E.TRANS_NOT_FOUND };
    if (t.status === 'completed') return { error: E.OK, confirmId: t.confirmId, repeat: true };
    if (t.status === 'cancelled') return { error: E.CANCELLED };
    if (click.amountSum(p.amount) !== t.amount) return { error: E.AMOUNT };
    const gref = db.doc(`${BASE}/guests/${t.guestId}`);
    const s = await tx.get(gref);
    const x = s.data() || {};
    const cancel = (why) => { tx.update(tref, { status: 'cancelled', cancelledAt: nowIso, cancelWhy: why, clickError: clickErr }); return { error: E.CANCELLED, why }; };
    if (clickErr < 0) return cancel('click_error');
    if (!s.exists || x.deleted === true) return cancel('booking_gone');
    if (x.status === 'booking' && x.confirmedAt) {
      tx.update(tref, { status: 'cancelled', cancelledAt: nowIso, cancelWhy: 'already_paid' });
      return { error: E.ALREADY_PAID, why: 'already_paid' };
    }
    const revive = x.status === 'cancelled' && x.cancelReason === 'unpaid';
    if (x.status !== 'booking' && !revive) return cancel('booking_cancelled');
    const locks = await tx.get(db.doc(`${BASE}/settings/shiftLocks`));
    const sl = (locks.exists && locks.data()[chalet.HOSTEL_ID]) || null;
    const shift = sl?.shiftId ? await tx.get(db.doc(`${BASE}/shifts/${sl.shiftId}`)) : null;
    const sh = shift?.exists && !shift.data().endTime ? shift.data() : null;
    const lk = await tx.get(lockRef(db, x.roomId));
    const stays = await chaletStays(db, tx);
    const nights = chalet.nightsOf(chalet.tashkentDay(x.checkInDate), chalet.tashkentDay(x.checkOutDate));
    if (revive && chalet.conflictOf(stays, x.roomId, nights, now, [s.id])) return cancel('dates_taken');
    const seq = await tx.get(db.doc(`${BASE}/settings/clickSeq`));
    const confirmId = ((seq.exists && Number(seq.data().c)) || 0) + 1;
    const amount = t.amount;
    const cashierId = (sh && (sh.staffId || sl.staffId || sh.staffLogin)) || 'click';
    tx.set(payRef, {
      guestId: s.id, staffId: cashierId, guestName: x.fullName || '', roomId: x.roomId, roomNumber: x.roomNumber || '',
      amount, cash: 0, card: 0, qr: 0, transfer: amount, balance: 0, date: nowIso,
      type: 'income', category: 'accommodation', comment: `${x.fullName || ''} · предоплата онлайн Click`,
      purpose: 'booking', days: x.days || nights.length, untilDate: x.checkOutDate, hostelId: chalet.HOSTEL_ID,
      admin: 'click', method: 'click', via: 'click', clickTransId: String(p.click_trans_id), clickPaydocId: t.clickPaydocId || '',
    });
    tx.update(gref, {
      status: 'booking', confirmedAt: nowIso, confirmedBy: 'click',
      holdUntil: FieldValue.delete(), cancelReason: FieldValue.delete(), cancelledAt: FieldValue.delete(), clickPendingAt: FieldValue.delete(),
      paidTransfer: (Number(x.paidTransfer) || 0) + amount, amountPaid: (Number(x.amountPaid) || 0) + amount,
      updatedAt: Timestamp.now(),
    });
    tx.set(db.doc(`${BASE}/settings/clickSeq`), { c: confirmId }, { merge: true });
    tx.update(tref, { status: 'completed', confirmId, completedAt: nowIso, paymentId: payRef.id });
    tx.set(lockRef(db, x.roomId), { rev: ((lk.exists && lk.data().rev) || 0) + 1, updatedAt: nowIso, by: 'click',
      stays: { ...lockStays(stays, x.roomId, now), [s.id]: { in: nights[0], out: chalet.tashkentDay(x.checkOutDate) } } });
    return { error: E.OK, confirmId,
      done: { g: { ...x, status: 'booking', confirmedAt: nowIso, amountPaid: (Number(x.amountPaid) || 0) + amount }, amount,
        cashier: (sh && (sh.staffName || sl.staffName)) || '', paymentId: payRef.id, guestId: s.id } };
  });
  const res = click.reply(p, r.error, r.error === E.OK ? { merchant_confirm_id: r.confirmId } : {});
  return { res, done: r.repeat ? null : r.done || null, failed: r.why && r.why !== 'click_error' ? { code, why: r.why } : null };
}

/** Состояние оплаты для сайта (?paid=SH-…): без персональных данных. */
async function payStatusOf(db, codeIn) {
  const code = String(codeIn || '').trim().toUpperCase();
  if (!click.CODE_RE.test(code)) return { ok: false };
  const g = await findByCode(db, code);
  if (!g) return { ok: false };
  const confirmed = g.status === 'booking' ? !!g.confirmedAt : g.status === 'active' || g.status === 'checked_out';
  return { ok: true, paid: paidOf(g) > 0, confirmed };
}

const WHY_TEXT = {
  already_paid: 'бронь уже была оплачена — Click вернёт деньги гостю',
  booking_gone: 'брони нет — Click вернёт деньги гостю',
  booking_cancelled: 'бронь отменена — Click вернёт деньги гостю',
  dates_taken: 'даты уже заняты — Click вернёт деньги гостю',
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

  out.createChaletBooking = functions.runWith({ secrets: PAY_SECRETS }).https.onRequest(async (req, res) => {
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
      const r = await placeBooking(fdb(), req.body || {}, { source: 'shaleuz' });
      if (!r.ok) { res.status(r.error === 'busy' || r.error === 'closed' ? 409 : 400).json(r); return; }
      res.json(r);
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
  out.chaletHoldSweep = functions.region(FN_REGION).runWith({ secrets: SHALE_SECRETS, timeoutSeconds: 120 })
    .pubsub.schedule('every 10 minutes').timeZone('Asia/Tashkent')
    .onRun(async () => {
      const db = fdb();
      try { await ensureWebhook(db); } catch (e) { console.error('[shaleBot] webhook', e.message); }
      await sweepHolds(db);
      return null;
    });

  /** Гостю — сообщение, когда бронь подтвердили (confirmedAt появился), если он писал боту. */
  out.chaletBookingWatch = functions.region(FN_REGION).runWith({ secrets: SHALE_SECRETS })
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
      // Перенёс администратор в программе (свой перенос гость видит в ответе бота)
      if (b.status === 'booking' && b.movedAt && a.movedAt !== b.movedAt && b.movedBy !== 'guest_bot') {
        await tg('sendMessage', { chat_id: b.guestChatId, parse_mode: 'HTML',
          text: `🔁 <b>Бронь перенесена</b>\n\n${bookingCard(b)}`, reply_markup: checkButton(b.bookingCode) });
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

  /**
   * API для бота шале на сайте (сторона сайта шале ведёт разговор, Hostella — брони и персонал).
   * POST { action, ... }, заголовок X-Shale-Key. Действия: whoami, availability, quote, book, myBookings,
   * status, link, cancel, notifyStaff. Подробно — docs/SHALE.md.
   */
  out.shaleBotApi = functions.runWith({ secrets: PAY_SECRETS }).https.onRequest(async (req, res) => {
    if (req.method !== 'POST') { res.status(405).json({ ok: false, error: 'bad_request' }); return; }
    if (!sameKey(req.get('X-Shale-Key'), apiKey())) { res.status(401).json({ ok: false, error: 'unauthorized' }); return; }
    const d = req.body || {};
    const chatId = String(d.chatId ?? '').trim();
    const okChat = /^-?\d{1,20}$/.test(chatId);
    try {
      const db = fdb();
      // Счётчик частоты и чтения делаются параллельно (раньше — по очереди, 4–6 переходов через океан).
      // Получатели бота (settings/telegram) нужны только действиям персонала — читаются по требованию, из кэша.
      const action = String(d.action || '');
      const limP = rateLimit('shapi_' + (okChat ? chatId : 'x'), 120, 10 * 60 * 1000);
      const shP = ['whoami', 'link', 'staffCancel', 'confirmPayment'].includes(action) ? readShaleTg(db) : null;
      const cfgP = ['availability', 'quote'].includes(action) ? readConfigCached(db) : null;
      const staysP = action === 'availability' ? chaletStays(db) : null;
      [shP, cfgP, staysP].forEach(x => x && x.catch(() => {})); // ошибку покажет await ниже, без «unhandled»
      const lim = await limP;
      if (!lim.allowed) { res.status(429).json({ ok: false, error: 'rate_limited' }); return; }
      const sh = shP ? await shP : {};
      const code = (CODE_RE.exec(String(d.code || '').toUpperCase()) || [''])[0];
      switch (action) {
        case 'whoami':
          if (!okChat) break;
          res.json({ ok: true, staff: staffIdsOf(sh).has(chatId) }); return;
        case 'availability': {
          const cfg = await cfgP;
          const today = todayTashkent();
          const okDay = (x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x || ''));
          const from = okDay(d.from) ? String(d.from) : today;
          const to = okDay(d.to) ? String(d.to) : new Date(Date.parse(`${today}T00:00:00Z`) + 180 * 864e5).toISOString().slice(0, 10);
          const busy = chalet.busyNights(await staysP, from, to, Date.now());
          const chalets = Object.values(cfg.chalets).filter(c => c.active).map(c => ({
            id: c.id, name: c.name, capacity: c.capacity, maxGuests: c.capacity, price: c.price, weekendPrice: c.weekendPrice,
            minNights: 1, minNightsWeekend: parseInt(cfg.minNightsWeekend) || 1 }));
          const hh = (h) => `${String(parseInt(h) || 0).padStart(2, '0')}:00`;
          for (const c of chalets) busy[c.id] = busy[c.id] || [];
          res.json({ ok: true, active: cfg.active !== false, today, chalets, busy, extras: cfg.extras,
            checkInHour: cfg.checkInHour, checkOutHour: cfg.checkOutHour, holdHours: Number(cfg.holdHours) || 5,
            depositAmount: parseInt(cfg.depositAmount) || 0, prepayShare: Number(cfg.prepayShare) || 0.3,
            prepayPercent: Math.round((Number(cfg.prepayShare) || 0.3) * 100),
            checkInTime: hh(cfg.checkInHour || 15), checkOutTime: hh(cfg.checkOutHour || 12),
            rules: { longStayDiscount: { fromNights: 5, percent: 10 }, weekendNights: ['fri', 'sat'], holdHours: Number(cfg.holdHours) || 5 },
            minNightsWeekend: parseInt(cfg.minNightsWeekend) || 1, maxNights: parseInt(cfg.maxNights) || 21, currency: 'UZS' });
          return;
        }
        case 'quote': {
          const cfg = await cfgP;
          res.json(chalet.quoteChalet(cfg, { chaletId: String(d.chaletId || ''), checkIn: String(d.checkIn || ''),
            checkOut: String(d.checkOut || ''), guests: d.guests, extras: d.extras }, todayTashkent()));
          return;
        }
        case 'book': {
          if (!okChat) break;
          const bl = await rateLimit('shapi_book_' + chatId, 5, 60 * 60 * 1000);
          if (!bl.allowed) { res.status(429).json({ ok: false, error: 'rate_limited' }); return; }
          res.json(await placeBooking(db, { ...d, promo: undefined }, { source: 'shalebot', guestChatId: chatId }));
          return;
        }
        case 'myBookings': {
          if (!okChat) break;
          const snap = await db.collection(`${BASE}/guests`).where('guestChatId', '==', chatId).limit(30).get();
          const today = todayTashkent();
          const list = snap.docs.map(x => ({ ...x.data(), id: x.id }))
            .filter(g => g.hostelId === chalet.HOSTEL_ID && !g.chaletCompanion && g.bookingCode && chalet.tashkentDay(g.checkOutDate) >= today)
            .map(g => { const b = briefOf(g); return b.state === 'hold' && b.paid === 0 ? { ...b, payUrl: click.payUrlOf(click.clickConfig(), b.code, b.prepay, d.returnUrl) } : b; })
            .sort((a, b) => a.checkIn.localeCompare(b.checkIn));
          res.json({ ok: true, bookings: list }); return;
        }
        case 'status': {
          if (!code) break;
          const g = await findByCode(db, code);
          res.json(g ? { ok: true, booking: briefOf(g) } : { ok: false, error: 'not_found' }); return;
        }
        case 'link': {
          if (!code || !okChat) break;
          const g = await findByCode(db, code);
          if (!g) { res.json({ ok: false, error: 'not_found' }); return; }
          if (!staffIdsOf(sh).has(chatId) && g.guestChatId !== chatId) await g._ref.update({ guestChatId: chatId });
          res.json({ ok: true, booking: briefOf(g) }); return;
        }
        case 'cancel':
          if (!code || !okChat) break;
          res.json(await cancelByGuest(db, code, chatId)); return;
        case 'reschedule':
          if (!code || !okChat) break;
          res.json(await rescheduleByGuest(db, d, chatId)); return;
        case 'notifyStaff': {
          const text = String(d.text || '').slice(0, 3500);
          const photo = String(d.photoFileId || '').slice(0, 300);
          const file = String(d.documentFileId || '').slice(0, 300);
          if (!text && !photo && !file) break;
          const type = ['guestMessage', 'payment', 'other'].includes(d.type) ? d.type : 'other';
          const gid = String(d.guestChatId ?? '').trim();
          const body = esc(text) + (/^\d{1,20}$/.test(gid) ? `\n\n↩️ Ответьте реплаем — бот перешлёт гостю.\n🆔 g:${gid}` : '');
          res.json({ ok: true, sent: await sendShale(db, body, cleanButtons(d.buttons), type, photo, file) }); return;
        }
        case 'staffCancel': {
          if (!code) break;
          const sid = String(d.staffChatId ?? '').trim();
          if (!staffIdsOf(sh).has(sid)) { res.json({ ok: false, error: 'forbidden' }); return; }
          res.json(await cancelByStaff(db, code, String(d.staffName || '').slice(0, 60), String(d.reason || '').slice(0, 300)));
          return;
        }
        case 'confirmPayment': {
          if (!code) break;
          const sid = String(d.staffChatId ?? '').trim();
          if (!staffIdsOf(sh).has(sid)) { res.json({ ok: false, error: 'forbidden' }); return; }
          res.json(await confirmPaymentByStaff(db, code, String(d.staffName || '').slice(0, 60), d.amount));
          return;
        }
        case 'bookingLink': {
          // Ссылка прямо на бронь: программа спросит вход и после него откроет бронь (utils/cashierPlace.js)
          const base = 'https://hostella-app-a1e07.web.app/';
          if (!code) { res.json({ ok: true, url: base, deep: false }); return; }
          res.json({ ok: true, url: `${base}?booking=${encodeURIComponent(code)}`, deep: true }); return;
        }
        default: break;
      }
      res.status(400).json({ ok: false, error: 'bad_request' });
    } catch (e) {
      console.error('shaleBotApi', e);
      res.status(500).json({ ok: false, error: 'server' });
    }
  });

  /**
   * Click SHOP API: Prepare и Complete на одном адресе (в кабинете Click указать его в обоих полях).
   * POST x-www-form-urlencoded → JSON. Ошибка базы — -7 (Click повторит запрос).
   */
  out.chaletClick = functions.runWith({ secrets: PAY_SECRETS }).https.onRequest(async (req, res) => {
    const p = req.body || {};
    if (req.method !== 'POST') { res.status(405).json(click.reply(p, click.ERR.BAD_REQUEST)); return; }
    const db = fdb();
    try {
      if (String(p.action) === '0') { res.json(await clickPrepare(db, p)); return; }
      const r = await clickComplete(db, p);
      res.json(r.res);
      if (r.done) {
        const { g, amount, cashier, paymentId, guestId } = r.done;
        const code = g.bookingCode;
        await db.collection(`${BASE}/auditLog`).add({
          action: 'booking_accept',
          details: { guestId, guestName: g.fullName || '', bookingCode: code, amount, paymentIds: [paymentId],
            method: 'click', shiftCashier: cashier, via: 'click', chalet: true, clickTransId: String(p.click_trans_id) },
          userId: 'click', userName: 'Онлайн-оплата Click', userRole: 'bot', hostelId: chalet.HOSTEL_ID, timestamp: new Date().toISOString(),
        }).catch(() => {});
        await sendShale(db, [
          '💳 <b>Предоплата онлайн через Click</b>',
          bookingCard(g, { staff: true }),
          `Записано <b>${money(amount)} сум</b> переводом (онлайн Click)${cashier ? ` на смену: ${esc(cashier)}` : ' — открытой смены не было'}`,
        ].join('\n'), checkButton(code), 'bookingAccepted');
        // Гостю «Бронь подтверждена» пишет chaletBookingWatch (по confirmedAt) — здесь не дублируем
      } else if (r.failed) {
        await sendShale(db, `⚠️ <b>Оплата Click не принята</b> · ${esc(r.failed.code)}\n${WHY_TEXT[r.failed.why] || r.failed.why}`, checkButton(r.failed.code), 'payment');
      }
    } catch (e) {
      console.error('chaletClick', e);
      try { await alertOwnerError('Оплата Click (chaletClick)', e); } catch { /* */ }
      if (!res.headersSent) res.json(click.reply(p, click.ERR.UPDATE_FAILED));
    }
  });

  /** Сайт после оплаты: GET ?code=SH-XXXXXX → { ok, paid, confirmed } (без персональных данных). */
  out.chaletPayStatus = functions.https.onRequest(async (req, res) => {
    cors(req, res, 'GET');
    if (req.method === 'OPTIONS') { res.status(204).send(''); return; }
    if (req.method !== 'GET') { res.status(405).json({ ok: false }); return; }
    const lim = await rateLimit('chpay_' + trustedClientIp(req), 60, 10 * 60 * 1000);
    if (!lim.allowed) { res.set('Retry-After', String(lim.retryAfterSec)); res.status(429).json({ ok: false, error: 'rate_limited' }); return; }
    try {
      res.set('Cache-Control', 'no-store');
      res.json(await payStatusOf(fdb(), req.query.code));
    } catch (e) {
      console.error('chaletPayStatus', e);
      res.status(500).json({ ok: false });
    }
  });

  /** Подключить вебхук бота (только супер). Ключ бота не покидает сервер. → { ok, username } */
  out.shaleBotSetup = functions.runWith({ secrets: SHALE_SECRETS }).https.onCall(async (data, context) => {
    if (!context.auth || context.auth.token?.hostellaRole !== 'super') throw new functions.https.HttpsError('permission-denied', 'Только супер');
    if (!webhookSecret()) throw new functions.https.HttpsError('failed-precondition', 'Нет ключа бота шале (SHALE_BOT_TOKEN)');
    const project = process.env.GCLOUD_PROJECT || 'hostella-app-a1e07';
    const me = await tg('getMe', {});
    const hook = await tg('setWebhook', {
      url: `https://${FN_REGION}-${project}.cloudfunctions.net/shaleBotWebhook`,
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
    await sendShale(db, `⌛ <b>Бронь снята — не оплачена вовремя</b>\n${bookingCard(g, { staff: true })}`, checkButton(g.bookingCode), 'holdExpired');
    if (g.guestChatId) await tg('sendMessage', { chat_id: g.guestChatId, parse_mode: 'HTML', text: `⌛ <b>Бронь снята</b> — предоплата не поступила вовремя.\n\n${bookingCard(g)}` });
  }
  return expired.length;
}

/** Обработка сообщения / нажатия кнопки бота шале. */
async function handleUpdate(db, u, rateLimit) {
  const s = await db.doc(`${BASE}/settings/telegram`).get();
  const staffIds = staffIdsOf((s.exists && s.data().shale) || {});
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
module.exports._test = { clickPrepare, clickComplete, payStatusOf, bookingCard, sweepHolds, handleUpdate, webhookSecret, lockStays, ensureWebhook, recipientsOf, placeBooking, cancelByGuest, rescheduleByGuest, cancelByStaff, cleanButtons, apiKey, briefOf };
