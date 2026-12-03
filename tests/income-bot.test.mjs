// Отчёт о приходе отдельным ботом (владелец 03.12.2026)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { incomeMessage, hostelAllowed } = require('../functions/incomeReport.js');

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
  assert.ok(src.includes('hostelAllowed(p, settings.incomeBotHostels)'));
});
