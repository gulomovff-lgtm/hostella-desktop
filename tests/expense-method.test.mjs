// Тип расхода и фильтр отчёта «Наличные» (владелец 30.12.2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { expenseMethod, splitExpenses, expensesByCategory, canChangeMethod, rowForMethod } from '../src/utils/expenseMethod.js';

test('старый расход без типа — наличные', () => {
  assert.equal(expenseMethod({}), 'cash');
  assert.equal(expenseMethod({ method: 'transfer' }), 'transfer');
});

test('разбивка по типу и разделам', () => {
  const list = [{ category: 'Вода', amount: 100 }, { category: 'Вода', amount: '50', method: 'transfer' }, { category: 'Газ', amount: 500, method: 'transfer' }];
  assert.deepEqual(splitExpenses(list), { cash: 100, transfer: 550, cashCount: 1, transferCount: 2, total: 650 });
  assert.deepEqual(expensesByCategory(list).map((c) => [c.name, c.cash, c.transfer, c.total]), [['Газ', 0, 500, 500], ['Вода', 100, 50, 150]]);
});

test('тип меняется только у расходов не из кассы кассира', () => {
  const users = [{ id: 'c1', role: 'cashier' }, { id: 'a1', role: 'admin' }];
  assert.equal(canChangeMethod({ staffId: 'c1' }, users), false);
  assert.equal(canChangeMethod({ staffId: 'c1', skipCashbox: true }, users), true);
  assert.equal(canChangeMethod({ staffId: 'a1' }, users), true);
  assert.equal(canChangeMethod({ staffId: 'auto' }, users), true);
  assert.equal(canChangeMethod({ staffId: 'a1', category: 'Возврат' }, users), false);
});

test('фильтр «Наличные»: только наличный приход и наличный расход', () => {
  const income = { type: 'income', method: 'cash', amount: 80 };
  const split = { type: 'income', method: 'split', amount: 100, cash: 60, card: 40, qr: 0 };
  const card = { type: 'income', method: 'card', amount: 70 };
  assert.equal(rowForMethod(income, 'cash'), income);
  assert.equal(rowForMethod(card, 'cash'), null);
  assert.equal(rowForMethod(split, 'cash').amount, 60);
  assert.equal(rowForMethod(split, 'cash')._full, split);
  assert.equal(rowForMethod(split, 'card').amount, 40);
  assert.equal(rowForMethod(split, ''), split);
  assert.equal(rowForMethod({ type: 'income', method: 'transfer', amount: 90, cash: 0, card: 0, qr: 0 }, 'transfer').amount, 90);
  assert.equal(rowForMethod({ type: 'expense', method: 'transfer', amount: 5 }, 'cash'), null);
  assert.ok(rowForMethod({ type: 'expense', amount: 5 }, 'cash'));
  assert.equal(rowForMethod({ type: 'cash_to_terminal', method: 'cash', amount: 5 }, 'card'), null);
});
