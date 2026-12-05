/**
 * Реестр филиалов — один источник для списков, подписей и правил филиала.
 * hostel3 — Шале SHALEUZ (владелец 05.12.2026): 4 дома сдаются целиком, без
 * e-mehmon/кадастра/КПП и без обязательного паспорта, свой бот (SHALE_BOT_TOKEN),
 * общий учёт (оплаты, расходы, отчёты, долги) с хостелами.
 *
 * Новый филиал — только сюда (и в functions/ — HOSTELS в incomeReport/index).
 */
export const HOSTEL_IDS = ['hostel1', 'hostel2', 'hostel3'];

export const HOSTEL_INFO = {
  hostel1: { name: 'Хостел №1', nameUz: 'Xostel №1', short: '№1', address: 'Ташкент, улица Ниёзбек Йули, 43', registration: true, kind: 'hostel', color: '#14b8a6' },
  hostel2: { name: 'Хостел №2', nameUz: 'Xostel №2', short: '№2', address: 'Ташкент, 6-й пр. Ниёзбек Йули, 39', registration: true, kind: 'hostel', color: '#6366f1' },
  hostel3: { name: 'Шале SHALEUZ', nameUz: 'Shale SHALEUZ', short: 'Шале', address: '', registration: false, kind: 'chalet', color: '#b45309' },
};

/** Имя филиала на языке интерфейса; неизвестный id — как есть. */
export const hostelName = (id, lang = 'ru') => {
  const h = HOSTEL_INFO[id];
  if (!h) return id || '';
  return lang === 'uz' ? h.nameUz : h.name;
};

/** Филиал без регистрации гостей (e-mehmon, кадастр, КПП, обязательный паспорт). */
export const noRegistration = (id) => HOSTEL_INFO[id]?.registration === false;

/** Филиал-шале: дома сдаются целиком. */
export const isChaletHostel = (id) => HOSTEL_INFO[id]?.kind === 'chalet';

/** Филиалы с регистрацией (для e-mehmon/кадастра). */
export const REGISTRATION_HOSTEL_IDS = HOSTEL_IDS.filter(id => !noRegistration(id));
