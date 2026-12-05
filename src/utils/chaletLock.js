import { doc } from 'firebase/firestore';
import { db, PUBLIC_DATA_PATH } from '../firebase';
import { planHouseLock, lockEntries } from './chalet';

/**
 * Замок дома шале: chaletLocks/{roomId} = { rev, stays: { guestId: { in, out } } } (ночи [in, out)).
 * Каждая запись в дом (сайт — createChaletBooking, касса — заселение / бронь / подтверждение /
 * продление) читает и переписывает замок в транзакции, поэтому две записи одного дома
 * одновременно не пройдут: вторая перечитает замок и увидит первую.
 * Записи календаря проверяются по самой записи гостя: выехал, отменён, бронь не оплачена —
 * запись выкидывается, ложной «занятости» нет. Логика — planHouseLock (utils/chalet.js).
 */
export const lockRefOf = (roomId) => doc(db, ...PUBLIC_DATA_PATH, 'chaletLocks', roomId);

/** Внутри транзакции: { conflict: guest } или { ref, stays, rev } для writeLock. Только чтение. */
export const lockHouse = async (tx, roomId, nightDates, skipIds = [], now = Date.now()) => {
  const ref = lockRefOf(roomId);
  const snap = await tx.get(ref);
  const plan = await planHouseLock(snap.exists() ? snap.data() : null, async (id) => {
    const gs = await tx.get(doc(db, ...PUBLIC_DATA_PATH, 'guests', id));
    return gs.exists() ? gs.data() : null;
  }, roomId, nightDates, skipIds, now);
  return plan.conflict ? plan : { ...plan, ref };
};

/** Записать замок: entries = { guestId: [ночи] } добавляются, пустой список — убрать. */
export const writeLock = (tx, lock, entries = {}) => {
  tx.set(lock.ref, { rev: lock.rev, stays: lockEntries(lock.stays, entries), updatedAt: new Date().toISOString(), by: 'app' });
};
