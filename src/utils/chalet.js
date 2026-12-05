/**
 * Шале (hostel3) на кассе: дома, цена за дом, занятость.
 * Цена — те же правила, что на сервере и на сайте (functions/chalet.js quoteChalet):
 * ночь пт/сб — weekendPrice, остальные — price, от 5 ночей −10% (округл. до 10 000).
 * Сторож совпадения — tests/chalet.test.mjs.
 *
 * Дом = комната rooms/chaletN на maxGuests мест (до 6). Счёт один на дом и на людей
 * не делится: цена и оплата — у главного гостя (место 1), остальные — спутники
 * (chaletCompanion, цена 0), у всех общий chaletGroupId (владелец 05.12.2026).
 */

const round10k = (n) => Math.round(n / 10000) * 10000;
export const weekendOf = (price) => round10k(price * 1.25);

const dayMs = 24 * 3600 * 1000;
const parseDay = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? Date.parse(`${s}T00:00:00Z`) : NaN);
const fmtDay = (t) => new Date(t).toISOString().slice(0, 10);

/** Даты ночей с checkIn по checkOut (не включая), 'YYYY-MM-DD'. */
export const nightsOf = (checkIn, checkOut) => {
  const a = parseDay(checkIn), b = parseDay(checkOut);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return [];
  const out = [];
  for (let t = a; t < b; t += dayMs) out.push(fmtDay(t));
  return out;
};
export const addDays = (day, n) => fmtDay(parseDay(day) + n * dayMs);
export const isWeekendNight = (day) => [5, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

/** Дом: цена из настроек шале (hostelConfig.hostel3.chalets[id]) или из комнаты. */
export const housePrices = (room, hostelConfig) => {
  const c = hostelConfig?.hostel3?.chalets?.[room?.id] || {};
  const price = parseInt(c.price) || parseInt(room?.price) || parseInt(room?.prices?.lower) || 0;
  return {
    price,
    weekendPrice: parseInt(c.weekendPrice) || parseInt(room?.weekendPrice) || weekendOf(price),
    maxGuests: parseInt(c.capacity) || parseInt(room?.maxGuests) || parseInt(room?.capacity) || 6,
  };
};

/** Сумма за дом: { total, nights, weekend, weekday, discount }. */
export const houseTotal = (prices, checkIn, nightsCount) => {
  const n = Math.max(0, parseInt(nightsCount) || 0);
  const nights = n ? nightsOf(checkIn, addDays(checkIn, n)) : [];
  const weekend = nights.filter(isWeekendNight).length;
  const weekday = nights.length - weekend;
  let total = weekday * prices.price + weekend * prices.weekendPrice;
  const discount = nights.length >= 5 ? round10k(total * 0.1) : 0;
  total -= discount;
  return { total, nights: nights.length, weekend, weekday, discount };
};

/** Дата по Ташкенту из ISO. */
export const tashkentDay = (iso) => {
  const t = Date.parse(iso || '');
  return Number.isFinite(t) ? fmtDay(t + 5 * 3600 * 1000) : '';
};

/** Момент дня по Ташкенту: дата + час. */
export const stayIso = (day, hour) => new Date(parseDay(day) + (hour - 5) * 3600 * 1000).toISOString();

/*
 * Занятость — те же правила, что functions/chalet.js (сторож — tests/chalet-hold.test.mjs):
 * бронь с сайта держит даты до holdUntil, пока её не подтвердят оплатой (confirmedAt);
 * живущий, не выехавший в срок, держит и сегодняшнюю ночь.
 */
export const holdExpired = (g, now = Date.now()) => !!g && g.status === 'booking' && !!g.holdUntil && !g.confirmedAt
  && Date.parse(g.holdUntil) <= now;
export const occupies = (g, now = Date.now()) => !!g && g.deleted !== true
  && (g.status === 'active' || (g.status === 'booking' && !holdExpired(g, now)));
export const stayNights = (g, now = Date.now()) => {
  const a = tashkentDay(g.checkInDate || g.checkInDateTime);
  if (!a) return [];
  let b = tashkentDay(g.checkOutDate);
  if (!b || b <= a) b = addDays(a, 1);
  if (g.status === 'active') {
    const tomorrow = addDays(tashkentDay(new Date(now).toISOString()), 1);
    if (b < tomorrow && Date.parse(g.checkOutDate || '') <= now) b = tomorrow;
  }
  return nightsOf(a, b);
};
export const bookingState = (g, now = Date.now()) => {
  if (!g || g.deleted === true) return 'unknown';
  if (g.status === 'cancelled') return g.cancelReason === 'unpaid' ? 'expired' : 'cancelled';
  if (g.status === 'active') return 'living';
  if (g.status === 'checked_out') return 'done';
  if (g.status === 'booking') return holdExpired(g, now) ? 'expired' : (g.holdUntil && !g.confirmedAt ? 'hold' : 'confirmed');
  return 'unknown';
};

/** Первая запись, занимающая дом в эти ночи (кроме skipIds и их группы), или null. */
export const conflictOf = (stays, roomId, nightDates, now = Date.now(), skipIds = []) => {
  const skip = new Set((skipIds || []).filter(Boolean));
  const mine = new Set(nightDates || []);
  return (stays || []).find(g => g && g.roomId === roomId && occupies(g, now)
    && !skip.has(g.id) && !(g.chaletGroupId && skip.has(g.chaletGroupId))
    && stayNights(g, now).some(d => mine.has(d))) || null;
};

/**
 * Пересекается ли проживание в доме с другими (брони и живущие этого дома).
 *   skipIds — свои записи (бронь, которую заселяем, и её группа).
 */
export const houseConflict = (guests, roomId, checkIn, nightsCount, skipIds = [], now = Date.now()) =>
  conflictOf(guests, roomId, nightsOf(checkIn, addDays(checkIn, Math.max(1, parseInt(nightsCount) || 1))), now, skipIds);

/** Люди дома: главный и спутники одной группы. */
export const groupOf = (guests, g) => {
  const gid = g?.chaletGroupId;
  if (!gid) return g ? [g] : [];
  return (guests || []).filter(x => x.chaletGroupId === gid)
    .sort((a, b) => (a.chaletCompanion ? 1 : 0) - (b.chaletCompanion ? 1 : 0) || String(a.bedId).localeCompare(String(b.bedId), undefined, { numeric: true }));
};

/** Заглушки шале (совпадают с functions/chalet.js DEFAULTS — сторож в тестах). */
export const CHALET_DEFAULTS = {
  active: true, checkInHour: 15, checkOutHour: 12, autoCheckoutEnabled: false,
  minNightsWeekend: 1, maxNights: 21, depositAmount: 1000000, prepayShare: 0.3, holdHours: 5,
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

/** Допуслуги дома: строки и сумма (то же правило, что quoteChalet: bf — за гостя за ночь). */
export const extrasQuote = (extrasCfg, ids, guestsCount, nightsCount) => {
  const cfg = { ...CHALET_DEFAULTS.extras, ...(extrasCfg || {}) };
  const g = Math.max(1, parseInt(guestsCount) || 1);
  const n = Math.max(0, parseInt(nightsCount) || 0);
  const lines = [];
  for (const id of [...new Set(ids || [])]) {
    const x = cfg[id];
    if (!x) continue;
    const price = parseInt(x.price) || 0;
    const amount = x.per === 'guestNight' ? price * g * n : price;
    lines.push({ id, label: x.per === 'guestNight' ? `${x.name}: ${g} гост. × ${n} ноч. × ${Number(price).toLocaleString('ru-RU')}` : x.name, amount });
  }
  return { lines, total: lines.reduce((s, l) => s + l.amount, 0) };
};

/**
 * Завтраки на утро дня `day` ('YYYY-MM-DD'): живущие дома с завтраком.
 * Завтрак — утром после каждой ночи: день заезда не в счёт, день выезда — в счёт.
 * → [{ roomId, roomNumber, persons, name }]
 */
export const breakfastsOn = (guests, day) => (guests || [])
  .filter(g => g && g.status === 'active' && !g.chaletCompanion && g.chaletGroupId
    && (Array.isArray(g.extras) && g.extras.includes('bf')))
  .filter(g => {
    const a = tashkentDay(g.checkInDate), b = tashkentDay(g.checkOutDate);
    return a && b && a < day && day <= b;
  })
  .map(g => ({ roomId: g.roomId, roomNumber: g.roomNumber, persons: parseInt(g.chaletBreakfast) || parseInt(g.guestsCount) || 1, name: g.fullName }));

/**
 * Проверка замка дома (chaletLocks/{дом}) — логика без Firestore, её зовёт utils/chaletLock.js
 * внутри транзакции. lockData — документ замка; getGuest(id) → запись гостя или null.
 * → { conflict } или { stays, rev } (stays — календарь без мёртвых и своих записей).
 */
export const planHouseLock = async (lockData, getGuest, roomId, nightDates, skipIds = [], now = Date.now()) => {
  const stays = { ...((lockData && lockData.stays) || {}) };
  const mine = new Set(nightDates || []);
  const skip = new Set((skipIds || []).filter(Boolean));
  for (const [id, s] of Object.entries(stays)) {
    if (skip.has(id)) { delete stays[id]; continue; }
    if (!nightsOf(s && s.in, s && s.out).some(d => mine.has(d))) continue;
    const g = await getGuest(id);
    if (g && g.chaletGroupId && skip.has(g.chaletGroupId)) { delete stays[id]; continue; }
    if (g && g.roomId === roomId && occupies(g, now) && stayNights(g, now).some(d => mine.has(d))) return { conflict: { ...g, id } };
    delete stays[id];
  }
  return { stays, rev: (Number(lockData && lockData.rev) || 0) + 1 };
};

/** Календарь замка: { id: [ночи] } → { id: { in, out } } поверх stays; пустой список — убрать. */
export const lockEntries = (stays, entries = {}) => {
  const out = { ...stays };
  for (const [id, nights] of Object.entries(entries)) {
    if (!nights || !nights.length) { delete out[id]; continue; }
    out[id] = { in: nights[0], out: addDays(nights[nights.length - 1], 1) };
  }
  return out;
};
