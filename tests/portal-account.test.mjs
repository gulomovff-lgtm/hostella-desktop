import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { accountAlerts, parseAccount, parseSum } from '../src/utils/portalAccount.js';
const m = createRequire(import.meta.url)('../electron/emehmonAutofill.js');

const SAMPLE = { status: 'ok', overdue: '1\u00a0200\u00a0000,50', current: '1\u00a0230\u00a0000,75', expected: '2\u00a0000\u00a0000,00',
  expectedPeriod: '06.12.2026 – 05.01.2027', deposit: 'Deposit: 150 000.00 UZS / SHARTNOMA № 1T INN: 00000000000000', months: '1 oyga' };

test('суммы портала во всех видах записи', () => {
  assert.equal(parseSum('150 000.00 UZS'), 150000);
  assert.equal(parseSum('1,234,567.50'), 1234567.5);
  assert.equal(parseSum('110 000'), 110000);
  assert.equal(parseSum('—'), 0);
});
test('ответ в формате портала: долг, пеня, срок, депозит без номера договора', () => {
  assert.deepEqual(parseAccount(SAMPLE), { overdue: 1200000.5, penalty: 30000.25, current: 1230000.75, expected: 2000000, dueDate: '2027-01-05', deposit: 150000, months: 1 });
});
test('напоминание о платеже — за неделю, без долга и с запасом депозита молчим', () => {
  const acc = parseAccount(SAMPLE);
  assert.deepEqual(accountAlerts(acc, '2026-12-27'), ['overdue', 'deposit']);
  assert.deepEqual(accountAlerts(acc, '2026-12-29'), ['overdue', 'due', 'deposit']);
  assert.deepEqual(accountAlerts(acc, '2027-01-06'), ['overdue', 'deposit']);
  assert.deepEqual(accountAlerts(parseAccount({ deposit: 'Deposit: 900 000.00', months: '6 oyga' }), '2026-12-29'), []);
});

const roomRun = async ({ rowRoom = '2', blocked = '0', success = true, room = '3' } = {}) => {
  const calls = []; let modal = false, ok = false, selected = [];
  const row = { id: 7, passport_numb: 'AA1', room: rowRoom, id_hotel: 1 };
  const node = { querySelectorAll: () => [] };
  const el = (o) => ({ offsetParent: {}, dispatchEvent() {}, getAttribute: () => null, getClientRects: () => [1], ...o });
  const opt = (v) => el({ value: v, text: v + ' - standart', textContent: v + ' - standart', getAttribute: () => (v === room ? blocked : '0') });
  const go = el({ textContent: 'Ko‘chirish', click() { calls.push('move:' + sel.value); modal = false; ok = success; } });
  const sel = el({ options: [opt('2'), opt('3'), opt('13')], value: '', closest: () => ({ querySelectorAll: () => [go] }) });
  const rows = (q) => q ? { data: () => selected } : { every(f) { f.call({ data: () => row, node: () => node }); }, count: () => 1, deselect() { selected = []; } };
  const table = { rows, row: () => ({ select() { selected = [row]; } }), page: { info: () => ({ recordsDisplay: 1 }) }, settings: () => [{}], ajax: { json: () => ({}), reload: (f) => f() } };
  const $ = Object.assign(() => ({ DataTable: () => table, val() { return this; }, trigger() {} }), { fn: { DataTable: {} } });
  const icon = el({ textContent: '' });
  const document = {
    getElementById: (id) => id === 'move-room' ? el({ click() { calls.push('open'); modal = true; } }) : id === 'id_room' ? (modal ? sel : null) : null,
    querySelector: (q) => (ok && /swal2-success/.test(q) ? icon : null), querySelectorAll: () => [],
  };
  const window = { jQuery: $ };
  const ctx = { window, document, location: { pathname: '/listok' }, getComputedStyle: () => ({ visibility: 'visible' }), Event: class {}, setTimeout: (f) => setTimeout(f, 0) };
  const res = await new vm.Script(m.buildRoomChangeScript({ passport: 'AA1', room })).runInNewContext(ctx);
  return { status: res.status, calls };
};
test('переселение кнопкой портала: одна комната, точное совпадение, без лишних нажатий', async () => {
  assert.deepEqual(await roomRun(), { status: 'done', calls: ['open', 'move:3'] });
  assert.deepEqual(await roomRun({ rowRoom: '3' }), { status: 'done', calls: [] }, 'уже в нужной комнате');
  assert.deepEqual(await roomRun({ blocked: '1' }), { status: 'portal_error', calls: ['open'] }, 'мест нет — не нажимаем');
  assert.deepEqual(await roomRun({ success: false }), { status: 'submit_unconfirmed', calls: ['open', 'move:3'] });
});
test('скрипт долга собирается и только читает', () => {
  const src = m.buildAccountInfoScript();
  new vm.Script(src);
  assert.ok(src.includes('/\\d/.test') && src.includes('/\\s+/g'));
  assert.ok(!/click|fetch|submit/.test(src));
});
