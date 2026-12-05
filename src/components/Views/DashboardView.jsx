import React, { useState, useEffect, useMemo } from 'react';
import {
    LayoutDashboard, TrendingUp, TrendingDown, BedDouble, Users, AlertCircle,
    Plus, UserPlus, LogOut, Calendar, Clock, Wallet, DollarSign, CreditCard,
    QrCode, BarChart3, CalendarDays, CheckCircle2, User, Download, ArrowRightLeft, FileText, ChevronRight
} from 'lucide-react';
import TRANSLATIONS from '../../constants/translations';
import { HOSTEL_IDS, HOSTEL_INFO, hostelName } from '../../constants/hostels';
import { printGroupReceipt } from '../../utils/groupReceipt';
import { isContractWorker, workerDays } from '../../utils/contractWorkers';
import GroupReceiptModal from '../Modals/GroupReceiptModal';
import { chargeOf } from '../../utils/shop';
import { stableView } from '../UI/stableView';
import DashboardDetailModal from '../Modals/DashboardDetailModal';
import { buildBedsData, bedStats } from '../../utils/roomBeds';
import BreakfastModal from '../Modals/BreakfastModal';
import { breakfastGuests, planConfig, addDays } from '../../utils/stayPlans';
import { getConfig } from '../../utils/appConfig';

// -- Export helpers ----------------------------------------------------------
const exportGuestsToExcel = async (guests) => {
    // Библиотека Excel весит около 1 МБ: грузим её только при выгрузке, а не при запуске
    const XLSX = await import('xlsx');
    const rows = guests.map((g, i) => {
        const paid = (parseInt(g.paidCash)||0) + (parseInt(g.paidCard)||0) + (parseInt(g.paidQR)||0) + (parseInt(g.paidTransfer)||0) + (parseInt(g.amountPaid)||0);
        const debt = Math.max(0, chargeOf(g) - paid);
        return {
            '№':        i + 1,
            'ФИО':      g.fullName || '',
            'Страна':   g.country  || '',
            'Паспорт':  g.passport || '',
            'Комната':  g.roomNumber || '',
            'Место':    g.bedId || '',
            'Заезд':    g.checkInDate  ? new Date(g.checkInDate).toLocaleDateString('ru')  : '—',
            'Выезд':    g.checkOutDate ? new Date(g.checkOutDate).toLocaleDateString('ru') : '—',
            'Дней':     g.days || '',
            'Сумма':    parseInt(g.totalPrice || 0),
            'Долг':     debt,
        };
    });
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
        {wch:5},{wch:28},{wch:14},{wch:16},{wch:10},{wch:8},
        {wch:12},{wch:12},{wch:6},{wch:12},{wch:10},
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Гости');
    XLSX.writeFile(wb, `Гости_${new Date().toISOString().slice(0,10)}.xlsx`);
};

const COUNTRY_FLAGS = {
  "Узбекистан":"UZ","Россия":"RU","Казахстан":"KZ","Таджикистан":"TJ","Кыргызстан":"KG","Абхазия":"GE",
  "Австралия":"AU","Австрия":"AT","Азербайджан":"AZ","Албания":"AL","Алжир":"DZ","Ангола":"AO",
  "Аргентина":"AR","Армения":"AM","Афганистан":"AF","Багамские Острова":"BS","Бангладеш":"BD",
  "Барбадос":"BB","Бахрейн":"BH","Белоруссия":"BY","Бельгия":"BE","Болгария":"BG","Бразилия":"BR",
  "Великобритания":"GB","Венгрия":"HU","Венесуэла":"VE","Вьетнам":"VN","Германия":"DE",
  "Гонконг":"HK","Греция":"GR","Грузия":"GE","Дания":"DK","Египет":"EG","Израиль":"IL",
  "Индия":"IN","Индонезия":"ID","Иордания":"JO","Ирак":"IQ","Иран":"IR","Ирландия":"IE",
  "Исландия":"IS","Испания":"ES","Италия":"IT","Канада":"CA","Катар":"QA","Кения":"KE",
  "Кипр":"CY","Китай":"CN","Колумбия":"CO","Корея (Южная)":"KR","Куба":"CU","Кувейт":"KW",
  "Латвия":"LV","Литва":"LT","Малайзия":"MY","Мальдивы":"MV","Марокко":"MA","Мексика":"MX",
  "Молдавия":"MD","Монголия":"MN","Непал":"NP","Нидерланды":"NL","Новая Зеландия":"NZ",
  "Норвегия":"NO","ОАЭ":"AE","Пакистан":"PK","Польша":"PL","Португалия":"PT","Румыния":"RO",
  "Саудовская Аравия":"SA","Сербия":"RS","Сингапур":"SG","Сирия":"SY","Словакия":"SK",
  "Словения":"SI","США":"US","Таиланд":"TH","Туркмения":"TM","Турция":"TR","Украина":"UA",
  "Филиппины":"PH","Финляндия":"FI","Франция":"FR","Хорватия":"HR","Чехия":"CZ","Чили":"CL",
  "Швейцария":"CH","Швеция":"SE","Шри-Ланка":"LK","Эстония":"EE","Япония":"JP"
};

const Flag = ({ code, size = 20 }) => {
  if (!code) return null;
  return <span className={`fi fi-${code.toLowerCase()}`} style={{ width: size, height: Math.round(size * 0.75), display: 'inline-block', objectFit: 'cover', borderRadius: 2, verticalAlign: 'middle', flexShrink: 0, backgroundSize: 'cover' }} />;
};

const useNow = () => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);
  return now;
};

const parseDate = (dateInput) => {
    if (!dateInput) return null;
    const date = new Date(dateInput);
    if (typeof dateInput === 'string' && !dateInput.includes('T')) {
        date.setHours(12, 0, 0, 0);
    }
    return date;
};

const getTimeLeftLabel = (checkOutDate, nowMs, t) => {
  const checkOut = parseDate(checkOutDate);
  if (!checkOut) return null;
  const ms = checkOut.getTime() - nowMs;
  if (ms <= 0) return { text: t('timeOut'), color: 'text-rose-600', icon: 'alert' };
  const totalMin = Math.floor(ms / 60000);
  const days = Math.floor(totalMin / 1440);
  const hrs  = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days >= 1) {
    const w = t('daysShort');
    return { text: hrs > 0 ? `${days} ${w} ${hrs}${t('hoursShort')}` : `${days} ${w}`, color: 'text-slate-500', icon: 'cal' };
  }
  if (hrs >= 1) return { text: `${hrs}${t('hoursShort')} ${mins > 0 ? `${mins}${t('minShort')}` : ''}`, color: 'text-amber-600', icon: 'clock' };
  return { text: `${mins} ${t('minShort')}`, color: 'text-rose-600', icon: 'clock' };
};

const getTotalPaid = (g) => (typeof g.amountPaid === 'number' ? g.amountPaid : ((g.paidCash || 0) + (g.paidCard || 0) + (g.paidQR || 0) + (g.paidTransfer || 0)));

const getLocalDateString = (dateObj) => {
    if (!dateObj) return '';
    const offset = dateObj.getTimezoneOffset() * 60000;
    return new Date(dateObj.getTime() - offset).toISOString().slice(0, 10);
};

const formatMoney = (amount) => amount ? amount.toLocaleString() : '0';

// ---------------------------------------------------------------------------

const DashboardView = ({ rooms, guests, payments, expenses, lang, currentHostelId, users, onBulkExtend, clients = [], onGuestClick, registrations = [], onOpenGuest, onMarkEmehmonOut, catalog = [], onServeBreakfast, historyFull = true, onLoadAllTime }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    const [tab, setTab] = useState('overview');
    const [chartMode, setChartMode] = useState('income');
    const [selectMode, setSelectMode] = useState(false);
    const [groupModalOpen, setGroupModalOpen] = useState(false);
    const [selectedIds, setSelectedIds] = useState([]);
    const [bulkDays, setBulkDays] = useState('1');
    // Плитка, по которой нажали: окно «подробно» (DashboardDetailModal)
    const [detail, setDetail] = useState(null);
    const [breakfastOpen, setBreakfastOpen] = useState(false);
    const nowMs = useNow();
    const now = new Date(nowMs);

    const todayStr = getLocalDateString(now);

    const ymd = (d) => {
        if (!d) return '';
        return getLocalDateString(new Date(d));
    };

    // Клиент по паспорту — один раз на список, а не перебором клиентов в каждой строке
    const clientByPassport = useMemo(() => {
        const m = new Map();
        for (const c of clients) if (c.passport && !m.has(c.passport)) m.set(c.passport, c);
        return m;
    }, [clients]);
    const data = useMemo(() => {
        const relRooms = currentHostelId === 'all' ? rooms : rooms.filter(r => r.hostelId === currentHostelId);
        const relGuests = currentHostelId === 'all' ? guests : guests.filter(g => g.hostelId === currentHostelId);
        const relPayments = currentHostelId === 'all' ? payments : payments.filter(p => p.hostelId === currentHostelId);
        const relExpenses = currentHostelId === 'all' ? expenses : expenses.filter(e => e.hostelId === currentHostelId);

        const totalBeds = relRooms.reduce((s, r) => s + parseInt(r.capacity || 0), 0);
        const activeGuests = relGuests.filter(g => g.status === 'active');
        // Места — тем же расчётом, что экран «Номера» (utils/roomBeds.js): бронь
        // на сегодня место занимает, бронь на будущие дни — «свободно N дн.»,
        // просрочивший выезд (< 28 ч) ещё занимает, аренда — вся комната.
        // Раньше свободные = места − живущие: брони не учитывались вовсе.
        const guestsByRoom = {};
        relGuests.forEach(g => { if (g.roomId) (guestsByRoom[g.roomId] ||= []).push(g); });
        const bedsByRoom = {};
        const bs = { occ: 0, free: 0, freeLimited: 0, booking: 0, rented: 0, timeout: 0 };
        for (const r of relRooms) {
            const beds = buildBedsData(r, guestsByRoom[r.id] || [], now);
            bedsByRoom[r.id] = beds;
            const st = bedStats(beds);
            for (const k of Object.keys(bs)) bs[k] += st[k];
        }
        const rentedBeds = bs.rented;
        const occupiedBeds = bs.occ;
        const bookedToday = bs.booking;
        const freeBeds = bs.free;
        const freeLimited = bs.freeLimited;
        const occupancyRaw = totalBeds ? Math.round((occupiedBeds / totalBeds) * 100) : 0;
        const occupancyPct = Math.min(100, occupancyRaw);
        const isOverCapacity = occupancyRaw > 100;

        // Суммы по дням — один проход по оплатам и расходам. Раньше на каждый из
        // 30 дней графика весь список перебирался заново с разбором каждой даты:
        // при полной истории — миллионы разборов на любую новую оплату.
        const incByDay = new Map(), expByDay = new Map();
        for (const p of relPayments) { const k = ymd(p.date); incByDay.set(k, (incByDay.get(k) || 0) + (parseInt(p.amount) || 0)); }
        for (const e of relExpenses) { const k = ymd(e.date); expByDay.set(k, (expByDay.get(k) || 0) + (parseInt(e.amount) || 0)); }
        const sumMonth = (m, prefix) => { let s = 0; for (const [k, v] of m) if (k.slice(0, 7) === prefix) s += v; return s; };
        const pay30 = [];
        for (let i = 29; i >= 0; i--) {
            const d = new Date(now); d.setDate(d.getDate() - i);
            const ds = getLocalDateString(d);
            pay30.push({ ds, day: d.getDate(), inc: incByDay.get(ds) || 0, exp: expByDay.get(ds) || 0 });
        }
        const last7 = pay30.slice(-7);

        const totalIncome = relPayments.reduce((s, p) => s + (parseInt(p.amount) || 0), 0);
        const totalExpense = relExpenses.reduce((s, e) => s + (parseInt(e.amount) || 0), 0);
        const incomeToday = incByDay.get(todayStr) || 0;
        const incomeWeek = last7.reduce((s, d) => s + d.inc, 0);
        const incomeMonth = pay30.reduce((s, d) => s + d.inc, 0); // скользящие 30 дней (для графика)
        // Текущий календарный месяц
        const monthPrefix = todayStr.slice(0, 7); // 'YYYY-MM'
        const incomeThisMonth  = sumMonth(incByDay, monthPrefix);
        const expenseThisMonth = sumMonth(expByDay, monthPrefix);

        const byCash = relPayments.reduce((s, p) => s + (p.cash !== undefined ? parseInt(p.cash)||0 : p.method==='cash' ? parseInt(p.amount)||0 : 0), 0);
        const byCard = relPayments.reduce((s, p) => s + (p.card !== undefined ? parseInt(p.card)||0 : p.method==='card' ? parseInt(p.amount)||0 : 0), 0);
        const byQR   = relPayments.reduce((s, p) => s + (p.qr   !== undefined ? parseInt(p.qr)  ||0 : p.method==='qr'   ? parseInt(p.amount)||0 : 0), 0);
        const byTransfer = relPayments.reduce((s, p) => s + (p.transfer !== undefined ? parseInt(p.transfer)||0 : p.method==='transfer' ? parseInt(p.amount)||0 : 0), 0);

        const guestsWithDebt = relGuests
            .filter(g => g.status !== 'booking')
            .map(g => ({ ...g, debt: chargeOf(g) - getTotalPaid(g) }))
            .filter(g => g.debt > 0)
            .sort((a, b) => b.debt - a.debt);
        const guestDebtTotal = guestsWithDebt.reduce((s, g) => s + g.debt, 0);
        // Долги по активной аренде комнат
        const rentalDebts = relRooms
            .filter(r => r.rental?.active)
            .map(r => {
                const rt = r.rental;
                const paid = (rt.paidCash || 0) + (rt.paidCard || 0) + (rt.paidQR || 0) + (rt.paidTransfer || 0);
                return { id: 'rent-' + r.id, isRental: true, fullName: rt.tenantName || t('checkinRental'), roomNumber: r.number, bedId: '', totalPrice: rt.totalAmount || 0, debt: Math.max(0, (rt.totalAmount || 0) - paid), status: 'active' };
            })
            .filter(x => x.debt > 0)
            .sort((a, b) => b.debt - a.debt);
        const totalRentalDebt = rentalDebts.reduce((s, x) => s + x.debt, 0);
        const totalDebt = guestDebtTotal + totalRentalDebt;
        const debtors = [...guestsWithDebt, ...rentalDebts].sort((a, b) => b.debt - a.debt);

        const arrivalsToday = relGuests.filter(g => ymd(g.checkInDate || g.checkInDateTime) === todayStr && g.status === 'active');
        const dep = relGuests.filter(g => ymd(g.checkOutDate) === todayStr);
        const tomorrow = getLocalDateString(new Date(now.getTime() + 86400000));
        const arrivalsTomorrow = relGuests.filter(g => (ymd(g.checkInDate || g.checkInDateTime) === tomorrow) && (g.status === 'active' || g.status === 'booking'));
        const depTomorrow = relGuests.filter(g => ymd(g.checkOutDate) === tomorrow && g.status === 'active');

        const countryMap = {};
        relGuests.filter(g => g.status === 'active' && g.country).forEach(g => {
            countryMap[g.country] = (countryMap[g.country] || 0) + 1;
        });
        const topCountries = Object.entries(countryMap).sort((a, b) => b[1] - a[1]).slice(0, 8);

        const guestById = new Map(relGuests.map(g => [g.id, g]));
        const recentPayments = relPayments
            .map(p => [new Date(p.date).getTime() || 0, p])
            .sort((a, b) => b[0] - a[0])
            .slice(0, 10)
            .map(([, p]) => {
                const g = guestById.get(p.guestId);
                return { ...p, fullName: g?.fullName || p.comment || '' };
            });

        const roomOccupancy = relRooms.map(r => {
            const cap = parseInt(r.capacity) || 0;
            const rented = !!r.rental?.active;
            const st = bedStats(bedsByRoom[r.id] || []);
            const occupied = st.occ;
            const pct = cap ? Math.round((occupied / cap) * 100) : (rented ? 100 : 0);
            return { ...r, occupied, pct, rented, booked: st.booking, free: st.free, beds: bedsByRoom[r.id] || [] };
        }).sort((a, b) => b.pct - a.pct);

        const checkedOut = relGuests.filter(g => g.status === 'checked_out' && g.days);
        const avgStay = checkedOut.length ? Math.round(checkedOut.reduce((s, g) => s + parseInt(g.days || 0), 0) / checkedOut.length) : 0;

        const staffToday = {};
        relPayments.filter(p => ymd(p.date) === todayStr).forEach(p => {
            const u = users?.find(u => u.id === p.staffId || u.login === p.staffId);
            const name = u?.name || p.staffId || '—';
            staffToday[name] = (staffToday[name] || 0) + (parseInt(p.amount) || 0);
        });
        const staffTodayList = Object.entries(staffToday).sort((a, b) => b[1] - a[1]);

        // Room income: sum payments via guest-room mapping
        const guestRoomMap = {};
        relGuests.forEach(g => { if (g.roomId) guestRoomMap[g.id] = { roomId: g.roomId, roomNumber: g.roomNumber }; });
        const roomIncomeMap = {};
        relPayments.forEach(p => {
            const rm = guestRoomMap[p.guestId];
            if (!rm) return;
            if (!roomIncomeMap[rm.roomId]) roomIncomeMap[rm.roomId] = { cash: 0, card: 0, qr: 0, transfer: 0 };
            const amt = parseInt(p.amount) || 0;
            const c  = p.cash     !== undefined ? parseInt(p.cash)||0     : p.method==='cash'     ? amt : 0;
            const cd = p.card     !== undefined ? parseInt(p.card)||0     : p.method==='card'     ? amt : 0;
            const q  = p.qr       !== undefined ? parseInt(p.qr)||0       : p.method==='qr'       ? amt : 0;
            const tr = p.transfer !== undefined ? parseInt(p.transfer)||0 : p.method==='transfer' ? amt : 0;
            roomIncomeMap[rm.roomId].cash     += c;
            roomIncomeMap[rm.roomId].card     += cd;
            roomIncomeMap[rm.roomId].qr       += q;
            roomIncomeMap[rm.roomId].transfer += tr;
            // прочие методы (баланс и т.п.) — в наличные, чтобы не терять сумму
            if (c + cd + q + tr === 0 && amt > 0) roomIncomeMap[rm.roomId].cash += amt;
        });
        const maxRoomIncome = Math.max(1, ...Object.values(roomIncomeMap).map(r => r.cash + r.card + r.qr + r.transfer));
        const roomIncome = relRooms.map(r => {
            const m = roomIncomeMap[r.id] || { cash: 0, card: 0, qr: 0, transfer: 0 };
            const total = m.cash + m.card + m.qr + m.transfer;
            const occ = roomOccupancy.find(ro => ro.id === r.id);
            return { ...r, income: total, cash: m.cash, card: m.card, qr: m.qr, transfer: m.transfer, pct: occ?.pct || 0, occupied: occ?.occupied || 0 };
        }).sort((a, b) => b.income - a.income);

        return {
            relPayments, relExpenses,
            relRooms, relGuests, totalBeds, activeGuests, occupancyPct, occupancyRaw, isOverCapacity,
            rentedBeds, occupiedBeds, freeBeds, freeLimited, bookedToday,
            pay30, last7, totalIncome, totalExpense, incomeToday, incomeWeek, incomeMonth, incomeThisMonth, expenseThisMonth,
            byCash, byCard, byQR, byTransfer,
            guestsWithDebt, totalDebt, rentalDebts, totalRentalDebt, guestDebtTotal, debtors,
            arrivalsToday, dep, arrivalsTomorrow, depTomorrow,
            topCountries, recentPayments, roomOccupancy,
            avgStay, staffTodayList, roomIncome, maxRoomIncome,
        };
        // Зависим от todayStr (меняется раз в сутки), а НЕ от nowMs (тик 60 с):
        // иначе дашборд каждую минуту перемалывал всю историю платежей и заселений,
        // и нагрузка росла вместе с базой — приложение «подъедало» память и подвисало.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rooms, guests, payments, expenses, currentHostelId, todayStr]);

    // «Просрочка» зависит от текущего времени (час выезда), поэтому считается поминутно.
    // Это дешёвый фильтр по гостям — в отличие от агрегатов выше.
    const expired = useMemo(() => {
        const relGuests = currentHostelId === 'all' ? guests : guests.filter(g => g.hostelId === currentHostelId);
        const nowDate = new Date(nowMs);
        return relGuests.filter(g => {
            if (g.status !== 'active') return false;
            if (isContractWorker(g)) return false; // продлевается сам в 00:00
            const co = parseDate(g.checkOutDate);
            return co && nowDate > co;
        });
    }, [guests, currentHostelId, nowMs]);

    const emehmonStats = useMemo(() => {
        const now = Date.now();
        const active = registrations.filter(r => r.status !== 'removed');
        const expired = active.filter(r => {
            const end = new Date((r.endDate || '') + 'T23:59:59').getTime();
            return end < now;
        });
        const expiring = active.filter(r => {
            const end = new Date((r.endDate || '') + 'T23:59:59').getTime();
            const daysLeft = Math.ceil((end - now) / 86400000);
            return daysLeft >= 0 && daysLeft <= 3;
        });
        return { total: active.length, expired, expiring };
    }, [registrations]);

    const MiniBar = ({ value, max, color = 'indigo' }) => {
        const pct = max ? Math.round((value / max) * 100) : 0;
        const bg = { indigo: 'bg-indigo-500', emerald: 'bg-emerald-500', rose: 'bg-rose-500', amber: 'bg-amber-400', sky: 'bg-sky-500', purple: 'bg-purple-500' }[color] || 'bg-indigo-500';
        return (
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div className={`${bg} h-full rounded-full`} style={{ width: `${Math.min(pct, 100)}%` }} />
            </div>
        );
    };

    const StatCard = ({ label, value, sub, icon: Icon, color, suffix, onClick }) => {
        const cfg = {
            emerald: { ring: 'ring-emerald-200', bg: 'bg-emerald-50', text: 'text-emerald-600', icon: 'bg-emerald-100' },
            rose:    { ring: 'ring-rose-200',    bg: 'bg-rose-50',    text: 'text-rose-600',    icon: 'bg-rose-100' },
            indigo:  { ring: 'ring-indigo-200',  bg: 'bg-indigo-50',  text: 'text-indigo-600',  icon: 'bg-indigo-100' },
            amber:   { ring: 'ring-amber-200',   bg: 'bg-amber-50',   text: 'text-amber-600',   icon: 'bg-amber-100' },
            slate:   { ring: 'ring-slate-200',   bg: 'bg-slate-50',   text: 'text-slate-700',   icon: 'bg-slate-100' },
            purple:  { ring: 'ring-purple-200',  bg: 'bg-purple-50',  text: 'text-purple-600',  icon: 'bg-purple-100' },
        }[color] || { ring: 'ring-slate-200', bg: 'bg-white', text: 'text-slate-800', icon: 'bg-slate-100' };
        return (
            <div role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} title={onClick ? t('ddClickHint') : undefined}
                onClick={onClick} onKeyDown={onClick ? (e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }) : undefined}
                className={`relative overflow-hidden bg-white border border-slate-200 rounded-2xl p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${onClick ? 'cursor-pointer hover:ring-2 hover:ring-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-300' : ''}`}>
                <div className={`absolute -right-5 -top-5 w-20 h-20 rounded-full ${cfg.bg}`} />
                <div className="relative">
                    <div className="flex items-start justify-between mb-3">
                        <div className={`w-10 h-10 rounded-xl ${cfg.icon} flex items-center justify-center`}>
                            <Icon size={18} className={cfg.text} />
                        </div>
                        {sub && <span className="text-[10px] font-bold text-slate-500 bg-white/80 border border-slate-100 px-2 py-0.5 rounded-full">{sub}</span>}
                    </div>
                    <div className={`text-2xl font-black ${cfg.text}`}>{value}{suffix && <span className="text-sm font-semibold ml-0.5">{suffix}</span>}</div>
                    <div className="text-xs font-semibold text-slate-400 mt-0.5 uppercase tracking-wide flex items-center gap-1">{label}{onClick && <ChevronRight size={12} className="text-slate-300" />}</div>
                </div>
            </div>
        );
    };

    // Компактная плитка для вкладок — плоская и тонированная, чтобы НЕ сливаться с верхними KPI
    const TabStat = ({ label, value, sub, icon: Icon, color, suffix }) => {
        const cfg = {
            emerald: { bg: 'bg-emerald-50', br: 'border-emerald-100', icon: 'bg-emerald-100', text: 'text-emerald-600' },
            rose:    { bg: 'bg-rose-50',    br: 'border-rose-100',    icon: 'bg-rose-100',    text: 'text-rose-600' },
            indigo:  { bg: 'bg-indigo-50',  br: 'border-indigo-100',  icon: 'bg-indigo-100',  text: 'text-indigo-600' },
            amber:   { bg: 'bg-amber-50',   br: 'border-amber-100',   icon: 'bg-amber-100',   text: 'text-amber-600' },
            slate:   { bg: 'bg-slate-100',  br: 'border-slate-200',   icon: 'bg-white',       text: 'text-slate-700' },
            purple:  { bg: 'bg-purple-50',  br: 'border-purple-100',  icon: 'bg-purple-100',  text: 'text-purple-600' },
            sky:     { bg: 'bg-sky-50',     br: 'border-sky-100',     icon: 'bg-sky-100',     text: 'text-sky-600' },
        }[color] || { bg: 'bg-slate-50', br: 'border-slate-200', icon: 'bg-white', text: 'text-slate-700' };
        return (
            <div className={`flex items-center gap-3 rounded-2xl border ${cfg.br} ${cfg.bg} px-4 py-3 transition-transform hover:scale-[1.015]`}>
                <div className={`w-11 h-11 rounded-xl ${cfg.icon} flex items-center justify-center shrink-0 shadow-sm`}>
                    <Icon size={18} className={cfg.text} />
                </div>
                <div className="min-w-0">
                    <div className={`text-xl font-black ${cfg.text} leading-none`}>{value}{suffix && <span className="text-sm font-semibold ml-0.5">{suffix}</span>}</div>
                    <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide truncate mt-1">{label}{sub ? <span className="text-slate-400 normal-case font-semibold"> · {sub}</span> : ''}</div>
                </div>
            </div>
        );
    };

    const BarChartMini = ({ data30, keyInc = 'inc', keyExp = 'exp', mode = 'income' }) => {
        const maxVal = Math.max(...data30.map(d => {
            const inc = mode === 'expense' ? 0 : (d[keyInc] || 0);
            const exp = mode === 'income'  ? 0 : (d[keyExp] || 0);
            return Math.max(inc, exp);
        }), 1);
        return (
            <div className="flex items-end gap-px w-full" style={{ height: 80 }}>
                {data30.map((d, i) => {
                    const incH = mode !== 'expense' ? ((d[keyInc] || 0) / maxVal) * 80 : 0;
                    const expH = mode !== 'income'  ? ((d[keyExp] || 0) / maxVal) * 80 : 0;
                    return (
                        <div key={i} className="flex-1 flex items-end gap-px">
                            {mode !== 'expense' && (
                                <div className="flex-1 bg-emerald-400 rounded-sm opacity-80 hover:opacity-100 transition-opacity" style={{ height: incH || 1 }} title={`${t('incomeWord')}: ${d.inc?.toLocaleString()}`} />
                            )}
                            {mode !== 'income' && (
                                <div className="flex-1 bg-rose-400 rounded-sm opacity-70 hover:opacity-100 transition-opacity" style={{ height: expH || 1 }} title={`${t('expense')}: ${d.exp?.toLocaleString()}`} />
                            )}
                        </div>
                    );
                })}
            </div>
        );
    };

    const tabs = [
        { id: 'overview', label: t('overview'), icon: LayoutDashboard },
        { id: 'finance', label: t('finance'), icon: TrendingUp },
        { id: 'occupancy', label: t('occupancy'), icon: BedDouble },
        { id: 'guests', label: t('guestsTab'), icon: Users },
        { id: 'rooms', label: t('profitability'), icon: BarChart3 },
        { id: 'debts', label: t('debts'), icon: AlertCircle },
    ];

    const kpis = [
        { detail: 'guests', label: t('guestsNow'), value: data.activeGuests.length, suffix: '', icon: Users, color: 'indigo', sub: `+${data.arrivalsToday.length} ${t('todayShort')}` },
        { detail: 'occupancy', label: t('occupancy'), value: data.isOverCapacity ? `${data.occupancyRaw}` : data.occupancyPct, suffix: '%', icon: BedDouble, color: data.isOverCapacity ? 'rose' : data.occupancyPct >= 80 ? 'emerald' : data.occupancyPct >= 50 ? 'amber' : 'rose', sub: `${data.occupiedBeds}/${data.totalBeds}${data.isOverCapacity ? ' ⚠' : ''}` },
        { detail: 'incomeToday', label: t('incomeToday'), value: data.incomeToday.toLocaleString(), suffix: '', icon: TrendingUp, color: 'emerald', sub: 'UZS' },
        { detail: 'debts', label: t('debts'), value: data.totalDebt.toLocaleString(), suffix: '', icon: Wallet, color: data.totalDebt > 0 ? 'rose' : 'slate', sub: data.totalRentalDebt > 0 ? `${data.debtors.length} (${t('rentLower')} ${data.totalRentalDebt.toLocaleString()})` : `${data.debtors.length} ${t('debtorsShort')}` },
        { detail: 'overdue', label: t('overdueCount'), value: expired.length, suffix: '', icon: AlertCircle, color: expired.length > 0 ? 'amber' : 'slate', sub: t('notEvicted') },
        { detail: 'free', label: t('freeBedsLabel'), value: data.freeBeds, suffix: '', icon: Plus, color: 'purple', sub: `${t('ofLabel')} ${data.totalBeds}${data.bookedToday ? ` · ${t('ddBookedToday').replace('{n}', data.bookedToday)}` : ''}${data.rentedBeds ? ` · ${t('rentLower')} ${data.rentedBeds}` : ''}` },
    ];

    // Завтраки: филиалы с тарифом «с завтраком» в выбранном охвате
    const bfHostels = (currentHostelId === 'all' ? HOSTEL_IDS : [currentHostelId])
        .filter(h => planConfig(h, now, getConfig()));
    const bfToday = bfHostels.reduce((s, h) => s + breakfastGuests(guests, h, now, now).length, 0);
    const bfTomorrow = bfHostels.reduce((s, h) => s + breakfastGuests(guests, h, addDays(now, 1), now).length, 0);

    const scopeLabel = currentHostelId === 'all' ? t('expAllHostels') : HOSTEL_INFO[currentHostelId] ? hostelName(currentHostelId, lang) : t('expHostel');
    const monthLabel = now.toLocaleDateString('ru', { month: 'long' });
    const netMonth = data.incomeThisMonth - data.expenseThisMonth;

    return (
        <div className="space-y-4 animate-in fade-in">
            {/* Хвосты e-mehmon вынесены в глобальный баннер (EmehmonPendingBanner) — виден всем ролям на всех вкладках */}
            {/* Header */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-slate-800 flex items-center justify-center shrink-0">
                        <LayoutDashboard size={20} className="text-white" />
                    </div>
                    <div>
                        <h2 className="font-black text-xl text-slate-800">{t('dashboard')}</h2>
                        <p className="text-xs text-slate-400 mt-0.5 flex items-center gap-1.5">
                            <span className="inline-flex items-center gap-1"><BedDouble size={11}/> {scopeLabel}</span>
                            <span className="text-slate-300">·</span>
                            <span>{now.toLocaleDateString('ru', { day: '2-digit', month: 'long', weekday: 'short' })}</span>
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    {bfHostels.length > 0 && (
                        <button onClick={() => setBreakfastOpen(true)} title={t('bfTitle')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 hover:ring-2 hover:ring-amber-200 transition-all">
                            <span className="text-sm leading-none">☕</span>
                            <span className="text-xs font-bold text-amber-800">{t('bfPill').replace('{today}', bfToday).replace('{tomorrow}', bfTomorrow)}</span>
                            <ChevronRight size={12} className="text-amber-400" />
                        </button>
                    )}
                    <button onClick={() => setDetail('incomeMonth')} title={t('ddClickHint')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-100 hover:ring-2 hover:ring-emerald-200 transition-all">
                        <TrendingUp size={14} className="text-emerald-600" />
                        <span className="text-xs font-bold text-emerald-700">{t('incomeForMonth').replace('{m}', monthLabel)}: {data.incomeThisMonth.toLocaleString()}</span>
                        <ChevronRight size={12} className="text-emerald-400" />
                    </button>
                    <button onClick={() => setDetail('profitMonth')} title={t('ddClickHint')} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border hover:ring-2 transition-all ${netMonth >= 0 ? 'bg-teal-50 border-teal-100 hover:ring-teal-200' : 'bg-rose-50 border-rose-100 hover:ring-rose-200'}`}>
                        <Wallet size={14} className={netMonth >= 0 ? 'text-teal-600' : 'text-rose-600'} />
                        <span className={`text-xs font-bold ${netMonth >= 0 ? 'text-teal-700' : 'text-rose-700'}`}>{t('monthProfit')}: {netMonth.toLocaleString()}</span>
                        <ChevronRight size={12} className={netMonth >= 0 ? 'text-teal-400' : 'text-rose-400'} />
                    </button>
                </div>
            </div>

            {/* KPI strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
                {kpis.map(({ detail: kind, ...k }, i) => <StatCard key={i} {...k} onClick={kind ? () => setDetail(kind) : undefined} />)}
            </div>

            {breakfastOpen && (
                <BreakfastModal onClose={() => setBreakfastOpen(false)} t={t} guests={guests} hostelIds={bfHostels}
                    catalog={catalog} onOpenGuest={onOpenGuest}
                    onServe={onServeBreakfast ? (p) => onServeBreakfast({ ...p, catalog }) : undefined} />
            )}

            {detail && (
                <DashboardDetailModal kind={detail} onClose={() => setDetail(null)} t={t} data={data} expired={expired}
                    users={users || []} guests={guests} todayStr={todayStr} monthPrefix={todayStr.slice(0, 7)} dayOf={ymd}
                    onOpenGuest={onOpenGuest} />
            )}

            {/* Tabs */}
            <div className="flex gap-1 bg-white border border-slate-200 rounded-2xl p-1.5 shadow-sm overflow-x-auto">
                {tabs.map(tb => {
                    const Icon = tb.icon;
                    return (
                        <button key={tb.id} onClick={() => setTab(tb.id)}
                            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition-all ${
                                tab === tb.id
                                    ? 'bg-slate-800 text-white shadow-md'
                                    : 'text-slate-500 hover:bg-slate-100'
                            }`}>
                            <Icon size={15} /> {tb.label}
                        </button>
                    );
                })}
            </div>

            {/* TAB: OVERVIEW */}
            {tab === 'overview' && (
                <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                    <div className="xl:col-span-2 space-y-4">
                        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                            <div className="flex items-center justify-between mb-4">
                                <div>
                                    <div className="font-bold text-slate-800">{t('incomeExpenses')}</div>
                                    <div className="text-xs text-slate-400">{t('last30Days')}</div>
                                </div>
                                <div className="flex gap-1 text-xs font-bold">
                                    {[{id:'income',label:t('incomeWord'),cls:'text-emerald-600 border-emerald-400 bg-emerald-50'},{id:'expense',label:t('expense'),cls:'text-rose-600 border-rose-400 bg-rose-50'},{id:'both',label:t('both'),cls:'text-indigo-600 border-indigo-400 bg-indigo-50'}].map(opt => (
                                        <button key={opt.id} onClick={() => setChartMode(opt.id)}
                                            className={`px-2.5 py-1 rounded-lg border transition-all ${
                                                chartMode === opt.id
                                                    ? opt.cls + ' font-black'
                                                    : 'text-slate-400 border-slate-200 bg-white hover:bg-slate-50'
                                            }`}>
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <BarChartMini data30={data.pay30} mode={chartMode} />
                            <div className="flex justify-between mt-3 text-xs text-slate-400 font-medium">
                                <span>{data.pay30[0]?.day}</span>
                                <span>{data.pay30[14]?.day}</span>
                                <span>{data.pay30[29]?.day}</span>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            {[
                                { label: t('arrivalsTodayLabel'), value: data.arrivalsToday.length, icon: UserPlus, color: 'indigo' },
                                { label: t('departuresTodayLabel'), value: data.dep.length, icon: LogOut, color: 'rose' },
                                { label: t('arrivalsTomorrowLabel'), value: data.arrivalsTomorrow.length, icon: Calendar, color: 'amber' },
                                { label: t('departuresTomorrowLabel'), value: data.depTomorrow.length, icon: Clock, color: 'slate' },
                            ].map((s, i) => (
                                <div key={i} className="bg-white border border-slate-200 rounded-xl p-3 shadow-sm text-center">
                                    <s.icon size={20} className={`mx-auto mb-1 ${{ indigo:'text-indigo-500', rose:'text-rose-500', amber:'text-amber-500', slate:'text-slate-400' }[s.color]}`}/>
                                    <div className="text-2xl font-black text-slate-800">{s.value}</div>
                                    <div className="text-[10px] text-slate-400 font-semibold uppercase">{s.label}</div>
                                </div>
                            ))}
                        </div>

                        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                                <span className="font-bold text-slate-800 text-sm">{t('activeGuestsLabel')}</span>
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">{data.activeGuests.length}</span>
                                    <button onClick={() => exportGuestsToExcel(data.activeGuests, currentHostelId)}
                                        title={t('exportExcel')}
                                        className="p-1.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors">
                                        <Download size={13}/>
                                    </button>
                                </div>
                            </div>
                            <div className="overflow-y-auto" style={{ maxHeight: 280 }}>
                                {data.activeGuests.length === 0 ? (
                                    <div className="p-6 text-center text-slate-400 text-sm">{t('noActiveGuests')}</div>
                                ) : data.activeGuests.map(g => {
                                    const debt = chargeOf(g) - getTotalPaid(g);
                                    const co = parseDate(g.checkOutDate);
                                    const lbl = co ? getTimeLeftLabel(g.checkOutDate, nowMs, t) : null;
                                    const client = onGuestClick ? (clientByPassport.get(g.passport) || null) : null;
                                    return (
                                        <div key={g.id} className="flex items-center gap-3 px-4 py-2.5 border-b border-slate-50 hover:bg-slate-50">
                                            <div className="w-7 h-7 rounded-lg bg-indigo-100 flex items-center justify-center shrink-0">
                                                {COUNTRY_FLAGS[g.country] ? <Flag code={COUNTRY_FLAGS[g.country]} size={18}/> : <User size={12} className="text-indigo-600"/>}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div
                                                    className={`font-semibold text-xs truncate ${client ? 'text-indigo-600 cursor-pointer hover:underline' : 'text-slate-800'}`}
                                                    onClick={() => client && onGuestClick(client)}
                                                >{g.fullName}</div>
                                                <div className="text-[10px] text-slate-400">{t('roomAbbr')}{g.roomNumber} {t('bedAbbr')}{g.bedId}</div>
                                            </div>
                                            {lbl && <span className={`text-[10px] font-bold ${lbl.color} shrink-0`}>{lbl.text}</span>}
                                            {debt > 0 && <span className="text-[10px] font-black text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded-md shrink-0">-{formatMoney(debt)}</span>}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    <div className="space-y-4">
                        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                            <div className="px-4 py-3 border-b border-slate-100">
                                <span className="font-bold text-slate-800 text-sm">{t('roomsWord')}</span>
                            </div>
                            <div className="p-3 space-y-2">
                                {data.roomOccupancy.map(r => (
                                    <div key={r.id}>
                                        <div className="flex items-center justify-between text-xs mb-0.5">
                                            <span className="font-bold text-slate-700 flex items-center gap-1.5">
                                                №{r.number}
                                                {r.rented && <span className="text-[9px] font-black text-teal-700 bg-teal-100 px-1.5 rounded-full">{t('rentLower')}</span>}
                                            </span>
                                            <span className="font-semibold text-slate-500">{r.occupied}/{r.capacity}</span>
                                        </div>
                                        <MiniBar value={r.occupied} max={r.capacity} color={r.rented ? 'sky' : r.pct >= 80 ? 'emerald' : r.pct >= 40 ? 'amber' : 'rose'} />
                                    </div>
                                ))}
                            </div>
                        </div>

                        {data.staffTodayList.length > 0 && (
                            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                                <div className="px-4 py-3 border-b border-slate-100">
                                    <span className="font-bold text-slate-800 text-sm">{t('staffCollectionsToday')}</span>
                                </div>
                                <div className="p-3 space-y-2">
                                    {data.staffTodayList.map(([name, amt], i) => (
                                        <div key={i} className="flex items-center justify-between text-xs">
                                            <span className="font-semibold text-slate-600 truncate">{name}</span>
                                            <span className="font-black text-emerald-600 shrink-0 ml-2">+{amt.toLocaleString()}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {expired.length > 0 && (
                            <div className="bg-amber-50 border border-amber-200 rounded-2xl shadow-sm p-4">
                                <div className="flex items-center gap-2 mb-2">
                                    <AlertCircle size={16} className="text-amber-600"/>
                                    <span className="font-bold text-amber-800 text-sm">{t('timeOut')} ({expired.length})</span>
                                </div>
                                {expired.slice(0, 5).map(g => (
                                    <div key={g.id} className="text-xs text-amber-700 font-semibold py-0.5 truncate">• {g.fullName} — {t('roomAbbr')}{g.roomNumber}</div>
                                ))}
                            </div>
                        )}

                        {(emehmonStats.expired.length > 0 || emehmonStats.expiring.length > 0) && (
                            <div className={`rounded-2xl shadow-sm p-4 border ${
                                emehmonStats.expired.length > 0
                                    ? 'bg-rose-50 border-rose-200'
                                    : 'bg-amber-50 border-amber-200'
                            }`}>
                                <div className="flex items-center gap-2 mb-2">
                                    <span className="text-base">🪪</span>
                                    <span className={`font-bold text-sm ${
                                        emehmonStats.expired.length > 0 ? 'text-rose-800' : 'text-amber-800'
                                    }`}>E-mehmon</span>
                                    <span className={`ml-auto text-xs font-black px-2 py-0.5 rounded-full ${
                                        emehmonStats.expired.length > 0
                                            ? 'bg-rose-200 text-rose-700'
                                            : 'bg-amber-200 text-amber-700'
                                    }`}>{emehmonStats.total} {t('activeShort')}</span>
                                </div>
                                {emehmonStats.expired.length > 0 && (
                                    <div className="mb-2">
                                        <p className="text-[10px] font-black text-rose-600 uppercase tracking-wide mb-1">{t('emehmonExpiredWarn')}</p>
                                        {emehmonStats.expired.slice(0, 3).map(r => (
                                            <div key={r.id} className="text-xs text-rose-700 font-semibold py-0.5 truncate">• {r.fullName}</div>
                                        ))}
                                        {emehmonStats.expired.length > 3 && (
                                            <div className="text-xs text-rose-500 font-bold">+{emehmonStats.expired.length - 3} {t('moreShort')}</div>
                                        )}
                                    </div>
                                )}
                                {emehmonStats.expiring.length > 0 && (
                                    <div>
                                        <p className="text-[10px] font-black text-amber-600 uppercase tracking-wide mb-1">{t('emehmonExpiringWarn')}</p>
                                        {emehmonStats.expiring.slice(0, 2).map(r => (
                                            <div key={r.id} className="text-xs text-amber-700 font-semibold py-0.5 truncate">• {r.fullName}</div>
                                        ))}
                                        {emehmonStats.expiring.length > 2 && (
                                            <div className="text-xs text-amber-500 font-bold">+{emehmonStats.expiring.length - 2} {t('moreShort')}</div>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}

                        {data.topCountries.length > 0 && (
                            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4">
                                <div className="font-bold text-slate-800 text-sm mb-3">{t('guestsByCountry')}</div>
                                <div className="space-y-1.5">
                                    {data.topCountries.map(([country, cnt], i) => (
                                        <div key={i} className="flex items-center gap-2 text-xs">
                                            {COUNTRY_FLAGS[country] ? <Flag code={COUNTRY_FLAGS[country]} size={16}/> : <span className="w-4">🌍</span>}
                                            <span className="flex-1 text-slate-600 truncate font-medium">{country}</span>
                                            <span className="font-black text-slate-700">{cnt}</span>
                                            <div className="w-16"><MiniBar value={cnt} max={data.topCountries[0]?.[1] || 1} color="indigo"/></div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* TAB: FINANCE */}
            {tab === 'finance' && (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        {[
                            { label: t('incomeToday'),   value: data.incomeToday.toLocaleString(),       color: 'emerald', icon: TrendingUp },
                            { label: t('income7days'), value: data.incomeWeek.toLocaleString(),        color: 'indigo',  icon: Calendar },
                            { label: t('incomeMonth'),  value: data.incomeThisMonth.toLocaleString(),   color: 'purple',  icon: BarChart3, sub: monthLabel },
                            { label: t('expenseMonth'), value: data.expenseThisMonth.toLocaleString(),  color: 'rose',    icon: TrendingDown, sub: monthLabel },
                        ].map((s, i) => <TabStat key={i} {...s} />)}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                            <div className="font-bold text-slate-800 mb-1">{t('incomeVsExpenses')}</div>
                            <div className="text-xs text-slate-400 mb-4">{t('trend30Totals').replace('{m}', monthLabel)}</div>
                            <BarChartMini data30={data.pay30} />
                            <div className="flex justify-between mt-2 text-[10px] text-slate-400">
                                <span>{data.pay30[0]?.ds?.slice(5)}</span>
                                <span>{data.pay30[29]?.ds?.slice(5)}</span>
                            </div>
                            <div className="flex gap-6 mt-3 text-xs font-bold border-t border-slate-100 pt-3">
                                <span className="text-emerald-600">+{data.incomeThisMonth.toLocaleString()}</span>
                                <span className="text-rose-600">-{data.expenseThisMonth.toLocaleString()}</span>
                                <span className={`ml-auto ${netMonth >= 0 ? 'text-teal-600' : 'text-rose-600'}`}>{t('balance')}: {netMonth.toLocaleString()}</span>
                            </div>
                        </div>

                        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                            {/* Без полной истории (она грузится по запросу) — цифры за последние 2 месяца */}
                            <div className="flex items-baseline gap-2 mb-4">
                                <div className="font-bold text-slate-800">{historyFull ? t('paymentMethodsAllTime') : t('paymentMethodsWindow')}</div>
                                {!historyFull && onLoadAllTime && (
                                    <button type="button" onClick={onLoadAllTime}
                                        className="ml-auto text-xs font-bold text-indigo-600 hover:underline">{t('loadAllTime')}</button>
                                )}
                            </div>
                            <div className="space-y-3">
                                {[
                                    { label: t('cash'),     value: data.byCash,     icon: DollarSign,     color: 'emerald' },
                                    { label: t('cardShort'),        value: data.byCard,     icon: CreditCard,     color: 'indigo' },
                                    { label: t('qr'),           value: data.byQR,       icon: QrCode,         color: 'purple' },
                                    { label: t('transferMethod'), value: data.byTransfer, icon: ArrowRightLeft, color: 'sky' },
                                ].map((m, i) => {
                                    const total = data.byCash + data.byCard + data.byQR + data.byTransfer || 1;
                                    return (
                                        <div key={i}>
                                            <div className="flex items-center justify-between text-sm mb-1">
                                                <div className="flex items-center gap-2 font-semibold text-slate-700">
                                                    <m.icon size={14}/> {m.label}
                                                </div>
                                                <div className="flex items-center gap-2 text-xs">
                                                    <span className="font-black text-slate-800">{m.value.toLocaleString()}</span>
                                                    <span className="text-slate-400">{Math.round((m.value/total)*100)}%</span>
                                                </div>
                                            </div>
                                            <MiniBar value={m.value} max={total} color={m.color} />
                                        </div>
                                    );
                                })}
                            </div>
                            <div className="mt-4 pt-3 border-t border-slate-100">
                                <div className="flex justify-between text-xs font-bold text-slate-500">
                                    <span>{historyFull ? t('totalAllTime') : t('totalWindow')}</span>
                                    <span className="text-emerald-600 text-sm">{data.totalIncome.toLocaleString()}</span>
                                </div>
                                <div className="flex justify-between text-xs font-bold text-slate-500 mt-1">
                                    <span>{historyFull ? t('expensesAllTime') : t('expensesWindow')}</span>
                                    <span className="text-rose-600 text-sm">{data.totalExpense.toLocaleString()}</span>
                                </div>
                                <div className="flex justify-between text-xs font-black mt-2 pt-2 border-t border-slate-100">
                                    <span className="text-slate-700">{t('netProfit')}</span>
                                    <span className={`text-sm ${(data.totalIncome-data.totalExpense)>=0?'text-indigo-600':'text-rose-600'}`}>{(data.totalIncome-data.totalExpense).toLocaleString()}</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-100">
                            <span className="font-bold text-slate-800 text-sm">{t('recentPayments')}</span>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                                <thead className="bg-slate-50 text-slate-400 uppercase font-bold">
                                    <tr>
                                        <th className="px-4 py-2 text-left">{t('date')}</th>
                                        <th className="px-4 py-2 text-left">{t('guest')}</th>
                                        <th className="px-4 py-2 text-left">{t('method')}</th>
                                        <th className="px-4 py-2 text-right">{t('amount')}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50">
                                    {data.recentPayments.map((p, i) => (
                                        <tr key={i} className="hover:bg-slate-50">
                                            <td className="px-4 py-2 text-slate-400">{new Date(p.date).toLocaleString('ru', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' })}</td>
                                            <td className="px-4 py-2 font-semibold text-slate-700 truncate max-w-[150px]">{p.fullName || '—'}</td>
                                            <td className="px-4 py-2 uppercase font-bold text-slate-400">{p.method || '—'}</td>
                                            <td className="px-4 py-2 text-right font-black text-emerald-600">+{parseInt(p.amount).toLocaleString()}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* TAB: OCCUPANCY */}
            {tab === 'occupancy' && (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        {[
                            { label: t('occupancy'), value: data.isOverCapacity ? `${data.occupancyRaw}` : data.occupancyPct, suffix: '%', icon: BedDouble, color: data.isOverCapacity ? 'rose' : data.occupancyPct >= 80 ? 'emerald' : data.occupancyPct >= 50 ? 'amber' : 'rose', sub: data.isOverCapacity ? t('overloaded') : `${t('ofLabel')} ${data.totalBeds}` },
                            { label: t('occupiedBeds'),   value: data.occupiedBeds, icon: Users,    color: 'indigo', sub: `${t('ofLabel')} ${data.totalBeds}${data.rentedBeds ? ` · +${data.rentedBeds} ${t('rentLower')}` : ''}` },
                            { label: t('free'),      value: data.freeBeds, icon: Plus, color: 'emerald' },
                            { label: t('avgStay'),value: data.avgStay, suffix: ` ${t('daysShort')}`, icon: Calendar, color: 'slate' },
                        ].map((s, i) => <TabStat key={i} {...s} />)}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {[
                            { title: t('arrivalsTodayLabel'), list: data.arrivalsToday, color: 'indigo', icon: UserPlus },
                            { title: t('departuresTodayLabel'), list: data.dep, color: 'rose', icon: LogOut },
                            { title: t('arrivalsTomorrowLabel'), list: data.arrivalsTomorrow, color: 'amber', icon: Calendar },
                            { title: t('departuresTomorrowLabel'), list: data.depTomorrow, color: 'slate', icon: Clock },
                        ].map((panel, pi) => (
                            <div key={pi} className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                                <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
                                    <panel.icon size={14} className={`text-${panel.color}-500`}/>
                                    <span className="font-bold text-slate-800 text-sm">{panel.title}</span>
                                    <span className="ml-auto text-xs font-black bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">{panel.list.length}</span>
                                </div>
                                {panel.list.length === 0 ? (
                                    <div className="p-4 text-center text-slate-400 text-xs">{t('none')}</div>
                                ) : panel.list.slice(0, 8).map(g => (
                                    <div key={g.id} className="flex items-center gap-2 px-4 py-2 border-b border-slate-50 text-xs">
                                        {COUNTRY_FLAGS[g.country] ? <Flag code={COUNTRY_FLAGS[g.country]} size={14}/> : <User size={12} className="text-slate-300"/>}
                                        <span className="flex-1 font-semibold text-slate-700 truncate">{g.fullName}</span>
                                        <span className="text-slate-400 shrink-0">{t('roomAbbr')}{g.roomNumber}</span>
                                    </div>
                                ))}
                            </div>
                        ))}
                    </div>

                    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-100">
                            <span className="font-bold text-slate-800 text-sm">{t('occupancyByRoom')}</span>
                        </div>
                        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {data.roomOccupancy.map(r => (
                                <div key={r.id} className="border border-slate-200 rounded-xl p-3">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="font-black text-slate-800 flex items-center gap-1.5">
                                            {t('roomWord')} №{r.number}
                                            {r.rented && <span className="text-[9px] font-black text-teal-700 bg-teal-100 px-1.5 py-0.5 rounded-full">{t('rentUpper')}</span>}
                                        </span>
                                        <span className={`text-xs font-black px-2 py-0.5 rounded-full ${
                                            r.rented ? 'bg-sky-100 text-sky-700' :
                                            r.pct === 100 ? 'bg-emerald-100 text-emerald-700' :
                                            r.pct >= 50 ? 'bg-amber-100 text-amber-700' :
                                            'bg-rose-100 text-rose-700'
                                        }`}>{r.pct}%</span>
                                    </div>
                                    <MiniBar value={r.occupied} max={r.capacity} color={r.rented ? 'sky' : r.pct >= 80 ? 'emerald' : r.pct >= 40 ? 'amber' : 'rose'} />
                                    <div className="flex justify-between mt-1 text-[10px] text-slate-400 font-semibold">
                                        <span>{r.rented ? t('rentedOut') : `${t('occupied')}: ${r.occupied}`}</span>
                                        <span>{t('total2')}: {r.capacity}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* TAB: GUESTS */}
            {tab === 'guests' && (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        {[
                            { label: t('activeCount'), value: data.activeGuests.length, icon: Users, color: 'indigo' },
                            { label: t('bookingsCount'), value: data.relGuests.filter(g=>g.status==='booking').length, icon: Clock, color: 'amber' },
                            { label: t('evictedWithDebt'), value: data.relGuests.filter(g=>g.status==='checked_out'&&(chargeOf(g)-getTotalPaid(g))>0).length, icon: AlertCircle, color: 'rose' },
                            { label: t('avgNights'), value: data.avgStay, suffix: ` ${t('daysShort')}`, icon: CalendarDays, color: 'slate' },
                        ].map((s, i) => <TabStat key={i} {...s} />)}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
                            <div className="font-bold text-slate-800 mb-4 text-sm">{t('guestsByCountryNow')}</div>
                            {data.topCountries.length === 0 ? (
                                <div className="text-center text-slate-400 py-4 text-sm">{t('noActiveGuests')}</div>
                            ) : (
                                <div className="space-y-2">
                                    {data.topCountries.map(([country, cnt], i) => {
                                        const pct = Math.round((cnt / (data.activeGuests.length || 1)) * 100);
                                        return (
                                            <div key={i}>
                                                <div className="flex items-center gap-2 mb-0.5">
                                                    {COUNTRY_FLAGS[country] ? <Flag code={COUNTRY_FLAGS[country]} size={16}/> : <span className="text-xs">🌍</span>}
                                                    <span className="flex-1 text-xs font-semibold text-slate-700 truncate">{country}</span>
                                                    <span className="text-xs font-black text-slate-800">{cnt}</span>
                                                    <span className="text-[10px] text-slate-400 w-8 text-right">{pct}%</span>
                                                </div>
                                                <MiniBar value={cnt} max={data.activeGuests.length || 1} color="indigo"/>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                                <span className="font-bold text-slate-800 text-sm">{t('allActiveGuests')}</span>
                                <div className="flex items-center gap-2">
                                    <span className="text-xs text-slate-400">{data.activeGuests.length}</span>
                                    {selectMode && selectedIds.length > 0 && (
                                        <span className="text-xs font-black text-teal-600 bg-teal-50 px-2 py-0.5 rounded-full">{t('selectedCount')}: {selectedIds.length}</span>
                                    )}
                                    <button
                                        onClick={() => { setSelectMode(m => { if (m) setSelectedIds([]); return !m; }); }}
                                        className={`text-xs font-bold px-2.5 py-1.5 rounded-lg transition-colors ${selectMode ? 'bg-teal-600 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-600'}`}>
                                        {selectMode ? t('done') : t('select')}
                                    </button>
                                    <button onClick={() => setGroupModalOpen(true)}
                                        title={t('accountingSheetManual')}
                                        className="flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white transition-colors">
                                        <FileText size={13}/> {t('sheet')}
                                    </button>
                                    <button onClick={() => exportGuestsToExcel(data.activeGuests, currentHostelId)}
                                        title={t('exportExcel')}
                                        className="p-1.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors">
                                        <Download size={13}/>
                                    </button>
                                </div>
                            </div>
                            <div className="overflow-y-auto" style={{ maxHeight: 350 }}>
                                {data.activeGuests.map(g => {
                                    const debt = chargeOf(g) - getTotalPaid(g);
                                    const worker = isContractWorker(g);
                                    const lbl = !worker && g.checkOutDate ? getTimeLeftLabel(g.checkOutDate, nowMs, t) : null;
                                    const isSelected = selectedIds.includes(g.id);
                                    return (
                                        <div key={g.id}
                                            onClick={() => {
                                                if (selectMode) {
                                                    if (worker) return; // продлевается сам — в массовое продление не берём
                                                    setSelectedIds(ids => isSelected ? ids.filter(i => i !== g.id) : [...ids, g.id]);
                                                } else if (onGuestClick) {
                                                    const client = clientByPassport.get(g.passport);
                                                    if (client) onGuestClick(client);
                                                }
                                            }}
                                            className={`flex items-center gap-2 px-4 py-2.5 border-b border-slate-50 transition-colors ${selectMode ? 'cursor-pointer hover:bg-teal-50' : onGuestClick ? 'cursor-pointer hover:bg-teal-50/50' : 'hover:bg-slate-50'} ${isSelected ? 'bg-teal-50' : ''} ${worker ? 'bg-slate-50 opacity-70' : ''}`}>
                                            {selectMode && (
                                                <div className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition-colors ${isSelected ? 'bg-teal-600 border-teal-600' : 'border-slate-300'}`}>
                                                    {isSelected && <CheckCircle2 size={10} className="text-white" strokeWidth={3}/>}
                                                </div>
                                            )}
                                            {COUNTRY_FLAGS[g.country] ? <Flag code={COUNTRY_FLAGS[g.country]} size={16}/> : <User size={14} className="text-slate-300 shrink-0"/>}
                                            <div className="flex-1 min-w-0">
                                                <div className={`text-xs font-bold truncate ${worker ? 'text-slate-500' : 'text-slate-800'}`}>{g.fullName}</div>
                                                <div className="text-[10px] text-slate-400 truncate">{t('roomAbbr')}{g.roomNumber} {t('bedAbbr')}{g.bedId} · {worker ? `👷 ${g.specialty || t('cwWorker')} · ${g.contractGroupName || ''}` : (g.country||'—')}</div>
                                            </div>
                                            {lbl && <span className={`text-[10px] font-semibold ${lbl.color} shrink-0`}>{lbl.text}</span>}
                                            {worker && <span className="text-[10px] font-black text-slate-500 bg-slate-200 px-1.5 py-0.5 rounded-md shrink-0 tabular-nums">{t('cwDays').replace('{n}', workerDays(g))}</span>}
                                            {debt > 0 && <span className="text-[10px] font-black text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded-md shrink-0">-{formatMoney(debt)}</span>}
                                        </div>
                                    );
                                })}
                            </div>
                            {selectMode && data.activeGuests.length > 0 && (
                                <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex items-center gap-2 flex-wrap">
                                    <button
                                        onClick={() => { const pick = data.activeGuests.filter(g => !isContractWorker(g)); setSelectedIds(ids => ids.length === pick.length ? [] : pick.map(g => g.id)); }}
                                        className="text-xs text-slate-500 hover:text-slate-700 font-bold underline">
                                        {selectedIds.length === data.activeGuests.length ? t('deselectAll') : t('selectAll')}
                                    </button>
                                    <div className="flex-1"/>
                                    {selectedIds.length > 0 && (
                                        <>
                                            <button
                                                onClick={() => {
                                                    const sel = data.activeGuests.filter(g => selectedIds.includes(g.id));
                                                    const hid = (currentHostelId && currentHostelId !== 'all') ? currentHostelId : (sel[0]?.hostelId || 'hostel1');
                                                    printGroupReceipt(sel, hid, { lang });
                                                }}
                                                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-black transition-colors">
                                                <FileText size={13}/> {t('toAccounting')}
                                            </button>
                                            <span className="w-px h-5 bg-slate-200"/>
                                            <span className="text-xs text-slate-500 font-semibold">{t('extend')} ({selectedIds.length} {t('peopleShort')}):</span>
                                            <input
                                                type="number" min="1" max="30"
                                                value={bulkDays}
                                                onChange={e => setBulkDays(e.target.value)}
                                                className="w-14 px-2 py-1.5 border border-slate-300 rounded-lg text-xs font-black text-center focus:outline-none focus:ring-2 focus:ring-teal-400"
                                            />
                                            <span className="text-xs text-slate-400">{t('daysShort')}</span>
                                            <button
                                                onClick={() => {
                                                    const d = parseInt(bulkDays) || 1;
                                                    onBulkExtend?.(selectedIds, d);
                                                    setSelectedIds([]);
                                                    setSelectMode(false);
                                                }}
                                                className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-black transition-colors">
                                                + {t('extend')}
                                            </button>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* TAB: ROOMS */}
            {tab === 'rooms' && (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                        <TabStat label={t('totalRooms')} value={data.relRooms.length} icon={BedDouble} color="indigo" />
                        <TabStat label={t('totalIncome')} value={data.roomIncome.reduce((s,r)=>s+r.income,0).toLocaleString()} icon={TrendingUp} color="emerald" sub="UZS" />
                        <TabStat label={t('bestRoom')} value={data.roomIncome[0] ? `№${data.roomIncome[0].number}` : '—'} icon={BarChart3} color="amber" sub={data.roomIncome[0] ? data.roomIncome[0].income.toLocaleString() : ''} />
                    </div>

                    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-100">
                            <span className="font-bold text-slate-800 text-sm">{t('incomeByRoom')}</span>
                            <span className="text-xs text-slate-400 ml-2">{t('expForAllTime')}</span>
                        </div>
                        {data.roomIncome.length === 0 ? (
                            <div className="p-10 text-center text-slate-400 text-sm">{t('noData')}</div>
                        ) : (
                            <div className="p-4 space-y-3">
                                {data.roomIncome.map(r => (
                                    <div key={r.id} className="border border-slate-100 rounded-xl p-3 hover:bg-slate-50 transition-colors">
                                        <div className="flex items-center justify-between mb-2">
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 bg-indigo-100 rounded-xl flex items-center justify-center shrink-0">
                                                    <BedDouble size={16} className="text-indigo-600"/>
                                                </div>
                                                <div>
                                                    <div className="font-black text-slate-800 text-sm">{t('roomWord')} №{r.number}</div>
                                                    <div className="text-[10px] text-slate-400">{r.occupied}/{r.capacity} {t('bedsOccupied')} · {r.pct}%</div>
                                                </div>
                                            </div>
                                            <div className="text-right">
                                                <div className="font-black text-emerald-600 text-base">{r.income.toLocaleString()}</div>
                                                <div className="text-[10px] text-slate-400">UZS</div>
                                            </div>
                                        </div>
                                        <div className="mb-2">
                                            <MiniBar value={r.income} max={data.maxRoomIncome} color="emerald" />
                                        </div>
                                        {r.income > 0 && (
                                            <div className="flex gap-3 flex-wrap text-[10px] font-bold text-slate-500">
                                                <span className="flex items-center gap-1"><DollarSign size={9} className="text-emerald-500"/>{t('cash')}: {r.cash.toLocaleString()}</span>
                                                <span className="flex items-center gap-1"><CreditCard size={9} className="text-indigo-500"/>{t('cardShort')}: {r.card.toLocaleString()}</span>
                                                <span className="flex items-center gap-1"><QrCode size={9} className="text-purple-500"/>{t('qr')}: {r.qr.toLocaleString()}</span>
                                                {r.transfer > 0 && <span className="flex items-center gap-1"><ArrowRightLeft size={9} className="text-sky-500"/>{t('transferShort')}: {r.transfer.toLocaleString()}</span>}
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* TAB: DEBTS */}
            {tab === 'debts' && (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <TabStat label={t('totalDebt')} value={data.totalDebt.toLocaleString()} icon={Wallet} color="rose" sub="UZS" />
                        <TabStat label={t('rentalDebt')} value={data.totalRentalDebt.toLocaleString()} icon={Wallet} color={data.totalRentalDebt > 0 ? 'amber' : 'slate'} sub="UZS" />
                        <TabStat label={t('debtorsCount')} value={data.debtors.length} icon={Users} color="amber" />
                        <TabStat label={t('overdueCount')} value={expired.length} icon={AlertCircle} color={expired.length > 0 ? 'rose' : 'slate'} />
                    </div>

                    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-100">
                            <span className="font-bold text-slate-800 text-sm">{t('debtorsDescending')}</span>
                        </div>
                        {data.debtors.length === 0 ? (
                            <div className="p-10 text-center text-slate-400">
                                <CheckCircle2 size={32} className="mx-auto mb-2 text-emerald-400"/>
                                <div className="font-semibold">{t('noDebts')}</div>
                            </div>
                        ) : (
                            <div className="overflow-y-auto" style={{ maxHeight: 500 }}>
                                {data.debtors.map((g, i) => {
                                    const isExpired = (() => { const co = parseDate(g.checkOutDate); return co && now > co && g.status === 'active'; })();
                                    return (
                                        <div key={g.id} className={`flex items-center gap-3 px-4 py-3 border-b border-slate-50 hover:bg-slate-50 ${isExpired ? 'bg-rose-50/50' : g.isRental ? 'bg-amber-50/40' : ''}`}>
                                            <div className="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center text-[10px] font-black text-slate-500 shrink-0">{i+1}</div>
                                            {g.isRental ? <span className="text-base shrink-0">🏢</span> : COUNTRY_FLAGS[g.country] ? <Flag code={COUNTRY_FLAGS[g.country]} size={16}/> : <User size={14} className="text-slate-300 shrink-0"/>}
                                            <div className="flex-1 min-w-0">
                                                <div className="text-xs font-bold text-slate-800 truncate flex items-center gap-1">
                                                    {g.fullName}
                                                    {g.isRental && <span className="text-[9px] bg-amber-100 text-amber-700 px-1 rounded font-black">{t('rentUpper')}</span>}
                                                    {isExpired && <span className="text-[9px] bg-rose-100 text-rose-600 px-1 rounded font-black">{t('overdueUpper')}</span>}
                                                </div>
                                                <div className="text-[10px] text-slate-400">{g.isRental ? `${t('roomWord')} №${g.roomNumber} · ${t('rentLower')}` : `${t('roomAbbr')}${g.roomNumber} ${t('bedAbbr')}${g.bedId} · ${g.status === 'checked_out' ? t('calCheckedOutLabel') : t('living')}`}</div>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <div className="font-black text-base text-rose-600">-{formatMoney(g.debt)}</div>
                                                <div className="text-[10px] text-slate-400">{t('ofLabel')} {formatMoney(g.totalPrice||0)}</div>
                                            </div>
                                            <div className="w-20 shrink-0">
                                                <MiniBar value={chargeOf(g) - g.debt} max={chargeOf(g)||1} color="emerald"/>
                                                <div className="text-[9px] text-slate-400 mt-0.5 text-center">{Math.round((chargeOf(g)-g.debt)/(chargeOf(g)||1)*100)}% {t('paidShort')}</div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            )}

            <GroupReceiptModal
                open={groupModalOpen}
                onClose={() => setGroupModalOpen(false)}
                defaultHostelId={(currentHostelId && currentHostelId !== 'all') ? currentHostelId : 'hostel1'}
                activeGuests={data.activeGuests}
                lang={lang}
            />
        </div>
    );
};

// Перерисовка — только когда поменялись данные экрана (см. UI/stableView.jsx)
export default stableView(DashboardView);
