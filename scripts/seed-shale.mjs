// Шале (hostel3): заводит 4 дома и настройки филиала.
//
//   node scripts/seed-shale.mjs            — только показать, что будет записано
//   node scripts/seed-shale.mjs --apply    — записать (только по решению владельца)
//
// Пишет (база hostella, artifacts/hostella-multi-v4/public/data):
//   rooms/chalet1..chalet4      — дом на maxGuests мест (до 6); бронь занимает дом целиком,
//                                 счёт один на дом (у главного гостя);
//   settings/hostelConfig.hostel3 — часы, залог, цены домов, допуслуги (сливается, остальное не трогает);
//   settings/telegram.shale     — получатели бота шале (пустой список, только если поля ещё нет).
// Повторный запуск безопасен: перезаписывает те же поля теми же значениями.
// Вход — учётная запись firebase-tools (`firebase login`).
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import path from 'node:path';

const require = createRequire(import.meta.url);
const chalet = require('../functions/chalet.js');
const APPLY = process.argv.includes('--apply');
// --name=Шале — название филиала (перекрывает сохранённое)
const NAME = (process.argv.find(a => a.startsWith('--name=')) || '').slice(7);

const auth = require(path.join(execSync('npm root -g').toString().trim(), 'firebase-tools', 'lib', 'auth.js'));
const token = (await auth.getAccessToken(auth.getGlobalDefaultAccount().tokens.refresh_token, [])).access_token;
const H = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
const DOCS = 'https://firestore.googleapis.com/v1/projects/hostella-app-a1e07/databases/hostella/documents/artifacts/hostella-multi-v4/public/data';

const enc = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
  return { stringValue: String(v) };
};
const patch = async (docPath, data, fields) => {
  const mask = (fields || Object.keys(data)).map(f => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&');
  const r = await fetch(`${DOCS}/${docPath}?${mask}`, {
    method: 'PATCH', headers: H,
    body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])) }),
  });
  if (!r.ok) throw new Error(`${docPath}: ${r.status} ${(await r.text()).slice(0, 200)}`);
};

const D = chalet.DEFAULTS;
const now = new Date();
const rooms = Object.entries(D.chalets).map(([id, c]) => ({
  id,
  data: {
    hostelId: 'hostel3', kind: 'chalet', number: c.name, capacity: c.capacity, maxGuests: c.capacity,
    occupied: 0, price: c.price, prices: { lower: c.price, upper: c.price },
    weekendPrice: chalet.weekendOf(c.price), updatedAt: now,
  },
}));
const hostel3 = {
  name: D.name, address: '', phone: '', logoUrl: '', active: true,
  checkInHour: D.checkInHour, checkOutHour: D.checkOutHour, autoCheckoutEnabled: false,
  minNightsWeekend: D.minNightsWeekend, maxNights: D.maxNights, depositAmount: D.depositAmount, prepayShare: D.prepayShare, holdHours: D.holdHours,
  chalets: Object.fromEntries(Object.entries(D.chalets).map(([id, c]) => [id, { ...c, weekendPrice: chalet.weekendOf(c.price) }])),
  extras: D.extras,
};

console.log(APPLY ? 'ЗАПИСЬ' : 'ПРОСМОТР (ничего не пишем; --apply — записать)');
// Уже заведённое не трогаем: дом, который есть, пропускаем; настройки шале дополняем недостающим
const exists = async (p) => (await fetch(`${DOCS}/${p}`, { headers: H })).status === 200;
for (const r of rooms) {
  r.skip = await exists(`rooms/${r.id}`);
  console.log(`rooms/${r.id}:`, r.data.number, `· ${r.data.price} / вых. ${r.data.weekendPrice} · до ${r.data.maxGuests} гостей`, r.skip ? '— уже есть, не трогаем' : '— новый');
}
const hc = await (await fetch(`${DOCS}/settings/hostelConfig`, { headers: H })).json();
const dec = (v) => v == null ? v : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]))
  : 'arrayValue' in v ? (v.arrayValue.values || []).map(dec) : 'integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? v.doubleValue
  : 'booleanValue' in v ? v.booleanValue : 'nullValue' in v ? null : (v.stringValue ?? v.timestampValue);
const own = hc.fields?.hostel3 ? dec(hc.fields.hostel3) : null;
if (own) {
  console.log('settings/hostelConfig.hostel3 уже есть — дополняем недостающее, своё не меняем');
  Object.assign(hostel3, own, {
    chalets: { ...hostel3.chalets, ...(own.chalets || {}) },
    extras: { ...hostel3.extras, ...(own.extras || {}) },
    name: NAME || own.name || hostel3.name,
  });
}
console.log('settings/hostelConfig.hostel3:', JSON.stringify({ ...hostel3, chalets: '…', extras: Object.keys(hostel3.extras) }));

const tg = await (await fetch(`${DOCS}/settings/telegram`, { headers: H })).json();
const hasShale = !!tg.fields?.shale;
console.log('settings/telegram.shale:', hasShale ? 'уже есть — не трогаем' : 'будет { chatIds: [], active: true }');

if (APPLY) {
  for (const r of rooms) if (!r.skip) await patch(`rooms/${r.id}`, r.data);
  await patch('settings/hostelConfig', { hostel3 }, ['hostel3']);
  if (!hasShale) await patch('settings/telegram', { shale: { chatIds: [], active: true } }, ['shale']);
  console.log('Готово.');
}
