import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBedsData, bedStats } from '../src/utils/roomBeds.js';

const NOW = new Date(2026, 8, 28, 15, 0);
const at = (d, h = 12) => new Date(2026, 8, d, h, 0).toISOString();

test('места: гость, бронь на сегодня, бронь позже, свободно', () => {
    const room = { id: 'r', capacity: 4 };
    const guests = [
        { id: 'a', bedId: '1', status: 'active', checkInDate: at(26, 14), checkOutDate: at(30) },       // живёт
        { id: 'b', bedId: '2', status: 'booking', checkInDate: at(28, 14), checkOutDate: at(30) },      // бронь сегодня
        { id: 'c', bedId: '3', status: 'booking', checkInDate: at(30, 14), checkOutDate: at(31) },      // бронь через 2 дня
    ];
    const beds = buildBedsData(room, guests, NOW);
    assert.deepEqual(beds.map(b => b.status), ['occupied', 'booking', 'free_limited', 'free']);
    const s = bedStats(beds);
    assert.equal(s.free, 2, 'бронь на сегодня место занимает, бронь позже — нет');
    assert.equal(s.booking, 1);
    assert.equal(s.freeLimited, 1);
    assert.equal(s.occ, 1);
});

test('места: просрочка < 28 ч занимает место, дольше — нет; аренда — всё занято; доп. место', () => {
    const room = { id: 'r', capacity: 3 };
    const beds = buildBedsData(room, [
        { id: 'a', bedId: '1', status: 'active', checkInDate: at(25, 14), checkOutDate: at(28, 12) },  // просрочил на 3 ч
        { id: 'b', bedId: '2', status: 'active', checkInDate: at(20, 14), checkOutDate: at(26, 12) },  // просрочил на 2+ суток
        { id: 'x', bedId: 'extra', status: 'active', checkInDate: at(27, 14), checkOutDate: at(30) },  // доп. место
    ], NOW);
    const s = bedStats(beds);
    assert.equal(beds[0].status, 'timeout');
    assert.equal(beds[1].status, 'free');
    assert.equal(s.free, 2);
    assert.equal(s.occ, 2, 'просрочка + доп. место');
    assert.equal(bedStats(buildBedsData({ id: 'r', capacity: 4, rental: { active: true } }, [], NOW)).rented, 4);
    assert.equal(bedStats(buildBedsData({ id: 'r', capacity: 4, rental: { active: true } }, [], NOW)).free, 0);
});

test('несколько гостей на доп. месте «extra» — у каждого своя карточка (03.12.2026)', () => {
    const room = { id: 'r', capacity: 2 };
    const beds = buildBedsData(room, [
        { id: 'a', bedId: '1', status: 'active', checkInDate: at(27, 14), checkOutDate: at(30) },
        { id: 'x', bedId: 'extra', status: 'active', checkInDate: at(27, 14), checkOutDate: at(30) },
        { id: 'y', bedId: 'extra', status: 'active', checkInDate: at(28, 10), checkOutDate: at(30) },
    ], NOW);
    const extras = beds.filter(b => b.isExtra);
    assert.equal(extras.length, 2, 'оба на доп. месте видны');
    assert.deepEqual(extras.map(b => b.guest.id).sort(), ['x', 'y']);
    assert.equal(new Set(beds.map(b => b.id)).size, beds.length, 'ключи карточек разные');
});

test('выехал с кровати — живущий на доп. месте переходит на неё', async () => {
    const { extraToFreedBed } = await import('../src/utils/roomBeds.js');
    const room = { id: 'r', capacity: 2 };
    const freed = { id: 'a', roomId: 'r', bedId: '1', status: 'active' };
    const base = [
        freed,
        { id: 'b', roomId: 'r', bedId: '2', status: 'active', checkInDate: at(26, 14), checkOutDate: at(30) },
        { id: 'y', roomId: 'r', bedId: 'extra', status: 'active', checkInDate: at(28, 10), checkOutDate: at(30) },
        { id: 'x', roomId: 'r', bedId: '9', status: 'active', checkInDate: at(27, 14), checkOutDate: at(30), contractWorker: true },
    ];
    const pick = extraToFreedBed(room, freed, base, NOW);
    assert.equal(pick.guest.id, 'x', 'раньше заехавший');
    assert.equal(pick.bedId, '1');
    // кровать уже занята другим живущим — никого не двигаем
    assert.equal(extraToFreedBed(room, freed, [...base, { id: 'z', roomId: 'r', bedId: '1', status: 'active', checkInDate: at(28, 14) }], NOW), null);
    // на кровать бронь раньше, чем он уедет — следующий кандидат
    const withBooking = [...base, { id: 'k', roomId: 'r', bedId: '1', status: 'booking', checkInDate: at(29, 14), checkOutDate: at(31) }];
    assert.equal(extraToFreedBed(room, freed, withBooking, NOW), null, 'оба уезжают 30-го — бронь с 29-го мешает обоим');
    // выехал с доп. места — кровать не освобождалась
    assert.equal(extraToFreedBed(room, { ...freed, bedId: 'extra' }, base, NOW), null);
    // никого на доп. месте
    assert.equal(extraToFreedBed(room, freed, base.slice(0, 2), NOW), null);
});
