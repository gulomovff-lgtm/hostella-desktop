// Сайт и бот получают те же тарифы, что видит касса, и ничего лишнего.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { specialsOf, specialActive, planPrice, plansOf } from '../src/utils/stayPlans.js';
const { publicTariffs } = createRequire(import.meta.url)('../functions/lib/publicTariffs.js');
const NOW = new Date(2026, 11, 30, 12).getTime();

const night = { id: 'n', name: 'Ночной заезд', nameUz: 'Tungi kirish', hostelIds: ['hostel2'], price: 50000, fromHour: 23, toHour: 7, localOnly: true, enabled: true };
const CASES = {
  'не сохранено': {},
  'выключен': { pricing: { plans: plansOf({}), specials: [{ ...night, enabled: false }] } },
  'новый и пустой': { pricing: { plans: plansOf({}), specials: [night, { ...night, id: 'd', hostelIds: ['hostel1', 'hostel2'], fromHour: 10, toHour: 18, localOnly: false, price: 40000 }, { ...night, id: 'z', price: 0 }] } },
  'список пуст': { pricing: { plans: plansOf({}), specials: [] } },
};

for (const [name, cfg] of Object.entries(CASES)) {
  test(`тарифы сайта = тарифы кассы: ${name}`, () => {
    const pub = publicTariffs(cfg, NOW);
    assert.deepEqual(pub.specials.map((s) => [s.id, s.price, s.fromHour, s.toHour, s.localOnly, s.hostels]),
      specialsOf(cfg).filter(specialActive).map((s) => [s.id, s.price, s.fromHour, s.toHour, s.localOnly, s.hostelIds]));
    for (const [side, country] of [['local', ''], ['foreign', 'Россия']]) for (const plan of ['room', 'full']) {
      assert.equal(pub.hostels.hostel2[side][plan], planPrice('hostel2', plan, country, new Date(NOW), cfg));
    }
    assert.equal(pub.hostels.hostel1, null);
  });
}

test('наружу не уходит ничего, кроме цен', () => {
  const pub = publicTariffs({ priceApprovalChatIds: ['1'], pricing: { base: { hostel1: { default: 1 } }, specials: [{ ...night, name: '<b>x</b>', note: 'secret' }] } }, NOW);
  assert.deepEqual(Object.keys(pub), ['hostels', 'specials']);
  assert.ok(!JSON.stringify(pub).match(/secret|priceApproval|base|</));
});
