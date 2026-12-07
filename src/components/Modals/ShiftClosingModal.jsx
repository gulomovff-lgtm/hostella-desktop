import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { LogOut, Copy, X, DollarSign, CreditCard, Smartphone, Lock, CheckCircle, AlertTriangle, RotateCcw, ArrowRightLeft, ChevronLeft, List, Landmark, Wallet } from 'lucide-react';
import TRANSLATIONS from '../../constants/translations';
import { computeShiftReport, buildShiftTelegramMsg, buildShiftReportText, shiftByMethod } from '../../utils/shiftReport';
import { describePayment, purposeText } from '../../utils/cashierTimeline';

const MODAL_STYLE = `
    @keyframes scm-sheet-in { from { transform: translateY(100%); } to { transform: translateY(0); } }
    .gm-card.scm-sheet { animation: scm-sheet-in 0.26s cubic-bezier(0.32,0.72,0,1) both; }
`;

/** Телефон — вертикальная раскладка (шторка снизу). Планшет и десктоп — две колонки. */
const useIsPhone = () => {
    const q = '(max-width: 639px)';
    const [isPhone, setIsPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
    useEffect(() => {
        const mq = window.matchMedia(q);
        const onChange = (e) => setIsPhone(e.matches);
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, []);
    return isPhone;
};

const ShiftClosingModal = ({
    user, payments = [], expenses = [], guests = [], onClose, onLogout, notify, onEndShift, lang, sendTelegramMessage,
    myShift = null, cashiersForTransfer = [], onTransferShift,
    opening = null, openingFrom = null,
}) => {
    const t = useCallback((k) => TRANSLATIONS[lang]?.[k] || k, [lang]);
    const [confirming, setConfirming] = useState(false);
    // «Подробно»: касса по способам оплаты — под каждым за что каждая оплата
    const [details, setDetails] = useState(false);
    // Защита от двойной отправки: пока идёт закрытие/передача смены — кнопки заблокированы,
    // иначе повторные клики шлют Telegram несколько раз и запускают гонку закрытия.
    const [submitting, setSubmitting] = useState(false);
    // Передача смены: null — обычный режим, иначе id выбранного напарника ('' — ещё не выбран)
    const [transferTo, setTransferTo] = useState(null);
    const isDark = useMemo(() => document.documentElement.dataset.theme === 'dark', []);
    const isPhone = useIsPhone();

    const canTransfer = !!(myShift && onTransferShift && cashiersForTransfer.length > 0);
    // Напарник в хостеле один — выбирать не из чего, подставляем сразу
    const openTransfer = () => setTransferTo(cashiersForTransfer.length === 1 ? cashiersForTransfer[0].id : '');
    const transferTarget = cashiersForTransfer.find(u => u.id === transferTo) || null;

    // Расчёт сверки — общий с бетой (utils/shiftReport).
    // opening — итоги смены, принятой от напарника: сутки не закончены, касса не
    // сдавалась, поэтому суммы складываются и сдаётся один общий отчёт за сутки.
    const report = useMemo(() => computeShiftReport(user, payments, expenses, opening),
        [user, payments, expenses, opening]);
    const { income, totalRefunds, cashboxExpenses, totalRevenue, cashInHand } = report;
    const otherExpenses = cashboxExpenses - totalRefunds;

    // Раскладка по способам — считается той же формулой, что и итоги выше
    const byMethod = useMemo(() => {
        if (!details) return null;
        const byId = new Map(guests.map(g => [g.id, g]));
        const { groups, expenses: exp } = shiftByMethod(user, payments, expenses);
        const textOf = (p) => (p.type === 'cash_to_terminal'
            ? `${t('ptCtt')}${p.comment ? ': ' + p.comment : ''}`
            : purposeText(describePayment(p, byId.get(p.guestId) || null), t));
        return {
            groups: Object.fromEntries(Object.entries(groups).map(([k, rows]) => [k, rows.map(({ p, amount }) => ({
                id: p.id, date: p.date, amount, text: textOf(p),
                extra: [k === 'transfer' && p.transferTo, p.method === 'split' && t('scmPartOfMix')].filter(Boolean).join(' · '),
            }))])),
            expenses: exp.map(e => ({
                id: e.id, date: e.date, amount: parseInt(e.amount) || 0,
                text: `${e.category === 'Возврат' ? t('refund') : (e.category || t('expense'))}${e.comment ? ': ' + e.comment : ''}`,
                extra: e.skipCashbox ? t('scmNotFromCash') : '',
            })),
        };
    }, [details, user, payments, expenses, guests, t]);

    const handleEndShiftWithNotify = useCallback(async () => {
        if (submitting) return;                       // защита от повторного клика
        setSubmitting(true);
        try {
            sendTelegramMessage(buildShiftTelegramMsg(user, report, lang), 'shiftEnd');
            await onEndShift();                        // при успехе приложение выйдет и размонтирует модалку
        } catch (e) {
            setSubmitting(false);                      // ошибка — разблокируем для повторной попытки
            notify?.(t('scmCloseError'), 'error');
        }
    }, [submitting, user, report, sendTelegramMessage, onEndShift, lang, notify, t]);

    const handleTransfer = useCallback(async () => {
        if (submitting || !transferTarget) return;    // защита от повторного клика
        setSubmitting(true);
        try {
            await onTransferShift(myShift.id, transferTarget.id, {
                cash: income.cash, card: income.card, qr: income.qr,
                transfer: income.transfer, transferByEntity: income.transferByEntity,
                refunds: totalRefunds, expenses: cashboxExpenses,
            });
        } catch (e) {
            setSubmitting(false);
            notify?.(t('scmCloseError'), 'error');
        }
    }, [submitting, transferTarget, onTransferShift, myShift, income, totalRefunds, cashboxExpenses, notify, t]);

    const copyReport = useCallback(async () => {
        const text = buildShiftReportText(user, report, lang);
        try {
            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(text);
                notify(t('scmCopied'), 'success');
            } else {
                const el = document.createElement('textarea');
                el.value = text;
                el.style.cssText = 'position:fixed;left:-9999px;top:-9999px';
                document.body.appendChild(el);
                el.focus(); el.select();
                try { document.execCommand('copy'); notify(t('scmCopied'), 'success'); }
                catch { notify(t('copyError'), 'error'); }
                document.body.removeChild(el);
            }
        } catch { notify(t('copyError'), 'error'); }
    }, [user, report, notify, t, lang]);

    const dateStr = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
    const money = (n) => (n || 0).toLocaleString('ru-RU');

    // ── Строка суммы: стеклянная строка, цвет способа — у значка и суммы ──
    const Row = ({ icon, label, value, color, sign = '' }) => (
        <div className="gm-pane" style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10,
            padding: isPhone ? '11px 12px' : '10px 12px', borderRadius: 12, marginBottom: 5,
        }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                <span style={{ width: 26, height: 26, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: color || 'var(--gm-muted)', background: 'var(--gm-disabled)' }}>{icon}</span>
                <span style={{ fontSize: 13, color: 'var(--gm-ink-2)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
            </div>
            <span className="gm-num" style={{ color: color || 'var(--gm-ink)', fontWeight: 800, fontSize: isPhone ? 15 : 14, flexShrink: 0 }}>
                {sign}{money(value)}
            </span>
        </div>
    );

    // Способы оплаты — каждый своим цветом (владелец 05.12.2026); расход, возврат и передача смены — зелёным акцентом.
    const acc = { color: 'var(--gm-green-ink)' };
    const incomeRows = [
        { key: 'cash', icon: <DollarSign size={13}/>, label: t('cash'), value: income.cash, color: 'var(--gm-green-ink)' },
        { key: 'card', icon: <CreditCard size={13}/>, label: t('card'), value: income.card, color: isDark ? '#7fb2f5' : '#2563eb' },
        { key: 'qr',   icon: <Smartphone size={13}/>, label: t('qr'),   value: income.qr,   color: isDark ? '#b9a3f5' : '#7c3aed' },
    ];

    const transferEntries = Object.entries(income.transferByEntity || {});
    const transferStyle = { color: 'var(--gm-amber)' };

    const sectionLabel = (text) => (
        <div className="gm-label" style={{ margin: '4px 0 8px' }}>{text}</div>
    );

    // ── Сверка (общая для обеих раскладок) ──────────────────────────────────
    const summary = (
        <>
            {sectionLabel(t('scmReceipts'))}
            {incomeRows.map(r => <Row key={r.key} {...r} />)}

            {income.transfer > 0 && (transferEntries.length > 0
                ? transferEntries.map(([entity, amt]) => (
                    <Row key={entity} icon={<Landmark size={13}/>} label={entity} value={amt} {...transferStyle} />
                ))
                : <Row icon={<Landmark size={13}/>} label={t('scmBankTransfer')} value={income.transfer} {...transferStyle} />
            )}

            {(totalRefunds > 0 || otherExpenses > 0) && <div style={{ height: 6 }}/>}
            {(totalRefunds > 0 || otherExpenses > 0) && sectionLabel(t('scmDeductions'))}
            {totalRefunds > 0 && (
                <Row icon={<RotateCcw size={13}/>} label={t('refund')} value={totalRefunds} sign="−" color={acc.color} />
            )}
            {otherExpenses > 0 && (
                <Row icon={<LogOut size={13}/>} label={t('expense')} value={otherExpenses} sign="−" color={acc.color} />
            )}

            <div style={{
                padding: isPhone ? '14px 16px' : '14px 16px', borderRadius: 14, marginTop: 10,
                background: 'var(--gm-mint)', border: '1px solid var(--gm-mint-border)',
                display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10,
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <CheckCircle size={15} color="var(--gm-green)"/>
                    <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--gm-green-ink)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>{t('total')}</span>
                </div>
                <span className="gm-num" style={{ fontSize: isPhone ? 21 : 24, fontWeight: 900, color: 'var(--gm-ink)', letterSpacing: '-0.02em' }}>
                    {money(totalRevenue)}
                </span>
            </div>
        </>
    );

    const hhmm = (d) => new Date(d).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const carried = report.opening || {};
    const detailRow = (r, sign, color) => (
        <div key={r.id} style={{ display: 'flex', gap: 10, padding: '6px 4px 6px 10px', borderBottom: '1px solid var(--gm-divider)' }}>
            <div className="gm-num" style={{ width: 36, flexShrink: 0, fontSize: 11, fontWeight: 700, color: 'var(--gm-soft)', paddingTop: 1 }}>{r.date ? hhmm(r.date) : ''}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--gm-ink)', lineHeight: 1.35 }}>{r.text}</div>
                {r.extra && <div style={{ fontSize: 10.5, color: 'var(--gm-soft)' }}>{r.extra}</div>}
            </div>
            <div className="gm-num" style={{ flexShrink: 0, fontSize: 12.5, fontWeight: 800, color }}>{sign}{money(r.amount)}</div>
        </div>
    );
    const methodHead = (k) => ({
        cash: { ...incomeRows[0] },
        card: { ...incomeRows[1] },
        qr:   { ...incomeRows[2] },
        transfer: { icon: <Landmark size={13}/>, label: t('scmBankTransfer'), ...transferStyle },
    }[k]);
    const detailList = byMethod && (
        <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '2px 0 8px' }}>
                <button onClick={() => setDetails(false)} aria-label={t('back')}
                    style={{ background: 'transparent', border: 'none', padding: 2, cursor: 'pointer', color: 'var(--gm-green)', display: 'flex' }}><ChevronLeft size={16}/></button>
                <div className="gm-label">{t('scmByMethodTitle')}</div>
            </div>
            {['cash', 'card', 'qr', 'transfer'].map(k => {
                const rows = byMethod.groups[k];
                const carry = parseInt(carried[k]) || 0;
                if (!rows.length && !carry) return null;
                const h = methodHead(k);
                return (
                    <div key={k} style={{ marginBottom: 10 }}>
                        <Row icon={h.icon} label={h.label} value={income[k]} color={h.color} />
                        {carry > 0 && detailRow({ id: 'carry_' + k, text: t('scmCarriedRow').replace('{name}', openingFrom || '—'), amount: carry }, '+', 'var(--gm-green-ink)')}
                        {rows.map(r => detailRow(r, '+', 'var(--gm-green-ink)'))}
                    </div>
                );
            })}
            {(byMethod.expenses.length > 0 || (parseInt(carried.expenses) || 0) > 0) && (
                <div style={{ marginBottom: 10 }}>
                    <Row icon={<LogOut size={13}/>} label={t('scmExpensesTitle')} value={cashboxExpenses} sign="−" color={acc.color} />
                    {(parseInt(carried.expenses) || 0) > 0 && detailRow({ id: 'carry_exp', text: t('scmCarriedRow').replace('{name}', openingFrom || '—'), amount: parseInt(carried.expenses) || 0 }, '−', acc.color)}
                    {byMethod.expenses.map(r => detailRow(r, '−', acc.color))}
                </div>
            )}
            {!['cash', 'card', 'qr', 'transfer'].some(k => byMethod.groups[k].length) && !byMethod.expenses.length && (
                <div style={{ fontSize: 13, color: 'var(--gm-soft)', padding: '20px 0', textAlign: 'center' }}>{t('scmDetailsEmpty')}</div>
            )}
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gm-green-ink)', padding: '4px 2px' }}>
                {t('scmCashFormula').replace('{cash}', money(income.cash)).replace('{exp}', money(cashboxExpenses)).replace('{left}', money(cashInHand))}
            </div>
        </>
    );

    // ── Кнопки ──────────────────────────────────────────────────────────────
    const pad = { padding: isPhone ? '13px' : '11px' };
    const busy = { opacity: submitting ? 0.6 : 1, cursor: submitting ? 'default' : 'pointer' };

    // ── Передача смены напарнику ────────────────────────────────────────────
    const transferPanel = (
        <div className="gm-foot" style={{ flexDirection: 'column', gap: 10, padding: isPhone ? '14px 16px 18px' : '16px 24px 22px', background: 'var(--gm-mint)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button onClick={() => setTransferTo(null)} aria-label={t('back')}
                    style={{ background: 'transparent', border: 'none', padding: 2, cursor: 'pointer', color: acc.color, display: 'flex' }}>
                    <ChevronLeft size={18}/>
                </button>
                <div style={{ fontSize: 13, fontWeight: 800, color: acc.color }}>{t('scmTransferShift')}</div>
            </div>

            {!transferTarget ? (
                <>
                    <div style={{ fontSize: 12, color: 'var(--gm-ink-2)', lineHeight: 1.5 }}>{t('scmWhoContinues')}</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto' }}>
                        {cashiersForTransfer.map(u => (
                            <button key={u.id} onClick={() => setTransferTo(u.id)} className="gm-tile"
                                style={{ padding: isPhone ? '13px 14px' : '11px 14px', borderRadius: 12, textAlign: 'left', fontWeight: 700, fontSize: 13 }}>
                                {u.name || u.login}
                            </button>
                        ))}
                    </div>
                </>
            ) : (
                <>
                    <div style={{ fontSize: 12.5, color: 'var(--gm-ink-2)', lineHeight: 1.55 }}>
                        {t('scmContinuePre')}<b>{transferTarget.name || transferTarget.login}</b>{t('scmContinueMid')}<b>50/50</b>{t('scmContinueMid2')}<b>{money(cashInHand)}</b>{t('scmContinuePost')}
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                        <button onClick={() => setTransferTo(cashiersForTransfer.length === 1 ? null : '')} disabled={submitting}
                            className="gm-btn-ghost" style={{ ...pad, ...busy, flex: 1 }}>{t('back')}</button>
                        <button onClick={handleTransfer} disabled={submitting} className="gm-btn" style={{ ...pad, flex: 2, fontSize: 13 }}>
                            <ArrowRightLeft size={14}/> {submitting ? t('scmClosing') : t('scmTransfer5050')}
                        </button>
                    </div>
                </>
            )}
        </div>
    );

    const footer = transferTo !== null ? transferPanel : confirming ? (
        <div className="gm-foot" style={{ flexDirection: 'column', gap: 12, padding: isPhone ? '16px 16px 18px' : '18px 24px 22px', background: 'var(--gm-amber-soft)' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                <div style={{ width: 34, height: 34, borderRadius: 10, background: 'var(--gm-amber-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <AlertTriangle size={16} color="var(--gm-amber)"/>
                </div>
                <div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--gm-ink)', marginBottom: 3 }}>{t('scmConfirmClose')}</div>
                    <div style={{ fontSize: 12, color: 'var(--gm-ink-2)', lineHeight: 1.5 }}>
                        {t('scmCashRemainsPre')}<span className="gm-num" style={{ fontWeight: 800, color: 'var(--gm-green-ink)' }}>{money(cashInHand)}</span>{t('scmCashRemainsPost')}
                    </div>
                </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => setConfirming(false)} disabled={submitting} className="gm-btn-ghost" style={{ ...pad, ...busy, flex: 1 }}>{t('cancel')}</button>
                <button onClick={handleEndShiftWithNotify} disabled={submitting} className="gm-btn" style={{ ...pad, flex: 2, fontSize: 13 }}>
                    <LogOut size={14}/> {submitting ? t('scmClosing') : t('scmYesClose')}
                </button>
            </div>
        </div>
    ) : (
        <div className="gm-foot" style={{ flexDirection: 'column', gap: 8, padding: isPhone ? '12px 16px 16px' : '14px 24px 20px' }}>
            <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => setDetails(d => !d)} className={`gm-btn-ghost${details ? ' gm-chip is-on' : ''}`}
                    style={{ flex: 1, padding: isPhone ? '12px' : '10px', borderRadius: 12, color: 'var(--gm-green-ink)' }}>
                    <List size={14}/> {details ? t('scmSummary') : t('scmDetails')}
                </button>
                <button onClick={copyReport} className="gm-btn-ghost" style={{ flex: 1, padding: isPhone ? '12px' : '10px', borderRadius: 12 }}>
                    <Copy size={14}/> {t('reportSingular')}
                </button>
                {canTransfer && (
                    <button onClick={openTransfer} title={t('scmTransferHint')} className="gm-btn-ghost"
                        style={{ flex: 1, padding: isPhone ? '12px' : '10px', borderRadius: 12, color: acc.color }}>
                        <ArrowRightLeft size={14}/> {t('scmTransfer')}
                    </button>
                )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={onClose} className="gm-btn-ghost" style={{ ...pad, flex: 1 }}>{t('cancel')}</button>
                <button onClick={() => setConfirming(true)} className="gm-btn" style={{ ...pad, flex: 2 }}>
                    <LogOut size={15}/> {t('shiftClose')}
                </button>
            </div>
        </div>
    );

    const closeBtn = (
        <button onClick={onClose} aria-label={t('cancel')} className="gm-x">
            <X size={16}/>
        </button>
    );
    const sub = <>{user.name} · {dateStr}{openingFrom ? ` · ${t('scmAcceptedFrom').replace('{name}', openingFrom)}` : ''}</>;

    // «В кассе» — главная цифра окна, мятное стекло
    const cashHero = (
        <div style={{ padding: isPhone ? '14px 16px' : '18px 20px', borderRadius: 18, background: 'var(--gm-mint)', border: '1px solid var(--gm-mint-border)',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, boxShadow: 'var(--gm-pane-rim)' }}>
            <div>
                <div className="gm-label" style={{ color: 'var(--gm-green-ink)' }}>{t('cashInHand')}</div>
                <div className="gm-num" style={{ color: 'var(--gm-ink)', fontSize: isPhone ? 28 : 34, fontWeight: 900, letterSpacing: '-0.03em', lineHeight: 1.1, marginTop: 4 }}>
                    {money(cashInHand)} <span style={{ fontSize: 14, fontWeight: 800, color: 'var(--gm-muted)', letterSpacing: 0 }}>{t('sum')}</span>
                </div>
            </div>
            <div style={{ width: 46, height: 46, borderRadius: 15, background: 'var(--gm-field)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--gm-green)', flexShrink: 0, boxShadow: 'var(--gm-pane-rim)' }}>
                <Wallet size={22}/>
            </div>
        </div>
    );

    // ── Планшет и десктоп: две колонки, как раньше (владелец 07.12.2026: «по форме как прежде») ──
    if (!isPhone) {
        return (
            <>
                <style>{MODAL_STYLE}</style>
                <div className="gm-scrim fixed inset-0 z-[200] flex items-center justify-center p-4">
                    <div className="gm-card" role="dialog" aria-modal="true" aria-label={t('shiftClose')}
                        style={{ borderRadius: 26, width: '100%', maxWidth: details ? 780 : 560, display: 'flex', overflow: 'hidden', minHeight: 380, maxHeight: '92dvh' }}>

                        {/* == Левая колонка — мятное стекло == */}
                        <div style={{ width: 196, display: 'flex', flexDirection: 'column', padding: '28px 22px 26px', flexShrink: 0,
                            background: 'var(--gm-mint)', borderRight: '1px solid var(--gm-mint-border)', boxShadow: 'var(--gm-pane-rim)' }}>
                            <div className="gm-icon" style={{ marginBottom: 20 }}><Lock size={19}/></div>
                            <div className="gm-label" style={{ color: 'var(--gm-green-ink)', marginBottom: 6 }}>{t('shiftClose')}</div>
                            <div style={{ color: 'var(--gm-ink)', fontSize: 16, fontWeight: 900, lineHeight: 1.3, marginBottom: 4 }}>{user.name}</div>
                            <div style={{ color: 'var(--gm-muted)', fontSize: 11.5, fontWeight: 600, marginBottom: 'auto' }}>
                                {dateStr}{openingFrom ? <><br/>{t('scmAcceptedFrom').replace('{name}', openingFrom)}</> : null}
                            </div>
                            <div style={{ padding: '14px 0 0', borderTop: '1px solid var(--gm-mint-border)', marginTop: 28 }}>
                                <div className="gm-label" style={{ color: 'var(--gm-green-ink)', marginBottom: 6 }}>{t('cashInHand')}</div>
                                <div className="gm-num" style={{ color: 'var(--gm-ink)', fontSize: 30, fontWeight: 900, letterSpacing: '-0.03em', lineHeight: 1 }}>{money(cashInHand)}</div>
                            </div>
                        </div>

                        {/* == Правая колонка == */}
                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                            <div style={{ padding: '18px 24px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <div className="gm-title" style={{ fontSize: 15 }}>{t('shiftClose')}</div>
                                {closeBtn}
                            </div>

                            <div style={{ padding: '4px 24px 16px', flex: 1, overflowY: 'auto', minHeight: 0 }}>
                                {details ? detailList : summary}
                            </div>

                            {footer}
                        </div>
                    </div>
                </div>
            </>
        );
    }

    // ── Телефон: шторка снизу, новый вид ──
    return (
        <>
            <style>{MODAL_STYLE}</style>
            <div className={`gm-scrim fixed inset-0 z-[200] flex justify-center ${isPhone ? 'items-end' : 'items-center p-4'}`}>
                <div className={`gm-card ${isPhone ? 'scm-sheet' : ''}`} role="dialog" aria-modal="true" aria-label={t('shiftClose')}
                    style={{
                        borderRadius: isPhone ? '24px 24px 0 0' : 26, width: '100%', maxWidth: isPhone ? 'none' : (details ? 680 : 520),
                        maxHeight: '92dvh', display: 'flex', flexDirection: 'column', overflow: 'hidden',
                        paddingBottom: isPhone ? 'env(safe-area-inset-bottom, 0px)' : 0,
                    }}>
                    <div className="gm-head" style={isPhone ? { padding: '16px 16px 12px' } : undefined}>
                        <div className="gm-icon"><Lock size={19}/></div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="gm-title">{t('shiftClose')}</div>
                            <div className="gm-sub" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</div>
                        </div>
                        {closeBtn}
                    </div>

                    {/* Сверка — единственная прокручиваемая область */}
                    <div style={{ padding: isPhone ? '0 16px 14px' : '0 24px 18px', overflowY: 'auto', flex: 1, minHeight: 0, WebkitOverflowScrolling: 'touch' }}>
                        {!details && <div style={{ marginBottom: 16 }}>{cashHero}</div>}
                        {details ? detailList : summary}
                    </div>

                    {footer}
                </div>
            </div>
        </>
    );
};

export default ShiftClosingModal;
