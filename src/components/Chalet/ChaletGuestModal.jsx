import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Banknote, CreditCard, QrCode, ArrowRightLeft, Magnet, Phone, CalendarPlus, LogOut, Wallet, Users, History,
    ShoppingBag, Crown, Ban, Copy, Check, FileText, Minus, Plus } from 'lucide-react';
import { onSnapshot } from 'firebase/firestore';
import TRANSLATIONS from '../../constants/translations';
import { fmtSum, parseSum } from '../../utils/helpers';
import { tashkentDay, addDays, housePrices, houseTotal, houseConflict, groupOf, stayIso } from '../../utils/chalet';
import { chaletClientId, chaletClientRef } from '../../utils/chaletClients';
import { housePhoto } from './chaletPhotos';
import './chalet.css';

/**
 * Окно гостя шале (владелец 05.12.2026: «профессионально, дизайнерски, с новыми функциями»).
 * Вкладки: Обзор (люди дома, даты, счёт, допуслуги, заметка) · Оплата (4 способа с магнитами,
 * «На карту» тоже) · Продлить (цена по будням/выходным, проверка следующей брони) · Выезд
 * (весь дом, долг / возврат) · История (оплаты этого проживания, профиль в базе гостей шале).
 * Деньги и записи — только через родные действия (useGuestActions): onPayment, onExtend, onCheckOut.
 */
const money = (n) => (Number(n) || 0).toLocaleString('ru-RU');
const dmy = (iso) => (iso ? new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) : '—');
const PAY = [['cash', Banknote, 'chlCash'], ['card', CreditCard, 'chlCard'], ['qr', QrCode, 'chlQr'], ['transfer', ArrowRightLeft, 'chlPayTransfer']];

const PayFields = ({ pay, setPay, target, t, keys = ['cash', 'card', 'qr', 'transfer'] }) => {
    const sum = (k) => parseInt(parseSum(pay[k])) || 0;
    const magnet = (k) => {
        const others = keys.filter(x => x !== k).reduce((s, x) => s + sum(x), 0);
        const rest = Math.max(0, target - others);
        setPay(p => ({ ...p, [k]: rest ? String(rest) : '' }));
    };
    return (
        <div className="space-y-2">
            {PAY.filter(([k]) => keys.includes(k)).map(([k, Icon, lbl]) => (
                <div key={k} className="flex items-center gap-2">
                    <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'var(--chl-moss)', color: 'var(--chl-pine)' }}><Icon size={16}/></span>
                    <span className="text-xs font-bold chl-muted w-20">{t(lbl)}</span>
                    <input aria-label={t(lbl)} className="chl-input chl-num flex-1 min-w-0" value={fmtSum(pay[k])} inputMode="numeric"
                        onChange={e => setPay(p => ({ ...p, [k]: parseSum(e.target.value) }))}/>
                    <button type="button" className="chl-icon-btn" title={t('chlMagnet')} aria-label={t('chlMagnet')} onClick={() => magnet(k)}><Magnet size={15}/></button>
                </div>
            ))}
        </div>
    );
};

const ChaletGuestModal = ({ guest, guests = [], rooms = [], payments = [], hostelConfig, currentUser, lang = 'ru',
    initialView = 'dashboard', checkOutHour = 12, onClose, onPayment, onExtend, onCheckOut, onUpdate, onOpenSale, onOpenClassic, notify = () => {} }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || TRANSLATIONS.ru[k] || k;
    const main = useMemo(() => (guest?.chaletCompanion && guest.chaletMainId ? guests.find(x => x.id === guest.chaletMainId) : null) || guest, [guest, guests]);
    const people = useMemo(() => groupOf(guests, main).filter(p => p.status === main.status || p.id === main.id), [guests, main]);
    const room = rooms.find(r => r.id === main.roomId) || null;
    const prices = useMemo(() => housePrices(room, hostelConfig), [room, hostelConfig]);
    const isCashier = currentUser?.role === 'cashier';
    const living = main.status === 'active';
    const [tab, setTab] = useState(initialView === 'extend' ? 'extend' : 'overview');
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);

    const total = (Number(main.totalPrice) || 0) + (Number(main.servicesTotal) || 0);
    const paid = Number(main.amountPaid) || 0;
    const debt = Math.max(0, total - paid);
    const over = Math.max(0, paid - total - (Number(main.refundSettledAmount) || 0));
    const outDay = tashkentDay(main.checkOutDate);
    const nights = Math.max(1, parseInt(main.days) || 1);

    // Профиль в базе гостей шале
    const [client, setClient] = useState(null);
    const cid = chaletClientId(main);
    useEffect(() => (cid ? onSnapshot(chaletClientRef(cid), s => setClient(s.exists() ? { id: s.id, ...s.data() } : null), () => setClient(null)) : undefined), [cid]);
    const tags = client?.tags || [];

    useEffect(() => {
        const h = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', h);
        return () => window.removeEventListener('keydown', h);
    }, [onClose]);

    const run = async (fn) => {
        if (busyRef.current) return false;
        busyRef.current = true; setBusy(true);
        try { return await fn(); } finally { busyRef.current = false; setBusy(false); }
    };

    // ── Оплата ──
    const [pay, setPay] = useState({ cash: '', card: '', qr: '', transfer: '' });
    const paySum = ['cash', 'card', 'qr', 'transfer'].reduce((s, k) => s + (parseInt(parseSum(pay[k])) || 0), 0);
    const submitPay = () => run(async () => {
        if (!isCashier) { notify(t('chgCashierOnly'), 'error'); return; }
        if (paySum <= 0) { notify(t('chgEnterSum'), 'error'); return; }
        await onPayment(main.id, { cash: parseInt(parseSum(pay.cash)) || 0, card: parseInt(parseSum(pay.card)) || 0, qr: parseInt(parseSum(pay.qr)) || 0, transfer: parseInt(parseSum(pay.transfer)) || 0 });
        setPay({ cash: '', card: '', qr: '', transfer: '' });
        notify(t('chgPaid').replace('{s}', money(paySum)), 'success');
        setTab('overview');
    });

    // ── Продление ──
    const [ext, setExt] = useState(1);
    const extQuote = useMemo(() => houseTotal(prices, outDay, ext), [prices, outDay, ext]);
    const extConflict = useMemo(() => (outDay ? houseConflict(guests, main.roomId, outDay, ext, [main.id, main.chaletGroupId]) : null), [guests, main, outDay, ext]);
    const [extPay, setExtPay] = useState({ cash: '', card: '', qr: '', transfer: '' });
    const extPaySum = ['cash', 'card', 'qr', 'transfer'].reduce((s, k) => s + (parseInt(parseSum(extPay[k])) || 0), 0);
    const submitExtend = () => run(async () => {
        if (!isCashier) { notify(t('chgCashierOnly'), 'error'); return; }
        if (extConflict) { notify(t('chlBusy').replace('{name}', extConflict.fullName || '—'), 'error'); return; }
        const newCheckOut = stayIso(addDays(outDay, ext), checkOutHour);
        const n = (k) => parseInt(parseSum(extPay[k])) || 0;
        await onExtend(main.id, {
            extendDays: ext, payCash: n('cash'), payCard: n('card'), payQR: n('qr'),
            prevDays: nights, prevTotalPrice: Number(main.totalPrice) || 0, prevCheckOut: main.checkOutDate, prevStatus: main.status,
            newDays: nights + ext, newTotalPrice: (Number(main.totalPrice) || 0) + extQuote.total, newCheckOut,
            rate: Math.round(extQuote.total / ext),
        });
        // «На карту» при продлении — отдельной оплатой (продление принимает наличные / терминал / QR)
        if (n('transfer') > 0) await onPayment(main.id, { transfer: n('transfer') });
        setExtPay({ cash: '', card: '', qr: '', transfer: '' });
        setTab('overview');
    });

    // ── Выезд ──
    const [finalTotal, setFinalTotal] = useState(String(Number(main.totalPrice) || 0));
    const finalNum = parseInt(parseSum(finalTotal)) || 0;
    const finalDue = finalNum + (Number(main.servicesTotal) || 0);
    const finalDebt = Math.max(0, finalDue - paid);
    const finalOver = Math.max(0, paid - finalDue - (Number(main.refundSettledAmount) || 0) - (Number(main.balanceCredited) || 0));
    const [refund, setRefund] = useState('');
    const [debtOk, setDebtOk] = useState(false);
    useEffect(() => { setRefund(finalOver ? String(finalOver) : ''); }, [finalOver]);
    const submitCheckout = () => run(async () => {
        if (!isCashier) { notify(t('chgCashierOnly'), 'error'); return; }
        if (finalDebt > 0 && !debtOk) { notify(t('chgDebtConfirm'), 'error'); return; }
        await onCheckOut(main, { totalPrice: finalNum, refundAmount: Math.min(finalOver, parseInt(parseSum(refund)) || 0), leaveOnBalance: false, mixBalanceAmount: 0 });
        onClose();
    });

    // ── Заметка ──
    const [note, setNote] = useState(main.comment || '');
    const saveNote = () => { if ((main.comment || '') !== note) onUpdate?.(main.id, { comment: note.slice(0, 500) }); };

    const myPayments = useMemo(() => payments.filter(p => p.guestId === main.id && p.type !== 'expense')
        .sort((a, b) => String(b.date).localeCompare(String(a.date))), [payments, main.id]);

    const [copied, setCopied] = useState('');
    const copy = (v) => { navigator.clipboard?.writeText(v).then(() => { setCopied(v); setTimeout(() => setCopied(''), 1200); }).catch(() => {}); };

    const TABS = [
        ['overview', Users, t('chgTabOverview')],
        ...(living ? [['pay', Wallet, t('chgTabPay')], ['extend', CalendarPlus, t('chgTabExtend')], ['checkout', LogOut, t('chgTabCheckout')]] : debt ? [['pay', Wallet, t('chgTabPay')]] : []),
        ['history', History, t('chgTabHistory')],
    ];

    return (
        <div className="fixed inset-0 z-[160] flex items-center justify-center p-3" style={{ background: 'rgba(14,24,28,0.58)', backdropFilter: 'blur(3px)' }}
            onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
            <div className="chl chl-modal w-full max-w-3xl max-h-[94vh] flex flex-col overflow-hidden">
                {/* Шапка: дом, люди, даты */}
                <div className="chl-photo no-shade">
                    <img src={housePhoto(rooms.find(r => r.id === main.roomId) || main)} alt="" decoding="async"/>
                <div className="relative z-[1] px-6 pt-5 pb-4" style={{ color: '#F2F6F5', background: 'linear-gradient(180deg, rgba(20,32,36,.35) 0%, rgba(20,32,36,.55) 45%, rgba(20,32,36,.86) 100%)' }}>
                    <div className="flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                            <div className="text-[11px] font-bold uppercase tracking-[.14em] opacity-80">{main.roomNumber} · {living ? t('chgLiving') : main.status === 'checked_out' ? t('chgLeft') : t('chgOther')}</div>
                            <h2 className="chl-serif text-[28px] leading-tight truncate mt-1">{main.fullName}</h2>
                            <div className="text-sm font-semibold opacity-90 chl-num mt-1">{dmy(main.checkInDate)} → {dmy(main.checkOutDate)} · {t('chgNights').replace('{n}', nights)} · {t('chgPeople').replace('{n}', people.length)}</div>
                            <div className="flex flex-wrap gap-1.5 mt-2">
                                {tags.includes('vip') && <span className="chl-chip chl-chip-glass"><Crown size={11}/>VIP</span>}
                                {tags.includes('black') && <span className="chl-chip chl-chip-debt"><Ban size={11}/>{t('chgBlack')}</span>}
                                {client?.visits > 1 && <span className="chl-chip chl-chip-glass">{t('chgRegular').replace('{n}', client.visits)}</span>}
                                {main.bookingCode && <span className="chl-chip chl-chip-glass">{main.bookingCode}</span>}
                            </div>
                        </div>
                        <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-white/15" aria-label={t('close')}><X size={18}/></button>
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-2">
                        {[[t('chgTotal'), money(total)], [t('chgPaidLbl'), money(paid)], [debt ? t('chgDebtLbl') : over ? t('chgOverLbl') : t('chgDebtLbl'), money(debt || over)]].map(([l, v], i) => (
                            <div key={l} className="rounded-xl px-3 py-2 chl-chip-glass" style={{ borderRadius: 12 }}>
                                <div className="text-[10px] font-bold uppercase tracking-wider opacity-75">{l}</div>
                                <div className="text-lg font-bold chl-num" style={i === 2 && debt ? { color: '#F4B3AA' } : undefined}>{v}</div>
                            </div>
                        ))}
                    </div>
                </div>
                </div>

                <div className="flex gap-1 px-4 py-2 border-b overflow-x-auto chl-noscroll" style={{ borderColor: 'var(--chl-line)' }}>
                    {TABS.map(([k, Icon, l]) => (
                        <button key={k} type="button" onClick={() => setTab(k)} className={`chl-tab inline-flex items-center gap-1.5 whitespace-nowrap ${tab === k ? 'is-on' : ''}`}><Icon size={14}/>{l}</button>
                    ))}
                    <div className="ml-auto flex gap-1">
                        {living && onOpenSale && <button type="button" className="chl-btn chl-btn-ghost chl-btn-sm" onClick={() => onOpenSale(main)}><ShoppingBag size={14}/>{t('chgSale')}</button>}
                        {onOpenClassic && <button type="button" className="chl-btn chl-btn-ghost chl-btn-sm whitespace-nowrap" onClick={() => onOpenClassic(main)} title={t('chgClassicHint')}><FileText size={14}/>{t('chgClassic')}</button>}
                    </div>
                </div>

                <div className="overflow-y-auto px-6 py-5 flex-1">
                    {tab === 'overview' && (
                        <div className="space-y-5">
                            <section className="space-y-2">
                                <div className="chl-label">{t('chgPeopleTitle')}</div>
                                <div className="grid sm:grid-cols-2 gap-2">
                                    {people.map((p, i) => (
                                        <div key={p.id} className="chl-card px-4 py-3">
                                            <div className="flex items-center gap-2">
                                                <span className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold" style={{ background: i ? 'var(--chl-moss)' : 'var(--chl-amber-soft)', color: i ? 'var(--chl-pine)' : 'var(--chl-amber-2)' }}>{i + 1}</span>
                                                <span className="font-bold truncate">{p.fullName}</span>
                                                {i === 0 && <span className="chl-chip chl-chip-busy ml-auto">{t('chgPayer')}</span>}
                                            </div>
                                            <div className="mt-1.5 text-xs chl-muted chl-num flex flex-wrap gap-x-3 gap-y-1">
                                                {p.passport && <span>{p.passport}</span>}
                                                {p.birthDate && <span>{String(p.birthDate).slice(0, 10).split('-').reverse().join('.')}</span>}
                                                {p.country && <span>{p.country}</span>}
                                                {p.phone && <button type="button" onClick={() => copy(p.phone)} className="inline-flex items-center gap-1 hover:underline"><Phone size={11}/>{p.phone}{copied === p.phone ? <Check size={11}/> : <Copy size={11}/>}</button>}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </section>
                            {Array.isArray(main.priceLines) && main.priceLines.length > 0 && (
                                <section className="space-y-1.5">
                                    <div className="chl-label">{t('chgBill')}</div>
                                    <div className="chl-card px-4 py-3 space-y-1 text-sm" style={{ borderRadius: 16 }}>
                                        {main.priceLines.map((l, i) => <div key={i} className="flex justify-between gap-3"><span className="chl-muted">{l.label}</span><span className="font-bold chl-num">{money(l.amount)}</span></div>)}
                                        {Number(main.servicesTotal) > 0 && <div className="flex justify-between gap-3"><span className="chl-muted">{t('chgServices')}</span><span className="font-bold chl-num">{money(main.servicesTotal)}</span></div>}
                                    </div>
                                </section>
                            )}
                            <section className="space-y-1.5">
                                <div className="chl-label">{t('chgNote')}</div>
                                <textarea className="chl-input" rows={2} value={note} onChange={e => setNote(e.target.value)} onBlur={saveNote} placeholder={t('chgNotePh')}/>
                            </section>
                            {living && (
                                <div className="flex flex-wrap gap-2">
                                    {debt > 0 && <button type="button" className="chl-btn chl-btn-main" onClick={() => setTab('pay')}><Wallet size={15}/>{t('chgPayDebt').replace('{s}', money(debt))}</button>}
                                    <button type="button" className="chl-btn chl-btn-ghost" onClick={() => setTab('extend')}><CalendarPlus size={15}/>{t('chgTabExtend')}</button>
                                    <button type="button" className="chl-btn chl-btn-ghost" onClick={() => setTab('checkout')}><LogOut size={15}/>{t('chgTabCheckout')}</button>
                                </div>
                            )}
                        </div>
                    )}

                    {tab === 'pay' && (
                        <div className="space-y-4 max-w-lg">
                            <div className="chl-muted text-sm">{debt ? t('chgPayHint').replace('{s}', money(debt)) : t('chgPayNoDebt')}</div>
                            <PayFields pay={pay} setPay={setPay} target={debt} t={t}/>
                            <div className="flex items-center justify-between pt-1">
                                <span className="text-sm font-bold chl-num">{t('chgPayTotal')}: {money(paySum)}</span>
                                <button type="button" disabled={busy || paySum <= 0} className="chl-btn chl-btn-main" onClick={submitPay}><Wallet size={15}/>{t('chgPayBtn')}</button>
                            </div>
                        </div>
                    )}

                    {tab === 'extend' && (
                        <div className="space-y-4 max-w-lg">
                            <div className="flex items-center gap-3">
                                <span className="chl-label">{t('chgExtendNights')}</span>
                                <button type="button" className="chl-icon-btn" onClick={() => setExt(n => Math.max(1, n - 1))}><Minus size={15}/></button>
                                <span className="text-2xl font-bold chl-num w-10 text-center">{ext}</span>
                                <button type="button" className="chl-icon-btn" onClick={() => setExt(n => Math.min(30, n + 1))}><Plus size={15}/></button>
                                <span className="chl-muted text-sm chl-num">→ {dmy(stayIso(addDays(outDay, ext), checkOutHour))}</span>
                            </div>
                            <div className="chl-card px-4 py-3 text-sm space-y-1" style={{ borderRadius: 16 }}>
                                {extQuote.weekday > 0 && <div className="flex justify-between"><span className="chl-muted">{t('chgWeekday').replace('{n}', extQuote.weekday).replace('{p}', money(prices.price))}</span><span className="font-bold chl-num">{money(extQuote.weekday * prices.price)}</span></div>}
                                {extQuote.weekend > 0 && <div className="flex justify-between"><span className="chl-muted">{t('chgWeekend').replace('{n}', extQuote.weekend).replace('{p}', money(prices.weekendPrice))}</span><span className="font-bold chl-num">{money(extQuote.weekend * prices.weekendPrice)}</span></div>}
                                {extQuote.discount > 0 && <div className="flex justify-between"><span className="chl-muted">{t('chlDiscount').replace('{d}', money(extQuote.discount))}</span><span className="font-bold chl-num">−{money(extQuote.discount)}</span></div>}
                                <div className="flex justify-between pt-1 border-t" style={{ borderColor: 'var(--chl-line)' }}><span className="font-bold">{t('chgExtendSum')}</span><span className="font-bold chl-num">{money(extQuote.total)}</span></div>
                            </div>
                            {extConflict && <div className="rounded-2xl px-4 py-3 text-sm font-bold" style={{ background: 'var(--chl-berry-soft)', color: 'var(--chl-berry)' }}>{t('chlBusy').replace('{name}', extConflict.fullName || '—')}</div>}
                            <div className="chl-label">{t('chgPayNowOpt')}</div>
                            <PayFields pay={extPay} setPay={setExtPay} target={extQuote.total + debt} t={t}/>
                            <div className="flex justify-end">
                                <button type="button" disabled={busy || !!extConflict} className="chl-btn chl-btn-pine" onClick={submitExtend}><CalendarPlus size={15}/>{t('chgExtendBtn').replace('{n}', ext).replace('{s}', money(extPaySum))}</button>
                            </div>
                        </div>
                    )}

                    {tab === 'checkout' && (
                        <div className="space-y-4 max-w-lg">
                            <div className="chl-muted text-sm">{t('chgCheckoutHint').replace('{n}', people.length)}</div>
                            <label className="block space-y-1">
                                <span className="chl-label">{t('chgFinalTotal')}</span>
                                <input className="chl-input chl-num" value={fmtSum(finalTotal)} onChange={e => setFinalTotal(parseSum(e.target.value))}/>
                                <span className="text-xs chl-muted">{t('chgFinalHint')}</span>
                            </label>
                            {finalDebt > 0 && (
                                <div className="rounded-2xl px-4 py-3 text-sm space-y-2" style={{ background: 'var(--chl-berry-soft)', color: 'var(--chl-berry)' }}>
                                    <div className="font-bold">{t('chgCheckoutDebt').replace('{s}', money(finalDebt))}</div>
                                    <div className="flex flex-wrap gap-2">
                                        <button type="button" className="chl-btn chl-btn-main chl-btn-sm" onClick={() => setTab('pay')}>{t('chgPayFirst')}</button>
                                        <label className="inline-flex items-center gap-1.5 font-bold"><input type="checkbox" checked={debtOk} onChange={e => setDebtOk(e.target.checked)}/>{t('chgLeaveDebt')}</label>
                                    </div>
                                </div>
                            )}
                            {finalOver > 0 && (
                                <label className="block space-y-1">
                                    <span className="chl-label">{t('chgRefund').replace('{s}', money(finalOver))}</span>
                                    <input className="chl-input chl-num" value={fmtSum(refund)} onChange={e => setRefund(parseSum(e.target.value))}/>
                                </label>
                            )}
                            <div className="flex justify-end">
                                <button type="button" disabled={busy} className="chl-btn chl-btn-main" onClick={submitCheckout}><LogOut size={15}/>{t('chgCheckoutBtn')}</button>
                            </div>
                        </div>
                    )}

                    {tab === 'history' && (
                        <div className="space-y-5">
                            <section className="space-y-2">
                                <div className="chl-label">{t('chgPayments')}</div>
                                {myPayments.length === 0 ? <div className="chl-muted text-sm">{t('chgNoPayments')}</div> : (
                                    <div className="chl-card divide-y" style={{ borderRadius: 16, borderColor: 'var(--chl-line)' }}>
                                        {myPayments.map(p => (
                                            <div key={p.id} className="px-4 py-2.5 flex items-center gap-3 text-sm">
                                                <span className="chl-muted chl-num w-28 shrink-0">{new Date(p.date).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                                                <span className="flex-1 truncate chl-muted">{[p.cash && `${t('chlCash')} ${money(p.cash)}`, p.card && `${t('chlCard')} ${money(p.card)}`, p.qr && `QR ${money(p.qr)}`, p.transfer && `${t('chlPayTransfer')} ${money(p.transfer)}`].filter(Boolean).join(' · ')}</span>
                                                <span className="font-bold chl-num">{money(p.amount)}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </section>
                            <section className="space-y-2">
                                <div className="chl-label">{t('chgProfile')}</div>
                                {client ? (
                                    <div className="grid grid-cols-3 gap-2">
                                        {[[t('chgVisits'), client.visits || 0], [t('chgNightsAll'), client.nights || 0], [t('chgSpent'), money(client.spent)]].map(([l, v]) => (
                                            <div key={l} className="chl-card px-3 py-2" style={{ borderRadius: 16 }}><div className="chl-label">{l}</div><div className="text-lg font-bold chl-num">{v}</div></div>
                                        ))}
                                        {client.note && <div className="col-span-3 text-sm chl-muted">{client.note}</div>}
                                    </div>
                                ) : <div className="chl-muted text-sm">{t('chgNoProfile')}</div>}
                            </section>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default ChaletGuestModal;
