// Распознавание паспорта через API ChatGPT (functions/passportOcr.js) и допуслуги/завтраки шале.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { extrasQuote, breakfastsOn, CHALET_DEFAULTS } from '../src/utils/chalet.js';
const require = createRequire(import.meta.url);
const { parseMrz, normalizeResult, checkDigit } = require('../functions/passportOcr.js')._test;
const ch = require('../functions/chalet.js');

const NOW = new Date('2026-12-05T10:00:00Z');
// Образцы ICAO 9303 (государство UTO — учебное)
const TD3 = ['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', 'L898902C36UTO7408122F1204159ZE184226B<<<<<10'];
const TD1 = ['I<UTOD231458907<<<<<<<<<<<<<<<', '7408122F1204159UTO<<<<<<<<<<<6', 'ERIKSSON<<ANNA<MARIA<<<<<<<<<<'];

test('контрольная цифра MRZ', () => {
  assert.equal(checkDigit('L898902C3'), 6);
  assert.equal(checkDigit('740812'), 2);
});

test('MRZ паспорта (TD3): номер, рождение, пол, срок, имя', () => {
  assert.deepEqual(parseMrz(TD3, NOW), {
    docType: 'passport', passport: 'L898902C3', nationality: 'UTO', birthDate: '1974-08-12',
    sex: 'F', expiryDate: '2012-04-15', fullName: 'ERIKSSON ANNA MARIA',
  });
});

test('MRZ ID-карты (TD1)', () => {
  const r = parseMrz(TD1, NOW);
  assert.equal(r.passport, 'D23145890');
  assert.equal(r.birthDate, '1974-08-12');
  assert.equal(r.fullName, 'ERIKSSON ANNA MARIA');
  assert.equal(r.docType, 'id_card');
});

test('MRZ с ошибкой в номере не принимается', () => {
  const bad = [TD3[0], 'L898902C46UTO7408122F1204159ZE184226B<<<<<10'];
  assert.equal(parseMrz(bad, NOW), null);
});

test('век даты рождения: 05 → 2005, 74 → 1974', () => {
  const b = 'AB12345670UZB0501013M3001019<<<<<<<<<<<<<<00';
  const line2 = b.slice(0, 9) + checkDigit(b.slice(0, 9)) + b.slice(10, 19) + checkDigit('050101') + b.slice(20);
  const r = parseMrz(['P<UZBTOSHEV<<ALI<<<<<<<<<<<<<<<<<<<<<<<<<<<<', line2], NOW);
  assert.equal(r.birthDate, '2005-01-01');
});

test('ответ модели: MRZ важнее визуального, мусор отбрасывается', () => {
  const { data, source } = normalizeResult({
    docType: 'passport', fullName: 'eriksson anna maria', passport: 'L898 9O2C3', birthDate: '1974-13-40',
    nationality: 'uto', sex: 'f', issueDate: '', expiryDate: 'soon', mrz: TD3,
  }, NOW);
  assert.equal(source, 'mrz');
  assert.equal(data.passport, 'L898902C3');
  assert.equal(data.birthDate, '1974-08-12');
  assert.equal(data.fullName, 'ERIKSSON ANNA MARIA');
  assert.equal(data.nationality, 'UTO');
});

test('без MRZ: визуальные поля проверяются', () => {
  const { data, source } = normalizeResult({
    docType: 'passport', fullName: 'Toshev  Ali  Valiyevich', passport: 'FA 1234567', birthDate: '2031-01-01',
    nationality: 'UZB', sex: 'M', issueDate: '2020-02-30', expiryDate: '2030-05-01', mrz: [],
  }, NOW);
  assert.equal(source, 'visual');
  assert.equal(data.fullName, 'TOSHEV ALI VALIYEVICH');
  assert.equal(data.passport, 'FA1234567');
  assert.equal(data.birthDate, '', 'дата рождения в будущем отброшена');
  assert.equal(data.issueDate, '', '30 февраля не бывает');
  assert.equal(data.expiryDate, '2030-05-01');
});

test('пустой/битый ответ модели не роняет функцию', () => {
  assert.equal(normalizeResult(null, NOW).data.passport, '');
  assert.equal(normalizeResult({ mrz: 'x' }, NOW).source, 'visual');
});

test('допуслуги на кассе = допуслуги сайта (quoteChalet)', () => {
  const cfg = ch.chaletConfig({});
  const q = ch.quoteChalet(cfg, { chaletId: 'chalet1', checkIn: '2026-12-07', checkOut: '2026-12-10', guests: 4, extras: ['bf', 'tub'] });
  const base = ch.quoteChalet(cfg, { chaletId: 'chalet1', checkIn: '2026-12-07', checkOut: '2026-12-10', guests: 4 });
  const x = extrasQuote(CHALET_DEFAULTS.extras, ['bf', 'tub'], 4, 3);
  assert.equal(x.total, q.total - base.total);
  assert.equal(x.total, 120000 * 4 * 3 + 450000);
});

test('завтраки: утро после каждой ночи, день заезда не в счёт', () => {
  const g = (o) => ({ status: 'active', chaletGroupId: 'ch_1', roomId: 'chalet1', roomNumber: '01 Хвоя', extras: ['bf'], chaletBreakfast: 3,
    checkInDate: '2026-12-05T10:00:00.000Z', checkOutDate: '2026-12-07T07:00:00.000Z', ...o });
  const list = [g({}), g({ chaletCompanion: true }), g({ roomId: 'chalet2', extras: [] })];
  assert.deepEqual(breakfastsOn(list, '2026-12-05'), []);
  assert.equal(breakfastsOn(list, '2026-12-06')[0].persons, 3);
  assert.equal(breakfastsOn(list, '2026-12-07').length, 1);
  assert.deepEqual(breakfastsOn(list, '2026-12-08'), []);
});
