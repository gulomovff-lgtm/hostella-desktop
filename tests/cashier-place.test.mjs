// Ссылки в программу и место кассира (utils/cashierPlace.js, владелец 05.12.2026)
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
globalThis.localStorage = mem();
globalThis.sessionStorage = mem();
let replaced = null;
globalThis.window = { history: { replaceState: (_a, _b, url) => { replaced = url; } } };

const P = await import('../src/utils/cashierPlace.js');

test('parseLink: только известные параметры и безопасные значения', () => {
  assert.deepEqual(P.parseLink('?booking=SH-AB12'), { booking: 'SH-AB12' });
  assert.deepEqual(P.parseLink('?tab=rooms&hostel=hostel3&x=1'), { tab: 'rooms', hostel: 'hostel3' });
  assert.equal(P.parseLink('?booking=<script>'), null);
  assert.equal(P.parseLink(''), null);
  assert.equal(P.parseLink('?preview=login-new'), null);
});

test('captureLink: ссылка переживает вход, адрес очищается, чужие параметры остаются', () => {
  const link = P.captureLink({ search: '?booking=SH-AB12&preview=login-new', pathname: '/', hash: '' }, 1000);
  assert.deepEqual(link, { booking: 'SH-AB12' });
  assert.equal(replaced, '/?preview=login-new');
  assert.deepEqual(P.takeLink(2000), { booking: 'SH-AB12' });
  assert.equal(P.takeLink(2000), null, 'ссылка открывается один раз');
});

test('takeLink: старая ссылка (больше 30 минут) не открывается', () => {
  P.captureLink({ search: '?guest=g1', pathname: '/', hash: '' }, 0);
  assert.equal(P.takeLink(P.LINK_TTL_MS + 1), null);
});

test('findLinked: по id, по коду брони без учёта регистра, живая бронь главнее', () => {
  const gs = [
    { id: 'a', bookingCode: 'SH-1', status: 'cancelled' },
    { id: 'b', bookingCode: 'SH-1', status: 'booking' },
    { id: 'c', bookingCode: 'SH-2', status: 'active', chaletCompanion: true },
    { id: 'd', bookingCode: 'SH-2', status: 'active' },
  ];
  assert.equal(P.findLinked(gs, 'sh-1').id, 'b');
  assert.equal(P.findLinked(gs, 'SH-2').id, 'd');
  assert.equal(P.findLinked(gs, 'a').id, 'a');
  assert.equal(P.findLinked(gs, 'nope'), null);
});

test('место кассира: у каждого своё, живёт 12 часов, выход стирает', () => {
  P.savePlace('ali', { tab: 'calendar', modal: { type: 'expense', category: '' } }, 1000);
  P.savePlace('vali', { tab: 'rooms' }, 1000);
  assert.equal(P.loadPlace('ali', 2000).tab, 'calendar');
  assert.equal(P.loadPlace('vali', 2000).tab, 'rooms');
  assert.equal(P.loadPlace('ali', 1000 + P.PLACE_TTL_MS + 1), null);
  P.clearPlace('ali');
  assert.equal(P.loadPlace('ali', 2000), null);
});

test('modalPlace: какое окно открыто', () => {
  assert.deepEqual(P.modalPlace({ checkInModal: { open: true, room: { id: 'r1' }, bedId: 2, date: null, bookingId: null } }),
    { type: 'checkin', roomId: 'r1', bedId: 2, date: '', bookingId: '' });
  assert.deepEqual(P.modalPlace({ checkInModal: { open: false }, guestDetailsModal: { open: true, guest: { id: 'g' }, initialView: 'extend' } }),
    { type: 'guest', guestId: 'g', view: 'extend' });
  assert.deepEqual(P.modalPlace({ checkInModal: {}, guestDetailsModal: {}, expenseModal: true, expenseModalCategory: 'Вода' }), { type: 'expense', category: 'Вода' });
  assert.equal(P.modalPlace({ checkInModal: {}, guestDetailsModal: {} }), null);
});
