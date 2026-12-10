import React, { useState, useMemo, useEffect } from 'react';
import { X, Users, Plus, Trash2, DollarSign, CreditCard, QrCode, Magnet, ArrowRightLeft } from 'lucide-react';
import TRANSLATIONS from '../../constants/translations';
import { fmtSum, parseSum } from '../../utils/helpers';
import { sourceOptions, DEFAULT_SOURCE } from '../../utils/guestSource';
import { getConfig } from '../../utils/appConfig';
import { planConfig, planPrice, PLAN_FULL, PLAN_ROOM } from '../../utils/stayPlans';
import { useFormDraft, useDraftSave, DraftResetButton } from '../../hooks/useFormDraft';

// price helper (mirrors CheckInModal)
const getRoomPrice = (room, bedId) => {
    if (!room) return 0;
    const lower = parseInt(room.prices?.lower) || parseInt(room.price) || 0;
    const upper = parseInt(room.prices?.upper);
    if (!upper || upper === lower) return lower;
    const cap    = parseInt(room.capacity) || 1;
    const bedNum = parseInt(bedId);
    if (!bedNum) return lower;
    return bedNum > Math.ceil(cap / 2) ? upper : lower;
};

const EMPTY_GUEST = {
    fullName: '',
    passport: '',
    country: 'Узбекистан',
    bedId: '',
    paidCash: '',
    paidCard: '',
    paidQR: '',
    paidTransfer: '',
};

const inputClass = "gm-field px-3 py-2 text-sm font-medium";

// ─── Main ─────────────────────────────────────────────────────────────────────
const GroupCheckInModal = ({ allRooms = [], guests = [], onClose, onSubmitOne, notify, lang, currentUser, checkInHour = 14, checkOutHour = 12 }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;

    const today = new Date().toISOString().split('T')[0];
    // Черновик: окно переживает перезагрузку программы (DraftScope в App)
    const draft = useFormDraft();
    const d0 = draft.initial || {};

    const [selectedRoomId, setSelectedRoomId] = useState(d0.selectedRoomId || allRooms[0]?.id || '');
    const [checkInDate, setCheckInDate]         = useState(d0.checkInDate || today);
    const [days, setDays]                       = useState(d0.days || 1);
    const [commonPrice, setCommonPrice]         = useState(d0.commonPrice || ''); // единая цена для всех
    const [source, setSource]                   = useState(d0.source || DEFAULT_SOURCE); // откуда гости — один на всю группу
    const srcOptions = useMemo(() => sourceOptions(getConfig().guestSources, lang), [lang]);
    const [guestList, setGuestList]             = useState(() => (Array.isArray(d0.guestList) && d0.guestList.length ? d0.guestList : [{ ...EMPTY_GUEST, id: Date.now() }]));
    const [submitting, setSubmitting]           = useState(false);

    const room = allRooms.find(r => r.id === selectedRoomId);
    // Тарифы с завтраком (второй хостел с 01.10): один тариф на группу, цена —
    // по стране каждого гостя. Единая цена, если задана, по-прежнему главнее.
    const [plan, setPlan] = useState(d0.plan || PLAN_ROOM);
    useDraftSave(draft, { selectedRoomId, checkInDate, days, commonPrice, source, plan,
        guestList: guestList.map(({ passportPhoto: _p, ...g }) => g) }, !submitting);
    const planDate = new Date((checkInDate || today) + 'T12:00:00');
    const plansOn = !!(room && planConfig(room.hostelId, planDate, getConfig()));

    // ESC to close
    useEffect(() => {
        const handler = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [onClose]);

    const freeBeds = useMemo(() => {
        if (!room) return [];
        const now = new Date();
        const occupied = new Set(
            guests
                .filter(g => g.roomId === selectedRoomId && g.status === 'active')
                .filter(g => !g.checkOutDate || now < new Date(g.checkOutDate))
                .map(g => String(g.bedId))
        );
        // Also count beds already staged in guestList
        const staged = new Set(guestList.filter(g => g.bedId).map(g => String(g.bedId)));
        return Array.from({ length: room.capacity || 0 }, (_, i) => {
            const id = String(i + 1);
            return { id, occupied: occupied.has(id), staged: staged.has(id) };
        });
    }, [room, guests, selectedRoomId, guestList]);

    const addGuest = () => {
        if (guestList.length >= (room?.capacity || 1)) {
            notify?.( t('noFreeBeds'), 'error');
            return;
        }
        setGuestList(prev => [...prev, { ...EMPTY_GUEST, id: Date.now() }]);
    };

    const removeGuest = (id) => {
        setGuestList(prev => prev.filter(g => g.id !== id));
    };

    const updateGuest = (id, field, value) => {
        setGuestList(prev => prev.map(g => {
            if (g.id !== id) return g;
            const processed = (field === 'fullName' || field === 'passport') ? value.toUpperCase() : value;
            // When bed changes, auto-fill price
            if (field === 'bedId') {
                return { ...g, bedId: value };
            }
            return { ...g, [field]: processed };
        }));
    };

    // если задана единая цена – используем её, иначе ценовой тариф
    const priceForGuest = (g) => {
        const m = parseInt(commonPrice);
        if (m > 0) return m;
        const pp = plansOn ? planPrice(room.hostelId, plan, g.country, planDate, getConfig()) : null;
        return pp != null ? pp : getRoomPrice(room, g.bedId);
    };
    const totalForGuest = (g) => priceForGuest(g) * (parseInt(days) || 1);
    const paidForGuest  = (g) => (parseInt(g.paidCash) || 0) + (parseInt(g.paidCard) || 0) + (parseInt(g.paidQR) || 0) + (parseInt(g.paidTransfer) || 0);

    const applyMagnet = (guestId, field) => {
        const g = guestList.find(x => x.id === guestId);
        if (!g) return;
        const total  = totalForGuest(g);
        const others = (field !== 'paidCash'     ? (parseInt(g.paidCash)     || 0) : 0)
                     + (field !== 'paidCard'     ? (parseInt(g.paidCard)     || 0) : 0)
                     + (field !== 'paidQR'       ? (parseInt(g.paidQR)       || 0) : 0)
                     + (field !== 'paidTransfer' ? (parseInt(g.paidTransfer) || 0) : 0);
        updateGuest(guestId, field, String(Math.max(0, total - others)));
    };

    const handleSubmit = async () => {
        const invalid = guestList.find(g => !g.fullName.trim() || !g.bedId);
        if (invalid) {
            notify?.(t('fillNameAndBed'), 'error');
            return;
        }
        // Check duplicate beds
        const beds = guestList.map(g => g.bedId);
        if (new Set(beds).size !== beds.length) {
            notify?.( t('duplicateBeds'), 'error');
            return;
        }
        setSubmitting(true);
        // Запись началась — черновик стираем: перезагрузка посреди записи не повторит уже заселённых
        draft.drop();
        try {
            const nowTs = new Date();
            for (const g of guestList) {
                const checkIn = new Date(checkInDate);
                checkIn.setHours(checkInHour, 0, 0, 0);
                const checkOut = new Date(checkIn);
                checkOut.setDate(checkOut.getDate() + (parseInt(days) || 1));
                checkOut.setHours(checkOutHour, 0, 0, 0);
                // Ранний заезд: фиксируем фактическое время прихода, если расчётный час
                // заезда сегодня ещё не наступил (иначе кровать ошибочно «свободна» до 14:00).
                if (checkIn > nowTs && checkIn.toDateString() === nowTs.toDateString()) {
                    checkIn.setTime(nowTs.getTime());
                }
                const price  = priceForGuest(g);
                const total  = price * (parseInt(days) || 1);
                const paid   = paidForGuest(g);
                await onSubmitOne({
                    roomId:     room.id,
                    roomNumber: room.number,
                    bedId:      g.bedId,
                    fullName:   g.fullName,
                    passport:   g.passport,
                    country:    g.country,
                    source,
                    phone:      '',
                    birthDate:  '',
                    passportIssueDate: '',
                    checkInDate:  checkIn.toISOString(),
                    checkOutDate: checkOut.toISOString(),
                    days,
                    pricePerNight: price,
                    totalPrice: total,
                    plan: plansOn ? plan : null,
                    amountPaid: paid,
                    paidCash:     parseInt(g.paidCash)     || 0,
                    paidCard:     parseInt(g.paidCard)     || 0,
                    paidQR:       parseInt(g.paidQR)       || 0,
                    paidTransfer: parseInt(g.paidTransfer) || 0,
                    status: 'active',
                });
            }
            notify?.(t('gciCheckedInN').replace('{n}', guestList.length), 'success');
            onClose();
        } catch (e) {
            notify?.(t('error') + ': ' + e.message, 'error');
        } finally {
            setSubmitting(false);
        }
    };

    const canSubmit = !submitting && guestList.every(g => g.fullName.trim() && g.bedId);
    const grandTotal = guestList.reduce((s, g) => s + totalForGuest(g), 0);

    return (
        <>
        <div className="gm-scrim fixed inset-0 z-[200] flex items-center justify-center p-4">
            <div className="gm-card w-full max-w-3xl flex flex-col" style={{ borderRadius: 26, maxHeight: '95vh', overflow: 'hidden' }}>
                {/* Шапка — светлая, «Мята» */}
                <div className="gm-head">
                    <div className="gm-icon"><Users size={20}/></div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="gm-title">{t('checkinGroupTitle')}</div>
                        <div className="gm-sub gm-num">
                            {guestList.length} {t('gciGuests')} {grandTotal > 0 ? '· ' + grandTotal.toLocaleString() + ' ' + t('sum') : ''}
                        </div>
                    </div>
                    <DraftResetButton draft={draft} label={t('draftClear')} className="gm-chip"/>
                    <button onClick={onClose} className="gm-x" aria-label={t('close')}>
                        <X size={16}/>
                    </button>
                </div>

                {/* Common settings */}
                <div className="gm-pane mx-5 px-5 pt-4 pb-4 shrink-0" style={{ borderRadius: 20 }}>
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                        <div>
                            <label className="gm-label mb-1.5">{t('room')}</label>
                            <select className={inputClass} value={selectedRoomId} onChange={e => setSelectedRoomId(e.target.value)}>
                                {allRooms.map(r => <option key={r.id} value={r.id}>№{r.number} — {r.capacity} {t('gciSeats')}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="gm-label mb-1.5">{t('checkIn')}</label>
                            <input type="date" className={inputClass} value={checkInDate} onChange={e => setCheckInDate(e.target.value)}/>
                        </div>
                        <div>
                            <label className="gm-label mb-1.5">{t('days')}</label>
                            <div className="flex items-center gap-1">
                                <button onClick={() => setDays(d => Math.max(1, d - 1))} className="gm-btn-ghost shrink-0" style={{ width: 34, height: 38, padding: 0, borderRadius: 11 }}>−</button>
                                <input type="number" className={`${inputClass} text-center`} value={days} onChange={e => setDays(Math.max(1, parseInt(e.target.value) || 1))}/>
                                <button onClick={() => setDays(d => d + 1)} className="gm-btn-ghost shrink-0" style={{ width: 34, height: 38, padding: 0, borderRadius: 11 }}>+</button>
                            </div>
                        </div>
                        {plansOn && (
                            <div>
                                <label className="gm-label mb-1.5">{t('tariff')}</label>
                                <div className="flex gap-1">
                                    {[PLAN_ROOM, PLAN_FULL].map(pl => (
                                        <button key={pl} type="button" onClick={() => setPlan(pl)}
                                            className={`flex-1 h-9 rounded-lg text-xs font-bold ${plan === pl ? 'gm-btn no-arr' : 'gm-btn-ghost'}`} style={{ padding: 0, borderRadius: 11 }}>
                                            {pl === PLAN_FULL ? '☕ ' + t('planFull') : t('planRoom')}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                        <div>
                            <label className="gm-label mb-1.5">{t('pricePerNightAll')}</label>
                            <div className="relative">
                                <input type="text" inputMode="numeric" className={`${inputClass} pr-12`}
                                    placeholder={room ? String(parseInt(room.price) || 0) : '0'}
                                    value={fmtSum(commonPrice)}
                                    onChange={e => setCommonPrice(parseSum(e.target.value))}/>
                                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">{t('sum')}</span>
                            </div>
                        </div>
                        <div>
                            <label className="gm-label mb-1.5">{t('guestSource')}</label>
                            <select className={inputClass} value={source} onChange={e => setSource(e.target.value)}>
                                {srcOptions.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                            </select>
                        </div>
                    </div>
                    {/* Free beds map */}
                    {room && (
                        <div className="mt-3 flex items-center gap-2 flex-wrap">
                            <span className="gm-label">{t('bedsLabel')}</span>
                            {freeBeds.map(b => (
                                <span key={b.id} className={`px-2 py-1 rounded-lg text-[11px] font-bold border ${
                                    b.occupied ? 'bg-rose-100 text-rose-500 border-rose-200' :
                                    b.staged   ? 'bg-teal-100 text-teal-700 border-teal-200' :
                                    'bg-emerald-50 text-emerald-700 border-emerald-200'
                                }`}>
                                    {b.id} {b.occupied ? '🔒' : b.staged ? '✎' : '✓'}
                                </span>
                            ))}
                        </div>
                    )}
                </div>

                {/* Guest list */}
                <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
                    {guestList.map((g, idx) => {
                        const price  = priceForGuest(g);
                        const total  = price * (parseInt(days) || 1);
                        const paid   = paidForGuest(g);
                        const debt   = Math.max(0, total - paid);
                        const hostelId = currentUser?.hostelId;
                        const canPay = currentUser?.role !== 'admin'
                            && !(hostelId === 'hostel1' && currentUser?.permissions?.canPayInHostel1 === false)
                            && !(hostelId === 'hostel2' && currentUser?.permissions?.canPayInHostel2 === false);
                        return (
                            <div key={g.id} className="gm-pane overflow-hidden" style={{ borderRadius: 18 }}>
                                <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid var(--gm-divider)' }}>
                                    <div className="flex items-center gap-2">
                                        <div className="w-6 h-6 rounded-full flex items-center justify-center text-white text-xs font-black" style={{ background: 'var(--gm-btn)' }}>{idx + 1}</div>
                                        <span className="text-sm font-bold" style={{ color: 'var(--gm-ink)' }}>{g.fullName || `${t('guestNum')} ${idx + 1}`}</span>
                                        {g.bedId && <span className="text-xs px-2 py-0.5 rounded-full font-bold" style={{ background: 'var(--gm-mint)', color: 'var(--gm-green-ink)' }}>{t('bed2')} {g.bedId}</span>}
                                        {total > 0 && <span className="text-xs font-semibold" style={{ color: 'var(--gm-muted)' }}>{total.toLocaleString()} {t('sum')}</span>}
                                        {debt > 0 && <span className="text-xs text-rose-600 font-bold">{t('debt')}: {debt.toLocaleString()}</span>}
                                    </div>
                                    {guestList.length > 1 && (
                                        <button onClick={() => removeGuest(g.id)} className="text-slate-300 hover:text-rose-500 transition-colors"><Trash2 size={15}/></button>
                                    )}
                                </div>
                                <div className="p-4 grid grid-cols-2 md:grid-cols-4 gap-3">
                                    {/* Место */}
                                    <div>
                                        <label className="gm-label mb-1">{t('bed2')} *</label>
                                        <select className={inputClass} value={g.bedId}
                                            onChange={e => updateGuest(g.id, 'bedId', e.target.value)}>
                                            <option value="">{t('selectOption')}</option>
                                            {freeBeds.filter(b => !b.occupied && (!b.staged || b.id === g.bedId)).map(b => (
                                                <option key={b.id} value={b.id}>{t('bed2')} {b.id}</option>
                                            ))}
                                        </select>
                                    </div>
                                    {/* ФИО */}
                                    <div className="md:col-span-2">
                                        <label className="gm-label mb-1">{t('guestName')} *</label>
                                        <input className={inputClass} placeholder={t('placeholderFullName')} value={g.fullName}
                                            onChange={e => updateGuest(g.id, 'fullName', e.target.value)}/>
                                    </div>
                                    {/* Страна */}
                                    <div>
                                        <label className="gm-label mb-1">{t('country')}</label>
                                        <input className={inputClass} placeholder={t('gciCountryPh')} value={g.country}
                                            onChange={e => updateGuest(g.id, 'country', e.target.value)}/>
                                    </div>
                                    {/* Паспорт */}
                                    <div>
                                        <label className="gm-label mb-1">{t('passport')}</label>
                                        <input className={inputClass} placeholder="AB1234567" value={g.passport}
                                            onChange={e => updateGuest(g.id, 'passport', e.target.value)}/>
                                    </div>
                                    {/* Оплата */}
                                    {canPay && (
                                        <>
                                            {[['paidCash', DollarSign, t('cashShort')], ['paidCard', CreditCard, t('cardShort')], ['paidQR', QrCode, 'QR'], ['paidTransfer', ArrowRightLeft, t('transferShort')]].map(([field, Icon, lbl]) => (
                                                <div key={field}>
                                                    <label className="gm-label mb-1">{lbl}</label>
                                                    <div className="relative">
                                                        <Icon size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"/>
                                                        <input type="text" inputMode="numeric" className={`${inputClass} pl-7 pr-7`} value={fmtSum(g[field])}
                                                            onChange={e => updateGuest(g.id, field, parseSum(e.target.value))}/>
                                                        <button onClick={() => applyMagnet(g.id, field)}
                                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-teal-400 hover:text-teal-600">
                                                            <Magnet size={12}/>
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* Footer */}
                <div className="gm-foot items-center justify-between" style={{ padding: '14px 22px 18px' }}>
                    <button onClick={addGuest} disabled={guestList.length >= (room?.capacity || 1)}
                        className="gm-btn-ghost disabled:opacity-40" style={{ padding: '11px 16px', borderStyle: 'dashed', borderColor: 'var(--gm-mint-border)', color: 'var(--gm-green-ink)' }}>
                        <Plus size={16}/>
                        {t('addGuest')}
                    </button>
                    <div className="flex items-center gap-3">{grandTotal > 0 && (
                            <span className="text-sm font-bold hidden md:block gm-num" style={{ color: 'var(--gm-ink-2)' }}>{t('total')}: {grandTotal.toLocaleString()} {t('sum')}</span>
                        )}<button onClick={onClose} className="gm-btn-ghost" style={{ padding: '11px 16px' }}>
                            {t('cancel')}
                        </button>
                        <button onClick={handleSubmit} disabled={!canSubmit}
                            className="gm-btn" style={{ padding: '11px 22px' }}>
                            <Users size={16}/>
                            {submitting ? t('checkingIn') : `${t('checkin')} ${guestList.length} ${t('gciGuests')}`}
                        </button>
                    </div>
                </div>
            </div>
        </div>
        </>
    );
};

export default GroupCheckInModal;
