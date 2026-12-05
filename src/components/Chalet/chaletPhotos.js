/**
 * Живые фото домов с сайта шале (Shale/site/img) — для карточек домов и окна гостя.
 * Дом 01 — утро, 02 — вечер, 03 — зима, 04 — терраса; остальные по кругу.
 */
import c1 from './assets/c1.webp';
import c2 from './assets/c2.webp';
import c4 from './assets/c4.webp';
import terrace from './assets/terrace.webp';

const PHOTOS = [c1, c2, c4, terrace];

/** Фото дома по номеру («01 Хвоя» → 1-е фото); без номера — по id. */
export const housePhoto = (room) => {
  const n = parseInt(String(room?.number || room?.roomNumber || '').match(/\d+/)?.[0], 10);
  if (n > 0) return PHOTOS[(n - 1) % PHOTOS.length];
  const id = String(room?.id || room?.roomId || '');
  let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PHOTOS[h % PHOTOS.length];
};

export const LODGE_PHOTO = terrace;

/** Шапка «Гости шале» — вечерний дом. */
export const GUESTS_PHOTO = c2;
