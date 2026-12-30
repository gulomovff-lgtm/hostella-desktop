/**
 * Чем оплачен расход: наличные или перечисление (владелец 30.12.2026).
 * Тип указывает админ; у кассира расход всегда из кассы, то есть наличными.
 * Записи без поля method — старые, считаются наличными.
 * Без React и Firestore — покрыто тестами (tests/expense-method.test.mjs).
 */
import { paymentMethods } from './cashierTimeline.js';

export const EXPENSE_METHODS = ['cash', 'transfer'];
export const expenseMethod = (e) => (e?.method === 'transfer' ? 'transfer' : 'cash');

const sumOf = (e) => parseInt(e?.amount) || 0;

/** { cash, transfer, cashCount, transferCount, total } по списку расходов. */
export function splitExpenses(list = [], amount = sumOf) {
  const r = { cash: 0, transfer: 0, cashCount: 0, transferCount: 0, total: 0 };
  for (const e of list || []) {
    const m = expenseMethod(e), a = amount(e);
    r[m] += a; r[`${m}Count`] += 1; r.total += a;
  }
  return r;
}

/** По разделам: [{ name, cash, transfer, total, count }] — от большего к меньшему. */
export function expensesByCategory(list = [], other = '—') {
  const m = new Map();
  for (const e of list || []) {
    const name = e.category || other;
    const v = m.get(name) || { name, cash: 0, transfer: 0, total: 0, count: 0 };
    const a = sumOf(e);
    v[expenseMethod(e)] += a; v.total += a; v.count += 1;
    m.set(name, v);
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}

/**
 * Можно ли менять тип у записи: только расходы не из кассы кассира. Расход
 * кассира вычтен из наличных его смены — сделать его перечислением значило бы
 * разойтись с уже сданной кассой.
 */
export const canChangeMethod = (e, users = []) => {
  if (!e || e.category === 'Возврат') return false;
  if (e.skipCashbox || e.staffId === 'auto') return true;
  const u = (users || []).find((x) => x.id === e.staffId || x.login === e.staffId);
  return u?.role === 'admin' || u?.role === 'super';
};

/**
 * Запись отчёта при выбранном способе: null — не относится; иначе сама запись
 * или её часть этим способом. Смешанная оплата (наличные + терминал) входит
 * в «Наличные» только своей наличной частью. Исходная запись — в _full: по ней
 * идут правка и удаление.
 */
export function rowForMethod(row, method) {
  if (!method) return row;
  if (row.type === 'expense') return expenseMethod(row) === method ? row : null;
  if (row.type === 'cash_to_terminal') return method === 'cash' ? row : null;
  const parts = paymentMethods(row);
  // Разбивки в записи нет (поля способов нулевые) — смотрим на сам способ
  if (!Object.values(parts).some(v => v > 0)) return row.method === method ? row : null;
  const part = parts[method] || 0;
  if (!part) return null;
  return part === sumOf(row) && row.method === method ? row : { ...row, amount: part, method, _full: row };
}
