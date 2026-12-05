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
  expenses, usersList, lang,
  clients = [],
  setExpenseModal, setUndoStack,
  showNotification,
}) {

  const t = k => TRANSLATIONS[lang]?.[k] || k;

  const pushUndo = (item) => {
    setUndoStack(prev => [
      { ...item, id: Date.now(), timestamp: new Date().toISOString() },
      ...prev,
    ].slice(0, 5));
  };

  const handleAddExpense = async (d) => {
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

  const downloadExpensesCSV = async () => {
    // Библиотека Excel весит около 1 МБ: грузим её только при выгрузке, а не при запуске
    const XLSX = await import('xlsx');
    const filtered = currentUser?.role === 'super'
      ? expenses
      : expenses.filter(e => e.hostelId === (currentUser?.role === 'admin' ? selectedHostelFilter : currentUser?.hostelId));

    const reportDate = new Date().toISOString().split('T')[0];
    const hostelKey = currentUser?.role === 'super' ? 'all' : (currentUser?.role === 'admin' ? selectedHostelFilter : currentUser?.hostelId);
    // «Хостел №1» → «Хостел1», «Шале SHALEUZ» → «ШалеSHALEUZ»
    const hostelSlug = HOSTEL_INFO[hostelKey] ? HOSTEL_INFO[hostelKey].name.replace(/[\s№]/g, '') : 'Все';

    // ─── Данные по расходам ───────────────────────────────────────────────
    const rows = filtered.map(e => {
      const d = new Date(e.date);
      return {
        'Дата':        d.toLocaleDateString('ru-RU'),
        'Время':       d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
        'Хостел':      HOSTELS[e.hostelId]?.name || e.hostelId || '—',
        'Категория':   e.category || '—',
        'Сумма (сум)': Number(e.amount) || 0,
        'Кассир':      usersList.find(u => u.id === e.staffId || u.login === e.staffId)?.name || e.staffId || '—',
        'Комментарий': e.comment || '',
      };
    }).sort((a, b) => a['Дата'].localeCompare(b['Дата']));

    const totalAmount = rows.reduce((s, r) => s + r['Сумма (сум)'], 0);

    // Строка итого
    rows.push({
      'Дата':        'ИТОГО',
      'Время':       '',
      'Хостел':      '',
      'Категория':   '',
      'Сумма (сум)': totalAmount,
      'Кассир':      '',
      'Комментарий': '',
    });

    // ─── Сводка по категориям ─────────────────────────────────────────────
    const byCategory = {};
    filtered.forEach(e => {
      const cat = e.category || 'Другое';
      byCategory[cat] = (byCategory[cat] || 0) + (Number(e.amount) || 0);
    });
    const summaryRows = Object.entries(byCategory)
      .sort((a, b) => b[1] - a[1])
      .map(([cat, sum]) => ({
        'Категория':           cat,
        'Сумма (сум)':         sum,
        'Доля (%)': totalAmount > 0 ? +((sum / totalAmount) * 100).toFixed(1) : 0,
      }));
    summaryRows.push({ 'Категория': 'ИТОГО', 'Сумма (сум)': totalAmount, 'Доля (%)': 100 });

    // ─── Сводка по хостелам ───────────────────────────────────────────────
    const byHostel = {};
    filtered.forEach(e => {
      const h = HOSTELS[e.hostelId]?.name || e.hostelId || '—';
      byHostel[h] = (byHostel[h] || 0) + (Number(e.amount) || 0);
    });
    const hostelRows = Object.entries(byHostel)
      .sort((a, b) => b[1] - a[1])
      .map(([h, sum]) => ({
        'Хостел':      h,
        'Сумма (сум)': sum,
        'Доля (%)': totalAmount > 0 ? +((sum / totalAmount) * 100).toFixed(1) : 0,
      }));
    hostelRows.push({ 'Хостел': 'ИТОГО', 'Сумма (сум)': totalAmount, 'Доля (%)': 100 });

    // ─── Создание книги ───────────────────────────────────────────────────
    const wb = XLSX.utils.book_new();

    // Лист 1: Все расходы
    const ws1 = XLSX.utils.json_to_sheet(rows);
    ws1['!cols'] = [
      { wch: 12 }, // Дата
      { wch: 7  }, // Время
      { wch: 16 }, // Хостел
      { wch: 18 }, // Категория
      { wch: 16 }, // Сумма
      { wch: 18 }, // Кассир
      { wch: 35 }, // Комментарий
    ];
    ws1['!freeze'] = { xSplit: 0, ySplit: 1 };
    ws1['!autofilter'] = { ref: ws1['!ref'] };
    XLSX.utils.book_append_sheet(wb, ws1, 'Расходы');

    // Лист 2: По категориям
    const ws2 = XLSX.utils.json_to_sheet(summaryRows);
    ws2['!cols'] = [{ wch: 22 }, { wch: 16 }, { wch: 12 }];
    ws2['!freeze'] = { xSplit: 0, ySplit: 1 };
    ws2['!autofilter'] = { ref: ws2['!ref'] };
    XLSX.utils.book_append_sheet(wb, ws2, 'По категориям');

    // Лист 3: По хостелам
    const ws3 = XLSX.utils.json_to_sheet(hostelRows);
    ws3['!cols'] = [{ wch: 20 }, { wch: 16 }, { wch: 12 }];
    ws3['!freeze'] = { xSplit: 0, ySplit: 1 };
    ws3['!autofilter'] = { ref: ws3['!ref'] };
    XLSX.utils.book_append_sheet(wb, ws3, 'По хостелам');

    XLSX.writeFile(wb, `Расходы_${hostelSlug}_${reportDate}.xlsx`);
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
  const handleBackfillComments = async () => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const monthEnd   = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();

    const toUpdate = expenses.filter(e =>
      e.date >= monthStart && e.date < monthEnd && e.category !== 'Возврат'
    );

    if (toUpdate.length === 0) {
      showNotification(t('exaNoRecordsToUpdate'), 'info');
      return;
    }

    let updated = 0;
    for (const e of toUpdate) {
      const newComment = buildExpenseComment(e);
      if (newComment !== (e.comment || '').trim()) {
        try {
          await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'expenses', e.id), { ...changeStamp(), comment: newComment });
          updated++;
        } catch (_) { /* skip */ }
      }
    }
    showNotification(t('exaUpdatedOf').replace('{n}', updated).replace('{total}', toUpdate.length), 'success');
  };

  /**
   * Ручная оплата от имени супера: добавить или исправить запись кассы за любой
   * день, любому кассиру и проживающему. Запись — в формате обычной оплаты из
   * карточки гостя (решение владельца: «как обычный платёж», без пометок),
   * поэтому отчёт и смена кассира видят её как принятую на кассе.
   * Добавленная запись деньги гостя не меняет (reportOnly, см. utils/paymentEdit.js);
   * исправление обычной оплаты кассы — меняет, одной транзакцией с записью.
   */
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

  return { handleAddExpense, handleAddExpensesBulk, handleDeletePayment, downloadExpensesCSV, handleCashToTerminal, handleEditExpenseCategory, handleBackfillComments, handleUpdateExpense, handleSuperSavePayment };
}
