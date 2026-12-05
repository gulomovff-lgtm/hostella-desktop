// Шале: бронь с сайта держит даты 5 часов до подтверждения оплатой; занятость одна на сервере и в кассе.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as cli from '../src/utils/chalet.js';
const require = createRequire(import.meta.url);
const srv = require('../functions/chalet.js');
const { bookingCard, lockStays } = require('../functions/chaletFunctions.js')._test;

const NOW = Date.parse('2026-12-05T10:00:00Z'); // 15:00 по Ташкенту
const iso = (s) => new Date(Date.parse(s)).toISOString();
const site = (o = {}) => ({
  id: 'b1', status: 'booking', source: 'shaleuz', roomId: 'chalet1', roomNumber: '01 Хвоя', bookingCode: 'SH-ABCDEF',
  fullName: 'TOSHEV ALI', phone: '+998901234567', guestsCount: 4, totalPrice: 6400000, prepayPlanned: 1920000, days: 2,
  checkInDate: srv.stayIso('2026-12-10', 15), checkOutDate: srv.stayIso('2026-12-12', 12),
  holdUntil: iso('2026-12-05T15:00:00Z'), ...o,
});

for (const [name, m] of [['сервер', srv], ['касса', cli]]) {
  test(`${name}: бронь держит даты до holdUntil, потом даты свободны`, () => {
    assert.equal(m.occupies(site(), NOW), true);
    assert.equal(m.occupies(site(), Date.parse('2026-12-05T15:00:00Z')), false, 'ровно в срок — уже свободно');
    assert.equal(m.occupies(site({ confirmedAt: iso('2026-12-05T12:00:00Z') }), Date.parse('2026-12-09T00:00:00Z')), true, 'подтверждённая не истекает');
    assert.equal(m.occupies(site({ holdUntil: undefined }), Date.parse('2026-12-09T00:00:00Z')), true, 'бронь персонала без срока');
    assert.equal(m.occupies(site({ status: 'cancelled', cancelReason: 'unpaid' }), NOW), false);
    assert.equal(m.occupies(site({ deleted: true }), NOW), false);
  });

  test(`${name}: состояние брони`, () => {
    assert.equal(m.bookingState(site(), NOW), 'hold');
    assert.equal(m.bookingState(site(), Date.parse('2026-12-06T00:00:00Z')), 'expired');
    assert.equal(m.bookingState(site({ status: 'cancelled', cancelReason: 'unpaid' }), NOW), 'expired');
    assert.equal(m.bookingState(site({ status: 'cancelled', cancelReason: 'rejected' }), NOW), 'cancelled');
    assert.equal(m.bookingState(site({ confirmedAt: 'x' }), NOW), 'confirmed');
    assert.equal(m.bookingState(site({ status: 'active' }), NOW), 'living');
    assert.equal(m.bookingState(site({ status: 'checked_out' }), NOW), 'done');
    assert.equal(m.bookingState(null, NOW), 'unknown');
  });

  test(`${name}: живущий, не выехавший в срок, держит и сегодняшнюю ночь`, () => {
    const g = { id: 'a', status: 'active', roomId: 'chalet1', checkInDate: srv.stayIso('2026-12-02', 15), checkOutDate: srv.stayIso('2026-12-04', 12) };
    assert.deepEqual(m.stayNights(g, NOW), ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
    const ok = { ...g, checkOutDate: srv.stayIso('2026-12-07', 12) };
    assert.deepEqual(m.stayNights(ok, NOW), ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    // Выезд сегодня в 12:00, ещё не выехал в 15:00 — сегодняшняя ночь занята
    const today = { ...g, checkOutDate: srv.stayIso('2026-12-05', 12) };
    assert.ok(m.stayNights(today, NOW).includes('2026-12-05'));
    // Выезд сегодня, но время ещё не пришло (утро) — сегодняшнюю ночь можно продавать
    assert.ok(!m.stayNights(today, Date.parse('2026-12-05T04:00:00Z')).includes('2026-12-05'));
  });

  test(`${name}: пересечение — по ночам, выезд и заезд в один день не мешают`, () => {
    const stays = [site()];
    assert.ok(m.conflictOf(stays, 'chalet1', ['2026-12-11'], NOW));
    assert.equal(m.conflictOf(stays, 'chalet1', ['2026-12-12', '2026-12-13'], NOW), null, 'заезд в день выезда');
    assert.equal(m.conflictOf(stays, 'chalet1', ['2026-12-09'], NOW), null, 'выезд в день заезда');
    assert.equal(m.conflictOf(stays, 'chalet2', ['2026-12-11'], NOW), null, 'другой дом');
    assert.equal(m.conflictOf(stays, 'chalet1', ['2026-12-11'], NOW, ['b1']), null, 'своя бронь');
    assert.equal(m.conflictOf(stays, 'chalet1', ['2026-12-11'], Date.parse('2026-12-06T00:00:00Z')), null, 'бронь истекла');
  });
}

test('касса и сервер считают занятость одинаково на сотне случайных записей', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const st = ['booking', 'active', 'checked_out', 'cancelled'];
  for (let i = 0; i < 200; i++) {
    const a = `2026-12-${String(1 + Math.floor(rnd() * 20)).padStart(2, '0')}`;
    const n = 1 + Math.floor(rnd() * 5);
    const g = {
      id: 'g' + i, roomId: 'chalet' + (1 + Math.floor(rnd() * 2)), status: st[Math.floor(rnd() * 4)],
      checkInDate: srv.stayIso(a, 15), checkOutDate: srv.stayIso(cli.addDays(a, n), 12),
      ...(rnd() < 0.5 ? { holdUntil: new Date(NOW + (rnd() - 0.5) * 2 * 36e5 * 6).toISOString() } : {}),
      ...(rnd() < 0.3 ? { confirmedAt: 'x' } : {}),
    };
    const now = NOW + Math.floor(rnd() * 5 * 864e5);
    assert.equal(cli.occupies(g, now), srv.occupies(g, now), `occupies #${i}`);
    assert.deepEqual(cli.stayNights(g, now), srv.stayNights(g, now), `nights #${i}`);
    assert.equal(cli.bookingState(g, now), srv.bookingState(g, now), `state #${i}`);
  }
});

test('busyNights не показывает истёкшую бронь и показывает ждущую оплаты', () => {
  assert.deepEqual(srv.busyNights([site()], '', '', NOW), { chalet1: ['2026-12-10', '2026-12-11'] });
  assert.deepEqual(srv.busyNights([site()], '', '', Date.parse('2026-12-06T00:00:00Z')), {});
});

test('срок удержания: 5 часов по умолчанию, из настроек 1..48', () => {
  assert.equal(srv.holdUntilFrom({}, NOW), iso('2026-12-05T15:00:00Z'));
  assert.equal(srv.holdUntilFrom({ holdHours: 2 }, NOW), iso('2026-12-05T12:00:00Z'));
  assert.equal(srv.holdUntilFrom({ holdHours: 999 }, NOW), new Date(NOW + 48 * 36e5).toISOString());
  assert.equal(cli.CHALET_DEFAULTS.holdHours, srv.DEFAULTS.holdHours);
});

test('код брони: SH- и 6 знаков без похожих символов, разные', () => {
  const codes = new Set(Array.from({ length: 500 }, () => srv.bookingCode()));
  assert.equal(codes.size, 500);
  for (const c of codes) assert.match(c, /^SH-[A-HJ-NP-Z2-9]{6}$/);
});

test('карточка бота: гостю без телефона, персоналу с телефоном; срок в часах Ташкента', () => {
  const guest = bookingCard(site(), { now: NOW });
  assert.match(guest, /SH-ABCDEF/);
  assert.match(guest, /ждёт оплаты/);
  assert.match(guest, /до <b>20:00<\/b>/);
  assert.ok(!guest.includes('+998901234567'));
  assert.ok(!guest.includes('ALI'), 'гостю — только первое слово имени');
  const staff = bookingCard(site(), { staff: true, now: NOW });
  assert.ok(staff.includes('+998901234567'));
  assert.match(bookingCard(site(), { now: Date.parse('2026-12-06T00:00:00Z') }), /снята/);
  assert.match(bookingCard(null), /не найдена/);
  assert.ok(!bookingCard(site({ fullName: '<b>x' }), { staff: true, now: NOW }).includes('<b>x'), 'HTML экранируется');
});

test('календарь замка: только занимающие дом записи', () => {
  const stays = [site(), site({ id: 'b2', status: 'cancelled' }), site({ id: 'b3', roomId: 'chalet2' })];
  assert.deepEqual(lockStays(stays, 'chalet1', NOW), { b1: { in: '2026-12-10', out: '2026-12-12' } });
});
