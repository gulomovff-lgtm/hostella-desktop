import React, { useState, useMemo, useEffect } from 'react';
import { TrendingUp, TrendingDown, Wallet, Check, Printer, Download, Trash2, Coins, Pencil, Plus, Undo2 } from 'lucide-react';
import SuperPaymentModal from '../Modals/SuperPaymentModal';
import { editableReason } from '../../utils/paymentEdit';
import TRANSLATIONS from '../../constants/translations';
import { HOSTEL_IDS, HOSTEL_INFO, hostelName as hostelNameOf } from '../../constants/hostels';
import Button from '../UI/Button';
import DatePicker from '../UI/DatePicker';
import DebtReportModal from './Reports/DebtReportModal';
import { addDebtSheets } from './Reports/debtExcel';
import { buildDebtReport, expectedProfit } from '../../utils/debtReport';
import { stableView } from '../UI/stableView';
import { describePayment, purposeText, paymentMethods } from '../../utils/cashierTimeline';
import { expenseMethod, splitExpenses, expensesByCategory, canChangeMethod, rowForMethod } from '../../utils/expenseMethod';

// --- Styles ---

// --- Utilities ---
const methodLabel = (m, t) => {
    const labels = { cash: t('cash'), card: t('card'), qr: t('qr'), transfer: t('transferMethod'), split: t('spM_mix') };
    return labels[m] || m || '—';
};

const getLocalDatetimeString = (dateObj) => {
    if (!dateObj) return '';
    const offset = dateObj.getTimezoneOffset() * 60000;
    return new Date(dateObj.getTime() - offset).toISOString().slice(0, 16);
};

const exportToExcel = async (t, data, filename, totalIncome = 0, totalExpense = 0, totalRefund = 0, hostelLabel = '', periodStr = '', debt = null) => {
    const ExcelJS = (await import('exceljs')).default;
    const net = totalIncome - totalExpense - totalRefund;
    const mLabel = (m) => methodLabel(m, t);
    const typeLabel = r => r.type === 'income' ? t('income') : r.category === 'Возврат' ? t('refund') : t('expense');

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Hostella';
    const MONEY = '#,##0';
    const HEAD = 'FF0F9688', TOTAL_FILL = 'FFE8F5F3', ZEBRA = 'FFF1F5F9', TITLE = 'FF1A3C40';
    const thin = { style: 'thin', color: { argb: 'FFE2E8F0' } };
    const box = { top: thin, left: thin, bottom: thin, right: thin };
    const addHeader = (ws, labels) => {
        const r = ws.addRow(labels); r.height = 22;
        r.eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } }; c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }; c.border = box; });
    };
    const boxRow = r => r.eachCell(c => { c.border = box; });
    const fillRow = (r, argb) => r.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } }; });
    const moneyFmt = (ws, idxs) => idxs.forEach(i => { ws.getColumn(i).numFmt = MONEY; ws.getColumn(i).alignment = { horizontal: 'right' }; });
    const widths = (ws, ws_w) => ws_w.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    const titleBlock = (ws, span) => {
        const t1 = ws.addRow([`${t('financialReport')} — ${hostelLabel}`]);
        ws.mergeCells(t1.number, 1, t1.number, span);
        const c1 = t1.getCell(1); c1.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } }; c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TITLE } }; c1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }; t1.height = 28;
        const t2 = ws.addRow([`${t('period')}: ${periodStr}    ·    ${t('generatedAt')}: ${new Date().toLocaleString('ru')}`]);
        ws.mergeCells(t2.number, 1, t2.number, span);
        t2.getCell(1).font = { italic: true, size: 10, color: { argb: 'FF64748B' } };
        ws.addRow([]);
    };

    // ── Лист 1: Операции ──
    const ws1 = wb.addWorksheet(t('operations'), { views: [{ state: 'frozen', ySplit: 4 }] });
    titleBlock(ws1, 9);
    addHeader(ws1, ['№', t('dateTime'), t('typeLabel'), t('expHostel'), t('cashier2'), t('category'), t('amountSumLabel'), t('method'), t('comment')]);
    data.forEach((r, i) => {
        const row = ws1.addRow([i + 1, r.date, typeLabel(r), r.hostel, r.staff, r.category || '—', r.type === 'expense' ? -Math.abs(r.amount) : r.amount, mLabel(r.method), r.comment]);
        boxRow(row);
        if (i % 2) fillRow(row, ZEBRA);
        row.getCell(7).font = { bold: true, color: { argb: r.type === 'income' ? 'FF16A34A' : 'FFEF4444' } };
    });
    ws1.addRow([]);
    const addTot = (label, val, fill) => {
        const r = ws1.addRow(['', label, '', '', '', '', val]);
        r.getCell(2).font = { bold: true }; r.getCell(7).font = { bold: true }; r.getCell(7).numFmt = MONEY;
        if (fill) fillRow(r, fill);
        return r;
    };
    addTot(t('income'), totalIncome);
    addTot(t('expense'), -totalExpense);
    if (totalRefund > 0) addTot(t('refund'), -totalRefund);
    addTot(t('balanceUpper'), net, TOTAL_FILL);
    widths(ws1, [5, 20, 10, 14, 18, 16, 16, 12, 38]);
    moneyFmt(ws1, [7]);

    // ── Лист 2: Сводка ──
    const ws2 = wb.addWorksheet(t('sheetSummary'));
    titleBlock(ws2, 3);
    addHeader(ws2, [t('indicator'), t('valueWord'), t('operationsHeader')]);
    const sumRows = [
        [t('sheetTotalIncome'), totalIncome, data.filter(r => r.type === 'income').length],
        [t('sheetTotalExpense'), -totalExpense, data.filter(r => r.type === 'expense' && r.category !== 'Возврат').length],
        [t('sheetTotalRefund'), -totalRefund, data.filter(r => r.category === 'Возврат').length],
    ];
    sumRows.forEach(rw => { const r = ws2.addRow(rw); boxRow(r); });
    // Расходы по типу: наличные и перечисление, без возвратов гостям
    const expRows = data.filter(r => r.type === 'expense' && r.category !== 'Возврат');
    const split = splitExpenses(expRows);
    [[t('repExpCash'), -split.cash, split.cashCount], [t('repExpTransfer'), -split.transfer, split.transferCount]]
        .forEach(rw => { const r = ws2.addRow(rw); boxRow(r); });
    const balR = ws2.addRow([t('balanceUpper'), net, data.length]); balR.eachCell(c => { c.font = { bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTAL_FILL } }; c.border = box; });
    // Долги: остаток на сегодня, не за период — поэтому отдельным блоком под балансом
    if (debt) {
        ws2.addRow([]);
        const dRows = [
            [t('debtsTodayUpper'), debt.report.totals.debt, debt.report.totals.count],
            [t('ofWhichTransfer'), debt.report.totals.transfer, ''],
            [t('ofWhichCashCard'), debt.report.totals.regular, ''],
        ];
        dRows.forEach(rw => { const r = ws2.addRow(rw); boxRow(r); });
        const expR = ws2.addRow([t('expectedBalanceDebts'), debt.expected, '']);
        expR.eachCell(c => { c.font = { bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTAL_FILL } }; c.border = box; });
    }
    widths(ws2, [26, 20, 12]);
    moneyFmt(ws2, [2]);

    // ── Лист 3: По кассирам ──
    const byStaff = {};
    data.forEach(r => {
        const s = r.staff || '—';
        if (!byStaff[s]) byStaff[s] = { income: 0, expense: 0, refund: 0, count: 0 };
        if (r.type === 'income') byStaff[s].income += r.amount;
        else if (r.category === 'Возврат') byStaff[s].refund += r.amount;
        else byStaff[s].expense += r.amount;
        byStaff[s].count++;
    });
    const staffEntries = Object.entries(byStaff).sort((a, b) => b[1].income - a[1].income);
    if (staffEntries.length) {
        const ws3 = wb.addWorksheet(t('sheetByCashiers'), { views: [{ state: 'frozen', ySplit: 1 }] });
        addHeader(ws3, [t('cashier2'), t('operationsHeader'), t('income'), t('expense'), t('refund'), t('balance')]);
        staffEntries.forEach(([name, v], i) => {
            const r = ws3.addRow([name, v.count, v.income, -v.expense, -v.refund, v.income - v.expense - v.refund]);
            boxRow(r); if (i % 2) fillRow(r, ZEBRA);
        });
        widths(ws3, [22, 10, 16, 16, 16, 16]);
        moneyFmt(ws3, [2, 3, 4, 5, 6]);
    }

    // ── Лист 4: По методам ──
    const byMethod = {};
    data.filter(r => r.type === 'income').forEach(r => { const m = mLabel(r.method); byMethod[m] = (byMethod[m] || 0) + r.amount; });
    const methodEntries = Object.entries(byMethod).sort((a, b) => b[1] - a[1]);
    if (methodEntries.length) {
        const ws4 = wb.addWorksheet(t('sheetByMethods'), { views: [{ state: 'frozen', ySplit: 1 }] });
        addHeader(ws4, [t('paymentMethod'), t('amountSumLabel'), t('sharePercent')]);
        methodEntries.forEach(([method, sum], i) => {
            const r = ws4.addRow([method, sum, totalIncome > 0 ? +((sum / totalIncome) * 100).toFixed(1) : 0]);
            boxRow(r); if (i % 2) fillRow(r, ZEBRA);
        });
        widths(ws4, [18, 16, 12]);
        moneyFmt(ws4, [2]);
    }

    // ── Лист 5: Расходы по разделам и типу ──
    const byCat = expensesByCategory(expRows, t('xlsOther'));
    if (byCat.length) {
        const ws5 = wb.addWorksheet(t('repExpSheet'), { views: [{ state: 'frozen', ySplit: 1 }] });
        addHeader(ws5, [t('category'), t('operationsHeader'), t('cash'), t('transferMethod'), t('total')]);
        byCat.forEach((c, i) => {
            const r = ws5.addRow([c.name, c.count, c.cash, c.transfer, c.total]);
            boxRow(r); if (i % 2) fillRow(r, ZEBRA);
        });
        const r = ws5.addRow([t('total'), expRows.length, split.cash, split.transfer, split.total]);
        r.eachCell(c => { c.font = { bold: true }; c.border = box; }); fillRow(r, TOTAL_FILL);
        widths(ws5, [28, 12, 18, 18, 18]);
        moneyFmt(ws5, [3, 4, 5]);
    }

    // ── Листы с долгами (те же, что в отдельном отчёте по долгам) ──
    if (debt) addDebtSheets(wb, { report: debt.report, hostelLabel, hostelName: debt.hostelName, periodLabel: periodStr, periodNet: net, expected: debt.expected });

    // ── Скачивание ──
    if (wb.worksheets.length === 0) wb.addWorksheet(t('reportSingular'));
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename.replace(/\.xls$/, '.xlsx');
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
};

const printReport = (t, data, totalIncome, totalExpense, totalRefund, filters, users) => {
    const w = window.open('', '', 'width=800,height=600');
    const esc = (v) => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
    const startStr = new Date(filters.start).toLocaleString();
    const endStr = new Date(filters.end).toLocaleString();
    const netBalance = totalIncome - totalExpense - totalRefund;
    const expRows = data.filter(r => r.type === 'expense' && r.category !== 'Возврат');
    const split = splitExpenses(expRows);
    const byCat = expensesByCategory(expRows, t('xlsOther'));
    let html = `<html><head><title>${t('financialReport')}</title>
    <style>
        body { font-family: Arial, sans-serif; padding: 20px; font-size: 12px; }
        table { width: 100%; border-collapse: collapse; margin-top: 20px; }
        th, td { border: 1px solid #ccc; padding: 5px; text-align: left; }
        th { background-color: #f2f2f2; }
        .header { text-align: center; margin-bottom: 20px; }
        .summary { display: flex; justify-content: space-between; margin: 20px 0; border: 1px solid #000; padding: 10px; }
        .income { color: green; } .expense { color: red; }
        .balance { font-weight: bold; font-size: 14px; }
    </style></head><body>
    <div class="header"><h2>${t('financialReport')}</h2><p>${startStr} — ${endStr}</p></div>
    <div class="summary">
        <div>${t('income')}: <span class="income">+${totalIncome.toLocaleString()}</span></div>
        <div>${t('expense')}: <span class="expense">-${totalExpense.toLocaleString()}</span></div>
        ${totalRefund > 0 ? `<div>${t('refund')}: <span class="expense">-${totalRefund.toLocaleString()}</span></div>` : ''}
        <div class="balance">${t('total')}: ${netBalance.toLocaleString()}</div>
    </div>
    ${byCat.length ? `<table><thead><tr><th>${t('repExpTitle')}</th><th>${t('cash')}</th><th>${t('transferMethod')}</th><th>${t('total')}</th></tr></thead><tbody>${
        byCat.map(c => `<tr><td>${esc(c.name)}</td><td>${c.cash.toLocaleString()}</td><td>${c.transfer.toLocaleString()}</td><td>${c.total.toLocaleString()}</td></tr>`).join('')
    }<tr><td><b>${t('total')}</b></td><td><b>${split.cash.toLocaleString()}</b></td><td><b>${split.transfer.toLocaleString()}</b></td><td><b>${split.total.toLocaleString()}</b></td></tr></tbody></table>` : ''}
    <table><thead><tr><th>${t('date')}</th><th>${t('typeLabel')}</th><th>${t('amount')}</th><th>${t('method')}</th><th>${t('cashier2')}</th><th>${t('description')}</th></tr></thead><tbody>`;
    data.forEach(row => {
        const staffName = users.find(u => u.id === row.staffId || u.login === row.staffId)?.name || t('deletedCashier');
        const typeLabel = row.type === 'income' ? t('income') : t('expense');
        const typeClass = row.type === 'income' ? 'income' : 'expense';
        html += `<tr><td>${new Date(row.date).toLocaleString()}</td><td class="${typeClass}">${typeLabel}</td>
            <td>${parseInt(row.amount).toLocaleString()}</td><td>${esc(methodLabel(row.method, t))}</td>
            <td>${esc(staffName)}</td><td>${esc(row._detail || row.comment || '-')}</td></tr>`;
    });
    html += `</tbody></table></body></html>`;
    w.document.write(html);
    w.document.close();
    w.print();
};

// --- ReportsView ---
const ReportsView = ({ payments, expenses, users, guests, currentUser, onDeletePayment, onSuperSavePayment = null, onCashToTerminal, selectedHostelFilter, hostels, lang, rooms = [], contractGroups = [] }) => {
    const t = (k) => TRANSLATIONS[lang][k];
    const HOSTEL_LIST = HOSTEL_IDS.map(id => ({ id, name: hostels?.[id]?.name || hostelNameOf(id, lang) }));
    // Отчёт привязан к хостелу из верхнего переключателя (данные уже отфильтрованы по нему)
    const initialHostel = (selectedHostelFilter && selectedHostelFilter !== 'all')
        ? selectedHostelFilter
        : (currentUser.role === 'admin' && currentUser.hostelId !== 'all' ? currentUser.hostelId : '');
    const [tempFilters, setTempFilters] = useState({
        start: getLocalDatetimeString(new Date(new Date().setHours(0,0,0,0))),
        end: getLocalDatetimeString(new Date(new Date().setHours(23,59,59,999))),
        staffId: '',
        method: '',
        type: '',
        hostelId: initialHostel
    });
    const [filters, setFilters] = useState({
        start: getLocalDatetimeString(new Date(new Date().setHours(0,0,0,0))),
        end: getLocalDatetimeString(new Date(new Date().setHours(23,59,59,999))),
        staffId: '',
        method: '',
        type: '',
        hostelId: initialHostel
    });
    // Синхронизируем фильтр хостела с верхним переключателем
    useEffect(() => {
        if (selectedHostelFilter && selectedHostelFilter !== 'all') {
            setFilters(f => ({ ...f, hostelId: selectedHostelFilter }));
            setTempFilters(f => ({ ...f, hostelId: selectedHostelFilter }));
        }
    }, [selectedHostelFilter]);
    const [exporting, setExporting] = useState(false);
    const [debtReportOpen, setDebtReportOpen] = useState(false);
    const hostelName = (id) => hostels?.[id]?.name
        || (HOSTEL_INFO[id] ? hostelNameOf(id, lang) : id || '—');
    const [activePreset, setActivePreset] = useState('today');
    const fInput = "w-full px-3 py-2 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all text-sm font-medium text-slate-700";
    const fLabel = "block text-[10px] font-bold text-slate-400 mb-1 uppercase tracking-wide ml-1";
    const handleApplyFilters = () => {
        if (tempFilters.start && tempFilters.end && tempFilters.start > tempFilters.end) {
            // Автоматически меняем местами если «С» позже «По»
            setFilters({ ...tempFilters, start: tempFilters.end, end: tempFilters.start });
            setTempFilters(p => ({ ...p, start: p.end, end: p.start }));
        } else {
            setFilters(tempFilters);
        }
    };

    const [cashToTerminalOpen, setCashToTerminalOpen] = useState(false);
    const [cttAmount, setCttAmount] = useState('');
    const [cttComment, setCttComment] = useState('');
    const [cttDate, setCttDate] = useState('');
    const [cttReceipt, setCttReceipt] = useState(null); // base64 image
    const [cttDragOver, setCttDragOver] = useState(false);
    const [receiptViewer, setReceiptViewer] = useState(null); // lightbox
    const [deletingId, setDeletingId] = useState(null);   // удаление в процессе — блокируем кнопку
    // Ручная оплата супера: null — закрыто, {} — новая, запись кассы — исправление
    const [superPay, setSuperPay] = useState(null);
    const canSuperPay = currentUser.role === 'super' && !!onSuperSavePayment;
    // Строка под фильтром способа может быть частью смешанной оплаты (_full — вся запись):
    // правка и удаление всегда идут по целой записи.
    const fullOf = (item) => item._full || item;
    const canEditRow = (item) => canSuperPay && item.type === 'income' && !editableReason(fullOf(item));

    // Удаление записи кассы: подтверждение + защита от повторных кликов.
    // Раньше по «залипшей» кнопке кликали несколько раз и оплата гостя откатывалась
    // столько же раз, уводя его в минус.
    const askDelete = async (id, type, item) => {
        if (deletingId) return;
        const sum = (parseInt(item?.amount) || 0).toLocaleString('ru');
        const what = type === 'income' ? t('deleteIncomeWord') : t('deleteExpenseWord');
        const msg = t('deleteConfirmMsg').replace('{what}', what).replace('{sum}', sum)
            + (item?.guestId ? '\n' + t('deletePaymentReduceNote') : '');
        if (!window.confirm(msg)) return;
        setDeletingId(id);
        try { await onDeletePayment(id, type, item); }
        finally { setDeletingId(null); }
    };
    const openCTT = () => {
        setCttDate(getLocalDatetimeString(new Date()));
        setCashToTerminalOpen(true);
    };
    const closeCTT = () => { setCashToTerminalOpen(false); setCttAmount(''); setCttComment(''); setCttDate(''); setCttReceipt(null); };
    const loadReceiptFile = (file) => {
        if (!file || !file.type.startsWith('image/')) return;
        const reader = new FileReader();
        reader.onload = (e) => setCttReceipt(e.target.result);
        reader.readAsDataURL(file);
    };
    const handleSubmitCTT = async () => {
        const amt = parseInt(cttAmount);
        if (!amt || amt <= 0) return;
        const dateOverride = cttDate ? new Date(cttDate).toISOString() : null;
        await onCashToTerminal(amt, cttComment, dateOverride, cttReceipt);
        closeCTT();
    };

    // «За что оплата»: заселение N сут. до …, продление +N сут. до …, доплата,
    // погашение долга, услуги… + гость и комната; смешанная — по способам.
    const guestsById = useMemo(() => new Map(guests.map(g => [g.id, g])), [guests]);
    const incomeDetail = React.useCallback((p) => {
        const text = purposeText(describePayment(p, guestsById.get(p.guestId) || null), t);
        if (p.method !== 'split') return text;
        const m = paymentMethods(p);
        const parts = [['cash', t('cash')], ['card', t('card')], ['qr', t('qr')], ['transfer', t('transferMethod')], ['balance', t('ctlBalanceMethod')]]
            .filter(([k]) => m[k] > 0).map(([k, l]) => `${l} ${m[k].toLocaleString('ru-RU')}`);
        return parts.length > 1 ? `${text} (${parts.join(' + ')})` : text;
    }, [guestsById, lang]); // eslint-disable-line react-hooks/exhaustive-deps

    const allTransactions = useMemo(() => {
        const incomes = payments.map(p => {
            let hId = p.hostelId;
            if (!hId && p.staffId) {
                const staff = users.find(u => u.id === p.staffId || u.login === p.staffId);
                if (staff) hId = staff.hostelId;
            }
            // cash_to_terminal: keep original type so it renders separately
            if (p.type === 'cash_to_terminal') return { ...p, id: p.id, hostelId: hId };
            return { ...p, type: 'income', id: p.id, hostelId: hId, _detail: incomeDetail(p) };
        });
        const outcomes = expenses.map(e => {
            let hId = e.hostelId;
            if (!hId && e.staffId) { 
                const staff = users.find(u => u.id === e.staffId || u.login === e.staffId);
                if (staff) hId = staff.hostelId;
            }
            return { ...e, type: 'expense', method: expenseMethod(e), id: e.id, hostelId: hId };
        });
        // Время считаем один раз на запись: разбор дат в сравнении был главной тратой экрана
        const time = new Map();
        const all = [...incomes, ...outcomes];
        all.forEach(t => time.set(t, new Date(t.date).getTime()));
        return all.sort((a, b) => time.get(b) - time.get(a));
    }, [payments, expenses, users, incomeDetail]);

    // «Наличные» — только наличный приход и только расходы, оплаченные наличными
    // (владелец 30.12.2026); от смешанной оплаты берётся часть этим способом.
    const filteredData = useMemo(() => allTransactions.map(r => rowForMethod(r, filters.method)).filter(t => {
        if (!t) return false;
        const tTime = new Date(t.date).getTime();
        const startTime = filters.start ? new Date(filters.start).getTime() : 0;
        const endTime = filters.end ? new Date(filters.end).getTime() : Infinity;
        const matchesDate = tTime >= startTime && tTime <= endTime;
        const matchesStaff = filters.staffId ? (t.staffId === filters.staffId || (users.find(u=>u.id===filters.staffId)?.login === t.staffId)) : true;
        const matchesType = filters.type === 'refund'
            ? (t.type === 'expense' && t.category === 'Возврат')
            : filters.type === 'expense'
                ? (t.type === 'expense' && t.category !== 'Возврат')
                : filters.type === 'income'
                    ? t.type === 'income'
                    : true;
        const matchesHostel = filters.hostelId ? t.hostelId === filters.hostelId : true;
        // cash_to_terminal: показываем только если тип «инкассация» или фильтр не задан
        if (t.type === 'cash_to_terminal') return (filters.type === 'ctt' || !filters.type) && matchesDate && matchesStaff && matchesHostel;
        if (filters.type === 'ctt') return false;
        if (parseInt(t.amount) === 0) return false;
        return matchesDate && matchesStaff && matchesType && matchesHostel;
    }), [allTransactions, filters, users]);

    const availableCashiers = useMemo(() => {
        if (!tempFilters.hostelId) return users; 
        return users.filter(u => u.hostelId === tempFilters.hostelId || u.hostelId === 'all');
    }, [users, tempFilters.hostelId]);

    const totalIncome  = filteredData.filter(t => t.type === 'income').reduce((sum, t) => sum + (parseInt(t.amount)||0), 0);
    const totalRefund  = filteredData.filter(t => t.type === 'expense' && t.category === 'Возврат').reduce((sum, t) => sum + (parseInt(t.amount)||0), 0);
    const totalExpense = filteredData.filter(t => t.type === 'expense' && t.category !== 'Возврат').reduce((sum, t) => sum + (parseInt(t.amount)||0), 0);
    const totalCTT     = filteredData.filter(t => t.type === 'cash_to_terminal').reduce((sum, t) => sum + (parseInt(t.amount)||0), 0);

    // Расходы за период: откуда деньги (касса кассиров / админ) и чем заплачено
    const expRows = useMemo(() => filteredData.filter(x => x.type === 'expense' && x.category !== 'Возврат'), [filteredData]);
    const expSplit = useMemo(() => splitExpenses(expRows), [expRows]);
    const expByCat = useMemo(() => expensesByCategory(expRows, t('xlsOther')), [expRows, lang]); // eslint-disable-line react-hooks/exhaustive-deps
    const cashFromShifts = useMemo(() => splitExpenses(expRows.filter(x => !canChangeMethod(x, users))).cash, [expRows, users]);

    // Долги на сегодня: нужны и кнопке «Долги», и общему Excel-отчёту.
    // Считаются от текущего состояния, период фильтра на них не влияет.
    const debtReport = useMemo(
        () => buildDebtReport({ guests, rooms, contractGroups, payments, hostelId: filters.hostelId || null, lang }),
        [guests, rooms, contractGroups, payments, filters.hostelId, lang]);

    const handleExport = async () => {
        if (exporting) return;
        setExporting(true);
        try {
        const hostelLabel = filters.hostelId
            ? (HOSTEL_LIST.find(h => h.id === filters.hostelId)?.name || filters.hostelId)
            : t('expAllHostels');
        const periodStr = `${new Date(filters.start).toLocaleString('ru')} — ${new Date(filters.end).toLocaleString('ru')}`;
        const CATEGORY_RU = { accommodation: t('accommodation') };
        const exportData = filteredData.map(item => ({
            date: new Date(item.date).toLocaleString('ru'),
            type: item.type,
            category: CATEGORY_RU[item.category] || item.category || (item.type === 'income' ? t('payment') : t('expense')),
            staff: users.find(u => u.id === item.staffId || u.login === item.staffId)?.name || '—',
            hostel: HOSTEL_LIST.find(h => h.id === item.hostelId)?.name || item.hostelId || '—',
            amount: parseInt(item.amount) || 0,
            method: item.method || '-',
            comment: item._detail || item.comment || (item.guestId ? guestsById.get(item.guestId)?.fullName : null) || '—',
        }));
        const dateFrom = new Date(filters.start).toLocaleDateString('ru').replace(/\./g, '-');
        const dateTo   = new Date(filters.end).toLocaleDateString('ru').replace(/\./g, '-');
        const sortLabel = filters.type ? filters.type : 'все';
        const hostelSlug = filters.hostelId
            ? (HOSTEL_LIST.find(h => h.id === filters.hostelId)?.name || filters.hostelId).replace(/\s/g, '_')
            : 'Все_хостелы';
        const fname = `Hostella_${dateFrom}_${dateTo}_${sortLabel}_${hostelSlug}.xls`;
        await exportToExcel(t, exportData, fname, totalIncome, totalExpense, totalRefund, hostelLabel, periodStr, {
            report: debtReport,
            expected: expectedProfit(net, debtReport.totals.debt),
            hostelName,
        });
        } catch (e) {
            console.error('Excel export failed:', e);
            alert(t('excelFailedError').replace('{msg}', e?.message || t('unknownError')));
        } finally {
            setExporting(false);
        }
    };

    const applyPreset = (preset) => {
        const now = new Date();
        let s, e;
        if (preset === 'today') {
            s = new Date(now); s.setHours(0,0,0,0);
            e = new Date(now); e.setHours(23,59,59,999);
        } else if (preset === 'yesterday') {
            s = new Date(now); s.setDate(s.getDate()-1); s.setHours(0,0,0,0);
            e = new Date(now); e.setDate(e.getDate()-1); e.setHours(23,59,59,999);
        } else if (preset === 'week') {
            s = new Date(now); s.setDate(s.getDate()-6); s.setHours(0,0,0,0);
            e = new Date(now); e.setHours(23,59,59,999);
        } else if (preset === 'month') {
            s = new Date(now.getFullYear(), now.getMonth(), 1);
            e = new Date(now); e.setHours(23,59,59,999);
        }
        const nf = { ...tempFilters, start: getLocalDatetimeString(s), end: getLocalDatetimeString(e) };
        setTempFilters(nf); setFilters(nf);
        setActivePreset(preset);
    };
    const net = totalIncome - totalExpense - totalRefund;

    const initials = (name) => (name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
    const hostelBadge = (selectedHostelFilter && selectedHostelFilter !== 'all')
        ? (HOSTEL_LIST.find(h => h.id === selectedHostelFilter)?.name || selectedHostelFilter)
        : (filters.hostelId ? (HOSTEL_LIST.find(h => h.id === filters.hostelId)?.name || filters.hostelId) : t('expAllHostels'));
    const periodLabel = `${new Date(filters.start).toLocaleDateString('ru')} — ${new Date(filters.end).toLocaleDateString('ru')}`;

    return (
        <>
        <div className="space-y-5 animate-in fade-in">
            {/* -- HEADER -- */}
            <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                    <h1 className="text-xl sm:text-2xl font-black text-slate-800 tracking-tight">{t('financialReport')}</h1>
                    <p className="text-xs text-slate-400 font-semibold mt-0.5">{periodLabel}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-indigo-50 text-indigo-700 text-xs font-black border border-indigo-100 shadow-sm">
                    🏨 {hostelBadge}
                </span>
            </div>

            {/* -- SUMMARY CARDS -- */}
            {/* Цвет по смыслу (владелец 06.12.2026: «должно быть отличие визуально»): приход — зелёный,
                расход — красный, возврат — жёлтый, баланс — фирменный бирюзовый (в минусе — серый).
                Заливка инлайном: palette.css перекрашивает tailwind-градиенты в бирюзу. */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                {[
                    { label: t('income'),  Icon: TrendingUp,   bg: ['#34a874', '#23805a'], val: `+${totalIncome.toLocaleString()}`,  count: filteredData.filter(x=>x.type==='income').length },
                    { label: t('expense'), Icon: TrendingDown, bg: ['#d9534a', '#b2362e'], val: `-${totalExpense.toLocaleString()}`, count: filteredData.filter(x=>x.type==='expense'&&x.category!=='Возврат').length },
                    { label: t('refund'),  Icon: Undo2,        bg: ['#d9a21c', '#ad7c0a'], val: `-${totalRefund.toLocaleString()}`,  count: filteredData.filter(x=>x.type==='expense'&&x.category==='Возврат').length },
                    { label: t('balance'), Icon: Wallet,       bg: net >= 0 ? ['#1f8a5b', '#145a3c'] : ['#5b6b70', '#414e52'], val: `${net >= 0 ? '+' : ''}${net.toLocaleString()}`, count: `${filteredData.length} ${t('allTotalWord')}` },
                ].map(({ label, Icon, bg, val, count }) => (
                    <div key={label} className="dash-card relative overflow-hidden rounded-3xl p-4 sm:p-5 text-white"
                        style={{ background: `linear-gradient(135deg, ${bg[0]}, ${bg[1]})`, boxShadow: `0 10px 24px -12px ${bg[1]}` }}>
                        <div className="absolute -top-6 -right-6 w-24 h-24 rounded-full bg-white/10 pointer-events-none" />
                        <div className="relative flex items-center gap-2 mb-3">
                            <div className="w-9 h-9 rounded-xl bg-white/20 backdrop-blur flex items-center justify-center"><Icon size={18}/></div>
                            <span className="text-xs font-black uppercase tracking-wider opacity-90">{label}</span>
                        </div>
                        <div className="rep-val relative font-black tracking-tight tabular-nums leading-none whitespace-nowrap">{val}</div>
                        <div className="relative inline-block text-[10px] font-bold mt-2.5 px-2 py-0.5 rounded-full bg-white/15">{typeof count === 'number' ? `${count} ${t('operationsCount')}` : count}</div>
                    </div>
                ))}
            </div>

            {totalCTT > 0 && (
                <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-2xl px-5 py-3 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-blue-700">
                        <span className="text-lg">🏦</span>
                        <span className="font-bold text-sm">{t('incassationForPeriod')}</span>
                    </div>
                    <span className="font-black text-blue-800 text-lg">{totalCTT.toLocaleString()} {t('sum')}</span>
                </div>
            )}

            {/* -- FILTERS -- */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200">
                <div className="flex gap-1.5 p-2.5 border-b border-slate-100 bg-slate-50/70 overflow-x-auto scrollbar-hide rounded-t-2xl">
                    {[['today',t('today2')],['yesterday',t('yesterday')],['week',t('exp7Days')],['month',t('thisMonth')]].map(([k,l]) => {
                        const on = activePreset === k;
                        return (
                            <button key={k} onClick={() => applyPreset(k)}
                                className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all active:scale-95 ${on ? 'bg-indigo-600 text-white border border-indigo-600 shadow-sm' : 'bg-white border border-slate-200 text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700'}`}>
                                {l}
                            </button>
                        );
                    })}
                </div>
                <div className="p-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                    <div>
                        <label className={fLabel}>{t('from')}</label>
                        <DatePicker value={(tempFilters.start||'').slice(0,10)} placeholder={t('date')} className={fInput} lang={lang}
                            onChange={(d)=>{ setTempFilters({...tempFilters, start: d ? d + 'T00:00' : ''}); setActivePreset(''); }}/>
                    </div>
                    <div>
                        <label className={fLabel}>{t('to')}</label>
                        <DatePicker value={(tempFilters.end||'').slice(0,10)} placeholder={t('date')} className={fInput} lang={lang}
                            onChange={(d)=>{ setTempFilters({...tempFilters, end: d ? d + 'T23:59' : ''}); setActivePreset(''); }}/>
                    </div>
                    <div>
                        <label className={fLabel}>{t('typeLabel')}</label>
                        <select className={fInput} value={tempFilters.type} onChange={e=>setTempFilters({...tempFilters,type:e.target.value})}>
                            <option value="">{t('all')}</option>
                            <option value="income">{t('income')}</option>
                            <option value="expense">{t('expense')}</option>
                            <option value="refund">{t('refund')}</option>
                            <option value="ctt">{t('incassation')}</option>
                        </select>
                    </div>
                    <div>
                        <label className={fLabel}>{t('method')}</label>
                        <select className={fInput} value={tempFilters.method} onChange={e=>setTempFilters({...tempFilters,method:e.target.value})}>
                            <option value="">{t('all')}</option>
                            <option value="cash">{t('cash')}</option>
                            <option value="card">{t('card')}</option>
                            <option value="qr">{t('qr')}</option>
                            <option value="transfer">{t('transferMethod')}</option>
                        </select>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                        <label className={fLabel}>{t('staff')}</label>
                        <select className={fInput} value={tempFilters.staffId} onChange={e=>setTempFilters({...tempFilters,staffId:e.target.value})}>
                            <option value="">{t('all')}</option>
                            {availableCashiers.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}
                        </select>
                    </div>
                </div>
                <div className="px-3 pb-3 flex flex-wrap gap-2 border-t border-slate-100 pt-2.5">
                    <button onClick={handleApplyFilters} className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-bold shadow-sm transition-all active:scale-95">
                        <Check size={15}/> {t('apply')}
                    </button>
                    <button onClick={() => printReport(t, filteredData, totalIncome, totalExpense, totalRefund, filters, users)} className="flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 rounded-xl text-sm font-bold transition-colors">
                        <Printer size={15}/> {t('printReport')}
                    </button>
                    <button onClick={handleExport} disabled={exporting} className="flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 rounded-xl text-sm font-bold transition-colors disabled:opacity-60">
                        <Download size={15}/> {exporting ? t('generating') : 'Excel'}
                    </button>
                    {canSuperPay && (
                        <button onClick={() => setSuperPay({})} className="flex items-center gap-1.5 px-3.5 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-sm font-bold shadow-sm transition-colors active:scale-95">
                            <Plus size={15}/> {t('spAddBtn')}
                        </button>
                    )}
                    <button onClick={() => setDebtReportOpen(true)} className="flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-sm font-bold shadow-sm transition-colors active:scale-95">
                        <Coins size={15}/> {t('debts')}
                    </button>
                    {onCashToTerminal && (
                        <button onClick={openCTT} className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold shadow-sm transition-colors active:scale-95">
                            🏦 {t('incassation')}
                        </button>
                    )}
                </div>
            </div>

            {/* -- РАСХОДЫ: ОТКУДА И СКОЛЬКО -- */}
            {expRows.length > 0 && (
                <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 space-y-3">
                    <div className="font-black text-slate-800">{t('repExpTitle')}</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {[
                            [t('repExpShift'), cashFromShifts, t('cash')],
                            [t('repExpAdmin'), expSplit.cash - cashFromShifts, t('cash')],
                            [t('repExpAdmin'), expSplit.transfer, t('transferMethod')],
                        ].map(([from, sum, how], i) => (
                            <div key={i} className="rounded-xl border border-slate-200 px-3.5 py-2.5">
                                <div className="text-xs font-semibold text-slate-500">{how} · {from}</div>
                                <div className="text-lg font-black text-slate-800 tabular-nums">{sum.toLocaleString('ru-RU')}</div>
                            </div>
                        ))}
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left">
                            <thead>
                                <tr className="text-xs font-semibold text-slate-500 border-b border-slate-200">
                                    <th className="py-2 pr-3">{t('category')}</th>
                                    <th className="py-2 px-3 text-right">{t('cash')}</th>
                                    <th className="py-2 px-3 text-right">{t('transferMethod')}</th>
                                    <th className="py-2 pl-3 text-right">{t('total')}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 tabular-nums">
                                {expByCat.map(c => (
                                    <tr key={c.name}>
                                        <td className="py-2 pr-3 text-slate-700">{c.name}</td>
                                        <td className="py-2 px-3 text-right text-slate-600 whitespace-nowrap">{c.cash ? c.cash.toLocaleString('ru-RU') : '—'}</td>
                                        <td className="py-2 px-3 text-right text-slate-600 whitespace-nowrap">{c.transfer ? c.transfer.toLocaleString('ru-RU') : '—'}</td>
                                        <td className="py-2 pl-3 text-right font-bold text-slate-800 whitespace-nowrap">{c.total.toLocaleString('ru-RU')}</td>
                                    </tr>
                                ))}
                                <tr className="font-black text-slate-800">
                                    <td className="py-2 pr-3">{t('total')}</td>
                                    <td className="py-2 px-3 text-right whitespace-nowrap">{expSplit.cash.toLocaleString('ru-RU')}</td>
                                    <td className="py-2 px-3 text-right whitespace-nowrap">{expSplit.transfer.toLocaleString('ru-RU')}</td>
                                    <td className="py-2 pl-3 text-right whitespace-nowrap">{expSplit.total.toLocaleString('ru-RU')}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* -- TRANSACTIONS (Mobile) -- */}
            <div className="lg:hidden space-y-2">
                {filteredData.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-slate-400">{t('noData')}</div>
                ) : filteredData.map((item, i) => {
                    const staffName = users.find(u=>u.id===item.staffId||u.login===item.staffId)?.name||'—';
                    const detail = item._detail||item.comment||(item.guestId?guestsById.get(item.guestId)?.fullName:null)||'—';
                    const hostelName = HOSTEL_LIST.find(h=>h.id===item.hostelId)?.name||item.hostelId||'—';
                    const isIncome = item.type==='income';
                    const isCTT = item.type === 'cash_to_terminal';
                    if (isCTT) return (
                        <div key={i} className="bg-blue-50 rounded-2xl border border-blue-200 p-3.5 shadow-sm">
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-blue-100 text-blue-700 text-base">🏦</div>
                                    <div>
                                        <div className="font-bold text-sm text-blue-900 leading-tight">{detail}</div>
                                        <div className="text-xs text-blue-500">{staffName} · {hostelName}</div>
                                    </div>
                                </div>
                                <div className="text-right shrink-0">
                                    <div className="font-black text-base text-blue-700">{parseInt(item.amount).toLocaleString()}</div>
                                    <div className="text-[10px] text-blue-400">{new Date(item.date).toLocaleString('ru',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</div>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 mt-2.5 pt-2.5 border-t border-blue-100">
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-200 text-blue-800">{t('incassationUpper')}</span>
                                {item.receipt && (
                                    <button onClick={() => setReceiptViewer(item.receipt)} className="ml-1 text-[10px] font-bold text-blue-600 hover:underline flex items-center gap-1">🧾 {t('printCheck')}</button>
                                )}
                                {currentUser.role==='super' && (
                                    <button onClick={()=>askDelete(item.id,'income',item)} disabled={deletingId===item.id} className="ml-auto p-1 text-rose-400 hover:bg-rose-50 rounded-lg disabled:opacity-40 disabled:cursor-wait"><Trash2 size={13}/></button>
                                )}
                            </div>
                        </div>
                    );
                    return (
                        <div key={i} className={`bg-white rounded-2xl border p-3.5 shadow-sm ${ isIncome ? 'border-emerald-100' : 'border-rose-100' }`}>
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${ isIncome ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700' }`}>
                                        {isIncome ? <TrendingUp size={16}/> : <TrendingDown size={16}/>}
                                    </div>
                                    <div>
                                        <div className="font-bold text-sm text-slate-800 leading-tight">{detail}</div>
                                        <div className="text-xs text-slate-400">{staffName} · {hostelName}</div>
                                    </div>
                                </div>
                                <div className="text-right shrink-0">
                                    <div className={`font-black text-base ${ isIncome ? 'text-emerald-600' : 'text-rose-600' }`}>
                                        {isIncome?'+':'-'}{parseInt(item.amount).toLocaleString()}
                                    </div>
                                    <div className="text-[10px] text-slate-400">{new Date(item.date).toLocaleString('ru',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</div>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 mt-2.5 pt-2.5 border-t border-slate-100">
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${ isIncome ? 'bg-emerald-100 text-emerald-700' : item.category === 'Возврат' ? 'bg-amber-100 text-amber-700' : 'bg-rose-100 text-rose-700' }`}>
                                    {isIncome ? t('incomeUpper') : item.category === 'Возврат' ? t('refundUpper') : t('expenseUpper')}
                                </span>
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{methodLabel(item.method, t)}</span>
                                {canEditRow(item) && (
                                    <button onClick={()=>setSuperPay(fullOf(item))} title={t('spEdit')} className="ml-auto p-1 text-slate-400 hover:bg-slate-100 rounded-lg"><Pencil size={13}/></button>
                                )}
                                {currentUser.role==='super' && (
                                    <button onClick={()=>askDelete(item.id,item.type,fullOf(item))} disabled={deletingId===item.id} className={`${canEditRow(item) ? '' : 'ml-auto '}p-1 text-rose-400 hover:bg-rose-50 rounded-lg disabled:opacity-40 disabled:cursor-wait`}><Trash2 size={13}/></button>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* -- TRANSACTIONS (Desktop) -- */}
            <div className="hidden lg:block bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                        <thead>
                            <tr className="bg-slate-50 text-slate-400 uppercase text-[10px] font-bold tracking-wider border-b border-slate-200">
                                <th className="px-4 py-3">{t('date')}</th>
                                <th className="px-4 py-3">{t('expHostel')}</th>
                                <th className="px-4 py-3">{t('typeLabel')}</th>
                                <th className="px-4 py-3">{t('amount')}</th>
                                <th className="px-4 py-3">{t('method')}</th>
                                <th className="px-4 py-3">{t('staff')}</th>
                                <th className="px-4 py-3">{t('details')}</th>
                                {currentUser.role==='super' && <th className="px-4 py-3"/>}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {filteredData.length===0 ? (
                                <tr><td colSpan={8} className="p-8 text-center text-slate-400">{t('noData')}</td></tr>
                            ) : filteredData.map((item,i) => {
                                const staffName = users.find(u=>u.id===item.staffId||u.login===item.staffId)?.name||'—';
                                const detail = item._detail||item.comment||(item.guestId?guestsById.get(item.guestId)?.fullName:null)||'—';
                                const hostelName = HOSTEL_LIST.find(h=>h.id===item.hostelId)?.name||'—';
                                const isIncome = item.type==='income';
                                const isCTT = item.type === 'cash_to_terminal';
                                if (isCTT) return (
                                    <tr key={i} className="bg-blue-50/60 hover:bg-blue-100/40 transition-colors">
                                        <td className="px-4 py-3 text-blue-500 text-xs whitespace-nowrap">{new Date(item.date).toLocaleString('ru')}</td>
                                        <td className="px-4 py-3 text-xs font-semibold text-blue-600">{hostelName}</td>
                                        <td className="px-4 py-3">
                                            <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-1 rounded-full bg-blue-200 text-blue-800">🏦 {t('incassationUpper')}</span>
                                        </td>
                                        <td className="px-4 py-3 font-black text-sm text-blue-700">{parseInt(item.amount).toLocaleString()}</td>
                                        <td className="px-4 py-3 uppercase text-[10px] font-bold text-blue-400">{t('cashAbbr')}</td>
                                        <td className="px-4 py-3 text-sm text-blue-700">{staffName}</td>
                                        <td className="px-4 py-3 text-xs text-blue-500 max-w-[200px]">
                                            <span className="truncate block">{detail}</span>
                                            {item.receipt && (
                                                <button onClick={() => setReceiptViewer(item.receipt)} className="text-blue-600 font-bold hover:underline flex items-center gap-1 mt-0.5">🧾 {t('printCheck')}</button>
                                            )}
                                        </td>
                                        {currentUser.role==='super' && (
                                            <td className="px-4 py-3">
                                                <button onClick={()=>askDelete(item.id,'income',item)} disabled={deletingId===item.id} className="p-1.5 text-rose-400 hover:bg-rose-50 rounded-lg disabled:opacity-40 disabled:cursor-wait"><Trash2 size={14}/></button>
                                            </td>
                                        )}
                                    </tr>
                                );
                                return (
                                    <tr key={i} className="hover:bg-slate-50/70 transition-colors">
                                        <td className="px-4 py-3 text-slate-500 text-xs whitespace-nowrap">{new Date(item.date).toLocaleString('ru')}</td>
                                        <td className="px-4 py-3 text-xs font-semibold text-slate-600">{hostelName}</td>
                                        <td className="px-4 py-3">
                                            <span className={`inline-flex items-center gap-1 text-[10px] font-black px-2 py-1 rounded-full ${ isIncome ? 'bg-emerald-100 text-emerald-700' : item.category === 'Возврат' ? 'bg-amber-100 text-amber-700' : 'bg-rose-100 text-rose-700' }`}>
                                                {isIncome ? <TrendingUp size={10}/> : <TrendingDown size={10}/>}
                                                {isIncome ? t('incomeUpper') : item.category === 'Возврат' ? t('refundUpper') : t('expenseUpper')}
                                            </span>
                                        </td>
                                        <td className={`px-4 py-3 font-black text-sm tabular-nums ${ isIncome ? 'text-emerald-600' : 'text-rose-600' }`}>
                                            {isIncome?'+':'-'}{parseInt(item.amount).toLocaleString()}
                                        </td>
                                        <td className="px-4 py-3"><span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">{methodLabel(item.method, t)}</span></td>
                                        <td className="px-4 py-3">
                                            <div className="flex items-center gap-2">
                                                <div className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center text-[10px] font-black shrink-0">{initials(staffName)}</div>
                                                <span className="text-sm text-slate-700">{staffName}</span>
                                            </div>
                                        </td>
                                        <td className="px-4 py-3 text-xs text-slate-600 max-w-[360px] leading-snug">{detail}</td>
                                        {currentUser.role==='super' && (
                                            <td className="px-4 py-3 whitespace-nowrap">
                                                {canEditRow(item) && (
                                                    <button onClick={()=>setSuperPay(fullOf(item))} title={t('spEdit')} className="p-1.5 text-slate-400 hover:bg-slate-100 rounded-lg"><Pencil size={14}/></button>
                                                )}
                                                <button onClick={()=>askDelete(item.id,item.type,fullOf(item))} disabled={deletingId===item.id} className="p-1.5 text-rose-400 hover:bg-rose-50 rounded-lg disabled:opacity-40 disabled:cursor-wait"><Trash2 size={14}/></button>
                                            </td>
                                        )}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>

        {superPay && canSuperPay && (
            <SuperPaymentModal
                payment={superPay.id ? superPay : null}
                users={users}
                guests={guests}
                hostels={HOSTEL_LIST}
                defaultHostelId={filters.hostelId || (selectedHostelFilter && selectedHostelFilter !== 'all' ? selectedHostelFilter : '')}
                lang={lang}
                onSave={onSuperSavePayment}
                onClose={() => setSuperPay(null)}
            />
        )}

        {cashToTerminalOpen && (
            <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
                    <div className="flex items-center gap-3">
                        <span className="text-2xl">🏦</span>
                        <div>
                            <h2 className="font-black text-slate-800 text-lg">{t('incassation')}</h2>
                            <p className="text-xs text-slate-400">{t('incassationTransferDesc')}</p>
                        </div>
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">{t('amountSumLabel')}</label>
                        <input
                            type="number"
                            className="w-full px-4 py-3 border-2 border-slate-200 rounded-xl font-bold text-slate-800 focus:border-blue-500 outline-none text-lg"
                            placeholder="0"
                            value={cttAmount}
                            onChange={e => setCttAmount(e.target.value)}
                            autoFocus
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">{t('dateTime')}</label>
                        <input
                            type="datetime-local"
                            className="w-full px-4 py-3 border-2 border-slate-200 rounded-xl font-medium text-slate-700 focus:border-blue-500 outline-none"
                            value={cttDate}
                            onChange={e => setCttDate(e.target.value)}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">{t('commentOpt')}</label>
                        <input
                            type="text"
                            className="w-full px-4 py-3 border-2 border-slate-200 rounded-xl font-medium text-slate-700 focus:border-blue-500 outline-none"
                            placeholder={t('incassationCommentPlaceholder')}
                            value={cttComment}
                            onChange={e => setCttComment(e.target.value)}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">{t('receiptPhoto')}</label>
                        {cttReceipt ? (
                            <div className="relative">
                                <img src={cttReceipt} alt={t('printCheck')} className="w-full max-h-48 object-contain rounded-xl border border-slate-200"/>
                                <button onClick={() => setCttReceipt(null)} className="absolute top-1 right-1 w-6 h-6 bg-rose-500 text-white rounded-full text-xs font-black flex items-center justify-center hover:bg-rose-600">×</button>
                            </div>
                        ) : (
                            <label
                                className={`flex flex-col items-center justify-center gap-2 w-full h-24 border-2 border-dashed rounded-xl cursor-pointer transition-colors ${cttDragOver ? 'border-blue-400 bg-blue-50' : 'border-slate-200 hover:border-blue-300 hover:bg-slate-50'}`}
                                onDragOver={e => { e.preventDefault(); setCttDragOver(true); }}
                                onDragLeave={() => setCttDragOver(false)}
                                onDrop={e => { e.preventDefault(); setCttDragOver(false); loadReceiptFile(e.dataTransfer.files[0]); }}
                            >
                                <span className="text-2xl">🧾</span>
                                <span className="text-xs text-slate-400 font-semibold">{t('dragPhotoOrClick')}</span>
                                <input type="file" accept="image/*" className="hidden" onChange={e => loadReceiptFile(e.target.files[0])}/>
                            </label>
                        )}
                    </div>
                    <div className="flex gap-2 pt-1">
                        <button
                            onClick={handleSubmitCTT}
                            disabled={!(parseInt(cttAmount) > 0)}
                            className="flex-1 py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl font-black text-sm transition-colors"
                        >
                            {t('recordBtn')}
                        </button>
                        <button
                            onClick={closeCTT}
                            className="px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-sm"
                        >
                            {t('cancel')}
                        </button>
                    </div>
                </div>
            </div>
        )}
        {receiptViewer && (
            <div
                className="fixed inset-0 z-[500] flex items-center justify-center bg-black/80"
                onClick={() => setReceiptViewer(null)}
            >
                <div className="relative max-w-[90vw] max-h-[90vh]" onClick={e => e.stopPropagation()}>
                    <img src={receiptViewer} alt={t('printCheck')} className="max-w-[90vw] max-h-[85vh] object-contain rounded-xl shadow-2xl"/>
                    <button
                        onClick={() => setReceiptViewer(null)}
                        className="absolute -top-3 -right-3 w-8 h-8 bg-white rounded-full text-slate-700 font-black text-lg flex items-center justify-center shadow-lg hover:bg-rose-500 hover:text-white transition-colors"
                    >×</button>
                </div>
            </div>
        )}
        {debtReportOpen && (
            <DebtReportModal
                report={debtReport}
                hostelName={hostelName}
                hostelLabel={hostelBadge}
                periodNet={net}
                periodLabel={periodLabel}
                onClose={() => setDebtReportOpen(false)}
                lang={lang}
            />
        )}
        </>
    );
};

// Перерисовка — только когда поменялись данные экрана (см. UI/stableView.jsx)
export default stableView(ReportsView);
