/**
 * useExpenseActions — расходы, удаление платежей, экспорт.
 */
import { collection, doc, increment, runTransaction } from 'firebase/firestore';
import { addDoc, updateDoc } from '../utils/fsWrite';

import { db, PUBLIC_DATA_PATH } from '../firebase';
import { sendTelegramMessage, escapeTg } from '../utils/telegram';
import { notifyExpense } from '../utils/expenseNotify';
import { logAction } from '../utils/auditLog';
import TRANSLATIONS from '../constants/translations';
import { HOSTELS } from '../utils/helpers';
import { HOSTEL_INFO, hostelName } from '../constants/hostels';
import { paymentSplit, buildPaymentFields, guestDeltas, editableReason, validatePaymentInput } from '../utils/paymentEdit';
import { collection as fsCollection } from 'firebase/firestore';
import { clientStamp } from '../utils/clientsStore';
import { changeStamp, bumpRev } from '../utils/collectionStore';
import { isOldByDate, historyCutoffIso } from '../utils/historyWindow';
import { expenseMethod } from '../utils/expenseMethod';

/**
 * Генерирует автоописание расхода для отчётов.
 * - Нет комментария → просто "Категория" (напр. "Вода")
 * - Есть комментарий → "Категория: комментарий" (напр. "Такси: Фазлиддин оплатил")
 */
export function buildExpenseComment(expense) {
  const category = (expense.category || '').trim();
  const comment  = (expense.comment  || '').trim();

  if (!comment) return category;

  // Если уже начинается с "Категория: " — не дублировать
  if (comment.startsWith(category + ': ')) return comment;

  return `${category}: ${comment}`;
}

export function useExpenseActions({
  currentUser, selectedHostelFilter,
  lang,
  clients = [],
  setExpenseModal, setUndoStack,
  showNotification,
}) {

  const t = k => TRANSLATIONS[lang]?.[k] || k;

  // Тип расхода (наличные/перечисление) указывает только админ; у кассира — всегда из кассы
  const methodField = (d) => (currentUser?.role === 'admin' || currentUser?.role === 'super' ? { method: expenseMethod(d) } : {});

  const pushUndo = (item) => {
    setUndoStack(prev => [
      { ...item, id: Date.now(), timestamp: new Date().toISOString() },
      ...prev,
    ].slice(0, 5));
  };

  const handleAddExpense = async ({ method, ...d }) => {
    try {
      const isFazliddin = currentUser.login === 'fazliddin';
      // fazliddin (кассир hostel2) может вести расходы по выбранному хостелу,
      // включая hostel1 — как админ/super, по selectedHostelFilter.
      const hostelId = (currentUser.role === 'admin' || currentUser.role === 'super')
        ? selectedHostelFilter
        : isFazliddin
          ? ((selectedHostelFilter && selectedHostelFilter !== 'all') ? selectedHostelFilter : currentUser.hostelId)
          : currentUser.hostelId;

      // Расходы fazliddin по первому хостелу не вычитаются из его кассы
      const skipCashbox = !!d.skipCashbox || (isFazliddin && hostelId === 'hostel1');

      const expRef = await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'expenses'), {
        ...d,
        ...methodField({ method }),
        comment: buildExpenseComment(d),
        hostelId,
        staffId: currentUser.id || currentUser.login,
        date: d.date || new Date().toISOString(),
        skipCashbox,
      });

      pushUndo({
        type: 'expense',
        label: `${d.category}: ${(+d.amount).toLocaleString()} ${t('sum')}${skipCashbox ? ` (${t('exaNoCashbox')})` : ''}${d.comment ? ' — ' + d.comment : ''}`,
        expenseId: expRef.id,
      });

      setExpenseModal(false);
      showNotification(t('alExpenseAdd'), 'success');
      logAction(currentUser, 'expense_add', { amount: d.amount, category: d.category, comment: d.comment });

      await notifyExpense({ currentUser, lang, hostelId, category: d.category, amount: d.amount, comment: d.comment, skipCashbox });
    } catch (err) {
      console.error('Ошибка добавления расхода:', err);
      showNotification(`${t('exaError')}: ` + (err.message || t('exaSaveFailed')), 'error');
    }
  };

  /**
   * Массовое добавление расходов одним числом (одной датой).
   * items: [{ category, amount, comment }] — создаются одной пачкой:
   * одно уведомление, одна запись в отмене, один свод в Telegram.
   */
  const handleAddExpensesBulk = async (items = [], dateIso) => {
    const list = (items || [])
      .map(i => ({ ...i, amount: Number(i.amount) || 0 }))
      .filter(i => i.category && i.amount > 0);
    if (!list.length) return { ok: 0 };

    const isFazliddin = currentUser.login === 'fazliddin';
    const hostelId = (currentUser.role === 'admin' || currentUser.role === 'super')
      ? selectedHostelFilter
      : isFazliddin
        ? ((selectedHostelFilter && selectedHostelFilter !== 'all') ? selectedHostelFilter : currentUser.hostelId)
        : currentUser.hostelId;
    const date = dateIso || new Date().toISOString();
    const ids = [];
    let failed = 0;

    for (const d of list) {
      try {
        const skipCashbox = !!d.skipCashbox || (isFazliddin && hostelId === 'hostel1');
        const ref = await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'expenses'), {
          category: d.category,
          amount: d.amount,
          comment: buildExpenseComment(d),
          hostelId,
          staffId: currentUser.id || currentUser.login,
          date,
          skipCashbox,
          ...methodField(d),
        });
        ids.push(ref.id);
        logAction(currentUser, 'expense_add', { amount: d.amount, category: d.category, comment: d.comment, bulk: true });
      } catch (e) {
        failed++;
        console.error('Ошибка массового расхода:', e);
      }
    }

    const total = list.reduce((s, i) => s + i.amount, 0);
    if (ids.length) {
      pushUndo({
        type: 'expense_bulk',
        label: t('exaBulkUndo').replace('{n}', ids.length).replace('{total}', total.toLocaleString()),
        expenseIds: ids,
      });
      // Сводка в Telegram — одним сообщением вместо десятка
      if (currentUser.role !== 'admin' && currentUser.role !== 'super') {
        const hostelLabel = HOSTEL_INFO[hostelId] ? hostelName(hostelId, lang) : hostelId || '—';
        const lines = list.map(i => `• ${escapeTg(i.category)}: ${i.amount.toLocaleString()} ${t('sum')}${i.comment ? ' — ' + escapeTg(i.comment) : ''}`).join('\n');
        const tgMsg = `💳 <b>${t('exaExpensesTitle')} (${ids.length})</b>\n🏨 ${hostelLabel}\n📅 ${new Date(date).toLocaleDateString('ru')}\n${lines}\n\n<b>${t('exaTotal')}: ${total.toLocaleString()} ${t('sum')}</b>\n👤 ${t('cashier')}: ${escapeTg(currentUser.name || currentUser.login)}`;
        await sendTelegramMessage(tgMsg, 'expenseAdded');
      }
    }
    showNotification(
      failed ? t('exaBulkFailed').replace('{ok}', ids.length).replace('{failed}', failed)
             : t('exaBulkOk').replace('{n}', ids.length).replace('{total}', total.toLocaleString()),
      failed ? 'warning' : 'success');
    return { ok: ids.length, failed, total };
  };

  /**
   * Удаление записи кассы (приход/расход).
   *
   * Всё делается одной транзакцией: сначала читаем сам документ — если его уже нет
   * (второй клик по той же кнопке, пока первый запрос ещё летел), выходим не тронув
   * деньги. Иначе однократное удаление и однократный откат оплат гостя/баланса
   * клиента. Без этого повторные клики по «тормозящей» кнопке списывали оплату
   * столько раз, сколько было кликов, и гость уходил в минус.
   */
  const handleDeletePayment = async (id, type, record = {}) => {
    const col = type === 'income' ? 'payments' : 'expenses';
    const ref = doc(db, ...PUBLIC_DATA_PATH, col, id);

    try {
      const res = await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) return { already: true };
        const p = { ...record, ...snap.data() };

        // reportOnly — поправка отчёта от супера: при добавлении деньги гостя не
        // менялись, значит и при удалении их не трогаем.
        // service — продажа услуги/товара «сразу»: деньги гостя за проживание она не
        // трогала (utils/shop.js), значит и удаление их не трогает.
        const touchesGuest = type === 'income' && p.guestId && p.category !== 'registration' && p.category !== 'service' && !p.reportOnly;
        if (!touchesGuest) { tx.delete(ref); return {}; }

        const guestRef = doc(db, ...PUBLIC_DATA_PATH, 'guests', p.guestId);
        const gSnap = await tx.get(guestRef);

        // Разложение по способам: у оплаты из карточки полей cash/card нет — только
        // amount + method. Раньше такое удаление снимало amountPaid, но не paidCash
        // /paidCard, и сумма по способам у гостя расходилась с итогом.
        const { cash, card, qr, transfer } = paymentSplit(p);
        const total = Number(p.amount) || (cash + card + qr + transfer);

        let clawback = 0;
        if (gSnap.exists()) {
          const g = gSnap.data();
          const patch = {
            paidCash: increment(-cash), paidCard: increment(-card),
            paidQR: increment(-qr), amountPaid: increment(-total),
            ...(transfer > 0 ? { paidTransfer: increment(-transfer) } : {}),
          };

          // Откат переплаты: если с этого гостя часть денег ушла на баланс клиента,
          // после удаления платежа переплата уменьшилась — снимаем лишнее с баланса,
          // иначе удалённый платёж «оставался» деньгами на балансе.
          const credited = Number(g.balanceCredited) || 0;
          if (credited > 0) {
            const paidNow = (Number(g.amountPaid) || 0) - total;
            const overAfter = Math.max(0, paidNow - (Number(g.totalPrice) || 0) - (Number(g.servicesTotal) || 0));
            clawback = Math.min(credited, Math.max(0, credited - overAfter));
            if (clawback > 0) {
              const norm = s2 => (s2 || '').replace(/\s/g, '').toUpperCase();
              const cli = (g.passport && clients.find(c => c.passport && norm(c.passport) === norm(g.passport))) || null;
              if (cli) {
                tx.update(doc(db, ...PUBLIC_DATA_PATH, 'clients', cli.id), { ...clientStamp(), balance: increment(-clawback) });
                patch.balanceCredited = increment(-clawback);
              } else {
                clawback = 0;
              }
            }
          }
          tx.update(guestRef, { ...patch, ...changeStamp() });
        }

        tx.delete(ref);
        return { clawback };
      });

      if (res.already) { showNotification(t('exaAlreadyDeleted'), 'info'); return; }
      // Об удалении старой записи подписка не узнает: просим кассы перечитать базу
      if (isOldByDate(record || {}, historyCutoffIso())) bumpRev('historyRev', type === 'income' ? 'payments' : 'expenses');
      if (res.clawback > 0)
        showNotification(t('exaClawback').replace('{sum}', res.clawback.toLocaleString()), 'info');
      showNotification(t('exaRecordDeleted'));
    } catch (e) {
      showNotification(t('exaDeleteFailed') + e.message, 'error');
    }
  };

  const handleCashToTerminal = async (amount, comment = '', dateOverride = null, receipt = null) => {
    try {
      const hostelId = (currentUser.role === 'admin' || currentUser.role === 'super')
        ? selectedHostelFilter
        : currentUser.hostelId;
      await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'payments'), {
        type: 'cash_to_terminal',
        amount: Number(amount),
        method: 'cash',
        comment: comment || 'Инкассация — перевод наличных в терминал',
        staffId: currentUser.id || currentUser.login,
        staffName: currentUser.name || currentUser.login,
        hostelId,
        date: dateOverride || new Date().toISOString(),
        ...(receipt ? { receipt } : {}),
      });
      showNotification(`✅ ${t('exaCashCollected').replace('{sum}', Number(amount).toLocaleString())}`, 'success');
      logAction(currentUser, 'cash_to_terminal', { amount, hostelId, comment });
    } catch (err) {
      showNotification(`${t('exaError')}: ` + (err.message || t('exaSaveFailed')), 'error');
    }
  };

  const handleEditExpenseCategory = async (expenseId, newCategory) => {
    try {
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'expenses', expenseId), { ...changeStamp(), category: newCategory });
      showNotification(t('exaCategoryUpdated'), 'success');
    } catch (err) {
      showNotification(`${t('exaError')}: ` + (err.message || t('exaUpdateFailed')), 'error');
    }
  };

  /** Обновляет comment у расходов текущего месяца по новой логике */
  const handleSuperSavePayment = async (input = {}) => {
    if (currentUser?.role !== 'super') { showNotification(t('spOnlySuper'), 'error'); return false; }
    const bad = validatePaymentInput(input);
    if (bad) { showNotification(t('spErr_' + bad), 'error'); return false; }
    const { id, guestId, staffId, amount, method, date, hostelId } = input;
    const ref = id ? doc(db, ...PUBLIC_DATA_PATH, 'payments', id) : doc(fsCollection(db, ...PUBLIC_DATA_PATH, 'payments'));
    try {
      await runTransaction(db, async (tx) => {
        // 1) чтения — все до записей
        let old = null;
        if (id) {
          const s = await tx.get(ref);
          if (!s.exists()) throw new Error(t('spGone'));
          old = s.data();
          const why = editableReason(old);
          if (why) throw new Error(t('spBlocked_' + why));
        }
        const fields = buildPaymentFields({ guestId, staffId, amount, method, date, hostelId }, old);
        const next = old ? { ...old, ...fields } : fields;
        const deltas = guestDeltas(old, next);
        const ids = [...new Set([...Object.keys(deltas), guestId])];
        const snaps = {};
        for (const gid of ids) snaps[gid] = await tx.get(doc(db, ...PUBLIC_DATA_PATH, 'guests', gid));
        if (!snaps[guestId]?.exists()) throw new Error(t('spErr_guest'));
        const newGuest = snaps[guestId].data();

        // Гостя сменили — подписи записи (у оплат заселения) переводим на нового.
        if (old && old.guestId !== guestId) {
          const oldName = (old.guestId && snaps[old.guestId]?.exists()) ? snaps[old.guestId].data().fullName : '';
          if (old.guestName !== undefined) fields.guestName = newGuest.fullName || '';
          if (old.comment !== undefined && (old.comment === old.guestName || (oldName && old.comment === oldName))) fields.comment = newGuest.fullName || '';
          if (old.roomId !== undefined) fields.roomId = newGuest.roomId || '';
          if (old.roomNumber !== undefined) fields.roomNumber = newGuest.roomNumber || '';
        }

        // 2) записи
        if (id) tx.update(ref, { ...fields, ...changeStamp() }); else tx.set(ref, fields);
        for (const [gid, d] of Object.entries(deltas)) {
          if (!snaps[gid]?.exists()) continue;
          const patch = {};
          for (const [k, v] of Object.entries(d)) patch[k] = increment(v);
          // Как обычная оплата: отметка последней оплаты (авто-выселение смотрит на неё),
          // но задним числом её не отматываем назад.
          if (gid === guestId) {
            const last = snaps[gid].data().lastPaymentAt || '';
            if (!last || String(date) > String(last)) patch.lastPaymentAt = date;
          }
          tx.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', gid), { ...patch, ...changeStamp() });
        }
      });
      // След — только в журнале действий, который читает супер (кассирам и
      // админам не виден); в самой записи кассы пометок нет.
      logAction(currentUser, id ? 'super_payment_edit' : 'super_payment_add', {
        paymentId: ref.id, guestId, staffId, amount: parseInt(amount) || 0, method, date, hostelId,
      });
      showNotification(t(id ? 'spUpdated' : 'spAdded'), 'success');
      return true;
    } catch (e) {
      showNotification(t('spSaveFailed') + (e?.message || e), 'error');
      return false;
    }
  };

  /** Редактирует поля расхода (для админа) */
  // opts.silent — для пачки (разбор «Другое»): без тоста на каждую запись,
  // ошибка уходит вызывающему, он считает итог сам.
  const handleUpdateExpense = async (expenseId, patch, opts = {}) => {
    try {
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'expenses', expenseId), { ...patch, ...changeStamp() });
      if (!opts.silent) showNotification(t('exaExpenseUpdated'), 'success');
    } catch (err) {
      if (opts.silent) throw err;
      showNotification(`${t('exaError')}: ` + (err.message || t('exaUpdateFailed')), 'error');
    }
  };

  return { handleAddExpense, handleAddExpensesBulk, handleDeletePayment, handleCashToTerminal, handleEditExpenseCategory, handleUpdateExpense, handleSuperSavePayment };
}
