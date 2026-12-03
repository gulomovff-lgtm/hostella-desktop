// Отчёт о приходе отдельным ботом (владелец 03.12.2026)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { incomeMessage, hostelAllowed, shiftTotals, cashboxBlock, shiftCloseMessage } = require('../functions/incomeReport.js');
import { computeShiftReport } from '../src/utils/shiftReport.js';

test('заселение с оплатой: заголовок, гость, комната, сумма по способам, сутки, кассир', () => {
  const msg = incomeMessage({
    purpose: 'checkin', guestName: 'IVANOV <b>', roomNumber: '4', hostelId: 'hostel1',
    amount: 150000, cash: 100000, card: 50000, days: 2, untilDate: '2026-12-05T07:00:00.000Z',
    date: '2026-12-03T10:15:00.000Z', comment: 'IVANOV <b>',
  }, 'Nargiza');
  assert.match(msg, /Заселение и оплата/);
  assert.match(msg, /IVANOV &lt;b&gt;/, 'имя экранировано');
  assert.match(msg, /Хостел №1 · комн\. 4/);
  assert.match(msg, /150 000 сум<\/b> \(нал 100 000 · карта 50 000\)/);
  assert.match(msg, /2 сут\., до 05\.12/);
  assert.match(msg, /Nargiza · 03\.12 15:15/, 'время по Ташкенту');
  assert.ok(!/📝/.test(msg), 'комментарий = имя — не дублируем');
});

test('продление, долг, баланс, услуги — свои заголовки', () => {
  assert.match(incomeMessage({ purpose: 'extend', amount: 1, date: '2026-12-03T00:00:00Z' }), /Продление/);
  assert.match(incomeMessage({ purpose: 'extend', amount: 1, extendDays: 3, untilDate: '2026-12-06T07:00:00Z' }), /\+3 сут\., до 06\.12/);
  assert.match(incomeMessage({ purpose: 'debt', amount: 1 }), /Погашение долга/);
  assert.match(incomeMessage({ type: 'balance_topup', amount: 1, method: 'card' }), /Пополнение баланса[\s\S]*\(карта\)/);
  assert.match(incomeMessage({ purpose: 'service', amount: 1 }), /Услуги/);
  assert.match(incomeMessage({ purpose: 'booking', amount: 1 }), /Залог по брони/);
});

test('не приход — не шлём', () => {
  assert.equal(incomeMessage({ type: 'cash_to_terminal', amount: 500000 }), null);
  assert.equal(incomeMessage({ purpose: 'checkin', amount: 0 }), null);
  assert.equal(incomeMessage(null), null);
});

test('функция подключена и токен — секрет, а не из базы', () => {
  const fs = require('node:fs');
  const src = fs.readFileSync(new URL('../functions/incomeBotFunctions.js', import.meta.url), 'utf8');
  assert.ok(src.includes("secrets: ['INCOME_BOT_TOKEN']"));
  assert.ok(src.includes('.onCreate('));
  assert.ok(fs.readFileSync(new URL('../functions/index.js', import.meta.url), 'utf8').includes('require("./incomeBotFunctions")'));
});

test('только выбранные филиалы (владелец: только Ниёзбек йули 39 — hostel2)', () => {
  assert.equal(hostelAllowed({ hostelId: 'hostel2' }, ['hostel2']), true);
  assert.equal(hostelAllowed({ hostelId: 'hostel1' }, ['hostel2']), false);
  assert.equal(hostelAllowed({ hostelId: '' }, ['hostel2']), false, 'без филиала не шлём');
  assert.equal(hostelAllowed({ hostelId: 'hostel1' }, []), true, 'пусто — все');
  const src = require('node:fs').readFileSync(new URL('../functions/incomeBotFunctions.js', import.meta.url), 'utf8');
  assert.ok(src.includes('hostelAllowed(p, bs.settings.incomeBotHostels)'));
});

test('касса смены на сервере = окно закрытия смены (computeShiftReport)', () => {
  const user = { id: 'u1', login: 'nargiza', lastShiftEnd: '2026-12-02T04:00:00.000Z' };
  const payments = [
    { staffId: 'u1', date: '2026-12-02T05:00:00.000Z', amount: 150000, cash: 100000, card: 50000 },
    { staffId: 'nargiza', date: '2026-12-02T06:00:00.000Z', amount: 80000, method: 'cash' },
    { staffId: 'u1', date: '2026-12-02T07:00:00.000Z', amount: 90000, method: 'qr' },
    { staffId: 'u1', date: '2026-12-02T08:00:00.000Z', amount: 40000, transfer: 40000, transferTo: 'ООО' },
    { staffId: 'u2', date: '2026-12-02T06:30:00.000Z', amount: 999000, method: 'cash' },
    { staffId: 'u1', date: '2026-12-01T06:30:00.000Z', amount: 777000, method: 'cash' },
  ];
  const expenses = [
    { staffId: 'u1', date: '2026-12-02T09:00:00.000Z', amount: 30000, category: 'Хозтовары' },
    { staffId: 'u1', date: '2026-12-02T09:30:00.000Z', amount: 20000, category: 'Возврат' },
    { staffId: 'u1', date: '2026-12-02T09:40:00.000Z', amount: 50000, category: 'Яндекс', skipCashbox: true },
  ];
  const opening = { cash: 200000, card: 10000, qr: 0, transfer: 0, refunds: 0, expenses: 15000 };
  const web = computeShiftReport(user, payments, expenses, opening);
  const srv = shiftTotals(user, payments, expenses, { from: user.lastShiftEnd, opening });
  assert.equal(srv.cashInHand, web.cashInHand);
  assert.equal(srv.total, web.totalRevenue);
  assert.equal(srv.cashboxExpenses, web.cashboxExpenses);
  assert.equal(srv.refunds, web.totalRefunds);
  assert.equal(srv.count, 4);
  // до оплаты в 06:00 включительно: 200 000 + 100 000 + 80 000 − 15 000
  assert.equal(shiftTotals(user, payments, expenses, { from: user.lastShiftEnd, upTo: '2026-12-02T06:00:00.000Z', opening }).cashInHand, 365000);
});

test('строка кассы и отчёт о закрытии смены', () => {
  const b0 = { cashInHand: 160000, card: 0, qr: 0, transfer: 0, total: 160000 };
  const b1 = { cashInHand: 160000, card: 80000, qr: 0, transfer: 0, total: 240000 };
  const blk = cashboxBlock(b0, b1);
  assert.match(blk, /Касса смены/);
  assert.match(blk, /Наличные на руках: 160 000\n/, 'не изменилось — без стрелки');
  assert.match(blk, /Терминал: 0 → <b>80 000<\/b>/);
  assert.match(blk, /Итого приход: 160 000 → <b>240 000<\/b>/);
  assert.ok(!/Перевод/.test(blk), 'перевода не было — строки нет');
  const t = shiftTotals({ id: 'u1' }, [{ staffId: 'u1', date: '2026-12-02T05:00:00Z', amount: 100000, method: 'cash' }], [], { from: '2026-12-02T00:00:00Z' });
  const msg = shiftCloseMessage({ staffName: 'Nargiza', hostelId: 'hostel2', from: '2026-12-02T04:00:00Z', to: '2026-12-03T04:00:00Z' }, t);
  assert.match(msg, /Смена закрыта/);
  assert.match(msg, /Nargiza · Хостел №2/);
  assert.match(msg, /Итого приход: 100 000<\/b> \(1 опл\.\)/);
  assert.match(msg, /Наличные на руках: 100 000/);
  assert.match(shiftCloseMessage({ handedTo: 'Dilafruz', to: '2026-12-03T04:00:00Z' }, t), /Смена передана[\s\S]*Принял: Dilafruz[\s\S]*Передано наличными/);
  const src = require('node:fs').readFileSync(new URL('../functions/incomeBotFunctions.js', import.meta.url), 'utf8');
  assert.ok(src.includes('exports.incomeBotShiftClose'));
});
