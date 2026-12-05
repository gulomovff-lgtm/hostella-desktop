import React, { useMemo, useState } from 'react';
import { BedDouble, CalendarPlus, LogIn, LogOut, Coffee, Sparkles, Hourglass, Phone, Users, Search, Clock, Waves, Car } from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { db, PUBLIC_DATA_PATH } from '../../firebase';
import TRANSLATIONS from '../../constants/translations';
import { tashkentDay, addDays, isWeekendNight, stayNights, occupies, holdExpired, breakfastsOn } from '../../utils/chalet';
import { housePhoto, LODGE_PHOTO } from './chaletPhotos';
import './chalet.css';

/**
 * «Номера» шале — доска домов в своём «лесном» стиле (владелец 05.12.2026: не как у хостелов).
 * Каждый дом: живое фото с сайта шале (уборка — приглушённое), статус стеклянной меткой,
 * гость, даты, оплата шкалой, допуслуги, полоса занятости на 14 дней, ближайшие брони и действия.
 * Сверху — что сегодня: заезды, выезды, занятость, завтраки, брони ждут оплаты.
 */
const money = (n) => (Number(n) || 0).toLocaleString('ru-RU');
const dm = (iso) => (iso ? new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '') : '—');
const hhmm = (iso) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' });

const HouseCard = ({ room, guests, today, t, onCheckIn, onOpenGuest, onOpenBooking, currentUser }) => {
    const living = guests.filter(g => g.roomId === room.id && g.status === 'active');
    const main = living.find(g => !g.chaletCompanion) || living[0] || null;
    const people = main ? living.filter(g => g.id === main.id || (main.chaletGroupId && g.chaletGroupId === main.chaletGroupId)) : [];
    const bookings = guests.filter(g => g.roomId === room.id && g.status === 'booking' && !g.chaletCompanion && !holdExpired(g))
        .sort((a, b) => String(a.checkInDate).localeCompare(String(b.checkInDate)));
    const dirty = room.cleanStatus === 'dirty';
    const arriving = !main && bookings.find(b => tashkentDay(b.checkInDate) <= today);
    const mode = main ? 'busy' : dirty ? 'dirty' : 'free';
    const paid = main ? Number(main.amountPaid) || 0 : 0;
    const due = main ? (Number(main.totalPrice) || 0) + (Number(main.servicesTotal) || 0) : 0;
    const debt = Math.max(0, due - paid);
    const outDay = main ? tashkentDay(main.checkOutDate) : '';
    const nightsLeft = main && outDay ? Math.max(0, Math.round((Date.parse(outDay) - Date.parse(today)) / 864e5)) : 0;
    const leavesToday = main && outDay && outDay <= today;
    const [cleaning, setCleaning] = useState(false);

    // Полоса 14 дней: кто держит каждую ночь
    const strip = useMemo(() => {
        const mine = guests.filter(g => g.roomId === room.id && !g.chaletCompanion && occupies(g));
        return Array.from({ length: 14 }, (_, i) => {
            const day = addDays(today, i);
            const who = mine.find(g => stayNights(g).includes(day));
            const cls = !who ? '' : who.status === 'active' ? 'is-live' : (who.holdUntil && !who.confirmedAt ? 'is-hold' : 'is-book');
            return { day, cls, who };
        });
    }, [guests, room.id, today]);

    const ex = Array.isArray(main?.extras) ? main.extras : [];
    const badges = [
        ex.includes('bf') && [Coffee, `${t('chlBfShort')} · ${parseInt(main.chaletBreakfast) || people.length}`],
        ex.includes('late') && [Clock, t('chlLate')],
        ex.includes('tub') && [Waves, t('chlTub')],
        ex.includes('tr') && [Car, t('chlTransfer')],
    ].filter(Boolean);

    const clean = async () => {
        setCleaning(true);
        try {
            await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', room.id), { cleanStatus: 'clean', cleanedAt: new Date().toISOString(), cleanedBy: currentUser?.login || '' });
        } finally { setCleaning(false); }
    };

    return (
        <article className="chl-card overflow-hidden flex flex-col">
            <div className={`chl-photo h-44 is-${mode}`}>
                <img src={housePhoto(room)} alt="" loading="lazy" decoding="async"/>
                <div className="chl-photo-in p-4 flex flex-col">
                    <div className="flex flex-wrap justify-end gap-1.5">
                        {main ? <span className="chl-chip chl-chip-glass"><i className="chl-dot" style={{ background: '#A9C96B' }}/>{t('chlBusyNow').replace('{n}', people.length)}</span>
                            : arriving ? <span className="chl-chip chl-chip-glass"><LogIn size={11}/>{t('chlArrivingToday')}</span>
                                : <span className="chl-chip chl-chip-glass"><i className="chl-dot" style={{ background: '#F2F6F5' }}/>{t('chlFree')}</span>}
                        {dirty && <span className="chl-chip chl-chip-glass"><Sparkles size={11}/>{t('chlDirty')}</span>}
                    </div>
                    <div className="mt-auto flex items-end justify-between gap-3">
                        <h3 className="chl-serif text-[26px] leading-none drop-shadow-sm">{room.number}</h3>
                        {main && <span className="text-[11px] font-semibold opacity-90 chl-num">{dm(main.checkInDate)} → {dm(main.checkOutDate)}</span>}
                    </div>
                </div>
            </div>

            <div className="p-4 flex-1 flex flex-col gap-3">
                {main ? (
                    <button type="button" onClick={() => onOpenGuest(main)} className="text-left group">
                        <div className="chl-title text-[16px] truncate group-hover:underline decoration-1 underline-offset-4">{people.map(p => p.fullName).join(', ')}</div>
                        <div className="chl-muted text-xs chl-num mt-0.5 flex flex-wrap gap-x-3">
                            <span>{dm(main.checkInDate)} → {dm(main.checkOutDate)}</span>
                            <span>{leavesToday ? t('chlLeavesToday') : t('chlNightsLeft').replace('{n}', nightsLeft)}</span>
                            {main.phone && <span className="inline-flex items-center gap-1"><Phone size={11}/>{main.phone}</span>}
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                            <div className="chl-bar flex-1"><i style={{ width: `${due ? Math.min(100, Math.round(paid * 100 / due)) : 100}%` }}/></div>
                            <span className="text-xs font-bold chl-num" style={{ color: debt ? 'var(--chl-berry)' : 'var(--chl-pine)' }}>
                                {debt ? t('chlDebt').replace('{d}', money(debt)) : t('chlPaidAll')}
                            </span>
                        </div>
                        {badges.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{badges.map(([BIcon, b]) => <span key={b} className="chl-chip chl-chip-plain"><BIcon size={11}/>{b}</span>)}</div>}
                    </button>
                ) : (
                    <div className="text-sm chl-muted">{arriving ? t('chlWaitGuest').replace('{name}', arriving.fullName || '') : t('chlFreeHint')}</div>
                )}

                <div>
                    <div className="flex justify-between chl-label mb-1"><span>{t('chlNext14')}</span><span className="chl-num">{dm(strip[0].day)} — {dm(strip[13].day)}</span></div>
                    <div className="chl-strip">
                        {strip.map(s => (
                            <button key={s.day} type="button" disabled={!s.who}
                                onClick={() => s.who && (s.who.status === 'active' ? onOpenGuest(s.who) : onOpenBooking(s.who))}
                                title={`${new Date(s.day).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' })}${s.who ? ' · ' + s.who.fullName : ''}`}
                                className={`chl-day ${s.cls} ${isWeekendNight(s.day) ? 'is-we' : ''} ${s.day === today ? 'is-today' : ''}`}/>
                        ))}
                    </div>
                </div>

                {bookings.length > 0 && (
                    <div className="flex flex-col gap-1">
                        {bookings.slice(0, 3).map(b => {
                            const hold = b.holdUntil && !b.confirmedAt;
                            return (
                                <button key={b.id} type="button" onClick={() => onOpenBooking(b)}
                                    className="flex items-center gap-2 text-left text-[13px] rounded-xl px-2.5 py-1.5 hover:brightness-95"
                                    style={{ background: hold ? 'var(--chl-warn-soft)' : 'var(--chl-lake-soft)' }}>
                                    {hold ? <Hourglass size={13} style={{ color: 'var(--chl-warn)' }}/> : <CalendarPlus size={13} style={{ color: 'var(--chl-lake)' }}/>}
                                    <span className="font-bold chl-num">{dm(b.checkInDate)}–{dm(b.checkOutDate)}</span>
                                    <span className="truncate flex-1">{b.fullName}</span>
                                    {hold && <span className="text-[11px] font-bold chl-num" style={{ color: 'var(--chl-warn)' }}>{t('chlHoldShort').replace('{t}', hhmm(b.holdUntil))}</span>}
                                    {b.source === 'shalebot' && <span className="text-[10px] font-bold chl-muted">бот</span>}
                                </button>
                            );
                        })}
                    </div>
                )}

                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                    {main
                        ? <button type="button" className="chl-btn chl-btn-pine flex-1" onClick={() => onOpenGuest(main)}><BedDouble size={15}/>{t('chlOpenHouse')}</button>
                        : arriving
                            ? <button type="button" className="chl-btn chl-btn-main flex-1" onClick={() => onOpenBooking(arriving)}><LogIn size={15}/>{t('chlMeetGuest')}</button>
                            : <button type="button" className="chl-btn chl-btn-main flex-1" onClick={() => onCheckIn(room)}><LogIn size={15}/>{t('chlCheckinOrBook')}</button>}
                    {dirty && <button type="button" disabled={cleaning} className="chl-btn chl-btn-ghost" onClick={clean}><Sparkles size={15}/>{t('chlCleanBtn')}</button>}
                </div>
            </div>
        </article>
    );
};

const ChaletBoardView = ({ rooms = [], guests = [], currentUser, lang = 'ru', onCheckIn, onOpenGuest, onOpenBooking }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || TRANSLATIONS.ru[k] || k;
    const [q, setQ] = useState('');
    const today = tashkentDay(new Date().toISOString());
    const houses = useMemo(() => rooms.filter(r => r.kind === 'chalet' || r.hostelId === 'hostel3')
        .sort((a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true })), [rooms]);
    const ids = useMemo(() => new Set(houses.map(h => h.id)), [houses]);
    const mine = useMemo(() => guests.filter(g => ids.has(g.roomId)), [guests, ids]);

    const stats = useMemo(() => {
        const live = mine.filter(g => g.status === 'active' && !g.chaletCompanion);
        const books = mine.filter(g => g.status === 'booking' && !g.chaletCompanion && !holdExpired(g));
        return {
            busy: new Set(live.map(g => g.roomId)).size,
            arrive: books.filter(b => tashkentDay(b.checkInDate) <= today).length,
            leave: live.filter(g => tashkentDay(g.checkOutDate) <= today).length,
            hold: books.filter(b => b.holdUntil && !b.confirmedAt).length,
            bf: breakfastsOn(mine, today).reduce((s, b) => s + b.persons, 0),
            dirty: houses.filter(h => h.cleanStatus === 'dirty').length,
        };
    }, [mine, houses, today]);

    const shown = useMemo(() => {
        const s = q.trim().toUpperCase();
        if (!s) return houses;
        return houses.filter(h => String(h.number).toUpperCase().includes(s)
            || mine.some(g => g.roomId === h.id && (g.status === 'active' || g.status === 'booking')
                && (String(g.fullName || '').toUpperCase().includes(s) || String(g.phone || '').replace(/\D/g, '').includes(s.replace(/\D/g, '') || '~'))));
    }, [q, houses, mine]);

    const kpis = [
        { k: 'busy', icon: BedDouble, label: t('chlKpiBusy'), val: `${stats.busy} / ${houses.length}` },
        { k: 'arrive', icon: LogIn, label: t('chlKpiArrive'), val: stats.arrive },
        { k: 'leave', icon: LogOut, label: t('chlKpiLeave'), val: stats.leave },
        { k: 'bf', icon: Coffee, label: t('chlBfToday'), val: stats.bf },
        { k: 'hold', icon: Hourglass, label: t('chlKpiHold'), val: stats.hold },
        { k: 'dirty', icon: Sparkles, label: t('chlDirty'), val: stats.dirty },
    ];

    return (
        <div className="chl chl-page h-full overflow-y-auto">
            <div className="px-4 md:px-6 pt-5 pb-24 space-y-5 max-w-[1400px] mx-auto">
                <header className="chl-photo no-shade rounded-[16px] min-h-[150px]">
                    <img src={LODGE_PHOTO} alt="" decoding="async" style={{ objectPosition: '78% 58%' }}/>
                    <div className="relative z-[1] h-full min-h-[150px] px-5 md:px-7 py-5 flex flex-wrap items-end gap-x-4 gap-y-3" style={{ color: '#F2F6F5', background: 'linear-gradient(90deg, rgba(20,32,36,.82) 0%, rgba(20,32,36,.45) 55%, rgba(20,32,36,.2) 100%)' }}>
                        <div>
                            <div className="text-[10.5px] font-bold uppercase tracking-[.18em] opacity-80">SHALEUZ · {new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Tashkent' })}</div>
                            <h1 className="chl-serif text-[32px] md:text-[40px] leading-none mt-2">{t('chlBoardTitle')}</h1>
                        </div>
                        <label className="ml-auto relative w-full sm:w-72" style={{ color: 'var(--chl-ink)' }}>
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 chl-muted"/>
                            <input className="chl-input chl-input-search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('chlSearchPh')}/>
                        </label>
                    </div>
                </header>

                <div className="grid grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3">
                    {kpis.map(({ k, icon: Icon, label, val }) => (
                        <div key={k} className="chl-card dash-card px-3 sm:px-4 py-3 flex items-center gap-3 min-w-0">
                            <span className="hidden sm:flex w-9 h-9 rounded-xl items-center justify-center shrink-0" style={{ background: 'var(--chl-moss)', color: 'var(--chl-pine)' }}><Icon size={17}/></span>
                            <div className="min-w-0">
                                <div className="chl-val font-bold chl-num leading-none whitespace-nowrap">{val}</div>
                                <div className="text-[11px] font-bold chl-muted mt-1 leading-tight line-clamp-2">{label}</div>
                            </div>
                        </div>
                    ))}
                </div>

                <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold chl-muted">
                    <span className="inline-flex items-center gap-1.5"><i className="chl-day is-live inline-block w-4 h-3"/>{t('chlLegendLive')}</span>
                    <span className="inline-flex items-center gap-1.5"><i className="chl-day is-book inline-block w-4 h-3"/>{t('chlLegendBook')}</span>
                    <span className="inline-flex items-center gap-1.5"><i className="chl-day is-hold inline-block w-4 h-3"/>{t('chlLegendHold')}</span>
                    <span className="inline-flex items-center gap-1.5"><i className="chl-day inline-block w-4 h-3"/>{t('chlFree')}</span>
                </div>

                {shown.length === 0
                    ? <div className="chl-card p-8 text-center chl-muted">{houses.length ? t('chlNothingFound') : t('chlNoHouses')}</div>
                    : (
                        <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))' }}>
                            {shown.map(room => (
                                <HouseCard key={room.id} room={room} guests={mine} today={today} t={t} currentUser={currentUser}
                                    onCheckIn={onCheckIn} onOpenGuest={onOpenGuest} onOpenBooking={onOpenBooking}/>
                            ))}
                        </div>
                    )}
            </div>
        </div>
    );
};

export default ChaletBoardView;
