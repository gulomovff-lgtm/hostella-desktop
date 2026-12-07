// Шале SHALEUZ — hostel3 (владелец 05.12.2026). Расчёт должен совпадать с quote() сайта шале.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ch = require('../functions/chalet.js');
const cfg = ch.chaletConfig({});

test('настройки по умолчанию: 4 дома, выходная цена ×1.25 с округлением до 10 000', () => {
  assert.deepEqual(Object.keys(cfg.chalets), ['chalet1', 'chalet2', 'chalet3', 'chalet4']);
  assert.deepEqual(Object.values(cfg.chalets).map(c => c.weekendPrice), [4000000, 4250000, 4250000, 4630000]);
  assert.equal(cfg.checkInHour, 15); assert.equal(cfg.checkOutHour, 12);
  assert.equal(cfg.depositAmount, 1000000); assert.equal(cfg.maxNights, 21);
  // свои цены из hostelConfig.hostel3 перекрывают заглушки
  assert.equal(ch.chaletConfig({ hostel3: { chalets: { chalet1: { price: 1000000 } } } }).chalets.chalet1.weekendPrice, 1250000);
});

test('ночи и выходные: пятница и суббота', () => {
  assert.deepEqual(ch.nightsOf('2026-12-18', '2026-12-21'), ['2026-12-18', '2026-12-19', '2026-12-20']);
  assert.deepEqual(['2026-12-18', '2026-12-19', '2026-12-20'].map(ch.isWeekendNight), [true, true, false]); // пт, сб, вс
});

test('цена: будни + выходные, скидка от 5 ночей, предложение, допуслуги', () => {
  // Хвоя, пт-вс: 2 выходные (4 000 000) + 1 будняя (3 200 000)
  const a = ch.quoteChalet(cfg, { chaletId: 'chalet1', checkIn: '2026-12-18', checkOut: '2026-12-21', guests: 4 });
  assert.equal(a.total, 11200000); assert.equal(a.nights, 3); assert.equal(a.prepay, 3360000); assert.equal(a.deposit, 1000000);
  // 5 ночей пн-сб (Кедр): 4 будних ×3 400 000 + пт 4 250 000 = 17 850 000; −10% (1 790 000) = 16 060 000
  const b = ch.quoteChalet(cfg, { chaletId: 'chalet2', checkIn: '2026-12-14', checkOut: '2026-12-19', guests: 2 });
  assert.equal(b.total, 16060000);
  // + offer 5% от 16 060 000 = 803 000 → 800 000; + завтрак 2×5×120 000 + купель 450 000
  const c = ch.quoteChalet(cfg, { chaletId: 'chalet2', checkIn: '2026-12-14', checkOut: '2026-12-19', guests: 2, promo: 'offer', extras: ['bf', 'tub', 'bf', 'zzz'] });
  assert.equal(c.total, 16060000 - 800000 + 1200000 + 450000);
  assert.deepEqual(c.extras, ['bf', 'tub']);
  assert.equal(c.lines.reduce((s, l) => s + l.amount, 0), c.total, 'строки расчёта складываются в итог');
});

test('ошибки: даты, гости, мин. ночей, неизвестный дом', () => {
  const q = (o, today) => ch.quoteChalet(cfg, { chaletId: 'chalet1', checkIn: '2026-12-18', checkOut: '2026-12-20', guests: 2, ...o }, today).error;
  assert.equal(q({ checkOut: '2026-12-18' }), 'bad_dates');
  assert.equal(q({ checkOut: '2027-01-30' }), 'bad_dates', 'больше 21 ночи');
  assert.equal(q({}, '2026-12-19'), 'bad_dates', 'заезд в прошлом');
  assert.equal(q({ guests: 7 }), 'too_many_guests');
  assert.equal(q({ chaletId: 'chalet9' }), 'bad_request');
  assert.equal(ch.quoteChalet(ch.chaletConfig({ hostel3: { minNightsWeekend: 2 } }), { chaletId: 'chalet1', checkIn: '2026-12-18', checkOut: '2026-12-19', guests: 2 }).error, 'min_nights');
});

test('занятость: ночи по Ташкенту, бронь и живущие, выехавшие не занимают', () => {
  const stays = [
    { roomId: 'chalet1', status: 'booking', checkInDate: ch.stayIso('2026-12-18', 15), checkOutDate: ch.stayIso('2026-12-20', 12) },
    { roomId: 'chalet1', status: 'checked_out', checkInDate: ch.stayIso('2026-12-10', 15), checkOutDate: ch.stayIso('2026-12-12', 12) },
    { roomId: 'chalet2', status: 'active', checkInDate: '2026-12-05T10:00:00.000Z', checkOutDate: '2026-12-06T07:00:00.000Z' },
  ];
  const b = ch.busyNights(stays, '', '', Date.parse('2026-12-05T12:00:00Z')); // дата закреплена: живущий после срока держит и «сегодня»
  assert.deepEqual(b.chalet1, ['2026-12-18', '2026-12-19']);
  assert.deepEqual(b.chalet2, ['2026-12-05']);
  assert.equal(ch.overlaps(['2026-12-19', '2026-12-20'], b.chalet1), true);
  assert.equal(ch.overlaps(['2026-12-20', '2026-12-21'], b.chalet1), false, 'заезд в день выезда — можно');
  assert.equal(ch.stayIso('2026-12-18', 15), '2026-12-18T10:00:00.000Z');
});

test('телефон и код брони', () => {
  assert.equal(ch.normPhone('90 123-45-67'), '+998901234567');
  assert.equal(ch.normPhone('+998 90 123 45 67'), '+998901234567');
  assert.equal(ch.normPhone('12'), null);
  assert.match(ch.bookingCode(), /^SH-[A-HJ-NP-Z2-9]{6}$/);
});

test('функции подключены, CORS — только сайт шале, бот — секрет', () => {
  const fs = require('node:fs');
  const src = fs.readFileSync(new URL('../functions/chaletFunctions.js', import.meta.url), 'utf8');
  assert.ok(src.includes('SHALE_BOT_TOKEN'), 'бот шале — секрет, не в базе');
  assert.ok(src.includes("'https://myshale.uz'") && !src.includes("Allow-Origin', '*'"));
  assert.ok(src.includes('runTransaction'), 'пересечение — в транзакции');
  assert.ok(fs.readFileSync(new URL('../functions/index.js', import.meta.url), 'utf8').includes('require("./chaletFunctions")'));
});

test('касса считает как сервер: цена дома, заглушки, занятость', async () => {
  const ui = await import('../src/utils/chalet.js');
  // заглушки кассы = заглушки сервера
  for (const [id, c] of Object.entries(ch.DEFAULTS.chalets)) {
    assert.equal(ui.CHALET_DEFAULTS.chalets[id].price, c.price);
    assert.equal(ui.CHALET_DEFAULTS.chalets[id].name, c.name);
  }
  assert.equal(ui.CHALET_DEFAULTS.depositAmount, ch.DEFAULTS.depositAmount);
  // сумма за дом: как quoteChalet без допуслуг и промо
  const hc = { hostel3: { chalets: ch.DEFAULTS.chalets } };
  for (const [room, inD, n] of [['chalet1', '2026-12-18', 3], ['chalet2', '2026-12-14', 5], ['chalet4', '2026-12-21', 7]]) {
    const prices = ui.housePrices({ id: room }, hc);
    const srv = ch.quoteChalet(cfg, { chaletId: room, checkIn: inD, checkOut: ui.addDays(inD, n), guests: 2 });
    assert.equal(ui.houseTotal(prices, inD, n).total, srv.total, `${room} ${inD} ×${n}`);
  }
  // занятость: дом занят группой (главный + спутник), своя бронь не мешает
  const gs = [
    { id: 'm', roomId: 'chalet1', status: 'active', chaletGroupId: 'ch_m', checkInDate: ui.stayIso('2026-12-18', 15), checkOutDate: ui.stayIso('2026-12-20', 12), fullName: 'A' },
    { id: 'c', roomId: 'chalet1', status: 'active', chaletGroupId: 'ch_m', chaletCompanion: true, checkInDate: ui.stayIso('2026-12-18', 15), checkOutDate: ui.stayIso('2026-12-20', 12) },
    { id: 'b', roomId: 'chalet1', status: 'booking', checkInDate: ui.stayIso('2026-12-22', 15), checkOutDate: ui.stayIso('2026-12-23', 12) },
  ];
  assert.equal(ui.houseConflict(gs, 'chalet1', '2026-12-19', 2)?.id, 'm');
  assert.equal(ui.houseConflict(gs, 'chalet1', '2026-12-20', 2), null, 'заезд в день выезда');
  assert.equal(ui.houseConflict(gs, 'chalet1', '2026-12-22', 1, ['b']), null, 'своя бронь');
  assert.deepEqual(ui.groupOf(gs, gs[1]).map(g => g.id), ['m', 'c'], 'главный первым');
});

test('заселение дома: счёт у главного, спутники с ценой 0, выселение и продление всего дома', () => {
  const fs = require('node:fs');
  const src = fs.readFileSync(new URL('../src/hooks/useGuestActions.js', import.meta.url), 'utf8');
  assert.ok(src.includes('const handleChaletCheckIn'));
  assert.ok(/chaletCompanion: true[\s\S]{0,200}totalPrice: 0, pricePerNight: 0/.test(src), 'спутник без цены');
  assert.ok(src.includes('выселение главного выселяет весь дом'));
  assert.ok(src.includes('продление дома — спутники'));
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  assert.ok(/CHALET_HIDDEN_NAV = \['registrations', 'pricePerms'/.test(app), 'меню шале без e-mehmon и понижения цены');
  // Короткое меню шале (владелец 05.12.2026): хостельные разделы и «Группа / Аренда / Лист» скрыты
  for (const id of ['manualstay', 'referrals', 'bookings', 'clients', 'debts', 'act:group', 'act:rental', 'act:sheet']) {
    assert.ok(app.includes(`'${id}'`), `в шале скрыт раздел ${id}`);
  }
  assert.ok(app.includes('<ChaletCheckInModal'));
});
