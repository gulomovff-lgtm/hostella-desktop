import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Plus, X, Check, Users, Shuffle, FileText, ArrowLeftRight } from 'lucide-react';
import { doc } from 'firebase/firestore';
// Записи — без ожидания сервера (см. utils/fsWrite.js): окно не висит, пока сеть думает
import { setDoc, updateDoc, deleteDoc } from '../../utils/fsWrite';
import { db, PUBLIC_DATA_PATH } from '../../firebase';
import { sumCharges } from '../../utils/contractFinancials';
import { isContractWorker, workerDays, workerCharge, rateHistoryWithChange } from '../../utils/contractWorkers';
import { logAction } from '../../utils/auditLog';
import { changeStamp } from '../../utils/collectionStore';

import TRANSLATIONS from '../../constants/translations';
import { HOSTEL_INFO, hostelName } from '../../constants/hostels';
import { COLLECTION, INP, LBL, OVERLAY_STYLE, fmt, getStayNights, pluralGroups, computeEntry } from './ManualStay/shared';
import PaymentModal from './ManualStay/PaymentModal';
import GroupCard from './ManualStay/GroupCard';
import PeriodEditModal from './ManualStay/PeriodEditModal';
import OverallReportModal from './ManualStay/OverallReportModal';
import BrigadeReportModal from './ManualStay/BrigadeReportModal';
import { stableView } from '../UI/stableView';

const ruCollator = new Intl.Collator('ru');
const NO_GUESTS = [];
// Сколько ждём снимок базы после записи периодов, прежде чем поверить базе
const ENTRY_OVERLAY_MS = 15000;
// Номер версии документа договора: неизменённый договор сохраняет объект (utils/liveList),
// поэтому карточке не нужно каждый раз сравнивать его содержимое целиком.
const groupVersions = new WeakMap();
let groupVersionSeq = 0;
const groupVersion = (g) => {
    if (!groupVersions.has(g)) groupVersions.set(g, ++groupVersionSeq);
    return groupVersions.get(g);
};

const ManualStayView = ({ guests = [], groups = [], onNeedHistory, rooms = [], currentUser, payments = [], hostelFilter = 'all', lang = 'ru', focusContractId = null, onFocusDone, onCheckOutWorkers, onOpenGuest, onMoveWorker }) => {
    const t = k => TRANSLATIONS[lang]?.[k] || k;
    const [creating, setCreating] = useState(false);
    const [newGroupName, setNewGroupName] = useState('');
    const [justCreatedId, setJustCreatedId] = useState(null); // новой группе сразу открыть выбор участников
    const [payingGroup, setPayingGroup] = useState(null);
    const [reportGroup, setReportGroup] = useState(null);
    const [editEntryModal, setEditEntryModal] = useState(null); // { groupId, entryId } — попап редактирования периода
    const [transferModal, setTransferModal] = useState(null); // { group, targetId, amount, toArchive } — перенос сальдо
    const [mergeMode, setMergeMode] = useState(false);
    const [selectedGroupIds, setSelectedGroupIds] = useState(new Set());
    const [payingMergedGroups, setPayingMergedGroups] = useState(null);
    const [groupFilter, setGroupFilter] = useState('active'); // active | closed | all
    const [reportOpen, setReportOpen] = useState(false);
    const [confirmComplete, setConfirmComplete] = useState(null); // группа для подтверждения завершения
    const [pickerIds, setPickerIds] = useState(() => new Set()); // карточки с открытым выбором участников

    const isAdmin = currentUser?.role === 'admin' || currentUser?.role === 'super';

    // Пришли из карточки рабочего: договор открыт на разделе «Рабочие»,
    // через пару секунд фокус снимается (иначе повторный переход не сработает)
    useEffect(() => {
        if (!focusContractId) return undefined;
        const g = groups.find(x => x.id === focusContractId);
        if (g && (g.closed || g.completed)) setGroupFilter('all');
        const tm = setTimeout(() => onFocusDone?.(), 2500);
        return () => clearTimeout(tm);
    }, [focusContractId]); // eslint-disable-line react-hooks/exhaustive-deps

    // Договоры приходят из общей подписки App (useAppData): своя вторая подписка
    // на ту же коллекцию пересобирала все договоры на каждую запись.
    const hostelIdOfUser = currentUser?.hostelId || '';
    const contractGroups = useMemo(() => groups
        .filter(g => isAdmin || !g.hostelId || g.hostelId === hostelIdOfUser)
        .sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0)),
    [groups, isAdmin, hostelIdOfUser]);

    // Периоды договора пишутся в базу целым списком. Снимок приходит с задержкой
    // (на слабой кассе заметной), а новая запись, собранная из старого снимка,
    // затирала предыдущую: добавил специальность и сразу отметил комнату — одно
    // пропало. Поэтому последний записанный список держим здесь: по нему собираются
    // следующие записи и сразу рисуется окно периода. Снимок догнал — запись убираем;
    // не догнал за ENTRY_OVERLAY_MS (сервер отказал) — верим базе.
    const [entryOverlay, setEntryOverlay] = useState({});
    const overlayRef = useRef(entryOverlay);
    const setOverlay = (next) => { overlayRef.current = next; setEntryOverlay(next); };
    const entriesOf = (group) => overlayRef.current[group.id] || group.manualEntries || [];
    const writeEntries = (groupId, manualEntries) => {
        setOverlay({ ...overlayRef.current, [groupId]: manualEntries });
        setTimeout(() => {
            if (overlayRef.current[groupId] !== manualEntries) return;
            const { [groupId]: _gone, ...rest } = overlayRef.current;
            setOverlay(rest);
        }, ENTRY_OVERLAY_MS);
        return updateDoc(doc(db, ...COLLECTION, groupId), { manualEntries });
    };
    useEffect(() => {
        const ids = Object.keys(overlayRef.current);
        if (!ids.length) return;
        const next = { ...overlayRef.current };
        for (const id of ids) {
            const g = contractGroups.find(x => x.id === id);
            if (!g || JSON.stringify(g.manualEntries || []) === JSON.stringify(next[id])) delete next[id];
        }
        if (Object.keys(next).length !== ids.length) setOverlay(next);
    }, [contractGroups]); // eslint-disable-line react-hooks/exhaustive-deps

    // Архив считается по старым оплатам и проживаниям: их подгружаем, только когда открыт
    useEffect(() => { if (groupFilter !== 'active') onNeedHistory?.(); }, [groupFilter]); // eslint-disable-line react-hooks/exhaustive-deps

    const createGroup = async () => {
        const name = newGroupName.trim();
        if (!name) return;
        const id = `contract-${Date.now()}`;
        const newHostel = (effectiveHostel && effectiveHostel !== 'all')
            ? effectiveHostel
            : (currentUser?.hostelId && currentUser.hostelId !== 'all' ? currentUser.hostelId : 'hostel1');
        await setDoc(doc(db, ...COLLECTION, id), {
            name, memberKeys: [], contractRate: '', amountPaid: 0,
            manualEntries: [], createdAt: Date.now(),
            hostelId: newHostel,
        });
        setNewGroupName('');
        setCreating(false);
        setJustCreatedId(id);
    };

    const renameGroup = async (groupId, name) => {
        if (!name) return;
        await updateDoc(doc(db, ...COLLECTION, groupId), { name });
    };

    const deleteGroup = async (groupId) => {
        // debt есть только в рассчитанных группах (в сырых данных базы его нет)
        const g = detailedGroups.find(x => x.id === groupId);
        // Запрет удаления договора с непогашенным сальдо: иначе перенос долга на
        // «пустышку» + её удаление стирали бы долг мимо кассы и аудита.
        if (g && Math.abs(g.debt || 0) > 0) {
            window.alert(t('msDeleteContractDebtAlert').replace('{amount}', Math.abs(g.debt).toLocaleString()));
            return;
        }
        if (!window.confirm(t('msDeleteGroupConfirm'))) return;
        await deleteDoc(doc(db, ...COLLECTION, groupId));
        logAction(currentUser, 'contract_delete', { contractId: groupId, contractName: g?.name || '' });
    };

    const updateGroup = async (groupId, patch) => {
        if (patch && Object.prototype.hasOwnProperty.call(patch, 'contractRate')) {
            const g = contractGroups.find(x => x.id === groupId);
            if (g) patch = { ...patch, rateHistory: rateHistoryWithChange(g, patch.contractRate) };
        }
        await updateDoc(doc(db, ...COLLECTION, groupId), patch);
    };

    // Закрытие/возобновление договора — остаётся в истории, не удаляется
    // Завершить договор: становится неактивным (нельзя оплатить), но остаётся в отчёте.
    const markGroupCompleted = async (groupId) => {
        await updateDoc(doc(db, ...COLLECTION, groupId), { completed: true, completedAt: Date.now() });
    };

    const toggleGroupClosed = async (groupId, closed) => {
        await updateDoc(doc(db, ...COLLECTION, groupId), closed
            ? { closed: true, closedAt: Date.now() }
            : { closed: false, closedAt: null });
    };

    const toggleMember = async (groupId, memberKey) => {
        const group = contractGroups.find(g => g.id === groupId);
        if (!group) return;
        const keys = new Set(group.memberKeys || []);
        if (keys.has(memberKey)) keys.delete(memberKey); else keys.add(memberKey);
        await updateDoc(doc(db, ...COLLECTION, groupId), { memberKeys: [...keys] });
    };

    // Создание периода (кнопка «Добавить период» или день в мини-календаре). Сразу открываем на редактирование.
    const addEntryDates = async (groupId, checkIn, checkOut) => {
        const group = contractGroups.find(g => g.id === groupId);
        if (!group) return;
        const id = `e-${Date.now()}`;
        const entry = { id, checkIn, checkOut, roomIds: [], people: '' };
        writeEntries(groupId, [...entriesOf(group), entry]);
        setEditEntryModal({ groupId, entryId: id }); // окно — сразу, не дожидаясь снимка базы
    };

    const updateEntry = async (groupId, entryId, patch) => {
        const group = contractGroups.find(g => g.id === groupId);
        if (!group) return;
        await writeEntries(groupId, entriesOf(group).map(e => e.id === entryId ? { ...e, ...patch } : e));
    };

    const removeEntry = async (groupId, entryId) => {
        const group = contractGroups.find(g => g.id === groupId);
        if (!group) return;
        const entry = entriesOf(group).find(e => e.id === entryId);
        if (!entry) return;
        // Подтверждение: период влияет на начисление (чел-ночи × ставка)
        const fmtD = (iso) => { if (!iso) return '?'; const [, m, d] = iso.split('-'); return `${parseInt(d)}.${m}`; };
        const period = entry.checkIn && entry.checkOut
            ? `${fmtD(entry.checkIn)} → ${fmtD(entry.checkOut)}`
            : (entry.nights > 0 ? `${entry.nights} ${t('nightsMany')}` : t('msNoDates'));
        const people = (entry.workerGroups || []).reduce((s, wg) => s + (wg.specialty ? (parseInt(wg.count) || 0) : 0), 0)
            || parseInt(entry.people, 10) || 0;
        const peopleStr = people > 0 ? t('msPeopleParen').replace('{n}', people) : '';
        if (!window.confirm(t('msDeletePeriodConfirm').replace('{period}', period).replace('{people}', peopleStr))) return false;
        await writeEntries(groupId, entriesOf(group).filter(e => e.id !== entryId));
    };

    // ── Доп. расходы договора: произвольные позиции (название + цена) ──
    // Прибавляются к «Начислено» и попадают в долг/отчёты.
    const addExtraCharge = async (groupId, name, amount) => {
        const group = contractGroups.find(g => g.id === groupId);
        const amt = parseInt(amount, 10) || 0;
        // Только положительные позиции. Отрицательная сумма раньше молча уменьшала
        // «Начислено» и обнуляла долг мимо админского списания (addWriteOff) и без
        // аудита — снижения долга обязаны идти через списание, а не сюда.
        if (!group || !name.trim() || amt <= 0) return;
        const charge = { id: `x-${Date.now()}`, name: name.trim(), amount: amt, date: new Date().toISOString().slice(0, 10) };
        await updateDoc(doc(db, ...COLLECTION, groupId), { extraCharges: [...(group.extraCharges || []), charge] });
    };
    const removeExtraCharge = async (groupId, chargeId) => {
        const group = contractGroups.find(g => g.id === groupId);
        if (!group) return;
        const charge = (group.extraCharges || []).find(c => c.id === chargeId);
        if (!charge) return;
        const amtStr = `${Math.abs(parseInt(charge.amount, 10) || 0).toLocaleString()} ${t('sum')}`;
        // Позиция переноса: удалять можно только ПАРОЙ — иначе сальдо «повисает».
        const linkedId = charge.transferTo || charge.transferFrom;
        if (linkedId) {
            const partner = contractGroups.find(g => g.id === linkedId);
            const dir = charge.transferTo
                ? t('msTransferDirTo').replace('{name}', partner?.name || '?')
                : t('msTransferDirFrom').replace('{name}', partner?.name || '?');
            if (!window.confirm(t('msCancelTransferConfirm').replace('{dir}', dir).replace('{amt}', amtStr))) return;
            await updateDoc(doc(db, ...COLLECTION, groupId), { extraCharges: (group.extraCharges || []).filter(c => c.id !== chargeId) });
            if (partner) {
                // Парную позицию ищем по pairId (новые переносы) или по связке id+сумма (старые)
                const pair = (partner.extraCharges || []).find(c =>
                    (charge.pairId && c.pairId === charge.pairId) ||
                    ((c.transferFrom === groupId || c.transferTo === groupId) &&
                     Math.abs(parseInt(c.amount, 10) || 0) === Math.abs(parseInt(charge.amount, 10) || 0)));
                if (pair) {
                    await updateDoc(doc(db, ...COLLECTION, partner.id),
                        { extraCharges: (partner.extraCharges || []).filter(c => c.id !== pair.id) });
                }
            }
            return;
        }
        // Обычный доп. расход — просим подтверждение (раньше удалялся мгновенно)
        if (!window.confirm(t('msDeleteChargeConfirm').replace('{name}', charge.name).replace('{amt}', amtStr))) return;
        await updateDoc(doc(db, ...COLLECTION, groupId), { extraCharges: (group.extraCharges || []).filter(c => c.id !== chargeId) });
    };

    // ── Списание долга (только админ) ──────────────────────────────────────
    // Уменьшает начисленную сумму договора, НЕ создавая платёжную запись:
    // деньги не проходят через кассу, смена и кассовые отчёты не меняются.
    // Хранится в extraCharges с флагом writeOff, поэтому из всех отчётов
    // (бригадный, общий, попапы аренды) позиция исключена — видит только админ
    // в карточке договора. Событие пишется в журнал действий.
    const addWriteOff = async (groupId, reason, amount) => {
        if (!isAdmin) return;
        const group = contractGroups.find(g => g.id === groupId);
        const amt = Math.abs(parseInt(amount, 10) || 0);
        if (!group || amt <= 0) return;
        const charge = {
            id: `w-${Date.now()}`,
            name: reason.trim() || t('msWriteOffNoun'),
            amount: -amt,                     // отрицательная — уменьшает «Начислено»
            date: new Date().toISOString().slice(0, 10),
            writeOff: true,
            by: currentUser?.name || currentUser?.login || '',
        };
        await updateDoc(doc(db, ...COLLECTION, groupId), { extraCharges: [...(group.extraCharges || []), charge] });
        logAction(currentUser, 'contract_writeoff', {
            contractId: groupId, contractName: group.name, amount: amt, reason: charge.name,
        });
    };
    const removeWriteOff = async (groupId, chargeId) => {
        if (!isAdmin) return;
        const group = contractGroups.find(g => g.id === groupId);
        const charge = (group?.extraCharges || []).find(c => c.id === chargeId);
        if (!charge) return;
        const amt = Math.abs(parseInt(charge.amount, 10) || 0);
        if (!window.confirm(t('msUndoWriteOffConfirm').replace('{name}', charge.name).replace('{amt}', amt.toLocaleString()))) return;
        await updateDoc(doc(db, ...COLLECTION, groupId), { extraCharges: (group.extraCharges || []).filter(c => c.id !== chargeId) });
        logAction(currentUser, 'contract_writeoff_undo', {
            contractId: groupId, contractName: group.name, amount: amt, reason: charge.name,
        });
    };

    // ── Перенос сальдо (долга или переплаты) на другой договор ──
    // Реализовано парой доп. расходов (±сумма), а не платёжными записями — чтобы
    // не искажать кассовые отчёты фиктивными деньгами. Сумма по двум договорам
    // сохраняется, источник обнуляется и (опционально) уходит в архив.
    const transferBalance = async (sourceDetailed, targetId, amount, toArchive) => {
        const source = contractGroups.find(g => g.id === sourceDetailed.id);
        const target = contractGroups.find(g => g.id === targetId);
        const amt = parseInt(amount, 10) || 0;
        if (!source || !target || amt <= 0 || source.id === target.id) return;
        const isDebt = (sourceDetailed.contractTotal || 0) > (sourceDetailed.amountPaid || 0);
        const today = new Date().toISOString().slice(0, 10);
        const ts = Date.now();
        // Долг: у источника снимаем начисление (−), цели добавляем (+).
        // Переплата: источнику доначисляем (+) до оплаченного, цели — кредит (−).
        const srcCharge = isDebt
            ? { id: `x-${ts}`,   name: t('msTransferDebtTo').replace('{name}', target.name),       amount: -amt, date: today, transferTo: target.id,     pairId: ts }
            : { id: `x-${ts}`,   name: t('msTransferOverpayTo').replace('{name}', target.name),   amount:  amt, date: today, transferTo: target.id,     pairId: ts };
        const tgtCharge = isDebt
            ? { id: `x-${ts+1}`, name: t('msDebtFromContract').replace('{name}', source.name),        amount:  amt, date: today, transferFrom: source.id,   pairId: ts }
            : { id: `x-${ts+1}`, name: t('msOverpayFromContract').replace('{name}', source.name),   amount: -amt, date: today, transferFrom: source.id,   pairId: ts };
        await updateDoc(doc(db, ...COLLECTION, source.id), { extraCharges: [...(source.extraCharges || []), srcCharge] });
        await updateDoc(doc(db, ...COLLECTION, target.id), { extraCharges: [...(target.extraCharges || []), tgtCharge] });
        if (toArchive) {
            await updateDoc(doc(db, ...COLLECTION, source.id),
                { completed: true, completedAt: ts, closed: true, closedAt: ts });
        }
    };

    const addWorkerGroup = async (groupId, entryId) => {
        const group = contractGroups.find(g => g.id === groupId);
        if (!group) return;
        await writeEntries(groupId, entriesOf(group).map(e =>
            e.id !== entryId ? e : { ...e, workerGroups: [...(e.workerGroups || []), { id: `wg-${Date.now()}`, specialty: '', count: '' }] }
        ));
    };

    // Сумма людей по бригаде (специальности с кол-вом). Если бригада заполнена —
    // общее кол-во людей берётся отсюда; если бригады нет — people вводится вручную.
    const brigadeTotal = (workerGroups) => (workerGroups || []).reduce((s, wg) => s + (wg.specialty ? (parseInt(wg.count) || 0) : 0), 0);

    const updateWorkerGroup = async (groupId, entryId, wgId, patch) => {
        const group = contractGroups.find(g => g.id === groupId);
        if (!group) return;
        await writeEntries(groupId, entriesOf(group).map(e => {
            if (e.id !== entryId) return e;
            const workerGroups = (e.workerGroups || []).map(wg => wg.id === wgId ? { ...wg, ...patch } : wg);
            const bt = brigadeTotal(workerGroups);
            return { ...e, workerGroups, ...(bt > 0 ? { people: String(bt) } : {}) };
        }));
    };

    const removeWorkerGroup = async (groupId, entryId, wgId) => {
        const group = contractGroups.find(g => g.id === groupId);
        if (!group) return;
        await writeEntries(groupId, entriesOf(group).map(e => {
            if (e.id !== entryId) return e;
            const workerGroups = (e.workerGroups || []).filter(wg => wg.id !== wgId);
            const bt = brigadeTotal(workerGroups);
            return { ...e, workerGroups, ...(bt > 0 ? { people: String(bt) } : {}) };
        }));
    };

    // Группировка гостей по имени: один проход без сортировки. Весь список с
    // алфавитом нужен только выбору участников — считаем его, пока выбор открыт;
    // иначе правка любого гостя на любой кассе пересчитывала и перерисовывала все карточки.
    const summarizeGuests = (keep) => {
        const map = new Map();
        for (const g of guests) {
            if (g.status === 'booking') continue;
            if (isContractWorker(g)) continue;
            const key = (g.fullName || '—').trim();
            if (keep && !keep.has(key)) continue;
            let row = map.get(key);
            if (!row) { row = { key, name: key, stays: [], stayCount: 0, totalNights: 0 }; map.set(key, row); }
            row.stays.push(g);
            row.stayCount += 1;
            row.totalNights += getStayNights(g);
        }
        return map;
    };
    const anyPicker = pickerIds.size > 0;
    const groupedGuests = useMemo(() => (!anyPicker ? NO_GUESTS
        : Array.from(summarizeGuests(null).values()).sort((a, b) => ruCollator.compare(a.name, b.name))),
    [guests, anyPicker]); // eslint-disable-line react-hooks/exhaustive-deps

    const memberSig = useMemo(() => {
        const keys = new Set();
        contractGroups.forEach(g => (g.memberKeys || []).forEach(k => keys.add(k)));
        return JSON.stringify([...keys].sort());
    }, [contractGroups]);
    const guestMap = useMemo(() => summarizeGuests(new Set(JSON.parse(memberSig))), [guests, memberSig]); // eslint-disable-line react-hooks/exhaustive-deps

    // Оплаты по договорам — один проход вместо фильтра всех оплат на каждый договор
    const paymentsByGroup = useMemo(() => {
        const m = new Map();
        payments.forEach(p => { if (!p.contractGroupId) return; if (!m.has(p.contractGroupId)) m.set(p.contractGroupId, []); m.get(p.contractGroupId).push(p); });
        return m;
    }, [payments]);

    // Рабочие по договору — по ссылке на договор (utils/contractWorkers.js)
    const workersByGroup = useMemo(() => {
        const m = new Map();
        for (const g of guests) {
            if (!isContractWorker(g) || g.status === 'booking') continue;
            if (!m.has(g.contractGroupId)) m.set(g.contractGroupId, []);
            m.get(g.contractGroupId).push(g);
        }
        return m;
    }, [guests]);

    const detailedGroups = useMemo(() => {
        const now = new Date();
        return contractGroups.map(group => {
            const workers = (workersByGroup.get(group.id) || [])
                .map(g => ({ id: g.id, fullName: g.fullName, specialty: g.specialty || '', roomNumber: g.roomNumber, bedId: g.bedId,
                    checkInDate: g.checkInDate, status: g.status, days: workerDays(g, now), charge: workerCharge(g, group, now) }))
                .sort((a, b) => (a.status === b.status ? String(a.fullName || '').localeCompare(String(b.fullName || '')) : a.status === 'active' ? -1 : 1));
            const workerNights = workers.reduce((s, w) => s + w.days, 0);
            const workerTotal = workers.reduce((s, w) => s + w.charge, 0);
            const members = (group.memberKeys || []).map(k => guestMap.get(k)).filter(Boolean);
            const rawEntries = Array.isArray(group.manualEntries) ? group.manualEntries : [];
            // _order — порядок добавления: карточка показывает последние добавленные
            const entries = rawEntries.map((e, i) => ({ ...e, ...computeEntry(e), _order: i }))
                .sort((a, b) => (a.checkIn || '').localeCompare(b.checkIn || ''));
            const autoPersonNights   = members.reduce((s, m) => s + m.totalNights, 0);
            const manualPersonNights = entries.reduce((s, e) => s + e.personNights, 0);
            const manualRoomNights   = entries.reduce((s, e) => s + e.roomNights, 0);
            const totalPersonNights  = autoPersonNights + manualPersonNights + workerNights;
            const contractRate = parseInt(group.contractRate, 10) || 0;
            const rateTotal = (contractRate > 0 ? contractRate * (autoPersonNights + manualPersonNights) : 0) + workerTotal;
            // Доп. расходы и списания (формула = contractFinancials.js).
            // extraCharges отдаём БЕЗ списаний — отчёты берут именно его.
            const allCharges = Array.isArray(group.extraCharges) ? group.extraCharges : [];
            const extraCharges = allCharges.filter(c => !c.writeOff);
            const writeOffs = allCharges.filter(c => c.writeOff);
            const extraTotal = sumCharges(extraCharges);
            const writeOffTotal = -sumCharges(writeOffs) || 0;
            const contractTotal = rateTotal + extraTotal - writeOffTotal;
            // Compute amountPaid from payment records first, fallback to group.amountPaid (legacy)
            const groupPayments = paymentsByGroup.get(group.id) || [];
            const paidFromRecords = groupPayments.reduce((s, p) => {
                const pAmt = (parseInt(p.cash)||0) + (parseInt(p.transfer)||0) + (parseInt(p.card)||0) + (parseInt(p.qr)||0);
                return s + (pAmt || parseInt(p.amount) || 0);
            }, 0);
            const amountPaid = paidFromRecords > 0 ? paidFromRecords : (parseInt(group.amountPaid, 10) || 0);
            const debt = contractTotal > 0 ? contractTotal - amountPaid : 0;
            // Подпись данных карточки: карточка перерисовывается, только когда она поменялась
            const sig = `${groupVersion(group)}|${amountPaid}|${members.map(m => m.key + ':' + m.totalNights).join(',')}|${workers.map(w => w.id + ':' + w.days + ':' + w.status + ':' + w.roomNumber + ':' + w.bedId).join(',')}`;
            return {
                ...group, sig, members, workers, workerNights, workerTotal, manualEntries: entries,
                autoPersonNights, manualPersonNights, manualRoomNights, totalPersonNights,
                contractRate, rateTotal, extraCharges, extraTotal, contractTotal, amountPaid, debt,
                writeOffs, writeOffTotal,
            };
        });
    }, [contractGroups, guestMap, paymentsByGroup, workersByGroup]);

    // Ранее сохранённые специальности из всех договоров — для выбора при создании периода
    const savedSpecialties = useMemo(() => {
        const set = new Set();
        contractGroups.forEach(g => (g.manualEntries || []).forEach(e => (e.workerGroups || []).forEach(wg => {
            const s = (wg.specialty || '').trim();
            if (s) set.add(s);
        })));
        return [...set].sort((a, b) => a.localeCompare(b, 'ru'));
    }, [contractGroups]);

    // Каждый договор привязан к хостелу. Показываем только договоры активного хостела.
    const effectiveHostel = (currentUser?.role === 'admin' || currentUser?.role === 'super')
        ? hostelFilter
        : (currentUser?.hostelId || 'all');
    const hostelGroups = useMemo(() => {
        if (!effectiveHostel || effectiveHostel === 'all') return detailedGroups;
        // Каждый договор привязан к хостелу. Легаси без hostelId считаем за hostel1,
        // чтобы они не показывались сразу в обоих хостелах.
        return detailedGroups.filter(g => (g.hostelId || 'hostel1') === effectiveHostel);
    }, [detailedGroups, effectiveHostel]);

    const closedCount = useMemo(() => hostelGroups.filter(g => g.closed).length, [hostelGroups]);
    const visibleGroups = useMemo(() => {
        if (groupFilter === 'closed') return hostelGroups.filter(g => g.closed);
        if (groupFilter === 'all') return hostelGroups;
        return hostelGroups.filter(g => !g.closed);
    }, [hostelGroups, groupFilter]);

    const globalStats = useMemo(() => ({
        nights:   visibleGroups.reduce((s, g) => s + g.totalPersonNights, 0),
        charged:  visibleGroups.reduce((s, g) => s + g.contractTotal, 0),
        paid:     visibleGroups.reduce((s, g) => s + g.amountPaid, 0),
        debt:     visibleGroups.reduce((s, g) => s + Math.max(0, g.debt), 0),
    }), [visibleGroups]);

    // Действия карточек — один постоянный объект: вызывает свежие функции этого
    // рендера, а карточки не перерисовываются из-за новых стрелок.
    const actionsRef = useRef(null);
    const byId = (id) => detailedGroups.find(g => g.id === id);
    actionsRef.current = {
        toggleSelected: (id) => setSelectedGroupIds(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; }),
        pay: (id) => setPayingGroup(byId(id)),
        report: (id) => setReportGroup(byId(id)),
        complete: (id) => setConfirmComplete(byId(id)),
        transfer: (id) => {
            const g = byId(id); if (!g) return;
            const balance = (g.amountPaid || 0) - (g.contractTotal || 0);
            setTransferModal({ group: g, targetId: '', amount: String(Math.abs(balance)), toArchive: true });
        },
        openEntry: (groupId, entryId) => setEditEntryModal({ groupId, entryId }),
        setPicker: (id, open) => {
            if (open) onNeedHistory?.();   // участника ищут и среди давних гостей
            setPickerIds(prev => { const n = new Set(prev); if (open) n.add(id); else n.delete(id); return n; });
        },
        renameGroup, deleteGroup, updateGroup, toggleGroupClosed, toggleMember,
        checkOutWorkers: async (ids) => {
            const set = new Set(ids || []);
            const list = guests.filter(g => set.has(g.id));
            if (onCheckOutWorkers) await onCheckOutWorkers(list);
        },
        // Правка полей рабочих (специальность) — кассир и админ
        updateWorkers: async (ids, patch) => {
            const allowed = {};
            if (patch && typeof patch.specialty === 'string') allowed.specialty = patch.specialty.trim().slice(0, 60);
            if (!Object.keys(allowed).length) return;
            const set = new Set(ids || []);
            const list = guests.filter(g => set.has(g.id) && isContractWorker(g));
            await Promise.all(list.map(g => updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id), { ...changeStamp(), ...allowed })));
            logAction(currentUser, 'contract_workers_edit', { ids: list.map(g => g.id), names: list.map(g => g.fullName || ''), ...allowed });
        },
        // Переселение рабочего в другую комнату/место — общее окно переселения
        moveWorker: (id) => { const g = guests.find(x => x.id === id); if (g && onMoveWorker) onMoveWorker(g); },
        openGuest: (id) => { const g = guests.find(x => x.id === id); if (g && onOpenGuest) onOpenGuest(g); },
        addEntryDates, removeEntry, addExtraCharge, removeExtraCharge, addWriteOff, removeWriteOff,
    };
    const cardActions = useMemo(() => Object.fromEntries(
        Object.keys(actionsRef.current).map(key => [key, (...args) => actionsRef.current[key](...args)])
    ), []);

    const paidPct = globalStats.charged > 0 ? Math.min(100, (globalStats.paid / globalStats.charged) * 100) : 0;
    const chipCls = (on) => `px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${on ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'}`;

    return (
        <div className="space-y-3">
            {payingGroup && (
                <PaymentModal group={payingGroup} currentUser={currentUser} onClose={() => setPayingGroup(null)} lang={lang} />
            )}
            {confirmComplete && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center p-4" style={OVERLAY_STYLE} onClick={() => setConfirmComplete(null)}>
                    <div className="bg-white rounded-2xl w-full max-w-sm p-6 shadow-xl" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center gap-3 mb-4">
                            <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-slate-100">
                                <Check size={18} className="text-slate-600" />
                            </div>
                            <div>
                                <h3 className="font-bold text-slate-800">{t('msCompleteContractQ')}</h3>
                                <p className="text-sm text-slate-500">«{confirmComplete.name}»</p>
                            </div>
                        </div>
                        <p className="text-sm text-slate-500 mb-5">{t('msCompleteContractDesc')}</p>
                        <div className="flex gap-3">
                            <button onClick={() => setConfirmComplete(null)}
                                className="btn-cancel flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-colors">
                                {t('cancel')}
                            </button>
                            <button onClick={() => { markGroupCompleted(confirmComplete.id); setConfirmComplete(null); }}
                                className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white text-sm font-bold transition-colors">
                                {t('finish')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {payingMergedGroups && (
                <PaymentModal groups={payingMergedGroups} currentUser={currentUser} onClose={() => { setPayingMergedGroups(null); setMergeMode(false); setSelectedGroupIds(new Set()); }} lang={lang} />
            )}
            {transferModal && (() => {
                const src = transferModal.group;
                const balance = (src.amountPaid || 0) - (src.contractTotal || 0);
                const isDebt = balance < 0;
                const maxAmt = Math.abs(balance);
                const amt = parseInt(transferModal.amount, 10) || 0;
                // Цели: активные договоры того же экрана, кроме источника
                const targets = hostelGroups.filter(g => g.id !== src.id && !g.closed && !g.completed);
                const canSubmit = transferModal.targetId && amt > 0 && amt <= maxAmt;
                return (
                    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4" style={OVERLAY_STYLE} onClick={() => setTransferModal(null)}>
                        <div className="bg-white rounded-2xl w-full max-w-sm p-6 shadow-xl" onClick={e => e.stopPropagation()}>
                            <div className="flex items-center gap-3 mb-4">
                                <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-amber-50 text-amber-700"><ArrowLeftRight size={18} /></div>
                                <div className="min-w-0">
                                    <h3 className="font-bold text-slate-800">{isDebt ? t('msTransferDebtTitle') : t('msTransferOverpayTitle')}</h3>
                                    <p className="text-sm text-slate-500 truncate">{t('msTransferDirFrom').replace('{name}', src.name)}</p>
                                </div>
                            </div>
                            <div className={`rounded-xl px-4 py-3 mb-4 flex items-center justify-between ${isDebt ? 'bg-rose-50 border border-rose-200' : 'bg-emerald-50 border border-emerald-200'}`}>
                                <span className={`text-sm font-semibold ${isDebt ? 'text-rose-600' : 'text-emerald-600'}`}>{isDebt ? t('msDebtByContract') : t('msOverpayByContract')}</span>
                                <span className={`text-sm font-black tabular-nums ${isDebt ? 'text-rose-600' : 'text-emerald-600'}`}>{fmt(maxAmt)} {t('sum')}</span>
                            </div>
                            <label className={LBL}>{t('msTransferWhereTo')}</label>
                            <select value={transferModal.targetId}
                                onChange={e => setTransferModal(m => ({ ...m, targetId: e.target.value }))}
                                className={INP + ' w-full font-semibold mb-3'}>
                                <option value="">{t('msSelectContract')}</option>
                                {targets.map(g => (
                                    <option key={g.id} value={g.id}>
                                        {g.name}{(g.debt || 0) > 0 ? t('msDebtParen').replace('{n}', fmt(g.debt)) : ''}
                                    </option>
                                ))}
                            </select>
                            <label className={LBL}>{t('amount')}</label>
                            <input value={transferModal.amount} inputMode="numeric"
                                onChange={e => setTransferModal(m => ({ ...m, amount: e.target.value.replace(/\D/g, '') }))}
                                className={INP + ' w-full font-black tabular-nums mb-1'} />
                            {amt > maxAmt && <p className="text-xs text-rose-500 font-semibold mb-2">{t('maximum')} {fmt(maxAmt)} {t('sum')}</p>}
                            <label className="flex items-center gap-2 mt-3 mb-5 cursor-pointer select-none">
                                <input type="checkbox" checked={transferModal.toArchive}
                                    onChange={e => setTransferModal(m => ({ ...m, toArchive: e.target.checked }))}
                                    className="w-4 h-4 accent-teal-600" />
                                <span className="text-sm text-slate-600 font-medium">{t('msAfterTransferArchive')}</span>
                            </label>
                            {transferModal.toArchive && amt < maxAmt && (
                                <p className="text-xs text-amber-700 font-semibold mb-3">{t('msPartialTransferWarn').replace('{n}', fmt(maxAmt - amt))}</p>
                            )}
                            <div className="flex gap-3">
                                <button onClick={() => setTransferModal(null)}
                                    className="btn-cancel flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-colors">
                                    {t('cancel')}
                                </button>
                                <button disabled={!canSubmit}
                                    onClick={async () => {
                                        await transferBalance(src, transferModal.targetId, amt, transferModal.toArchive);
                                        setTransferModal(null);
                                    }}
                                    className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white text-sm font-bold transition-colors disabled:opacity-40">
                                    {transferModal.toArchive ? t('msTransferAndArchive') : t('msTransfer')}
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}
            {reportGroup && (
                <BrigadeReportModal group={reportGroup} onClose={() => setReportGroup(null)} lang={lang} />
            )}
            {reportOpen && (() => {
                const sel = selectedGroupIds.size ? visibleGroups.filter(g => selectedGroupIds.has(g.id)) : visibleGroups;
                const label = selectedGroupIds.size
                    ? t('msSelectedColon').replace('{n}', selectedGroupIds.size)
                    : (groupFilter === 'closed' ? t('msHistoryClosed') : groupFilter === 'all' ? t('msAllContracts') : t('msActiveContracts'));
                const hLabel = HOSTEL_INFO[effectiveHostel] ? hostelName(effectiveHostel, lang) : t('expAllHostels');
                return <OverallReportModal groups={sel} payments={payments} scopeLabel={label} hostelLabel={hLabel} lang={lang} onClose={() => setReportOpen(false)} />;
            })()}
            {editEntryModal && (() => {
                const g = contractGroups.find(x => x.id === editEntryModal.groupId);
                const en = g && entriesOf(g).find(e => e.id === editEntryModal.entryId);
                if (!g || !en) return null;
                return (
                    <PeriodEditModal
                        group={g} entry={en} rooms={rooms} savedSpecialties={savedSpecialties}
                        onUpdate={patch => updateEntry(g.id, en.id, patch)}
                        onRemove={() => removeEntry(g.id, en.id)}
                        onAddWG={() => addWorkerGroup(g.id, en.id)}
                        onUpdateWG={(wgId, patch) => updateWorkerGroup(g.id, en.id, wgId, patch)}
                        onRemoveWG={(wgId) => removeWorkerGroup(g.id, en.id, wgId)}
                        onClose={() => setEditEntryModal(null)}
                        lang={lang}
                    />
                );
            })()}

            {/* ─ Шапка: заголовок, действия, фильтры, итоги ─ */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 md:p-5">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-baseline gap-x-4 gap-y-1 flex-wrap">
                        <h2 className="text-xl md:text-2xl font-black text-slate-800">{t('msTitle')}</h2>
                        <span className="text-sm text-slate-400">{t('mslSubtitle')} · <span className="tabular-nums">{visibleGroups.length}</span> {lang === 'ru' ? pluralGroups(visibleGroups.length) : t('mslGroupsWord')}</span>
                    </div>
                    {!creating && (
                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                            {hostelGroups.length > 0 && (
                                <button onClick={() => setReportOpen(true)}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-bold border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 transition-colors">
                                    <FileText size={15} /> {t('ormOverall')}
                                </button>
                            )}
                            {hostelGroups.length > 1 && (
                                <button onClick={() => { setMergeMode(m => !m); setSelectedGroupIds(new Set()); }}
                                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-bold border transition-colors ${mergeMode ? 'bg-slate-800 text-white border-slate-800' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'}`}>
                                    {mergeMode ? <X size={15} /> : <Shuffle size={15} />}
                                    {mergeMode ? t('mslMergeCancel') : t('mslMergePay')}
                                </button>
                            )}
                            <button onClick={() => setCreating(true)}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold bg-teal-600 hover:bg-teal-700 text-white transition-colors">
                                <Plus size={15} strokeWidth={2.5} /> {t('msNewGroup')}
                            </button>
                        </div>
                    )}
                </div>

                {creating && (
                    <div className="mt-3 flex items-center gap-2 flex-wrap rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                        <input autoFocus value={newGroupName}
                            onChange={e => setNewGroupName(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') createGroup(); if (e.key === 'Escape') { setCreating(false); setNewGroupName(''); } }}
                            placeholder={t('msContractNamePlaceholder')}
                            className={INP + ' flex-1 min-w-[200px]'}
                        />
                        <button onClick={createGroup} disabled={!newGroupName.trim()}
                            className="px-4 py-2 rounded-xl text-sm font-bold bg-indigo-500 hover:bg-indigo-600 text-white disabled:opacity-50 transition-colors">
                            {t('msCreateGroup')}
                        </button>
                        <button onClick={() => { setCreating(false); setNewGroupName(''); }}
                            className="btn-cancel px-3 py-2 rounded-xl text-sm font-bold border border-slate-200 bg-white text-slate-600 hover:bg-slate-50">
                            {t('cancel')}
                        </button>
                    </div>
                )}

                <div className="flex items-center gap-1.5 mt-3 flex-wrap">
                    {[
                        { id: 'active', label: t('active'),      n: hostelGroups.length - closedCount },
                        { id: 'closed', label: t('mslArchive'),  n: closedCount },
                        { id: 'all',    label: t('all'),         n: hostelGroups.length },
                    ].map(tab => (
                        <button key={tab.id} onClick={() => setGroupFilter(tab.id)} className={chipCls(groupFilter === tab.id)}>
                            {tab.label} · <span className="tabular-nums">{tab.n}</span>
                        </button>
                    ))}
                </div>

                {visibleGroups.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
                        {[
                            { label: t('msPersonNightsUpper'), value: globalStats.nights.toLocaleString('ru-RU'), unit: t('msTotalLower'), cls: 'text-teal-600' },
                            { label: t('msChargedUpper'), value: fmt(globalStats.charged), unit: t('sum'), cls: 'text-slate-800' },
                            { label: t('msPaidUpper'),    value: fmt(globalStats.paid),    unit: t('sum'), cls: 'text-emerald-600' },
                            globalStats.debt > 0
                                ? { label: t('msDebtUpper'), value: fmt(globalStats.debt), unit: t('sum'), cls: 'text-rose-600', box: 'bg-rose-50 border-rose-100' }
                                : { label: t('msDebtUpper'), value: t('mslNoDebt'), unit: t('mslAllPaid'), cls: 'text-emerald-600' },
                        ].map(s => (
                            <div key={s.label} className={`rounded-xl border px-3.5 py-2.5 ${s.box || 'bg-slate-50 border-slate-100'}`}>
                                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">{s.label}</div>
                                <div className={`text-lg md:text-xl font-black tabular-nums leading-tight mt-0.5 ${s.cls}`}>{s.value}</div>
                                <div className="text-[11px] text-slate-400">{s.unit}</div>
                            </div>
                        ))}
                    </div>
                )}
                {globalStats.charged > 0 && (
                    <div className="mt-3">
                        <div className="flex justify-between mb-1 text-xs">
                            <span className="text-slate-500">{t('mslPaidOfCharged')}</span>
                            <span className={`font-bold tabular-nums ${paidPct >= 100 ? 'text-emerald-600' : 'text-slate-600'}`}>{paidPct.toFixed(0)}%</span>
                        </div>
                        <div className="h-2 rounded-full overflow-hidden bg-slate-100">
                            <div className="h-full rounded-full bg-emerald-500 transition-all duration-700" style={{ width: `${paidPct}%` }} />
                        </div>
                    </div>
                )}
            </div>

            {mergeMode && (
                <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-sm text-teal-900">
                    {t('mslMergeHint')}
                </div>
            )}

            {visibleGroups.length === 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 py-12 text-center">
                    <div className="w-12 h-12 rounded-2xl mx-auto mb-3 flex items-center justify-center bg-slate-100">
                        <Users size={22} className="text-slate-400" />
                    </div>
                    <p className="text-slate-700 font-bold">{groupFilter === 'closed' ? t('mslEmptyArchive') : t('msNoGroups')}</p>
                    {groupFilter !== 'closed' && (
                        <>
                            <p className="text-slate-400 text-sm mt-1 max-w-xs mx-auto">{t('mslEmptyHint')}</p>
                            <button onClick={() => setCreating(true)}
                                className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-white bg-teal-600 hover:bg-teal-700 transition-colors">
                                <Plus size={15} /> {t('msCreateGroup')}
                            </button>
                        </>
                    )}
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
                {visibleGroups.map((group, idx) => (
                    <GroupCard key={group.id} group={group} idx={idx} lang={lang} rooms={rooms} isAdmin={isAdmin}
                        mergeMode={mergeMode} isSelected={selectedGroupIds.has(group.id)}
                        groupedGuests={pickerIds.has(group.id) ? groupedGuests : NO_GUESTS} autoOpenMembers={justCreatedId === group.id}
                        actions={cardActions} focusWorkers={focusContractId === group.id} />
                ))}
            </div>

            {/* ─ Панель общей оплаты ─ */}
            {mergeMode && selectedGroupIds.size >= 2 && (() => {
                const selGroups = detailedGroups.filter(g => selectedGroupIds.has(g.id));
                const totalDebt = selGroups.reduce((s, g) => s + (g.debt || 0), 0);
                const totalCharged = selGroups.reduce((s, g) => s + (g.contractTotal || 0), 0);
                return (
                    <div className="sticky bottom-4 mt-4 z-20">
                        <div className="rounded-2xl px-4 py-3 flex items-center justify-between gap-3 bg-white border border-teal-200 shadow-xl">
                            <div className="flex items-center gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-teal-50 text-teal-600 text-base font-black tabular-nums">{selectedGroupIds.size}</div>
                                <div className="min-w-0">
                                    <div className="text-sm font-bold text-slate-800">{t('msSelectedGroups').replace('{n}', selectedGroupIds.size)}</div>
                                    <div className="text-xs text-slate-500 tabular-nums">
                                        {totalCharged > 0 && <span>{t('expCharged')}: <b className="text-slate-700">{fmt(totalCharged)}</b></span>}
                                        {totalDebt > 0 && <span className="ml-2">{t('msDebtLower')}: <b className="text-rose-600">{fmt(totalDebt)}</b></span>}
                                    </div>
                                </div>
                            </div>
                            <button
                                onClick={() => setPayingMergedGroups(selGroups)}
                                className="shrink-0 px-4 py-2.5 rounded-xl text-sm font-bold text-white bg-teal-600 hover:bg-teal-700 transition-colors">
                                {t('msPayGroups').replace('{n}', selectedGroupIds.size)}
                            </button>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
};

// Перерисовка — только когда поменялись данные экрана (см. UI/stableView.jsx)
export default stableView(ManualStayView);
