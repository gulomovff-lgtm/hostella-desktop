/**
 * useCadastreActions — кадастр-регистрация гостей в частных домах.
 */
import { collection, doc, increment } from 'firebase/firestore';
import { addDoc, updateDoc, deleteDoc } from '../utils/fsWrite';
import { db, PUBLIC_DATA_PATH } from '../firebase';
import { logAction } from '../utils/auditLog';
import { sendTelegramMessage, escapeTg } from '../utils/telegram';
import { notifyExpense } from '../utils/expenseNotify';
import TRANSLATIONS from '../constants/translations';
import { HOSTEL_IDS, HOSTEL_INFO } from '../constants/hostels';

const HOSTEL_LABEL = Object.fromEntries(HOSTEL_IDS.map(id => [id, HOSTEL_INFO[id].name]));

export function useCadastreActions({
  currentUser, selectedHostelFilter, lang,
  showNotification, tgSettings, isOnline,
  setUndoStack,
}) {
  const t = k => TRANSLATIONS[lang]?.[k] || k;

  const monthKey = (dateLike) => {
    if (!dateLike) return '';
    const s = String(dateLike);
    if (s.length >= 7 && s[4] === '-') return s.slice(0, 7);
    const d = new Date(dateLike);
    if (Number.isNaN(d.getTime())) return '';
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${d.getFullYear()}-${m}`;
  };

  const nowMonth = () => monthKey(new Date().toISOString());

  const toNum = (v) => Number(v) || 0;

  const addMonthAmount = (map = {}, key, delta) => {
    if (!key || !delta) return { ...(map || {}) };
    const next = { ...(map || {}) };
    const cur = toNum(next[key]);
    const sum = cur + toNum(delta);
    if (sum <= 0) delete next[key];
    else next[key] = Math.round(sum);
    return next;
  };

  const getExpenseByMonthMap = (reg) => {
    const explicit = reg?.expenseByMonth && typeof reg.expenseByMonth === 'object' ? { ...reg.expenseByMonth } : {};
    if (Object.keys(explicit).length > 0) return explicit;
    const total = toNum(reg?.amount);
    const mk = monthKey(reg?.createdAt) || monthKey(reg?.startDate);
    return (total > 0 && mk) ? { [mk]: Math.round(total) } : {};
  };

  const getExpensedByMonthMap = (reg, expenseByMonth) => {
    const explicit = reg?.expensedByMonth && typeof reg.expensedByMonth === 'object' ? { ...reg.expensedByMonth } : {};
    if (Object.keys(explicit).length > 0) return explicit;
    const totalExpensed = toNum(reg?.totalExpensed ?? (reg?.expenseAdded ? reg?.amount : 0));
    if (totalExpensed <= 0) return {};
    const next = {};
    let rest = totalExpensed;
    const months = Object.keys(expenseByMonth).sort();
    for (const m of months) {
      if (rest <= 0) break;
      const cap = toNum(expenseByMonth[m]);
      if (cap <= 0) continue;
      const take = Math.min(cap, rest);
      next[m] = take;
      rest -= take;
    }
    return next;
  };

  const allocateExpensedByMonth = (expenseByMonth, expensedByMonth, amountToAdd) => {
    const next = { ...(expensedByMonth || {}) };
    let rest = toNum(amountToAdd);
    const months = Object.keys(expenseByMonth || {}).sort();
    for (const m of months) {
      if (rest <= 0) break;
      const cap = Math.max(0, toNum(expenseByMonth[m]) - toNum(next[m]));
      if (cap <= 0) continue;
      const take = Math.min(cap, rest);
      next[m] = toNum(next[m]) + take;
      rest -= take;
    }
    if (rest > 0) {
      const m = nowMonth();
      next[m] = toNum(next[m]) + rest;
    }
    return next;
  };

  const pushUndo = (item) => {
    if (!setUndoStack) return;
    setUndoStack(prev => [
      { ...item, id: Date.now(), timestamp: new Date().toISOString() },
      ...prev,
    ].slice(0, 5));
  };

  const targetHostel = () => {
    // Fazliddin управляет кадастром нескольких хостелов — создаём запись
    // по выбранному в фильтре хостелу, а не по его собственному (hostel2).
    if (currentUser.login === 'fazliddin' && selectedHostelFilter && selectedHostelFilter !== 'all') {
      return selectedHostelFilter;
    }
    return (!currentUser.hostelId || currentUser.hostelId === 'all')
      ? (selectedHostelFilter || 'hostel1')
      : currentUser.hostelId;
  };

  // ─── Управление кадастрами (частными домами) ──────────────────────────────

  const handleAddCadastre = async (data) => {
    try {
      await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'cadastres'), {
        ...data,
        hostelId: data.hostelId || targetHostel(),
        active: true,
        createdAt: new Date().toISOString(),
        createdBy: currentUser.login,
      });
      showNotification(t('cdaCadastreAdded'), 'success');
      logAction(currentUser, 'cadastre_add', { name: data.name, address: data.address });
    } catch (e) {
      showNotification(t('cdaError') + e.message, 'error');
    }
  };

  const handleUpdateCadastre = async (id, data) => {
    try {
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'cadastres', id), data);
      showNotification(t('cdaCadastreUpdated'), 'success');
      logAction(currentUser, 'cadastre_update', { id });
    } catch (e) {
      showNotification(t('cdaError') + e.message, 'error');
    }
  };

  // Удаление — confirm вынесен в UI
  const handleDeleteCadastre = async (id) => {
    try {
      await deleteDoc(doc(db, ...PUBLIC_DATA_PATH, 'cadastres', id));
      showNotification(t('cdaCadastreDeleted'), 'success');
      logAction(currentUser, 'cadastre_delete', { id });
    } catch (e) {
      showNotification(t('cdaError') + e.message, 'error');
    }
  };

  // ─── Регистрации ──────────────────────────────────────────────────────────

  const handleAddCadastreReg = async (data) => {
    try {
      // Перевод из карточки гостя пишет филиал гостя, а не того, кто нажал
      const hostelId = data.hostelId || targetHostel();
      const safeStaffId = currentUser.id || currentUser.login;
      const createdMonth = nowMonth();
      const regAmount = Number(data.amount) || 0;

      const expenseByMonth = regAmount > 0
        ? { [createdMonth]: Math.round(regAmount) }
        : {};

      const regRef = await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'cadastreRegistrations'), {
        guestId:         data.guestId || null,
        guestName:       data.guestName,
        passport:        data.passport || '',
        birthDate:       data.birthDate || '',
        country:         data.country || '',
        phone:           data.phone || '',
        cadastreId:      data.cadastreId || null,
        cadastreAddress: data.cadastreAddress,
        cadastreName:    data.cadastreName || '',
        cadastreOwner:   data.cadastreOwner || '',
        hostelId,
        startDate:       data.startDate,
        endDate:         data.endDate,
        days:            Number(data.days),
        amount:          regAmount,
        regLink:         data.regLink || '',
        status:          'active',
        // Переведён кнопкой «В кадастр»: после конца — обратно в e-mehmon
        ...(data.backToEmehmon ? { backToEmehmon: true } : {}),
        // Листок на сайте кадастра (reg.emehmon.uz): итог, ссылка оплаты, ошибка
        ...(data.portal ? { portal: data.portal } : {}),
        expenseAdded:    false,
        expenseId:       null,
        expenseByMonth,
        expensedByMonth: {},
        staffId:         safeStaffId,
        createdAt:       new Date().toISOString(),
        createdBy:       currentUser.login,
      });

      if (data.addToExpenses && regAmount > 0) {
        const expRef = await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'expenses'), {
          category: 'Регистрация',
          amount:   regAmount,
          comment:  `Кадастр: ${data.cadastreAddress} — ${data.guestName} (${data.startDate} – ${data.endDate})`,
          hostelId,
          staffId:  safeStaffId,
          source:   'cadastre',
          date:     new Date().toISOString(),
        });
        notifyExpense({ currentUser, lang, hostelId, category: 'Регистрация', amount: regAmount,
          comment: `Кадастр: ${data.cadastreAddress} — ${data.guestName}` });
        await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'cadastreRegistrations', regRef.id), {
          expenseAdded: true,
          expenseId: expRef.id,
          totalExpensed: regAmount,
          expensedByMonth: { [createdMonth]: Math.round(regAmount) },
        });
      }

      if (!data.quiet) showNotification(t('cdaRegAdded'), 'success');
      logAction(currentUser, 'cadastre_reg_add', {
        guestName: data.guestName, cadastreAddress: data.cadastreAddress, days: data.days,
        ...(data.backToEmehmon ? { transfer: true } : {}),
      });

      const disabledTypes = new Set(tgSettings?.disabledTypes || []);
      // Запись из сверки с сайтом кадастра (silent) — без телеграма: листок уже есть
      if (!data.silent && !disabledTypes.has('cadastreNew') && isOnline) {
        const msg = [
          `🏠 <b>${t('cdaTgNewTitle')}</b>`,
          `👤 ${escapeTg(data.guestName)}`,
          data.passport ? `🪪 ${escapeTg(data.passport)}` : null,
          `📍 ${escapeTg(data.cadastreAddress)}`,
          `📅 ${data.startDate} → ${data.endDate} (${data.days} ${t('daysShort')})`,
          Number(data.amount) > 0 ? `💰 ${Number(data.amount).toLocaleString()} ${t('cadSum')}` : null,
          `🏨 ${HOSTEL_LABEL[hostelId] || hostelId}`,
          `👷 ${escapeTg(currentUser.name || currentUser.login)}`,
        ].filter(Boolean).join('\n');
        sendTelegramMessage(msg, 'cadastreNew');
      }
      return regRef.id;
    } catch (e) {
      console.error(e);
      showNotification(t('cdaError') + e.message, 'error');
      return null;
    }
  };

  const handleExtendCadastreReg = async (reg, extData) => {
    try {
      const costNum = Number(extData.regCost) || 0;
      const extMonth = nowMonth();
      const expenseByMonth = addMonthAmount(getExpenseByMonthMap(reg), extMonth, costNum);
      // Считаем фактическое кол-во дней: от startFrom до newEndDate
      const startFrom = extData.startFrom || reg.endDate;
      const actualDays = startFrom && extData.newEndDate
        ? Math.round((new Date(extData.newEndDate + 'T12:00:00') - new Date(startFrom + 'T12:00:00')) / 86400000)
        : Number(extData.days);
      const regUpdate = {
        endDate:   extData.newEndDate,
        days:      (reg.days || 0) + Math.max(0, actualDays),
        // Продлили в Hostella — сверка не «откатит» конец к листку сайта, а
        // оформит новый листок на добавленные дни, когда текущий кончится
        extendedAt: new Date().toISOString(),
        status:    'active',
        ...(costNum > 0 ? { expenseByMonth } : {}),
      };
      // Накапливаем общую стоимость регистрации
      if (costNum > 0) {
        regUpdate.amount = increment(costNum);
      }

      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'cadastreRegistrations', reg.id), regUpdate);

      if (extData.addToExpenses && costNum > 0) {
        await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'expenses'), {
          category: 'Регистрация',
          amount:   costNum,
          comment:  `Кадастр продление: ${reg.cadastreAddress} — ${reg.guestName} (+${extData.days} дн.)`,
          hostelId: reg.hostelId,
          staffId:  currentUser.id || currentUser.login,
          source:   'cadastre',
          date:     new Date().toISOString(),
        });
        notifyExpense({ currentUser, lang, hostelId: reg.hostelId, category: 'Регистрация', amount: costNum,
          comment: `Кадастр продление: ${reg.cadastreAddress} — ${reg.guestName} (+${extData.days} дн.)` });
        const expensedByMonth = addMonthAmount(
          getExpensedByMonthMap(reg, expenseByMonth),
          extMonth,
          costNum
        );
        // Помечаем сколько добавлено в расходы
        await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'cadastreRegistrations', reg.id), {
          expenseAdded:  true,
          totalExpensed: increment(costNum),
          expensedByMonth,
        });
      }

      showNotification(t('cdaRegExtendedTo').replace('{date}', extData.newEndDate), 'success');
      logAction(currentUser, 'cadastre_reg_extend', { id: reg.id, newEndDate: extData.newEndDate, days: Math.max(0, actualDays) });

      // Телеграм: на сколько дней продлили (просьба владельца 14.11.2026)
      const disabledTypes = new Set(tgSettings?.disabledTypes || []);
      if (!disabledTypes.has('cadastreNew') && isOnline) {
        const fmtD = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('ru-RU') : '');
        const msg = [
          `🔄 <b>${t('cdaTgExtTitle')}</b>`,
          `👤 ${escapeTg(reg.guestName)}`,
          reg.passport ? `🪪 ${escapeTg(reg.passport)}` : null,
          `➕ ${t('cdaTgExtDays').replace('{n}', Math.max(0, actualDays))}`,
          `📅 ${fmtD(reg.endDate)} → ${fmtD(extData.newEndDate)}`,
          `📍 ${escapeTg(reg.cadastreAddress || '')}`,
          `🏨 ${HOSTEL_LABEL[reg.hostelId] || reg.hostelId || ''}`,
          `👷 ${escapeTg(currentUser.name || currentUser.login)}`,
        ].filter(Boolean).join('\n');
        sendTelegramMessage(msg, 'cadastreNew');
      }
    } catch (e) {
      showNotification(t('cdaExtendError') + e.message, 'error');
    }
  };

  // Сверка с сайтом кадастра: срок и отметка листка, без уведомлений
  const handleCadastreSyncFix = async (regId, patch) => {
    if (!regId || !patch) return false;
    const allowed = {};
    for (const k of ['startDate', 'endDate', 'days', 'portal']) if (patch[k] !== undefined) allowed[k] = patch[k];
    if (!Object.keys(allowed).length) return false;
    try {
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'cadastreRegistrations', regId), { ...allowed, syncedAt: new Date().toISOString() });
      logAction(currentUser, 'cadastre_reg_sync', { id: regId, fields: Object.keys(allowed).join(',') });
      return true;
    } catch (_) { return false; }
  };

  // Отметки сайта кадастра (оплата прошла, повтор листка): только поле portal
  const handleCadastrePortal = async (regId, portal) => {
    if (!regId || !portal) return;
    try {
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'cadastreRegistrations', regId), { portal });
    } catch (e) {
      showNotification(t('cdaError') + e.message, 'error');
    }
  };

  // Изменение данных регистрации
  const handleUpdateCadastreReg = async (reg, data) => {
    try {
      const prevAmount = Number(reg.amount) || 0;
      const nextAmount = Number(data.amount) || 0;
      const diff = nextAmount - prevAmount;
      const updMonth = nowMonth();
      const expenseByMonth = diff !== 0
        ? addMonthAmount(getExpenseByMonthMap(reg), updMonth, diff)
        : getExpenseByMonthMap(reg);

      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'cadastreRegistrations', reg.id), {
        guestName:       data.guestName,
        startDate:       data.startDate,
        endDate:         data.endDate,
        days:            Number(data.days),
        amount:          nextAmount,
        regLink:         data.regLink || '',
        expenseByMonth,
        updatedAt:       new Date().toISOString(),
        updatedBy:       currentUser.login,
      });
      showNotification(t('cdaRegUpdated'), 'success');
      logAction(currentUser, 'cadastre_reg_update', { id: reg.id, guestName: data.guestName });
    } catch (e) {
      showNotification(t('cdaError') + e.message, 'error');
    }
  };

  // Добавить в расходы одну запись
  const handleAddRegToExpenses = async (reg) => {
    // Вычисляем уже учтённую сумму (поддержка старых записей без totalExpensed)
    const alreadyExpensed = reg.totalExpensed ?? (reg.expenseAdded ? (Number(reg.amount) || 0) : 0);
    const toAdd = Math.max(0, (Number(reg.amount) || 0) - alreadyExpensed);

    if (toAdd <= 0) {
      showNotification(t('cdaAllAlreadyExpensed'), 'info');
      return;
    }
    try {
      const expenseByMonth = getExpenseByMonthMap(reg);
      const expensedByMonth = getExpensedByMonthMap(reg, expenseByMonth);
      const nextExpensedByMonth = allocateExpensedByMonth(expenseByMonth, expensedByMonth, toAdd);

      // Листок, оплаченный через программу (16.11.2026): на сколько суток и с
      // какого по какое, чем платили — последние цифры карты и телефона
      const fmtD = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('ru-RU') : '');
      const nDays = Number(reg.listokDays) || 0;
      const period = nDays > 0
        ? `${nDays} ${t('daysShort')}, ${fmtD(reg.listokFrom)} – ${fmtD(reg.listokTo)}`
        : `${reg.startDate} – ${reg.endDate}`;
      const paidBy = [reg.payCard ? `${t('cdaPayCard')} •${reg.payCard}` : '', reg.payPhone ? `${t('cdaPayPhone')} •${reg.payPhone}` : ''].filter(Boolean).join(', ');
      const expRef = await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'expenses'), {
        category: 'Регистрация',
        amount:   toAdd,
        comment:  `Кадастр: ${reg.cadastreAddress} — ${reg.guestName} (${period})${paidBy ? '; ' + paidBy : ''}`,
        hostelId: reg.hostelId,
        staffId:  currentUser.id || currentUser.login,
        source:   'cadastre',
        date:     reg.createdAt || new Date().toISOString(),
      });
      notifyExpense({ currentUser, lang, hostelId: reg.hostelId, category: 'Регистрация', amount: toAdd,
        comment: `Кадастр: ${reg.cadastreAddress} — ${reg.guestName} (${period})${paidBy ? '; ' + paidBy : ''}` });
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'cadastreRegistrations', reg.id), {
        expenseAdded:  true,
        expenseId:     expRef.id,
        totalExpensed: increment(toAdd),
        expenseByMonth,
        expensedByMonth: nextExpensedByMonth,
      });
      pushUndo({
        type: 'cadastre_expense',
        label: `Расход кадастр: ${reg.guestName} — ${toAdd.toLocaleString()} сум`,
        expenseId: expRef.id,
        regId: reg.id,
      });
      showNotification(t('cdaAddedSum').replace('{n}', toAdd.toLocaleString()), 'success');
      logAction(currentUser, 'cadastre_reg_to_expense', { id: reg.id, amount: toAdd });
    } catch (e) {
      showNotification(t('cdaError') + e.message, 'error');
    }
  };

  return {
    handleAddCadastre, handleUpdateCadastre, handleDeleteCadastre,
    handleAddCadastreReg, handleExtendCadastreReg, handleUpdateCadastreReg,
    handleAddRegToExpenses, handleCadastrePortal, handleCadastreSyncFix,
  };
}
