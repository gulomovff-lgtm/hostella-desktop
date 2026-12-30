// Выгрузка расходов в Excel (кнопка «Excel» на экране «Расходы», владелец 05.12.2026:
// «экспорт в Excel с хорошим и понятным дизайном»). Берёт ровно то, что на экране:
// выбранный месяц и филиал. Три листа:
//   «Расходы»      — каждая запись: дата, время, раздел, описание, кассир, филиал, сумма; итог;
//   «По разделам»  — сумма и доля каждого раздела, полоски доли прямо в ячейках;
//   «По кассирам»  — кто сколько записал.
// У записи есть тип — наличные или перечисление (владелец 30.12.2026), итог разбит по типам.
// Аванс уменьшает расходы (как на экране), «Возврат» гостю считается отдельно, не в итоге.

import { expenseMethod, splitExpenses } from './expenseMethod.js';

const MONEY = '#,##0';
const C = {
    title: 'FF1A3C40', head: 'FF2F7A80', headInk: 'FFFFFFFF', zebra: 'FFF4F8F6', total: 'FFE3F1EC',
    line: 'FFD9E4DF', muted: 'FF64748B', red: 'FFB4483F', ink: 'FF1F2220', bar: 'FF6FB3A8',
};

const thin = { style: 'thin', color: { argb: C.line } };
const box = { top: thin, left: thin, bottom: thin, right: thin };
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

const amountOf = (e) => (e.category === 'Аванс' ? -1 : 1) * (Number(e.amount) || 0);

function titleBlock(ws, span, title, sub) {
    const r1 = ws.addRow([title]);
    ws.mergeCells(r1.number, 1, r1.number, span);
    Object.assign(r1.getCell(1), {
        font: { bold: true, size: 15, color: { argb: 'FFFFFFFF' } },
        fill: fill(C.title),
        alignment: { vertical: 'middle', horizontal: 'left', indent: 1 },
    });
    r1.height = 32;
    const r2 = ws.addRow([sub]);
    ws.mergeCells(r2.number, 1, r2.number, span);
    r2.getCell(1).font = { italic: true, size: 10, color: { argb: C.muted } };
    r2.getCell(1).alignment = { indent: 1 };
    r2.height = 18;
    ws.addRow([]);
}

function header(ws, labels, alignRight = []) {
    const r = ws.addRow(labels);
    r.height = 24;
    r.eachCell((c, i) => {
        c.font = { bold: true, size: 11, color: { argb: C.headInk } };
        c.fill = fill(C.head);
        c.alignment = { vertical: 'middle', horizontal: alignRight.includes(i) ? 'right' : 'left', indent: 1 };
        c.border = box;
    });
    return r;
}

function body(r, i, { moneyCols = [], wrapCols = [] } = {}) {
    r.height = 20;
    r.eachCell({ includeEmpty: true }, (c, col) => {
        c.border = box;
        if (i % 2) c.fill = fill(C.zebra);
        c.alignment = { vertical: 'middle', indent: 1, wrapText: wrapCols.includes(col), horizontal: moneyCols.includes(col) ? 'right' : 'left' };
        if (moneyCols.includes(col)) c.numFmt = MONEY;
    });
}

function totalRow(ws, values, moneyCols) {
    const r = ws.addRow(values);
    r.height = 24;
    r.eachCell({ includeEmpty: true }, (c, col) => {
        c.border = box;
        c.fill = fill(C.total);
        c.font = { bold: true, size: 12, color: { argb: C.ink } };
        c.alignment = { vertical: 'middle', indent: 1, horizontal: moneyCols.includes(col) ? 'right' : 'left' };
        if (moneyCols.includes(col)) c.numFmt = MONEY;
    });
    return r;
}

/**
 * @param {object} a
 * @param {Array}  a.expenses     записи месяца (как на экране)
 * @param {Array}  a.users        список сотрудников — имя кассира по staffId
 * @param {string} a.monthLabel   «Декабрь 2026»
 * @param {string} a.hostelLabel  «Хостел №1» / «Все филиалы»
 * @param {(id:string)=>string} a.hostelName
 * @param {(k:string)=>string}  a.t
 */
export async function exportExpensesToExcel({ expenses, users = [], monthLabel, hostelLabel, hostelName, t }) {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Hostella';

    const staffName = (id) => users.find(u => u.id === id || u.login === id)?.name || id || '—';
    const multiHostel = new Set(expenses.map(e => e.hostelId)).size > 1;
    const rows = [...expenses].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const main = rows.filter(e => e.category !== 'Возврат');
    const refunds = rows.filter(e => e.category === 'Возврат');
    const split = splitExpenses(main, amountOf);
    const total = main.reduce((s, e) => s + amountOf(e), 0);
    const refundSum = refunds.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const sub = `${hostelLabel}  ·  ${monthLabel}  ·  ${t('xlsMade')} ${new Date().toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}`;

    // ── Лист 1: все записи ──────────────────────────────────────────────────
    const cols = [
        { label: '№', width: 6 },
        { label: t('xlsDate'), width: 12 },
        { label: t('xlsTime'), width: 8 },
        { label: t('xlsSection'), width: 20 },
        { label: t('xlsDescription'), width: 46 },
        { label: t('xlsCashier'), width: 20 },
        ...(multiHostel ? [{ label: t('xlsBranch'), width: 14 }] : []),
        { label: t('expPayType'), width: 16 },
        { label: t('xlsAmount'), width: 16 },
    ];
    const span = cols.length, sumCol = span, descCol = 5;
    const ws1 = wb.addWorksheet(t('xlsSheetAll'), { views: [{ state: 'frozen', ySplit: 4 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    cols.forEach((c, i) => { ws1.getColumn(i + 1).width = c.width; });
    titleBlock(ws1, span, `${t('xlsTitle')} · ${monthLabel}`, sub);
    header(ws1, cols.map(c => c.label), [sumCol]);
    main.forEach((e, i) => {
        const d = new Date(e.date);
        const r = ws1.addRow([
            i + 1,
            d.toLocaleDateString('ru-RU'),
            d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
            e.category || t('xlsOther'),
            e.comment || '',
            staffName(e.staffId),
            ...(multiHostel ? [hostelName(e.hostelId)] : []),
            t(expenseMethod(e) === 'transfer' ? 'transferMethod' : 'cash'),
            amountOf(e),
        ]);
        body(r, i, { moneyCols: [sumCol], wrapCols: [descCol] });
        r.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
        r.getCell(1).font = { color: { argb: C.muted }, size: 10 };
        r.getCell(sumCol).font = { bold: true, color: { argb: amountOf(e) < 0 ? 'FF2F7A80' : C.ink } };
    });
    if (!main.length) ws1.addRow([t('xlsEmpty')]).getCell(1).font = { italic: true, color: { argb: C.muted } };
    totalRow(ws1, [t('xlsTotal'), ...Array(span - 2).fill(''), total], [sumCol]);
    [['cash', split.cash], ['transferMethod', split.transfer]].forEach(([k, v]) => {
        const r = ws1.addRow([`${t('xlsOfWhich')}: ${t(k)}`, ...Array(span - 2).fill(''), v]);
        r.getCell(sumCol).numFmt = MONEY;
        r.getCell(sumCol).font = { bold: true };
    });
    if (refundSum) {
        const r = ws1.addRow([`${t('xlsRefundsNote')}: ${refunds.length}`, ...Array(span - 2).fill(''), refundSum]);
        r.getCell(1).font = { italic: true, color: { argb: C.muted } };
        r.getCell(sumCol).numFmt = MONEY;
        r.getCell(sumCol).font = { italic: true, color: { argb: C.muted } };
    }
    ws1.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + Math.max(main.length, 1), column: span } };

    // ── Лист 2: по разделам ─────────────────────────────────────────────────
    const byCat = new Map();
    main.forEach(e => {
        const k = e.category || t('xlsOther');
        const v = byCat.get(k) || { n: 0, sum: 0, cash: 0, transfer: 0 };
        v.n += 1; v.sum += amountOf(e); v[expenseMethod(e)] += amountOf(e);
        byCat.set(k, v);
    });
    const cats = [...byCat.entries()].sort((a, b) => b[1].sum - a[1].sum);
    // Доля — от суммы самих расходов: аванс уменьшает итог, но своей «доли» у него нет.
    const gross = cats.reduce((s, [, v]) => s + Math.max(v.sum, 0), 0);
    const ws2 = wb.addWorksheet(t('xlsSheetCats'), { views: [{ state: 'frozen', ySplit: 4 }] });
    [26, 12, 18, 12, 18, 18].forEach((w, i) => { ws2.getColumn(i + 1).width = w; });
    titleBlock(ws2, 6, `${t('xlsByCats')} · ${monthLabel}`, sub);
    header(ws2, [t('xlsSection'), t('xlsCount'), t('xlsAmount'), t('xlsShare'), t('cash'), t('transferMethod')], [2, 3, 4, 5, 6]);
    const first2 = ws2.rowCount + 1;
    cats.forEach(([name, v], i) => {
        const r = ws2.addRow([name, v.n, v.sum, v.sum > 0 && gross ? v.sum / gross : null, v.cash, v.transfer]);
        body(r, i, { moneyCols: [3, 5, 6] });
        r.getCell(2).alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
        r.getCell(4).numFmt = '0.0%';
        r.getCell(4).alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
        r.getCell(1).font = { bold: true };
    });
    const last2 = ws2.rowCount;
    if (cats.length) {
        ws2.addConditionalFormatting({
            ref: `D${first2}:D${last2}`,
            rules: [{ type: 'dataBar', minLength: 0, maxLength: 100, gradient: false, cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 1 }], color: { argb: C.bar } }],
        });
    }
    totalRow(ws2, [t('xlsTotal'), main.length, total, '', split.cash, split.transfer], [3, 5, 6]);

    // ── Лист 3: по кассирам ─────────────────────────────────────────────────
    const byStaff = new Map();
    main.forEach(e => {
        const k = staffName(e.staffId);
        const v = byStaff.get(k) || { n: 0, sum: 0 };
        v.n += 1; v.sum += amountOf(e);
        byStaff.set(k, v);
    });
    const staff = [...byStaff.entries()].sort((a, b) => b[1].sum - a[1].sum);
    const ws3 = wb.addWorksheet(t('xlsSheetStaff'), { views: [{ state: 'frozen', ySplit: 4 }] });
    [26, 12, 18].forEach((w, i) => { ws3.getColumn(i + 1).width = w; });
    titleBlock(ws3, 3, `${t('xlsByStaff')} · ${monthLabel}`, sub);
    header(ws3, [t('xlsCashier'), t('xlsCount'), t('xlsAmount')], [2, 3]);
    staff.forEach(([name, v], i) => {
        const r = ws3.addRow([name, v.n, v.sum]);
        body(r, i, { moneyCols: [3] });
        r.getCell(2).alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
    });
    totalRow(ws3, [t('xlsTotal'), main.length, total], [3]);

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${t('xlsFile')}_${hostelLabel}_${monthLabel}.xlsx`.replace(/[\s№/\\:*?"<>|]+/g, '_');
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}
