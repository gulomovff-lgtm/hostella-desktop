/**
 * useGuestActions — все операции с гостями.
 *
 * @param {object} ctx
 * @param {object}   ctx.currentUser
 * @param {array}    ctx.rooms
 * @param {array}    ctx.guests
 * @param {array}    ctx.clients
 * @param {string}   ctx.selectedHostelFilter
 * @param {string}   ctx.lang
 * @param {object}   ctx.checkInModal     — нужен checkInModal.bookingId
 * @param {function} ctx.setCheckInModal
 * @param {function} ctx.setGuestDetailsModal
 * @param {function} ctx.setMoveGuestModal
 * @param {function} ctx.setUndoStack
 * @param {function} ctx.setUndoHistoryOpen
 * @param {function} ctx.showNotification
 */
import {
  collection, doc, increment, writeBatch, deleteField, runTransaction,
} from 'firebase/firestore';
import { addDoc, updateDoc, deleteDoc, commitNow } from '../utils/fsWrite';
import { db, PUBLIC_DATA_PATH } from '../firebase';
import { sendTelegramMessage, escapeTg } from '../utils/telegram';
import { logAction } from '../utils/auditLog';
import { findExistingClient } from '../utils/clientMatch';
import { getStayDetails, getTotalPaid } from '../utils/helpers';
import { enqueuePayment } from '../utils/offlineQueue';
import { notifySiteBooking } from '../utils/siteCallback';
import TRANSLATIONS from '../constants/translations';
import { assessKpp } from '../utils/kppRules';
import { unpaidServices, splitServiceShare } from '../utils/shop';
import { referrerForCheckin } from '../utils/referral';
import { getConfig } from '../utils/appConfig';
import { hostelName, noRegistration, isChaletHostel } from '../constants/hostels.js';
import { lockHouse, writeLock, lockRefOf } from '../utils/chaletLock';
import { nightsOf, tashkentDay as chaletDay, houseConflict, lockEntries } from '../utils/chalet';
import { foreignRule, foreignNightFloor, minNightPrice } from '../utils/pricing';
import { planConfig, planPrice, buildPlanSwitch, newPriceCandidates, buildContinuation, continuationsDue, oldPriceRevertCandidates, repricedPrepaidCandidates, extendsToNewTariff, PLAN_ROOM } from '../utils/stayPlans';
import { cadastreMatches, NEW_STAY_RESET_KEYS } from '../utils/registrationStatus';
import { emehmonStayStartOf } from '../utils/emehmonAmount';
import { clientStamp } from '../utils/clientsStore';
import { changeStamp, bumpRev } from '../utils/collectionStore';
import { isOldGuest, historyCutoffIso } from '../utils/historyWindow';
import { isContractWorker, workerCheckoutPatch } from '../utils/contractWorkers';
import { extraToFreedBed } from '../utils/roomBeds';
import { recordChaletStay, recordChaletSpent } from '../utils/chaletClients';

export function useGuestActions(ctx) {
  const {
    currentUser, rooms, guests, clients,
    cadastreRegs,
    selectedHostelFilter, lang,
    checkInModal, setCheckInModal,
    setGuestDetailsModal, setMoveGuestModal,
    setUndoStack, setUndoHistoryOpen,
    showNotification, isOnline = true,
    setEmehmonArrivalPrompt,
    onEmehmonDepart,
    onEmehmonAutoArrival,
    onForeignArrival,
    payments = [], sales = [],
  } = ctx;

  const t = k => TRANSLATIONS[lang]?.[k] || k;

  // ─── Internal helpers ────────────────────────────────────────────────────

  // meta — «за что оплата» для кассы и ленты кассира (utils/cashierTimeline.js):
  // { purpose: 'payment'|'extend'|'debt'|'service', guestName, roomNumber, extendDays, untilDate, comment }.
  //
  // Все записи одной операции (гость + оплаты + клиент) кладём в ОДИН пакет
  // (writeBatch): одно обращение к серверу вместо 4–6 по очереди. База в
  // Европе, каждое ожидание ~0,2 с, на телефоне дольше — оплаты и продления
  // сохранялись по 1–2 с и дольше (жалоба владельца 2026-09-26).
  const addPaymentDocs = (batch, guestId, amounts, staffId, meta = {}, date = new Date().toISOString()) => {
    const extra = Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    const ids = [];
    for (const method of ['cash', 'card', 'qr', 'transfer']) {
      const amount = Math.round(Number(amounts?.[method]) || 0);
      if (amount <= 0) continue;
      const ref = doc(collection(db, ...PUBLIC_DATA_PATH, 'payments'));
      batch.set(ref, { guestId, staffId, amount, method, date, hostelId: currentUser.hostelId, ...extra });
      ids.push(ref.id);
    }
    return ids;
  };

  // Оплата гостя с делением «услуги по счёту / проживание»: сначала гасим
  // неоплаченные услуги (отдельная запись кассы «Услуги: …»), остаток — meta.
  const addGuestPaymentDocs = (batch, g, amounts, staffId, meta = {}, date) => {
    const { due, items } = unpaidServices(g, payments, sales);
    const { svc, stay, svcTotal } = splitServiceShare(amounts, due);
    const ids = [];
    if (svcTotal > 0) ids.push(...addPaymentDocs(batch, g.id, svc, staffId,
      { purpose: 'service', comment: items, guestName: meta.guestName, roomNumber: meta.roomNumber }, date));
    ids.push(...addPaymentDocs(batch, g.id, stay, staffId, meta, date));
    return { ids, svcTotal, svcItems: items };
  };

  // Запись пакета без ожидания сервера: Firestore сразу применяет её на экране
  // (и в офлайне), а на сервер досылает сам. Ошибку (правила, права) — тостом;
  // локальная правка при этом откатывается сама.
  const commitInBackground = (batch, errKey = 'gaErrorPrefix') => {
    batch.commit().catch(e => { console.error('[batch]', e); showNotification(t(errKey) + (e?.message || e), 'error'); });
  };

  const logTransaction = async (guestId, amounts, staffId, meta = {}) => {
    const date = new Date().toISOString();
    const batch = writeBatch(db);
    const ids = addPaymentDocs(batch, guestId, amounts, staffId, meta, date);
    // Fix 16: храним lastPaymentAt на госте — используется в Gate 4 авто-выселения
    if (ids.length) batch.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', guestId), { ...changeStamp(), lastPaymentAt: date });
    commitInBackground(batch);
    return ids;
  };

  const pushUndo = (item) => {
    setUndoStack(prev => [
      { ...item, id: Date.now(), timestamp: new Date().toISOString() },
      ...prev,
    ].slice(0, 5));
  };

  const upsertClient = async (data, opts = {}) => {
    if (!data.passport && !data.fullName) return;
    // Сверка нормализованная: раньше сравнивались строки как есть, поэтому
    // «AC 1234567» и «AC1234567» считались разными людьми и заводился второй клиент.
    const ec = findExistingClient(clients, data);
    if (ec) {
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'clients', ec.id), { ...clientStamp(), 
        lastVisit: new Date().toISOString(),
        ...(opts.incrementVisits !== false ? { visits: (ec.visits || 0) + 1 } : {}),
        fullName: ec.fullName || data.fullName || '',
        ...(data.passport && !ec.passport ? { passport: data.passport } : {}),
        ...(data.birthDate && !ec.birthDate ? { birthDate: data.birthDate } : {}),
        ...(data.country && !ec.country ? { country: data.country } : {}),
        ...(data.phone && !ec.phone ? { phone: data.phone } : {}),
      });
    } else {
      await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'clients'), { ...clientStamp(), 
        fullName: data.fullName || '',
        passport: data.passport || '',
        birthDate: data.birthDate || '',
        country: data.country || '',
        phone: data.phone || '',
        passportIssueDate: data.passportIssueDate || '',
        lastVisit: new Date().toISOString(),
        visits: 1,
        // реферальная программа: новый клиент навсегда закреплён за пригласившим
        ...(data.referrerClientId ? { referredBy: data.referrerClientId, referredAt: new Date().toISOString() } : {}),
      });
    }
  };

  // ─── Public handlers ─────────────────────────────────────────────────────

  const handleUndo = async (item) => {
    try {
      const fb = writeBatch(db);
      if (item.type === 'checkin') {
        fb.delete(doc(db, ...PUBLIC_DATA_PATH, 'guests', item.guestId));
        (item.paymentIds || []).forEach(pid => fb.delete(doc(db, ...PUBLIC_DATA_PATH, 'payments', pid)));
        if (item.wasActive && item.roomId)
          fb.update(doc(db, ...PUBLIC_DATA_PATH, 'rooms', item.roomId), { occupied: increment(-1) });
      } else if (item.type === 'payment') {
        (item.paymentIds || []).forEach(pid => fb.delete(doc(db, ...PUBLIC_DATA_PATH, 'payments', pid)));
        fb.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', item.guestId), { ...changeStamp(), 
          paidCash: increment(-item.cash),
          paidCard: increment(-item.card),
          paidQR:   increment(-item.qr),
          amountPaid: increment(-(item.cash + item.card + item.qr)),
          // Переплата, ушедшая на баланс этой оплатой, откатывается вместе с ней
          ...(item.overpay > 0 ? { balanceCredited: increment(-item.overpay) } : {}),
        });
        if (item.overpay > 0 && item.overpayClientId) {
          fb.update(doc(db, ...PUBLIC_DATA_PATH, 'clients', item.overpayClientId), { ...clientStamp(), balance: increment(-item.overpay) });
        }
        // Баланс, потраченный этой оплатой, возвращаем клиенту
        if (item.balanceUsed > 0 && item.overpayClientId) {
          fb.update(doc(db, ...PUBLIC_DATA_PATH, 'clients', item.overpayClientId), { ...clientStamp(), balance: increment(item.balanceUsed) });
          fb.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', item.guestId), { ...changeStamp(), paidBalance: increment(-item.balanceUsed) });
        }
      } else if (item.type === 'extend') {
        fb.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', item.guestId), { ...changeStamp(), 
          days: item.prevDays, totalPrice: item.prevTotalPrice,
          checkOutDate: item.prevCheckOut, status: item.prevStatus || 'active',
          bonusCheckOutDate: item.prevBonusCheckOut ? item.prevBonusCheckOut : deleteField(),
        });
        (item.paymentIds || []).forEach(pid => fb.delete(doc(db, ...PUBLIC_DATA_PATH, 'payments', pid)));
        const rev = (item.payCash || 0) + (item.payCard || 0) + (item.payQR || 0);
        if (rev > 0) {
          fb.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', item.guestId), { ...changeStamp(), 
            paidCash: increment(-(item.payCash || 0)),
            paidCard: increment(-(item.payCard || 0)),
            paidQR:   increment(-(item.payQR   || 0)),
            amountPaid: increment(-rev),
          });
        }
      } else if (item.type === 'activate_booking') {
        // Заселение брони: возвращаем статус «бронь» и счётчик занятости комнаты
        fb.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', item.guestId), { ...changeStamp(), status: 'booking' });
        if (item.roomId)
          fb.update(doc(db, ...PUBLIC_DATA_PATH, 'rooms', item.roomId), { occupied: increment(-1) });
      } else if (item.type === 'trim') {
        const trimRestore = {
          days: item.prevDays, totalPrice: item.prevTotalPrice, checkOutDate: item.prevCheckOut,
          bonusCheckOutDate: item.prevBonusCheckOut ? item.prevBonusCheckOut : deleteField(),
        };
        fb.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', item.guestId), { ...trimRestore, ...changeStamp() });
      } else if (item.type === 'expense') {
        fb.delete(doc(db, ...PUBLIC_DATA_PATH, 'expenses', item.expenseId));
      } else if (item.type === 'expense_bulk') {
        // Массовое добавление расходов — удаляем все созданные записи разом
        (item.expenseIds || []).forEach(eid => fb.delete(doc(db, ...PUBLIC_DATA_PATH, 'expenses', eid)));
      } else if (item.type === 'cadastre_expense') {
        fb.delete(doc(db, ...PUBLIC_DATA_PATH, 'expenses', item.expenseId));
        fb.update(doc(db, ...PUBLIC_DATA_PATH, 'cadastreRegistrations', item.regId), {
          expenseAdded: false,
          expenseId: null,
        });
      } else if (item.type === 'balance_topup') {
        // Откатываем пополнение баланса: уменьшаем balance клиента, удаляем запись в кассе
        fb.update(doc(db, ...PUBLIC_DATA_PATH, 'clients', item.clientId), { ...clientStamp(), balance: increment(-item.amount) });
        if (item.paymentId) fb.delete(doc(db, ...PUBLIC_DATA_PATH, 'payments', item.paymentId));
      } else if (item.type === 'debtPayment') {
        // Откатываем погашение долга: удаляем платёжные документы и уменьшаем amountPaid
        (item.paymentIds || []).forEach(pid => fb.delete(doc(db, ...PUBLIC_DATA_PATH, 'payments', pid)));
        for (const t of (item.targets || [])) {
          fb.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', t.id), { ...changeStamp(), 
            paidCash: increment(-t.cashPay),
            paidCard: increment(-t.cardPay),
            paidQR:   increment(-t.qrPay),
            amountPaid: increment(-(t.cashPay + t.cardPay + t.qrPay)),
          });
        }
      } else if (item.type === 'rental') {
        // Откат любого действия с арендой: восстанавливаем прошлое состояние комнаты
        // (rental + rentalHistory) и удаляем платежи, созданные действием.
        const restore = { rental: item.prevRental || { active: false } };
        restore.rentalHistory = (item.prevRentalHistory == null) ? deleteField() : item.prevRentalHistory;
        fb.update(doc(db, ...PUBLIC_DATA_PATH, 'rooms', item.roomId), restore);
        (item.paymentIds || []).forEach(pid => fb.delete(doc(db, ...PUBLIC_DATA_PATH, 'payments', pid)));
      }
      await commitNow(fb);
      setUndoStack(prev => prev.filter(u => u.id !== item.id));
      setUndoHistoryOpen(false);
      showNotification(t('gaUndoDone'), 'success');
      logAction(currentUser, 'undo', { originalAction: item.type, label: item.label });
    } catch (e) {
      showNotification(t('gaUndoErrorPrefix') + e.message, 'error');
    }
  };

  // Главная функция заселения (из CheckInModal)
  const handleCheckInSubmit = async (formData) => {
    try {
      const targetHostelId = (!currentUser.hostelId || currentUser.hostelId === 'all')
        ? (formData.hostelId || selectedHostelFilter || 'hostel1')
        : currentUser.hostelId;
      const safeStaffId = currentUser.id || currentUser.login || 'unknown';

      // Бронь с сайта/бота: переносим метаданные (код брони, канал, tg-чат гостя)
      // в новую запись — для аналитики «откуда гость» и обратной связи с сайтом.
      // Телефон гостя тоже не должен потеряться.
      const srcBooking = checkInModal.bookingId ? (checkInModal.client || null) : null;
      const bookingMeta = srcBooking ? {
        bookingCode: srcBooking.bookingCode || '',
        mysqlId:     srcBooking.mysqlId || 0,
        tgChatId:    srcBooking.tgChatId || 0,
        channel:     srcBooking.channel || 'site',
        fromWebsite: true,
        ...(!formData.phone && srcBooking.phone ? { phone: srcBooking.phone } : {}),
      } : {};

      // Реферальная программа: пригласивший — только у нового клиента (по коду из
      // окна), у уже приглашённого — тот же, что при первом заселении.
      const refExisting = findExistingClient(clients, formData);
      const referrerClientId = referrerForCheckin(refExisting, formData.referrerClientId, clients, formData.passport);
      const newGuest = {
        ...formData,
        ...bookingMeta,
        hostelId: targetHostelId,
        staffId: safeStaffId,
        checkInDate:  new Date(formData.checkInDate).toISOString(),
        checkOutDate: new Date(formData.checkOutDate).toISOString(),
        createdAt: new Date().toISOString(),
        createdBy: currentUser.login || 'admin',
        passportClean: formData.passport ? formData.passport.replace(/\s/g, '').toUpperCase() : '',
        referrerClientId: referrerClientId || null,
        ...(refExisting ? { refereeClientId: refExisting.id } : {}),
      };

      // Залог по брони: гость мог внести предоплату до заселения (без паспорта).
      // Переносим её в запись гостя (платёжные записи уже созданы при приёме залога,
      // поэтому здесь только поля гостя — без новой записи в кассе).
      const depCash = srcBooking && !srcBooking.depositMoved ? (Number(srcBooking.paidCash) || 0) : 0;
      const depCard = srcBooking && !srcBooking.depositMoved ? (Number(srcBooking.paidCard) || 0) : 0;
      const depQR   = srcBooking && !srcBooking.depositMoved ? (Number(srcBooking.paidQR)   || 0) : 0;
      const depTotal = depCash + depCard + depQR;
      if (depTotal > 0) {
        newGuest.paidCash   = (Number(newGuest.paidCash) || 0) + depCash;
        newGuest.paidCard   = (Number(newGuest.paidCard) || 0) + depCard;
        newGuest.paidQR     = (Number(newGuest.paidQR)   || 0) + depQR;
        newGuest.amountPaid = (Number(newGuest.amountPaid) || 0) + depTotal;
        newGuest.depositFromBooking = depTotal; // след: сколько пришло залогом
      }

      const docRef = await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'guests'), newGuest);
      const guestId = docRef.id;

      const paidBalance = Number(formData.paidBalance) || 0;
      const paidTransfer = Number(formData.paidTransfer) || 0;
      const totalPaid = (Number(formData.paidCash) || 0) + (Number(formData.paidCard) || 0) + (Number(formData.paidQR) || 0) + paidTransfer + paidBalance;
      let checkinPaymentIds = [];
      if (totalPaid > 0) {
        const methodParts = [Number(formData.paidCash)>0, Number(formData.paidCard)>0, Number(formData.paidQR)>0, paidTransfer>0].filter(Boolean).length;
        const payRef = await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'payments'), {
          guestId, staffId: safeStaffId, guestName: formData.fullName,
          roomId: formData.roomId, roomNumber: formData.roomNumber,
          amount: totalPaid,
          cash: Number(formData.paidCash) || 0,
          card: Number(formData.paidCard) || 0,
          qr:   Number(formData.paidQR)   || 0,
          transfer: paidTransfer,
          balance: paidBalance,
          date: new Date().toISOString(),
          type: 'income', category: 'accommodation', comment: formData.fullName,
          purpose: newGuest.status === 'booking' ? 'booking' : 'checkin',
          days: Number(newGuest.days) || 0, untilDate: newGuest.checkOutDate || '',
          hostelId: targetHostelId, admin: currentUser.login || 'admin',
          method: methodParts > 1 ? 'split' : Number(formData.paidCash)>0 ? 'cash' : Number(formData.paidCard)>0 ? 'card' : Number(formData.paidQR)>0 ? 'qr' : paidTransfer>0 ? 'transfer' : 'balance',
        });
        checkinPaymentIds = [payRef.id];
      }
      // Вычитаем применённый баланс из профиля клиента
      if (paidBalance > 0) {
        const clientRec = clients.find(c => c.passport && formData.passport &&
          c.passport.replace(/\s/g,'').toUpperCase() === formData.passport.replace(/\s/g,'').toUpperCase());
        if (clientRec) {
          await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'clients', clientRec.id), { ...clientStamp(), 
            balance: increment(-paidBalance),
          });
        }
      }

      if (formData.status === 'active') {
        const room = rooms.find(r => r.id === formData.roomId);
        if (room) await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', room.id), { occupied: increment(1) });
      }

      if (checkInModal.bookingId) {
        // Групповая бронь (несколько мест): заселяем по одному человеку, бронь
        // живёт, пока не заселены все. Каждому — своя запись со своим паспортом.
        const totalBeds = parseInt(srcBooking?.beds, 10) || 1;
        const seated = (parseInt(srcBooking?.seatedCount, 10) || 0) + 1;
        if (totalBeds > seated) {
          try {
            await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', checkInModal.bookingId), { ...changeStamp(), 
              seatedCount: seated,
              // залог перенесён первому заселённому — на брони обнуляем, чтобы не задвоить
              ...(depTotal > 0 ? { paidCash: 0, paidCard: 0, paidQR: 0, amountPaid: 0, depositMoved: true } : {}),
            });
          } catch (_) {}
          showNotification(t('gaSeatedOf').replace('{n}', seated).replace('{total}', totalBeds), 'info');
        } else {
          try { await deleteDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', checkInModal.bookingId)); } catch (_) {}
        }
        // Обратная связь сайту: active = гость пришёл (checked_in), booking = бронь
        // подтверждена с назначенным местом (confirmed). Для группы шлём один раз —
        // при первом заселённом. Гость получит Telegram-уведомление.
        if (srcBooking?.bookingCode && seated === 1) {
          notifySiteBooking(srcBooking, formData.status === 'active' ? 'checked_in' : 'confirmed')
            .then(r => {
              if (r?.status === 'ok' && r.notified) {
                showNotification(t('gaGuestTgConfirm'), 'success');
              } else if (r?.status === 'error') {
                console.warn('[siteCallback]', r.message);
              }
            });
        }
      }

      showNotification(t('gaCheckinSuccess'), 'success');
      logAction(currentUser, newGuest.status === 'active' ? 'checkin' : 'booking_add', {
        guestId, guestName: newGuest.fullName, roomNumber: newGuest.roomNumber, bedId: newGuest.bedId, amount: totalPaid,
        days: Number(newGuest.days) || 0, checkInDate: newGuest.checkInDate || '', checkOutDate: newGuest.checkOutDate || '',
        pricePerNight: Number(newGuest.pricePerNight) || 0, totalPrice: Number(newGuest.totalPrice) || 0,
        paymentIds: checkinPaymentIds,
      });

      if (newGuest.status === 'active') {
        const hostelLabel = hostelName(targetHostelId, lang);
        const checkinMsg = `🏨 <b>${t('gaTgCheckinTitle')}</b>\n👤 ${escapeTg(newGuest.fullName)}\n🛏 ${hostelLabel} · ${t('gaRoomShort')} ${newGuest.roomNumber || '—'}, ${t('gaPlace')} ${newGuest.bedId || '—'}\n📅 ${new Date(newGuest.checkInDate).toLocaleDateString('ru')} → ${new Date(newGuest.checkOutDate).toLocaleDateString('ru')} (${newGuest.days || 1} ${t('gaDaysShort')})\n💰 ${t('gaPaid')}: ${totalPaid.toLocaleString()} ${t('gaSum')}\n👷 ${t('gaCashier')}: ${escapeTg(currentUser.name || currentUser.login)}`;
        sendTelegramMessage(checkinMsg, 'checkin', null, false, targetHostelId);
        pushUndo({
          type: 'checkin',
          label: `${newGuest.fullName} — комн. ${newGuest.roomNumber}, место ${newGuest.bedId}`,
          guestId, paymentIds: checkinPaymentIds, roomId: formData.roomId, wasActive: true,
        });
        await upsertClient({ ...formData, referrerClientId });

        // e-mehmon: граждан Узбекистана регистрируем ПОЛНОСТЬЮ авто, но только
        // ПОСЛЕ ОПЛАТЫ (новые деньги ИЛИ залог, внесённый по брони заранее).
        // Заселение в долг → регистрация запустится при первой оплате (handlePayment).
        // Шале (hostel3) — без регистрации: e-mehmon/КПП не запускаем
        if (window.electronAPI?.openEmehmon && newGuest.country && !newGuest.emehmonReg && !noRegistration(newGuest.hostelId)) {
          if (newGuest.country === 'Узбекистан') {
            // Рабочий по договору платит договором — регистрируем сразу
            if (((totalPaid + depTotal) > 0 || isContractWorker(newGuest)) && onEmehmonAutoArrival && window.electronAPI?.emehmonArrivalAuto) {
              onEmehmonAutoArrival({ id: guestId, ...newGuest });
            }
          } else if (onForeignArrival && window.electronAPI?.emehmonPassportCheck) {
            // Иностранец: проверка в госбазе → дата КПП в карточку; регистрация —
            // после оплаты и не раньше предпоследнего дня окна (useEmehmonAutomation).
            onForeignArrival({ id: guestId, ...newGuest });
          } else if (setEmehmonArrivalPrompt) {
            setEmehmonArrivalPrompt({ id: guestId, ...newGuest });
          }
        }
      }

      setCheckInModal({ open: false, room: null, bedId: null, date: null, client: null, bookingId: null });
    } catch (error) {
      console.error('Error adding guest:', error);
      showNotification(t('gaCheckinError'), 'error');
    }
  };

  // Заселение из кнопки в ShiftClosingModal / GroupCheckIn
  const handleCheckIn = async (data) => {
    setCheckInModal({ open: false, room: null, bedId: null, date: null });
    try {
      const safeStaffId = currentUser.id || currentUser.login || 'unknown';
      const docRef = await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'guests'), { ...data, staffId: safeStaffId });
      const total = (data.paidCash || 0) + (data.paidCard || 0) + (data.paidQR || 0);
      if (total > 0) await logTransaction(docRef.id, { cash: data.paidCash, card: data.paidCard, qr: data.paidQR }, safeStaffId);
      if (data.status === 'active') {
        const r = rooms.find(i => i.id === data.roomId);
        if (r) await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', r.id), { occupied: increment(1) });
        await upsertClient(data);
      }
      showNotification(data.status === 'booking' ? t('gaBookingCreated') : t('gaCheckedIn'));
    } catch (e) {
      showNotification(e.message, 'error');
    }
  };

  // Выехал с кровати — живущий на доп. месте этой комнаты переходит на неё
  // (владелец 03.12.2026). Комната та же, e-mehmon не трогаем.
  // skip — кого не трогать: уже переведённые в этом же проходе и тоже выселяемые
  const moveExtraToFreedBed = async (freed, skip = null) => {
    try {
      const room = rooms.find(r => r.id === freed?.roomId);
      const pick = extraToFreedBed(room, freed, skip ? guests.filter(x => !skip.has(x.id)) : guests);
      if (!pick) return;
      const g = pick.guest;
      if (skip) skip.add(g.id);
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id), { ...changeStamp(), bedId: pick.bedId });
      logAction(currentUser, 'move', { guestId: g.id, guestName: g.fullName || '', fromRoom: g.roomNumber || '', fromBed: g.bedId || '', toRoom: g.roomNumber || '', toBed: pick.bedId, auto: 'extra_to_bed' });
      showNotification(t('gaExtraToBed').replace('{name}', g.fullName || '').replace('{bed}', pick.bedId), 'info');
    } catch (e) { console.warn('[extra→bed]', e?.message); }
  };

  const handleCheckOut = async (guest, final) => {
    // Рабочего по договору выселяют только во вкладке договора «Рабочие»
    if (isContractWorker(guest)) { showNotification(t('cwCheckoutInContract'), 'error'); return; }
    try {
      setGuestDetailsModal({ open: false, guest: null });
      const paidTotal = getTotalPaid(guest);
      // Услуги «в счёт» (servicesTotal) — тоже долг гостя: переплата считается после них.
      const rawOverpay = Math.max(0, paidTotal - (final.totalPrice || 0) - (Number(guest.servicesTotal) || 0));
      // Уже урегулировано: возвраты при прошлых выселениях (refundSettledAmount)
      // И переплата, зачисленная на баланс во время проживания (balanceCredited).
      // Без второго слагаемого одна и та же переплата уходила на баланс дважды.
      const alreadySettled = Math.max(0, Number(guest.refundSettledAmount || 0))
        + Math.max(0, Number(guest.balanceCredited || 0));
      const pendingRefund = Math.max(0, rawOverpay - alreadySettled);

      // Защита от двойного начисления: можно обработать только остаток непогашенной переплаты
      const requestedRefund = Math.max(0, Number(final.refundAmount || 0));
      const requestedMixBalance = Math.max(0, Number(final.mixBalanceAmount || 0));
      const balancePart = final.leaveOnBalance
        ? Math.min(requestedRefund, pendingRefund)
        : Math.min(requestedMixBalance, pendingRefund);
      const cashPart = final.leaveOnBalance
        ? 0
        : Math.min(requestedRefund, Math.max(0, pendingRefund - balancePart));
      const settledNow = balancePart + cashPart;

      const today = new Date(); today.setHours(12, 0, 0, 0);
      const originalCheckOut = new Date(guest.checkOutDate); originalCheckOut.setHours(12, 0, 0, 0);
      const finalCheckOutDate = today < originalCheckOut ? today.toISOString() : guest.checkOutDate;

      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', guest.id), { ...changeStamp(), 
        totalPrice: final.totalPrice, status: 'checked_out', checkOutDate: finalCheckOutDate,
        bonusCheckOutDate: deleteField(),
        ...(settledNow > 0 ? {
          refundSettledAmount: increment(settledNow),
          lastRefundSettledAt: new Date().toISOString(),
        } : {}),
      });

      // Сразу (без задержки) предлагаем вывод из e-mehmon, если гость зарегистрирован
      // и ещё не выведен — окно выбора открывается прямо за подтверждением выселения.
      // Тот же человек уже живёт по новой записи (вернулся, переоформлен) —
      // строка портала теперь его новая регистрация, выводить её нельзя.
      const normPass = (v) => String(v || '').replace(/\s/g, '').toUpperCase();
      const livesAgain = !!guest.passport && guests.some(x =>
        x.id !== guest.id && x.status === 'active' && x.passport &&
        normPass(x.passport) === normPass(guest.passport) && (x.hostelId || 'hostel1') === (guest.hostelId || 'hostel1'));
      if (onEmehmonDepart && guest.emehmonReg && !guest.emehmonOut && !livesAgain && window.electronAPI?.emehmonDeparture) {
        onEmehmonDepart(guest);
      }

      // Sync to clients collection on checkout (don't increment visits — already counted on check-in)
      // Шале: своя база — в «потрачено» уходит оплаченное за дом (минус возврат наличными)
      if (isChaletHostel(guest.hostelId)) {
        if (!guest.chaletCompanion) recordChaletSpent(guest, paidTotal - cashPart);
      } else {
        await upsertClient({ ...guest, checkOutDate: finalCheckOutDate }, { incrementVisits: false });
      }

      const r = rooms.find(i => i.id === guest.roomId);
      if (r) await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', r.id), { occupied: increment(-1) });
      await moveExtraToFreedBed(guest);
      // Шале: выселение главного выселяет весь дом (спутники той же группы)
      if (guest.chaletGroupId && !guest.chaletCompanion) {
        const comp = guests.filter(x => x.chaletGroupId === guest.chaletGroupId && x.id !== guest.id && x.status === 'active');
        if (comp.length) {
          const cb = writeBatch(db);
          comp.forEach(x => cb.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', x.id), { ...changeStamp(), status: 'checked_out', checkOutDate: finalCheckOutDate }));
          if (r) cb.update(doc(db, ...PUBLIC_DATA_PATH, 'rooms', r.id), { occupied: increment(-comp.length) });
          await commitNow(cb);
        }
      }
      // Шале: после выезда дом ждёт уборки (снимает кнопка «Убрано» в «Номерах»)
      if (r && (r.kind === 'chalet' || isChaletHostel(guest.hostelId)) && !guest.chaletCompanion) {
        updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', r.id), {
          cleanStatus: 'dirty', dirtyAt: new Date().toISOString(), dirtyBy: currentUser.login || '',
        }).catch(() => {});
      }

      const hostelLabel = hostelName(guest.hostelId, lang);
      const checkoutMsg = `🚪 <b>${t('gaTgCheckoutTitle')}</b>\n👤 ${escapeTg(guest.fullName)}\n🛏 ${hostelLabel} · ${t('gaRoomShort')} ${guest.roomNumber || '—'}\n📅 ${t('gaCheckedInDate')}: ${new Date(guest.checkInDate).toLocaleDateString('ru')}\n💰 ${t('gaTotal')}: ${(final.totalPrice || 0).toLocaleString()} ${t('gaSum')}\n👷 ${t('gaCashier')}: ${escapeTg(currentUser.name || currentUser.login)}`;
      sendTelegramMessage(checkoutMsg, 'checkout', null, false, guest.hostelId);

      if (balancePart > 0) {
        const clientRec = clients.find(c => c.passport && guest.passport &&
          c.passport.replace(/\s/g,'').toUpperCase() === guest.passport.replace(/\s/g,'').toUpperCase());
        if (clientRec) {
          await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'clients', clientRec.id), { ...clientStamp(), 
            balance: increment(balancePart),
          });
        }
      }

      if (cashPart > 0) {
        await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'expenses'), {
          amount: cashPart, category: 'Возврат',
          comment: `Возврат: ${guest.fullName} (${guest.passport})`,
          date: new Date().toISOString(),
          staffId: currentUser.id || currentUser.login,
          hostelId: currentUser.hostelId || guest.hostelId,
        });
        const refundMsg = `💸 <b>${t('gaTgRefundTitle')}</b>\n👤 ${escapeTg(guest.fullName)}\n💵 ${t('gaAmount')}: ${cashPart.toLocaleString()} ${t('gaSum')}\n👷 ${t('gaCashier')}: ${escapeTg(currentUser.name || currentUser.login)}`;
        sendTelegramMessage(refundMsg, 'refund', null, false, guest.hostelId);
      }

      // Fix 10: логируем выселение в auditLog
      logAction(currentUser, 'checkout', {
        guestName: guest.fullName, roomNumber: guest.roomNumber,
        totalPrice: final.totalPrice, refund: cashPart, balanceTopUp: balancePart,
      });

      // Авто-снятие кадастр-регистраций при выселении гостя.
      // Матчим по guestId, паспорту ИЛИ имени — т.к. старые/ручные регистрации
      // могли быть созданы с другим guestId (id клиента) или вообще без него,
      // и тогда по выселенному гостю продолжали идти алерты «истекает регистрация».
      // Тот же человек живёт по другой записи (переезд, продолжение, вернулся) —
      // его регистрация действует, снимать её нельзя.
      try {
        const toRemove = livesAgain ? [] : (cadastreRegs || []).filter(r =>
          r.status === 'active' && cadastreMatches(r, guest));
        const removedAt = new Date().toISOString();
        for (const r of toRemove) {
          await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'cadastreRegistrations', r.id), {
            status: 'removed', removedAt, removedBy: 'auto_checkout',
          });
        }
      } catch (cadErr) {
        console.warn('[checkout] Не удалось снять кадастр-регистрации:', cadErr.message);
      }

    } catch (e) {
      console.error('handleCheckOut error:', e);
      showNotification(t('gaErrorPrefix') + e.message, 'error');
    }
  };

  // Выселение рабочих по договору (вкладка «Рабочие» в договоре; кассир и
  // админ). Денег у записи нет: сутки фиксируются на момент выселения и
  // остаются в «Начислено» договора. Вывод из e-mehmon — как у всех.
  const handleCheckOutWorkers = async (list) => {
    const items = (list || []).filter(g => isContractWorker(g) && g.status === 'active');
    if (!items.length) return 0;
    let n = 0;
    const skipExtra = new Set(items.map(x => x.id));
    for (const guest of items) {
      try {
        const now = new Date();
        const patch = workerCheckoutPatch(guest, now);
        await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', guest.id), { ...changeStamp(), ...patch, totalPrice: 0 });
        const normPass = (v) => String(v || '').replace(/\s/g, '').toUpperCase();
        const livesAgain = !!guest.passport && guests.some(x =>
          x.id !== guest.id && x.status === 'active' && x.passport &&
          normPass(x.passport) === normPass(guest.passport) && (x.hostelId || 'hostel1') === (guest.hostelId || 'hostel1'));
        if (onEmehmonDepart && guest.emehmonReg && !guest.emehmonOut && !livesAgain && window.electronAPI?.emehmonDeparture) {
          onEmehmonDepart({ ...guest, ...patch });
        }
        await upsertClient({ ...guest, checkOutDate: patch.checkOutDate }, { incrementVisits: false });
        const r = rooms.find(i => i.id === guest.roomId);
        if (r) await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', r.id), { occupied: increment(-1) });
        // по одному: следующий выселяемый мог уже освободить ту же кровать
        if (!items.some(x => x.id !== guest.id && x.roomId === guest.roomId && String(x.bedId) === String(guest.bedId))) await moveExtraToFreedBed(guest, skipExtra);
        try {
          const toRemove = livesAgain ? [] : (cadastreRegs || []).filter(x => x.status === 'active' && cadastreMatches(x, guest));
          for (const x of toRemove) {
            await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'cadastreRegistrations', x.id), {
              status: 'removed', removedAt: now.toISOString(), removedBy: 'auto_checkout',
            });
          }
        } catch (_) { /* снимется сверкой */ }
        logAction(currentUser, 'checkout', {
          guestName: guest.fullName, roomNumber: guest.roomNumber, totalPrice: 0,
          contractWorker: true, contractGroupId: guest.contractGroupId, days: patch.days,
        });
        const hostelLabel = hostelName(guest.hostelId, lang);
        sendTelegramMessage(`🚪 <b>${t('gaTgCheckoutTitle')}</b>\n👤 ${escapeTg(guest.fullName)}${guest.specialty ? ' · ' + escapeTg(guest.specialty) : ''}\n🛏 ${hostelLabel} · ${t('gaRoomShort')} ${guest.roomNumber || '—'}\n📄 ${t('cwContract')}: ${escapeTg(guest.contractGroupName || '')} · ${patch.days} ${t('gaDaysShort')}\n👷 ${t('gaCashier')}: ${escapeTg(currentUser.name || currentUser.login)}`, 'checkout');
        n++;
      } catch (e) {
        console.error('handleCheckOutWorkers error:', e);
        showNotification(t('gaErrorPrefix') + e.message, 'error');
      }
    }
    if (n) showNotification(t('cwCheckedOut').replace('{n}', n), 'success');
    return n;
  };

  const handlePayment = async (guestId, amounts) => {
    if (isContractWorker(guests.find(x => x.id === guestId))) { showNotification(t('cwPayByContract'), 'error'); return; }
    try {
      const safeStaffId = currentUser.id || currentUser.login;
      const { cash = 0, card = 0, qr = 0, transfer = 0, balance: balanceUsed = 0 } = amounts;
      const total = cash + card + qr + transfer + balanceUsed;
      // Firestore offline persistence (persistentLocalCache) handles queuing automatically.
      // We also track in offlineQueue for Electron temp-file safety and UI badge.
      const g = guests.find(x => x.id === guestId);
      if (!isOnline) {
        enqueuePayment({ guestId, amounts: { cash, card, qr }, staffId: safeStaffId,
          hostelId: currentUser.hostelId, guestName: g?.fullName || '' });
      }
      const currentPaid = g ? (g.amountPaid || (g.paidCash||0) + (g.paidCard||0) + (g.paidQR||0)) : 0;
      // ПЕРЕПЛАТА НЕ ЗАЧИСЛЯЕТСЯ НА БАЛАНС ВО ВРЕМЯ ПРОЖИВАНИЯ.
      // Пока гость живёт, переплата — это предоплата за будущие дни: при продлении
      // она гасит начисление. Раньше её сразу кидали на баланс, и деньги начинали
      // существовать дважды (и как оплата гостя, и как баланс клиента), а при
      // продлении/урезании/повторной доплате зачислялись снова и снова.
      // На баланс переплата уходит только осознанно при выселении, где кассир
      // выбирает «вернуть / оставить на балансе / смешанно».
      const totalOverpay = Math.max(0, currentPaid + total - (g?.totalPrice || 0) - (Number(g?.servicesTotal) || 0));
      const overpay = 0;
      const guestUpdate = {
        paidCash: increment(cash), paidCard: increment(card), paidQR: increment(qr),
        ...(transfer > 0 ? { paidTransfer: increment(transfer) } : {}),
        amountPaid: increment(total),
      };
      if (balanceUsed > 0) guestUpdate.paidBalance = increment(balanceUsed);
      const normStr = s => (s||'').replace(/\s/g,'').toUpperCase();
      // Клиент строго по паспорту; по ФИО — только когда паспорта нет ни у кого
      // из однофамильцев (иначе деньги уходили чужому человеку с тем же именем).
      const clientRec = g ? (
        (g.passport && clients.find(c => c.passport && normStr(c.passport) === normStr(g.passport))) ||
        (!g.passport && (() => {
          const sameName = clients.filter(c => g.fullName && normStr(c.fullName) === normStr(g.fullName));
          return sameName.length === 1 ? sameName[0] : null;
        })())
      ) || null : null;
      // Оплата после выезда — погашение долга, во время проживания — доплата
      const purpose = g && g.status === 'checked_out' ? 'debt' : 'payment';
      const payDate = new Date().toISOString();
      const batch = writeBatch(db);
      const { ids: paymentIds, svcTotal, svcItems } = addGuestPaymentDocs(batch, g || { id: guestId }, { cash, card, qr, transfer }, safeStaffId,
        { purpose, guestName: g?.fullName, roomNumber: g?.roomNumber }, payDate);
      batch.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', guestId), { ...changeStamp(), ...guestUpdate, ...(paymentIds.length ? { lastPaymentAt: payDate } : {}) });
      if (balanceUsed > 0 && clientRec) {
        batch.update(doc(db, ...PUBLIC_DATA_PATH, 'clients', clientRec.id), { ...clientStamp(), balance: increment(-balanceUsed) });
      }
      commitInBackground(batch);
      if (total > 0) {
        logAction(currentUser, purpose === 'debt' ? 'debt_pay' : 'payment', {
          guestId, guestName: g?.fullName || '', roomNumber: g?.roomNumber || '',
          amount: total, cash, card, qr, transfer, balance: balanceUsed, paymentIds,
          ...(svcTotal > 0 ? { services: svcTotal, servicesItems: svcItems } : {}),
        });
      }
      if (totalOverpay > 0) {
        showNotification(t('gaOverpayNote').replace('{sum}', totalOverpay.toLocaleString()), 'info');
      }
      if (total > 0) {
        pushUndo({ type: 'payment', label: `${total.toLocaleString()} сум — ${g?.fullName || guestId}`,
          guestId, paymentIds, cash, card, qr,
          overpay, balanceUsed, overpayClientId: clientRec?.id || null });
        if (g) {
          const hostelLabel = hostelName(g.hostelId, lang);
          const payMsg = `💵 <b>${t('gaPaymentAccepted')}</b>\n👤 ${escapeTg(g.fullName)}\n🛏 ${hostelLabel} · ${t('gaRoomShort')} ${g.roomNumber || '—'}\n💰 ${total.toLocaleString()} ${t('gaSum')}\n👷 ${t('gaCashier')}: ${escapeTg(currentUser.name || currentUser.login)}`;
          sendTelegramMessage(payMsg, 'paymentAdded', null, false, g.hostelId);
        }
        // Авто-регистрация e-mehmon (граждане Узбекистана) — по факту первой оплаты
        // (заселение было в долг → регистрируем сейчас). emehmonSkip уважаем.
        if (g && g.status === 'active' && g.country === 'Узбекистан' && !noRegistration(g.hostelId) &&
            !g.emehmonReg && !g.emehmonSkip &&
            onEmehmonAutoArrival && window.electronAPI?.emehmonArrivalAuto) {
          onEmehmonAutoArrival(g);
        } else if (g && g.status === 'active' && g.country && g.country !== 'Узбекистан' && !noRegistration(g.hostelId) &&
            !g.emehmonReg && !g.emehmonSkip &&
            onForeignArrival && window.electronAPI?.emehmonPassportCheck) {
          // Иностранец, заселённый в долг: оплата пришла — регистрация в срок.
          // В состоянии гость ещё без этой оплаты, поэтому сумму передаём явно.
          onForeignArrival({ ...g, amountPaid: (Number(g.amountPaid) || 0) + total });
        }
      }
      setGuestDetailsModal({ open: false, guest: null });
      showNotification(isOnline ? t('gaPaymentAccepted') : t('gaPaymentSavedOffline'), isOnline ? 'success' : 'warning');
    } catch (e) {
      showNotification(e.message, 'error');
    }
  };

  /**
   * Продление по новому тарифу (уточнение владельца 2026-10-01): гость живёт по
   * старой цене (оплаченные дни не трогаем) или пришёл ночным заездом —
   * продлённые сутки идут новым проживанием с конца оплаченных дней по цене
   * тарифа (utils/stayPlans.js buildContinuation). Оплата продления — на него.
   */
  const extendToNewTariff = async (eg, { extendDays, payCash = 0, payCard = 0, payQR = 0, rate = 0 }) => {
    const safeStaffId = currentUser.id || currentUser.login;
    const now = new Date();
    // rate — цена из окна продления (с одобренным понижением); без неё — тариф
    const price = Number(rate) > 0 ? Math.round(Number(rate))
      : (planPrice(eg.hostelId, PLAN_ROOM, eg.country, now, getConfig())
        // ночной гость дальше платит обычную цену комнаты, а не ночную
        || (eg.nightPromo ? minNightPrice(eg.hostelId, eg.roomNumber, now, undefined, { country: eg.country, days: extendDays }) : 0)
        || Number(eg.pricePerNight) || 0);
    const r = buildContinuation(eg, { days: extendDays, price, plan: PLAN_ROOM, servicesPaid: servicesPaidOf(eg.id), now });
    if (!r) { showNotification(t('planNothingToSwitch'), 'error'); return; }
    const nowIso = now.toISOString();
    const payTotal = payCash + payCard + payQR;
    const batch = writeBatch(db);
    const nRef = doc(collection(db, ...PUBLIC_DATA_PATH, 'guests'));
    const newGuest = { ...r.newGuest, lastExtendedBy: safeStaffId, lastExtendedAt: nowIso };
    let paymentIds = [];
    if (payTotal > 0) {
      paymentIds = addGuestPaymentDocs(batch, { ...newGuest, id: nRef.id }, { cash: payCash, card: payCard, qr: payQR }, safeStaffId,
        { purpose: 'extend', guestName: eg.fullName, roomNumber: eg.roomNumber, extendDays: Number(extendDays) || 0, untilDate: newGuest.checkOutDate }, nowIso).ids;
      newGuest.paidCash = (Number(newGuest.paidCash) || 0) + payCash;
      newGuest.paidCard = (Number(newGuest.paidCard) || 0) + payCard;
      newGuest.paidQR = (Number(newGuest.paidQR) || 0) + payQR;
      newGuest.amountPaid = (Number(newGuest.amountPaid) || 0) + payTotal;
      newGuest.lastPaymentAt = nowIso;
    }
    batch.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', eg.id), { ...changeStamp(), ...r.oldPatch, continuedBy: nRef.id });
    batch.set(nRef, newGuest);
    await commitNow(batch);
    logAction(currentUser, 'extend', {
      guestId: nRef.id, guestName: eg.fullName || '', roomNumber: eg.roomNumber || '', continuedFrom: eg.id,
      days: Number(extendDays) || 0, fromDate: newGuest.checkInDate, toDate: newGuest.checkOutDate,
      addedPrice: newGuest.totalPrice, totalPrice: newGuest.totalPrice, amount: payTotal, cash: payCash, card: payCard, qr: payQR, paymentIds,
    });
    setGuestDetailsModal({ open: false, guest: null });
    showNotification(t('extendNewTariffDone').replace('{days}', extendDays).replace('{price}', price.toLocaleString('ru-RU'))
      .replace('{date}', new Date(newGuest.checkInDate).toLocaleDateString('ru-RU')), 'success');
  };

  /**
   * Иностранец первого филиала (15.11.2026): продлённые сутки по правилу —
   * меньше 5 суток 100 000, от 5 — 90 000. Если эта цена не совпадает с ценой
   * записи, продление идёт новым проживанием с конца оплаченных дней, чтобы
   * прожитые сутки остались по своей цене.
   */
  const foreignRateDiffers = (g, extData) => {
    const rate = Math.round(Number(extData?.rate) || 0);
    return !!extData?.foreign && rate > 0 && !!g?.checkOutDate
      && !!foreignRule(g.hostelId, g.country, new Date()) && rate !== Math.round(Number(g.pricePerNight) || 0);
  };

  /** У записи уже есть продолжение — продлеваем продолжение (на его цене), а не старую запись. */
  const extendContinuationOf = async (eg, extData) => {
    const target = guests.find(x => x.id === eg.continuedBy);
    if (!target || !(target.status === 'active' || target.status === 'booking')) return false;
    // Иностранец, цена продления другая — ещё одно продолжение по этой цене
    if (foreignRateDiffers(target, extData)) { await extendToNewTariff(target, extData); return true; }
    const d = Number(extData.extendDays) || 0;
    const co = new Date(target.checkOutDate); co.setDate(co.getDate() + d); co.setHours(12, 0, 0, 0);
    return handleExtendGuest(target.id, {
      ...extData, extendDays: d,
      prevDays: Number(target.days) || 0, prevTotalPrice: Number(target.totalPrice) || 0, prevCheckOut: target.checkOutDate,
      prevBonusCheckOut: null, prevStatus: target.status,
      newDays: (Number(target.days) || 0) + d,
      // rate — цена из окна (одобренное понижение); без неё — цена продолжения
      newTotalPrice: (Number(target.totalPrice) || 0) + d * (Number(extData.rate) > 0 ? Number(extData.rate) : (Number(target.pricePerNight) || 0)),
      newCheckOut: co.toISOString(), keepStatus: true,
    });
  };

  /** Шале: занять в замке дома ночи до newCheckOut. false — дом занят (тост уже показан). */
  const reserveChaletNights = async (g, newCheckOut) => {
    const all = nightsOf(chaletDay(g.checkInDate), chaletDay(newCheckOut));
    const cur = new Set(nightsOf(chaletDay(g.checkInDate), chaletDay(g.checkOutDate)));
    const extra = all.filter(d => !cur.has(d));
    if (!extra.length) return true;
    const skip = [g.id, g.chaletGroupId];
    const local = houseConflict(guests, g.roomId, extra[0], extra.length, skip);
    if (local) { showNotification(t('chlBusy').replace('{name}', local.fullName || '—'), 'error'); return false; }
    try {
      const busy = await runTransaction(db, async (tx) => {
        const lock = await lockHouse(tx, g.roomId, extra, skip);
        if (lock.conflict) return lock.conflict;
        writeLock(tx, lock, { [g.id]: all });
        return null;
      });
      if (busy) { showNotification(t('chlBusy').replace('{name}', busy.fullName || '—'), 'error'); return false; }
      return true;
    } catch (e) {
      showNotification(t('gaExtendErrorPrefix') + (e?.message || e), 'error');
      return false;
    }
  };

  const handleExtendGuest = async (guestId, extData) => {
    const xg = guests.find(x => x.id === guestId);
    // Рабочий по договору продлевается сам в 00:00
    if (isContractWorker(xg)) { showNotification(t('cwAutoExtend'), 'info'); return; }
    // Шале: продлить можно только на свободные ночи (следующая бронь дома) — с замком дома
    if (xg?.chaletGroupId && extData?.newCheckOut && !(await reserveChaletNights(xg, extData.newCheckOut))) return;
    if (xg?.continuedBy && xg.status === 'active') {
      try { if (await extendContinuationOf(xg, extData) !== false) return; }
      catch (e) { showNotification(t('gaExtendErrorPrefix') + (e?.message || e), 'error'); return; }
    }
    if (xg && xg.status === 'active' && (extendsToNewTariff(xg, new Date(), getConfig()) || foreignRateDiffers(xg, extData))) {
      try { await extendToNewTariff(xg, extData); }
      catch (e) { showNotification(t('gaExtendErrorPrefix') + (e?.message || e), 'error'); }
      return;
    }
    try {
      const safeStaffId = currentUser.id || currentUser.login;
      const { extendDays, payCash = 0, payCard = 0, payQR = 0,
              prevDays, prevTotalPrice, prevCheckOut, prevBonusCheckOut = null, prevStatus,
              newDays, newTotalPrice, newCheckOut } = extData;
      // Бонус: если он остаётся ДО нового checkOut — оставляем на месте (бонус будет посередине бара);
      // иначе сдвигаем на тот же офсет (старое поведение, если продлевают не от конца бонуса).
      let bonusUpdate;
      if (prevBonusCheckOut) {
        const prevBonusMs  = new Date(prevBonusCheckOut).getTime();
        const newCheckOutMs = new Date(newCheckOut).getTime();
        if (prevBonusMs <= newCheckOutMs) {
          // Бонус теперь в середине — не трогаем bonusCheckOutDate
          bonusUpdate = {};
        } else {
          // Бонус всё ещё после checkOut — сдвигаем на тот же офсет
          const extendOffsetMs = newCheckOutMs - new Date(prevCheckOut).getTime();
          const newBonusMs = prevBonusMs + extendOffsetMs;
          bonusUpdate = { bonusCheckOutDate: new Date(newBonusMs).toISOString() };
        }
      } else {
        bonusUpdate = { bonusCheckOutDate: deleteField() };
      }
      const extensionAddedPrice = newTotalPrice - prevTotalPrice;
      const nowIso = new Date().toISOString();
      const payTotal = payCash + payCard + payQR;
      const eg = guests.find(x => x.id === guestId);
      const batch = writeBatch(db);
      let paymentIds = [];
      if (payTotal > 0) {
        // оплата при продлении тоже сначала гасит неоплаченные услуги по счёту
        paymentIds = addGuestPaymentDocs(batch, eg || { id: guestId }, { cash: payCash, card: payCard, qr: payQR }, safeStaffId,
          { purpose: 'extend', guestName: eg?.fullName, roomNumber: eg?.roomNumber, extendDays: Number(extendDays) || 0, untilDate: newCheckOut }, nowIso).ids;
      }
      batch.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', guestId), { ...changeStamp(), 
        days: newDays, totalPrice: newTotalPrice, checkOutDate: newCheckOut, ...(extData.keepStatus ? {} : { status: 'active' }),
        lastExtendedBy: safeStaffId,
        lastExtendedAt: nowIso,
        lastExtensionPrice: extensionAddedPrice,
        ...bonusUpdate,
        ...(payTotal > 0 ? {
          paidCash: increment(payCash), paidCard: increment(payCard), paidQR: increment(payQR), amountPaid: increment(payTotal),
          lastPaymentAt: nowIso,
        } : {}),
      });
      // Шале: продление дома — спутники живут до той же даты (цена только у главного)
      if (eg?.chaletGroupId && !eg.chaletCompanion) {
        guests.filter(x => x.chaletGroupId === eg.chaletGroupId && x.id !== guestId && x.status === 'active')
          .forEach(x => batch.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', x.id), { ...changeStamp(), days: newDays, checkOutDate: newCheckOut }));
      }
      commitInBackground(batch, 'gaExtendErrorPrefix');
      const g = eg;
      logAction(currentUser, 'extend', {
        guestId, guestName: g?.fullName || '', roomNumber: g?.roomNumber || '',
        days: Number(extendDays) || 0, fromDate: prevCheckOut || '', toDate: newCheckOut || '',
        newDays: Number(newDays) || 0, addedPrice: extensionAddedPrice, totalPrice: newTotalPrice,
        amount: payTotal, cash: payCash, card: payCard, qr: payQR, paymentIds,
      });
      pushUndo({ type: 'extend', label: `+${extendDays} дн. — ${g?.fullName || guestId}`, guestId, prevDays, prevTotalPrice, prevCheckOut, prevBonusCheckOut, prevStatus, paymentIds, payCash, payCard, payQR });
      if (g) {
        const extMsg = `📅 <b>${t('gaTgExtendTitle')}</b>\n👤 ${escapeTg(g.fullName)}\n➕ +${extendDays} ${t('gaDaysShort')} → ${new Date(newCheckOut).toLocaleDateString('ru')}\n💵 ${t('gaSurcharged')}: ${payTotal.toLocaleString()} ${t('gaSum')}\n👷 ${t('gaCashier')}: ${escapeTg(currentUser.name || currentUser.login)}`;
        sendTelegramMessage(extMsg, 'guestExtended', null, false, g.hostelId);
      }
      setGuestDetailsModal({ open: false, guest: null });
      showNotification(t('extendedByDays').replace('{days}', extendDays), 'success');
    } catch (e) {
      showNotification(t('gaExtendErrorPrefix') + e.message, 'error');
    }
  };

  const handleSuperPayment = async (guestId, amount, method = 'cash') => {
    try {
      const methodField = method === 'card' ? 'paidCard' : method === 'qr' ? 'paidQR' : 'paidCash';
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', guestId), { ...changeStamp(), 
        [methodField]: increment(amount), amountPaid: increment(amount), superAdjusted: increment(amount),
        superAdjustedBy: currentUser.login || currentUser.id || 'unknown',
        superAdjustedAt: new Date().toISOString(),
      });
      // Зачёт не идёт в кассу/выручку, но фиксируется в аудит-логе — чтобы был след,
      // кто и кому зачёл сумму (виден владельцу/super).
      const g = guests.find(x => x.id === guestId);
      logAction(currentUser, 'super_payment', {
        guestId, guestName: g?.fullName || '', amount, method,
      });
      setGuestDetailsModal({ open: false, guest: null });
      showNotification(t('gaAmountCredited'));
    } catch (e) {
      showNotification(e.message, 'error');
    }
  };

  const handleBulkExtend = async (guestIds, days) => {
    if (!guestIds?.length || !days) return;
    let count = 0;
    try {
    for (const guestId of guestIds) {
      const guest = guests.find(g => g.id === guestId);
      if (!guest || guest.status !== 'active') continue;
      if (isContractWorker(guest)) continue; // продлевается сам в 00:00
      // Иностранец первого филиала — продлённые сутки по правилу (100 000 / от 5 суток 90 000)
      const fr = !guest.priceReductionAllowed ? foreignRule(guest.hostelId, guest.country, new Date()) : null;
      const fx = fr ? { rate: foreignNightFloor(fr, days), foreign: true } : {};
      if (guest.continuedBy || extendsToNewTariff(guest, new Date(), getConfig()) || foreignRateDiffers(guest, fx)) {
        await handleExtendGuest(guestId, { extendDays: days, ...fx });
        count++;
        continue;
      }
      // Берём фактический диапазон (CI→CO), чтобы не опираться на устаревшее поле days
      const ciMs = new Date(guest.checkInDate  || guest.checkInDateTime || 0).getTime();
      const coMs = new Date(guest.checkOutDate || 0).getTime();
      const actualDays = (ciMs && coMs) ? Math.max(parseInt(guest.days || 1), Math.round((coMs - ciMs) / 86400000)) : parseInt(guest.days || 1);
      const newDays  = actualDays + days;
      // Не обнуляем начисление у гостей с нулевой ставкой (пакет/долг): если
      // pricePerNight = 0, но totalPrice задан — берём фактическую ставку из
      // totalPrice/дни, иначе продление стёрло бы долг в 0.
      const ppn = parseInt(guest.pricePerNight || 0)
        || (parseInt(guest.totalPrice || 0) && actualDays ? Math.round(parseInt(guest.totalPrice) / actualDays) : 0);
      const newTotal = ppn > 0 ? ppn * newDays : parseInt(guest.totalPrice || 0);
      const co = new Date(guest.checkOutDate || Date.now()); co.setDate(co.getDate() + days);
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', guestId), { ...changeStamp(), 
        days: newDays, totalPrice: newTotal, checkOutDate: co.toISOString(), status: 'active',
      });
      count++;
    }
    if (count > 0) logAction(currentUser, 'extend_bulk', {
      days, count, guestNames: guestIds.map(id => guests.find(g => g.id === id)?.fullName).filter(Boolean).slice(0, 30).join(', '),
    });
    if (count > 0) showNotification(t('gaExtendedForGuests').replace('{n}', days).replace('{count}', count), 'success');
    } catch (e) {
      showNotification(t('gaExtendErrorPrefix') + e.message, 'error');
    }
  };

  const handleCreateDebt = async (client, amount) => {
    try {
      const safeStaffId = currentUser.id || currentUser.login || 'unknown';
      await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'guests'), {
        fullName: client.fullName, passport: client.passport,
        country: client.country, birthDate: client.birthDate,
        staffId: safeStaffId, checkInDate: new Date().toISOString(),
        days: 0, roomId: 'DEBT_ONLY', roomNumber: '-', bedId: '-',
        pricePerNight: 0, totalPrice: amount,
        paidCash: 0, paidCard: 0, paidQR: 0, amountPaid: 0,
        status: 'debt',
        hostelId: currentUser.role === 'admin' ? selectedHostelFilter : currentUser.hostelId,
      });
      const debtMsg = `⚠️ <b>${t('gaTgDebtTitle')}</b>\n👤 ${escapeTg(client.fullName)}\n💰 ${t('gaAmount')}: ${amount.toLocaleString()} ${t('gaSum')}\n👷 ${t('gaCashier')}: ${escapeTg(currentUser.name || currentUser.login)}`;
      sendTelegramMessage(debtMsg, 'debtAlert');
      showNotification(t('gaDebtCreated'));
    } catch (e) {
      showNotification(t('gaDebtCreateError'), 'error');
    }
  };

  const handleActivateBooking = async (guest) => {
    // Групповая бронь (несколько мест): активировать одной записью нельзя —
    // каждый человек заселяется отдельно со своим паспортом (кнопка «Заселить»
    // в заявке ведёт через окно заселения по одному).
    const bedsTotal = parseInt(guest.beds, 10) || 1;
    if (bedsTotal - (parseInt(guest.seatedCount, 10) || 0) > 1) {
      showNotification(t('gaGroupBookingSeatEach').replace('{n}', bedsTotal), 'error');
      return false;
    }
    // У брони с сайта место не выбрано — активация без койки создаст «гостя без места»
    if (!guest.roomId || !guest.bedId || guest.bedId === '-') {
      showNotification(t('gaBookingNoBed'), 'error');
      return false;
    }
    // Паспортные данные обязательны при фактическом заселении: бронь создаётся
    // без них, но активировать её «вслепую» нельзя (e-mehmon, госучёт).
    const passOk = (guest.passport || '').replace(/\s/g, '').length >= 5;
    if (!passOk || !guest.birthDate) {
      showNotification(t('gaBookingNeedPassport'), 'error');
      return false;
    }
    // Иностранцу e-mehmon требует дату выдачи паспорта — как в окне заселения.
    if (guest.country && guest.country !== 'Узбекистан' && !guest.passportIssueDate) {
      showNotification(t('foreignNeedIssueDate'), 'error');
      return false;
    }
    // Бронь с сайта/бота приходит без страны: на экранах она читалась как
    // Узбекистан, но без флага и вне статистики. Записываем явно.
    const activate = { status: 'active', ...(guest.country ? {} : { country: 'Узбекистан' }) };
    await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', guest.id), { ...activate, ...changeStamp() });
    const r = rooms.find(i => i.id === guest.roomId);
    logAction(currentUser, 'booking_activate', { guestId: guest.id, guestName: guest.fullName || '', roomNumber: guest.roomNumber || '', bedId: guest.bedId || '', days: Number(guest.days) || 0, checkOutDate: guest.checkOutDate || '' });
    if (r) await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', r.id), { occupied: increment(1) });
    await upsertClient({ ...guest, ...activate });
    // Отмена действия: вернуть статус «бронь» и счётчик занятости комнаты
    pushUndo({
      type: 'activate_booking',
      label: `Заселение брони — ${guest.fullName}${guest.roomNumber ? ` (комн. ${guest.roomNumber})` : ''}`,
      guestId: guest.id, roomId: r?.id || null,
    });
    // Бронь с сайта/бота: сообщаем «гость заселён» (сайт + Telegram гостю)
    if (guest.bookingCode) notifySiteBooking(guest, 'checked_in');
    setGuestDetailsModal({ open: false, guest: null });
    showNotification(t('gaActivated'));
    return true;
  };

  const handleSplitGuest = async (orig, splitAfterDays, gapDays) => {
    try {
      const firstLegDays = parseInt(splitAfterDays);
      const gap = parseInt(gapDays);
      const totalOriginalDays = parseInt(orig.days);
      const remainingDays = totalOriginalDays - firstLegDays;
      if (remainingDays <= 0) return;
      const price = parseInt(orig.pricePerNight) || (totalOriginalDays > 0 ? Math.round((parseInt(orig.totalPrice) || 0) / totalOriginalDays) : 0);
      // Оплата закрывает первую часть в первую очередь; остаток (долг) — на вторую,
      // а не размазывается пропорционально (иначе появлялся «долг-хвост»).
      // Делим ВСЕ способы оплаты, включая перевод и баланс, иначе внесённые ими
      // деньги пропадают и гость ошибочно оказывается в долгу.
      const sCash = Number(orig.paidCash) || 0, sCard = Number(orig.paidCard) || 0;
      const sQR = Number(orig.paidQR) || 0, sTr = Number(orig.paidTransfer) || 0;
      const sBal = Number(orig.paidBalance) || 0;
      const totalPaid = Math.max(Number(orig.amountPaid) || 0, sCash + sCard + sQR + sTr + sBal);
      const firstCost = firstLegDays * price;
      const firstPaid = Math.min(totalPaid, firstCost);
      const r1 = totalPaid > 0 ? firstPaid / totalPaid : 1;
      const c1 = Math.round(sCash * r1), c2 = sCash - c1;
      const d1 = Math.round(sCard * r1), d2 = sCard - d1;
      const q1 = Math.round(sQR   * r1), q2 = sQR   - q1;
      const t1 = Math.round(sTr   * r1), t2 = sTr   - t1;
      const b1 = Math.round(sBal  * r1), b2 = sBal  - b1;
      const paid1 = Math.round(totalPaid * r1), paid2 = totalPaid - paid1;
      const stay1 = getStayDetails(orig.checkInDate, firstLegDays);
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', orig.id), { ...changeStamp(), 
        days: firstLegDays, totalPrice: firstLegDays * price,
        amountPaid: paid1,
        paidCash: c1, paidCard: d1, paidQR: q1, paidTransfer: t1, paidBalance: b1,
        checkOutDate: stay1.end.toISOString(),
      });
      const secondStart = new Date(stay1.end);
      secondStart.setDate(secondStart.getDate() + gap);
      secondStart.setHours(12, 0, 0, 0);
      const stay2 = getStayDetails(secondStart.toISOString(), remainingDays);
      const nowForSplit = new Date();
      const newGuest = {
        ...orig, id: undefined,
        checkInDate: secondStart.toISOString(), checkOutDate: stay2.end.toISOString(),
        days: remainingDays, pricePerNight: price, totalPrice: remainingDays * price,
        amountPaid: paid2,
        paidCash: c2, paidCard: d2, paidQR: q2, paidTransfer: t2, paidBalance: b2,
        // Если вторая часть начинается в будущем — ставим 'booking', чтобы авто-выселение
        // её не трогало и она не показывалась как просроченная.
        status: secondStart > nowForSplit ? 'booking' : 'active',
        checkInDateTime: null, checkIn: null,
      };
      delete newGuest.id;
      // Вторая часть (после паузы) — новая регистрация в e-mehmon: сбрасываем отметки,
      // система оформит её при наступлении даты возврата.
      // Раньше сбрасывали только отметку e-mehmon: «зарегистрирован в журнале»,
      // решение по «ситуации», заявка кассы и лист прошлого заезда переезжали в
      // новую часть, и её считали уже зарегистрированной.
      NEW_STAY_RESET_KEYS.forEach(k => { delete newGuest[k]; });
      await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'guests'), newGuest);
      showNotification(t('gaSplitSuccess'));
    } catch (e) {
      console.error(e);
      showNotification(t('gaSplitError'), 'error');
    }
  };

  /** Сколько по услугам гостя уже оплачено записями кассы (purpose 'service'). */
  const servicesPaidOf = (guestId) => (payments || [])
    .filter(p => p && p.guestId === guestId && p.purpose === 'service' && !p.reportOnly)
    .reduce((s, p) => s + (Number(p.amount) || 0), 0);

  /**
   * Перевод на тариф «без завтрака / с завтраком» (utils/stayPlans.js).
   * Граница — сегодня; у гостя, заселённого по старым ценам (без поля plan), —
   * дата начала тарифов: новая цена с 1-го для всех (решение владельца).
   * Деление проживания — одним пакетом записи, как у переезда.
   */
  const applyPlanSwitch = (batch, g, plan, at) => {
    const cfg = getConfig();
    const price = planPrice(g.hostelId, plan, g.country, at, cfg);
    const r = buildPlanSwitch(g, { plan, price, at, servicesPaid: servicesPaidOf(g.id) });
    const gRef = doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id);
    if (r.mode === 'reprice') batch.update(gRef, { ...r.patch, ...changeStamp() });
    if (r.mode === 'split') {
      batch.update(gRef, { ...r.oldPatch, ...changeStamp() });
      batch.set(doc(collection(db, ...PUBLIC_DATA_PATH, 'guests')), r.newGuest);
    }
    return { ...r, price };
  };

  const handleSwitchPlan = async (g, plan) => {
    const now = new Date();
    const h = planConfig(g?.hostelId, now, getConfig());
    if (!g?.id || !h) { showNotification(t('planNotActive'), 'error'); return false; }
    // С сегодняшнего дня всегда: оплаченные прежние дни не трогаем (владелец 2026-10-01)
    const at = now;
    try {
      if (!g.plan) {
        // заселён по старым ценам — тот же путь, что у автопересчёта (без двойного деления)
        const r = await applyNewPriceTx(g, at, plan);
        if (!r) { showNotification(t('planNothingToSwitch'), 'error'); return false; }
        logAction(currentUser, 'plan_switch', { guestId: g.id, guestName: g.fullName || '', plan, price: r.price, mode: r.mode, fromStart: true });
        setGuestDetailsModal({ open: false, guest: null });
        showNotification(t('planSwitched').replace('{price}', Number(r.price).toLocaleString('ru-RU')), 'success');
        return true;
      }
      const batch = writeBatch(db);
      const r = applyPlanSwitch(batch, g, plan, at);
      if (r.mode === 'none') { showNotification(t('planNothingToSwitch'), 'error'); return false; }
      await commitNow(batch);
      logAction(currentUser, 'plan_switch', { guestId: g.id, guestName: g.fullName || '', plan, price: r.price, mode: r.mode, passed: r.passed || 0, remaining: r.remaining || 0 });
      setGuestDetailsModal({ open: false, guest: null });
      showNotification(t('planSwitched').replace('{price}', Number(r.price).toLocaleString('ru-RU')), 'success');
      return true;
    } catch (e) {
      showNotification(t('gaErrorPrefix') + e.message, 'error');
      return false;
    }
  };

  /**
   * «Новые цены с 1-го для всех» (решение владельца 2026-10-01: пересчёт сам,
   * без кнопки). Живущие и брони филиала, заселённые по старым ценам (нет поля
   * plan), переводятся на тариф «без завтрака» с даты начала тарифов.
   *
   * Каждый гость — своей транзакцией: она перечитывает гостя и пропускает его,
   * если тариф уже выставлен или он выселен, а продолжение пишет под
   * постоянным id `<гость>_np`. Поэтому пересчёт, запущенный одновременно с
   * нескольких касс, не делит одного гостя дважды.
   */
  const applyNewPriceTx = async (g, at, plan = PLAN_ROOM) => {
    const gRef = doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id);
    const nRef = doc(db, ...PUBLIC_DATA_PATH, 'guests', `${g.id}_np`);
    return runTransaction(db, async (tx) => {
      const cur = await tx.get(gRef);
      if (!cur.exists()) return null;
      const fresh = { id: g.id, ...cur.data() };
      if (fresh.plan || !(fresh.status === 'active' || fresh.status === 'booking')) return null;
      const price = planPrice(fresh.hostelId, plan, fresh.country, at, getConfig());
      const r = buildPlanSwitch(fresh, { plan, price, at, servicesPaid: servicesPaidOf(g.id) });
      if (r.mode === 'none') return null;
      if (r.mode === 'split') {
        const ex = await tx.get(nRef);
        if (ex.exists()) return null;
        tx.update(gRef, { ...r.oldPatch, ...changeStamp() });
        tx.set(nRef, r.newGuest);
      } else {
        tx.update(gRef, { ...r.patch, ...changeStamp() });
      }
      return { mode: r.mode, price };
    });
  };

  const applyNewPrices = async (hostelId, { silent = false } = {}) => {
    const cfg = getConfig();
    const h = planConfig(hostelId, new Date(), cfg);
    if (!h) { if (!silent) showNotification(t('planNotActive'), 'error'); return 0; }
    const list = newPriceCandidates(guests.filter(g => !isContractWorker(g)), hostelId, cfg);
    if (!list.length) { if (!silent) showNotification(t('planNobodyToMove'), 'info'); return 0; }
    const at = new Date(h.from + 'T12:00:00');
    let done = 0, failed = 0;
    for (const c of list) {
      try { if (await applyNewPriceTx(c.guest, at)) done++; }
      catch (e) { failed++; console.error('[newPrices]', c.guest.id, e); }
    }
    if (done) {
      logAction(currentUser, 'plan_new_prices', { hostelId, count: done, failed, from: h.from, auto: silent });
      showNotification(t('planNewPricesDone').replace('{n}', done), 'success');
    }
    if (failed && !silent) showNotification(t('gaErrorPrefix') + failed, 'error');
    return done;
  };

  const handleApplyNewPrices = (hostelId) => applyNewPrices(hostelId);

  /** Вернуть гостю прежнюю цену: транзакция, пропуск, если уже возвращена. */
  const revertOldPriceTx = (g, patch) => {
    const gRef = doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id);
    return runTransaction(db, async (tx) => {
      const cur = await tx.get(gRef);
      if (!cur.exists() || cur.data().oldPriceKept) return false;
      tx.update(gRef, { ...patch, ...changeStamp(), oldPriceRestoredAt: new Date().toISOString() });
      return true;
    });
  };

  /**
   * Автопроверка (App, раз в 10 минут):
   *  1) гостям с оплатой, которых пересчёт 0.15.39 уже перевёл, — прежняя цена;
   *  2) продолжения: прежняя запись закрывается в конце своих дней, бронь-продолжение открывается;
   *  3) пересчёт на новые цены — только тех, кто ничего не платил.
   */
  const autoApplyNewPrices = async () => {
    let n = 0, restored = 0;
    for (const hid of ['hostel1', 'hostel2']) {
      const priced = guests.filter(g => !isContractWorker(g));
      for (const c of [...oldPriceRevertCandidates(priced, hid), ...repricedPrepaidCandidates(priced, hid)]) {
        try { if (await revertOldPriceTx(c.guest, c.patch)) restored++; } catch (e) { console.error('[oldPrice]', c.guest.id, e); }
      }
    }
    const due = continuationsDue(guests.filter(g => !isContractWorker(g)), new Date());
    for (const g of due.close) {
      try {
        await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id), { ...changeStamp(), 
          status: 'checked_out', closedByContinuation: true,
          ...(g.emehmonReg ? { emehmonOut: true, emehmonOutAt: g.checkOutDate, emehmonMovedOut: true } : {}),
        });
      } catch (e) { console.error('[continue close]', g.id, e); }
    }
    for (const g of due.activate) {
      try { await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id), { ...changeStamp(), status: 'active' }); }
      catch (e) { console.error('[continue open]', g.id, e); }
    }
    if (restored) {
      logAction(currentUser, 'plan_old_price_restored', { count: restored });
      showNotification(t('planOldPriceRestored').replace('{n}', restored), 'success');
    }
    for (const hid of ['hostel1', 'hostel2']) n += await applyNewPrices(hid, { silent: true });
    return n + restored;
  };

  const handleMoveGuest = async (g, rid, rnum, bid) => {
    // То же самое место — ничего не делаем (иначе гость ошибочно «выселялся» сплитом)
    if (String(rid) === String(g.roomId) && String(bid) === String(g.bedId)) {
      setMoveGuestModal({ open: false, guest: null });
      showNotification(t('gaGuestAlreadyHere'), 'info');
      return;
    }
    try {
      // Рабочий по договору: денег у записи нет, сутки считаются от заезда —
      // переселение только меняет место (разделение на две записи посчитало
      // бы день переезда дважды)
      if (isContractWorker(g)) {
        await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id), { ...changeStamp(), roomId: rid, roomNumber: rnum, bedId: bid });
        setMoveGuestModal({ open: false, guest: null });
        setGuestDetailsModal({ open: false, guest: null });
        logAction(currentUser, 'move', { guestId: g.id, guestName: g.fullName || '', fromRoom: g.roomNumber || '', fromBed: g.bedId || '', toRoom: rnum || '', toBed: bid || '', contractWorker: true });
        showNotification(t('gaMoved'));
        return;
      }
      const now = new Date();
      const todayNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);

      // Парсим дату заезда аналогично parseDate в CalendarView
      const rawCheckIn = new Date(g.checkInDate);
      if (!g.checkInDate.includes('T')) rawCheckIn.setHours(12, 0, 0, 0);

      const daysPassed = Math.floor((todayNoon - rawCheckIn) / 86400000);

      // Если гость ещё не заехал (бронь на будущее) — просто переносим комнату
      if (daysPassed <= 0) {
        await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id), { ...changeStamp(), roomId: rid, roomNumber: rnum, bedId: bid });
        setMoveGuestModal({ open: false, guest: null });
        setGuestDetailsModal({ open: false, guest: null });
        logAction(currentUser, 'move', { guestId: g.id, guestName: g.fullName || '', fromRoom: g.roomNumber || '', fromBed: g.bedId || '', toRoom: rnum || '', toBed: bid || '' });
        showNotification(t('gaMoved'));
        return;
      }

      const totalDays = parseInt(g.days) || 1;
      const remainingDays = totalDays - daysPassed;

      // Если оставшихся дней нет — просто обновляем комнату (гость уже давно выселен)
      if (remainingDays <= 0) {
        await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id), { ...changeStamp(), roomId: rid, roomNumber: rnum, bedId: bid });
        setMoveGuestModal({ open: false, guest: null });
        setGuestDetailsModal({ open: false, guest: null });
        logAction(currentUser, 'move', { guestId: g.id, guestName: g.fullName || '', fromRoom: g.roomNumber || '', fromBed: g.bedId || '', toRoom: rnum || '', toBed: bid || '' });
        showNotification(t('gaMoved'));
        return;
      }

      // --- Финансовый раздел оплаты ---
      // Оплата закрывает УЖЕ ПРОЖИТЫЕ дни в первую очередь; остаток (то, что гость
      // ещё должен) уходит на новую часть. Раньше делили пропорционально дням — из-за
      // этого на выселенной старой записи появлялся «долг-хвост», а с новой части
      // ошибочно списывалась часть оплаты, хотя долг за последние дни.
      const price = parseInt(g.pricePerNight) || (totalDays > 0 ? Math.round((parseInt(g.totalPrice) || 0) / totalDays) : 0);
      // ВСЕ способы оплаты, включая перевод и списание с баланса. Раньше делились
      // только нал/карта/QR, а сумма бралась из amountPaid (где перевод и баланс
      // учтены) — деньги, внесённые переводом или балансом, пропадали при переезде
      // и гость ошибочно оказывался в долгу.
      const mCash = Number(g.paidCash) || 0, mCard = Number(g.paidCard) || 0;
      const mQR = Number(g.paidQR) || 0, mTr = Number(g.paidTransfer) || 0;
      const mBal = Number(g.paidBalance) || 0;
      const methodsSum = mCash + mCard + mQR + mTr + mBal;
      // amountPaid — источник истины; если он расходится с суммой методов
      // (легаси-записи), берём больший, чтобы деньги гостя не потерялись.
      const totalPaid = Math.max(Number(g.amountPaid) || 0, methodsSum);
      const oldLegCost = daysPassed * price;
      const oldPaid = Math.min(totalPaid, oldLegCost);
      const r1 = totalPaid > 0 ? oldPaid / totalPaid : 1;
      // Каждый метод делим по той же доле; новая часть = остаток (без потерь на округлении).
      const oldCash = Math.round(mCash * r1), newCash = mCash - oldCash;
      const oldCard = Math.round(mCard * r1), newCard = mCard - oldCard;
      const oldQR   = Math.round(mQR   * r1), newQR   = mQR   - oldQR;
      const oldTr   = Math.round(mTr   * r1), newTr   = mTr   - oldTr;
      const oldBal  = Math.round(mBal  * r1), newBal  = mBal  - oldBal;
      // Итоги считаем от общей суммы, а не от суммы методов: остаток по методам
      // может не покрыть amountPaid у легаси-записей без разбивки.
      const oldAmountPaid = Math.round(totalPaid * r1);
      const newAmountPaid = totalPaid - oldAmountPaid;

      // --- 1. Обновляем старую запись: обрезаем до сегодня, выселяем ---
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id), { ...changeStamp(), 
        days:        daysPassed,
        checkOutDate: todayNoon.toISOString(),
        totalPrice:  daysPassed * price,
        amountPaid:  oldAmountPaid,
        paidCash:    oldCash,
        paidCard:    oldCard,
        paidQR:      oldQR,
        paidTransfer: oldTr,
        paidBalance:  oldBal,
        status:      'checked_out',
        servicesTotal: 0,
        // Убираем бонусный период из старой записи
        bonusCheckOutDate: null,
        bonusDaysAdded:    null,
      });

      // --- 2. Создаём новую запись в новой комнате с сегодняшней даты ---
      // Конечная дата берём из оригинального checkOut (если бонус активен — из bonusCheckOutDate)
      const originalCheckOut = (g.bonusCheckOutDate && new Date(g.bonusCheckOutDate) > new Date(g.checkOutDate))
        ? g.bonusCheckOutDate
        : g.checkOutDate;

      const newGuest = {
        ...g,
        id: undefined,
        roomId:      rid,
        roomNumber:  rnum,
        bedId:       bid,
        checkInDate:  todayNoon.toISOString(),
        checkOutDate: originalCheckOut,
        days:         remainingDays,
        totalPrice:   remainingDays * price,
        amountPaid:   newAmountPaid,
        paidCash:     newCash,
        paidCard:     newCard,
        paidQR:       newQR,
        paidTransfer: newTr,
        paidBalance:  newBal,
        status:       'active',
        checkInDateTime: null,
        movedFromRoom:   g.roomNumber || null, // для истории
        // Услуги «в счёт» переходят в новую запись вместе с уже оплаченной их
        // частью; на старой обнуляются — раньше они оставались на обеих, и долг
        // по услугам считался дважды.
        servicesTotal:     Number(g.servicesTotal) || 0,
        servicesPaidCarry: (Number(g.servicesPaidCarry) || 0) + servicesPaidOf(g.id),
      };
      delete newGuest.id;
      // ПЕРЕЕЗД ВНУТРИ ХОСТЕЛА — НЕ новое прибытие для e-mehmon.
      // Гость тот же, филиал тот же, регистрация в портале продолжает действовать:
      // переносим отметки на новую запись и НЕ выводим старую часть из e-mehmon.
      // Комната в портале может остаться прежней — это нормально, сверка по
      // паспорту/ФИО, поэтому ставим emehmonRoomSkip: проверка комнаты игнорируется.
      newGuest.movedWithin = true;
      if (g.emehmonReg) {
        newGuest.emehmonReg = true;
        newGuest.emehmonRegAt = g.emehmonRegAt || new Date().toISOString();
        newGuest.emehmonRoomSkip = true;   // не сверять номер комнаты с порталом
        newGuest.emehmonStayStart = emehmonStayStartOf(g);   // сумма в портале — с первого заезда
        delete newGuest.emehmonOut;        // гость не убывал — отметку вывода снимаем
        delete newGuest.emehmonOutAt;
        delete newGuest.emehmonOutAuto;
      }
      ['emehmonRegError', 'emehmonRegErrorAt'].forEach(k => { delete newGuest[k]; });
      await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'guests'), newGuest);

      // Старую запись помечаем как «переехал», чтобы она не попадала в «вывести
      // из e-mehmon»: физически гость остался в хостеле, выводить его не нужно.
      if (g.emehmonReg) {
        try {
          await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id),
            { ...changeStamp(), emehmonOut: true, emehmonOutAt: new Date().toISOString(), emehmonMovedOut: true });
        } catch (_) { /* пропускаем */ }
      }

      setMoveGuestModal({ open: false, guest: null });
      setGuestDetailsModal({ open: false, guest: null });
      logAction(currentUser, 'move', { guestId: g.id, guestName: g.fullName || '', fromRoom: g.roomNumber || '', fromBed: g.bedId || '', toRoom: rnum || '', toBed: bid || '', daysPassed, remainingDays });
      showNotification(t('gaMovedDetail').replace('{passed}', daysPassed).replace('{oldRoom}', g.roomNumber).replace('{remaining}', remainingDays).replace('{newRoom}', rnum));
    } catch (e) {
      showNotification(t('gaErrorPrefix') + e.message, 'error');
    }
  };

  const handleDeleteGuest = async (g) => {
    try {
      const guestId   = typeof g === 'string' ? g : g.id;
      const guestData = typeof g === 'object' ? g : guests.find(x => x.id === guestId);
      await deleteDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', guestId));
      // Об удалении старой записи подписка не узнает: просим кассы перечитать базу
      if (guestData && isOldGuest(guestData, historyCutoffIso())) bumpRev('historyRev', 'guests');
      if (guestData?.status === 'active' && guestData.roomId !== 'DEBT_ONLY') {
        const r = rooms.find(i => i.id === guestData.roomId);
        if (r) await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', r.id), { occupied: increment(-1) });
      }
      if (guestData) {
        const hostelLabel = hostelName(guestData.hostelId, lang);
        const notifType = guestData.status === 'booking' ? 'deleteBooking' : 'deleteGuest';
        const notifIcon = guestData.status === 'booking' ? '🗑️' : '🚫';
        const notifLabel = guestData.status === 'booking' ? t('gaTgDelBookingTitle') : t('gaTgDelGuestTitle');
        const delMsg = `${notifIcon} <b>${notifLabel}</b>\n👤 ${escapeTg(guestData.fullName || '—')}\n🛏 ${hostelLabel} · ${t('gaRoomShort')} ${guestData.roomNumber || '—'}\n📅 ${guestData.checkInDate ? new Date(guestData.checkInDate).toLocaleDateString('ru') : '—'} → ${guestData.checkOutDate ? new Date(guestData.checkOutDate).toLocaleDateString('ru') : '—'}\n👤 ${t('gaDeletedBy')}: ${escapeTg(currentUser?.name || currentUser?.login || '—')}`;
        sendTelegramMessage(delMsg, notifType, null, false, guestData.hostelId);
      }
      setGuestDetailsModal({ open: false, guest: null });
      showNotification(t('gaDeleted'));
    } catch (e) {
      showNotification(t('gaDeleteErrorPrefix') + e.message, 'error');
    }
  };

  const handleRescheduleGuest = async (guestId, newCheckIn, newCheckOut) => {
    try {
      // Пересчитываем days из реального диапазона дат, чтобы поле не устаревало
      const ci = new Date(newCheckIn); ci.setHours(12, 0, 0, 0);
      const co = new Date(newCheckOut); co.setHours(12, 0, 0, 0);
      const newDays = Math.max(1, Math.round((co - ci) / 86400000));
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', guestId), { ...changeStamp(), 
        checkInDate: newCheckIn,
        checkOutDate: newCheckOut,
        days: newDays,
      });
      showNotification(t('gaDatesUpdated'));
    } catch (e) {
      showNotification(t('gaErrorPrefix') + e.message, 'error');
    }
  };

  const handleGuestUpdate = async (id, d) => {
    // Strip undefined values — Firestore rejects them
    d = Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined));
    // Исправили паспортные данные → снимаем пометку «ошибка в паспортных данных»,
    // авто-регистрация e-mehmon попробует снова в ближайшем цикле (каждые 5 мин).
    const g0 = guests.find(x => x.id === id);
    if ((g0?.emehmonRegError || g0?.emehmonLastTry) &&
        ['passport', 'birthDate', 'passportIssueDate', 'fullName', 'roomNumber', 'country', 'kppDate'].some(k => d[k] !== undefined)) {
      d.emehmonRegError = deleteField();
      d.emehmonRegErrorAt = deleteField();
      d.emehmonLastTry = deleteField();   // данные другие — пауза прошлых неудач не действует
    }
    // Ручная правка даты КПП: помечаем источник и время — правка, сделанная
    // ПОСЛЕ проверки в госбазе, сильнее данных портала; оценку срока пересчитываем.
    if (d.kppDate !== undefined && g0 &&
        String(d.kppDate || '').slice(0, 10) !== String(g0.kppDate || '').slice(0, 10)) {
      const now = new Date().toISOString();
      d.kppSource = 'manual';
      d.kppEditedAt = now;
      const a = assessKpp({ country: g0.country, kppDate: d.kppDate, lastCheckout: g0.emehmonLastCheckout || null });
      d.kppSituation = a.ok
        ? deleteField()
        : { reason: a.reason, dayNumber: a.dayNumber, window: a.window, gapDays: a.gapDays, at: now };
    }
    // Логируем изменение цены, если pricePerNight поменялась
    if (d.pricePerNight !== undefined) {
      const g = guests.find(x => x.id === id);
      if (g && parseInt(d.pricePerNight) !== parseInt(g.pricePerNight)) {
        logAction(currentUser, 'price_change', {
          guestId:    id,
          guestName:  g.fullName,
          oldPrice:   parseInt(g.pricePerNight) || 0,
          newPrice:   parseInt(d.pricePerNight) || 0,
          roomNumber: g.roomNumber,
          bedId:      g.bedId,
          hostelId:   g.hostelId,
        });
      }
    }
    // Ручная правка фактической оплаты (админ) — всегда в аудит-лог
    if (typeof d.amountPaid === 'number') {
      const g = guests.find(x => x.id === id);
      logAction(currentUser, 'guest_paid_fix', {
        guestId: id, guestName: g?.fullName, roomNumber: g?.roomNumber,
        oldPaid: Number(g?.amountPaid) || 0, newPaid: d.amountPaid, hostelId: g?.hostelId,
      });
    }
    await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', id), { ...d, ...changeStamp() });
  };

  const handleAdminReduceDays = async (g, rd) => {
    const newDays = parseInt(g.days) - parseInt(rd);
    const ppn = parseInt(g.pricePerNight || 0);
    const rawRefund = Math.max(0, parseInt(rd) * ppn);
    // Возврат ограничиваем реально оплаченным: иначе для гостя, оплатившего
    // картой/QR или меньше суммы возврата, paidCash/amountPaid уходили в минус —
    // фиктивный «выход наличных» из кассы. Возвращаем не больше, чем было внесено.
    const paidTotal = parseInt(g.amountPaid || 0);
    const paidCashCur = parseInt(g.paidCash || 0);
    const refundFromPaid = Math.min(rawRefund, Math.max(0, paidTotal));
    const refundFromCash = Math.min(rawRefund, Math.max(0, paidCashCur));
    const stay = getStayDetails(g.checkInDate, newDays);
    // Один updateDoc — атомарно, чтобы избежать несогласованность двух записей
    await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id), { ...changeStamp(), 
      days: newDays,
      totalPrice: newDays * ppn,
      amountPaid: increment(-refundFromPaid),
      paidCash:   increment(-refundFromCash),
      checkOutDate: stay.end.toISOString(),
    });
    logAction(currentUser, 'reduce_days', {
      guestName: g.fullName, daysReduced: parseInt(rd), newDays,
      refundFromCash, refundFromPaid,
    });
    showNotification(t('gaDaysReduced'));
  };

  const handleAdminReduceDaysNoRefund = async (g, rd) => {
    const newDays = parseInt(g.days) - parseInt(rd);
    const stay = getStayDetails(g.checkInDate, newDays);
    await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id), { ...changeStamp(), 
      days: newDays,
      totalPrice: newDays * parseInt(g.pricePerNight),
      checkOutDate: stay.end.toISOString(),
    });
    showNotification(t('gaReducedNoRefund'));
  };

  const handlePayDebt = async (targets, amount, methods = { cash: amount, card: 0, qr: 0 }) => {
    try {
      const safeStaffId = currentUser.id || currentUser.login;
      let remaining = amount;
      const totalMethods = (methods.cash || 0) + (methods.card || 0) + (methods.qr || 0);
      const allPaymentIds = [];
      const allTargetsWithPay = [];
      const batch = writeBatch(db);
      const payDate = new Date().toISOString();
      for (const target of targets) {
        if (remaining <= 0) break;
        const pay = Math.min(remaining, target.currentDebt);
        // Используем пропорцию с остатком, чтобы cashPay+cardPay+qrPay всегда = pay
        const cashPay = totalMethods > 0 ? Math.floor((methods.cash || 0) / totalMethods * pay) : pay;
        const cardPay = totalMethods > 0 ? Math.floor((methods.card || 0) / totalMethods * pay) : 0;
        const qrPay   = pay - cashPay - cardPay; // остаток обеспечивает целочисленность
        batch.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', target.id), { ...changeStamp(), 
          paidCash: increment(cashPay), paidCard: increment(cardPay), paidQR: increment(qrPay), amountPaid: increment(pay),
          lastPaymentAt: payDate,
        });
        const tg = guests.find(x => x.id === target.id);
        const payIds = addGuestPaymentDocs(batch, tg || { id: target.id }, { cash: cashPay, card: cardPay, qr: qrPay }, safeStaffId,
          { purpose: 'debt', guestName: tg?.fullName, roomNumber: tg?.roomNumber }, payDate).ids;
        allPaymentIds.push(...payIds);
        allTargetsWithPay.push({ id: target.id, cashPay, cardPay, qrPay });
        remaining -= pay;
      }
      commitInBackground(batch);
      // Имя первого должника для метки
      const firstTarget = targets[0];
      const g = guests.find(x => x.id === firstTarget?.id);
      logAction(currentUser, 'debt_pay', {
        guestId: firstTarget?.id || null, guestName: g?.fullName || '',
        guestNames: allTargetsWithPay.map(x => guests.find(y => y.id === x.id)?.fullName).filter(Boolean).join(', '),
        amount: allTargetsWithPay.reduce((s, x) => s + x.cashPay + x.cardPay + x.qrPay, 0),
        cash: methods.cash || 0, card: methods.card || 0, qr: methods.qr || 0, paymentIds: allPaymentIds,
      });
      pushUndo({
        type: 'debtPayment',
        label: `Погашение долга — ${g?.fullName || firstTarget?.id || '?'} (${amount.toLocaleString()})`,
        paymentIds: allPaymentIds,
        targets: allTargetsWithPay,
      });
      showNotification(t('gaDebtPaid'));
    } catch (e) {
      showNotification(t('gaDebtPayError'), 'error');
    }
  };

  const handleAdminAdjustDebt = async (guestId, adjustment) => {
    try {
      const g = guests.find(x => x.id === guestId);
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', guestId), { ...changeStamp(), totalPrice: increment(adjustment) });
      logAction(currentUser, 'debt_adjust', {
        guestId, guestName: g?.fullName || '', adjustment: parseInt(adjustment) || 0,
      });
      showNotification(t('gaDebtAdjusted'));
    } catch (e) {
      showNotification(t('gaAdjustError'), 'error');
    }
  };

  const handleTrimDays = async (guestId, daysToRemove) => {
    try {
      const guest = guests.find(g => g.id === guestId);
      if (!guest || daysToRemove <= 0) return;
      const prevDays          = parseInt(guest.days || 1);
      const prevTotalPrice    = guest.totalPrice || 0;
      const prevCheckOut      = guest.checkOutDate;
      const prevBonusCheckOut = guest.bonusCheckOutDate || null;
      const pricePerNight     = parseInt(guest.pricePerNight) || (prevDays > 0 ? Math.round(prevTotalPrice / prevDays) : 0);

      const regularCo      = new Date(guest.checkOutDate);
      const bonusCo        = guest.bonusCheckOutDate ? new Date(guest.bonusCheckOutDate) : null;
      const bonusDaysAvail = bonusCo ? Math.max(0, Math.round((bonusCo.getTime() - regularCo.getTime()) / 86400000)) : 0;

      const updateData = {};
      let regularToTrim = 0;

      if (bonusDaysAvail > 0 && daysToRemove <= bonusDaysAvail) {
        // Only trim from bonus — days / totalPrice / checkOutDate stay unchanged
        const newBonusCo = new Date(bonusCo);
        newBonusCo.setDate(newBonusCo.getDate() - daysToRemove);
        updateData.bonusCheckOutDate = newBonusCo.getTime() <= regularCo.getTime()
          ? deleteField()
          : newBonusCo.toISOString();
      } else {
        // Remove all bonus (if any) then trim regular days
        if (bonusDaysAvail > 0) updateData.bonusCheckOutDate = deleteField();
        regularToTrim = daysToRemove - bonusDaysAvail;
        const newDays       = Math.max(1, prevDays - regularToTrim);
        const newTotalPrice = pricePerNight * newDays;
        const newCheckOut   = new Date(guest.checkOutDate);
        newCheckOut.setDate(newCheckOut.getDate() - regularToTrim);
        updateData.days = newDays;
        updateData.totalPrice = newTotalPrice;
        updateData.checkOutDate = newCheckOut.toISOString();
      }

      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', guestId), { ...updateData, ...changeStamp() });
      pushUndo({
        type: 'trim',
        label: `-${daysToRemove} дн. — ${guest.fullName}`,
        guestId, prevDays, prevTotalPrice, prevCheckOut, prevBonusCheckOut,
      });
      setGuestDetailsModal({ open: false, guest: null });
      const finalDateStr = updateData.checkOutDate
        ? new Date(updateData.checkOutDate).toLocaleDateString('ru')
        : (typeof updateData.bonusCheckOutDate === 'string'
            ? new Date(updateData.bonusCheckOutDate).toLocaleDateString('ru')
            : new Date(guest.checkOutDate).toLocaleDateString('ru'));
      showNotification(t('gaTrimmedDays').replace('{n}', daysToRemove).replace('{date}', finalDateStr), 'success');
      logAction(currentUser, 'trim_days', { guestName: guest.fullName, daysToRemove, newDays: updateData.days || prevDays });
    } catch (e) {
      showNotification(t('gaErrorPrefix') + e.message, 'error');
    }
  };

  const handleRejectBooking = async (booking) => {
    try {
      // Шале: бронь не стираем — «отменена» (её код в боте показывает «отменена», история остаётся)
      if (isChaletHostel(booking.hostelId)) {
        const cb = writeBatch(db);
        const cancel = { status: 'cancelled', cancelReason: 'rejected', cancelledAt: new Date().toISOString(), cancelledBy: currentUser.login || '' };
        cb.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', booking.id), { ...cancel, ...changeStamp() });
        // Спутники брони отдельными записями (брони до 0.15.84) — отменяются вместе с ней
        if (booking.chaletGroupId) guests.filter(x => x.chaletGroupId === booking.chaletGroupId && x.id !== booking.id && x.status === 'booking')
          .forEach(x => cb.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', x.id), { ...cancel, ...changeStamp() }));
        await commitNow(cb);
        showNotification(t('gaBookingRejected'));
        logAction(currentUser, 'booking_reject', { guestId: booking.id, guestName: booking.fullName, roomNumber: booking.roomNumber, chalet: true });
        return;
      }
      await deleteDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', booking.id));
      showNotification(t('gaBookingRejected'));
      // Сайту: отмена (место освободится в подсчёте доступности, гость получит
      // вежливое уведомление в Telegram, статус на «Проверке брони» — «отменена»)
      if (booking.bookingCode) {
        notifySiteBooking(booking, 'cancelled').then(r => {
          if (r?.status === 'ok' && r.notified) showNotification(t('gaGuestNotifiedCancel'), 'info');
        });
      }
    } catch (e) {
      showNotification(t('gaErrorShort'), 'error');
    }
  };

  /**
   * Шале (hostel3): заселение или бронь дома (владелец 05.12.2026).
   * Счёт один на дом: цена и оплата — у главного (место 1), остальные люди —
   * спутники с ценой 0 на местах 2..N, у всех общий chaletGroupId. Паспорт —
   * у каждого (для учёта, кто жил). Бронь с сайта (bookingId) заменяется записями.
   *   d = { room, people:[{fullName, passport, birthDate, country, phone?}], status,
   *         checkInDate, checkOutDate, days, totalPrice, paidCash, paidCard, paidQR,
   *         comment, bookingId, booking }
   */
  const handleChaletCheckIn = async (d) => {
    try {
      const room = d.room;
      const people = (d.people || []).filter(p => String(p.fullName || '').trim());
      if (!room || !people.length) return false;
      const hostelId = room.hostelId || 'hostel3';
      const safeStaffId = currentUser.id || currentUser.login || 'unknown';
      const now = new Date().toISOString();
      const status = d.status === 'booking' ? 'booking' : 'active';
      const booking = d.booking || null;
      // Записи копятся и уходят одной транзакцией вместе с замком дома (защита от двойной брони)
      const ops = [];
      const batch = { set: (r, v) => ops.push(['set', r, v]), update: (r, v) => ops.push(['update', r, v]), delete: (r) => ops.push(['delete', r]) };
      const gRef = (id) => doc(db, ...PUBLIC_DATA_PATH, 'guests', id);
      const mainRef = doc(collection(db, ...PUBLIC_DATA_PATH, 'guests'));
      const groupId = 'ch_' + mainRef.id;
      const days = Math.max(1, parseInt(d.days) || 1);
      const total = Math.max(0, parseInt(d.totalPrice) || 0);
      // Бронь: паспорта ещё не у всех, но людей столько, сколько выбрали
      const headCount = Math.max(people.length, parseInt(d.guestsCount) || 0);
      // Залог, внесённый по брони, переходит главному гостю (платёж уже записан)
      const dep = booking && !booking.depositMoved ? {
        cash: Number(booking.paidCash) || 0, card: Number(booking.paidCard) || 0, qr: Number(booking.paidQR) || 0,
        // Предоплата переводом — подтверждённая в боте шале по чеку (платёж уже записан на смену)
        transfer: Number(booking.paidTransfer) || 0,
      } : { cash: 0, card: 0, qr: 0, transfer: 0 };
      const pay = { cash: Math.max(0, parseInt(d.paidCash) || 0), card: Math.max(0, parseInt(d.paidCard) || 0), qr: Math.max(0, parseInt(d.paidQR) || 0), transfer: Math.max(0, parseInt(d.paidTransfer) || 0) };
      const paidNow = pay.cash + pay.card + pay.qr + pay.transfer;
      const common = {
        hostelId, roomId: room.id, roomNumber: room.number, kind: 'chalet', status,
        checkInDate: d.checkInDate, checkOutDate: d.checkOutDate, days,
        staffId: safeStaffId, createdAt: now, createdBy: currentUser.login || 'admin',
        chaletGroupId: groupId, guestsCount: headCount, ...changeStamp(),
      };
      const person = (p) => ({
        fullName: String(p.fullName || '').trim(), passport: String(p.passport || '').trim(),
        passportClean: String(p.passport || '').replace(/\s/g, '').toUpperCase(),
        birthDate: p.birthDate || '', country: p.country || 'Узбекистан', phone: p.phone || '',
      });
      const main = {
        ...common, ...person(people[0]), bedId: '1',
        totalPrice: total, pricePerNight: Math.round(total / days),
        paidCash: dep.cash + pay.cash, paidCard: dep.card + pay.card, paidQR: dep.qr + pay.qr,
        ...(dep.transfer + pay.transfer ? { paidTransfer: dep.transfer + pay.transfer } : {}),
        amountPaid: dep.cash + dep.card + dep.qr + dep.transfer + paidNow,
        comment: String(d.comment || '').slice(0, 500),
        ...(booking ? {
          source: booking.source || 'shaleuz', bookingCode: booking.bookingCode || '', fromWebsite: !!booking.bookingCode,
          priceLines: booking.priceLines || null, extras: booking.extras || null,
          depositPlanned: booking.depositPlanned || 0, ...(dep.cash + dep.card + dep.qr + dep.transfer ? { depositFromBooking: dep.cash + dep.card + dep.qr + dep.transfer } : {}),
        } : {}),
      };
      if (!main.phone && booking?.phone) main.phone = booking.phone;
      // Бронь, заведённую персоналом, держать не нужно — она подтверждена сразу
      if (status === 'booking') { main.confirmedAt = now; main.confirmedBy = currentUser.login || ''; }
      // Допуслуги, выбранные на кассе (завтрак, купель, трансфер, поздний выезд) — поверх брони
      if (Array.isArray(d.extras)) {
        main.extras = d.extras;
        main.chaletBreakfast = d.extras.includes('bf') ? headCount : 0;
        if (Array.isArray(d.priceLines) && d.priceLines.length) main.priceLines = d.priceLines;
      }
      // Бронь: остальные гости — в самой брони (bookingPeople), отдельных записей нет — иначе после
      // заселения или отмены брони оставались «висящие» брони спутников. При заселении окно их подставит.
      if (status === 'booking' && people.length > 1) main.bookingPeople = people.slice(1).map(person);
      batch.set(mainRef, main);
      const ids = [mainRef.id];
      (status === 'active' ? people.slice(1) : []).forEach((p, i) => {
        const r = doc(collection(db, ...PUBLIC_DATA_PATH, 'guests'));
        ids.push(r.id);
        batch.set(r, {
          ...common, ...person(p), bedId: String(i + 2), chaletCompanion: true, chaletMainId: mainRef.id,
          totalPrice: 0, pricePerNight: 0, paidCash: 0, paidCard: 0, paidQR: 0, amountPaid: 0,
        });
      });
      let paymentIds = [];
      if (paidNow > 0) {
        const parts = [pay.cash, pay.card, pay.qr, pay.transfer].filter(v => v > 0).length;
        const pRef = doc(collection(db, ...PUBLIC_DATA_PATH, 'payments'));
        batch.set(pRef, {
          guestId: mainRef.id, staffId: safeStaffId, guestName: main.fullName,
          roomId: room.id, roomNumber: room.number, amount: paidNow,
          cash: pay.cash, card: pay.card, qr: pay.qr, transfer: pay.transfer, balance: 0, date: now,
          type: 'income', category: 'accommodation', comment: main.fullName,
          purpose: status === 'booking' ? 'booking' : 'checkin', days, untilDate: d.checkOutDate,
          hostelId, admin: currentUser.login || 'admin',
          method: parts > 1 ? 'split' : pay.cash ? 'cash' : pay.card ? 'card' : pay.qr ? 'qr' : 'transfer',
        });
        paymentIds = [pRef.id];
      }
      if (status === 'active') batch.update(doc(db, ...PUBLIC_DATA_PATH, 'rooms', room.id), { occupied: increment(people.length) });
      if (d.bookingId) {
        batch.delete(gRef(d.bookingId));
        // Брони до 0.15.84 могли хранить спутников отдельными записями — убираем и их
        const gid = booking?.chaletGroupId;
        if (gid) guests.filter(x => x.chaletGroupId === gid && x.id !== d.bookingId && x.status === 'booking').forEach(x => batch.delete(gRef(x.id)));
      }
      const nights = nightsOf(chaletDay(d.checkInDate), chaletDay(d.checkOutDate));
      const busy = await runTransaction(db, async (tx) => {
        const lock = await lockHouse(tx, room.id, nights, [d.bookingId]);
        if (lock.conflict) return lock.conflict;
        for (const [op, r, v] of ops) { if (op === 'set') tx.set(r, v); else if (op === 'update') tx.update(r, v); else tx.delete(r); }
        writeLock(tx, lock, { [mainRef.id]: nights });
        return null;
      });
      if (busy) {
        showNotification(t('chlBusy').replace('{name}', busy.fullName || '—'), 'error');
        return false;
      }
      // Шале — своя база гостей (utils/chaletClients.js), в клиентов хостелов не пишем. Визит — при заселении.
      if (status === 'active') recordChaletStay(people.map(person), { nights: days, houseName: room.number });

      const total2 = main.amountPaid;
      const msg = [
        status === 'active' ? '🏡 <b>Заселение в дом</b>' : '📌 <b>Бронь дома</b>',
        `🏠 ${escapeTg(room.number)} · ${people.length} чел.`,
        `👤 ${escapeTg(main.fullName)}${main.phone ? ' · ' + escapeTg(main.phone) : ''}`,
        `📅 ${new Date(d.checkInDate).toLocaleDateString('ru-RU')} → ${new Date(d.checkOutDate).toLocaleDateString('ru-RU')} (${days} ноч.)`,
        `💰 ${total.toLocaleString('ru-RU')} сум · оплачено ${total2.toLocaleString('ru-RU')}`,
        `👷 ${escapeTg(currentUser.name || currentUser.login)}`,
      ].join('\n');
      sendTelegramMessage(msg, status === 'active' ? 'checkin' : 'newBooking', null, false, hostelId);
      logAction(currentUser, status === 'active' ? 'checkin' : 'booking_add', {
        guestId: mainRef.id, guestName: main.fullName, roomNumber: room.number, bedId: '1', amount: paidNow,
        days, checkInDate: d.checkInDate, checkOutDate: d.checkOutDate, totalPrice: total, paymentIds,
        chalet: true, people: people.length, companions: ids.slice(1),
      });
      showNotification(status === 'active' ? t('gaCheckinSuccess') : t('gaChaletBooked'), 'success');
      return true;
    } catch (e) {
      console.error('[chalet checkin]', e);
      showNotification(t('gaErrorPrefix') + (e?.message || e), 'error');
      return false;
    }
  };

  /**
   * Шале: подтвердить бронь оплатой (предоплата) — бронь перестаёт «висеть» 5 часов и остаётся
   * за гостем до заезда. Можно поправить дом, даты, сумму, допуслуги (проверка занятости — в замке).
   *   d = { booking, room, checkInDate, checkOutDate, days, totalPrice, extras, priceLines,
   *         guestsCount, paidCash, paidCard, paidQR, comment }
   */
  const handleChaletConfirmBooking = async (d) => {
    try {
      const b = d.booking;
      const room = d.room;
      if (!b?.id || !room) return false;
      const pay = { cash: Math.max(0, parseInt(d.paidCash) || 0), card: Math.max(0, parseInt(d.paidCard) || 0), qr: Math.max(0, parseInt(d.paidQR) || 0), transfer: Math.max(0, parseInt(d.paidTransfer) || 0) };
      const paidNow = pay.cash + pay.card + pay.qr + pay.transfer;
      if (paidNow <= 0) { showNotification(t('chlNeedPrepay'), 'error'); return false; }
      const hostelId = room.hostelId || 'hostel3';
      const safeStaffId = currentUser.id || currentUser.login || 'unknown';
      const now = new Date().toISOString();
      const days = Math.max(1, parseInt(d.days) || 1);
      const total = Math.max(0, parseInt(d.totalPrice) || 0);
      const nights = nightsOf(chaletDay(d.checkInDate), chaletDay(d.checkOutDate));
      const bRef = doc(db, ...PUBLIC_DATA_PATH, 'guests', b.id);
      const pRef = doc(collection(db, ...PUBLIC_DATA_PATH, 'payments'));
      const parts = [pay.cash, pay.card, pay.qr, pay.transfer].filter(v => v > 0).length;
      const res = await runTransaction(db, async (tx) => {
        const cur = await tx.get(bRef);
        const g = cur.exists() ? cur.data() : null;
        // Снятую за неуплату ещё можно вернуть, если даты свободны; отменённую персоналом — нет
        if (!g || !(g.status === 'booking' || (g.status === 'cancelled' && g.cancelReason === 'unpaid'))) return { gone: true };
        const lock = await lockHouse(tx, room.id, nights, [b.id]);
        if (lock.conflict) return { busy: lock.conflict };
        const guestsCount = Math.max(1, parseInt(d.guestsCount) || parseInt(g.guestsCount) || 1);
        tx.update(bRef, {
          status: 'booking', cancelReason: deleteField(), cancelledAt: deleteField(), holdUntil: deleteField(),
          confirmedAt: now, confirmedBy: currentUser.login || '',
          roomId: room.id, roomNumber: room.number, checkInDate: d.checkInDate, checkOutDate: d.checkOutDate,
          days, totalPrice: total, pricePerNight: Math.round(total / days), guestsCount,
          ...(Array.isArray(d.extras) ? { extras: d.extras, chaletBreakfast: d.extras.includes('bf') ? guestsCount : 0 } : {}),
          ...(Array.isArray(d.priceLines) && d.priceLines.length ? { priceLines: d.priceLines } : {}),
          paidCash: (Number(g.paidCash) || 0) + pay.cash, paidCard: (Number(g.paidCard) || 0) + pay.card,
          paidQR: (Number(g.paidQR) || 0) + pay.qr, ...(pay.transfer ? { paidTransfer: (Number(g.paidTransfer) || 0) + pay.transfer } : {}),
          amountPaid: (Number(g.amountPaid) || 0) + paidNow,
          ...(d.comment !== undefined ? { comment: String(d.comment || '').slice(0, 500) } : {}),
          ...changeStamp(),
        });
        tx.set(pRef, {
          guestId: b.id, staffId: safeStaffId, guestName: g.fullName || '', roomId: room.id, roomNumber: room.number,
          amount: paidNow, cash: pay.cash, card: pay.card, qr: pay.qr, transfer: pay.transfer, balance: 0, date: now,
          type: 'income', category: 'accommodation', comment: g.fullName || '', purpose: 'booking', days,
          untilDate: d.checkOutDate, hostelId, admin: currentUser.login || 'admin',
          method: parts > 1 ? 'split' : pay.cash ? 'cash' : pay.card ? 'card' : pay.qr ? 'qr' : 'transfer',
        });
        writeLock(tx, lock, { [b.id]: nights });
        return { g };
      });
      if (res.gone) { showNotification(t('chlBookingGone'), 'error'); return false; }
      if (res.busy) { showNotification(t('chlBusy').replace('{name}', res.busy.fullName || '—'), 'error'); return false; }
      sendTelegramMessage([
        '✅ <b>Бронь дома подтверждена</b>',
        `🏠 ${escapeTg(room.number)} · ${new Date(d.checkInDate).toLocaleDateString('ru-RU')} → ${new Date(d.checkOutDate).toLocaleDateString('ru-RU')} (${days} ноч.)`,
        `👤 ${escapeTg(res.g.fullName || '')}${res.g.phone ? ' · ' + escapeTg(res.g.phone) : ''}`,
        `💰 ${total.toLocaleString('ru-RU')} сум · предоплата ${paidNow.toLocaleString('ru-RU')}`,
        b.bookingCode ? `🔖 ${b.bookingCode}` : '',
        `👷 ${escapeTg(currentUser.name || currentUser.login)}`,
      ].filter(Boolean).join('\n'), 'newBooking', null, false, hostelId);
      logAction(currentUser, 'booking_accept', {
        guestId: b.id, guestName: res.g.fullName, roomNumber: room.number, amount: paidNow, paymentIds: [pRef.id],
        checkInDate: d.checkInDate, checkOutDate: d.checkOutDate, totalPrice: total, chalet: true,
      });
      showNotification(t('chlConfirmed'), 'success');
      return true;
    } catch (e) {
      console.error('[chalet confirm]', e);
      showNotification(t('gaErrorPrefix') + (e?.message || e), 'error');
      return false;
    }
  };

  /**
   * Шале: перенести бронь (даты / дом / сумма) без оплаты. Персонал — в любой момент; гость через бот
   * сам — только за 7+ дней до заезда, ближе — просьба (rescheduleRequest), её выполняют здесь
   * (владелец 05.12.2026). Внесённое по брони не меняется; гостю бот сообщит новые даты (chaletBookingWatch).
   */
  const handleChaletMoveBooking = async (d) => {
    try {
      const b = d.booking;
      const room = d.room;
      if (!b?.id || !room) return false;
      const now = new Date().toISOString();
      const days = Math.max(1, parseInt(d.days) || 1);
      const total = Math.max(0, parseInt(d.totalPrice) || 0);
      const nights = nightsOf(chaletDay(d.checkInDate), chaletDay(d.checkOutDate));
      const bRef = doc(db, ...PUBLIC_DATA_PATH, 'guests', b.id);
      const res = await runTransaction(db, async (tx) => {
        const cur = await tx.get(bRef);
        const g = cur.exists() ? cur.data() : null;
        if (!g || g.status !== 'booking') return { gone: true };
        const lock = await lockHouse(tx, room.id, nights, [b.id]);
        if (lock.conflict) return { busy: lock.conflict };
        // Другой дом — бронь уходит и из замка старого дома (все чтения — до записей)
        const oldRoomId = g.roomId && g.roomId !== room.id ? g.roomId : '';
        const oldSnap = oldRoomId ? await tx.get(lockRefOf(oldRoomId)) : null;
        const guestsCount = Math.max(1, parseInt(d.guestsCount) || parseInt(g.guestsCount) || 1);
        if (oldSnap?.exists()) {
          const o = oldSnap.data() || {};
          tx.set(oldSnap.ref, { rev: (Number(o.rev) || 0) + 1, stays: lockEntries(o.stays || {}, { [b.id]: [] }), updatedAt: now, by: 'app' });
        }
        tx.update(bRef, {
          roomId: room.id, roomNumber: room.number, checkInDate: d.checkInDate, checkOutDate: d.checkOutDate,
          days, totalPrice: total, pricePerNight: Math.round(total / days), guestsCount,
          ...(Array.isArray(d.extras) ? { extras: d.extras, chaletBreakfast: d.extras.includes('bf') ? guestsCount : 0 } : {}),
          ...(Array.isArray(d.priceLines) && d.priceLines.length ? { priceLines: d.priceLines } : {}),
          ...(d.comment !== undefined ? { comment: String(d.comment || '').slice(0, 500) } : {}),
          rescheduleRequest: deleteField(), movedAt: now, movedBy: currentUser.login || '',
          movedFrom: { roomNumber: g.roomNumber || '', checkInDate: g.checkInDate || '', checkOutDate: g.checkOutDate || '' },
          ...changeStamp(),
        });
        // Старые ночи этой брони в замке заменяются новыми (writeLock перезаписывает запись брони)
        writeLock(tx, lock, { [b.id]: nights });
        return { g };
      });
      if (res.gone) { showNotification(t('chlBookingGone'), 'error'); return false; }
      if (res.busy) { showNotification(t('chlBusy').replace('{name}', res.busy.fullName || '—'), 'error'); return false; }
      // Спутники брони отдельными записями (брони до 0.15.84) — переезжают вместе с ней
      const comp = b.chaletGroupId ? guests.filter(x => x.chaletGroupId === b.chaletGroupId && x.id !== b.id && x.status === 'booking') : [];
      if (comp.length) {
        const cb = writeBatch(db);
        comp.forEach(x => cb.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', x.id), {
          roomId: room.id, roomNumber: room.number, checkInDate: d.checkInDate, checkOutDate: d.checkOutDate, days, ...changeStamp(),
        }));
        await commitNow(cb).catch(() => {});
      }
      const dd = (iso) => (iso ? new Date(iso).toLocaleDateString('ru-RU') : '—');
      sendTelegramMessage([
        '🔁 <b>Бронь дома перенесена</b>',
        `было: ${escapeTg(res.g.roomNumber || '')} · ${dd(res.g.checkInDate)} → ${dd(res.g.checkOutDate)}`,
        `стало: ${escapeTg(room.number)} · ${dd(d.checkInDate)} → ${dd(d.checkOutDate)} (${days} ноч.)`,
        `👤 ${escapeTg(res.g.fullName || '')} · 💰 ${total.toLocaleString('ru-RU')} сум`,
        b.bookingCode ? `🔖 ${b.bookingCode}` : '',
        `👷 ${escapeTg(currentUser.name || currentUser.login)}`,
      ].filter(Boolean).join('\n'), 'reschedule', null, false, room.hostelId || 'hostel3');
      logAction(currentUser, 'booking_move', {
        guestId: b.id, guestName: res.g.fullName, roomNumber: room.number, totalPrice: total, chalet: true,
        checkInDate: d.checkInDate, checkOutDate: d.checkOutDate,
        fromCheckIn: res.g.checkInDate, fromCheckOut: res.g.checkOutDate, fromRoom: res.g.roomNumber,
      });
      showNotification(t('chlMoved'), 'success');
      return true;
    } catch (e) {
      console.error('[chalet move]', e);
      showNotification(t('gaErrorPrefix') + (e?.message || e), 'error');
      return false;
    }
  };

  return {
    handleUndo, pushUndo, logTransaction,
    handleCheckInSubmit, handleCheckIn, handleChaletCheckIn, handleChaletConfirmBooking, handleChaletMoveBooking,
    handleCheckOut, handleCheckOutWorkers, handlePayment, handleExtendGuest,
    handleSuperPayment, handleBulkExtend,
    handleCreateDebt, handleActivateBooking,
    handleSplitGuest, handleMoveGuest, handleDeleteGuest,
    handleSwitchPlan, handleApplyNewPrices, autoApplyNewPrices,
    handleRescheduleGuest, handleGuestUpdate,
    handleAdminReduceDays, handleAdminReduceDaysNoRefund,
    handlePayDebt, handleAdminAdjustDebt,
    handleRejectBooking, handleTrimDays,
  };
}
