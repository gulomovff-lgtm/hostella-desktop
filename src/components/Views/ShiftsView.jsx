import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { Power, LogOut, LayoutDashboard, FileText, Plus, Edit, FileSpreadsheet, X, Trash2, Wallet, Activity, Clock, Briefcase, FileSignature, CalendarDays, CheckCircle2, Scale, Banknote, Users, AlarmClock, Sun, Moon, Check, AlertTriangle } from 'lucide-react';
import '../../styles/shifts.css';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db, PUBLIC_DATA_PATH } from '../../firebase';
import TRANSLATIONS from '../../constants/translations';
import { effShiftRange, shiftDays, isShared, fmtDays } from '../../utils/shiftMath';
import { stableView } from '../UI/stableView';
import { HOSTEL_IDS, HOSTEL_INFO } from '../../constants/hostels';

// --- Constants ---
const DAILY_SALARY = 266666; // дефолт; реальная ставка берётся из settings/salaryConfig

const HOSTELS = Object.fromEntries(HOSTEL_IDS.map(id => [id, { name: HOSTEL_INFO[id].name, address: HOSTEL_INFO[id].address, currency: 'UZS' }]));

// --- Utilities ---
const getLocalDatetimeString = (dateObj) => {
    if (!dateObj) return '';
    const offset = dateObj.getTimezoneOffset() * 60000;
    return new Date(dateObj.getTime() - offset).toISOString().slice(0, 16);
};

// Локальная дата YYYY-MM-DD (без UTC-сдвига) — единый ключ для колонок и смен.
const ymdLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Сутки, доли 50/50 и диапазоны смен — в utils/shiftMath (покрыто тестами)

// --- ShiftsView ---
const ShiftsView = ({ shifts, users, allUsers, currentUser, onStartShift, onEndShift, lang, hostelId, onAdminAddShift, onAdminUpdateShift, onAdminDeleteShift, onAdminSplitShift, onAdminUnsplitShift, payments = [], expenses = [], onPaySalary, onOpenTimeline = null }) => {
    const isAdmin = currentUser.role === 'admin' || currentUser.role === 'super';
    const t = useCallback(k => TRANSLATIONS[lang]?.[k] || k, [lang]);

    // Передача смены живёт в окне «Закрытие смены» — там, где кассир заканчивает работу.
    // Здесь только просмотр смен и деление 50/50 по уже отработанным (для админа).
    const myActiveShift = shifts.find(s => (s.staffId === currentUser.id || (s.staffLogin && s.staffLogin === currentUser.login)) && !s.endTime);
    const [splitFor, setSplitFor] = useState(null);   // смена, которую админ делит 50/50
    const [view, setView] = useState('grid');
    // По умолчанию — текущий месяц: с 1 числа по сегодня
    const [dateRange, setDateRange] = useState(() => {
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        return { start: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), end: ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0)) };
    });
    const [filterCashierId, setFilterCashierId] = useState('');
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [editingShift, setEditingShift] = useState(null);
    const [shiftForm, setShiftForm] = useState({ staffId: '', startTime: '', endTime: '', hostelId: 'hostel1' });
    const [hoveredCell, setHoveredCell] = useState(null);
    const gridScrollRef = useRef(null);

    const cashierIds = useMemo(() => new Set((allUsers || users).filter(u => u.role === 'cashier').map(u => u.id)), [users, allUsers]);

    // Ставка ЗП за сутки (общая, редактируется админом) — из settings/salaryConfig
    const [dailyRate, setDailyRate] = useState(DAILY_SALARY);
    const [rateDraft, setRateDraft] = useState('');
    const [editingRate, setEditingRate] = useState(false);
    useEffect(() => {
        const ref = doc(db, ...PUBLIC_DATA_PATH, 'settings', 'salaryConfig');
        return onSnapshot(ref, snap => {
            const r = snap.exists() ? parseInt(snap.data().dailyRate) : 0;
            if (r > 0) setDailyRate(r);
        });
    }, []);
    const saveDailyRate = async () => {
        const v = parseInt(rateDraft) || 0;
        if (v > 0) await setDoc(doc(db, ...PUBLIC_DATA_PATH, 'settings', 'salaryConfig'), { dailyRate: v }, { merge: true });
        setEditingRate(false);
    };
    // Расчёт ЗП по сутки-ставке: длительность в сутках × ставка
    const calcSalary = useCallback((startTime, endTime) => {
        if (!startTime || !endTime) return 0;
        const d = (new Date(endTime) - new Date(startTime)) / 86400000;
        return Math.round(d * dailyRate);
    }, [dailyRate]);

    // ЗП за смену с учётом доли: половинка = половина суточной ставки, часы не важны
    const shiftSalary = useCallback((s) => Math.round(shiftDays(s) * dailyRate), [dailyRate]);

    const displayedShifts = useMemo(() => {
        // Смены только кассиров — admin не учитывается
        let list = shifts.filter(s => cashierIds.has(s.staffId));
        // Фильтруем по hostelId смены — чтобы старые смены переведённого кассира
        // не попадали в отчёт нового хостела
        if (hostelId && hostelId !== 'all') {
            list = list.filter(s => !s.hostelId || s.hostelId === hostelId);
        }
        if (!isAdmin) {
            list = list.filter(s => s.staffId === currentUser.id);
        } else {
            const start = new Date(dateRange.start); start.setHours(0,0,0,0);
            const end   = new Date(dateRange.end);   end.setHours(23,59,59,999);
            list = list.filter(s => { const d = new Date(s.startTime); return d >= start && d <= end; });
            if (filterCashierId) list = list.filter(s => s.staffId === filterCashierId);
        }
        return list.sort((a,b) => new Date(b.startTime) - new Date(a.startTime));
    }, [shifts, cashierIds, hostelId, isAdmin, currentUser.id, dateRange, filterCashierId]);

    // Оплаты по кассиру с разобранным временем — один раз на список. Раньше
    // каждая строка смены перебирала все оплаты и разбирала их даты заново.
    const payTimesByStaff = useMemo(() => {
        const m = new Map();
        for (const p of payments) {
            if (p.type === 'cash_to_terminal') continue;
            if (!m.has(p.staffId)) m.set(p.staffId, []);
            m.get(p.staffId).push({ t: new Date(p.date).getTime(), p });
        }
        return m;
    }, [payments]);

    const kpi = useMemo(() => {
        // Считаем закрытые + активные старше 3ч (как полные отработанные сутки),
        // половинки (50/50) дают по 0.5 суток и половину ставки каждому
        const counted  = displayedShifts.filter(s => effShiftRange(s));
        const totalH   = counted.reduce((sum,s) => { const r = effShiftRange(s); return sum + (new Date(r.end)-new Date(r.start))/3600000; }, 0);
        const totalSal = counted.reduce((sum,s) => sum + shiftSalary(s), 0);
        const sutki    = counted.reduce((sum,s) => sum + shiftDays(s), 0);
        const active   = displayedShifts.filter(s => !s.endTime).length;
        const avgH     = counted.length ? totalH / counted.length : 0;

        // Финансовые итоги за период
        // Для admin — используем dateRange напрямую (надёжно)
        // Для кассира — используем диапазон его смен
        let payStart, payEnd;
        if (isAdmin) {
            const s = new Date(dateRange.start); s.setHours(0, 0, 0, 0);
            const e = new Date(dateRange.end);   e.setHours(23, 59, 59, 999);
            payStart = s.getTime();
            payEnd   = e.getTime();
        } else {
            if (!displayedShifts.length) {
                return { totalH: totalH.toFixed(1), totalSal, sutki, salaryPaid: 0, salaryDue: totalSal, active, avgH: avgH.toFixed(1), count: 0, totalCash: 0, totalCard: 0, totalQR: 0, totalTransfer: 0, totalInc: 0 };
            }
            payStart = Math.min(...displayedShifts.map(s => new Date(s.startTime).getTime()));
            payEnd   = Math.max(...displayedShifts.map(s => new Date(s.endTime || Date.now()).getTime()));
        }

        // Выплачено кассирам за период: расходы «Зарплата» (targetStaffId) + «Аванс» (staffId)
        const matchCashier = (val) => {
            if (!val) return false;
            if (!isAdmin) return val === currentUser.id || val === currentUser.login;
            if (filterCashierId) { const u = users.find(u => u.id === filterCashierId); return val === filterCashierId || (u && val === u.login); }
            const list = allUsers || users;
            return list.some(u => u.role === 'cashier' && (u.id === val || u.login === val));
        };
        const salaryPaid = expenses.filter(e => {
            const t = new Date(e.date).getTime();
            if (t < payStart || t > payEnd) return false;
            return (e.category === 'Зарплата' && matchCashier(e.targetStaffId)) || (e.category === 'Аванс' && matchCashier(e.staffId));
        }).reduce((s, e) => s + (parseInt(e.amount) || 0), 0);

        const relPay = payments.filter(p => {
            if (p.type === 'cash_to_terminal') return false;
            const pt = new Date(p.date).getTime();
            if (pt < payStart || pt > payEnd) return false;
            // если выбран конкретный сотрудник — фильтруем строго по его staffId
            if (filterCashierId) {
                const u = users.find(u => u.id === filterCashierId);
                return p.staffId === filterCashierId || (u && p.staffId === u.login);
            }
            // если кассир смотрит свою статистику — только его платежи
            if (!isAdmin) return p.staffId === currentUser.id || p.staffId === currentUser.login;
            // для admin без фильтра — все платежи за период
            return true;
        });

        const totalCash = relPay.reduce((s,p)=>s+(p.cash!==undefined?parseInt(p.cash)||0:p.method==='cash'?parseInt(p.amount)||0:0),0);
        const totalCard = relPay.reduce((s,p)=>s+(p.card!==undefined?parseInt(p.card)||0:p.method==='card'?parseInt(p.amount)||0:0),0);
        const totalQR   = relPay.reduce((s,p)=>s+(p.qr!==undefined?parseInt(p.qr)||0:p.method==='qr'?parseInt(p.amount)||0:0),0);
        const totalTransfer = relPay.reduce((s,p)=>s+(p.transfer!==undefined?parseInt(p.transfer)||0:p.method==='transfer'?parseInt(p.amount)||0:0),0);
        const totalInc  = totalCash + totalCard + totalQR + totalTransfer;
        return { totalH: totalH.toFixed(1), totalSal, sutki, salaryPaid, salaryDue: totalSal - salaryPaid, active, avgH: avgH.toFixed(1), count: displayedShifts.length, totalCash, totalCard, totalQR, totalTransfer, totalInc };
    }, [displayedShifts, payments, expenses, filterCashierId, users, allUsers, isAdmin, currentUser, dateRange, shiftSalary]);

    // ── Помесячная зарплата: начислено / взято с расходов (Зарплата+Аванс) / остаток ──
    const monthlySalary = useMemo(() => {
        const pad = n => String(n).padStart(2, '0');
        const ymOf = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
        const cashiers = (allUsers || users).filter(u => u.role === 'cashier');
        // Закрытые + активные старше 3ч (как полные сутки), с привязкой к месяцу старта
        const counted = displayedShifts.filter(s => effShiftRange(s));
        const months = [...new Set(counted.map(s => ymOf(s.startTime)).filter(Boolean))].sort().reverse();
        const matchStaff = (val, c) => val && (val === c.id || val === c.login);
        return months.map(ym => {
            const rows = cashiers.map(c => {
                const cShifts = counted.filter(s => ymOf(s.startTime) === ym && (s.staffId === c.id || (s.staffLogin && s.staffLogin === c.login)));
                const days = cShifts.reduce((a, s) => a + shiftDays(s), 0);
                const earned = cShifts.reduce((a, s) => a + shiftSalary(s), 0);
                const taken = expenses.filter(e => ymOf(e.date) === ym && (
                    (e.category === 'Зарплата' && matchStaff(e.targetStaffId, c)) ||
                    (e.category === 'Аванс' && matchStaff(e.staffId, c))
                )).reduce((a, e) => a + (parseInt(e.amount) || 0), 0);
                return { id: c.id, name: c.name || c.login, days, earned, taken, remaining: earned - taken };
            }).filter(r => r.days > 0 || r.taken > 0);
            const tot = rows.reduce((t, r) => ({ days: t.days + r.days, earned: t.earned + r.earned, taken: t.taken + r.taken, remaining: t.remaining + r.remaining }), { days: 0, earned: 0, taken: 0, remaining: 0 });
            return { ym, rows, tot };
        }).filter(m => m.rows.length > 0);
    }, [displayedShifts, expenses, allUsers, users, shiftSalary]);

    // Выплачено по каждому кассиру за выбранный период (Зарплата + Аванс) — для «остатка»
    const paidByStaff = useMemo(() => {
        const map = {};
        const s = new Date(dateRange.start); s.setHours(0, 0, 0, 0);
        const e = new Date(dateRange.end);   e.setHours(23, 59, 59, 999);
        const list = allUsers || users;
        expenses.forEach(exp => {
            const t = new Date(exp.date).getTime();
            if (t < s.getTime() || t > e.getTime()) return;
            let val = null;
            if (exp.category === 'Зарплата') val = exp.targetStaffId;
            else if (exp.category === 'Аванс') val = exp.staffId;
            if (!val) return;
            const u = list.find(x => x.id === val || x.login === val);
            const key = u?.id || val;
            map[key] = (map[key] || 0) + (parseInt(exp.amount) || 0);
        });
        return map;
    }, [expenses, dateRange, allUsers, users]);

    const gridDays = useMemo(() => {
        const days = [];
        const s = new Date(dateRange.start); s.setHours(0,0,0,0);
        const e = new Date(dateRange.end);   e.setHours(0,0,0,0);
        for (let d = new Date(s); d <= e; d.setDate(d.getDate()+1)) days.push(new Date(d));
        return days;
    }, [dateRange]);

    const staffList = useMemo(() =>
        isAdmin ? users.filter(u => u.role === 'cashier') : [currentUser],
    [users, isAdmin, currentUser]);

    // Автопрокрутка шахматки к сегодня (последняя смена) — всегда справа
    useEffect(() => {
        if (view !== 'grid') return;
        const el = gridScrollRef.current;
        if (!el) return;
        const ts = ymdLocal(new Date());
        const idx = gridDays.findIndex(d => ymdLocal(d) === ts);
        const DAY_W = 42, LABEL_W = 140;
        requestAnimationFrame(() => {
            if (idx < 0) { el.scrollLeft = el.scrollWidth; return; }
            el.scrollLeft = Math.max(0, LABEL_W + (idx + 1) * DAY_W - el.clientWidth + 24);
        });
    }, [view, gridDays]);

    const getShiftSlots = (shift) => {
        const start = new Date(shift.startTime);
        // Сутки 9→9 занимают обе половинки своего дня старта (☀ 9-21 + 🌙 21-9 след.).
        const slots = [];
        const cursor = new Date(start);
        const h = cursor.getHours();
        // Привязка к дню старта: до 21:00 — с 9:00 этого дня; после 21:00 — с 21:00 этого дня.
        if (h >= 21) { cursor.setHours(21, 0, 0, 0); }
        else         { cursor.setHours(9, 0, 0, 0); }
        // Активная смена считается полными сутками (квадратный блок на 2 ячейки).
        const end = shift.endTime ? new Date(shift.endTime) : new Date(cursor.getTime() + 24 * 3600 * 1000);
        const MS_12H = 12 * 3600 * 1000;
        let safety = 0;
        const c = new Date(cursor);
        while (c < end && safety++ < 60) {
            slots.push(`${ymdLocal(c)}_${c.getHours() === 9 ? 0 : 1}`);
            c.setTime(c.getTime() + MS_12H);
        }
        return slots.length ? slots : [`${ymdLocal(cursor)}_${cursor.getHours() === 9 ? 0 : 1}`];
    };

    const shiftMap = useMemo(() => {
        const m = {};
        displayedShifts.forEach(s => {
            const slots = getShiftSlots(s);
            if (!m[s.staffId]) m[s.staffId] = {};
            slots.forEach((key, idx) => {
                if (!m[s.staffId][key]) {
                    m[s.staffId][key] = { shift: s, isStart: idx === 0, colspan: slots.length, slotIdx: idx };
                }
            });
        });
        return m;
    }, [displayedShifts]);

    const fmt = n => Number(n).toLocaleString('ru');
    const fmtTime = iso => iso ? new Date(iso).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'}) : '—';
    const fmtDate = iso => iso ? new Date(iso).toLocaleDateString('ru',{day:'2-digit',month:'2-digit'}) : '—';
    const todayStr = ymdLocal(new Date());

    const handleSaveShift = () => {
        const payload = {
            ...shiftForm,
            startTime: new Date(shiftForm.startTime).toISOString(),
            endTime: shiftForm.endTime ? new Date(shiftForm.endTime).toISOString() : null
        };
        if (editingShift) { onAdminUpdateShift(editingShift.id, payload); }
        else { onAdminAddShift(payload); }
        setIsAddModalOpen(false); setEditingShift(null);
    };

    const openEdit = (s) => {
        setEditingShift(s);
        setShiftForm({
            staffId: s.staffId, hostelId: s.hostelId || 'hostel1',
            startTime: getLocalDatetimeString(new Date(s.startTime)),
            endTime: s.endTime ? getLocalDatetimeString(new Date(s.endTime)) : ''
        });
        setIsAddModalOpen(true);
    };

    const handleDeleteShift = (s) => {
        const staff = (users.find(u => u.id === s.staffId))?.name || s.staffName || '?';
        const dur = s.endTime ? `${((new Date(s.endTime) - new Date(s.startTime)) / 60000).toFixed(0)} ${t('minShort')}` : t('openLabel');
        if (!window.confirm(t('deleteShiftConfirm').replace('{staff}', staff).replace('{date}', fmtDate(s.startTime)).replace('{time}', fmtTime(s.startTime)).replace('{dur}', dur))) return;
        onAdminDeleteShift?.(s.id);
        if (editingShift?.id === s.id) { setIsAddModalOpen(false); setEditingShift(null); }
    };

    // ── Деление уже отработанной смены 50/50 (админ) ─────────────────────────
    // Напарник — кассир того же хостела; если он один, выбирается автоматически.
    const splitCandidates = useCallback((s) => {
        const list = allUsers || users;
        return list.filter(u =>
            u.role === 'cashier' &&
            !(u.id === s.staffId || (s.staffLogin && u.login === s.staffLogin)) &&
            (!s.hostelId || u.hostelId === s.hostelId || (u.allowedHostels || []).includes(s.hostelId)));
    }, [allUsers, users]);

    const startSplit = (s) => {
        const cands = splitCandidates(s);
        if (!cands.length) {
            window.alert(t('noSecondCashier'));
            return;
        }
        if (cands.length === 1) {
            const u = cands[0];
            if (window.confirm(t('splitConfirm').replace('{name}', u.name || u.login))) {
                onAdminSplitShift?.(s, u.id);
            }
            return;
        }
        setSplitFor(s);
    };

    const doUnsplit = (s) => {
        if (window.confirm(t('unsplitConfirm'))) onAdminUnsplitShift?.(s);
    };

    // «Призрачные» смены — завершённые короче 10 минут (случайно открыли/закрыли)
    const GHOST_MAX_MIN = 10;
    const ghostShifts = useMemo(
        () => displayedShifts.filter(s => s.endTime && (new Date(s.endTime) - new Date(s.startTime)) < GHOST_MAX_MIN * 60000),
        [displayedShifts]
    );
    const handleCleanGhosts = () => {
        if (!ghostShifts.length) return;
        if (!window.confirm(t('cleanGhostsConfirm').replace('{n}', ghostShifts.length).replace('{min}', GHOST_MAX_MIN))) return;
        ghostShifts.forEach(s => onAdminDeleteShift?.(s.id));
    };

    // Выровнять все смены к формату 9:00→9:00 (нормализуются те, что > 6ч и ещё не 9→9)
    const shiftsToAlign = useMemo(() => displayedShifts.filter(s => {
        if (!s.endTime) return false;
        const durH = (new Date(s.endTime) - new Date(s.startTime)) / 3600000;
        if (durH <= 6) return false;
        const st = new Date(s.startTime);
        return !(st.getHours() === 9 && st.getMinutes() === 0 && Math.abs(durH - 24) < 0.02);
    }), [displayedShifts]);
    const handleAlignShifts = () => {
        if (!shiftsToAlign.length) return;
        if (!window.confirm(t('alignConfirm').replace('{n}', shiftsToAlign.length))) return;
        shiftsToAlign.forEach(s => onAdminUpdateShift(s.id, { startTime: s.startTime, endTime: s.endTime }));
    };

    const handleExportExcel = () => {
        const rows = displayedShifts.map(s => {
            const staff = (users.find(u=>u.id===s.staffId || (s.staffLogin && u.login===s.staffLogin)))?.name || s.staffName || '?';
            const start = new Date(s.startTime), end = s.endTime ? new Date(s.endTime) : null;
            const hours = end ? ((end-start)/3600000).toFixed(1) : '—';
            const salary = end ? shiftSalary(s) : 0;
            return `<tr><td>${staff}</td><td>${HOSTELS[s.hostelId]?.name||s.hostelId}</td><td>${start.toLocaleDateString('ru')}</td><td>${start.toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})}</td><td>${end?end.toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'}):'—'}</td><td>${hours}</td><td>${fmtDays(shiftDays(s))}</td><td>${salary.toLocaleString()}</td></tr>`;
        }).join('');
        const html = `<html><head><meta charset="UTF-8"></head><body><table border="1" style="border-collapse:collapse"><thead><tr><th>${t('employee')}</th><th>${t('expHostel')}</th><th>${t('date')}</th><th>${t('start')}</th><th>${t('endWord')}</th><th>${t('workedHours')}</th><th>${t('sutkiLabel')}</th><th>${t('salary')}</th></tr></thead><tbody>${rows}<tr><td colspan="7" style="text-align:right;font-weight:bold">${t('total')}:</td><td><b>${fmt(kpi.totalSal)}</b></td></tr></tbody></table></body></html>`;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([html],{type:'application/vnd.ms-excel'}));
        a.download = 'Shifts.xls'; a.click();
    };

    const MONTHS_SHORT = t('monthsShort');
    const WDAYS = t('weekdaysShort');
    const VIEWS = [
        { id: 'grid', Icon: LayoutDashboard, label: t('gridView') },
        { id: 'list', Icon: FileText, label: t('listView') },
        { id: 'salary', Icon: Wallet, label: t('salaryShort') },
    ];
    const cashierName = filterCashierId ? (users.find(u => u.id === filterCashierId)?.name || '') : '';
    const periodLabel = `${fmtDate(dateRange.start)} — ${fmtDate(dateRange.end)}`;
    const initial = (n) => (n || '?').trim().charAt(0).toUpperCase();

    return (
        <div className="sh space-y-4">
            {/* Заголовок экрана — как у остальных экранов новой темы */}
            <div className="flex items-center gap-3 flex-wrap">
                <span className="sh-tile"><Clock size={20}/></span>
                <div className="min-w-0">
                    <h1 className="text-xl md:text-2xl font-black text-slate-800 leading-tight">{t('shifts')}</h1>
                    <div className="text-xs font-semibold text-slate-400">
                        {isAdmin ? `${periodLabel}${cashierName ? ` · ${cashierName}` : ''}` : (currentUser.name || '')}
                    </div>
                </div>
            </div>

            {/* Кассир: своя смена */}
            {!isAdmin && (
                <div className={`sh-card sh-me ${myActiveShift ? 'is-on' : ''}`}>
                    <span className="sh-me-ico">{myActiveShift ? <Briefcase size={22}/> : <Power size={22}/>}</span>
                    <div className="flex-1 min-w-0">
                        <div className="font-black text-slate-800 text-lg leading-tight">{myActiveShift ? t('shiftActiveNow') : t('shiftNotStarted')}</div>
                        {myActiveShift && <div className="text-sm sh-green-ink font-semibold mt-0.5">{t('shiftStartedAt')} {fmtTime(myActiveShift.startTime)} · {fmtDate(myActiveShift.startTime)}</div>}
                        {myActiveShift?.handedFromName && (
                            <div className="text-xs sh-green-ink font-bold mt-0.5 inline-flex items-center gap-1"><FileSignature size={13}/> {t('acceptedFrom')} {myActiveShift.handedFromName} {t('shiftSalaryHalf')}</div>
                        )}
                    </div>
                    {!myActiveShift ? (
                        <button onClick={() => onStartShift(hostelId)} className="sh-btn sh-btn-primary sh-btn-lg">
                            <Power size={18}/> {t('startShift')}
                        </button>
                    ) : (
                        <div className="flex items-center gap-3 flex-wrap">
                            <span className="text-xs text-slate-400 font-semibold">{t('transferInCloseWindow')}</span>
                            <button onClick={onEndShift} className="sh-btn sh-btn-danger sh-btn-lg">
                                <LogOut size={16}/> {t('finishShift')}
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* Показатели */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                    { Icon: CalendarDays, label: t('sutkiLabel'), value: fmtDays(kpi.sutki), sub: t('shiftsForPeriod').replace('{n}', kpi.count), tone: 'green' },
                    { Icon: Wallet, label: t('salaryAccrued'), value: fmt(kpi.totalSal), sub: t('forPeriod'), tone: 'green' },
                    { Icon: CheckCircle2, label: t('paidOut'), value: fmt(kpi.salaryPaid), sub: t('salaryPlusAdvance'), tone: 'green' },
                    { Icon: Scale, label: t('remainingToPay'), value: fmt(kpi.salaryDue), sub: kpi.salaryDue > 0 ? t('needToPay') : t('closedLabel'), tone: kpi.salaryDue > 0 ? 'red' : 'muted' },
                ].map(c => (
                    <div key={c.label} className={`sh-card sh-kpi tone-${c.tone}`}>
                        <div className="flex items-center gap-2.5">
                            <span className="sh-kpi-ico"><c.Icon size={16}/></span>
                            <span className="sh-label">{c.label}</span>
                        </div>
                        <div className="sh-kpi-val tabular-nums">{c.value}</div>
                        <div className="text-xs text-slate-400">{c.sub}</div>
                    </div>
                ))}
            </div>

            {/* Приход за период */}
            {kpi.totalInc > 0 && (
                <div className="sh-card flex items-center flex-wrap gap-2.5 px-4 py-3">
                    <div className="flex items-center gap-2 mr-2">
                        <span className="sh-kpi-ico"><Banknote size={15}/></span>
                        <span className="sh-label">{t('incomeForPeriod')}</span>
                    </div>
                    {[
                        [kpi.totalCash, t('cash')], [kpi.totalCard, t('cardShort')], [kpi.totalQR, t('qr')], [kpi.totalTransfer, t('transferIncome')],
                    ].filter(([v]) => v > 0).map(([v, l]) => (
                        <span key={l} className="sh-chip"><span className="text-slate-400">{l}</span> <b className="text-slate-800 tabular-nums">{fmt(v)}</b></span>
                    ))}
                    <span className="ml-auto sh-chip sh-chip-green"><span>{t('total')}</span> <b className="tabular-nums">{fmt(kpi.totalInc)}</b></span>
                </div>
            )}

            {/* Панель управления */}
            <div className="sh-card px-3 py-2.5 flex flex-col lg:flex-row lg:items-center gap-2.5">
                <div className="sh-seg" role="tablist">
                    {VIEWS.map(({ id, Icon, label }) => (
                        <button key={id} role="tab" aria-selected={view === id} className={view === id ? 'is-on' : ''} onClick={() => setView(id)}>
                            <Icon size={14}/> {label}
                        </button>
                    ))}
                </div>
                {isAdmin && (
                    <div className="flex items-center gap-2 flex-wrap">
                        <div className="sh-field">
                            <CalendarDays size={14} className="text-slate-400 shrink-0"/>
                            <input type="date" value={dateRange.start} onChange={e => setDateRange(r=>({...r, start:e.target.value}))}/>
                            <span className="text-slate-300">—</span>
                            <input type="date" value={dateRange.end} onChange={e => setDateRange(r=>({...r, end:e.target.value}))}/>
                        </div>
                        <div className="sh-field">
                            <Users size={14} className="text-slate-400 shrink-0"/>
                            <select value={filterCashierId} onChange={e => setFilterCashierId(e.target.value)}>
                                <option value="">{t('allStaff')}</option>
                                {users.filter(u=>u.role==='cashier' && !u.deleted).map(u=><option key={u.id} value={u.id}>{u.name}</option>)}
                            </select>
                        </div>
                    </div>
                )}
                {isAdmin && (
                    <div className="flex items-center gap-2 lg:ml-auto flex-wrap">
                        {editingRate ? (
                            <div className="sh-field sh-field-on">
                                <span className="text-[10px] font-bold sh-green-ink uppercase">{t('ratePerDay')}</span>
                                <input type="number" autoFocus value={rateDraft} onChange={e=>setRateDraft(e.target.value.replace(/[^0-9]/g,''))}
                                    onKeyDown={e=>{ if(e.key==='Enter') saveDailyRate(); if(e.key==='Escape') setEditingRate(false); }}
                                    className="w-24 tabular-nums" />
                                <button onClick={saveDailyRate} className="sh-btn sh-btn-primary sh-btn-xs">OK</button>
                            </div>
                        ) : (
                            <button onClick={()=>{ setRateDraft(String(dailyRate)); setEditingRate(true); }} title={t('ratePerDayTitle')} className="sh-btn sh-btn-ghost">
                                <Wallet size={14}/> <span className="tabular-nums">{dailyRate.toLocaleString('ru-RU')}</span>{t('perDayShort')}
                            </button>
                        )}
                        {shiftsToAlign.length > 0 && (
                            <button onClick={handleAlignShifts} title={t('alignShiftsTitle')} className="sh-btn sh-btn-ghost sh-btn-green">
                                <AlarmClock size={14}/> {t('alignShifts9')} <span className="sh-count">{shiftsToAlign.length}</span>
                            </button>
                        )}
                        {ghostShifts.length > 0 && (
                            <button onClick={handleCleanGhosts} title={t('ghostShiftsTitle').replace('{n}', GHOST_MAX_MIN)} className="sh-btn sh-btn-ghost sh-btn-orange">
                                <Trash2 size={14}/> {t('shortShifts')} <span className="sh-count">{ghostShifts.length}</span>
                            </button>
                        )}
                        <button onClick={handleExportExcel} className="sh-btn sh-btn-ghost">
                            <FileSpreadsheet size={14}/> Excel
                        </button>
                        <button onClick={() => { setEditingShift(null); setShiftForm({staffId:users.filter(u=>u.role==='cashier' && !u.deleted)[0]?.id||'',startTime:'',endTime:'',hostelId:'hostel1'}); setIsAddModalOpen(true); }}
                            className="sh-btn sh-btn-primary">
                            <Plus size={15}/> {t('add')}
                        </button>
                    </div>
                )}
            </div>

            {/* Шахматка */}
            {view === 'grid' && (() => {
                const nowH = new Date().getHours();
                const currentHalf = nowH >= 9 && nowH < 21 ? 0 : 1;
                const STICKY = { width: 60, minWidth: 60, maxWidth: 60, boxSizing: 'border-box' };
                const SAL = { width: 150, minWidth: 150, maxWidth: 150, boxSizing: 'border-box' };
                const DUE = { width: 110, minWidth: 110, maxWidth: 110, boxSizing: 'border-box' };
                return (
                    <div className="sh-card overflow-hidden">
                        <div className="overflow-x-auto" ref={gridScrollRef}>
                            <table className="sh-grid w-full" style={{minWidth: 140 + gridDays.length*42}}>
                                <thead>
                                    <tr>
                                        <th className="sh-sticky-l sh-th text-left px-4" style={{minWidth:140, width:140}} rowSpan={2}>{t('employee')}</th>
                                        {gridDays.map(d => {
                                            const str = ymdLocal(d);
                                            const isToday = str === todayStr;
                                            const isWknd = d.getDay()===0 || d.getDay()===6;
                                            return (
                                                <th key={str} colSpan={2} style={{width:42, minWidth:42}}
                                                    className={`sh-day ${isToday ? 'is-today' : isWknd ? 'is-wknd' : ''}`}>
                                                    <span className="sh-day-wd">{WDAYS[d.getDay()]}</span>
                                                    <span className="sh-day-n">{d.getDate()}</span>
                                                    {d.getDate()===1 && <span className="sh-day-m">{MONTHS_SHORT[d.getMonth()]}</span>}
                                                </th>
                                            );
                                        })}
                                        <th className="sh-sticky-r sh-th text-center px-2 sh-sep-l" style={{...STICKY, right:260}} rowSpan={2}>{t('sutkiLabel')}</th>
                                        <th className="sh-sticky-r sh-th text-right px-2" style={{...SAL, right:110}} rowSpan={2}>{t('accrued')}</th>
                                        <th className="sh-sticky-r sh-th text-right px-3" style={{...DUE, right:0}} rowSpan={2}>{t('remaining')}</th>
                                    </tr>
                                    <tr>
                                        {gridDays.map(d => {
                                            const str = ymdLocal(d);
                                            const isToday = str === todayStr;
                                            return [0, 1].map(half => (
                                                <th key={`${str}_${half}`} style={{width:21, minWidth:21}}
                                                    className={`sh-half ${half ? 'sh-half-n' : ''} ${isToday && currentHalf===half ? 'is-now' : isToday ? 'is-today' : ''}`}>
                                                    {half ? <Moon size={10}/> : <Sun size={10}/>}
                                                </th>
                                            ));
                                        })}
                                    </tr>
                                </thead>
                                <tbody>
                                    {staffList.map((staff, si) => {
                                        const staffShifts = shiftMap[staff.id] || {};
                                        const staffCounted = displayedShifts.filter(s=>s.staffId===staff.id && effShiftRange(s));
                                        const totalS = staffCounted.reduce((sum,s)=>sum+shiftSalary(s),0);
                                        // «Сутки» — с учётом половинок: две подмены по 50% = 1 сутки
                                        const fullShifts = staffCounted.reduce((sum,s)=>sum+shiftDays(s),0);
                                        const paidS = paidByStaff[staff.id] || 0;
                                        const dueS = totalS - paidS;
                                        const hasActive = displayedShifts.some(s=>s.staffId===staff.id&&!s.endTime);
                                        return (
                                            <tr key={staff.id} className={si % 2 === 1 ? 'sh-alt' : ''}>
                                                <td className="sh-sticky-l px-4 py-2">
                                                    <div className="flex items-center gap-2.5">
                                                        <span className={`sh-ava ${hasActive ? 'is-on' : ''}`}>{initial(staff.name)}</span>
                                                        <div className="min-w-0">
                                                            <div className="text-sm font-bold text-slate-800 leading-tight truncate" style={{maxWidth:90}}>{staff.name}</div>
                                                            <div className="text-[10px] text-slate-400 truncate" style={{maxWidth:90}}>{HOSTELS[staff.hostelId]?.name}</div>
                                                        </div>
                                                    </div>
                                                </td>
                                                {(() => {
                                                    const allKeys = gridDays.flatMap(d => [0,1].map(h => `${ymdLocal(d)}_${h}`));
                                                    const CELL_W = 21;
                                                    return gridDays.flatMap(d => {
                                                        const dayStr  = ymdLocal(d);
                                                        const isToday = dayStr===todayStr;
                                                        return [0,1].map(half => {
                                                            const cellKey  = `${dayStr}_${half}`;
                                                            const cellInfo = staffShifts[cellKey];
                                                            const cls = `sh-cell ${half ? 'sh-cell-n' : ''} ${isToday && currentHalf===half ? 'is-now' : isToday ? 'is-today' : ''}`;
                                                            if (!cellInfo || !cellInfo.isStart) return <td key={cellKey} className={cls} style={{width:CELL_W}}/>;

                                                            const { shift: s, colspan: rawColspan } = cellInfo;
                                                            const startIdx = allKeys.indexOf(cellKey);
                                                            const colspan = Math.min(rawColspan, allKeys.length - startIdx);
                                                            const active = !s.endTime;
                                                            const shiftH = s.endTime ? (new Date(s.endTime)-new Date(s.startTime))/3600000 : (new Date()-new Date(s.startTime))/3600000;
                                                            const effR = effShiftRange(s);
                                                            const effSal = effR ? shiftSalary(s) : 0;
                                                            const half5050 = isShared(s);
                                                            const kind = active ? 'active' : half5050 ? 'half' : shiftH >= 6 ? 'full' : 'short';
                                                            return (
                                                                <td key={cellKey} className={cls} style={{width:CELL_W, overflow:'visible'}}>
                                                                    <div onClick={() => openEdit(s)}
                                                                        onMouseEnter={(e)=>{ const r=e.currentTarget.getBoundingClientRect(); setHoveredCell({ x:r.left+r.width/2, y:r.top, name: (users.find(u=>u.id===s.staffId)?.name)||staff.name, line1: `${fmtTime(s.startTime)} – ${s.endTime?fmtTime(s.endTime):t('nowLabel')}`, line2: `${shiftH.toFixed(1)}${t('hoursSuffix')} · ${fmt(effSal)} ${t('sumWord')}${half5050 ? ' · ½ 50/50' : ''}${active && effR ? ` ${t('inProgress')}` : ''}` }); }}
                                                                        onMouseLeave={()=>setHoveredCell(null)}
                                                                        className={`sh-bar sh-bar-${kind}`} style={{ width: colspan * CELL_W - 4 }}>
                                                                        {kind === 'active' ? <Briefcase size={14}/> : kind === 'half' ? '½' : kind === 'full' ? <Check size={15} strokeWidth={2.6}/> : `${shiftH.toFixed(0)}${t('hoursSuffix')}`}
                                                                    </div>
                                                                </td>
                                                            );
                                                        });
                                                    });
                                                })()}
                                                <td className="sh-sticky-r text-center px-2 sh-sep-l" style={{...STICKY, right:260}}>
                                                    <div className="text-base font-black text-slate-700 tabular-nums">{fmtDays(fullShifts)}</div>
                                                </td>
                                                <td className="sh-sticky-r text-right px-2" style={{...SAL, right:110}}>
                                                    <div className="text-sm font-black text-slate-800 tabular-nums">{fmt(totalS)}</div>
                                                    {paidS > 0 && <div className="text-[10px] sh-green-ink font-semibold tabular-nums">{t('paidShort')} {fmt(paidS)}</div>}
                                                </td>
                                                <td className="sh-sticky-r text-right px-3" style={{...DUE, right:0}}>
                                                    {dueS > 0 ? <span className="sh-due tabular-nums">{fmt(dueS)}</span> : <Check size={15} className="sh-ok ml-auto"/>}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                    <tr className="sh-total">
                                        <td className="sh-sticky-l px-4 py-2.5 sh-label">{t('total')}</td>
                                        {gridDays.map(d => {
                                            const dayStr = ymdLocal(d);
                                            return [0,1].map(half => {
                                                const cellKey = `${dayStr}_${half}`;
                                                const cnt = staffList.filter(st => !!(shiftMap[st.id]||{})[cellKey]).length;
                                                return (
                                                    <td key={cellKey} className={`sh-cell ${half ? 'sh-cell-n' : ''} text-center`}>
                                                        {cnt > 0 && <span className="text-[10px] font-black text-slate-500">{cnt}</span>}
                                                    </td>
                                                );
                                            });
                                        })}
                                        <td className="sh-sticky-r text-center px-2 sh-sep-l" style={{...STICKY, right:260}}>
                                            <div className="text-base font-black text-slate-700 tabular-nums">{fmtDays(kpi.sutki)}</div>
                                        </td>
                                        <td className="sh-sticky-r text-right px-2" style={{...SAL, right:110}}>
                                            <div className="text-sm font-black text-slate-800 tabular-nums">{fmt(kpi.totalSal)}</div>
                                        </td>
                                        <td className="sh-sticky-r text-right px-3" style={{...DUE, right:0}}>
                                            {kpi.salaryDue > 0 ? <span className="sh-due tabular-nums">{fmt(kpi.salaryDue)}</span> : <Check size={15} className="sh-ok ml-auto"/>}
                                        </td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                        <div className="sh-legend">
                            <span><i className="sh-bar sh-bar-active sh-bar-mini"><Briefcase size={11}/></i>{t('activeLegend')}</span>
                            <span><i className="sh-bar sh-bar-full sh-bar-mini"><Check size={12} strokeWidth={2.6}/></i>{t('sutkiShiftLegend')}</span>
                            <span><i className="sh-bar sh-bar-half sh-bar-mini">½</i>{t('halfLegend')}</span>
                            <span><i className="sh-bar sh-bar-short sh-bar-mini">ч</i>{t('shortLegend')}</span>
                            <span className="ml-auto italic text-slate-400">{t('clickToEdit')}</span>
                        </div>
                        {hoveredCell && (
                            <div className="sh-tip" style={{ left:hoveredCell.x, top:hoveredCell.y-10 }}>
                                <div className="font-bold text-slate-800">{hoveredCell.name}</div>
                                <div className="text-slate-500 tabular-nums">{hoveredCell.line1}</div>
                                <div className="sh-green-ink font-semibold">{hoveredCell.line2}</div>
                            </div>
                        )}
                    </div>
                );
            })()}

            {/* Список */}
            {view === 'list' && (
                <div className="sh-card overflow-hidden">
                    {displayedShifts.length === 0 ? (
                        <div className="sh-empty"><Clock size={32}/><p>{t('noShiftsForPeriod')}</p></div>
                    ) : (
                        <div>
                            {displayedShifts.map(s => {
                                const staff = users.find(u=>u.id===s.staffId);
                                const active = !s.endTime;
                                const hours  = s.endTime ? (new Date(s.endTime)-new Date(s.startTime))/3600000 : null;
                                const effR   = effShiftRange(s);
                                const salary = effR ? shiftSalary(s) : null;
                                const partnerName = s.handedToName || s.handedFromName || s.sharedWithName || null;
                                const st = new Date(s.startTime).getTime();
                                const en = s.endTime ? new Date(s.endTime).getTime() : Date.now();
                                const shiftPay = (payTimesByStaff.get(s.staffId) || [])
                                    .filter(x => x.t >= st && x.t <= en).map(x => x.p);
                                const sCash = shiftPay.reduce((a,p)=>a+(p.cash!==undefined?parseInt(p.cash)||0:p.method==='cash'?parseInt(p.amount)||0:0),0);
                                const sCard = shiftPay.reduce((a,p)=>a+(p.card!==undefined?parseInt(p.card)||0:p.method==='card'?parseInt(p.amount)||0:0),0);
                                const sQR   = shiftPay.reduce((a,p)=>a+(p.qr!==undefined?parseInt(p.qr)||0:p.method==='qr'?parseInt(p.amount)||0:0),0);
                                const sTotal = sCash + sCard + sQR;
                                return (
                                    <div key={s.id} className="sh-row group">
                                        <span className={`sh-ava ${active ? 'is-on' : ''}`}>{initial(staff?.name)}</span>
                                        <div className="min-w-0 flex-1">
                                            <div className="text-sm font-bold text-slate-800 truncate">
                                                {staff?.name || '—'}<span className="text-[11px] font-medium text-slate-400"> · {HOSTELS[s.hostelId]?.name}</span>
                                            </div>
                                            <div className="text-[11px] text-slate-500 flex items-center gap-x-2.5 gap-y-0.5 flex-wrap mt-0.5">
                                                <span className="inline-flex items-center gap-1 font-semibold"><CalendarDays size={11}/>{fmtDate(s.startTime)}</span>
                                                <span className="tabular-nums">{fmtTime(s.startTime)}–{active ? '…' : fmtTime(s.endTime)}</span>
                                                {hours !== null && <span className="text-slate-400 tabular-nums">{hours.toFixed(1)}{t('hoursSuffix')}</span>}
                                                {sTotal > 0 && <span className="sh-green-ink font-semibold tabular-nums">{t('cashRegister')} {fmt(sTotal)}</span>}
                                                {isShared(s) && <span className="sh-pill">½ 50/50{partnerName ? ` · ${partnerName}` : ''}</span>}
                                                {active && <span className="sh-pill sh-pill-on">● {t('nowLabel')}</span>}
                                            </div>
                                        </div>
                                        <div className="text-right shrink-0 w-24">
                                            <div className="text-sm font-black text-slate-800 tabular-nums">{salary !== null ? fmt(salary) : '…'}</div>
                                            <div className="sh-label" style={{fontSize:9}}>{t('salaryShort')}</div>
                                        </div>
                                        {isAdmin && (
                                            <div className="flex items-center gap-0.5 shrink-0">
                                                {onOpenTimeline && active && (
                                                    <button onClick={() => onOpenTimeline(s)} title={t('ctlOpenTimeline')} className="sh-icon-btn"><Activity size={15}/></button>
                                                )}
                                                {active && (
                                                    <button onClick={() => onAdminUpdateShift(s.id, { endTime: new Date().toISOString() })} title={t('closeShiftTitle')} className="sh-icon-btn sh-icon-red"><Power size={15}/></button>
                                                )}
                                                {!active && (isShared(s)
                                                    ? <button onClick={() => doUnsplit(s)} title={t('cancelSplitTitle')} className="sh-icon-btn is-on font-black">½</button>
                                                    : <button onClick={() => startSplit(s)} title={t('splitShiftTitle')} className="sh-icon-btn font-black">½</button>
                                                )}
                                                <button onClick={() => openEdit(s)} title={t('changeTitle')} className="sh-icon-btn sh-hover-only"><Edit size={15}/></button>
                                                <button onClick={() => handleDeleteShift(s)} title={t('deleteShiftTitle')} className="sh-icon-btn sh-icon-red sh-hover-only"><Trash2 size={15}/></button>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                            <div className="sh-foot">
                                <span className="mr-auto">{displayedShifts.length} {t('recordsWord')} · {fmtDays(kpi.sutki)} {t('sutShort')}</span>
                                <span>{t('accrued')}: <b className="text-slate-800 tabular-nums">{fmt(kpi.totalSal)}</b></span>
                                <span>{t('paidOut')}: <b className="sh-green-ink tabular-nums">{fmt(kpi.salaryPaid)}</b></span>
                                <span>{t('remaining')}: {kpi.salaryDue > 0 ? <b className="sh-due tabular-nums">{fmt(kpi.salaryDue)}</b> : <b className="text-slate-400">✓</b>}</span>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Зарплата — помесячно */}
            {view === 'salary' && (
                <div className="space-y-4">
                    {monthlySalary.length === 0 ? (
                        <div className="sh-card sh-empty">
                            <Wallet size={32}/>
                            <p className="font-semibold">{t('noFinishedShifts')}</p>
                            <p className="text-xs">{t('expandDateRange')}</p>
                        </div>
                    ) : monthlySalary.map(({ ym, rows, tot }) => {
                        const [y, m] = ym.split('-');
                        const monthName = t('monthsFull')[parseInt(m) - 1];
                        return (
                            <div key={ym} className="sh-card overflow-hidden">
                                <div className="sh-card-head">
                                    <span className="flex items-center gap-2.5"><span className="sh-kpi-ico"><CalendarDays size={15}/></span><span className="font-black text-slate-800">{monthName} {y}</span></span>
                                    <span className="sh-chip"><span className="text-slate-400">{t('rateLabel')}</span> <b className="text-slate-700 tabular-nums">{dailyRate.toLocaleString('ru-RU')}{t('perDayShort')}</b></span>
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm sh-table">
                                        <thead>
                                            <tr>
                                                <th className="text-left px-5">{t('cashier')}</th>
                                                <th className="text-right px-3">{t('sutkiLabel')}</th>
                                                <th className="text-right px-3">{t('accrued')}</th>
                                                <th className="text-right px-3">{t('paidOut')}</th>
                                                <th className="text-right px-5">{t('remaining')}</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {rows.map(r => (
                                                <tr key={r.id}>
                                                    <td className="text-left px-5">
                                                        <span className="flex items-center gap-2.5"><span className="sh-ava">{initial(r.name)}</span><b className="text-slate-700">{r.name}</b></span>
                                                    </td>
                                                    <td className="text-right px-3 text-slate-500 tabular-nums">{fmtDays(r.days)}</td>
                                                    <td className="text-right px-3 font-semibold text-slate-800 tabular-nums">{fmt(r.earned)}</td>
                                                    <td className="text-right px-3 sh-green-ink font-semibold tabular-nums">{fmt(r.taken)}</td>
                                                    <td className="text-right px-5">
                                                        <div className="flex items-center justify-end gap-2">
                                                            {r.remaining > 0 ? <span className="sh-due tabular-nums">{fmt(r.remaining)}</span> : <Check size={15} className="sh-ok"/>}
                                                            {r.remaining > 0 && isAdmin && onPaySalary && (
                                                                <button onClick={() => { if (window.confirm(t('payoutConfirm').replace('{amount}', fmt(r.remaining)).replace('{name}', r.name))) onPaySalary({ staffId: r.id, amount: r.remaining, comment: t('salaryComment').replace('{name}', r.name).replace('{month}', monthName).replace('{year}', y) }); }}
                                                                    className="sh-btn sh-btn-primary sh-btn-xs">{t('payout')}</button>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                        <tfoot>
                                            <tr>
                                                <td className="text-left px-5 sh-label">{t('totalUpper')}</td>
                                                <td className="text-right px-3 font-black text-slate-600 tabular-nums">{fmtDays(tot.days)}</td>
                                                <td className="text-right px-3 font-black text-slate-800 tabular-nums">{fmt(tot.earned)}</td>
                                                <td className="text-right px-3 font-black sh-green-ink tabular-nums">{fmt(tot.taken)}</td>
                                                <td className="text-right px-5">{tot.remaining > 0 ? <span className="sh-due tabular-nums">{fmt(tot.remaining)}</span> : <Check size={15} className="sh-ok ml-auto"/>}</td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>
                            </div>
                        );
                    })}
                    <p className="text-[11px] text-slate-400 text-center">{t('salaryFormula')}</p>
                </div>
            )}

            {/* Сейчас на смене — для админа */}
            {isAdmin && (() => {
                const activeShifts = shifts.filter(s => !s.endTime);
                if (!activeShifts.length) return null;
                const resolveList = allUsers || users;
                return (
                    <div className="sh-card overflow-hidden">
                        <div className="sh-card-head">
                            <span className="flex items-center gap-2"><span className="sh-live"/><span className="font-black text-slate-700 text-sm">{t('nowOnShift')}</span></span>
                            <span className="sh-count sh-count-green">{activeShifts.length}</span>
                        </div>
                        <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {activeShifts.map(s => {
                                const staff = resolveList.find(u => u.id === s.staffId || (s.staffLogin && u.login === s.staffLogin));
                                const hoursGone = ((Date.now() - new Date(s.startTime)) / 3600000).toFixed(1);
                                const isOrphaned = !staff;
                                const displayName = staff?.name || s.staffName || t('deletedUser');
                                return (
                                    <div key={s.id} className={`sh-now ${isOrphaned ? 'is-warn' : ''}`}>
                                        <span className={`sh-ava sh-ava-lg ${isOrphaned ? 'is-warn' : 'is-on'}`}>{isOrphaned ? <AlertTriangle size={16}/> : initial(displayName)}</span>
                                        <div className="flex-1 min-w-0">
                                            <div className="text-sm font-bold truncate text-slate-800">{displayName}</div>
                                            <div className="text-[11px] text-slate-400 truncate">
                                                {HOSTELS[s.hostelId]?.name} · {t('sinceLabel')} {fmtTime(s.startTime)} {fmtDate(s.startTime)} · <b className="sh-green-ink tabular-nums">{hoursGone}{t('hoursSuffix')}</b>
                                            </div>
                                            {isOrphaned && <div className="text-[10px] font-bold sh-orange-ink">{t('blocksCashierLogin')}</div>}
                                        </div>
                                        <button onClick={() => onAdminUpdateShift(s.id, { endTime: new Date().toISOString() })} className="sh-btn sh-btn-danger sh-btn-sm">
                                            <Power size={12}/> {t('close')}
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                );
            })()}

            {/* Выбор напарника для деления смены 50/50 (когда кандидатов больше одного) */}
            {splitFor && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 p-4" onClick={(e)=>{ if (e.target === e.currentTarget) setSplitFor(null); }}>
                    <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden sh-modal">
                        <div className="sh-modal-head">
                            <span className="sh-tile sh-tile-sm">½</span>
                            <div className="flex-1 min-w-0">
                                <div className="font-black text-slate-800">{t('splitShift5050')}</div>
                                <div className="text-xs text-slate-400 font-semibold truncate">
                                    {splitFor.staffName || users.find(u=>u.id===splitFor.staffId)?.name || '—'} · {fmtDate(splitFor.startTime)}
                                </div>
                            </div>
                            <button onClick={()=>setSplitFor(null)} className="sh-icon-btn"><X size={18}/></button>
                        </div>
                        <div className="p-4 space-y-2">
                            <p className="text-xs text-slate-500">{t('splitWithWhom')}</p>
                            {splitCandidates(splitFor).map(u => (
                                <button key={u.id} onClick={() => { onAdminSplitShift?.(splitFor, u.id); setSplitFor(null); }} className="sh-pick">
                                    <span className="sh-ava">{initial(u.name || u.login)}</span>
                                    <span className="font-bold text-slate-700 text-sm flex-1 text-left">{u.name || u.login}</span>
                                    <span className="text-[11px] text-slate-400">{HOSTELS[u.hostelId]?.name}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* Добавить / изменить смену */}
            {isAddModalOpen && (() => {
                const previewH = shiftForm.startTime && shiftForm.endTime
                    ? ((new Date(shiftForm.endTime)-new Date(shiftForm.startTime))/3600000) : null;
                const previewSal = previewH && previewH > 0
                    ? calcSalary(new Date(shiftForm.startTime).toISOString(), new Date(shiftForm.endTime).toISOString()) : null;
                const setTimeOnDate = (dtLocalStr, hh, mm) => {
                    if (!dtLocalStr) { const now = new Date(); now.setHours(hh, mm, 0, 0); return getLocalDatetimeString(now); }
                    const d = new Date(dtLocalStr); d.setHours(hh, mm, 0, 0); return getLocalDatetimeString(d);
                };
                const setEndAuto = () => {
                    if (!shiftForm.startTime) return;
                    const d = new Date(shiftForm.startTime); d.setTime(d.getTime() + 24*3600*1000);
                    setShiftForm(f=>({...f, endTime: getLocalDatetimeString(d)}));
                };
                const staffUser = users.find(u=>u.id===shiftForm.staffId);
                // Обычная функция, а не компонент: поле ввода не пересоздаётся при каждом нажатии
                const timeBlock = ({ label, extra, value, onChange, quick, plus24 }) => (
                    <div className="sh-block">
                        <div className="flex items-center justify-between mb-2">
                            <label className="sh-label">{label} {extra && <span className="font-normal normal-case tracking-normal text-slate-400">{extra}</span>}</label>
                            <div className="flex gap-1">
                                {[['09:00',9,0],['21:00',21,0]].map(([l,hh,mm])=>(
                                    <button key={l} type="button" onClick={()=>quick(hh,mm)} className="sh-quick">{l}</button>
                                ))}
                                {plus24 && <button type="button" onClick={plus24} title={t('setEnd24Title')} className="sh-quick">+24ч</button>}
                            </div>
                        </div>
                        <input type="datetime-local" className="sh-input tabular-nums" value={value} onChange={onChange}/>
                    </div>
                );
                return (
                    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 p-4" onClick={(e)=>{ if (e.target === e.currentTarget) setIsAddModalOpen(false); }}>
                        <div className="bg-white rounded-2xl w-full max-w-lg overflow-hidden sh-modal">
                            <div className="sh-modal-head">
                                <span className="sh-tile sh-tile-sm">{editingShift ? <Edit size={18}/> : <Plus size={18}/>}</span>
                                <div className="flex-1 min-w-0">
                                    <div className="font-black text-slate-800">{editingShift ? t('editShiftTitle') : t('newShiftTitle')}</div>
                                    {staffUser && <div className="text-xs text-slate-400 font-semibold truncate">{staffUser.name} · {HOSTELS[shiftForm.hostelId]?.name}</div>}
                                </div>
                                <button onClick={()=>setIsAddModalOpen(false)} className="sh-icon-btn"><X size={18}/></button>
                            </div>
                            <div className="p-5 space-y-3">
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="sh-label block mb-1.5">{t('employee')}</label>
                                        <select className="sh-input font-semibold" value={shiftForm.staffId} onChange={e=>setShiftForm(f=>({...f,staffId:e.target.value}))}>
                                            {users.filter(u=>u.role==='cashier' && !u.deleted).map(u=><option key={u.id} value={u.id}>{u.name}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="sh-label block mb-1.5">{t('expHostel')}</label>
                                        <select className="sh-input font-semibold" value={shiftForm.hostelId} onChange={e=>setShiftForm(f=>({...f,hostelId:e.target.value}))}>
                                            {Object.keys(HOSTELS).map(k=><option key={k} value={k}>{HOSTELS[k].name}</option>)}
                                        </select>
                                    </div>
                                </div>
                                {timeBlock({ label: t('shiftStart'), value: shiftForm.startTime,
                                    onChange: e=>setShiftForm(f=>({...f,startTime:e.target.value})),
                                    quick: (hh,mm)=>setShiftForm(f=>({...f,startTime:setTimeOnDate(f.startTime,hh,mm)})) })}
                                {timeBlock({ label: t('shiftEnd'), extra: t('optionalLabel'), value: shiftForm.endTime,
                                    onChange: e=>setShiftForm(f=>({...f,endTime:e.target.value})),
                                    quick: (hh,mm)=>setShiftForm(f=>({...f,endTime:setTimeOnDate(f.endTime||f.startTime,hh,mm)})),
                                    plus24: setEndAuto })}

                                {previewH !== null && previewH > 0 && (
                                    <div className="sh-preview">
                                        <div><div className="sh-preview-val tabular-nums">{previewH.toFixed(1)}{t('hoursSuffix')}</div><div className="sh-label">{t('workedLabel')}</div></div>
                                        <span className="sh-preview-sep"/>
                                        <div><div className="sh-preview-val tabular-nums">{fmt(previewSal)}</div><div className="sh-label">{t('salaryLower')}</div></div>
                                    </div>
                                )}
                                {previewH !== null && previewH <= 0 && (
                                    <div className="sh-warn"><AlertTriangle size={15}/> {t('endBeforeStart')}</div>
                                )}

                                <div className="flex gap-2 pt-1">
                                    <button onClick={()=>setIsAddModalOpen(false)} className="btn-cancel sh-btn sh-btn-ghost sh-btn-lg flex-1 justify-center">{t('cancel')}</button>
                                    <button onClick={handleSaveShift} className="sh-btn sh-btn-primary sh-btn-lg flex-[2] justify-center">
                                        {editingShift ? <><Check size={16}/> {t('saveChanges')}</> : <><Plus size={16}/> {t('addShift')}</>}
                                    </button>
                                </div>
                                {editingShift && isAdmin && (
                                    <div className="flex gap-2">
                                        {editingShift.endTime && (isShared(editingShift)
                                            ? <button onClick={()=>{ setIsAddModalOpen(false); doUnsplit(editingShift); }} className="sh-btn sh-btn-ghost sh-btn-green flex-1 justify-center">½ {t('cancelSplitTitle')}</button>
                                            : <button onClick={()=>{ setIsAddModalOpen(false); startSplit(editingShift); }} className="sh-btn sh-btn-ghost flex-1 justify-center">½ {t('splitShiftTitle')}</button>
                                        )}
                                        <button onClick={()=>handleDeleteShift(editingShift)} className="sh-btn sh-btn-ghost sh-btn-red flex-1 justify-center"><Trash2 size={14}/> {t('deleteShiftTitle')}</button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
};

// Перерисовка — только когда поменялись данные экрана (см. UI/stableView.jsx)
export default stableView(ShiftsView);
