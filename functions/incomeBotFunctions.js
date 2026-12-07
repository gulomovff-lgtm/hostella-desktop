/**
 * Бот прихода (владелец 03.12.2026) — отдельный бот, текст — ./incomeReport.js.
 *
 *  incomeBotNotify      — каждая новая оплата (payments); в конце — блок «Касса смены»:
 *                         наличные, терминал, QR, итого до и после оплаты;
 *  incomeBotShiftClose  — отчёт о закрытии (или передаче) смены кассира:
 *                         срабатывает, когда у кассира меняется lastShiftEnd
 *                         (его пишут только закрытие и передача смены).
 *
 *  • токен бота — секрет INCOME_BOT_TOKEN (Secret Manager), в базе его нет;
 *  • кому — settings/telegram.incomeBotChatIds (список Telegram id);
 *    settings/telegram.incomeBotActive === false — выключить, не трогая список;
 *  • какие филиалы — settings/telegram.incomeBotHostels (владелец 03.12.2026:
 *    только hostel2, Ниёзбек йули 39); пусто — все. Без филиала не идёт.
 *  • человек должен один раз нажать «Start» у бота, иначе Telegram не даст писать.
 *
 * Касса считается как в окне закрытия смены (src/utils/shiftReport.js):
 * оплаты и расходы кассира после его прошлого закрытия смены + принятое от напарника.
 */
const functions = require('firebase-functions/v1');
const { incomeMessage, hostelAllowed, shiftTotals, cashboxBlock, shiftCloseMessage } = require('./incomeReport');

const BASE = 'artifacts/hostella-multi-v4/public/data';
const fdb = () => require('firebase-admin/firestore').getFirestore('hostella');
const DAY = 24 * 3600 * 1000;

/** Настройки бота или null, если слать некому/выключен. */
const botSettings = async (db) => {
  const s = await db.doc(`${BASE}/settings/telegram`).get();
  const settings = s.exists ? s.data() : {};
  if (settings.incomeBotActive === false) return null;
  const chatIds = (Array.isArray(settings.incomeBotChatIds) ? settings.incomeBotChatIds : [])
    .map(x => String(x || '').trim()).filter(Boolean);
  if (!chatIds.length) return null;
  return { settings, chatIds };
};

const sendAll = async (token, chatIds, text) => {
  for (const chatId of chatIds) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
      });
      const j = await res.json();
      if (!j.ok) console.error(`[incomeBot] chatId=${chatId}: ${j.error_code} — ${j.description}`);
    } catch (e) { console.error('[incomeBot]', e.message); }
  }
};

/** Сотрудник оплаты: по id документа, иначе по логину. */
const staffOf = async (db, p) => {
  try {
    if (p.staffId) {
      const u = await db.doc(`${BASE}/users/${p.staffId}`).get();
      if (u.exists) return { id: u.id, ...u.data() };
    }
    const login = p.staffId || p.admin;
    if (login) {
      const q = await db.collection(`${BASE}/users`).where('login', '==', String(login)).limit(1).get();
      if (!q.empty) return { id: q.docs[0].id, ...q.docs[0].data() };
    }
  } catch (e) { /* не критично */ }
  return null;
};

/** Открытая смена сотрудника (по id) — нужна ради переноса от напарника. */
const openShiftOf = async (db, user) => {
  const q = await db.collection(`${BASE}/shifts`).where('staffId', '==', user.id).where('endTime', '==', null).limit(5).get();
  return q.empty ? null : { id: q.docs[0].id, ...q.docs[0].data() };
};

/** Оплаты и расходы с from по to (окно — сутки-двое; фильтр кассира — в shiftTotals). */
const rowsSince = async (db, from) => {
  const [ps, es] = await Promise.all([
    db.collection(`${BASE}/payments`).where('date', '>', from).get(),
    db.collection(`${BASE}/expenses`).where('date', '>', from).get(),
  ]);
  return { payments: ps.docs.map(d => ({ id: d.id, ...d.data() })), expenses: es.docs.map(d => d.data()) };
};

/** Начало окна кассы: прошлое закрытие смены; если его нет — начало открытой смены. */
const windowStart = (user, shift, fallbackIso) =>
  String(user.lastShiftEnd || shift?.startTime || fallbackIso);

exports.incomeBotNotify = functions.region('europe-west1') // рядом с базой (07.12.2026)
  .runWith({ secrets: ['INCOME_BOT_TOKEN'] })
  .firestore.database('hostella')
  .document(`${BASE}/payments/{paymentId}`)
  .onCreate(async (snap) => {
    const p = snap.data() || {};
    const token = String(process.env.INCOME_BOT_TOKEN || '').trim();
    if (!token) return null;
    const db = fdb();
    const bs = await botSettings(db);
    if (!bs) return null;
    if (!hostelAllowed(p, bs.settings.incomeBotHostels)) return null;
    const user = await staffOf(db, p);
    let text = incomeMessage(p, user?.name || '');
    if (!text) return null;

    // Касса смены до и после оплаты (вариант 4 владельца) (только у кассира на открытой смене)
    try {
      const shift = user ? await openShiftOf(db, user) : null;
      if (shift && p.date) {
        const from = windowStart(user, shift, new Date(Date.now() - 2 * DAY).toISOString());
        const rows = await rowsSince(db, from);
        if (!rows.payments.some(r => r.id === snap.id)) rows.payments.push({ id: snap.id, ...p });
        const opts = { from, upTo: p.date, opening: shift.opening || shift.openingCash || null };
        const after = shiftTotals(user, rows.payments, rows.expenses, opts);
        const before = shiftTotals(user, rows.payments.filter(r => r.id !== snap.id), rows.expenses, opts);
        text += '\n\n' + cashboxBlock(before, after);
      }
    } catch (e) { console.error('[incomeBot] касса:', e.message); }

    await sendAll(token, bs.chatIds, text);
    return null;
  });

exports.incomeBotShiftClose = functions.region('europe-west1')
  .runWith({ secrets: ['INCOME_BOT_TOKEN'] })
  .firestore.database('hostella')
  .document(`${BASE}/users/{userId}`)
  .onUpdate(async (change, ctx) => {
    const before = change.before.data() || {};
    const after = change.after.data() || {};
    const to = after.lastShiftEnd;
    if (!to || to === before.lastShiftEnd) return null;
    const token = String(process.env.INCOME_BOT_TOKEN || '').trim();
    if (!token) return null;
    const db = fdb();
    const bs = await botSettings(db);
    if (!bs) return null;
    const user = { id: ctx.params.userId, ...after };

    // Закрытая смена: последняя по началу до момента закрытия
    let shift = null;
    try {
      const q = await db.collection(`${BASE}/shifts`).where('staffId', '==', user.id).get();
      shift = q.docs.map(d => ({ id: d.id, ...d.data() }))
        .filter(s => s.endTime && String(s.startTime || '') <= String(to))
        .sort((a, b) => String(b.startTime || '').localeCompare(String(a.startTime || '')))[0] || null;
    } catch (e) { console.error('[incomeBot] смена:', e.message); }
    const hostelId = shift?.hostelId || user.hostelId || '';
    if (!hostelAllowed({ hostelId }, bs.settings.incomeBotHostels)) return null;

    const from = String(before.lastShiftEnd || shift?.startTime || new Date(new Date(to).getTime() - 2 * DAY).toISOString());
    const rows = await rowsSince(db, from);
    const totals = shiftTotals(user, rows.payments, rows.expenses, { from, upTo: to, opening: shift?.opening || shift?.openingCash || null });
    const text = shiftCloseMessage({
      staffName: user.name || user.login || '', hostelId,
      from: shift?.startTime && String(shift.startTime) > from ? shift.startTime : from, to,
      handedTo: shift?.handedToId ? (shift.handedToName || '—') : '',
    }, totals);
    await sendAll(token, bs.chatIds, text);
    return null;
  });
