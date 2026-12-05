/**
 * База гостей шале — своя, отдельно от клиентов хостелов (владелец 05.12.2026).
 * chaletClients/{id}: { fullName, passport, phone, birthDate, country, visits, nights, spent,
 *   lastVisit, lastHouse, tags:['vip'|'black'], note, updatedAt }.
 * id выводится из паспорта (или телефона) — запись без чтения, счётчики через increment.
 */
import { doc, setDoc, increment } from 'firebase/firestore';
import { db, PUBLIC_DATA_PATH } from '../firebase';

export const cleanPassport = (s) => String(s || '').replace(/\s/g, '').toUpperCase();
export const cleanPhone = (s) => String(s || '').replace(/\D/g, '');

/** id записи: паспорт → телефон → '' (без паспорта и телефона человека не заводим). */
export const chaletClientId = (p) => {
  const pass = cleanPassport(p?.passport).replace(/[^A-Z0-9]/g, '');
  if (pass.length >= 5) return 'p_' + pass;
  const ph = cleanPhone(p?.phone);
  if (ph.length >= 7) return 't_' + ph.slice(-12);
  return '';
};

export const chaletClientRef = (id) => doc(db, ...PUBLIC_DATA_PATH, 'chaletClients', id);

/** Найти постоянного гостя по паспорту или телефону (для подсказки в окне заселения). */
export const findChaletClient = (list = [], p = {}) => {
  const id = chaletClientId(p);
  if (id && list.find(c => c.id === id)) return list.find(c => c.id === id);
  const pass = cleanPassport(p.passport);
  const ph = cleanPhone(p.phone);
  return list.find(c => (pass.length >= 5 && cleanPassport(c.passport) === pass)
    || (ph.length >= 7 && cleanPhone(c.phone).slice(-9) === ph.slice(-9))) || null;
};

/** Заселение: каждый человек — визит и ночи; у главного — дом. Ошибки не мешают заселению. */
export const recordChaletStay = async (people = [], { nights = 1, houseName = '' } = {}) => {
  const now = new Date().toISOString();
  await Promise.all(people.map((p) => {
    const id = chaletClientId(p);
    if (!id) return null;
    const data = {
      fullName: String(p.fullName || '').trim(), visits: increment(1), nights: increment(Math.max(1, nights)),
      lastVisit: now, lastHouse: houseName, updatedAt: now,
    };
    if (p.passport) data.passport = String(p.passport).trim();
    if (p.phone) data.phone = String(p.phone).trim();
    if (p.birthDate) data.birthDate = p.birthDate;
    if (p.country) data.country = p.country;
    return setDoc(chaletClientRef(id), data, { merge: true }).catch(() => null);
  }));
};

/** Выезд главного: сколько гость заплатил за проживание — в «потрачено». */
export const recordChaletSpent = async (guest, amount) => {
  const id = chaletClientId(guest);
  const sum = Math.max(0, Math.round(Number(amount) || 0));
  if (!id || !sum) return;
  await setDoc(chaletClientRef(id), { spent: increment(sum), updatedAt: new Date().toISOString() }, { merge: true }).catch(() => null);
};

/** Метки и заметка (экран «Гости шале»). */
export const saveChaletClientMeta = (id, patch) =>
  setDoc(chaletClientRef(id), { ...patch, updatedAt: new Date().toISOString() }, { merge: true });

/** Проживания гостя в шале из записей (живые и история, что загружена). */
export const staysOfClient = (guests = [], c) => {
  const pass = cleanPassport(c?.passport);
  const ph = cleanPhone(c?.phone);
  return guests.filter(g => g.hostelId === 'hostel3' && !g.chaletCompanion && g.status !== 'booking' && g.status !== 'cancelled'
    && ((pass.length >= 5 && cleanPassport(g.passport) === pass) || (ph.length >= 7 && cleanPhone(g.phone).slice(-9) === ph.slice(-9))))
    .sort((a, b) => String(b.checkInDate).localeCompare(String(a.checkInDate)));
};
