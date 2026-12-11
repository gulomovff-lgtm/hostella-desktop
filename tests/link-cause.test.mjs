/** Чей обрыв связи: касса, провайдер или сервер (сводка ошибок 10.12.2026). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLinkTracker } from '../src/utils/linkCause.js';

const run = async ({ offline = false, probe, minutes }) => {
  const out = [];
  const t = createLinkTracker({ report: (...a) => out.push(a), isOffline: () => offline, probe: async () => probe });
  let now = 1_000_000;
  await t.note(false, now);
  const end = now + minutes * 60_000;
  while (now < end) { now += 10_000; await t.tick(now); }
  const noInternet = t.noInternet();
  await t.note(true, now);
  return { out, noInternet };
};

test('провайдер пропал, роутер работает — это не «сервер не отвечал»', async () => {
  const { out, noInternet } = await run({ probe: false, minutes: 8 });
  assert.equal(noInternet, true);
  assert.equal(out.length, 1, 'без тревоги посреди обрыва');
  assert.equal(out[0][1], 'internet.provider');
  assert.match(out[0][2], /провайдера 8 мин/);
  assert.equal(out[0][4].severity, 'warning');
});

test('касса без сети', async () => {
  const { out } = await run({ offline: true, probe: true, minutes: 3 });
  assert.equal(out[0][1], 'internet.offline');
});

test('интернет есть, сервер молчит 5 минут — тревога сразу, в конце без второй', async () => {
  const { out, noInternet } = await run({ probe: true, minutes: 8 });
  assert.equal(noInternet, false);
  assert.deepEqual(out.map(x => [x[1], x[4].severity]), [['firestore.unreachable', 'critical'], ['firestore.unreachable', 'warning']]);
});

test('короче минуты — не пишем', async () => {
  assert.equal((await run({ probe: true, minutes: 0.5 })).out.length, 0);
});
