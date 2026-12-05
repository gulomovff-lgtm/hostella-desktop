/**
 * Шале SHALEUZ — третий филиал hostel3 (владелец 05.12.2026).
 * Чистые функции: настройки по умолчанию, ночи, цена брони, занятость.
 * Расчёт суммы ОДИН В ОДИН с сайтом шале (quote() в C:/Users/user/Shale/site):
 *   • ночь с пятницы и субботы (день недели даты ночи 5/6) — по weekendPrice,
 *     остальные — по price;
 *   • от 5 ночей скидка 10%: round(total*0.1/10000)*10000;
 *   • promo:'offer' — ещё 5% от получившейся суммы тем же округлением;
 *   • потом допуслуги: perGuestNight × гостей × ночей, либо разово.
 * Тесты — tests/chalet.test.mjs.
 */

const HOSTEL_ID = 'hostel3';
const round10k = (n) => Math.round(n / 10000) * 10000;
const weekendOf = (price) => round10k(price * 1.25);

/** Настройки шале по умолчанию (заглушки сайта 05.12.2026) — пока нет settings/hostelConfig.hostel3. */
const DEFAULTS = {
  name: 'Шале SHALEUZ',
  active: true,
  checkInHour: 15,
  checkOutHour: 12,
  minNightsWeekend: 1,
  maxNights: 21,
  depositAmount: 1000000,
  prepayShare: 0.3,
  // Бронь с сайта держит даты столько часов; не подтверждена оплатой — снимается (владелец 05.12.2026)
  holdHours: 5,
  chalets: {
    chalet1: { name: '01 Хвоя', price: 3200000, capacity: 6 },
    chalet2: { name: '02 Кедр', price: 3400000, capacity: 6 },
    chalet3: { name: '03 Арча', price: 3400000, capacity: 6 },
    chalet4: { name: '04 Пик', price: 3700000, capacity: 6 },
  },
  extras: {
    bf:   { name: 'Завтрак в дом', price: 120000, per: 'guestNight' },
    tub:  { name: 'Купель на террасе', price: 450000, per: 'once' },
    tr:   { name: 'Трансфер из Ташкента', price: 900000, per: 'once' },
    late: { name: 'Поздний выезд до 18:00', price: 600000, per: 'once' },
  },
};

/** Настройки шале: hostelConfig.hostel3 поверх умолчаний; weekendPrice — по формуле, если не задан. */
const chaletConfig = (hostelConfig) => {
  const own = (hostelConfig && hostelConfig[HOSTEL_ID]) || {};
  const cfg = { ...DEFAULTS, ...own };
  const chalets = {};
  for (const [id, c] of Object.entries({ ...DEFAULTS.chalets, ...(own.chalets || {}) })) {
    const price = Math.max(0, parseInt(c.price) || 0);
    chalets[id] = {
      id, name: String(c.name || id), price,
      weekendPrice: Math.max(0, parseInt(c.weekendPrice) || weekendOf(price)),
      capacity: Math.max(1, parseInt(c.capacity) || 6),
      active: c.active !== false,
    };
  }
  cfg.chalets = chalets;
  cfg.extras = { ...DEFAULTS.extras, ...(own.extras || {}) };
  return cfg;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const dayMs = 24 * 3600 * 1000;
const parseDay = (s) => (DATE_RE.test(String(s || '')) ? Date.parse(`${s}T00:00:00Z`) : NaN);
const fmtDay = (t) => new Date(t).toISOString().slice(0, 10);

/** Даты ночей: с checkIn включительно до checkOut не включая ('YYYY-MM-DD'). */
const nightsOf = (checkIn, checkOut) => {
  const a = parseDay(checkIn), b = parseDay(checkOut);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return [];
  const out = [];
  for (let t = a; t < b; t += dayMs) out.push(fmtDay(t));
  return out;
};

/** Ночь выходная: пятница или суббота. */
const isWeekendNight = (day) => [5, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

/**
 * Цена брони. { ok, total, nights, lines:[{label, amount}], deposit, prepay } или { ok:false, error }.
 *   todayIso — 'YYYY-MM-DD' (Ташкент) для проверки «в прошлом».
 */
const quoteChalet = (cfg, { chaletId, checkIn, checkOut, guests, extras = [], promo } = {}, todayIso = '') => {
  const ch = cfg.chalets[chaletId];
  if (!ch || !ch.active) return { ok: false, error: 'bad_request' };
  const nights = nightsOf(checkIn, checkOut);
  if (!nights.length || nights.length > (parseInt(cfg.maxNights) || 21)) return { ok: false, error: 'bad_dates' };
  if (todayIso && checkIn < todayIso) return { ok: false, error: 'bad_dates' };
  const g = Math.floor(Number(guests) || 0);
  if (g < 1) return { ok: false, error: 'bad_request' };
  if (g > ch.capacity) return { ok: false, error: 'too_many_guests' };
  const weekend = nights.filter(isWeekendNight).length;
  const minW = parseInt(cfg.minNightsWeekend) || 1;
  if (weekend > 0 && nights.length < minW) return { ok: false, error: 'min_nights' };

  const lines = [];
  const weekday = nights.length - weekend;
  if (weekday) lines.push({ label: `${ch.name}: ${weekday} ноч. × ${ch.price}`, amount: weekday * ch.price });
  if (weekend) lines.push({ label: `${ch.name}: ${weekend} вых. ноч. × ${ch.weekendPrice}`, amount: weekend * ch.weekendPrice });
  let total = weekday * ch.price + weekend * ch.weekendPrice;
  if (nights.length >= 5) {
    const d = round10k(total * 0.1);
    lines.push({ label: 'Скидка от 5 ночей 10%', amount: -d });
    total -= d;
  }
  if (promo === 'offer') {
    const d = round10k(total * 0.05);
    lines.push({ label: 'Предложение с сайта 5%', amount: -d });
    total -= d;
  }
  const ids = [...new Set((Array.isArray(extras) ? extras : []).map(String))].filter(id => cfg.extras[id]);
  for (const id of ids) {
    const x = cfg.extras[id];
    const price = parseInt(x.price) || 0;
    const amount = x.per === 'guestNight' ? price * g * nights.length : price;
    lines.push({ label: x.per === 'guestNight' ? `${x.name}: ${g} гост. × ${nights.length} ноч. × ${price}` : x.name, amount });
    total += amount;
  }
  const share = Number(cfg.prepayShare) || 0.3;
  return {
    ok: true, total, nights: nights.length, nightDates: nights, extras: ids, lines,
    deposit: parseInt(cfg.depositAmount) || 0,
    prepay: Math.round(total * share / 1000) * 1000,
  };
};

/** Дата по Ташкенту из ISO. */
const tashkentDay = (iso) => {
  const t = Date.parse(iso || '');
  return Number.isFinite(t) ? fmtDay(t + 5 * 3600 * 1000) : '';
};

/**
 * Бронь с сайта ждёт оплаты (holdUntil) и не подтверждена — срок вышел?
 * Подтверждённая (confirmedAt) или заведённая персоналом (без holdUntil) не истекает.
 */
const holdExpired = (g, now = Date.now()) => !!g && g.status === 'booking' && !!g.holdUntil && !g.confirmedAt
  && Date.parse(g.holdUntil) <= now;

/** Запись гостя занимает дом: живущий или бронь (не истёкшая), не удалена. */
const occupies = (g, now = Date.now()) => !!g && g.deleted !== true
  && (g.status === 'active' || (g.status === 'booking' && !holdExpired(g, now)));

/**
 * Ночи, которые занимает запись (Ташкент). Живущий, не выехавший в срок, держит дом
 * и сегодняшнюю ночь — иначе сайт продал бы дом, в котором ещё живут.
 */
const stayNights = (g, now = Date.now()) => {
  const a = tashkentDay(g.checkInDate || g.checkInDateTime);
  if (!a) return [];
  let b = tashkentDay(g.checkOutDate);
  if (!b || b <= a) b = fmtDay(parseDay(a) + dayMs);
  if (g.status === 'active') {
    const tomorrow = fmtDay(parseDay(tashkentDay(new Date(now).toISOString())) + dayMs);
    if (b < tomorrow && Date.parse(g.checkOutDate || '') <= now) b = tomorrow;
  }
  return nightsOf(a, b);
};

/** Первая запись, занимающая дом в эти ночи (кроме skipIds и их группы), или null. */
const conflictOf = (stays, roomId, nightDates, now = Date.now(), skipIds = []) => {
  const skip = new Set((skipIds || []).filter(Boolean));
  const mine = new Set(nightDates || []);
  return (stays || []).find(g => g && g.roomId === roomId && occupies(g, now)
    && !skip.has(g.id) && !(g.chaletGroupId && skip.has(g.chaletGroupId))
    && stayNights(g, now).some(d => mine.has(d))) || null;
};

/**
 * Состояние брони для бота / сайта:
 *   hold — ждёт оплаты до holdUntil; expired — не оплачена, даты свободны; confirmed — оплачена/подтверждена;
 *   living — гости живут; done — выехали; cancelled — отменена; unknown.
 */
const bookingState = (g, now = Date.now()) => {
  if (!g || g.deleted === true) return 'unknown';
  if (g.status === 'cancelled') return g.cancelReason === 'unpaid' ? 'expired' : 'cancelled';
  if (g.status === 'active') return 'living';
  if (g.status === 'checked_out') return 'done';
  if (g.status === 'booking') return holdExpired(g, now) ? 'expired' : (g.holdUntil && !g.confirmedAt ? 'hold' : 'confirmed');
  return 'unknown';
};

/** Срок удержания брони: holdHours из настроек (1..48), по умолчанию 5. */
const holdUntilFrom = (cfg, now = Date.now()) => {
  const h = Math.min(48, Math.max(1, Number(cfg && cfg.holdHours) || DEFAULTS.holdHours));
  return new Date(now + h * 3600 * 1000).toISOString();
};

/**
 * Занятые ночи по домам: { chalet1: ['2026-12-20', ...] }.
 *   stays — записи guests шале (roomId, checkInDate, checkOutDate, status).
 *   Ночь = дата по Ташкенту от заезда включительно до выезда не включая.
 */
const busyNights = (stays, from = '', to = '', now = Date.now()) => {
  const out = {};
  for (const g of stays || []) {
    if (!occupies(g, now) || !g.roomId) continue;
    for (const d of stayNights(g, now)) {
      if ((from && d < from) || (to && d >= to)) continue;
      (out[g.roomId] = out[g.roomId] || new Set()).add(d);
    }
  }
  return Object.fromEntries(Object.entries(out).map(([k, s]) => [k, [...s].sort()]));
};

/** Пересечение ночей брони с уже занятыми. */
const overlaps = (nightDates, busyList) => {
  const set = new Set(busyList || []);
  return (nightDates || []).some(d => set.has(d));
};

/** Время заезда/выезда брони в ISO: дата + час по Ташкенту. */
const stayIso = (day, hour) => new Date(Date.parse(`${day}T00:00:00Z`) + (hour - 5) * 3600 * 1000).toISOString();

/** Нормализация телефона: только цифры, 9 цифр → +998…; иначе null. */
const normPhone = (s) => {
  let d = String(s || '').replace(/\D/g, '');
  if (d.length === 9) d = '998' + d;
  if (d.length < 9 || d.length > 15) return null;
  return '+' + d;
};

/** Код брони SH-XXXXXX (без похожих символов). */
const bookingCode = (rnd = () => require('crypto').randomInt(0, 1 << 30) / (1 << 30)) => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += abc[Math.floor(rnd() * abc.length)];
  return `SH-${s}`;
};

module.exports = {
  HOSTEL_ID, DEFAULTS, chaletConfig, quoteChalet, nightsOf, isWeekendNight, busyNights, overlaps,
  tashkentDay, stayIso, normPhone, bookingCode, weekendOf, occupies,
  holdExpired, stayNights, conflictOf, bookingState, holdUntilFrom,
};
