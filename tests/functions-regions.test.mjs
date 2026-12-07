// Зеркало функций в Европе (07.12.2026): HTTP и callable — в us-central1 и europe-west1,
// расписания и триггеры базы — только в europe-west1 (в двух регионах сработали бы дважды).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'hostella-app-a1e07';
const fns = require('../functions/index.js');

test('HTTP и callable — в обоих регионах, расписания и триггеры — в одном', () => {
  let http = 0, single = 0;
  for (const [name, fn] of Object.entries(fns)) {
    const ep = fn.__endpoint;
    const isHttp = !!(ep.httpsTrigger || ep.callableTrigger);
    const regions = ep.region || ['us-central1'];
    if (isHttp) { http++; assert.deepEqual(regions, ['us-central1', 'europe-west1'], name); }
    else { single++; assert.deepEqual(regions, ['europe-west1'], `${name}: расписание/триггер — только в Европе, рядом с базой`); }
  }
  assert.ok(http >= 20 && single >= 6, `http ${http}, остальные ${single}`);
});
