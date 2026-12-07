import React, { useState, useMemo } from 'react';
import {
    X, Plus, Minus, DollarSign, CreditCard, QrCode, Magnet,
    RefreshCw, LogOut, Receipt, CalendarDays, BedDouble, CheckCircle2,
    ChevronRight, AlertTriangle,
} from 'lucide-react';
import TRANSLATIONS from '../../constants/translations';

const STYLE = `
.pos-input-ext {
  width:100%;
  padding: 10px 12px;
  background: var(--gm-field) !important;
  border: 1.5px solid var(--gm-field-border) !important;
  border-radius: 12px;
  font-size: 13px;
  font-weight: 600;
  color: var(--gm-ink);
  outline: none;
  transition: border-color .15s, box-shadow .15s;
}
.pos-input-ext:focus {
  border-color: var(--gm-green) !important;
  box-shadow: 0 0 0 4px var(--gm-focus);
}
.receipt-divider-ext {
  border: none;
  border-top: 1.5px dashed var(--gm-divider);
  margin: 0;
}
`;

const Section = ({ icon: Icon, title, right }) => (
    <div className="flex items-center justify-between py-2" style={{ fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color: '#94a3b8' }}>
        <span className="flex items-center gap-1.5">
            {Icon && <Icon size={11} />}
            {title}
        </span>
        {right && <span>{right}</span>}
    </div>
);

const PayRow = ({ icon: Icon, label, value, onChange, onMagnet, accent, magnetTitle }) => (
    <div className="flex items-center gap-2">
        <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${accent}`}>
            <Icon size={13} className="text-white" />
        </div>
        <span className="w-12 shrink-0" style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8' }}>{label}</span>
        <div className="relative flex-1">
            <input
                type="number"
                className="pos-input-ext pr-9 text-right"
                placeholder="0"
                value={value}
                onChange={e => onChange(e.target.value)}
            />
            <button
                type="button"
                onClick={onMagnet}
                title={magnetTitle}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-300 hover:text-teal-500 transition-colors"
            >
                <Magnet size={13} />
            </button>
        </div>
        {parseInt(value) > 0 && <span className="text-teal-600 font-black w-5" style={{ fontSize: 11 }}>✓</span>}
    </div>
);

const RentalExtendModal = ({ room, onClose, onExtend, onEndRental, notify, currentUser, guests = [], lang = 'ru' }) => {
    const t = k => TRANSLATIONS[lang]?.[k] || k;
    const rental = room?.rental;
    const [tab, setTab] = useState('extend');

    const [extDays, setExtDays] = useState(1);
    const [extCash, setExtCash] = useState('');
    const [extCard, setExtCard] = useState('');
    const [extQR,   setExtQR  ] = useState('');

    const [evCash, setEvCash] = useState('');
    const [evCard, setEvCard] = useState('');
    const [evQR,   setEvQR  ] = useState('');

    const [extCharge,     setExtCharge]     = useState('');   // сумма доплаты (ручной ввод)
    const [chargeTouched, setChargeTouched] = useState(false);

    const [busy, setBusy] = useState(false);

    const pricePerDay = parseInt(rental?.pricePerDay) || 0;

    // Авто-сумма = цена×дни, но кассир может изменить (важно для аренд без цены за сутки)
    const autoCharge = pricePerDay * extDays;
    const extCost = chargeTouched ? (parseInt(extCharge) || 0) : autoCharge;
    const chargeDisplay = chargeTouched
        ? (extCharge ? Number(extCharge).toLocaleString('ru-RU') : '')
        : (autoCharge ? autoCharge.toLocaleString('ru-RU') : '');
    const extPaid = (parseInt(extCash) || 0) + (parseInt(extCard) || 0) + (parseInt(extQR) || 0);

    const newCheckOut = useMemo(() => {
        const base = rental?.checkOutStr || rental?.checkOutDate?.slice(0, 10);
        if (!base) return '';
        const d = new Date(base + 'T12:00:00');
        d.setDate(d.getDate() + extDays);
        return d.toISOString().split('T')[0];
    }, [rental, extDays]);

    // Гости/брони которые конфликтуют с продлением
    const extConflicts = useMemo(() => {
        if (!newCheckOut || !rental?.checkOutDate) return [];
        const extStart = new Date(rental.checkOutDate);
        const extEnd   = new Date(newCheckOut + 'T12:00:00');
        return guests.filter(g => {
            if (g.roomId !== room?.id) return false;
            if (g.status === 'checked_out') return false;
            const ci = g.checkInDate ? new Date(g.checkInDate) : null;
            const co = g.checkOutDate ? new Date(g.checkOutDate) : null;
            if (!ci) return false;
            return ci < extEnd && (co ? co > extStart : true);
        });
    }, [guests, room?.id, rental?.checkOutDate, newCheckOut]);

    const newDays  = (rental?.days || 0) + extDays;
    const newTotal = (rental?.totalAmount || 0) + extCost;
    const newDebt  = Math.max(0, newTotal
        - (rental?.paidCash || 0) - (rental?.paidCard || 0) - (rental?.paidQR || 0)
        - extPaid);

    const applyExtMagnet = (field) => {
        const others = (field !== 'extCash' ? (parseInt(extCash) || 0) : 0)
                     + (field !== 'extCard' ? (parseInt(extCard) || 0) : 0)
                     + (field !== 'extQR'   ? (parseInt(extQR)   || 0) : 0);
        const rem = Math.max(0, extCost - others);
        if (field === 'extCash') setExtCash(String(rem));
        if (field === 'extCard') setExtCard(String(rem));
        if (field === 'extQR')   setExtQR(String(rem));
    };

    const existingDebt = Math.max(0,
        (rental?.totalAmount || 0)
        - (rental?.paidCash || 0) - (rental?.paidCard || 0) - (rental?.paidQR || 0)
    );
    const evPaid = (parseInt(evCash) || 0) + (parseInt(evCard) || 0) + (parseInt(evQR) || 0);
    const evDebt = Math.max(0, existingDebt - evPaid);

    const applyEvMagnet = (field) => {
        const others = (field !== 'evCash' ? (parseInt(evCash) || 0) : 0)
                     + (field !== 'evCard' ? (parseInt(evCard) || 0) : 0)
                     + (field !== 'evQR'   ? (parseInt(evQR)   || 0) : 0);
        const rem = Math.max(0, existingDebt - others);
        if (field === 'evCash') setEvCash(String(rem));
        if (field === 'evCard') setEvCard(String(rem));
        if (field === 'evQR')   setEvQR(String(rem));
    };

    const ledAmount   = tab === 'extend' ? extCost     : existingDebt;
    const ledDebt     = tab === 'extend' ? newDebt     : evDebt;
    const ledPaid     = tab === 'extend' ? extPaid     : evPaid;

    const handleExtend = async () => {
        if (!extDays || extDays < 1) return;
        setBusy(true);
        try {
            await onExtend(room.id, {
                extDays,
                paidCash: parseInt(extCash) || 0,
                paidCard: parseInt(extCard) || 0,
                paidQR:   parseInt(extQR)   || 0,
                newCheckOut,
                newDays,
                newTotal,
            });
        } catch (e) {
            notify?.(e.message || t('error'), 'error');
            setBusy(false);
        }
    };

    const handleEvict = async () => {
        setBusy(true);
        try {
            if (evPaid > 0) {
                await onExtend(room.id, {
                    extDays: 0,
                    paidCash: parseInt(evCash) || 0,
                    paidCard: parseInt(evCard) || 0,
                    paidQR:   parseInt(evQR)   || 0,
                    newCheckOut: rental?.checkOutStr || rental?.checkOutDate?.slice(0, 10),
                    newDays:  rental?.days || 0,
                    newTotal: rental?.totalAmount || 0,
                });
            }
            await onEndRental?.(room);
            onClose();
        } catch (e) {
            notify?.(e.message || t('error'), 'error');
            setBusy(false);
        }
    };

    const tabs = [
        { id: 'extend', label: t('extend'),   icon: RefreshCw, color: '#1f8a5b' },
        { id: 'evict',  label: t('checkout'), icon: LogOut,    color: '#f59e0b' },
    ];

    return (
        <div className="gm-scrim fixed inset-0 z-[210] flex items-center justify-center p-3">
            <style>{STYLE}</style>
            <div className={`gm-card w-full ${tab === 'extend' ? 'max-w-2xl' : 'max-w-md'} flex flex-col max-h-[95vh] overflow-hidden rounded-[26px] transition-all`}>

                <div className="shrink-0 px-5 pt-5 pb-4 relative overflow-hidden">
                    <div className="flex items-center gap-3 mb-4">
                        <div className={`gm-icon${tab === 'extend' ? '' : ' gm-btn-amber'}`}>
                            {tab === 'extend' ? <RefreshCw size={19} /> : <LogOut size={19} />}
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="gm-title">{tab === 'extend' ? t('reExtendTitle') : t('reEviction')}</div>
                            <div className="gm-sub truncate">{t('roomWord')} {room?.number} · {rental?.tenantName}</div>
                        </div>
                        <button onClick={onClose} className="gm-x" aria-label={t('close')}>
                            <X size={15} />
                        </button>
                    </div>

                    <div className="rounded-2xl px-4 py-3 flex items-end justify-between"
                        style={{ background: tab === 'extend' ? 'var(--gm-mint)' : 'var(--gm-amber-soft)', border: `1px solid ${tab === 'extend' ? 'var(--gm-mint-border)' : 'rgba(217,119,6,.28)'}`, boxShadow: 'var(--gm-pane-rim)' }}>
                        <div>
                            <div className="gm-label mb-1" style={{ color: tab === 'extend' ? 'var(--gm-green-ink)' : 'var(--gm-amber)' }}>
                                {tab === 'extend' ? t('reSurcharge') : t('debt')}
                            </div>
                            <div className="gm-num font-black leading-none" style={{
                                fontSize: '28px', letterSpacing: '-0.02em',
                                color: ledAmount > 0 ? 'var(--gm-ink)' : 'var(--gm-soft)',
                            }}>
                                {ledAmount > 0 ? ledAmount.toLocaleString() : '0'}
                                <span className="ml-1.5" style={{ color: 'var(--gm-muted)', fontSize: '12px' }}>{t('sumCurrency')}</span>
                            </div>
                            {tab === 'extend' && pricePerDay > 0 && (
                                <div className="gm-num text-[11px] mt-1 font-semibold" style={{ color: 'var(--gm-muted)' }}>
                                    {pricePerDay.toLocaleString()} x {extDays} {t('daysShort')}
                                </div>
                            )}
                            {tab === 'evict' && (
                                <div className="gm-num text-[11px] mt-1 font-semibold" style={{ color: 'var(--gm-muted)' }}>
                                    {rental?.checkInDate?.slice(0,10)} - {rental?.checkOutStr || rental?.checkOutDate?.slice(0,10)}
                                </div>
                            )}
                        </div>
                        <div className="text-right">
                            {ledDebt > 0 && (
                                <div>
                                    <div className="gm-label" style={{ color: 'var(--gm-red)' }}>{t('remaining')}</div>
                                    <div className="gm-num font-black text-lg leading-tight" style={{ color: 'var(--gm-red)' }}>
                                        {ledDebt.toLocaleString()}
                                    </div>
                                </div>
                            )}
                            {ledDebt === 0 && ledPaid > 0 && (
                                <div className="flex items-center gap-1 text-xs font-bold" style={{ color: 'var(--gm-green-ink)' }}>
                                    <CheckCircle2 size={14} /> {t('paid')}
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="gm-seg flex w-full mt-3">
                        {tabs.map(tb => (
                            <button key={tb.id}
                                onClick={() => setTab(tb.id)}
                                className={`flex-1 flex items-center justify-center gap-1.5 ${tab === tb.id ? 'is-on' : ''}`} style={{ padding: '7px 4px', color: tab === tb.id ? tb.color : undefined }}>
                                <tb.icon size={11} />
                                {tb.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto">

                    {tab === 'extend' && (
                        <div className="px-5 py-4">
                          <div className="grid md:grid-cols-2 gap-5">
                            {/* ЛЕВО — период, продление, доплата */}
                            <div className="space-y-4">
                            <div className="bg-slate-50 rounded-xl border border-slate-100 px-4 py-3">
                                <Section icon={CalendarDays} title={t('reCurrentPeriod')} />
                                <div className="flex justify-between text-sm font-mono">
                                    <span className="text-slate-500">{t('reUntil')}:</span>
                                    <span className="font-bold text-slate-700">
                                        {rental?.checkOutStr || rental?.checkOutDate?.slice(0,10)}
                                    </span>
                                </div>
                                <div className="flex justify-between text-sm font-mono mt-0.5">
                                    <span className="text-slate-500">{t('days')}:</span>
                                    <span className="font-bold text-slate-700">{rental?.days}</span>
                                </div>
                            </div>

                            <div>
                                <Section icon={RefreshCw} title={t('reExtendBy')} />
                                <div className="flex items-center gap-3 mb-3">
                                    <button onClick={() => setExtDays(d => Math.max(1, d - 1))}
                                        className="w-10 h-10 flex items-center justify-center bg-slate-100 hover:bg-slate-200 rounded-xl font-bold text-slate-600 shrink-0 transition-colors">
                                        <Minus size={14} />
                                    </button>
                                    <input
                                        type="number"
                                        className="pos-input-ext text-center font-mono font-black text-xl"
                                        value={extDays}
                                        onChange={e => setExtDays(Math.max(1, parseInt(e.target.value) || 1))}
                                    />
                                    <button onClick={() => setExtDays(d => d + 1)}
                                        className="w-10 h-10 flex items-center justify-center bg-slate-100 hover:bg-slate-200 rounded-xl font-bold text-slate-600 shrink-0 transition-colors">
                                        <Plus size={14} />
                                    </button>
                                </div>
                                <div className="flex gap-2">
                                    {[1, 3, 7, 14, 30].map(d => (
                                        <button key={d} onClick={() => setExtDays(d)}
                                            className="flex-1 py-1.5 rounded-xl border text-xs font-bold transition-all"
                                            style={{
                                                background: extDays === d ? '#1f8a5b' : 'transparent',
                                                borderColor: extDays === d ? '#1f8a5b' : '#e2e8f0',
                                                color: extDays === d ? '#fff' : '#64748b',
                                            }}>
                                            +{d}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="rounded-xl px-4 py-3 flex items-center justify-between"
                                style={{ background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                                <div>
                                    <div style={{ fontSize: 9, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color: '#16a34a' }}>{t('reNewCheckoutDate')}</div>
                                    <div className="font-mono font-black text-lg" style={{ color: '#15803d' }}>{newCheckOut}</div>
                                </div>
                                <div className="text-right">
                                    <div style={{ fontSize: 9, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color: '#16a34a' }}>{t('reTotalDays')}</div>
                                    <div className="font-black text-lg" style={{ color: '#15803d' }}>{newDays}</div>
                                </div>
                            </div>

                            <div>
                                <Section icon={DollarSign} title={t('reSurchargeTitle')}
                                    right={pricePerDay > 0 ? <span style={{ fontSize: 10, color: '#94a3b8', fontFamily: 'monospace' }}>{pricePerDay.toLocaleString()} × {extDays} {t('daysShort')}</span> : null} />
                                <div className="relative">
                                    <input type="text" inputMode="numeric" className="pos-input-ext pr-12 text-right font-mono font-black"
                                        placeholder="0"
                                        value={chargeDisplay}
                                        onChange={e => { setChargeTouched(true); setExtCharge(e.target.value.replace(/\D/g, '')); }} />
                                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">{t('sum')}</span>
                                </div>
                                <p className="text-[10px] text-slate-400 mt-1">
                                    {t('reSurchargePrefix')} {pricePerDay > 0 ? t('reSurchargeAuto') : t('reSurchargeManual')}
                                </p>
                            </div>

                            {extConflicts.length > 0 && (
                                <div className="flex items-start gap-2 px-3 py-2.5 bg-rose-50 border border-rose-200 rounded-xl">
                                    <AlertTriangle size={14} className="text-rose-500 shrink-0 mt-0.5" />
                                    <div>
                                        <p className="text-xs text-rose-700 font-bold mb-1">{t('reConflictTitle')}</p>
                                        {extConflicts.map(g => (
                                            <p key={g.id} className="text-[11px] text-rose-600">
                                                {t('reConflictLine')
                                                    .replace('{name}', g.fullName)
                                                    .replace('{status}', g.status === 'booking' ? t('reBookingLower') : t('reCheckedIn'))
                                                    .replace('{date}', g.checkInDate?.slice(0,10) || '')}
                                            </p>
                                        ))}
                                    </div>
                                </div>
                            )}
                            </div>

                            {/* ПРАВО — оплата */}
                            <div className="space-y-3 md:border-l md:border-slate-100 md:pl-5 border-t border-slate-100 pt-4 md:border-t-0 md:pt-0">
                                <Section icon={Receipt} title={t('payNowOptional')}
                                    right={extPaid > 0 && newDebt === 0
                                        ? <span style={{ fontSize: 10, fontWeight: 700, color: '#16a34a' }}>{t('reFullPayment')}</span>
                                        : extPaid > 0
                                            ? <span style={{ fontSize: 10, fontWeight: 700, color: '#ef4444' }}>{t('debt')}: {newDebt.toLocaleString()}</span>
                                            : null
                                    }
                                />
                                <PayRow icon={DollarSign} label={t('cashShort')} value={extCash} onChange={setExtCash} onMagnet={() => applyExtMagnet('extCash')} accent="bg-teal-600"   magnetTitle={t('reFillRemainder')} />
                                <PayRow icon={CreditCard} label={t('cardShort')} value={extCard} onChange={setExtCard} onMagnet={() => applyExtMagnet('extCard')} accent="bg-blue-500"   magnetTitle={t('reFillRemainder')} />
                                <PayRow icon={QrCode}     label={t('qr')}        value={extQR}   onChange={setExtQR}   onMagnet={() => applyExtMagnet('extQR')}   accent="bg-violet-500" magnetTitle={t('reFillRemainder')} />

                                <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2.5 space-y-1.5 mt-1">
                                    <div className="flex justify-between text-xs"><span className="text-slate-500">{t('reSurchargeForExtend')}</span><span className="font-mono font-bold text-slate-700">{extCost.toLocaleString()}</span></div>
                                    {extPaid > 0 && <div className="flex justify-between text-xs"><span className="text-slate-500">{t('rePaidNow')}</span><span className="font-mono font-bold text-emerald-600">{extPaid.toLocaleString()}</span></div>}
                                    <div className="flex justify-between text-xs pt-1.5 border-t border-slate-200">
                                        <span className="font-bold text-slate-700">{newDebt > 0 ? t('debtRemaining') : t('debt')}</span>
                                        <span className={`font-mono font-black ${newDebt > 0 ? 'text-rose-500' : 'text-emerald-600'}`}>{newDebt.toLocaleString()}</span>
                                    </div>
                                </div>
                            </div>
                          </div>
                        </div>
                    )}

                    {tab === 'evict' && (
                        <div className="px-5 py-4 space-y-4">
                            <div className="bg-slate-50 rounded-xl border border-slate-100 px-4 py-3 space-y-2">
                                <Section icon={BedDouble} title={t('reRentalSummary')} />
                                <div className="flex justify-between text-sm">
                                    <span className="text-slate-500">{t('reCheckedInAt')}:</span>
                                    <span className="font-bold text-slate-700 font-mono">{rental?.checkInDate?.slice(0,10)}</span>
                                </div>
                                <div className="flex justify-between text-sm">
                                    <span className="text-slate-500">{t('checkoutDate')}:</span>
                                    <span className="font-bold text-slate-700 font-mono">{rental?.checkOutStr || rental?.checkOutDate?.slice(0,10)}</span>
                                </div>
                                <div className="flex justify-between text-sm">
                                    <span className="text-slate-500">{t('days')}:</span>
                                    <span className="font-bold text-slate-700">{rental?.days}</span>
                                </div>
                                <hr className="receipt-divider-ext" />
                                <div className="flex justify-between text-sm">
                                    <span className="text-slate-500">{t('accrued')}:</span>
                                    <span className="font-bold font-mono text-slate-700">{(rental?.totalAmount || 0).toLocaleString()}</span>
                                </div>
                                {(rental?.paidCash || 0) > 0 && (
                                    <div className="flex justify-between text-sm">
                                        <span className="text-slate-500">{t('reCashPaid')}:</span>
                                        <span className="font-bold font-mono text-teal-700">{(rental.paidCash).toLocaleString()}</span>
                                    </div>
                                )}
                                {(rental?.paidCard || 0) > 0 && (
                                    <div className="flex justify-between text-sm">
                                        <span className="text-slate-500">{t('cardShort')}:</span>
                                        <span className="font-bold font-mono text-blue-700">{(rental.paidCard).toLocaleString()}</span>
                                    </div>
                                )}
                                {(rental?.paidQR || 0) > 0 && (
                                    <div className="flex justify-between text-sm">
                                        <span className="text-slate-500">{t('qr')}:</span>
                                        <span className="font-bold font-mono text-violet-700">{(rental.paidQR).toLocaleString()}</span>
                                    </div>
                                )}
                                {existingDebt > 0 ? (
                                    <div className="flex justify-between text-sm pt-1 border-t border-slate-200">
                                        <span className="font-bold text-rose-500">{t('debt')}:</span>
                                        <span className="font-black font-mono text-rose-500">{existingDebt.toLocaleString()}</span>
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-1.5 text-teal-600 text-sm font-bold pt-1 border-t border-slate-200">
                                        <CheckCircle2 size={14} /> {t('reNoDebts')}
                                    </div>
                                )}
                            </div>

                            {existingDebt > 0 && (
                                <>
                                    <hr className="receipt-divider-ext" />
                                    <Section icon={Receipt} title={t('rePayOnCheckout')}
                                        right={evDebt === 0 && evPaid > 0
                                            ? <span style={{ fontSize: 10, fontWeight: 700, color: '#16a34a' }}>{t('reClosed')}</span>
                                            : evDebt > 0 && evPaid > 0
                                                ? <span style={{ fontSize: 10, fontWeight: 700, color: '#ef4444' }}>{t('debt')}: {evDebt.toLocaleString()}</span>
                                                : null
                                        }
                                    />
                                    <PayRow icon={DollarSign} label={t('cashShort')} value={evCash} onChange={setEvCash} onMagnet={() => applyEvMagnet('evCash')} accent="bg-teal-600"   magnetTitle={t('reFillRemainder')} />
                                    <PayRow icon={CreditCard} label={t('cardShort')} value={evCard} onChange={setEvCard} onMagnet={() => applyEvMagnet('evCard')} accent="bg-blue-500"   magnetTitle={t('reFillRemainder')} />
                                    <PayRow icon={QrCode}     label={t('qr')}        value={evQR}   onChange={setEvQR}   onMagnet={() => applyEvMagnet('evQR')}   accent="bg-violet-500" magnetTitle={t('reFillRemainder')} />
                                </>
                            )}

                            {evDebt > 0 && (
                                <div className="flex items-start gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-xl">
                                    <AlertTriangle size={14} className="text-amber-500 shrink-0 mt-0.5" />
                                    <p className="text-xs text-amber-700 font-semibold">
                                        {t('reEvictAnywayNote').replace('{n}', evDebt.toLocaleString())}
                                    </p>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                <div className="gm-foot items-center">
                    <button onClick={onClose}
                        className="gm-btn-ghost" style={{ padding: '12px 16px' }}>
                        {t('cancel')}
                    </button>

                    {tab === 'extend' && (
                        <button
                            onClick={handleExtend}
                            disabled={busy || extDays < 1 || extConflicts.length > 0}
                            className="gm-btn flex-1">
                            {busy
                                ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                : <RefreshCw size={15} />
                            }
                            {extPaid > 0
                                ? t('rePayAndExtendDays').replace('{n}', extDays)
                                : t('reExtendDays').replace('{n}', extDays)}
                            <ChevronRight size={15} />
                        </button>
                    )}

                    {tab === 'evict' && (
                        <button
                            onClick={handleEvict}
                            disabled={busy}
                            className="gm-btn gm-btn-amber flex-1">
                            {busy
                                ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                : <LogOut size={15} />
                            }
                            {evPaid > 0 ? t('rePayAndEvict') : t('checkout')}
                            <ChevronRight size={15} />
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};

export default RentalExtendModal;
