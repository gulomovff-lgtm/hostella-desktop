/**
 * Деньги портала e-mehmon: долг по турсбору и депозит (27.12.2026).
 * Раз в сутки по филиалу читаем акт сверки, храним на этом компьютере.
 */
export const ACCOUNT_EVENT = 'emehmon-account';
const DAY = 24 * 60 * 60 * 1000;
const key = (hostelId) => `emehmon_account_${hostelId}`;

/** «1 200 000,50» / «150 000.00 UZS» / «1,234.50» → число сум. */
export const parseSum = (text) => {
  const m = String(text ?? '').replace(/[\s\u00A0\u202F\u2009]/g, '').match(/\d[\d.,]*/);
  if (!m) return 0;
  const s = m[0].replace(/[.,]+$/, '');
  const frac = s.match(/[.,](\d{1,2})$/);
  const whole = (frac ? s.slice(0, -frac[0].length) : s).replace(/[.,]/g, '');
  return Number(whole + (frac ? '.' + frac[1] : '')) || 0;
};

/** Ответ портала → числа. dueDate — «оплатить до» по ближайшему начислению (ГГГГ-ММ-ДД). */
export const parseAccount = (res) => {
  const overdue = parseSum(res?.overdue);
  const current = Math.max(parseSum(res?.current), overdue);
  const dates = String(res?.expectedPeriod || '').match(/\d{2}\.\d{2}\.\d{4}/g) || [];
  const dep = String(res?.deposit || '').match(/deposit\s*:?\s*(-?[\d\s\u00A0\u202F.,]+)/i);
  const months = String(res?.months || '').match(/\d+/);
  return {
    overdue, penalty: Math.round((current - overdue) * 100) / 100, current,
    expected: parseSum(res?.expected),
    dueDate: dates.length ? dates[dates.length - 1].split('.').reverse().join('-') : '',
    deposit: dep ? (/^-/.test(dep[1].trim()) ? -1 : 1) * parseSum(dep[1]) : null,
    months: months ? Number(months[0]) : null,
  };
};

/** Что пора сказать: просрочка — всегда; ближайший платёж — за 7 дней; депозит — на месяц и меньше. */
export const accountAlerts = (acc, today) => {
  if (!acc) return [];
  const out = [];
  if (acc.current > 0) out.push('overdue');
  const left = acc.dueDate ? Math.round((Date.parse(acc.dueDate) - Date.parse(today)) / DAY) : NaN;
  if (acc.expected > 0 && left >= 0 && left <= 7) out.push('due');
  if (acc.deposit !== null && (acc.deposit <= 0 || (acc.months !== null && acc.months <= 1))) out.push('deposit');
  return out;
};

export const readAccount = (hostelId) => {
  try { return JSON.parse(localStorage.getItem(key(hostelId)) || 'null'); } catch { return null; }
};
export const accountStale = (acc, now = Date.now()) => !acc?.at || now - acc.at > DAY;

/** Прочитать с портала и запомнить. Неудача прежние цифры не стирает. */
export async function refreshAccount(hostelId) {
  if (!window.electronAPI?.emehmonAccount) return { status: 'no_electron' };
  let res;
  try { res = await window.electronAPI.emehmonAccount({ hostelId }); } catch (e) { res = { status: 'error', message: e?.message }; }
  if (res?.status !== 'ok') return res || { status: 'error' };
  const acc = { ...parseAccount(res), at: Date.now() };
  try { localStorage.setItem(key(hostelId), JSON.stringify(acc)); } catch { /* хранилище закрыто */ }
  window.dispatchEvent(new CustomEvent(ACCOUNT_EVENT, { detail: { hostelId } }));
  return { status: 'ok', acc };
}
