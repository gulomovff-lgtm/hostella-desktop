import React, { useState, useEffect } from 'react';
import {
    Globe, Phone, User, CalendarDays, BedDouble, Clock,
    CheckCircle2, XCircle, Building2, ChevronRight, Inbox,
    RefreshCw, Users, Calendar,
} from 'lucide-react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, PUBLIC_DATA_PATH } from '../../firebase';
import { parseIcal } from '../../utils/ical';
import TRANSLATIONS from '../../constants/translations';
import { stableView } from '../UI/stableView';
import { HOSTEL_IDS, HOSTEL_INFO } from '../../constants/hostels';

const HOSTELS = Object.fromEntries(HOSTEL_IDS.map(id => [id, HOSTEL_INFO[id].name]));

const FORMAT_DATE = (iso) => {
    if (!iso) return '—';
    try {
        const d = typeof iso === 'object' && iso?.seconds
            ? new Date(iso.seconds * 1000)
            : new Date(iso);
        return d.toLocaleDateString('ru', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch { return iso; }
};

// Короткая дата без года — для плашки «Заезд» в карточке заявки
const FORMAT_SHORT = (iso) => {
    if (!iso) return '—';
    try {
        const d = typeof iso === 'object' && iso?.seconds ? new Date(iso.seconds * 1000) : new Date(iso);
        return d.toLocaleDateString('ru', { day: 'numeric', month: 'short' });
    } catch { return iso; }
};

const BookingCard = ({ booking, onAccept, onReject, lang = 'ru' }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    const [confirming, setConfirming] = useState(false);
    const beds = booking.beds || 1;
    const seated = booking.seatedCount || 0;
    const deposit = !booking.depositMoved ? (Number(booking.amountPaid) || 0) : 0;
    const total = Number(booking.totalPrice) || 0;

    // Карточка заявки в стекле «Мята» (владелец 08.12.2026): гость крупно, заезд / дней / сумма
    // одной строкой в стеклянной плашке, «Заселить» — яркая зелёная, «Отклонить» — спокойная.
    return (
        <div className="bk-card flex flex-col">
            <div className="flex items-center gap-2 px-4 pt-4 flex-wrap">
                {booking.channel === 'telegram'
                    ? <span className="bk-chip is-tg">✈️ Telegram</span>
                    : <span className="bk-chip is-site"><Globe size={11} /> {t('fromWebsite')}</span>}
                <span className="text-[12px] font-bold" style={{ color: 'var(--gm-muted)' }}>{HOSTELS[booking.hostelId] || booking.hostelId}</span>
                {booking.bookingCode && <span className="bk-chip is-code">{booking.bookingCode}</span>}
                <span className="ml-auto text-[11.5px] font-semibold" style={{ color: 'var(--gm-soft)' }}>
                    {booking.createdAt ? FORMAT_DATE(booking.createdAt) : '—'}
                </span>
            </div>

            <div className="px-4 pt-3 pb-3 flex items-center gap-3">
                <div className="gm-icon" style={{ width: 42, height: 42, borderRadius: 14 }}><User size={19} /></div>
                <div className="min-w-0 flex-1">
                    <div className="font-black text-[16px] truncate" style={{ color: 'var(--gm-ink)' }}>{booking.fullName || '—'}</div>
                    <div className="flex items-center gap-1.5 text-[13px] font-semibold truncate" style={{ color: 'var(--gm-muted)' }}>
                        <Phone size={12} className="shrink-0" /> {booking.phone || '—'}
                        {booking.country && <span className="truncate">· {booking.country}</span>}
                    </div>
                </div>
            </div>

            <div className="mx-4 gm-pane bk-stats">
                <div className="bk-stat">
                    <span className="gm-label">{t('arrivalLabel')}</span>
                    <b>{FORMAT_SHORT(booking.checkInDate)}</b>
                </div>
                <div className="bk-stat">
                    <span className="gm-label">{t('days')}</span>
                    <b>{booking.days || '—'}</b>
                </div>
                <div className="bk-stat">
                    <span className="gm-label">{t('amount')}</span>
                    <b>{total > 0 ? total.toLocaleString() : '—'}</b>
                </div>
            </div>

            {(beds > 1 || deposit > 0 || (booking.channel === 'telegram' && total > 0)) && (
                <div className="px-4 pt-2.5 flex items-center gap-1.5 flex-wrap">
                    {beds > 1 && (
                        <span className="bk-chip" style={{ color: 'var(--gm-green-ink)', background: 'var(--gm-mint)' }}>
                            <BedDouble size={12} /> {t('bkGroupBooking').replace('{n}', beds)}
                            {seated > 0 && <> · {t('bkSeatedOf').replace('{done}', seated).replace('{total}', beds)}</>}
                        </span>
                    )}
                    {deposit > 0 && (
                        <span className="bk-chip" style={{ color: 'var(--gm-green-ink)', background: 'var(--gm-mint)' }}>
                            💰 {t('bkDepositMade')} {deposit.toLocaleString()} {t('sum')}
                        </span>
                    )}
                    {booking.channel === 'telegram' && total > 0 && (
                        <span className="bk-chip" style={{ color: '#1f7fb8', background: 'rgba(59,178,238,.14)' }} title={t('bkNegotiatedTitle')}>{t('bkNegotiated')}</span>
                    )}
                </div>
            )}

            {booking.comment && (
                <div className="mx-4 mt-2.5 text-[12.5px] font-medium px-3 py-2 rounded-xl" style={{ color: 'var(--gm-ink-2)', background: 'var(--gm-pane)', border: '1px solid var(--gm-pane-border)' }}>
                    💬 {booking.comment}
                </div>
            )}

            <div className="p-4 mt-auto">
                {!confirming ? (
                    <div className="flex gap-2">
                        <button onClick={() => onAccept(booking)} className="gm-btn flex-1 flex items-center justify-center gap-2" style={{ padding: '11px 14px' }}>
                            <BedDouble size={17} strokeWidth={2.4} />
                            {seated > 0 ? t('bkCheckinNth').replace('{n}', seated + 1).replace('{total}', beds) : t('checkin')}
                            <ChevronRight size={15} strokeWidth={3} />
                        </button>
                        <button onClick={() => setConfirming(true)} className="gm-btn-ghost flex items-center gap-1.5" style={{ padding: '0 16px', color: 'var(--gm-red)' }}>
                            <XCircle size={15} /> {t('reject')}
                        </button>
                    </div>
                ) : (
                    <>
                        <div className="text-[13px] font-bold text-center px-3 py-2.5 mb-2 rounded-xl" style={{ color: 'var(--gm-red)', background: 'var(--gm-red-soft)', border: '1px solid var(--gm-red-border)' }}>
                            {t('deleteBookingConfirm')}
                        </div>
                        <div className="flex gap-2">
                            <button onClick={() => onReject(booking)} className="gm-btn gm-btn-red flex-1" style={{ padding: '11px 14px' }}>{t('yesDelete')}</button>
                            <button onClick={() => setConfirming(false)} className="gm-btn-ghost flex-1">{t('cancel')}</button>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};

const BookingsView = ({ bookings, onAccept, onReject, currentUser, lang = 'ru', rooms }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    const [tab, setTab]           = useState('website');
    const [bcData, setBcData]     = useState([]);
    const [syncing, setSyncing]   = useState(false);
    const [syncMsg, setSyncMsg]   = useState('');
    const [lastSync, setLastSync] = useState(null);

    const hostelId = currentUser?.hostelId || 'hostel1';

    // Build reverse map: room.bookingName (lowercase) → room object
    const bookingNameToRoom = React.useMemo(() => {
        const map = {};
        if (!rooms) return map;
        rooms.forEach(room => {
            if (room.bookingName) map[room.bookingName.toLowerCase().trim()] = room;
        });
        return map;
    }, [rooms]);

    // ── Load stored data from Firestore ───────────────────────────────────────
    useEffect(() => {
        const docRef = doc(db, ...PUBLIC_DATA_PATH, 'bookingCom', hostelId);
        getDoc(docRef).then(snap => {
            if (snap.exists()) {
                const d = snap.data();
                setBcData(d.reservations || []);
                setLastSync(d.syncedAt || null);
            }
        });
    }, [hostelId]);

    // ── Sync from Booking.com iCal ────────────────────────────────────────────
    const handleSync = async () => {
        setSyncing(true);
        setSyncMsg('');
        try {
            // 1. Get iCal URL from Firestore settings
            const cfgRef  = doc(db, ...PUBLIC_DATA_PATH, 'settings', 'hostelConfig');
            const cfgSnap = await getDoc(cfgRef);
            if (!cfgSnap.exists()) throw new Error(t('bkErrNoSettings'));
            const icalUrl = cfgSnap.data()?.[hostelId]?.icalUrl;
            if (!icalUrl) throw new Error(t('bkErrNoIcal'));

            // 2. Fetch iCal text via Electron IPC (no CORS)
            if (!window.electronAPI?.fetchIcal) throw new Error(t('bkErrElectronOnly'));
            const text = await window.electronAPI.fetchIcal(icalUrl);
            if (!text || !text.includes('BEGIN:VCALENDAR')) throw new Error(t('bkErrBadIcal'));

            // 3. Parse
            const reservations = parseIcal(text);

            // 4. Save to Firestore
            const now    = new Date().toISOString();
            const docRef = doc(db, ...PUBLIC_DATA_PATH, 'bookingCom', hostelId);
            await setDoc(docRef, { reservations, syncedAt: now });

            setBcData(reservations);
            setLastSync(now);
            setSyncMsg(`${t('syncedAt')} ${reservations.length}`);
        } catch (e) {
            setSyncMsg(`${t('error')}: ` + (e.message || e));
        } finally {
            setSyncing(false);
            setTimeout(() => setSyncMsg(''), 6000);
        }
    };

    const pending = bookings.filter(b => b.status === 'booking' && b.source === 'website');

    // Sort Booking.com by checkIn
    const today = new Date().toISOString().slice(0, 10);
    const upcoming = [...bcData]
        .filter(r => r.checkOut && r.checkOut >= today)
        .sort((a, b) => (a.checkIn || '').localeCompare(b.checkIn || ''));
    const past = [...bcData]
        .filter(r => r.checkOut && r.checkOut < today)
        .sort((a, b) => (b.checkIn || '').localeCompare(a.checkIn || ''));

    return (
        <div>
            {/* Шапка: заголовок слева, переключатель «С сайта / Booking.com» напротив него справа (владелец 08.12.2026) */}
            <div className="flex items-center justify-between gap-3 flex-wrap mb-5 mt-4 sm:mt-0">
                <div className="min-w-0">
                    <h2 className="font-black text-xl md:text-2xl" style={{ color: 'var(--gm-ink)' }}>
                        {tab === 'website' ? t('webRequests') : 'Booking.com'}
                    </h2>
                    <p className="text-sm font-semibold" style={{ color: 'var(--gm-muted)' }}>
                        {tab === 'website'
                            ? (pending.length > 0 ? <>{pending.length} {lang === 'uz' ? 'ta so\'rov' : pending.length === 1 ? 'новая заявка' : pending.length < 5 ? 'новых заявки' : 'новых заявок'}</> : t('noNewBookings'))
                            : (lastSync ? `${t('syncedAt')} ${new Date(lastSync).toLocaleString(lang === 'uz' ? 'uz-UZ' : 'ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '—')}
                    </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    {tab === 'bookingCom' && syncMsg && (
                        <span className="text-xs font-bold px-3 py-1.5 rounded-xl" style={syncMsg.startsWith(t('error'))
                            ? { color: 'var(--gm-red)', background: 'var(--gm-red-soft)' }
                            : { color: 'var(--gm-green-ink)', background: 'var(--gm-mint)' }}>
                            {syncMsg}
                        </span>
                    )}
                    {tab === 'bookingCom' && (
                        <button onClick={handleSync} disabled={syncing} className="gm-btn-ghost flex items-center gap-2" style={{ padding: '9px 14px', opacity: syncing ? 0.7 : 1 }}>
                            <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
                            {syncing ? t('syncingLabel') : t('syncBtn')}
                        </button>
                    )}
                    <div className="bk-seg">
                        <button onClick={() => setTab('website')} className={tab === 'website' ? 'is-on' : ''}>
                            <Globe size={14} /> {t('fromWebsite')}
                            {pending.length > 0 && <span className="bk-count">{pending.length}</span>}
                        </button>
                        <button onClick={() => setTab('bookingCom')} className={tab === 'bookingCom' ? 'is-on is-bk' : ''}>
                            Booking.com
                            {upcoming.length > 0 && <span className="bk-count" style={{ background: '#003580' }}>{upcoming.length}</span>}
                        </button>
                    </div>
                </div>
            </div>

            {/* ── Website bookings tab ── */}
            {tab === 'website' && (<>
                {!pending.length ? (
                    <div className="flex flex-col items-center justify-center py-20 gap-4">
                        <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center">
                            <Inbox size={28} className="text-slate-400" />
                        </div>
                        <div className="text-slate-500 font-bold text-base">{t('noNewBookings')}</div>
                        <div className="text-slate-400 text-sm text-center max-w-xs">
                            {t('noNewBookingsSub')}
                        </div>
                    </div>
                ) : (
                    <div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                            {pending.map(b => (
                                <BookingCard key={b.id} booking={b} onAccept={onAccept} onReject={onReject} lang={lang} />
                            ))}
                        </div>
                    </div>
                )}
            </>)}

            {/* ── Booking.com tab ── */}
            {tab === 'bookingCom' && (
                <div>
                    {!bcData.length ? (
                        <div className="flex flex-col items-center justify-center py-20 gap-4">
                            <div className="w-16 h-16 rounded-full bg-blue-50 flex items-center justify-center">
                                <Calendar size={28} className="text-blue-300" />
                            </div>
                            <div className="text-slate-500 font-bold text-base">{t('noData')}</div>
                            <div className="text-slate-400 text-sm text-center max-w-xs">
                                {t('noBookingComDataSub')}
                            </div>
                        </div>
                    ) : (<>
                        {upcoming.length > 0 && (
                            <>
                                <h3 className="text-xs font-black text-slate-500 uppercase tracking-widest mb-3">{t('upcoming')} — {upcoming.length}</h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 mb-6">
                        {upcoming.map(r => <BookingComCard key={r.uid} res={r} matchedRoom={bookingNameToRoom[r.room?.toLowerCase()?.trim()]} lang={lang} />)}
                                </div>
                            </>
                        )}
                        {past.length > 0 && (
                            <>
                                <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-3">{t('pastBookings')} — {past.length}</h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 opacity-60">
                                {past.map(r => <BookingComCard key={r.uid} res={r} matchedRoom={bookingNameToRoom[r.room?.toLowerCase()?.trim()]} lang={lang} />)}
                                </div>
                            </>
                        )}
                    </>)}
                </div>
            )}
        </div>
    );
};

// ── Booking.com reservation card ──────────────────────────────────────────────
const BookingComCard = ({ res, matchedRoom, lang = 'ru' }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    const fmtDate = (d) => {
        if (!d) return '—';
        try { return new Date(d + 'T00:00:00').toLocaleDateString('ru', { day: 'numeric', month: 'short', year: 'numeric' }); }
        catch { return d; }
    };
    const nights = (() => {
        try {
            if (!res.checkIn || !res.checkOut) return null;
            return Math.round((new Date(res.checkOut) - new Date(res.checkIn)) / 86400000);
        } catch { return null; }
    })();

    return (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between"
                 style={{ background: 'linear-gradient(to right, #00358008, #00358004)' }}>
                <span className="inline-flex items-center gap-1 text-[11px] font-black text-[#003580] bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#003580] inline-block" />
                    Booking.com
                </span>
                <span className="text-[11px] text-slate-400 font-mono font-bold">#{res.reservationId?.slice(-8) || '—'}</span>
            </div>
            <div className="p-4 space-y-2.5">
                <div className="flex items-center gap-2">
                    <User  size={14} className="text-slate-400 shrink-0" />
                    <span className="font-black text-slate-800">{res.name}</span>
                </div>
                {res.guests > 1 && (
                    <div className="flex items-center gap-2">
                        <Users size={13} className="text-slate-400 shrink-0" />
                        <span className="text-sm text-slate-600 font-medium">{res.guests} {t('bkGuestsWord')}</span>
                    </div>
                )}
                {res.room && (
                    <div className="flex items-center gap-2">
                        <BedDouble size={13} className="text-slate-400 shrink-0" />
                        <span className="text-sm text-slate-600 font-medium">
                            {res.room}
                            {matchedRoom && (
                                <span className="ml-2 text-[11px] font-black text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded-md">
                                    №{String(matchedRoom.number)}{matchedRoom.name ? ` − ${matchedRoom.name}` : ''}
                                </span>
                            )}
                            {!matchedRoom && (
                                <span className="ml-2 text-[10px] text-amber-500 font-bold" title="">? {t('notMatched')}</span>
                            )}
                        </span>
                    </div>
                )}
                <div className="flex gap-4 pt-0.5">
                    <div>
                        <div className="text-[10px] font-bold text-slate-400 uppercase">{t('arrivalLabel')}</div>
                        <div className="text-sm font-bold text-slate-700">{fmtDate(res.checkIn)}</div>
                    </div>
                    <div>
                        <div className="text-[10px] font-bold text-slate-400 uppercase">{t('checkOut')}</div>
                        <div className="text-sm font-bold text-slate-700">{fmtDate(res.checkOut)}</div>
                    </div>
                    {nights !== null && (
                        <div>
                            <div className="text-[10px] font-bold text-slate-400 uppercase">{t('nights2')}</div>
                            <div className="text-sm font-bold text-slate-700">{nights}</div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

// Перерисовка — только когда поменялись данные экрана (см. UI/stableView.jsx)
export default stableView(BookingsView);
