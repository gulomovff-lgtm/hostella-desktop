import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { COUNTRY_ISO3 } from '../constants/countries';

/**
 * Распознавание паспорта по фото / скану через API ChatGPT (функция recognizePassport).
 * Фото уменьшается на устройстве (длинная сторона до 1600 px, JPEG) и уходит только
 * на распознавание — в базе не сохраняется.
 */

// ISO3 → название страны в Hostella. В e-mehmon Румыния = ROM, в паспорте — ROU.
const ISO3_COUNTRY = Object.fromEntries(Object.entries(COUNTRY_ISO3).map(([name, iso]) => [iso, name]));
ISO3_COUNTRY.ROU = 'Румыния';
export const countryFromIso3 = (iso) => ISO3_COUNTRY[String(iso || '').toUpperCase()] || '';

/** Файл/Blob картинки → base64 JPEG без префикса. */
export const imageToBase64 = (file, maxSide = 1600) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const k = Math.min(1, maxSide / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    resolve(c.toDataURL('image/jpeg', 0.88).split(',')[1]);
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad_image')); };
  img.src = url;
});

/** Понятная кассиру причина сбоя. */
export const ocrErrorText = (e) => {
  const code = String(e?.code || '').replace('functions/', '');
  if (code === 'failed-precondition') return e.message || 'Распознавание не настроено';
  if (code === 'resource-exhausted') return e.message || 'Слишком много фото подряд — подождите';
  if (code === 'permission-denied') return 'Распознавание доступно только персоналу';
  if (code === 'not-found') return 'Распознавание ещё не включено на сервере';
  if (e?.message === 'bad_image') return 'Не удалось открыть картинку';
  return 'Не удалось распознать — заполните вручную';
};

/**
 * Фото → { fullName, passport, birthDate, country, sex, expiryDate, source } (пустые поля не заполнены).
 * Бросает ошибку функции — текст для кассира даёт ocrErrorText.
 */
export const recognizePassportPhoto = async (file) => {
  const image = await imageToBase64(file);
  const res = await httpsCallable(functions, 'recognizePassport', { timeout: 70000 })({ image, mime: 'image/jpeg' });
  const d = res.data?.data || {};
  return {
    ok: !!res.data?.ok,
    source: res.data?.source || '',
    fullName: d.fullName || '',
    passport: d.passport || '',
    birthDate: d.birthDate || '',
    country: countryFromIso3(d.nationality),
    sex: d.sex || '',
    expiryDate: d.expiryDate || '',
  };
};

/** Картинка из вставки (Ctrl+V скриншота / скана) или null. */
export const imageFromPaste = (e) => {
  const items = e.clipboardData?.items || [];
  for (const it of items) if (it.type?.startsWith('image/')) return it.getAsFile();
  return null;
};
