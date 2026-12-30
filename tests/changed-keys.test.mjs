import test from 'node:test';
import assert from 'node:assert/strict';
import { changedKeys } from '../src/utils/changedKeys.js';

test('сохранение настроек не трогает тарифы, выключенные в другом месте', () => {
  const opened = { appName: 'A', pricing: { specials: [{ id: 'n', enabled: true }] }, autoLogoutMin: 0 };
  const form = { ...opened, autoLogoutMin: 15 };
  const patch = changedKeys(opened, form);
  assert.deepEqual(patch, { autoLogoutMin: 15 });
  const live = { ...opened, pricing: { specials: [{ id: 'n', enabled: false }] } };
  assert.equal({ ...live, ...patch }.pricing.specials[0].enabled, false);
});
test('изменённые списки и новые поля попадают в сохранение, пустые — нет', () => {
  assert.deepEqual(changedKeys({ a: [1] }, { a: [1, 2], b: 0, c: undefined }), { a: [1, 2], b: 0 });
  assert.deepEqual(changedKeys({ a: { x: 1 } }, { a: { x: 1 } }), {});
});
