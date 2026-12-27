import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { doc, updateDoc, deleteField, runTransaction, writeBatch } from 'firebase/firestore';
import { db, PUBLIC_DATA_PATH } from '../firebase';
import { accountAlerts, accountStale, readAccount, refreshAccount } from '../utils/portalAccount';
import { getDeviceId } from '../utils/clientTelemetry';
import { emehmonAmountFor, getLocalDateString, HOSTELS, isStaleSince } from '../utils/helpers';
import { planRoomReconcile, matchRowToGuest, roomKey, namesOf, classifyPortalError } from '../utils/emehmonRooms';
import { emehmonAmountForStay, emehmonStayStartOf } from '../utils/emehmonAmount';
import {
  openEmehmonDeparture, checkEmehmonActive, fetchEmehmonRegistered,
  departEmehmonBackground, fetchDepartureSheet, autoRegisterArrival, recalcEmehmonAmounts, changeEmehmonRoom,
  checkPassportInGov, getEmehmonStatus,
} from '../utils/emehmon';
import {
  parseEmehmonProbe, assessKpp, guestRegistrationDue, autoRegisterDay, trimProbe, shouldRetryNoRoom, shouldRetryAttempt, lastTryMark,
  todayIso, daysBetween, getRegistrationWindow, kppPlan,
} from '../utils/kppRules';
import TRANSLATIONS from '../constants/translations';
import { getConfig } from '../utils/appConfig';
import { departureExtras, departureMarks } from '../utils/emehmonDeparture';
import { uploadDepartureSheet } from '../utils/emehmonSheetStore';
import { autoRegisterAllowed, cadastreBlocksAuto, cadastreTransferDue, cadastreAutoFinishDue, cadastreGuestLeft, stayStartAfterCadastre } from '../utils/registrationStatus';
import { emehmonFailure, emehmonSuccess } from '../utils/emehmonErrors';
import { changeStamp } from '../utils/collectionStore';
import { isContractWorker } from '../utils/contractWorkers';
import { noRegistration } from '../constants/hostels.js';
import { watchEmehmonIgnore, isEmehmonHidden } from '../utils/emehmonIgnore';

const LOCAL_COUNTRY = 'Узбекистан';
const isLocal = (g) => g?.country === LOCAL_COUNTRY;
// Рабочий по договору платит договором — для регистрации он «оплачен»
// «Mehmon topildi» — портал НАШЁЛ гостя; до 0.15.80 скрипт закрывал это окно
// крестиком и писал «отказ портала», после чего автомат гостя больше не брал
// (рабочие 1-го филиала, 03.12.2026). Такую ошибку добор не считает блокирующей.
// Отказ, в котором гость не виноват: предупреждение уже сохранённого листка или
// общая ошибка формы/сервера портала. Такую пометку автомат обходит и пробует снова
// (27.12.2026: портал обновил мастер, и гости навсегда выпадали из очереди).
export const retryablePortalError = (msg) => /ogohlantirish|заполните все обязательные|исправьте ошибки в полях|xatolarni tuzating|xatolik yuz berdi|saqlab bo.{1,2}lmadi|sana formati/i.test(String(msg || ''));
export const foundStuckError = (msg) => /topildi/i.test(String(msg || '')) && !/topilmadi/i.test(String(msg || ''));
const paidOf = (g) => (isContractWorker(g) ? 1 : (typeof g.amountPaid === 'number' ? g.amountPaid : ((g.paidCash || 0) + (g.paidCard || 0) + (g.paidQR || 0))));
/** Липкий текст ошибки госбазы: тот же, что снимает handleGuestUpdate при правке паспорта. */
export const REG_ERROR_TEXT = 'Ошибка в паспортных данных — нужно исправить';
const HOURS = 3600 * 1000;
/** Заявка «этого гостя регистрирую я» живёт столько; дольше — считаем, что касса упала. */
const CLAIM_TTL_MS = 10 * 60 * 1000;
/** Чужой филиал обходим не чаще раза в полчаса — кассе хватает своего. */
const OTHER_HOSTEL_SWEEP_MS = 30 * 60 * 1000;
const fmtRu = (iso) => { try { return new Date(iso).toLocaleDateString('ru-RU'); } catch { return iso; } };

/**
 * useEmehmonAutomation — вся автоматика госпортала e-mehmon.
 *
 * Что здесь живёт:
 *  • отметки «зарегистрирован / выведен» на карточке гостя;
 *  • фоновый вывод (одиночный и массовый) и подтверждение результата;
 *  • сверка со списком /listok: ставит и снимает отметки по факту портала;
 *  • авто-регистрация прибытия граждан Узбекистана;
 *  • пересчёт стоимости услуг (ставка x прожитые сутки), раз в сутки и по кнопке.
 *
 * Ключевое правило: состояние портала — ОТДЕЛЬНОЕ на каждый филиал
 * (emehmonByHostel). У хостелов разные сессии e-mehmon, поэтому обновление
 * одного не должно блокировать другой, а переключение филиала не должно
 * подменять список. Филиал берётся из выбранного фильтра, а не из привязки
 * пользователя, — иначе кассир, смотрящий чужой хостел, увидит чужие данные.
 */
const NO_SLOT = Object.freeze({});
const NO_ROWS = Object.freeze([]);

export function useEmehmonAutomation({
  guests, registrations, cadastreRegs, currentUser, selectedHostelFilter,
  isDataReady, showNotification, setGuestDetailsModal, lang, uiBusyRef, rooms,
}) {
  const t = k => TRANSLATIONS[lang]?.[k] || k;
  const [emehmonReminder, setEmehmonReminder] = useState(null);
  const [emehmonChecking, setEmehmonChecking] = useState(null);      // id гостя на проверке «Готово»
  const [emehmonArrivalPrompt, setEmehmonArrivalPrompt] = useState(null);
  const [emehmonDepartingIds, setEmehmonDepartingIds] = useState(() => new Set()); // в процессе вывода (лоадер)

  // Снимок портала — ОТДЕЛЬНЫЙ на каждый филиал:
  //   { hostel1: { rows, status: 'none'|'ok'|'need_login'|'error', at, syncing } }
  const [emehmonByHostel, setEmehmonByHostel] = useState({});
  const patchEmehmon = useCallback((hostelId, patch) => {
    setEmehmonByHostel(prev => ({ ...prev, [hostelId]: { ...(prev[hostelId] || {}), ...patch } }));
  }, []);

  // Филиал, с чьей сессией работаем. Правило то же, что у фильтра данных
  // (filterByHostel): смотрим на ВЫБРАННЫЙ филиал, а не на привязку пользователя.
  // Иначе кассир второго хостела, переключившийся на первый, видел гостей первого,
  // а список и отметки тянулись из портала второго — филиалы путались местами.
  const emehmonHostelId = useMemo(() => {
    if (!currentUser) return 'hostel1';
    const picked = (selectedHostelFilter && selectedHostelFilter !== 'all') ? selectedHostelFilter : null;
    const own = (currentUser.hostelId && currentUser.hostelId !== 'all') ? currentUser.hostelId : null;
    const canSwitch = currentUser.role === 'admin' || currentUser.role === 'super'
      || currentUser.canViewHostel1 || (currentUser.allowedHostels || []).length > 1;
    if (canSwitch) return picked || own || 'hostel1';
    return own || picked || 'hostel1';
  }, [currentUser, selectedHostelFilter]);

  const emehmonCur      = emehmonByHostel[emehmonHostelId] || NO_SLOT;
  // Постоянные объекты: новый {} / [] на каждую перерисовку App сбрасывал
  // кэш экрана «E-mehmon» (stableView) при любом уведомлении и снимке базы.
  const emehmonList     = emehmonCur.rows || NO_ROWS;
  const emehmonSnapshot = useMemo(() => ({ status: emehmonCur.status || 'none', at: emehmonCur.at || null }),
    [emehmonCur.status, emehmonCur.at]);
  const emehmonSyncing  = !!emehmonCur.syncing;

  // Скрытые супером регистрации (utils/emehmonIgnore): одна подписка на всю
  // программу; автомат читает через ref, экран — через emehmonIgnore.
  const [emehmonIgnore, setEmehmonIgnore] = useState(NO_SLOT);
  const ignoreRef = useRef(NO_SLOT);
  useEffect(() => {
    if (!currentUser) return undefined;
    return watchEmehmonIgnore((d) => { ignoreRef.current = d || NO_SLOT; setEmehmonIgnore(d || NO_SLOT); });
  }, [!!currentUser]); // eslint-disable-line react-hooks/exhaustive-deps
  const hiddenIn = (hostelId, r) => isEmehmonHidden(ignoreRef.current, hostelId || r?.hostelId || 'hostel1', r);

  const emehmonSyncBusy    = useRef(new Set()); // филиалы, по которым сверка уже идёт
  const emehmonNoRoomTried = useRef(new Set()); // гости, у кого авто-регистрация упёрлась в «нет комнаты»
  const emehmonAutoBusy    = useRef(new Set()); // guestId в процессе регистрации — защита от дубля листка
  const foreignBusy        = useRef(new Set()); // guestId в проверке госбазы (иностранец)

  // Окна для иностранца: «госбаза не нашла — исправьте данные» и «ситуация»
  // (гость за пределами окна, разрыв после другого отеля — решает человек).
  const [kppFixPrompt, setKppFixPrompt] = useState(null);   // { guest, notFoundText }
  const [kppSituation, setKppSituation] = useState(null);   // { guest, assessment, stays }

// e-mehmon: отметки «зарегистрирован/выведен» на госте
const handleEmehmonFlag = useCallback(async (guestId, updates) => {
  try {
    await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', guestId), { ...updates, ...changeStamp() });
  } catch (e) {
    showNotification(t('hsError') + e.message, 'error');
  }
}, []); // eslint-disable-line react-hooks/exhaustive-deps

// Итог фонового выселения: отметка «выведен», лист убытия (копия в облако и
// в карточку), лоадеры, сверка списка.
const handleDepartOutcome = useCallback(async (res, list, opts = {}) => {
  const say = (msg, kind) => { if (!opts.quiet) showNotification(msg, kind); };
  const ids = (list || []).filter(g => g && g.id).map(g => g.id);
  const status = res?.status;
  if (status === 'done' || status === 'submitted') {
    let uploaded = null;
    if (res?.sheetBase64 && ids.length) {
      try {
        uploaded = await uploadDepartureSheet({
          base64: res.sheetBase64, hostelId: list[0]?.hostelId, guestId: ids[0], fileName: res.sheet?.name,
        });
      } catch (e) {
        console.warn('[e-mehmon] лист убытия не загружен в облако:', e?.message || e);
      }
    }
    const marks = departureMarks(res, { uploaded });
    ids.forEach(id => handleEmehmonFlag(id, marks));
    emehmonSuccess();
    if (marks.emehmonSheetError) emehmonFailure('sheet', list?.[0], { status: marks.emehmonSheetError.code || 'sheet_error', message: marks.emehmonSheetError.message }, { system: false });
    if (marks.emehmonSheet) say(t('emaDepartedSheet'), 'success');
    else if (marks.emehmonSheetError) say(t('emaDepartedNoSheet').replace('{msg}', marks.emehmonSheetError.message || marks.emehmonSheetError.code), 'warning');
    else say(t('emaDepartedCount').replace('{n}', ids.length || 1), 'success');
    setEmehmonReminder(null);
    // Сверка с e-mehmon: подтянуть свежий /listok, подтвердить вывод по факту
    // (на случай если «submitted» — Check-Out прошёл, но закрытие не подтвердилось).
    setTimeout(() => { if (emehmonSyncRef.current) emehmonSyncRef.current(false); }, 1500);
  } else if (status === 'need_login') {
    say(t('emaLoginRepeatDepart'), 'info');
  } else if (status === 'multiple') {
    say(t('emaMultipleMatches'), 'warning');
  } else if (status === 'not_found') {
    emehmonFailure('depart', list?.[0], res, { system: false });
    say(t('emaNotFoundDepart'), 'error');
  } else {
    emehmonFailure('depart', list?.[0], res);
    say(t('emaAutoDepartFail'), 'error');
  }
  setEmehmonDepartingIds(prev => { const n = new Set(prev); ids.forEach(id => n.delete(id)); return n; });
}, [handleEmehmonFlag]); // eslint-disable-line react-hooks/exhaustive-deps

// e-mehmon: вывести гостя или список — без окна с вопросами (решение владельца
// 2026-09-11, одно на боевую и Hosti Cloud): сумма — итог за проживание, тип
// оплаты — из настроек, лист убытия снимается в PDF (utils/emehmonDeparture.js).
// Список идёт по одному: у каждого гостя свой итог и свой лист. Без Electron
// (веб) — фолбэк на видимое окно портала.
const handleEmehmonDepart = useCallback((guestOrList) => {
  if (!guestOrList) return;
  // Скрытых супером не выводим ни при выселении, ни кнопкой, ни списком.
  const arr = (Array.isArray(guestOrList) ? guestOrList.filter(Boolean) : [guestOrList])
    .filter(g => !hiddenIn(g.hostelId, g));
  if (!arr.length) { setEmehmonReminder(null); return; }
  setEmehmonReminder(null);
  if (!window.electronAPI?.emehmonDeparture) {
    openEmehmonDeparture(arr[0]);
    showNotification(t('emehmonOpenDeparture'), 'info');
    return;
  }
  const ids = arr.filter(g => g && g.id).map(g => g.id);
  setEmehmonDepartingIds(prev => new Set([...prev, ...ids]));
  showNotification(t('emaDepartingBg').replace('{n}', arr.length), 'info');
  (async () => {
    const cfg = getConfig() || {};
    for (const g of arr) {
      const opts = departureExtras(g, { rate: emehmonAmountFor(g.country, g.hostelId), payType: cfg.emehmonPayType });
      const res = await departEmehmonBackground(g, opts);
      await handleDepartOutcome(res, [g]);
      if (res?.status === 'need_login') {
        // Остальных не дёргаем: без входа каждый упрётся в то же.
        setEmehmonDepartingIds(prev => { const n = new Set(prev); ids.forEach(id => n.delete(id)); return n; });
        break;
      }
    }
  })();
}, [handleDepartOutcome]); // eslint-disable-line react-hooks/exhaustive-deps

// Лист убытия заново — гостю, выведенному раньше или без листа: страница
// выехавших портала, печать листа скрытым окном, копия в облако, отметка в
// карточку. Факт вывода не трогаем — он уже стоит.
const handleFetchSheet = useCallback(async (guest) => {
  if (!guest || !guest.id) return;
  if (!window.electronAPI?.emehmonSheetFetch) { showNotification(t('emsFetchNoElectron'), 'info'); return; }
  showNotification(t('emsFetching'), 'info');
  const res = await fetchDepartureSheet(guest);
  if (res?.status === 'done' && res.sheet) {
    let uploaded = null;
    if (res.sheetBase64) {
      try {
        uploaded = await uploadDepartureSheet({ base64: res.sheetBase64, hostelId: guest.hostelId, guestId: guest.id, fileName: res.sheet.name });
      } catch (e) {
        console.warn('[e-mehmon] лист убытия не загружен в облако:', e?.message || e);
      }
    }
    const marks = departureMarks(res, { uploaded });
    await handleEmehmonFlag(guest.id, { emehmonSheet: marks.emehmonSheet, emehmonSheetError: deleteField() });
    showNotification(t('emsFetched'), 'success');
  } else if (res?.status === 'need_login') {
    showNotification(t('emaLoginRepeatDepart'), 'info');
  } else if (res?.status === 'not_found') {
    showNotification(t('emsFetchNotFound'), 'warning');
  } else {
    emehmonFailure('sheet', guest, res);
    showNotification(t('emsFetchFail').replace('{msg}', res?.message || res?.code || res?.status || ''), 'error');
  }
}, [handleEmehmonFlag]); // eslint-disable-line react-hooks/exhaustive-deps

// Перевод в кадастр (кнопка «В кадастр», 2026-11-11): вывести из портала
// ЖИВУЩЕГО гостя. Не через handleDepartOutcome: тот ставит «выведен»
// (emehmonOut), а гость живёт дальше — с этой отметкой по окончании кадастра
// его бы не зарегистрировали обратно и не вывели при выселении. Здесь
// снимаем саму регистрацию e-mehmon, как будто её не было.
const cadOutBusy = useRef(new Set());
const departForCadastre = useCallback(async (g, opts = {}) => {
  if (!g?.id) return { status: 'error' };
  if (!window.electronAPI?.emehmonDeparture) return { status: 'no_electron' };
  if (hiddenIn(g.hostelId, g)) return { status: 'hidden' };
  if (cadOutBusy.current.has(g.id)) return { status: 'busy' };
  cadOutBusy.current.add(g.id);
  setEmehmonDepartingIds(prev => new Set([...prev, g.id]));
  try {
    const cfg = getConfig() || {};
    const res = await departEmehmonBackground(g, departureExtras(g, { rate: emehmonAmountFor(g.country, g.hostelId), payType: cfg.emehmonPayType }));
    const st = res?.status;
    // not_found — в портале его уже нет: итог тот же
    if (st === 'done' || st === 'submitted' || st === 'not_found') {
      await handleEmehmonFlag(g.id, {
        emehmonReg: false, emehmonRegAt: deleteField(), emehmonRegAuto: deleteField(),
        emehmonOut: deleteField(), emehmonOutAt: deleteField(), emehmonOutAuto: deleteField(),
        emehmonLastTry: deleteField(), emehmonToCadastreAt: new Date().toISOString(),
      });
      emehmonSuccess();
      if (!opts.quiet) showNotification(t('cadMoveDeparted').replace('{name}', g.fullName), 'success');
    } else if (st === 'need_login') {
      if (!opts.quiet) showNotification(t('cadMoveNeedLogin'), 'info');
    } else {
      emehmonFailure('depart', g, res);
      if (!opts.quiet) showNotification(t('cadMoveDepartFail'), 'warning');
    }
    return res;
  } finally {
    cadOutBusy.current.delete(g.id);
    setEmehmonDepartingIds(prev => { const n = new Set(prev); n.delete(g.id); return n; });
  }
}, [handleEmehmonFlag]); // eslint-disable-line react-hooks/exhaustive-deps

// «Готово»/«Уже выведен»: нельзя просто убрать плашку — сверяемся с e-mehmon.
// absent (нет в активном /listok) → ставим отметку; present (ещё активен) →
// отметку не даём, открываем окно выселения, чтобы не отмечали «просто так».
const handleEmehmonDone = useCallback(async (guest) => {
  if (!guest) return;
  if (!window.electronAPI?.emehmonCheck) {
    handleEmehmonFlag(guest.id, { emehmonOut: true, emehmonOutAt: new Date().toISOString() });
    setEmehmonReminder(null);
    return;
  }
  setEmehmonChecking(guest.id);
  showNotification(t('emaChecking'), 'info');
  const res = await checkEmehmonActive(guest);
  setEmehmonChecking(null);
  const status = res?.status;
  if (status === 'absent') {
    handleEmehmonFlag(guest.id, { emehmonOut: true, emehmonOutAt: new Date().toISOString() });
    showNotification(t('emaDepartConfirmed'), 'success');
    setEmehmonReminder(null);
  } else if (status === 'present') {
    showNotification(t('emaStillActive'), 'warning');
    setEmehmonReminder(null);
    handleEmehmonDepart(guest);
  } else if (status === 'need_login') {
    showNotification(t('emaLoginRepeat'), 'info');
  } else {
    showNotification(t('emaCheckFail'), 'error');
    setEmehmonReminder(null);
    handleEmehmonDepart(guest);
  }
}, [handleEmehmonFlag, handleEmehmonDepart]); // eslint-disable-line react-hooks/exhaustive-deps

// ─── КПП иностранца: данные портала → карточка гостя ───────────────────────
// Ответ портала (проверка паспорта или мастер прибытия) несёт сырой дамп
// вкладок. Разбираем его (utils/kppRules.js), пишем дату/№ КПП, прошлые
// проживания и оценку правила сроков. Дата КПП из портала СИЛЬНЕЕ ручной —
// кроме правки, сделанной уже после прошлой проверки (kppEditedAt новее).
const applyProbeToGuest = useCallback(async (guest, res) => {
  if (!guest?.id || !res) return { parsed: null, assessment: null, kppDate: guest?.kppDate || '' };
  const now = new Date().toISOString();
  const today = todayIso();
  const probe = res.probe || res;            // шаг 2 (проверка паспорта отдаёт поля сверху)
  const last  = res.last || null;            // последний шаг мастера (список отелей)
  const merged = {
    fields: probe.fields || {}, labels: probe.labels || {},
    tables: [...(last?.tables || []), ...(probe.tables || [])],
    blocks: [...(last?.blocks || []), ...(probe.blocks || [])],
    officialName: probe.officialName || res.officialName || '',
  };
  const parsed = parseEmehmonProbe(merged, { birthDate: guest.birthDate, passportIssueDate: guest.passportIssueDate, today });
  const updates = {
    kppCheckedAt: now,
    emehmonProbe: trimProbe({ at: now, ...merged, keys: (probe.keys || []).concat(last?.keys || []).slice(0, 120) }),
    emehmonRegError: deleteField(), emehmonRegErrorAt: deleteField(),
  };
  const manualNewer = guest.kppSource === 'manual' && guest.kppEditedAt && guest.kppCheckedAt && guest.kppEditedAt > guest.kppCheckedAt;
  let kppDate = guest.kppDate ? String(guest.kppDate).slice(0, 10) : '';
  if (parsed.kppDate && !manualNewer && parsed.kppDate !== kppDate) {
    updates.kppDate = parsed.kppDate; updates.kppSource = 'emehmon'; kppDate = parsed.kppDate;
  } else if (parsed.kppDate && parsed.kppDate === kppDate && guest.kppSource !== 'emehmon') {
    updates.kppSource = 'emehmon';
  } else if (!parsed.kppDate && kppDate && guest.kppSource === 'emehmon') {
    // Портал даты больше не даёт (или прежняя была прочитана из не того поля —
    // «дата заезда» вместо КПП): портальную дату снимаем, ручную не трогаем.
    updates.kppDate = deleteField(); updates.kppSource = deleteField(); updates.kppNumber = deleteField(); kppDate = '';
  }
  if (parsed.kppNumber) updates.kppNumber = parsed.kppNumber;
  if (parsed.stays.length) updates.emehmonStays = parsed.stays;
  if (parsed.lastCheckout) updates.emehmonLastCheckout = parsed.lastCheckout;
  const lastCheckout = parsed.lastCheckout || guest.emehmonLastCheckout || null;
  const assessment = assessKpp({ country: guest.country, kppDate, lastCheckout, today });
  if (!assessment.ok) {
    // Ту же причину не переписываем — иначе «Понятно» кассира слетало бы каждый цикл.
    const prev = guest.kppSituation;
    if (!prev || prev.reason !== assessment.reason) {
      updates.kppSituation = { reason: assessment.reason, dayNumber: assessment.dayNumber, window: assessment.window, gapDays: assessment.gapDays, at: now };
    }
  } else if (guest.kppSituation) {
    updates.kppSituation = deleteField();
  }
  await handleEmehmonFlag(guest.id, updates);
  return { parsed, assessment, kppDate };
}, [handleEmehmonFlag]);

// Заявка на регистрацию: гостя регистрирует одна касса. Раньше защита от
// дубля листка жила только в памяти одной кассы; когда кассы стали обходить
// оба филиала, две машины могли завести одного гостя в портал дважды.
// Пакетная запись отметок гостям: один снимок базы вместо десятков. Пакет не
// прошёл (правила, удалённый документ) — пишем по одному, как раньше.
async function commitGuestPatches(patches) {
  for (let i = 0; i < patches.length; i += 400) {
    const chunk = patches.slice(i, i + 400);
    try {
      const b = writeBatch(db);
      for (const [id, data] of chunk) b.update(doc(db, ...PUBLIC_DATA_PATH, 'guests', id), { ...data, ...changeStamp() });
      await b.commit();
    } catch (_) {
      for (const [id, data] of chunk) {
        try { await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', id), { ...data, ...changeStamp() }); } catch (__) { /* пропускаем */ }
      }
    }
  }
}

// Свежие регистрации кадастра для обработчиков, чьи замыкания живут дольше снимка.
const cadRegsRef = useRef(cadastreRegs);
cadRegsRef.current = cadastreRegs;

const claimForPortal = useCallback(async (guestId) => {
  if (!guestId) return true;
  try {
    const me = getDeviceId();
    return await runTransaction(db, async (tx) => {
      const ref = doc(db, ...PUBLIC_DATA_PATH, 'guests', guestId);
      const snap = await tx.get(ref);
      if (!snap.exists()) return false;
      const d = snap.data();
      if (d.emehmonReg) return false;
      const at = d.emehmonClaimAt ? new Date(d.emehmonClaimAt).getTime() : 0;
      if (at && Date.now() - at < CLAIM_TTL_MS && d.emehmonClaimBy && d.emehmonClaimBy !== me) return false;
      tx.update(ref, { emehmonClaimAt: new Date().toISOString(), emehmonClaimBy: me });
      return true;
    });
  } catch (_) {
    return true; // сбой транзакции — не блокируем регистрацию, как и раньше
  }
}, []);
// До портала не дошли (нет входа) — снимаем свою заявку: иначе касса без
// сессии раз за разом занимала гостей на 10 минут, и рабочая касса их не брала.
const releasePortalClaim = useCallback(async (guestId) => {
  if (!guestId) return;
  try {
    const me = getDeviceId();
    await runTransaction(db, async (tx) => {
      const ref = doc(db, ...PUBLIC_DATA_PATH, 'guests', guestId);
      const snap = await tx.get(ref);
      if (!snap.exists() || snap.data().emehmonClaimBy !== me) return;
      tx.update(ref, { emehmonClaimAt: deleteField(), emehmonClaimBy: deleteField() });
    });
  } catch (_) { /* заявка истечёт сама */ }
}, []);

// ─── Кто в какой комнате: сверка комнаты портала с Hostella ────────────────
// Портал отказывает «комната переполнена» почти всегда из-за стала: выехавший
// не выведен или переехавший остался в старой комнате. Берём свежий /listok,
// раскладываем строки по комнате гостя (utils/emehmonRooms.js): выехавших —
// выводим, переехавших — переселяем в портале (а не заново регистрируем),
// про чужих — говорим кассиру. Возвращаем план и что удалось сделать.
const roomTriedRef = useRef(new Map()); // guestId → когда пробовали сменить комнату
const reconcileRoom = useCallback(async (guest, opts = {}) => {
  const hostelId = opts.hostelId || guest?.hostelId || 'hostel1';
  const quiet = !!opts.quiet;
  const res = await fetchEmehmonRegistered(hostelId);
  if (res?.status !== 'ok') return { ok: false, status: res?.status || 'error' };
  const rows = res.rows || [];
  patchEmehmon(hostelId, { rows, status: 'ok', at: Date.now() });
  const roomDoc = (rooms || []).find(r => r.id === guest.roomId)
    || (rooms || []).find(r => roomKey(r.number) === roomKey(guest.roomNumber) && (r.hostelId || 'hostel1') === hostelId);
  const plan = planRoomReconcile({
    room: guest.roomNumber || roomDoc?.number, rows, guests: guests || [],
    capacity: parseInt(roomDoc?.capacity) || 0, hostelId,
  });
  const cfg = getConfig() || {};
  let departed = 0, moved = 0;
  const normP = (v) => String(v || '').replace(/\s/g, '').toUpperCase();
  const livingP = new Set((guests || []).filter(x => x.status === 'active' && x.passport && (x.hostelId || 'hostel1') === hostelId).map(x => normP(x.passport)));
  for (const d of plan.depart) {
    const g = d.guest;
    if (g.passport && livingP.has(normP(g.passport))) continue;   // тот же человек живёт по новой записи
    const out = await departEmehmonBackground(g, departureExtras(g, { rate: emehmonAmountFor(g.country, g.hostelId), payType: cfg.emehmonPayType }));
    await handleDepartOutcome(out, [g], { quiet });
    if (out?.status === 'done' || out?.status === 'submitted') departed++;
    if (out?.status === 'need_login') return { ok: false, status: 'need_login', plan, departed, moved };
  }
  for (const mv of plan.move) {
    const g = mv.guest;
    const last = roomTriedRef.current.get(g.id) || 0;
    if (Date.now() - last < 6 * HOURS) continue;
    roomTriedRef.current.set(g.id, Date.now());
    const out = await changeEmehmonRoom(g, mv.toRoom);
    if (out?.status === 'done') {
      moved++;
      await handleEmehmonFlag(g.id, { emehmonRoom: String(mv.toRoom), emehmonRoomAt: new Date().toISOString(), emehmonRoomChangeError: deleteField() });
      if (!quiet) showNotification(t('emaRoomMoved').replace('{name}', g.fullName).replace('{room}', mv.toRoom), 'success');
    } else {
      await handleEmehmonFlag(g.id, { emehmonRoomChangeError: { status: out?.status || 'error', message: String(out?.message || '').slice(0, 200), at: new Date().toISOString(), probe: out?.probe || null } });
      if (!quiet) showNotification(t('emaRoomMoveFail').replace('{name}', g.fullName).replace('{status}', out?.status || 'error'), 'warning');
      if (out?.status === 'need_login') return { ok: false, status: 'need_login', plan, departed, moved };
    }
  }
  if (plan.unknown.length && !quiet) {
    showNotification(t('emaUnknownInRoom').replace('{room}', plan.room).replace('{who}', namesOf(plan.unknown)), 'warning');
  }
  return { ok: true, plan, departed, moved };
}, [guests, rooms, patchEmehmon, handleDepartOutcome, handleEmehmonFlag]); // eslint-disable-line react-hooks/exhaustive-deps

// Единый разбор итога мастера прибытия — для местных и иностранцев, громко и тихо.
// silent — без второстепенных тостов; quiet — вообще без тостов и окон
// (чужой филиал: его кассир увидит всё у себя, а здесь это только шум).
// opts.again — как повторить регистрацию после того, как комната освобождена.
const finishRef = useRef(null);
const finishAutoArrival = useCallback(async (guest, res, opts = {}) => {
  const st = res?.status;
  const silent = !!opts.silent || !!opts.quiet;
  const quiet = !!opts.quiet;
  const now = new Date().toISOString();
  const name = guest?.fullName || '';
  if (st === 'done') {
    await handleEmehmonFlag(guest.id, {
      emehmonReg: true, emehmonRegAt: now, emehmonRegAuto: true,
      emehmonRegError: deleteField(), emehmonRegErrorAt: deleteField(), emehmonNoRoomAt: deleteField(), emehmonRegNote: deleteField(), emehmonLastTry: deleteField(),
      emehmonStayStart: stayStartAfterCadastre(guest, cadRegsRef.current) || emehmonStayStartOf(guest),
      emehmonAmount: emehmonAmountFor(guest.country, guest.hostelId),
    });
    emehmonSuccess();
    if (!quiet) showNotification(t(silent ? 'emaRegisteredAuto' : 'emaRegistered').replace('{name}', name), 'success');
    return true;
  }
  if (st === 'need_login') {
    await releasePortalClaim(guest?.id);   // до портала не дошли — гость свободен для других касс
    if (!silent) showNotification(t('emaLoginContinueReg'), 'info');
    return false;
  }
  if (st === 'not_found') {
    await handleEmehmonFlag(guest.id, { emehmonRegError: REG_ERROR_TEXT, emehmonRegErrorAt: now });
    emehmonFailure('arrival', guest, res, { system: false });
    if (!isLocal(guest) && !quiet) setKppFixPrompt({ guest, notFoundText: res?.notFoundText || '' });
    if (!quiet) showNotification(t(silent ? 'emaNotInGovDb' : 'emaNotInGovDbManual').replace('{name}', name), 'warning');
    return false;
  }
  const kind = st === 'portal_error' ? classifyPortalError(res?.message) : '';
  if (st === 'no_room' || kind === 'room_full') {
    // Комнаты нет в списке портала или он сказал «переполнена». Сверяем, кто
    // у него в этой комнате: выводим выехавших, переселяем переехавших — и
    // пробуем ещё раз. Если и после этого полно — пишем гостю заметку с
    // именами: кассир видит причину в «Оформить», а не «не удалось».
    if (opts.retry !== false && opts.again && window.electronAPI?.emehmonList) {
      const rec = await reconcileRoom(guest, { quiet });
      if (rec.ok && (rec.departed > 0 || rec.moved > 0 || !rec.plan.fullAfter)) {
        const again = await opts.again();
        return finishRef.current(guest, again, { ...opts, retry: false });
      }
      if (rec.ok) {
        const note = t('emaRoomFull').replace('{name}', name).replace('{room}', rec.plan.room)
          .replace('{n}', rec.plan.occupiedAfter + rec.plan.unknown.length).replace('{cap}', rec.plan.capacity || '?')
          .replace('{who}', namesOf([...rec.plan.keep, ...rec.plan.unknown]) || '—');
        await handleEmehmonFlag(guest.id, { emehmonNoRoomAt: now, emehmonRegNote: note });
        emehmonFailure('arrival', guest, { status: 'room_full', message: note }, { system: false });
        if (!quiet) showNotification(note, 'warning');
        return false;
      }
    }
    await handleEmehmonFlag(guest.id, { emehmonNoRoomAt: now });
    emehmonFailure('arrival', guest, res?.status ? res : { status: 'no_room' });
    if (!silent) showNotification(t('emaRoomMismatch').replace('{name}', name), 'warning');
    return false;
  }
  if (st === 'portal_error' && !retryablePortalError(res?.message)) {
    if (kind === 'already_active') {
      // Портал говорит, что гость уже в нём: прошлый заезд не выведен или
      // регистрировали вручную без отметки. Сверяем по списку: нашли — ставим
      // отметку, а если комната в портале другая — переселяем.
      const list = await fetchEmehmonRegistered(guest.hostelId || 'hostel1');
      const row = (list?.rows || []).find(r => matchRowToGuest(r, [guest])?.id === guest.id);
      if (row) {
        if (roomKey(row.room) && roomKey(guest.roomNumber) && roomKey(row.room) !== roomKey(guest.roomNumber)) {
          const mv = await changeEmehmonRoom(guest, guest.roomNumber);
          if (mv?.status === 'done') { if (!quiet) showNotification(t('emaRoomMoved').replace('{name}', name).replace('{room}', guest.roomNumber), 'success'); }
          else if (!quiet) showNotification(t('emaRoomMoveFail').replace('{name}', name).replace('{status}', mv?.status || 'error'), 'warning');
        }
        await handleEmehmonFlag(guest.id, {
          emehmonReg: true, emehmonRegAt: now, emehmonRegAuto: true,
          emehmonRegError: deleteField(), emehmonRegErrorAt: deleteField(), emehmonNoRoomAt: deleteField(), emehmonRegNote: deleteField(), emehmonLastTry: deleteField(),
      emehmonStayStart: stayStartAfterCadastre(guest, cadRegsRef.current) || emehmonStayStartOf(guest),
          emehmonAmount: emehmonAmountFor(guest.country, guest.hostelId),
        });
        emehmonSuccess();
        if (!quiet) showNotification(t('emaAlreadyInPortal').replace('{name}', name), 'success');
        return true;
      }
      // В нашем списке гостя нет, а портал говорит «уже зарегистрирован» — он числится
      // в другом месте (прошлое жильё не вывело). Это вопрос к данным гостя, а не сбой
      // системы: не копим серию и не шлём тревогу (08.11.2026 — две ложные «критично»).
      if (list?.rows) {
        const note = t('emaActiveElsewhere').replace('{name}', name);
        await handleEmehmonFlag(guest.id, { emehmonRegError: note, emehmonRegErrorAt: now });
        emehmonFailure('arrival', guest, res, { system: false });
        if (!quiet) showNotification(note, 'warning');
        return false;
      }
    }
    await handleEmehmonFlag(guest.id, { emehmonRegError: 'e-mehmon: ' + String(res?.message || '').slice(0, 140), emehmonRegErrorAt: now });
    emehmonFailure('arrival', guest, res);
    if (!quiet) showNotification(t('emaPortalError').replace('{name}', name).replace('{msg}', String(res?.message || '').slice(0, 90)), 'error');
    return false;
  }
  // До портала не дошли (нет связи) или решает человек — следа не оставляем:
  // при обрыве интернета это не ошибка гостя, следующий цикл попробует снова.
  if (st === 'no_electron' || st === 'busy' || st === 'claimed' || st === 'needs_decision') return false;
  if (st === 'network') { if (!silent) showNotification(t('emaNoNetwork'), 'warning'); return false; }
  // Попытка была, а итога нет (таймаут, форма не открылась, «сохранено» не
  // подтвердилось, страны нет в списке…). Раньше такой гость не получал
  // никакой отметки: молча лежал в «Оформить» и каждые 5 минут занимал
  // попытку добора у остальных. Теперь — след на госте и пауза (kppRules).
  await handleEmehmonFlag(guest.id, { emehmonLastTry: lastTryMark(guest, st, res, now) });
  emehmonFailure('arrival', guest, res, { system: st !== 'no_citizen' });
  if (st === 'no_citizen') {
    if (!silent) { showNotification(t('emaNoCitizenOption').replace('{country}', guest.country || ''), 'warning'); if (!isLocal(guest)) setEmehmonArrivalPrompt(guest); }
    return false;
  }
  if (st === 'step2_failed') {
    if (!silent) { showNotification(t('emaForeignStep2Fail').replace('{name}', name), 'warning'); if (!isLocal(guest)) setEmehmonArrivalPrompt(guest); }
    return false;
  }
  if (!silent) showNotification(t('emaAutoRegNotDone').replace('{name}', name), 'error');
  return false;
}, [handleEmehmonFlag, reconcileRoom]); // eslint-disable-line react-hooks/exhaustive-deps
useEffect(() => { finishRef.current = finishAutoArrival; }, [finishAutoArrival]);

// Регистрация иностранца. За пределами окна мастер останавливается перед
// «Сохранить» и отдаёт список прошлых проживаний (needs_decision): если по
// нему разрыв допустим — сохраняем сами, иначе показываем окно «ситуация».
const runForeignRegistration = useCallback(async (guest, opts = {}) => {
  if (!guest?.id || !window.electronAPI?.emehmonArrivalAuto) return { status: 'no_electron' };
  if (emehmonAutoBusy.current.has(guest.id)) return { status: 'busy' };
  if (!(await claimForPortal(guest.id))) return { status: 'claimed' };
  emehmonAutoBusy.current.add(guest.id);
  const silent = !!opts.silent || !!opts.quiet;
  const quiet = !!opts.quiet;
  try {
    const today = todayIso();
    const win = getRegistrationWindow(guest.country);
    const dayNumber = guest.kppDate ? daysBetween(guest.kppDate, today) + 1 : 0;
    const gateStays = !opts.force && (!guest.kppDate || dayNumber > win);
    if (!silent) showNotification(t('emaRegistering').replace('{name}', guest.fullName), 'info');
    let res = await autoRegisterArrival(guest, { silent, gateStays, force: !!opts.force, quietFail: true });
    if (res?.status === 'need_login' || res?.status === 'network') await releasePortalClaim(guest.id);
    if (res?.status === 'needs_decision') {
      const { parsed, assessment, kppDate } = await applyProbeToGuest(guest, res);
      if (assessment?.ok) {
        // Разрыва нет (или судить не по чему) — сохраняем сами, вторым заходом.
        res = await autoRegisterArrival({ ...guest, kppDate }, { silent, gateStays: false, force: true, quietFail: true });
      } else {
        if (!quiet) setKppSituation({ guest: { ...guest, kppDate }, assessment, stays: parsed?.stays || [] });
        if (!silent) showNotification(t('emaNeedsDecision').replace('{name}', guest.fullName), 'warning');
        return res;
      }
    } else if (res?.probe && !guest.kppDate && !isLocal(guest)) {
      await applyProbeToGuest(guest, res);
    }
    await finishAutoArrival(guest, res, { silent, quiet,
      again: () => autoRegisterArrival(guest, { silent, gateStays, force: !!opts.force, quietFail: true }) });
    return res;
  } finally {
    emehmonAutoBusy.current.delete(guest.id);
  }
}, [applyProbeToGuest, finishAutoArrival, claimForPortal]); // eslint-disable-line react-hooks/exhaustive-deps

// Проверка иностранца в госбазе (без регистрации): дата КПП → карточка.
// Возвращает гостя с обновлённой датой или null, если продолжать нельзя.
const checkForeign = useCallback(async (guest, { silent = false, quiet = false, kppOnly = false } = {}) => {
  const now = new Date().toISOString();
  if (quiet) silent = true;
  if (!silent) showNotification(t('emaCheckingGov').replace('{name}', guest.fullName), 'info');
  const res = await checkPassportInGov(guest);
  const st = res?.status;
  if (st === 'need_login') { if (!silent) showNotification(t('emaLoginContinueReg'), 'info'); return { guest: null, status: st }; }
  if (st === 'not_found') {
    // Проход «только КПП» ошибку регистрации не ставит: гость может быть уже
    // зарегистрирован или в кадастре — ошибка данных там лишь пугает кассира
    if (!kppOnly) await handleEmehmonFlag(guest.id, { emehmonRegError: REG_ERROR_TEXT, emehmonRegErrorAt: now });
    if (!silent) setKppFixPrompt({ guest, notFoundText: res?.notFoundText || '' });
    else if (!quiet) showNotification(t('emaNotInGovDb').replace('{name}', guest.fullName), 'warning');
    return { guest: null, status: st };
  }
  if (st === 'no_citizen') {
    if (!silent) { showNotification(t('emaNoCitizenOption').replace('{country}', guest.country || ''), 'warning'); setEmehmonArrivalPrompt(guest); }
    return { guest: null, status: st };
  }
  if (st !== 'valid') {
    if (!silent) showNotification(t('emaGovCheckFail').replace('{name}', guest.fullName), 'warning');
    return { guest: null, status: st || 'error' };
  }
  const { kppDate } = await applyProbeToGuest(guest, res);
  if (!silent) {
    showNotification(kppDate ? t('emaKppFound').replace('{date}', fmtRu(kppDate)) : t('emaKppNotRecognized'), kppDate ? 'success' : 'warning');
  }
  return { guest: { ...guest, kppDate, kppCheckedAt: now }, status: 'valid' };
}, [applyProbeToGuest, handleEmehmonFlag]); // eslint-disable-line react-hooks/exhaustive-deps

// Иностранец при заселении / первой оплате: проверить в госбазе, взять дату
// КПП; регистрировать — после оплаты и не раньше предпоследнего дня окна.
const handleForeignArrival = useCallback(async (guest) => {
  if (!guest?.id) return;
  if (noRegistration(guest.hostelId)) return;   // шале — без регистрации
  // Уже есть регистрация (e-mehmon или кадастр) — в портал не идём
  if (!autoRegisterAllowed(guest, cadRegsRef.current)) return;
  if (!window.electronAPI?.emehmonPassportCheck) { setEmehmonArrivalPrompt(guest); return; }
  if (foreignBusy.current.has(guest.id)) return;
  foreignBusy.current.add(guest.id);
  try {
    let g = guest;
    const fresh = g.kppCheckedAt && (Date.now() - new Date(g.kppCheckedAt).getTime() < 24 * HOURS);
    if (!fresh || !g.kppDate) {
      const r = await checkForeign(g);
      if (!r.guest) return;
      g = r.guest;
    }
    if (g.emehmonReg || g.emehmonSkip) return;
    if (!(paidOf(g) > 0)) return;                       // регистрация — после оплаты, позовут снова
    if (!guestRegistrationDue(g)) {
      showNotification(t('emaAutoOnDay').replace('{name}', g.fullName).replace('{n}', autoRegisterDay(g.country)), 'info');
      return;
    }
    await runForeignRegistration(g, { silent: false });
  } finally {
    foreignBusy.current.delete(guest.id);
  }
}, [checkForeign, runForeignRegistration]); // eslint-disable-line react-hooks/exhaustive-deps

// Кнопка «Проверить в госбазе» в карточке — только проверка и дата КПП.
const handleKppRecheck = useCallback(async (guest) => {
  if (!guest?.id) return;
  if (!window.electronAPI?.emehmonPassportCheck) { showNotification(t('emaDesktopOnly'), 'info'); return; }
  if (foreignBusy.current.has(guest.id)) return;
  foreignBusy.current.add(guest.id);
  try { await checkForeign(guest); } finally { foreignBusy.current.delete(guest.id); }
}, [checkForeign]); // eslint-disable-line react-hooks/exhaustive-deps

const handleEmehmonAutoArrivalRef = useRef(null);
// Кнопка «Оформить авто» в карточке: человек нажал — правило «предпоследний
// день» не применяем, но список отелей за пределами окна всё равно проверяем.
const handleRegisterAuto = useCallback(async (guest) => {
  if (!guest?.id) return;
  if (isLocal(guest)) { await handleEmehmonAutoArrivalRef.current(guest, { manual: true }); return; }
  if (!window.electronAPI?.emehmonArrivalAuto) { showNotification(t('emaDesktopOnly'), 'info'); return; }
  let g = guest;
  if (!g.kppDate && window.electronAPI?.emehmonPassportCheck) {
    const r = await checkForeign(g);
    if (!r.guest) return;
    g = r.guest;
  }
  await runForeignRegistration(g, { silent: false });
}, [checkForeign, runForeignRegistration]); // eslint-disable-line react-hooks/exhaustive-deps
// Решение по «ситуации»: зарегистрировать всё равно / направить в миграционную
// службу / просто «понятно» (окно вернётся через несколько часов).
const handleSituationDecision = useCallback(async (guest, decision) => {
  if (!guest?.id) return;
  const now = new Date().toISOString();
  setKppSituation(null);
  if (decision === 'register') {
    await handleEmehmonFlag(guest.id, { kppSituationDecision: 'register', kppSituationAckAt: now });
    await runForeignRegistration(guest, { silent: false, force: true });
  } else if (decision === 'migration') {
    await handleEmehmonFlag(guest.id, { kppSituationDecision: 'migration', kppSituationAckAt: now, emehmonSkip: true, emehmonSkipAt: now });
    showNotification(t('kppMigrationMarked').replace('{name}', guest.fullName), 'info');
  } else {
    await handleEmehmonFlag(guest.id, { kppSituationAckAt: now });
  }
}, [handleEmehmonFlag, runForeignRegistration]); // eslint-disable-line react-hooks/exhaustive-deps

// ─── Добор «забытых»: местные и иностранцы, тихо, до 5 походов на портал ─────
// Раньше добор был приделан к успешной загрузке /listok и только по выбранному
// филиалу — при ошибке списка или на неоткрытом филиале гости просто ждали.
// Теперь: без списка тоже работает (но только по свежим заездам — чтобы не
// продублировать листок), а планировщик обходит все филиалы с учётками.
const runEmehmonCatchup = useCallback(async (hostelId, listOk, pSet, nSet) => {
  if (!window.electronAPI?.emehmonArrivalAuto) return;
  // Чужой филиал обслуживаем молча: его тосты и окна — на его кассе.
  const quiet = hostelId !== emehmonHostelIdRef.current;
  const norm = s => (s || '').replace(/\s/g, '').toUpperCase();
  const isReal = (g) => g.roomId !== 'DEBT_ONLY';
  const sameHostel = (g) => (g.hostelId || 'hostel1') === hostelId;
  // Оформлен по кадастру (даже истёкшему) — автомат не регистрирует, решает человек.
  // Кроме перевода кнопкой «В кадастр»: он кончился — регистрируем обратно.
  const inCad = (g) => cadastreBlocksAuto(g, cadastreRegs);
  const inList = (g) => pSet.has(norm(g.passport)) || nSet.has(norm(g.fullName));
  // Без списка — заезды за 5 суток (было 2): в 1-м филиале /listok не грузится
  // сутками (таймаут), и заселённые 02.12 рабочие выпали бы из очереди навсегда.
  // Дубль листка портал сам не даст («уже есть активная») — это ловит already_active.
  const recent = (g) => g.checkInDate && (Date.now() - new Date(g.checkInDate).getTime()) < 5 * 24 * HOURS;
  const candidates = (guests || []).filter(g =>
    g.status === 'active' && isReal(g) && g.country &&
    !g.emehmonReg && !g.emehmonSkip && (!g.emehmonRegError || foundStuckError(g.emehmonRegError) || retryablePortalError(g.emehmonRegError)) &&
    sameHostel(g) && paidOf(g) > 0 && !inCad(g) &&
    (listOk ? !inList(g) : (recent(g) && !g.emehmonRegAt)) &&
    shouldRetryNoRoom(g) && shouldRetryAttempt(g, Date.now(), { listOk }) &&
    !emehmonAutoBusy.current.has(g.id) && !foreignBusy.current.has(g.id) &&
    !(g.kppSituation && !g.kppSituationDecision)   // ждёт решения человека — не дёргаем портал
  );
  let trips = 0;
  let portalDown = false;            // портал просит вход / нет сети — КПП тоже не взять
  const MAX_TRIPS = 5;
  for (const g of candidates) {
    if (trips >= MAX_TRIPS) break;
    if (isLocal(g)) {
      if (!(await claimForPortal(g.id))) continue;   // регистрирует другая касса
      emehmonAutoBusy.current.add(g.id); trips++;
      try {
        const reg = await autoRegisterArrival(g, { silent: true });
        if (reg?.status === 'need_login' || reg?.status === 'network') { await releasePortalClaim(g.id); portalDown = true; break; }
        await finishAutoArrival(g, reg, { silent: true, quiet, again: () => autoRegisterArrival(g, { silent: true }) });
      } catch (_) { /* пропускаем */ } finally { emehmonAutoBusy.current.delete(g.id); }
      continue;
    }
    // Иностранец: сперва дата КПП (раз в сутки), затем регистрация в срок.
    let gg = g;
    // Подозрительная дата: «портальная» и совпадает с днём проверки — это дата
    // заезда, а не КПП (так читал первый вариант парсера). Перепроверяем сразу.
    const suspicious = g.kppSource === 'emehmon' && g.kppDate && g.kppCheckedAt &&
      String(g.kppDate).slice(0, 10) === String(g.kppCheckedAt).slice(0, 10);
    const stale = suspicious || !g.kppCheckedAt || (Date.now() - new Date(g.kppCheckedAt).getTime() > 24 * HOURS);
    if (stale || !g.kppDate) {
      if (!window.electronAPI?.emehmonPassportCheck) continue;
      foreignBusy.current.add(g.id); trips++;
      let r;
      try { r = await checkForeign(g, { silent: true, quiet }); } finally { foreignBusy.current.delete(g.id); }
      if (r.status === 'need_login') { portalDown = true; break; }
      if (!r.guest) {
        // not_found пишет ошибку данных сама; прочие неудачи — след и пауза,
        // иначе гость без даты КПП «устаревал» снова и брал попытку каждые 5 минут
        if (r.status !== 'not_found') await handleEmehmonFlag(g.id, { emehmonLastTry: lastTryMark(g, r.status, null, new Date().toISOString()) });
        continue;
      }
      gg = r.guest;
    }
    if (!guestRegistrationDue(gg)) continue;
    if (trips >= MAX_TRIPS) break;
    trips++;
    const res = await runForeignRegistration(gg, { silent: true, quiet });
    if (res?.status === 'need_login') { portalDown = true; break; }
  }
  if (portalDown) return;

  // ── Дата КПП сама, без кнопки «Проверить в госбазе» (решение владельца
  // 13.11.2026). Добор выше смотрит только оплаченных и ещё не
  // зарегистрированных — здесь все живущие иностранцы филиала: без даты —
  // сразу, в кадастре — раз в сутки (они раз в 30 дней делают въезд-выезд,
  // от новой даты считается предел кадастра). Неудачу повторяем через 6 ч.
  if (!window.electronAPI?.emehmonPassportCheck) return;
  const nowMs = Date.now();
  const kppDue = (kppPlan(guests, cadastreRegs, nowMs) || []).filter(g => sameHostel(g) &&
    !emehmonAutoBusy.current.has(g.id) && !foreignBusy.current.has(g.id));
  let kppTrips = 0;
  for (const g of kppDue) {
    if (kppTrips >= 2) break;
    foreignBusy.current.add(g.id); kppTrips++;
    let r;
    try { r = await checkForeign(g, { silent: true, quiet: true, kppOnly: true }); } finally { foreignBusy.current.delete(g.id); }
    if (r.status === 'need_login') break;
    if (!r.guest) await handleEmehmonFlag(g.id, { kppTryAt: new Date().toISOString() });
  }
}, [guests, cadastreRegs, finishAutoArrival, checkForeign, runForeignRegistration, claimForPortal]); // eslint-disable-line react-hooks/exhaustive-deps

// Фоновая синхронизация статусов регистрации: тянем /listok текущего филиала и
// авто-ставим «Зарегистрирован» совпавшим активным иностранцам. НЕ снимаем —
// поэтому ложноотрицательные (другой филиал/аккаунт) безвредны.
const runEmehmonSync = useCallback(async (manual = false, hostelOverride = null) => {
  if (!window.electronAPI?.emehmonList) {
    if (manual) showNotification(t('emaDesktopOnly'), 'info');
    return;
  }
  const hostelId = hostelOverride || emehmonHostelId;
  if (noRegistration(hostelId)) return;   // шале — e-mehmon нет
  // Занятость считаем по филиалу: сверка одного хостела не блокирует второй
  if (emehmonSyncBusy.current.has(hostelId)) return;
  emehmonSyncBusy.current.add(hostelId);
  patchEmehmon(hostelId, { syncing: true });
  if (manual) showNotification(t('emaCheckingHostel').replace('{name}', HOSTELS[hostelId]?.name || hostelId), 'info');
  try {
    const res = await fetchEmehmonRegistered(hostelId);
    if (res?.status === 'ok') {
      patchEmehmon(hostelId, { rows: res.rows || [], status: 'ok', at: Date.now() });
      const norm = s => (s || '').replace(/\s/g, '').toUpperCase();
      const pSet = new Set((res.rows || []).map(r => r.passport).filter(Boolean));
      const nSet = new Set((res.rows || []).map(r => r.name).filter(Boolean));
      // e-mehmon регистрирует всех гостей (в т.ч. граждан Узбекистана) — фильтр
      // по гражданству НЕ применяем, сопоставляем по паспорту/ФИО.
      // Долговые записи (roomId==='DEBT_ONLY') — не гости в комнате, из логики исключаем.
      const isReal = (g) => g.roomId !== 'DEBT_ONLY';
      // Список /listok принадлежит ОДНОМУ филиалу (у каждого своя сессия e-mehmon),
      // поэтому и отметки ставим только гостям этого филиала. Без этой проверки
      // список второго хостела помечал «зарегистрирован» гостей первого — и филиалы
      // путались местами при переключении.
      const sameHostel = (g) => (g.hostelId || 'hostel1') === hostelId;
      const now = new Date().toISOString();
      // Чистим устаревшую пометку «Комната не совпала с e-mehmon» — она больше не
      // выставляется (чаще всего это был ложный след от переезда со старой отметкой).
      const toClearRoomErr = (guests || []).filter(g =>
        g.status === 'active' && typeof g.emehmonRegError === 'string' &&
        g.emehmonRegError.startsWith('Комната не совпала'));
      // Все отметки сверки — одним пакетом записи (commitGuestPatches): раньше
      // каждая шла отдельно, и каждая перерисовывала всю программу на всех кассах.
      const patches = toClearRoomErr.map(g => [g.id, { emehmonRegError: deleteField(), emehmonRegErrorAt: deleteField() }]);
      const toMark = (guests || []).filter(g =>
        g.status === 'active' && isReal(g) && sameHostel(g) && !g.emehmonReg &&
        (pSet.has(norm(g.passport)) || nSet.has(norm(g.fullName))));
      // Уже помечен «зарегистрирован», есть в /listok, а ошибка данных висит с прошлой
      // попытки (09–11.11.2026: MELIXOV) — снимаем, иначе карточка пугает кассира зря.
      for (const g of (guests || [])) {
        if (g.status === 'active' && g.emehmonReg && g.emehmonRegError && sameHostel(g) &&
            ((g.passport && pSet.has(norm(g.passport))) || (g.fullName && nSet.has(norm(g.fullName))))) {
          patches.push([g.id, { emehmonRegError: deleteField(), emehmonRegErrorAt: deleteField() }]);
        }
      }
      for (const g of toMark) {
        // Есть в /listok — значит зарегистрирован: прежняя ошибка данных (и заметки) больше не про него
        patches.push([g.id, { emehmonReg: true, emehmonRegAt: now, emehmonRegAuto: true, emehmonLastTry: deleteField(),
          emehmonRegError: deleteField(), emehmonRegErrorAt: deleteField(), emehmonNoRoomAt: deleteField(), emehmonRegNote: deleteField(), emehmonStayStart: stayStartAfterCadastre(g, cadRegsRef.current) || emehmonStayStartOf(g),
          emehmonAmount: emehmonAmountFor(g.country, g.hostelId) }]);
      }
      // Сверка «зарегистрирован»: активный гость своего филиала помечен emehmonReg,
      // но его НЕТ в /listok → регистрация истекла/снята. Снимаем флаг, чтобы счётчик
      // в системе совпадал с сайтом e-mehmon, а гость попал в «Оформить».
      const toUnmark = (guests || []).filter(g =>
        g.status === 'active' && isReal(g) && g.emehmonReg && sameHostel(g) &&
        !((g.passport && pSet.has(norm(g.passport))) || (g.fullName && nSet.has(norm(g.fullName)))));
      for (const g of toUnmark) patches.push([g.id, { emehmonReg: false, emehmonRegAt: deleteField(), emehmonRegAuto: deleteField() }]);
      // Авто-подтверждение вывода: выселенный гость, зарегистрированный в e-mehmon,
      // которого в /listok уже НЕТ → выведен. Только для своего филиала (g.hostelId
      // === hostelId), чтобы чужой аккаунт не дал ложного «выведен».
      const toMarkOut = (guests || []).filter(g =>
        g.status === 'checked_out' && g.emehmonReg && !g.emehmonOut && sameHostel(g) &&
        !((g.passport && pSet.has(norm(g.passport))) || (g.fullName && nSet.has(norm(g.fullName)))));
      for (const g of toMarkOut) patches.push([g.id, { emehmonOut: true, emehmonOutAt: now, emehmonOutAuto: true }]);
      await commitGuestPatches(patches);
      // ── ЖИВЫЕ: кого автомат из портала не выводит НИКОГДА ─────────────────
      // Строка /listok — это человек, а не запись Hostella. У вернувшегося гостя
      // есть старая выехавшая запись с тем же паспортом, у продлённого — истёкшая
      // запись журнала; по ним автомат выводил из портала ЖИВОГО гостя
      // (жалоба 2026-09-14: «выселяет активных при продлении и заселении»).
      // Поэтому любая строка, совпадающая с активным гостем филиала, — неприкосновенна.
      const activeP = new Set(), activeN = new Set();
      for (const g of (guests || [])) {
        if (g.status !== 'active' || !isReal(g) || !sameHostel(g)) continue;
        if (g.passport) activeP.add(norm(g.passport));
        if (g.fullName) activeN.add(norm(g.fullName));
      }
      const isLiving = (x) => (x?.passport && activeP.has(norm(x.passport))) || (x?.fullName && activeN.has(norm(x.fullName)));

      // ── КТО ГДЕ: выехавшие, но всё ещё в /listok — выводим сами ──────────
      // Без отметки о регистрации (оформляли вручную) выселение в Hostella
      // портал не трогало — гость «жил» в e-mehmon и переполнял комнату.
      const quietHere = hostelId !== emehmonHostelIdRef.current;
      if (window.electronAPI?.emehmonDeparture) {
        const cfgDep = getConfig() || {};
        const staleInPortal = (guests || []).filter(g =>
          g.status === 'checked_out' && !g.emehmonOut && sameHostel(g) && !isLiving(g) && !hiddenIn(hostelId, g) &&
          ((g.passport && pSet.has(norm(g.passport))) || (g.fullName && nSet.has(norm(g.fullName)))) &&
          g.checkOutDate && !isStaleSince(g.checkOutDate, 30)).slice(0, 3);
        for (const g of staleInPortal) {
          const out = await departEmehmonBackground(g, departureExtras(g, { rate: emehmonAmountFor(g.country, g.hostelId), payType: cfgDep.emehmonPayType }));
          await handleDepartOutcome(out, [g], { quiet: quietHere });
          if (out?.status === 'need_login') break;
        }
      }
      // Перевод в кадастр начался (сегодня или раньше), а гость ещё в /listok —
      // выводим. Так срабатывает и перевод «с завтрашнего дня», и повтор, если
      // при нажатии кнопки портал был недоступен.
      if (window.electronAPI?.emehmonDeparture) {
        const cadOut = (guests || []).filter(g =>
          g.status === 'active' && isReal(g) && sameHostel(g) && !hiddenIn(hostelId, g) &&
          cadastreTransferDue(g, cadRegsRef.current) &&
          ((g.passport && pSet.has(norm(g.passport))) || (g.fullName && nSet.has(norm(g.fullName))))).slice(0, 3);
        for (const g of cadOut) {
          const out = await departForCadastre(g, { quiet: quietHere });
          if (out?.status === 'need_login') break;
        }
      }
      // Кадастр кончился и 18 часов не продлён — завершаем запись сами
      // (решение владельца 13.11.2026). Живущего гостя следом регистрирует
      // добор: cadastreBlocksAuto его уже не держит. Расход не трогаем — он
      // учитывается по месяцам, как у снятых вручную.
      {
        const finish = (cadRegsRef.current || []).filter(r =>
          (r.hostelId || 'hostel1') === hostelId && cadastreAutoFinishDue(r)).slice(0, 10);
        for (const r of finish) {
          try {
            await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'cadastreRegistrations', r.id), {
              status: 'removed', removedAt: now, removedBy: 'auto_cadastre_end',
            });
            if (!quietHere) showNotification(t('cadAutoFinished').replace('{name}', r.guestName || ''), 'info');
          } catch (_) { /* следующая сверка повторит */ }
        }
        // Гость выехал — регистрация кадастра завершается сама, с отметкой
        // «гость выехал»; напоминаний о ней больше нет (13.11.2026)
        const left = (guests || []).length
          ? (cadRegsRef.current || []).filter(r => (r.hostelId || 'hostel1') === hostelId && cadastreGuestLeft(r, guests)).slice(0, 10)
          : [];
        for (const r of left) {
          try {
            await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'cadastreRegistrations', r.id), {
              status: 'removed', removedAt: now, removedBy: 'auto_guest_left', guestLeft: true,
            });
          } catch (_) { /* следующая сверка повторит */ }
        }
      }
      // Переехал внутри Hostella, а в портале остался в старой комнате — переселяем
      // в портале (не выводим и не регистрируем заново). Не чаще раза в 6 часов на гостя.
      if (window.electronAPI?.emehmonRoomChange) {
        const scoped = (guests || []).filter(g => g.status === 'active' && isReal(g) && sameHostel(g));
        let moves = 0;
        for (const row of (res.rows || [])) {
          if (moves >= 2) break;
          const g = matchRowToGuest(row, scoped);
          if (!g || !roomKey(row.room) || !roomKey(g.roomNumber) || roomKey(row.room) === roomKey(g.roomNumber)) continue;
          const last = roomTriedRef.current.get(g.id) || 0;
          if (Date.now() - last < 6 * HOURS) continue;
          roomTriedRef.current.set(g.id, Date.now());
          moves++;
          const out = await changeEmehmonRoom(g, g.roomNumber);
          if (out?.status === 'done') {
            await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id), { ...changeStamp(), emehmonRoom: String(g.roomNumber), emehmonRoomAt: now, emehmonRoomChangeError: deleteField() }).catch(() => {});
            if (!quietHere) showNotification(t('emaRoomMoved').replace('{name}', g.fullName).replace('{room}', g.roomNumber), 'success');
          } else {
            await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id), { ...changeStamp(), emehmonRoomChangeError: { status: out?.status || 'error', message: String(out?.message || '').slice(0, 200), at: now, probe: out?.probe || null } }).catch(() => {});
            if (!quietHere) showNotification(t('emaRoomMoveFail').replace('{name}', g.fullName).replace('{status}', out?.status || 'error'), 'warning');
            if (out?.status === 'need_login') break;
          }
        }
      }
      // ── АВТО-ВЫВОД ПО ИСТЕЧЕНИИ СРОКА ────────────────────────────────────
      // Регистрации (журнал), у которых срок вышел, а статус ещё active:
      //  • есть в /listok → выселяем в фоне одной операцией → помечаем removed;
      //  • нет в /listok → уже выведен → просто помечаем removed.
      // Срок журнала вышел, а гость всё ещё живёт (продлили проживание, журнал
      // не тронули) — это не повод выводить его из портала: запись оставляем
      // как есть, решает человек на экране регистраций.
      const expiredActive = (registrations || []).filter(r =>
        r.status === 'active' && r.hostelId === hostelId && r.endDate &&
        new Date(r.endDate + 'T23:59:59').getTime() < Date.now() && !isLiving(r) && !hiddenIn(hostelId, r));
      if (expiredActive.length > 0) {
        const inListok = expiredActive.filter(r =>
          (r.passport && pSet.has(norm(r.passport))) || (r.fullName && nSet.has(norm(r.fullName))));
        const absent = expiredActive.filter(r => !inListok.includes(r));
        const markRemoved = async (r, by) => {
          try {
            await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'registrations', r.id),
              { status: 'removed', removedAt: new Date().toISOString(), removedBy: by });
          } catch (_) { /* пропускаем */ }
        };
        for (const r of absent) await markRemoved(r, 'auto_expiry_absent');
        if (inListok.length > 0 && window.electronAPI?.emehmonDeparture) {
          // Массовой модалки больше нет: выводим по одному, как и гостей, —
          // у каждого свой итог и свой лист убытия (utils/emehmonDeparture.js).
          const cfg = getConfig() || {};
          let departed = 0;
          let needLogin = false;
          for (const r of inListok) {
            const dep = await departEmehmonBackground(
              { id: r.id, fullName: r.fullName, passport: r.passport, hostelId, country: r.country },
              departureExtras(r, { rate: emehmonAmountFor(r.country, r.hostelId || hostelId), payType: cfg.emehmonPayType }));
            if (dep?.status === 'done' || dep?.status === 'submitted') { await markRemoved(r, 'auto_expiry'); departed++; }
            if (dep?.status === 'need_login') { needLogin = true; break; }
          }
          if (departed > 0) showNotification(t('emaExpiredAutoDeparted').replace('{n}', departed), 'success');
          else if (manual && !needLogin) showNotification(t('emaExpiredAutoDepartFail'), 'warning');
        }
      }

      // ── АВТО-ДОБОР «ЗАБЫТЫХ» (местные и иностранцы) — см. runEmehmonCatchup ──
      await runEmehmonCatchup(hostelId, true, pSet, nSet);
      if (manual) showNotification(t('emaSyncResult').replace('{marked}', toMark.length).replace('{out}', toMarkOut.length), 'success');
    } else if (res?.status === 'need_login') {
      patchEmehmon(hostelId, { status: 'need_login', at: Date.now() });
      // Вход слетел — регистрация стоит, а кассир об этом не знал: говорим раз в час
      if (!manual && hostelId === emehmonHostelIdRef.current && Date.now() - loginLostAtRef.current > 60 * 60 * 1000) {
        loginLostAtRef.current = Date.now();
        showNotification(t('emaLoginLost'), 'warning');
      }
      if (manual) showNotification(t('emaLoginRepeat'), 'info');
    } else {
      patchEmehmon(hostelId, { status: 'error', at: Date.now() });
      emehmonFailure('list', null, res, { hostelId });
      if (manual) showNotification(t('emaListFail'), 'error');
      // Список не пришёл, но сам портал жив (не need_login): добор по свежим
      // заездам всё равно делаем — иначе одна ошибка списка стопорила регистрацию.
      await runEmehmonCatchup(hostelId, false, new Set(), new Set());
    }
  } finally {
    emehmonSyncBusy.current.delete(hostelId);
    patchEmehmon(hostelId, { syncing: false });
  }
}, [guests, registrations, cadastreRegs, currentUser, selectedHostelFilter, emehmonHostelId, patchEmehmon, runEmehmonCatchup]); // eslint-disable-line react-hooks/exhaustive-deps

// Стабильный планировщик: старт через 8с после входа + каждые 5 минут.
// Сначала текущий филиал, затем остальные с учётками портала — иначе «забытые»
// гости неоткрытого филиала ждали, пока кто-нибудь его выберет.
const emehmonSyncRef = useRef(runEmehmonSync);
useEffect(() => { emehmonSyncRef.current = runEmehmonSync; }, [runEmehmonSync]);
const emehmonHostelIdRef = useRef(emehmonHostelId);
useEffect(() => { emehmonHostelIdRef.current = emehmonHostelId; }, [emehmonHostelId]);
const emehmonAccountsRef = useRef({ at: 0, status: null });
const otherSweepAtRef = useRef(0);
const loginLostAtRef = useRef(0);
// Долг по турсбору и депозит — раз в сутки по открытому филиалу; неудача ждёт час
const accountTryRef = useRef({});
const checkAccount = async (hostelId) => {
  if (noRegistration(hostelId) || !accountStale(readAccount(hostelId))) return;
  if (Date.now() - (accountTryRef.current[hostelId] || 0) < 60 * 60 * 1000) return;
  accountTryRef.current[hostelId] = Date.now();
  const r = await refreshAccount(hostelId);
  if (r.status !== 'ok') return;
  const sum = (n) => Math.round(n).toLocaleString('ru-RU');
  const text = accountAlerts(r.acc, todayIso()).map(k =>
    k === 'overdue' ? t('emaAccOverdue').replace('{sum}', sum(r.acc.current))
    : k === 'due' ? t('emaAccDue').replace('{sum}', sum(r.acc.expected)).replace('{date}', fmtRu(r.acc.dueDate))
    : t('emaAccDeposit').replace('{sum}', sum(r.acc.deposit))).join(' ');
  if (text) showNotification(`e-mehmon, ${HOSTELS[hostelId]?.name || hostelId}: ${text}`, 'warning');
};
const checkAccountRef = useRef(checkAccount);
useEffect(() => { checkAccountRef.current = checkAccount; });
useEffect(() => {
  if (!window.electronAPI?.emehmonList || !currentUser) return;
  let cancelled = false;
  const run = async () => {
    // Кассир в окне заселения или карточке — портал не трогаем: скрытые окна
    // грузят машину, и ввод начинает запинаться. Догоним следующим тиком.
    if (uiBusyRef?.current) return;
    const cur = emehmonHostelIdRef.current;
    await emehmonSyncRef.current(false, cur);
    if (cancelled || uiBusyRef?.current) return;
    await checkAccountRef.current(cur);
    if (cancelled || uiBusyRef?.current) return;
    if (Date.now() - otherSweepAtRef.current < OTHER_HOSTEL_SWEEP_MS) return;
    // Учётки перечитываем раз в час — это один документ настроек.
    if (Date.now() - emehmonAccountsRef.current.at > 60 * 60 * 1000) {
      emehmonAccountsRef.current = { at: Date.now(), status: await getEmehmonStatus() };
    }
    const st = emehmonAccountsRef.current.status || {};
    otherSweepAtRef.current = Date.now();
    for (const hid of Object.keys(st)) {
      if (cancelled || uiBusyRef?.current) return;
      if (st[hid] && hid !== cur) await emehmonSyncRef.current(false, hid);
    }
  };
  const t = setTimeout(run, 8000);
  const iv = setInterval(run, 5 * 60 * 1000);
  return () => { cancelled = true; clearTimeout(t); clearInterval(iv); };
}, [currentUser]);

// Переключили филиал → подтягиваем список ЭТОГО филиала. Чужой слот не трогаем:
// у каждого хостела свой снимок и своя занятость, поэтому переключение во время
// сверки первого не мешает обновить второй.
const FRESH_SNAPSHOT_MS = 2 * 60 * 1000;
useEffect(() => {
  if (!window.electronAPI?.emehmonList || !currentUser) return;
  const slot = emehmonByHostel[emehmonHostelId];
  if (slot?.syncing) return;                                   // уже обновляется
  if (slot?.status === 'ok' && Date.now() - (slot.at || 0) < FRESH_SNAPSHOT_MS) return; // свежий
  const t = setTimeout(() => emehmonSyncRef.current(false, emehmonHostelId), 400);
  return () => clearTimeout(t);
}, [currentUser, emehmonHostelId]); // eslint-disable-line react-hooks/exhaustive-deps

// ─── Пересчёт стоимости услуг в e-mehmon ────────────────────────────────
// Портал ждёт сумму за фактическое проживание: 10 суток по 30 000 = 300 000.
// Раз в сутки (и по кнопке) пересчитываем её всем, кто ЖИВЁТ сейчас, и
// отправляем изменившиеся суммы в портал. Выехавших не трогаем: у них сумма
// зафиксирована при выписке.
const emehmonRecalcBusy = useRef(new Set());
const runEmehmonRecalc = useCallback(async (manual = false, hostelOverride = null) => {
  if (!window.electronAPI?.emehmonRecalc) {
    if (manual) showNotification(t('emaDesktopOnly'), 'info');
    return;
  }
  const hostelId = hostelOverride || emehmonHostelId;
  if (noRegistration(hostelId)) return;
  if (emehmonRecalcBusy.current.has(hostelId)) return;
  emehmonRecalcBusy.current.add(hostelId);
  try {
    const now = Date.now();
    const living = (guests || []).filter(g =>
      g.status === 'active' && g.roomId !== 'DEBT_ONLY' &&
      (g.hostelId || 'hostel1') === hostelId && g.emehmonReg && g.passport);

    const items = living.map(g => ({
      passport: g.passport,
      name: g.fullName,
      amount: emehmonAmountForStay(g, emehmonAmountFor(g.country, g.hostelId), now),
    })).filter(x => x.amount > 0);

    if (!items.length) {
      if (manual) showNotification(t('emaNoOneToRecalc'), 'info');
      return;
    }
    if (manual) showNotification(t('emaRecalcing').replace('{n}', items.length), 'info');

    const res = await recalcEmehmonAmounts(items, hostelId);
    if (res?.status === 'done') {
      localStorage.setItem(`emehmonRecalc_${hostelId}`, getLocalDateString(new Date()));
      // Запоминаем отправленные суммы — по ним видно, что стоит в портале
      // Одним пакетом: десятки отдельных записей — десятки перерисовок на всех кассах
      const at = new Date().toISOString();
      await commitGuestPatches(living
        .map(g => [g, emehmonAmountForStay(g, emehmonAmountFor(g.country, g.hostelId), now)])
        .filter(([g, amount]) => amount > 0 && g.emehmonAmount !== amount)
        .map(([g, amount]) => [g.id, { emehmonAmount: amount, emehmonAmountAt: at }]));
      if (manual || res.updated > 0) {
        showNotification(
          res.updated > 0
            ? t('emaAmountsUpdated').replace('{n}', res.updated)
            : t('emaAmountsAlreadyOk'),
          'success');
      }
      if (res.failed > 0) showNotification(t('emaAmountsPartFail').replace('{n}', res.failed), 'warning');
    } else if (res?.status === 'need_login' && manual) {
      showNotification(t('emaLoginRecalc'), 'info');
    } else if (res?.status !== 'need_login') {
      emehmonFailure('recalc', null, res, { hostelId });
      if (manual) showNotification(t('emaRecalcFail') + (res?.message || res?.status || t('error')), 'error');
    }
  } finally {
    emehmonRecalcBusy.current.delete(hostelId);
  }
}, [guests, emehmonHostelId]); // eslint-disable-line react-hooks/exhaustive-deps

// Раз в сутки после 9:00 (смена суток в отчётах) — тихо, по текущему филиалу
const emehmonRecalcRef = useRef(runEmehmonRecalc);
useEffect(() => { emehmonRecalcRef.current = runEmehmonRecalc; }, [runEmehmonRecalc]);
useEffect(() => {
  if (!window.electronAPI?.emehmonRecalc || !currentUser || !isDataReady) return;
  const tick = () => {
    const hid = emehmonHostelIdRef.current;
    if (new Date().getHours() < 9) return;                       // ждём начала суток
    if (localStorage.getItem(`emehmonRecalc_${hid}`) === getLocalDateString(new Date())) return;
    emehmonRecalcRef.current(false, hid);
  };
  const first = setTimeout(tick, 60 * 1000);        // через минуту после запуска
  const iv = setInterval(tick, 30 * 60 * 1000);     // и раз в полчаса проверяем дату
  return () => { clearTimeout(first); clearInterval(iv); };
}, [currentUser, isDataReady]);

// Полная авто-регистрация прибытия (граждане Узбекистана), громко — при
// заселении/оплате и по кнопке. Итог разбирает общий finishAutoArrival.
const handleEmehmonAutoArrival = useCallback(async (guest, opts = {}) => {
  if (!guest || !window.electronAPI?.emehmonArrivalAuto) return;
  if (noRegistration(guest.hostelId)) return;
  // Автомат (заселение, оплата) не регистрирует уже зарегистрированного,
  // оформленного по кадастру и «направленного в миграционную службу».
  // Проверка здесь, а не у каждого вызова. Кнопка в карточке — manual.
  if (!opts.manual && !autoRegisterAllowed(guest, cadRegsRef.current)) return;
  if (guest.id && emehmonAutoBusy.current.has(guest.id)) return; // уже регистрируется
  if (guest.id && !(await claimForPortal(guest.id))) return;    // регистрирует другая касса
  if (guest.id) emehmonAutoBusy.current.add(guest.id);
  showNotification(t('emaRegistering').replace('{name}', guest.fullName), 'info');
  let res;
  try { res = await autoRegisterArrival(guest); } finally { if (guest.id) emehmonAutoBusy.current.delete(guest.id); }
  await finishAutoArrival(guest, res, { silent: false, again: () => autoRegisterArrival(guest) });
}, [finishAutoArrival, claimForPortal]); // eslint-disable-line react-hooks/exhaustive-deps
useEffect(() => { handleEmehmonAutoArrivalRef.current = handleEmehmonAutoArrival; }, [handleEmehmonAutoArrival]);

// Успешная регистрация прибытия в e-mehmon → авто-галочка «Зарегистрирован».
const guestsRef = useRef(guests);
useEffect(() => { guestsRef.current = guests; }, [guests]);
const emehmonRegHooked = useRef(false);
useEffect(() => {
  if (emehmonRegHooked.current || !window.electronAPI?.onEmehmonRegistered) return;
  emehmonRegHooked.current = true;
  window.electronAPI.onEmehmonRegistered((data) => {
    const norm = s => (s || '').replace(/\s/g, '').toUpperCase();
    let id = data?.guestId;
    if (!id && data?.passport) {
      const g = (guestsRef.current || []).find(x =>
        x.passport && norm(x.passport) === norm(data.passport) && x.status === 'active');
      id = g?.id;
    }
    if (id) {
      const regGuest = (guestsRef.current || []).find(x => x.id === id);
      handleEmehmonFlag(id, { emehmonReg: true, emehmonRegAt: new Date().toISOString(), emehmonRegAuto: true,
        emehmonRegError: deleteField(), emehmonRegErrorAt: deleteField(), emehmonNoRoomAt: deleteField(), emehmonRegNote: deleteField(),
        emehmonAmount: emehmonAmountFor(regGuest?.country, regGuest?.hostelId) });
      showNotification(t('emaGuestRegistered'), 'success');
    }
  });
}, [handleEmehmonFlag]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    // состояние для разметки
    emehmonReminder, setEmehmonReminder,
    emehmonChecking,
    emehmonArrivalPrompt, setEmehmonArrivalPrompt,
    emehmonDepartingIds,
    // КПП иностранца: окна «исправьте данные» и «ситуация» + действия
    kppFixPrompt, setKppFixPrompt,
    kppSituation, setKppSituation,
    handleForeignArrival, handleKppRecheck, handleRegisterAuto, handleSituationDecision,
    handleFetchSheet,
    // снимок портала по текущему филиалу
    emehmonHostelId, emehmonList, emehmonSnapshot, emehmonSyncing, emehmonIgnore,
    // действия
    handleEmehmonFlag, handleEmehmonDepart,
    handleEmehmonDone, handleEmehmonAutoArrival,
    handleDepartOutcome, runEmehmonSync, runEmehmonRecalc, departForCadastre,
  };
}
