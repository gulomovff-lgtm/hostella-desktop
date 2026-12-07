// Онлайн-оплата предоплаты шале через Click: подпись, коды ошибок, идемпотентность (functions/click.js,
// clickPrepare / clickComplete / payStatusOf в functions/chaletFunctions.js). База — заглушка в памяти.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
const require = createRequire(import.meta.url);
const click = require('../functions/click.js');
const srv = require('../functions/chalet.js');
const { clickPrepare, clickComplete, payStatusOf } = require('../functions/chaletFunctions.js')._test;
const { FieldValue } = createRequire(new URL('../functions/index.js', import.meta.url))('firebase-admin/firestore');

const BASE = 'artifacts/hostella-multi-v4/public/data';
const CFG = click.clickConfig({ CLICK_SERVICE_ID: '111', CLICK_MERCHANT_ID: '222', CLICK_MERCHANT_USER_ID: '333', CLICK_SECRET_KEY: 'sekret' });
const NOW = Date.parse('2026-12-07T10:00:00Z');
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');

// ── Заглушка Firestore: doc/collection/where/get, транзакции, FieldValue.delete ──
const isDel = (v) => v && typeof v.isEqual === 'function' && v.isEqual(FieldValue.delete());
function fakeDb(seed = {}) {
  const data = new Map(Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]));
  let auto = 0;
  const docRef = (path) => ({ __doc: true, path, id: path.split('/').pop(), get: async () => snap(path) });
  const snap = (path) => ({ exists: data.has(path), id: path.split('/').pop(), ref: docRef(path),
    data: () => (data.has(path) ? structuredClone(data.get(path)) : undefined) });
  const run = (col, filters) => ({ docs: [...data.keys()]
    .filter(k => k.startsWith(col + '/') && !k.slice(col.length + 1).includes('/'))
    .map(snap).filter(x => filters.every(([f, v]) => x.data()[f] === v)) });
  const query = (col, filters = []) => ({ col, filters,
    where: (f, _op, v) => query(col, [...filters, [f, v]]), limit: () => query(col, filters), get: async () => run(col, filters) });
  const apply = (path, obj, merge) => {
    const next = { ...(merge && data.has(path) ? data.get(path) : {}) };
    for (const [k, v] of Object.entries(obj)) { if (isDel(v)) delete next[k]; else next[k] = structuredClone(v); }
    data.set(path, next);
  };
  return {
    data,
    doc: docRef,
    collection: (col) => ({ ...query(col), doc: (id) => docRef(`${col}/${id || 'auto' + (++auto)}`),
      add: async (o) => { const r = docRef(`${col}/auto${++auto}`); apply(r.path, o); return r; } }),
    runTransaction: async (fn) => {
      const writes = [];
      const out = await fn({
        get: async (r) => (r.__doc ? snap(r.path) : run(r.col, r.filters)),
        set: (r, o, opt) => writes.push(() => apply(r.path, o, opt?.merge)),
        update: (r, o) => writes.push(() => apply(r.path, o, true)),
      });
      writes.forEach(w => w());
      return out;
    },
  };
}

const booking = (o = {}) => ({
  hostelId: 'hostel3', status: 'booking', source: 'shaleuz', roomId: 'chalet1', roomNumber: '01 Хвоя', bookingCode: 'SH-ABCDEF',
  fullName: 'TOSHEV ALI', phone: '+998901234567', guestsCount: 4, totalPrice: 6400000, prepayPlanned: 1920000, days: 2,
  checkInDate: srv.stayIso('2026-12-10', 15), checkOutDate: srv.stayIso('2026-12-12', 12),
  holdUntil: '2026-12-07T12:00:00.000Z', amountPaid: 0, paidCash: 0, paidCard: 0, paidQR: 0, ...o,
});
const seedDb = (o = {}, extra = {}) => fakeDb({ [`${BASE}/guests/g1`]: booking(o), ...extra });
const signed = (p) => ({ ...p, sign_string: click.signOf(p, 'sekret') });
const prep = (o = {}) => signed({ click_trans_id: '9001', service_id: '111', click_paydoc_id: '555', merchant_trans_id: 'SH-ABCDEF',
  amount: '1920000.00', action: '0', error: '0', error_note: 'Success', sign_time: '2026-12-07 15:00:00', ...o });
const comp = (prepareId, o = {}) => signed({ click_trans_id: '9001', service_id: '111', click_paydoc_id: '555', merchant_trans_id: 'SH-ABCDEF',
  merchant_prepare_id: String(prepareId), amount: '1920000.00', action: '1', error: '0', error_note: 'Success', sign_time: '2026-12-07 15:01:00', ...o });

test('подпись Click: формула Prepare и Complete, проверка без учёта регистра', () => {
  const p = prep();
  assert.equal(p.sign_string, md5('9001' + '111' + 'sekret' + 'SH-ABCDEF' + '1920000.00' + '0' + '2026-12-07 15:00:00'));
  const c = comp(7);
  assert.equal(c.sign_string, md5('9001' + '111' + 'sekret' + 'SH-ABCDEF' + '7' + '1920000.00' + '1' + '2026-12-07 15:01:00'));
  assert.equal(click.signOk({ ...p, sign_string: p.sign_string.toUpperCase() }, 'sekret'), true);
  assert.equal(click.signOk({ ...p, amount: '1920001.00' }, 'sekret'), false);
  assert.equal(click.signOk(p, 'other'), false);
});

test('ссылка на оплату: только когда Click подключён; return_url — сайт шале или страница по коду', () => {
  assert.equal(click.payUrlOf(click.clickConfig({}), 'SH-ABCDEF', 1920000), null, 'секретов нет — ссылки нет');
  assert.equal(click.payUrlOf(click.clickConfig({ CLICK_SERVICE_ID: '-', CLICK_MERCHANT_ID: '-', CLICK_SECRET_KEY: '-' }), 'SH-ABCDEF', 1), null, '«-» = не подключено');
  const u = new URL(click.payUrlOf(CFG, 'SH-ABCDEF', 1920000, 'https://myshale.uz/booking/x?paid=1'));
  assert.equal(u.origin + u.pathname, 'https://my.click.uz/services/pay/');
  assert.deepEqual(Object.fromEntries(u.searchParams), { service_id: '111', merchant_id: '222', amount: '1920000.00',
    transaction_param: 'SH-ABCDEF', return_url: 'https://myshale.uz/booking/x?paid=1' });
  assert.equal(new URL(click.payUrlOf(CFG, 'SH-ABCDEF', 5, 'https://evil.example/')).searchParams.get('return_url'), 'https://myshale.uz/booking?paid=SH-ABCDEF');
  assert.equal(new URL(click.payUrlOf(CFG, 'SH-ABCDEF', 5)).searchParams.get('return_url'), 'https://myshale.uz/booking?paid=SH-ABCDEF');
  assert.equal(click.payUrlOf(CFG, 'SH-ABCDEF', 0), null);
});

test('Prepare: успех продлевает срок брони, повтор — тот же merchant_prepare_id', async () => {
  const db = seedDb();
  const r = await clickPrepare(db, prep(), CFG, NOW);
  assert.deepEqual(r, { click_trans_id: 9001, merchant_trans_id: 'SH-ABCDEF', merchant_prepare_id: 1, error: 0, error_note: 'Success' });
  const g = db.data.get(`${BASE}/guests/g1`);
  assert.equal(g.holdUntil, '2026-12-07T12:00:00.000Z', 'срок и так дальше +30 мин — не укорачиваем');
  assert.equal(db.data.get(`${BASE}/clickTransactions/9001`).status, 'prepared');
  const again = await clickPrepare(db, prep(), CFG, NOW);
  assert.equal(again.merchant_prepare_id, 1);
  assert.equal(again.error, 0);
  // срок почти истёк — продлеваем на 30 мин
  const db2 = seedDb({ holdUntil: '2026-12-07T10:05:00.000Z' });
  await clickPrepare(db2, prep(), CFG, NOW);
  assert.equal(db2.data.get(`${BASE}/guests/g1`).holdUntil, '2026-12-07T10:30:00.000Z');
});

test('Prepare: коды ошибок', async () => {
  const off = click.clickConfig({});
  assert.equal((await clickPrepare(seedDb(), prep(), off, NOW)).error, -8, 'Click не подключён');
  assert.equal((await clickPrepare(seedDb(), { ...prep(), sign_string: 'x'.repeat(32) }, CFG, NOW)).error, -1);
  assert.equal((await clickPrepare(seedDb(), prep({ action: '5' }), CFG, NOW)).error, -3);
  assert.equal((await clickPrepare(seedDb(), prep({ amount: '1000.00' }), CFG, NOW)).error, -2);
  assert.equal((await clickPrepare(seedDb(), prep({ merchant_trans_id: 'SH-ZZZZZZ' }), CFG, NOW)).error, -5);
  assert.equal((await clickPrepare(seedDb({ holdUntil: '2026-12-07T09:00:00.000Z' }), prep(), CFG, NOW)).error, -5, 'срок вышел');
  assert.equal((await clickPrepare(seedDb({ status: 'cancelled', cancelReason: 'rejected' }), prep(), CFG, NOW)).error, -5);
  assert.equal((await clickPrepare(seedDb({ confirmedAt: '2026-12-07T09:00:00.000Z', holdUntil: undefined }), prep(), CFG, NOW)).error, -4);
  assert.equal((await clickPrepare(seedDb(), prep({ service_id: '999' }), CFG, NOW)).error, -8, 'чужой service_id');
  const { sign_time, ...noTime } = prep(); void sign_time;
  assert.equal((await clickPrepare(seedDb(), noTime, CFG, NOW)).error, -8, 'нет поля');
});

test('Complete: оплата записана переводом «онлайн Click», бронь подтверждена, повтор — тот же ответ', async () => {
  const db = seedDb({}, {
    [`${BASE}/settings/shiftLocks`]: { hostel3: { shiftId: 's1', staffId: 'k1', staffName: 'Кассир' } },
    [`${BASE}/shifts/s1`]: { staffId: 'k1', staffName: 'Кассир' },
  });
  const { merchant_prepare_id: pid } = await clickPrepare(db, prep(), CFG, NOW);
  const r = await clickComplete(db, comp(pid), CFG, NOW + 60e3);
  assert.deepEqual(r.res, { click_trans_id: 9001, merchant_trans_id: 'SH-ABCDEF', merchant_confirm_id: 1, error: 0, error_note: 'Success' });
  assert.equal(r.done.amount, 1920000);
  assert.equal(r.done.cashier, 'Кассир');
  const g = db.data.get(`${BASE}/guests/g1`);
  assert.ok(g.confirmedAt);
  assert.equal(g.holdUntil, undefined);
  assert.equal(g.amountPaid, 1920000);
  assert.equal(g.paidTransfer, 1920000);
  const pay = [...db.data.entries()].find(([k]) => k.startsWith(`${BASE}/payments/`))[1];
  assert.equal(pay.method, 'click');
  assert.equal(pay.transfer, 1920000);
  assert.equal(pay.cash, 0);
  assert.equal(pay.staffId, 'k1');
  assert.match(pay.comment, /онлайн Click/);
  assert.equal(db.data.get(`${BASE}/clickTransactions/9001`).status, 'completed');
  // повтор того же Complete: тот же ответ, вторую оплату не пишем
  const again = await clickComplete(db, comp(pid), CFG, NOW + 120e3);
  assert.deepEqual(again.res, r.res);
  assert.equal(again.done, null);
  assert.equal([...db.data.keys()].filter(k => k.startsWith(`${BASE}/payments/`)).length, 1);
  // после оплаты новый Prepare по этой брони — уже оплачено
  assert.equal((await clickPrepare(db, prep({ click_trans_id: '9002' }), CFG, NOW)).error, -4);
});

test('Complete: нет открытой смены — оплата на «click»; коды ошибок', async () => {
  const db = seedDb();
  const { merchant_prepare_id: pid } = await clickPrepare(db, prep(), CFG, NOW);
  assert.equal((await clickComplete(db, comp(pid + 5), CFG, NOW)).res.error, -6, 'чужой prepare_id');
  assert.equal((await clickComplete(db, comp(pid, { click_trans_id: '7777' }), CFG, NOW)).res.error, -6);
  assert.equal((await clickComplete(db, comp(pid, { amount: '1.00' }), CFG, NOW)).res.error, -2);
  assert.equal((await clickComplete(db, { ...comp(pid), sign_string: '0'.repeat(32) }, CFG, NOW)).res.error, -1);
  const ok = await clickComplete(db, comp(pid), CFG, NOW);
  assert.equal(ok.res.error, 0);
  const pay = [...db.data.entries()].find(([k]) => k.startsWith(`${BASE}/payments/`))[1];
  assert.equal(pay.staffId, 'click');
});

test('Complete: Click сообщил ошибку — аннулируем (-9), бронь не трогаем; повтор тоже -9', async () => {
  const db = seedDb();
  const { merchant_prepare_id: pid } = await clickPrepare(db, prep(), CFG, NOW);
  const r = await clickComplete(db, comp(pid, { error: '-5017', error_note: 'Insufficient funds' }), CFG, NOW);
  assert.equal(r.res.error, -9);
  assert.equal(r.failed, null, 'обычный отказ банка — персоналу не тревожим');
  assert.equal(db.data.get(`${BASE}/clickTransactions/9001`).status, 'cancelled');
  assert.equal(db.data.get(`${BASE}/guests/g1`).confirmedAt, undefined);
  assert.equal((await clickComplete(db, comp(pid), CFG, NOW)).res.error, -9);
});

test('Complete: бронь уже подтвердили по-другому — -4 (Click вернёт деньги), отменили — -9, персоналу тревога', async () => {
  const db = seedDb();
  const { merchant_prepare_id: pid } = await clickPrepare(db, prep(), CFG, NOW);
  const g = db.data.get(`${BASE}/guests/g1`);
  db.data.set(`${BASE}/guests/g1`, { ...g, confirmedAt: '2026-12-07T10:00:30.000Z' });
  const r = await clickComplete(db, comp(pid), CFG, NOW + 60e3);
  assert.equal(r.res.error, -4);
  assert.deepEqual(r.failed, { code: 'SH-ABCDEF', why: 'already_paid' });

  const db2 = seedDb();
  const { merchant_prepare_id: pid2 } = await clickPrepare(db2, prep(), CFG, NOW);
  const g2 = db2.data.get(`${BASE}/guests/g1`);
  db2.data.set(`${BASE}/guests/g1`, { ...g2, status: 'cancelled', cancelReason: 'rejected' });
  const r2 = await clickComplete(db2, comp(pid2), CFG, NOW + 60e3);
  assert.equal(r2.res.error, -9);
  assert.equal(r2.failed.why, 'booking_cancelled');
  assert.equal([...db2.data.keys()].filter(k => k.startsWith(`${BASE}/payments/`)).length, 0);
});

test('Complete: снятую за неуплату бронь оживляет, если даты свободны', async () => {
  const db = seedDb();
  const { merchant_prepare_id: pid } = await clickPrepare(db, prep(), CFG, NOW);
  const g = db.data.get(`${BASE}/guests/g1`);
  db.data.set(`${BASE}/guests/g1`, { ...g, status: 'cancelled', cancelReason: 'unpaid' });
  const r = await clickComplete(db, comp(pid), CFG, NOW + 60e3);
  assert.equal(r.res.error, 0);
  const after = db.data.get(`${BASE}/guests/g1`);
  assert.equal(after.status, 'booking');
  assert.equal(after.cancelReason, undefined);
});

test('статус оплаты для сайта: без персональных данных', async () => {
  const db = seedDb();
  assert.deepEqual(await payStatusOf(db, 'SH-ABCDEF'), { ok: true, paid: false, confirmed: false });
  assert.deepEqual(await payStatusOf(db, 'sh-abcdef'), { ok: true, paid: false, confirmed: false });
  assert.deepEqual(await payStatusOf(db, 'SH-ZZZZZZ'), { ok: false });
  assert.deepEqual(await payStatusOf(db, '<script>'), { ok: false });
  const { merchant_prepare_id: pid } = await clickPrepare(db, prep(), CFG, NOW);
  await clickComplete(db, comp(pid), CFG, NOW);
  assert.deepEqual(await payStatusOf(db, 'SH-ABCDEF'), { ok: true, paid: true, confirmed: true });
});
