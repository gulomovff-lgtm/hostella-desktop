// Удаление сотрудника (владелец 30.11.2026): документ users остаётся с deleted,
// чтобы отчёты показывали имя; входа у удалённого нет.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('удаление сотрудника не стирает документ users', () => {
  const s = read('src/hooks/useShiftActions.js');
  const fn = s.slice(s.indexOf('const handleDeleteUser'), s.indexOf('const handleChangePassword'));
  assert.ok(fn.includes('deleted: true'));
  assert.ok(fn.includes('login: `deleted_${id}`'), 'логин освобождается');
  assert.ok(!/deleteDoc\(doc\(db, \.\.\.PUBLIC_DATA_PATH, 'users'/.test(fn), 'документ не удаляется');
});

test('сервер не пускает удалённого', () => {
  const s = read('functions/index.js');
  assert.ok(s.includes("const userDoc = usersSnap.docs.find(d => !d.data()?.deleted &&"));
  assert.ok(s.includes("const actorDoc = usersSnap.docs.find(d => !d.data()?.deleted &&"));
});

test('удалённого нет во входе и в выборе людей, имя с пометкой', () => {
  const app = read('src/App.jsx');
  assert.ok(app.includes('users={activeUsersList}'));
  assert.ok(app.includes("userDeletedMark"));
  assert.ok(read('src/components/Views/StaffView.jsx').includes('!u.deleted'));
  assert.ok(read('src/components/Views/TasksView.jsx').includes('!u.deleted'));
});

test('кассир заселяет бронь из истории клиента', () => {
  const s = read('src/components/Modals/ClientHistoryModal.jsx');
  assert.ok(s.includes('(isCashier && booking)'));
});
