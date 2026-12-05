/**
 * Распознавание паспорта по фото / скану через API ChatGPT (OpenAI), владелец 05.12.2026.
 *
 *   recognizePassport({ image: base64 JPEG/PNG без префикса, mime? }) → { ok, data, source }
 *     data: { fullName, passport, birthDate 'YYYY-MM-DD', nationality ISO3, sex 'M'|'F',
 *             expiryDate, issueDate, docType }
 *
 * - Звать может только персонал (claim hostellaRole), не чаще 60 раз за 10 минут на человека.
 * - Ключ — секрет OPENAI_API_KEY в Secret Manager, ставит владелец сам
 *   (`firebase functions:secrets:set OPENAI_API_KEY`). Модель — settings/ocr.model
 *   (по умолчанию DEFAULT_MODEL), можно сменить без выкладки.
 * - Фото нигде не сохраняется и не пишется в журнал; в журнал — только «получилось / нет».
 * - Если модель прочла машиночитаемую зону (MRZ) и контрольные цифры сошлись — номер,
 *   дата рождения, гражданство и срок берутся из неё (точнее, чем визуальный текст).
 */
const functions = require('firebase-functions/v1');

const DEFAULT_MODEL = 'gpt-4.1-mini';
const MAX_IMAGE = 8 * 1024 * 1024; // base64 ≈ 6 МБ файла; клиент шлёт ~300–600 КБ

const PROMPT = [
  'You read identity documents (passport, ID card) for a hotel check-in register.',
  'Return JSON only. Use Latin letters exactly as printed in the Latin fields of the document.',
  'fullName: SURNAME GIVEN-NAMES (and patronymic if printed), uppercase, separated by single spaces.',
  'passport: document number without spaces. Dates: YYYY-MM-DD. nationality: ISO 3166-1 alpha-3 code.',
  'sex: "M" or "F". mrz: the machine readable zone lines exactly as printed (with < characters), or [] if not visible.',
  'If a field is not readable, return an empty string. Never guess or invent values.',
].join(' ');

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['docType', 'fullName', 'passport', 'birthDate', 'nationality', 'sex', 'issueDate', 'expiryDate', 'mrz'],
  properties: {
    docType: { type: 'string', enum: ['passport', 'id_card', 'other', ''] },
    fullName: { type: 'string' },
    passport: { type: 'string' },
    birthDate: { type: 'string' },
    nationality: { type: 'string' },
    sex: { type: 'string' },
    issueDate: { type: 'string' },
    expiryDate: { type: 'string' },
    mrz: { type: 'array', items: { type: 'string' } },
  },
};

// ── MRZ (ICAO 9303): TD3 — паспорт, 2 строки × 44; TD1 — ID-карта, 3 строки × 30 ──
const mrzVal = (c) => (c === '<' ? 0 : /\d/.test(c) ? +c : /[A-Z]/.test(c) ? c.charCodeAt(0) - 55 : -1);
const checkDigit = (s) => {
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    const v = mrzVal(s[i]);
    if (v < 0) return -1;
    sum += v * [7, 3, 1][i % 3];
  }
  return sum % 10;
};
const digitOk = (field, d) => /\d/.test(d) && checkDigit(field) === +d;

/** YYMMDD → YYYY-MM-DD. birth: век — так, чтобы дата не была в будущем. */
const mrzDate = (s, kind, now = new Date()) => {
  if (!/^\d{6}$/.test(s)) return '';
  const yy = +s.slice(0, 2), mm = s.slice(2, 4), dd = s.slice(4, 6);
  const cy = now.getUTCFullYear() % 100;
  const year = kind === 'birth' ? (yy > cy ? 1900 + yy : 2000 + yy) : 2000 + yy;
  return validDate(`${year}-${mm}-${dd}`);
};

const nameFromMrz = (s) => {
  const [sur, given = ''] = s.split('<<');
  return [sur, given].map(x => x.replace(/<+/g, ' ').trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ');
};

/** Строки MRZ → поля, только если контрольные цифры номера и даты рождения сошлись. */
const parseMrz = (lines, now = new Date()) => {
  const L = (Array.isArray(lines) ? lines : []).map(l => String(l || '').toUpperCase().replace(/[\s«»]/g, '').replace(/[^A-Z0-9<]/g, ''))
    .filter(l => l.length >= 28);
  // TD3
  const td3 = L.filter(l => l.length >= 42 && l.length <= 46);
  if (td3.length >= 2) {
    const [a, b] = td3.slice(-2).map(l => l.padEnd(44, '<').slice(0, 44));
    const num = b.slice(0, 9), dob = b.slice(13, 19), exp = b.slice(21, 27);
    if (!digitOk(num, b[9]) || !digitOk(dob, b[19])) return null;
    return {
      docType: a[0] === 'P' ? 'passport' : 'other',
      passport: num.replace(/</g, ''),
      nationality: b.slice(10, 13).replace(/</g, ''),
      birthDate: mrzDate(dob, 'birth', now),
      sex: ['M', 'F'].includes(b[20]) ? b[20] : '',
      expiryDate: digitOk(exp, b[27]) ? mrzDate(exp, 'expiry', now) : '',
      fullName: nameFromMrz(a.slice(5)),
    };
  }
  // TD1
  const td1 = L.filter(l => l.length >= 28 && l.length <= 32);
  if (td1.length >= 3) {
    const [a, b, c] = td1.slice(-3).map(l => l.padEnd(30, '<').slice(0, 30));
    const num = a.slice(5, 14), dob = b.slice(0, 6), exp = b.slice(8, 14);
    if (!digitOk(num, a[14]) || !digitOk(dob, b[6])) return null;
    return {
      docType: 'id_card',
      passport: num.replace(/</g, ''),
      nationality: b.slice(15, 18).replace(/</g, ''),
      birthDate: mrzDate(dob, 'birth', now),
      sex: ['M', 'F'].includes(b[7]) ? b[7] : '',
      expiryDate: digitOk(exp, b[14]) ? mrzDate(exp, 'expiry', now) : '',
      fullName: nameFromMrz(c),
    };
  }
  return null;
};

function validDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').trim());
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return '';
  if (+m[1] < 1900 || +m[1] > 2100) return '';
  return m[0];
}

/** Ответ модели → чистые поля. MRZ с верными контрольными цифрами важнее визуального текста. */
const normalizeResult = (raw, now = new Date()) => {
  const r = raw && typeof raw === 'object' ? raw : {};
  const str = (v) => String(v || '').trim();
  let out = {
    docType: ['passport', 'id_card', 'other'].includes(r.docType) ? r.docType : '',
    fullName: str(r.fullName).toUpperCase().replace(/[^A-ZÀ-ɏЀ-ӿ' -]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120),
    passport: str(r.passport).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15),
    birthDate: validDate(r.birthDate),
    nationality: /^[A-Z]{3}$/.test(str(r.nationality).toUpperCase()) ? str(r.nationality).toUpperCase() : '',
    sex: ['M', 'F'].includes(str(r.sex).toUpperCase()) ? str(r.sex).toUpperCase() : '',
    issueDate: validDate(r.issueDate),
    expiryDate: validDate(r.expiryDate),
  };
  const today = now.toISOString().slice(0, 10);
  if (out.birthDate && out.birthDate > today) out.birthDate = '';
  let source = 'visual';
  const mrz = parseMrz(r.mrz, now);
  if (mrz) {
    source = 'mrz';
    for (const k of ['passport', 'nationality', 'birthDate', 'sex', 'expiryDate', 'docType']) if (mrz[k]) out[k] = mrz[k];
    // Имя: визуальное (с отчеством) — если совпадает с MRZ по фамилии; иначе MRZ
    if (mrz.fullName && (!out.fullName || out.fullName.split(' ')[0] !== mrz.fullName.split(' ')[0])) out.fullName = mrz.fullName;
  }
  // Гражданство Узбекистана в MRZ иногда «UZB», в старых — то же; D<< (Германия) → DEU
  if (out.nationality === 'D') out.nationality = 'DEU';
  if (out.passport.length < 5) out.passport = '';
  return { data: out, source };
};

const isStaffAuth = (context) => !!context.auth && ['cashier', 'admin', 'super'].includes(context.auth.token?.hostellaRole);

module.exports = ({ rateLimit }) => ({
  recognizePassport: functions
    .runWith({ secrets: ['OPENAI_API_KEY'], memory: '256MB', timeoutSeconds: 60 })
    .https.onCall(async (data, context) => {
      if (!isStaffAuth(context)) throw new functions.https.HttpsError('permission-denied', 'Только для персонала');
      const image = data && typeof data.image === 'string' ? data.image.replace(/^data:[^,]*,/, '') : '';
      if (!image) throw new functions.https.HttpsError('invalid-argument', 'Нет фото');
      if (image.length > MAX_IMAGE) throw new functions.https.HttpsError('invalid-argument', 'Фото слишком большое');
      const mime = ['image/jpeg', 'image/png', 'image/webp'].includes(data.mime) ? data.mime : 'image/jpeg';

      const lim = await rateLimit('ocr_' + context.auth.uid, 60, 10 * 60 * 1000);
      if (!lim.allowed) throw new functions.https.HttpsError('resource-exhausted', 'Слишком много фото подряд — подождите несколько минут');

      const key = process.env.OPENAI_API_KEY;
      if (!key) throw new functions.https.HttpsError('failed-precondition', 'Распознавание не настроено (нет ключа)');

      let model = DEFAULT_MODEL;
      try {
        const { getFirestore } = require('firebase-admin/firestore');
        const s = await getFirestore('hostella').doc('artifacts/hostella-multi-v4/public/data/settings/ocr').get();
        if (s.exists && typeof s.data().model === 'string' && s.data().model.trim()) model = s.data().model.trim();
      } catch (_) { /* настройка необязательна */ }

      let res;
      try {
        res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            temperature: 0,
            response_format: { type: 'json_schema', json_schema: { name: 'passport', strict: true, schema: SCHEMA } },
            messages: [
              { role: 'system', content: PROMPT },
              { role: 'user', content: [
                { type: 'text', text: 'Read this document.' },
                { type: 'image_url', image_url: { url: `data:${mime};base64,${image}`, detail: 'high' } },
              ] },
            ],
          }),
          signal: AbortSignal.timeout(50000),
        });
      } catch (e) {
        console.error('recognizePassport: network', e && e.name);
        throw new functions.https.HttpsError('unavailable', 'Сервис распознавания не ответил');
      }
      if (!res.ok) {
        // Тело ответа OpenAI не содержит фото, но и его не пишем целиком — только код
        console.error('recognizePassport: openai status', res.status);
        if (res.status === 401) throw new functions.https.HttpsError('failed-precondition', 'Ключ распознавания не подходит');
        if (res.status === 429) throw new functions.https.HttpsError('resource-exhausted', 'Сервис распознавания перегружен или кончился баланс');
        throw new functions.https.HttpsError('internal', 'Не удалось распознать');
      }
      const j = await res.json();
      let raw;
      try { raw = JSON.parse(j.choices?.[0]?.message?.content || '{}'); } catch (_) { raw = {}; }
      const out = normalizeResult(raw);
      const found = ['fullName', 'passport', 'birthDate'].filter(k => out.data[k]).length;
      console.log('recognizePassport', { model, source: out.source, found });
      return { ok: found > 0, ...out };
    }),
});

module.exports._test = { parseMrz, normalizeResult, checkDigit, validDate, mrzDate };
