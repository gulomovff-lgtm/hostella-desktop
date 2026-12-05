/**
 * Отчёт о приходе для отдельного бота (владелец 03.12.2026): одному человеку —
 * каждое поступление денег: заселил и оплатил, продлил, погасил долг, залог по
 * брони, услуги, пополнение баланса… Источник — новая запись в payments: туда
 * пишет любая оплата в программе (и отложенная без сети), поэтому ничего не
 * теряется, даже если касса старой версии.
 *
 * Здесь только текст сообщения (чистая функция, тесты — tests/income-bot.test.mjs).
 */

const money = (n) => (Number(n) || 0).toLocaleString('ru-RU').replace(/ /g, ' ');
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const HOSTELS = { hostel1: 'Хостел №1', hostel2: 'Хостел №2', hostel3: 'Шале SHALEUZ' };

/** Не приход: перевод наличных в терминал — деньги внутри кассы. */
const NOT_INCOME_TYPES = new Set(['cash_to_terminal']);

/** Что это за поступление — заголовок с значком. */
const titleOf = (p) => {
  const purpose = String(p.purpose || '');
  const type = String(p.type || '');
  const cat = String(p.category || '');
  if (type === 'balance_topup') return '👛 Пополнение баланса';
  if (purpose === 'checkin') return '🏨 Заселение и оплата';
  if (purpose === 'booking') return '📌 Залог по брони';
  if (purpose === 'extend') return '📅 Продление';
  if (purpose === 'debt') return '💰 Погашение долга';
  if (purpose === 'service' || cat === 'service') return '🛍 Услуги / товары';
  if (cat === 'registration' || cat === 'Регистрация') return '📝 Регистрация e-mehmon';
  if (p.rental || /аренд/i.test(String(p.comment || ''))) return '🏠 Аренда комнаты';
  return '💵 Оплата';
};

/** Разбивка по способам: «нал 100 000 · карта 50 000». */
const methodsOf = (p) => {
  const parts = [];
  const add = (v, label) => { if ((Number(v) || 0) > 0) parts.push(`${label} ${money(v)}`); };
  add(p.cash, 'нал'); add(p.card, 'карта'); add(p.qr, 'QR'); add(p.transfer, 'перевод'); add(p.balance, 'с баланса');
  if (!parts.length) {
    const m = { cash: 'наличные', card: 'карта', qr: 'QR', transfer: 'перевод', balance: 'с баланса', split: '' }[p.method];
    if (m) parts.push(m);
  }
  return parts.join(' · ');
};

const tashkentTime = (iso) => {
  const t = new Date(iso || Date.now()).getTime();
  if (!Number.isFinite(t)) return '';
  const d = new Date(t + 5 * 3600 * 1000);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${p2(d.getUTCDate())}.${p2(d.getUTCMonth() + 1)} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
};

/**
 * Текст сообщения или null, если это не приход.
 *   p — запись payments; staffName — имя кассира (если нашли).
 */
const incomeMessage = (p, staffName = '') => {
  if (!p || NOT_INCOME_TYPES.has(String(p.type || ''))) return null;
  if (p.type === 'expense' || p.type === 'refund') return null;
  const amount = Number(p.amount) || 0;
  if (amount <= 0) return null;
  const lines = [`<b>${titleOf(p)}</b>`];
  if (p.guestName) lines.push(`👤 ${esc(p.guestName)}`);
  const place = [HOSTELS[p.hostelId] || p.hostelId || '', p.roomNumber && p.roomNumber !== '-' ? `комн. ${esc(p.roomNumber)}` : '']
    .filter(Boolean).join(' · ');
  if (place) lines.push(`🛏 ${place}`);
  const ways = methodsOf(p);
  lines.push(`💰 <b>${money(amount)} сум</b>${ways ? ` (${ways})` : ''}`);
  const days = Number(p.days) || Number(p.extendDays) || 0;
  if (days > 0 || p.untilDate) {
    const until = p.untilDate ? new Date(p.untilDate) : null;
    const untilTxt = until && Number.isFinite(until.getTime()) ? tashkentTime(until.toISOString()).slice(0, 5) : '';
    lines.push(`📆 ${days > 0 ? `${p.extendDays && !p.days ? '+' : ''}${days} сут.` : ''}${days > 0 && untilTxt ? ', ' : ''}${untilTxt ? `до ${untilTxt}` : ''}`);
  }
  const comment = String(p.comment || '').trim();
  if (comment && comment !== p.guestName) lines.push(`📝 ${esc(comment.slice(0, 200))}`);
  const who = staffName || p.admin || '';
  lines.push(`👷 ${esc(who || '—')} · ${tashkentTime(p.date)}`);
  return lines.join('\n');
};


/* ── Касса смены (как src/utils/shiftReport.js → computeShiftReport) ──────────
 * Наличные на руках = нал. оплат кассира с прошлого закрытия смены
 * (+ принятые от напарника) − расходы из кассы (кроме skipCashbox).
 * Формулы должны совпадать с окном закрытия смены — сторож в тестах. */
const partOf = (p, k) => (p[k] !== undefined ? (parseInt(p[k]) || 0) : (p.method === k ? (parseInt(p.amount) || 0) : 0));
const mine = (user, r) => !!user && (r.staffId === user.id || (user.login && r.staffId === user.login));

/**
 * Итоги смены. from — прошлое закрытие (lastShiftEnd), upTo — включительно
 * (пусто — без верхней границы). opening — итоги принятой смены.
 */
const shiftTotals = (user, payments = [], expenses = [], { from = '', upTo = '', opening = null } = {}) => {
  const inWin = (r) => mine(user, r) && String(r.date || '') > String(from || '') && (!upTo || String(r.date || '') <= String(upTo));
  const o = opening && typeof opening === 'object' ? opening
    : { cash: parseInt(opening) || 0 };
  const n = (v) => parseInt(v) || 0;
  const t = { cash: n(o.cash), card: n(o.card), qr: n(o.qr), transfer: n(o.transfer), refunds: n(o.refunds), expenses: n(o.expenses), cashboxExpenses: n(o.expenses), count: 0 };
  for (const p of payments) {
    if (!inWin(p)) continue;
    t.cash += partOf(p, 'cash'); t.card += partOf(p, 'card'); t.qr += partOf(p, 'qr'); t.transfer += partOf(p, 'transfer');
    t.count += 1;
  }
  for (const e of expenses) {
    if (!inWin(e)) continue;
    const a = n(e.amount);
    t.expenses += a;
    if (e.category === 'Возврат') t.refunds += a;
    if (!e.skipCashbox) t.cashboxExpenses += a;
  }
  t.total = t.cash + t.card + t.qr + t.transfer;
  t.cashInHand = t.cash - t.cashboxExpenses;
  return t;
};

/**
 * Блок в конце сообщения о приходе (владелец 03.12.2026, вариант 4):
 * касса смены до и после этой оплаты; стрелка — только у изменившегося.
 *   before/after — shiftTotals без этой оплаты и с ней.
 */
const cashboxBlock = (before, after) => {
  const ch = (a, b) => (a === b ? money(b) : `${money(a)} → <b>${money(b)}</b>`);
  const lines = ['<b>💼 Касса смены</b>'];
  lines.push(`💵 Наличные на руках: ${ch(before.cashInHand, after.cashInHand)}`);
  lines.push(`💳 Терминал: ${ch(before.card, after.card)}`);
  lines.push(`📱 QR: ${ch(before.qr, after.qr)}`);
  if (before.transfer || after.transfer) lines.push(`🏦 Перевод: ${ch(before.transfer, after.transfer)}`);
  lines.push(`✅ Итого приход: ${ch(before.total, after.total)}`);
  return lines.join('\n');
};

/** Отчёт о закрытии (или передаче) смены. */
const shiftCloseMessage = ({ staffName = '', hostelId = '', from = '', to = '', handedTo = '' }, t) => {
  const lines = [handedTo ? `<b>🔁 Смена передана</b>` : `<b>🔒 Смена закрыта</b>`];
  const place = HOSTELS[hostelId] || hostelId || '';
  lines.push(`👷 ${esc(staffName || '—')}${place ? ` · ${place}` : ''}`);
  if (handedTo) lines.push(`➡️ Принял: ${esc(handedTo)}`);
  lines.push(`🕘 ${from ? tashkentTime(from) : '—'} → ${tashkentTime(to)}`);
  lines.push('---');
  lines.push(`💵 Наличные: ${money(t.cash)}`);
  lines.push(`💳 Терминал: ${money(t.card)}`);
  lines.push(`📱 QR: ${money(t.qr)}`);
  if (t.transfer > 0) lines.push(`🏦 Перевод: ${money(t.transfer)}`);
  lines.push(`<b>✅ Итого приход: ${money(t.total)}</b>${t.count ? ` (${t.count} опл.)` : ''}`);
  if (t.refunds > 0) lines.push(`🔄 Возвраты: −${money(t.refunds)}`);
  lines.push(`🔴 Расходы из кассы: ${money(t.cashboxExpenses)}`);
  lines.push(`<b>💰 ${handedTo ? 'Передано наличными' : 'Наличные на руках'}: ${money(t.cashInHand)}</b>`);
  return lines.join('\n');
};

/** Филиал оплаты в списке? Пустой список — все филиалы; без филиала — нет. */
const hostelAllowed = (p, hostels) => {
  const list = (Array.isArray(hostels) ? hostels : []).map(String).filter(Boolean);
  if (!list.length) return true;
  return !!p && list.includes(String(p.hostelId || ''));
};

module.exports = { incomeMessage, hostelAllowed, titleOf, methodsOf, tashkentTime, partOf, shiftTotals, cashboxBlock, shiftCloseMessage };
