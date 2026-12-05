import React, { useState, useMemo, useEffect, useRef } from 'react';
import { X, Home, Users, Banknote, CreditCard, QrCode, Coffee, Sparkles, Brush, ArrowRightLeft, Magnet, Hourglass, Check } from 'lucide-react';
import PassportScanButton from '../UI/PassportScanButton';
import { imageFromPaste } from '../../utils/passportAi';
import TRANSLATIONS from '../../constants/translations';
import { COUNTRIES } from '../../constants/countries';
import DatePicker from '../UI/DatePicker';
import { fmtSum, parseSum } from '../../utils/helpers';
import { useFormDraft, useDraftSave, DraftResetButton } from '../../hooks/useFormDraft';
import { housePhoto } from '../Chalet/chaletPhotos';
import '../Chalet/chalet.css';
import { housePrices, houseTotal, houseConflict, addDays, stayIso, tashkentDay, extrasQuote, CHALET_DEFAULTS, bookingState } from '../../utils/chalet';

/**
 * Заселение / бронь дома шале (hostel3, владелец 05.12.2026).
 * Выбирают, сколько человек (до maxGuests), и заполняют паспорт каждого.
 * Счёт один на дом и на людей не делится — цена и оплата у главного гостя.
 */
const EMPTY = { fullName: '', passport: '', birthDate: '', country: 'Узбекистан', phone: '' };
const money = (n) => (Number(n) || 0).toLocaleString('ru-RU');

const ChaletCheckInModal = ({ room: initialRoom, rooms = [], guests = [], booking = null, hostelConfig, onClose, onSubmit, onConfirm, onMove, onReject, notify, lang = 'ru', checkInHour = 15, checkOutHour = 12 }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || TRANSLATIONS.ru[k] || k;
    const today = tashkentDay(new Date().toISOString());
    // Черновик: окно переживает перезагрузку программы (DraftScope в App)
    const draft = useFormDraft();
    const d0 = draft.initial || {};

    const [roomId, setRoomId] = useState(d0.roomId || initialRoom?.id || booking?.roomId || rooms[0]?.id || '');
    const room = rooms.find(r => r.id === roomId) || initialRoom || null;
    const prices = useMemo(() => housePrices(room, hostelConfig), [room, hostelConfig]);

    const bookedIn = booking ? tashkentDay(booking.checkInDate) : '';
    const initialIn = bookedIn && bookedIn > today ? bookedIn : today;
    const [checkIn, setCheckIn] = useState(d0.checkIn || initialIn);
    const [nights, setNights] = useState(Math.max(1, parseInt(d0.nights) || parseInt(booking?.days) || 1));
    const [count, setCount] = useState(Math.min(prices.maxGuests, Math.max(1, parseInt(d0.count) || parseInt(booking?.guestsCount) || 1)));
    // Из брони: главный (что известно) и остальные гости, записанные при брони (bookingPeople)
    const fromBooking = () => [
        { ...EMPTY, fullName: booking?.fullName || '', phone: booking?.phone || '', passport: booking?.passport || '', birthDate: booking?.birthDate || '', country: booking?.country || EMPTY.country },
        ...(Array.isArray(booking?.bookingPeople) ? booking.bookingPeople.map(p => ({ ...EMPTY, ...p })) : []),
    ];
    const [people, setPeople] = useState(() => (Array.isArray(d0.people) && d0.people.length ? d0.people.map(p => ({ ...EMPTY, ...p })) : fromBooking()));
    const calc = useMemo(() => houseTotal(prices, checkIn, nights), [prices, checkIn, nights]);
    // Допуслуги: завтрак (за гостя за ночь), купель, трансфер, поздний выезд — из настроек шале
    const extrasCfg = useMemo(() => ({ ...CHALET_DEFAULTS.extras, ...(hostelConfig?.hostel3?.extras || {}) }), [hostelConfig]);
    const [extras, setExtras] = useState(() => (Array.isArray(d0.extras) ? d0.extras : Array.isArray(booking?.extras) ? booking.extras : []));
    const xq = useMemo(() => extrasQuote(extrasCfg, extras, count, nights), [extrasCfg, extras, count, nights]);
    const toggleExtra = (id) => setExtras(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id]));
    // Бронь с сайта приходит со своей суммой (допуслуги, скидки) — берём её
    const [total, setTotal] = useState(d0.total !== undefined ? String(d0.total) : booking?.totalPrice ? String(booking.totalPrice) : '');
    const [totalTouched, setTotalTouched] = useState(d0.totalTouched !== undefined ? !!d0.totalTouched : !!booking?.totalPrice);
    useEffect(() => { if (!totalTouched) setTotal(String(calc.total + xq.total)); }, [calc.total, xq.total, totalTouched]);
    // Сумма правлена вручную или пришла с бронью — допуслуги меняют её на разницу
    const prevX = useRef(xq.total);
    useEffect(() => {
        const d = xq.total - prevX.current;
        prevX.current = xq.total;
        if (d && totalTouched) setTotal(v => String(Math.max(0, (parseInt(v) || 0) + d)));
    }, [xq.total]); // eslint-disable-line react-hooks/exhaustive-deps
    const scanRefs = useRef([]);
    const [pay, setPay] = useState(() => ({ cash: '', card: '', qr: '', transfer: '', ...(d0.pay || {}) }));
    const [comment, setComment] = useState(d0.comment !== undefined ? d0.comment : (booking?.comment || ''));
    const [tried, setTried] = useState(false);
    const [busy, setBusy] = useState(false);
    // Кассир жмёт кнопку два-три раза подряд: состояние busy ещё не успело обновиться, ref — успел
    const busyRef = useRef(false);
    useDraftSave(draft, { roomId, checkIn, nights, count, people, extras, total, totalTouched, pay, comment }, !busy);

    useEffect(() => {
        setPeople(p => Array.from({ length: count }, (_, i) => p[i] || { ...EMPTY }));
    }, [count]);
    useEffect(() => { if (count > prices.maxGuests) setCount(prices.maxGuests); }, [prices.maxGuests]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        const h = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', h);
        return () => window.removeEventListener('keydown', h);
    }, [onClose]);

    const deposit = booking && !booking.depositMoved
        ? (Number(booking.paidCash) || 0) + (Number(booking.paidCard) || 0) + (Number(booking.paidQR) || 0) + (Number(booking.paidTransfer) || 0) : 0;
    const payNow = ['cash', 'card', 'qr', 'transfer'].reduce((s, k) => s + (parseInt(parseSum(pay[k])) || 0), 0);
    const totalNum = parseInt(parseSum(total)) || 0;
    const left = Math.max(0, totalNum - deposit - payNow);
    // Магнит: весь остаток (сумма − внесено по брони − другие поля) — в это поле (как в обычном заселении)
    const magnet = (k) => {
        const others = ['cash', 'card', 'qr', 'transfer'].filter(x => x !== k).reduce((sum, x) => sum + (parseInt(parseSum(pay[x])) || 0), 0);
        const rest = Math.max(0, totalNum - deposit - others);
        setPay(p => ({ ...p, [k]: rest > 0 ? String(rest) : '' }));
    };
    const conflict = room ? houseConflict(guests, room.id, checkIn, nights, [booking?.id]) : null;

    // Бронь с сайта: ждёт оплаты (5 ч) / время вышло / подтверждена
    const bState = booking ? bookingState(booking) : null;
    const prepayPlan = Number(booking?.prepayPlanned) || 0;
    // Перенос брони: дом или даты отличаются от брони
    const moved = !!booking && (roomId !== booking.roomId || checkIn !== initialIn || nights !== Math.max(1, parseInt(booking.days) || 1));
    const ask = booking?.status === 'booking' ? booking.rescheduleRequest : null;
    const dm = (s) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)}` : '—');
    const applyAsk = () => {
        if (!ask) return;
        if (ask.chaletId && rooms.some(r => r.id === ask.chaletId)) setRoomId(ask.chaletId);
        setCheckIn(ask.checkIn);
        setNights(Math.max(1, Math.round((Date.parse(ask.checkOut) - Date.parse(ask.checkIn)) / 864e5)));
    };
    const hhmm = (iso) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' });
    const [rejectAsk, setRejectAsk] = useState(false);
    const setPerson = (i, k, v) => setPeople(p => p.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
    const personOk = (p) => p.fullName.trim() && p.passport.trim() && p.birthDate;

    const submit = async (status) => {
        if (busyRef.current) return;
        setTried(true);
        if (!room) { notify?.(t('chlNoHouse'), 'error'); return; }
        if (conflict) { notify?.(t('chlBusy').replace('{name}', conflict.fullName || '—'), 'error'); return; }
        if (!String(people[0]?.phone || '').replace(/\D/g, '')) { notify?.(t('chlNeedPhone'), 'error'); return; }
        // Бронь — гостей ещё нет: достаточно главного (имя и телефон). Заселение — паспорт у каждого.
        if (status === 'active' && !people.every(personOk)) { notify?.(t('chlNeedPeople'), 'error'); return; }
        if (status !== 'active' && status !== 'move' && !people[0].fullName.trim()) { notify?.(t('chlNeedPeople'), 'error'); return; }
        if (status === 'confirm' && payNow <= 0) { notify?.(t('chlNeedPrepay'), 'error'); return; }
        if (status === 'move' && (payNow > 0)) { notify?.(t('chlMoveNoPay'), 'error'); return; }
        busyRef.current = true;
        setBusy(true);
        draft.drop();
        const nowIso = new Date().toISOString();
        const inIso = status === 'active' && checkIn === today ? nowIso : stayIso(checkIn, checkInHour);
        const ok = await (status === 'confirm' ? onConfirm : status === 'move' ? onMove : onSubmit)({
            room, people: status === 'booking' || status === 'move' ? people.filter((p, i) => i === 0 || p.fullName.trim()) : people,
            status, checkInDate: inIso, checkOutDate: stayIso(addDays(checkIn, nights), checkOutHour),
            days: nights, totalPrice: totalNum,
            paidCash: parseSum(pay.cash), paidCard: parseSum(pay.card), paidQR: parseSum(pay.qr), paidTransfer: parseSum(pay.transfer),
            comment, bookingId: booking?.id || null, booking,
            guestsCount: count, extras, priceLines: [
                ...(calc.weekday ? [{ label: `${room.number}: ${calc.weekday} ноч. × ${money(prices.price)}`, amount: calc.weekday * prices.price }] : []),
                ...(calc.weekend ? [{ label: `${room.number}: ${calc.weekend} вых. ноч. × ${money(prices.weekendPrice)}`, amount: calc.weekend * prices.weekendPrice }] : []),
                ...(calc.discount ? [{ label: 'Скидка от 5 ночей 10%', amount: -calc.discount }] : []),
                ...xq.lines.map(({ label, amount }) => ({ label, amount })),
            ],
        });
        busyRef.current = false;
        setBusy(false);
        if (ok !== false) onClose();
    };

    const lbl = 'chl-label';
    const inp = 'chl-input';
    const bad = (cond) => (tried && cond ? ' is-bad' : '');

    return (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-3" style={{ background: 'rgba(20,14,6,0.55)', backdropFilter: 'blur(3px)' }}
            onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
            <div className="chl chl-modal w-full max-w-3xl max-h-[94vh] flex flex-col overflow-hidden">
                <div className="chl-head flex items-center justify-between px-5 py-5" style={{ backgroundImage: `linear-gradient(90deg, rgba(20,32,36,.9) 0%, rgba(20,32,36,.6) 100%), url(${housePhoto(room)})`, backgroundSize: 'cover', backgroundPosition: 'center 45%' }}>
                    <div className="flex items-baseline gap-3">
                        <h2 className="chl-serif text-[24px] leading-none">{t('chlTitle')}{room?.number ? <span className="opacity-70"> · {room.number}</span> : null}</h2>
                        {booking?.bookingCode && <span className="text-xs font-bold opacity-75">{t(booking.source === 'shalebot' ? 'chlFromBot' : 'chlFromSite').replace('{code}', booking.bookingCode)}</span>}
                        {bState === 'hold' && <span className="chl-chip chl-chip-warn"><Hourglass size={11}/>{t('chlHoldUntil').replace('{t}', hhmm(booking.holdUntil))}</span>}
                        {bState === 'expired' && <span className="chl-chip chl-chip-debt">{t('chlHoldExpired')}</span>}
                        {bState === 'confirmed' && <span className="chl-chip chl-chip-free"><Check size={11}/>{t('chlConfirmedPill')}</span>}
                        {booking?.cancelRequestedAt && booking.status === 'booking' && <span title={t('chlCancelAskHint')} className="chl-chip chl-chip-debt">{t('chlCancelAsk')}</span>}
                    </div>
                    <div className="flex items-center gap-2">
                        <DraftResetButton draft={draft} label={t('draftClear')} className="chl-btn chl-btn-sm chl-btn-onhead"/>
                        <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15" aria-label={t('chlCancel')}><X size={18}/></button>
                    </div>
                </div>

                <div className="overflow-y-auto px-5 py-4 space-y-4">
                    {/* Гость просит перенос (ближе 7 дней до заезда — сам не может) */}
                    {ask?.checkIn && (
                        <div className="chl-note chl-note-berry flex flex-wrap items-center gap-2">
                            <span>{t('chlMoveAsk').replace('{d}', `${dm(ask.checkIn)} → ${dm(ask.checkOut)}`).replace('{h}', rooms.find(r => r.id === ask.chaletId)?.number || booking.roomNumber || '')}</span>
                            <button type="button" onClick={applyAsk} className="ml-auto chl-btn chl-btn-ghost chl-btn-sm">{t('chlMoveApply')}</button>
                        </div>
                    )}
                    {/* Предоплата по брони: внесена / частично / нет — видно сразу, до заселения */}
                    {booking && prepayPlan > 0 && (
                        <div className={`chl-note ${deposit >= prepayPlan ? 'chl-note-pine' : 'chl-note-amber'}`}>
                            {deposit >= prepayPlan ? t('chlPrepayOk').replace('{s}', fmtSum(deposit))
                                : deposit > 0 ? t('chlPrepayPart').replace('{s}', fmtSum(deposit)).replace('{p}', fmtSum(prepayPlan))
                                : t('chlPrepayNone').replace('{p}', fmtSum(prepayPlan))}
                        </div>
                    )}
                    {/* Дом и даты */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <label className="space-y-1 col-span-2 md:col-span-1">
                            <span className={lbl}>{t('chlHouse')}</span>
                            <select className={inp} value={roomId} onChange={e => setRoomId(e.target.value)}>
                                {rooms.map(r => <option key={r.id} value={r.id}>{r.number}</option>)}
                            </select>
                        </label>
                        <label className="space-y-1">
                            <span className={lbl}>{t('chlCheckIn')}</span>
                            <DatePicker className={inp} lang={lang} value={checkIn} onChange={v => v && setCheckIn(v)}/>
                        </label>
                        <label className="space-y-1">
                            <span className={lbl}>{t('chlNights')}</span>
                            <input type="number" min={1} max={60} className={inp} value={nights}
                                onChange={e => setNights(Math.max(1, Math.min(60, parseInt(e.target.value) || 1)))}/>
                        </label>
                        <div className="space-y-1">
                            <span className={lbl}>{t('chlCheckOut')}</span>
                            <div className="px-3 py-2 text-sm font-bold chl-num">
                                {addDays(checkIn, nights).split('-').reverse().join('.')} · {String(checkOutHour).padStart(2, '0')}:00
                            </div>
                        </div>
                    </div>
                    {room?.cleanStatus === 'dirty' && checkIn === today && (
                        <div className="chl-note chl-note-amber flex items-center gap-2">
                            <Brush size={15} className="shrink-0"/>{t('chlDirtyWarn')}
                        </div>
                    )}
                    {conflict && (
                        <div className="chl-note chl-note-berry">
                            {t('chlBusy').replace('{name}', conflict.fullName || '—')}
                        </div>
                    )}

                    {/* Сколько человек */}
                    <div className="flex items-center gap-3 flex-wrap">
                        <span className={lbl + ' flex items-center gap-1.5'}><Users size={13}/>{t('chlPeople')}</span>
                        <div className="flex gap-1.5">
                            {Array.from({ length: prices.maxGuests }, (_, i) => i + 1).map(n => (
                                <button key={n} type="button" onClick={() => setCount(n)}
                                    className={`chl-seg ${n === count ? 'is-on' : ''}`}>
                                    {n}
                                </button>
                            ))}
                        </div>
                        <span className="text-xs chl-muted">{t('chlUpTo').replace('{n}', prices.maxGuests)}</span>
                    </div>

                    {/* Паспорт каждого */}
                    <div className="space-y-2">
                        {people.map((p, i) => (
                            <div key={i} className="chl-card chl-person p-3 space-y-2"
                                onPaste={e => { const f = imageFromPaste(e); if (f) { e.preventDefault(); scanRefs.current[i]?.current?.(f); } }}>
                                <div className="flex items-center gap-2">
                                    <span className="text-sm font-bold">{t('chlPerson').replace('{n}', i + 1)}</span>
                                    {i === 0 && <span className="chl-chip chl-chip-busy">{t('chlMain')}</span>}
                                    <PassportScanButton className="ml-auto" notify={notify} label={t('chlScan')}
                                        scanRef={(scanRefs.current[i] ||= { current: null })}
                                        onResult={(f) => setPeople(p => p.map((x, j) => (j === i ? { ...x, ...f, fullName: (f.fullName || x.fullName).toUpperCase() } : x)))}/>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                                    <input className={inp + ' md:col-span-4' + bad(!p.fullName.trim())} placeholder={t('chlName')} value={p.fullName}
                                        onChange={e => setPerson(i, 'fullName', e.target.value.toUpperCase())}/>
                                    <input className={inp + ' md:col-span-2' + bad(!p.passport.trim())} placeholder={t('chlPassport')} value={p.passport}
                                        onChange={e => setPerson(i, 'passport', e.target.value.toUpperCase())}/>
                                    <div className={'md:col-span-2 rounded-xl' + bad(!p.birthDate)}>
                                        <DatePicker className={inp} lang={lang} placeholder={t('chlBirth')} value={p.birthDate} onChange={v => setPerson(i, 'birthDate', v)}/>
                                    </div>
                                    <select className={inp + ' md:col-span-2'} value={p.country} onChange={e => setPerson(i, 'country', e.target.value)}>
                                        {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
                                    </select>
                                    {i === 0 && (
                                        <input className={inp + ' md:col-span-2' + bad(!String(p.phone).replace(/\D/g, ''))} placeholder={t('chlPhone') + ' +998...'} value={p.phone}
                                            onChange={e => setPerson(i, 'phone', e.target.value)}/>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Допуслуги */}
                    <div className="space-y-2">
                        <span className={lbl + ' flex items-center gap-1.5'}><Sparkles size={13}/>{t('chlExtras')}</span>
                        <div className="flex flex-wrap gap-2">
                            {Object.entries(extrasCfg).map(([id, x]) => {
                                const on = extras.includes(id);
                                const line = xq.lines.find(l => l.id === id);
                                return (
                                    <button key={id} type="button" onClick={() => toggleExtra(id)}
                                        className={`chl-extra ${on ? 'is-on' : ''}`}>
                                        <input type="checkbox" readOnly checked={on} className="pointer-events-none"/>
                                        {id === 'bf' && <Coffee size={14}/>}
                                        <span>{x.name}</span>
                                        <span className="text-xs font-semibold chl-muted chl-num">
                                            {on && line ? money(line.amount) : x.per === 'guestNight' ? `${money(x.price)} ${t('chlPerGuestNight')}` : money(x.price)}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                        {extras.includes('bf') && <div className="text-xs chl-muted">{t('chlBfHint').replace('{n}', count).replace('{m}', nights)}</div>}
                    </div>

                    {/* Сумма и оплата */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="chl-card chl-sum-card p-4 space-y-1">
                            <span className={lbl}>{t('chlTotal')}</span>
                            <div className="flex items-center gap-2">
                                <input className={inp + ' text-lg font-bold tabular-nums'} value={fmtSum(total)}
                                    onChange={e => { setTotalTouched(true); setTotal(parseSum(e.target.value)); }}/>
                                <span className="text-sm font-bold chl-muted">{t('chlSum')}</span>
                            </div>
                            <div className="text-xs chl-muted chl-num">
                                {t('chlTotalHint').replace('{wd}', calc.weekday).replace('{p}', money(prices.price)).replace('{we}', calc.weekend).replace('{wp}', money(prices.weekendPrice))}
                                {calc.discount > 0 && <> · {t('chlDiscount').replace('{d}', money(calc.discount))}</>}
                                {xq.total > 0 && <> · {t('chlExtrasSum').replace('{s}', money(xq.total))}</>}
                            </div>
                            {deposit > 0 && <div className="text-xs font-bold chl-num" style={{ color: 'var(--chl-pine)' }}>{t('chlDeposit')}: {money(deposit)}</div>}
                        </div>
                        <div className="chl-card p-4 space-y-2">
                            <span className={lbl}>{t('chlPayNow')}</span>
                            {[['cash', Banknote, t('chlCash')], ['card', CreditCard, t('chlCard')], ['qr', QrCode, t('chlQr')], ['transfer', ArrowRightLeft, t('chlPayTransfer')]].map(([k, Icon, label]) => (
                                <div key={k} className="flex items-center gap-2">
                                    <Icon size={15} className="chl-muted shrink-0"/>
                                    <span className="text-xs font-bold chl-muted w-20">{label}</span>
                                    <input aria-label={label} className={inp + ' tabular-nums flex-1 min-w-0'} value={fmtSum(pay[k])} onChange={e => setPay(s => ({ ...s, [k]: parseSum(e.target.value) }))}/>
                                    <button type="button" onClick={() => magnet(k)} title={t('chlMagnet')} aria-label={t('chlMagnet')}
                                        className="chl-icon-btn shrink-0">
                                        <Magnet size={14}/>
                                    </button>
                                </div>
                            ))}
                            <div className="flex justify-between text-sm font-bold chl-num">
                                <span className="chl-muted">{t('chlLeft')}</span>
                                <span style={{ color: left > 0 ? 'var(--chl-berry)' : 'var(--chl-pine)' }}>{money(left)}</span>
                            </div>
                        </div>
                    </div>
                    <textarea className={inp} rows={2} placeholder={t('chlComment')} value={comment} onChange={e => setComment(e.target.value)}/>
                </div>

                <div className="flex flex-wrap justify-end gap-2 px-5 py-3 border-t" style={{ borderColor: 'var(--chl-line)' }}>
                    {booking && onReject && (
                        <button type="button" disabled={busy} onClick={() => (rejectAsk ? onReject(booking) : setRejectAsk(true))}
                            className={`mr-auto chl-btn ${rejectAsk ? 'chl-btn-berry' : 'chl-btn-danger'}`}>
                            {rejectAsk ? (deposit > 0 ? t('chlRejectPaid').replace('{s}', money(deposit)) : t('chlRejectSure')) : t('chlRejectBtn')}
                        </button>
                    )}
                    <button type="button" onClick={onClose} className="btn-cancel chl-btn chl-btn-ghost">{t('chlCancel')}</button>
                    {booking && onConfirm && bState !== 'confirmed' && (
                        <button type="button" disabled={busy} onClick={() => submit('confirm')} title={t('chlConfirmHint')}
                            className="chl-btn chl-btn-pine">{t('chlConfirmBtn')}</button>
                    )}
                    {booking && onMove && booking.status === 'booking' && moved && (
                        <button type="button" disabled={busy || !!conflict} onClick={() => submit('move')} title={t('chlMoveHint')}
                            className="chl-btn chl-btn-lake">{t('chlMoveBtn')}</button>
                    )}
                    {!booking && (
                        <button type="button" disabled={busy} onClick={() => submit('booking')}
                            className="chl-btn chl-btn-lake">{t('chlBookBtn')}</button>
                    )}
                    <button type="button" disabled={busy} onClick={() => submit('active')}
                        className="chl-btn chl-btn-main">{t('chlCheckinBtn')}</button>
                </div>
            </div>
        </div>
    );
};

export default ChaletCheckInModal;
