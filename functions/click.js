/**
 * Click SHOP API — онлайн-оплата предоплаты брони шале (задача владельца шале, 07.12.2026).
 * Протокол: docs.click.uz/shop-api/requests и /shop-api/errors.
 *
 * Click шлёт POST application/x-www-form-urlencoded на один адрес (chaletClick), отвечаем JSON:
 *   Prepare  (action=0): sign = md5(click_trans_id + service_id + SECRET_KEY + merchant_trans_id + amount + action + sign_time)
 *   Complete (action=1): sign = md5(click_trans_id + service_id + SECRET_KEY + merchant_trans_id + merchant_prepare_id + amount + action + sign_time)
 * merchant_trans_id — код брони SH-XXXXXX.
 *
 * Секреты Firebase (значения вводит только владелец): CLICK_SERVICE_ID, CLICK_MERCHANT_ID,
 * CLICK_MERCHANT_USER_ID, CLICK_SECRET_KEY. Пустое значение или «-» — «не подключено»:
 * ссылка на оплату не выдаётся, запросы Click получают -8.
 *
 * Только чистые функции — без базы, чтобы проверять тестами (tests/click.test.mjs).
 */
const crypto = require('crypto');

const CLICK_SECRETS = ['CLICK_SERVICE_ID', 'CLICK_MERCHANT_ID', 'CLICK_MERCHANT_USER_ID', 'CLICK_SECRET_KEY'];

const ERR = {
  OK: 0, SIGN: -1, AMOUNT: -2, ACTION: -3, ALREADY_PAID: -4, NOT_FOUND: -5,
  TRANS_NOT_FOUND: -6, UPDATE_FAILED: -7, BAD_REQUEST: -8, CANCELLED: -9,
};
const NOTE = {
  0: 'Success', '-1': 'SIGN CHECK FAILED!', '-2': 'Incorrect parameter amount', '-3': 'Action not found',
  '-4': 'Already paid', '-5': 'User does not exist', '-6': 'Transaction does not exist',
  '-7': 'Failed to update user', '-8': 'Error in request from click', '-9': 'Transaction cancelled',
};

const val = (v) => { const s = String(v ?? '').trim(); return s && s !== '-' ? s : ''; };
/** Настройки Click из секретов. ready — можно выдавать ссылки и принимать оплату. */
const clickConfig = (env = process.env) => {
  const c = {
    serviceId: val(env.CLICK_SERVICE_ID), merchantId: val(env.CLICK_MERCHANT_ID),
    merchantUserId: val(env.CLICK_MERCHANT_USER_ID), secretKey: val(env.CLICK_SECRET_KEY),
  };
  c.ready = !!(c.serviceId && c.merchantId && c.secretKey);
  return c;
};

const md5 = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex');
/** Подпись запроса Click. amount — строкой как пришла (Click подписывает своё представление). */
const signOf = (p, secretKey) => {
  const action = String(p.action ?? '');
  const mid = action === '1' ? String(p.merchant_prepare_id ?? '') : '';
  return md5(`${p.click_trans_id ?? ''}${p.service_id ?? ''}${secretKey}${p.merchant_trans_id ?? ''}${mid}${p.amount ?? ''}${action}${p.sign_time ?? ''}`);
};
const signOk = (p, secretKey) => {
  const a = Buffer.from(String(p.sign_string || '').toLowerCase());
  const b = Buffer.from(signOf(p, secretKey));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/** Сумма Click (float, сум) в целые сумы; не число / дробные тийины — NaN. */
const amountSum = (a) => {
  const n = Number(String(a ?? '').trim());
  if (!Number.isFinite(n) || n <= 0) return NaN;
  const t = Math.round(n * 100);
  return t % 100 === 0 ? t / 100 : NaN;
};

const CODE_RE = /^SH-[A-HJ-NP-Z2-9]{6}$/;
const RETURN_PREFIX = 'https://myshale.uz/';
/** Куда вернуть гостя после оплаты: адрес сайта как прислан, иначе страница брони по коду. */
const returnUrlFor = (returnUrl, code) => {
  const r = String(returnUrl || '').trim();
  if (r.startsWith(RETURN_PREFIX) && r.length <= 500 && !/[\s<>"']/.test(r)) return r;
  return `${RETURN_PREFIX}booking?paid=${encodeURIComponent(code)}`;
};
/** Ссылка на оплату предоплаты. Click не подключён / нет суммы — null. */
const payUrlOf = (cfg, code, prepay, returnUrl) => {
  const amount = Math.round(Number(prepay) || 0);
  if (!cfg?.ready || !CODE_RE.test(String(code || '')) || !(amount > 0)) return null;
  const q = new URLSearchParams({
    service_id: cfg.serviceId, merchant_id: cfg.merchantId, amount: amount.toFixed(2),
    transaction_param: code, return_url: returnUrlFor(returnUrl, code),
  });
  return `https://my.click.uz/services/pay/?${q.toString()}`;
};

/** Ответ Click. Prepare — merchant_prepare_id, Complete — merchant_confirm_id (числа). */
const reply = (p, error, extra = {}) => ({
  click_trans_id: Number(p.click_trans_id) || 0,
  merchant_trans_id: String(p.merchant_trans_id ?? ''),
  ...extra,
  error, error_note: NOTE[String(error)] || 'Error',
});

/** Обязательные поля и проверки до базы: формат, action, подпись, свой service_id. → код ошибки или 0. */
const precheck = (p, cfg) => {
  if (!cfg?.ready) return ERR.BAD_REQUEST;
  const action = String(p.action ?? '');
  const need = ['click_trans_id', 'service_id', 'merchant_trans_id', 'amount', 'action', 'sign_time', 'sign_string'];
  if (action === '1') need.push('merchant_prepare_id');
  if (need.some(k => String(p[k] ?? '').trim() === '')) return ERR.BAD_REQUEST;
  if (!signOk(p, cfg.secretKey)) return ERR.SIGN;
  if (action !== '0' && action !== '1') return ERR.ACTION;
  if (String(p.service_id) !== cfg.serviceId) return ERR.BAD_REQUEST;
  if (!/^\d{1,20}$/.test(String(p.click_trans_id))) return ERR.BAD_REQUEST;
  if (Number.isNaN(amountSum(p.amount))) return ERR.AMOUNT;
  return ERR.OK;
};

module.exports = { CLICK_SECRETS, ERR, NOTE, clickConfig, signOf, signOk, amountSum, returnUrlFor, payUrlOf, reply, precheck, CODE_RE };
