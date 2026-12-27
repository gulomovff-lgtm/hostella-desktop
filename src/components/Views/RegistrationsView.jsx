import React, { useState, useMemo, useEffect } from 'react';
import {
    ClipboardCheck, Search, CheckCircle2,
    Trash2, RefreshCw, Plus, X,
    UserX, Plane, ChevronLeft, ChevronRight, Calculator, FileText, EyeOff, Undo2,
} from 'lucide-react';
import { isStaleSince, STALE_TASK_DAYS } from '../../utils/helpers';
import { ACCOUNT_EVENT, accountAlerts, readAccount, refreshAccount } from '../../utils/portalAccount';
import TRANSLATIONS from '../../constants/translations';
import { hostelName as hostelNameOf } from '../../constants/hostels';
import { stableView } from '../UI/stableView';
import { validCadastreFor } from '../../utils/registrationStatus';
import { ignoreEmehmonRow, unignoreEmehmonRow, isEmehmonHidden } from '../../utils/emehmonIgnore';

// ─── Helpers ─────────────────────────────────────────────────────────────────

const COUNTRY_FLAGS = {
    "Узбекистан": "UZ", "Россия": "RU", "Казахстан": "KZ", "Таджикистан": "TJ",
    "Кыргызстан": "KG", "Туркмения": "TM", "Германия": "DE", "США": "US",
    "Великобритания": "GB", "Китай": "CN", "Индия": "IN", "Турция": "TR",
    "Украина": "UA", "Белоруссия": "BY", "Азербайджан": "AZ", "Армения": "AM",
    "Грузия": "GE", "Монголия": "MN", "Афганистан": "AF", "Иран": "IR",
};

const Flag = ({ country, size = 20 }) => {
    const code = COUNTRY_FLAGS[country];
    if (!code) return null;
    return <span className={`fi fi-${code.toLowerCase()}`} style={{ width: size, height: Math.round(size * 0.75), display: 'inline-block', objectFit: 'cover', borderRadius: 3, verticalAlign: 'middle', flexShrink: 0, backgroundSize: 'cover' }} />;
};

// 'archived' — срок истёк больше STALE_TASK_DAYS назад: гость давно уехал,
// это уже не задача «вывести», а история. В счётчики и плитки не попадает,
// но остаётся в поиске и в списке «Все регистрации».
const getRegStatus = (reg) => {
    if (reg.status === 'removed') return 'removed';
    const now = Date.now();
    const end = new Date(reg.endDate + 'T23:59:59').getTime();
    const daysLeft = Math.ceil((end - now) / 86400000);
    if (daysLeft < 0) return isStaleSince(reg.endDate) ? 'archived' : 'expired';
    if (daysLeft <= 3) return 'expiring';
    return 'active';
};

const getDaysLeft = (endDate) => {
    const end = new Date(endDate + 'T00:00:00').getTime();
    return Math.ceil((end - Date.now()) / 86400000);
};

/** «только что» / «5 мин назад» / «в 14:30» — возраст снимка списка e-mehmon */
const minutesAgo = (ts, t = (k) => k) => {
    const min = Math.floor((Date.now() - ts) / 60000);
    if (min < 1) return t('justNow');
    if (min < 60) return t('minAgo').replace('{n}', min);
    return t('atTime').replace('{time}', new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }));
};

// ─── ExtendModal ─────────────────────────────────────────────────────────────
const ExtendModal = ({ reg, onClose, onSubmit, lang }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    const [days, setDays] = useState('30');
    const [paidCash, setPaidCash] = useState('');
    const [paidCard, setPaidCard] = useState('');
    const [paidQR, setPaidQR] = useState('');

    const newEndDate = (() => {
        try {
            const d = new Date(reg.endDate + 'T12:00:00');
            d.setDate(d.getDate() + parseInt(days || 0));
            return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
        } catch { return ''; }
    })();

    const total = (Number(paidCash) || 0) + (Number(paidCard) || 0) + (Number(paidQR) || 0);

    const inp = "w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-base focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none font-semibold";

    return (
        <div className="modal-centered fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 pb-[84px] sm:pb-4">
            <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                    <h3 className="font-black text-lg text-slate-800">
                        🔄 {t('extendTitle')}
                    </h3>
                    <button onClick={onClose} className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center"><X size={16} /></button>
                </div>
                <div className="bg-slate-50 rounded-xl p-3 text-sm text-slate-600">
                    <p className="font-bold text-slate-800 text-base">{reg.fullName}</p>
                    <p className="text-sm mt-0.5">{t('validUntil')} <span className="font-bold text-rose-600">{reg.endDate}</span></p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="block text-xs font-bold text-slate-500 mb-1">
                            {t('forHowManyDays')}
                        </label>
                        <input type="number" className={inp} value={days} min="1" onChange={e => setDays(e.target.value)} />
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-slate-500 mb-1">
                            {t('willBeUntil')}
                        </label>
                        <div className="px-3 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-base font-bold text-emerald-700">{newEndDate || '—'}</div>
                    </div>
                </div>
                <div className="bg-slate-50 rounded-xl p-3 space-y-2">
                    <p className="text-xs font-bold text-slate-500">{t('payment')}</p>
                    <div className="grid grid-cols-3 gap-2">
                        <div>
                            <label className="text-xs text-slate-500 font-bold block mb-1">{t('cashShort')}</label>
                            <input type="number" className={inp} value={paidCash} onChange={e => setPaidCash(e.target.value)} placeholder="0" />
                        </div>
                        <div>
                            <label className="text-xs text-slate-500 font-bold block mb-1">{t('termShort')}</label>
                            <input type="number" className={inp} value={paidCard} onChange={e => setPaidCard(e.target.value)} placeholder="0" />
                        </div>
                        <div>
                            <label className="text-xs text-slate-500 font-bold block mb-1">QR</label>
                            <input type="number" className={inp} value={paidQR} onChange={e => setPaidQR(e.target.value)} placeholder="0" />
                        </div>
                    </div>
                    {total > 0 && (
                        <p className="text-base font-black text-emerald-600">
                            {t('total')}: {total.toLocaleString()} {t('sum')}
                        </p>
                    )}
                </div>
                <div className="flex gap-2 pt-1">
                    <button onClick={onClose} className="flex-1 py-3 rounded-xl border border-slate-200 text-base font-bold text-slate-600 hover:bg-slate-50">
                        {t('cancel')}
                    </button>
                    <button
                        onClick={() => onSubmit({ days: parseInt(days), newEndDate, paidCash: Number(paidCash) || 0, paidCard: Number(paidCard) || 0, paidQR: Number(paidQR) || 0, amount: total })}
                        className="flex-1 py-3 rounded-xl bg-indigo-600 text-white text-base font-bold hover:bg-indigo-700 flex items-center justify-center gap-1.5"
                    >
                        <RefreshCw size={16} /> {t('extend')}
                    </button>
                </div>
            </div>
        </div>
    );
};

// ─── Большая кнопка действия (для кассиров: крупно, с текстом) ───────────────
const BigBtn = ({ onClick, color, children, disabled }) => {
    const colors = {
        rose:   'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-200',
        indigo: 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-200',
        amber:  'bg-amber-500 hover:bg-amber-400 text-white shadow-amber-200',
        gray:   'bg-slate-100 hover:bg-slate-200 text-slate-600',
    };
    return (
        <button onClick={onClick} disabled={disabled}
            className={`shrink-0 flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-black shadow-sm transition-all active:scale-95 disabled:opacity-50 ${colors[color]}`}>
            {children}
        </button>
    );
};

// ─── Строка человека: крупное имя + понятная инфа + одна-две больших кнопки ──
// onClick — открыть карточку гостя (как в «Номерах»); имя подсвечивается при наведении.
const PersonRow = ({ flag, name, line2, line3, actions, tone = 'white', onClick, lang }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    const tones = {
        white:   'bg-white border-slate-200',
        rose:    'bg-rose-50/60 border-rose-200',
        amber:   'bg-amber-50/60 border-amber-200',
        emerald: 'bg-emerald-50/40 border-emerald-200',
    };
    const Info = onClick ? 'button' : 'div';
    return (
        <div className={`flex flex-wrap items-center gap-3 border rounded-2xl px-4 py-3 shadow-sm transition-all ${tones[tone]} ${onClick ? 'hover:shadow-md hover:border-indigo-300' : ''}`}>
            <div className="shrink-0">{flag}</div>
            <Info onClick={onClick} className={`flex-1 min-w-[10rem] text-left ${onClick ? 'cursor-pointer group' : ''}`} type={onClick ? 'button' : undefined}>
                <p className={`text-[15px] font-black text-slate-800 truncate ${onClick ? 'group-hover:text-indigo-700 transition-colors' : ''}`}>
                    {name}{onClick && <span className="ml-1.5 text-[11px] font-bold text-indigo-400 opacity-0 group-hover:opacity-100 transition-opacity">{t('openArrow')}</span>}
                </p>
                {line2 && <p className="text-sm text-slate-500 truncate mt-0.5">{line2}</p>}
                {line3 && <p className="text-sm font-semibold truncate mt-0.5">{line3}</p>}
            </Info>
            {/* Узкое окно: кнопки уходят на строку ниже, имя не сжимается в ноль */}
            <div className="shrink-0 ml-auto flex items-center gap-2">{actions}</div>
        </div>
    );
};

// ─── Заголовок группы внутри экрана ──────────────────────────────────────────
const GroupTitle = ({ emoji, children }) => (
    <p className="text-sm font-black text-slate-500 mt-5 mb-2 first:mt-0">{emoji} {children}</p>
);

// ─── Пустой экран ─────────────────────────────────────────────────────────────
const AllDone = ({ text, lang }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    return (
        <div className="flex flex-col items-center justify-center py-16 text-center">
            <span className="text-6xl mb-4">✅</span>
            <p className="text-lg font-black text-slate-700">{text || t('allDone')}</p>
            <p className="text-sm text-slate-400 mt-1">{t('emptyHere')}</p>
        </div>
    );
};

// ─── Итог задекларированных в e-mehmon сумм (сверка с налоговой) ─────────────
// Считаем по гостям, у которых есть дата регистрации в e-mehmon. Сумма берётся
// из emehmonAmount (что реально указали в портале). У старых записей поля нет —
// тогда там стояла 1, показываем их отдельной строкой, чтобы итог был честным.
const TaxTotals = ({ guests = [], lang, onNeedHistory }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    const [offset, setOffset] = useState(0); // 0 — текущий месяц, -1 — прошлый…
    const [open, setOpen] = useState(false);
    // Итог виден и в свёрнутом виде. Текущий и прошлый месяц окно истории покрывает
    // (начало прошлого месяца — не больше 61 дня назад), месяцам раньше нужна вся история.
    useEffect(() => { if (offset <= -2) onNeedHistory?.(); }, [offset]); // eslint-disable-line react-hooks/exhaustive-deps

    const period = useMemo(() => {
        const d = new Date();
        d.setDate(1); d.setHours(0, 0, 0, 0);
        d.setMonth(d.getMonth() + offset);
        const from = new Date(d);
        const to = new Date(d); to.setMonth(to.getMonth() + 1);
        return { from, to, label: from.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }) };
    }, [offset]);

    const stats = useMemo(() => {
        const s = { local: 0, localSum: 0, foreign: 0, foreignSum: 0, legacy: 0, byHostel: {} };
        (guests || []).forEach(g => {
            if (!g.emehmonRegAt) return;
            const t = new Date(g.emehmonRegAt);
            if (!(t >= period.from && t < period.to)) return;
            const amt = Number(g.emehmonAmount);
            const isLocal = (g.country || '') === 'Узбекистан';
            if (!Number.isFinite(amt) || amt <= 1) { s.legacy++; return; }
            if (isLocal) { s.local++; s.localSum += amt; } else { s.foreign++; s.foreignSum += amt; }
            const h = g.hostelId || '—';
            s.byHostel[h] = (s.byHostel[h] || 0) + amt;
        });
        s.total = s.localSum + s.foreignSum;
        s.count = s.local + s.foreign;
        return s;
    }, [guests, period]);

    const fmt = n => Number(n || 0).toLocaleString('ru-RU');
    const hostelName = h => hostelNameOf(h, lang);

    return (
        <div className="mt-4 bg-white border-2 border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="flex items-center gap-3 px-4 py-3 flex-wrap">
                <span className="text-2xl">🧾</span>
                <div className="flex-1 min-w-0">
                    <div className="text-sm font-black text-slate-800">{t('shownInEmehmonMonth')}</div>
                    <div className="text-xs text-slate-400">{t('taxReconcileHint')}</div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    <button onClick={() => setOffset(o => o - 1)} title={t('previousMonth')}
                        className="p-2 rounded-lg hover:bg-slate-100 text-slate-500"><ChevronLeft size={16} /></button>
                    <span className="text-xs font-black text-slate-600 min-w-[110px] text-center capitalize">{period.label}</span>
                    <button onClick={() => setOffset(o => Math.min(0, o + 1))} disabled={offset >= 0} title={t('nextMonth')}
                        className="p-2 rounded-lg hover:bg-slate-100 text-slate-500 disabled:opacity-30"><ChevronRight size={16} /></button>
                </div>
                <div className="text-right shrink-0 pl-2 border-l-2 border-slate-100">
                    <div className="text-xl font-black text-emerald-600 tabular-nums">{fmt(stats.total)}</div>
                    <div className="text-[11px] font-bold text-slate-400">{stats.count} {t('regsShort')}</div>
                </div>
                <button onClick={() => setOpen(o => !o)}
                    className="shrink-0 p-2 rounded-lg hover:bg-slate-100 text-slate-400">
                    {open ? <ChevronLeft size={16} className="rotate-90" /> : <ChevronRight size={16} className="rotate-90" />}
                </button>
            </div>

            {open && (
                <div className="border-t border-slate-100 px-4 py-3 space-y-2 bg-slate-50/60">
                    <div className="flex items-center justify-between text-sm">
                        <span className="text-slate-600"><Flag country="Узбекистан" size={16} /> {t('locals')} — <b>{stats.local}</b> {t('peopleShort')}</span>
                        <span className="font-black text-slate-800 tabular-nums">{fmt(stats.localSum)} {t('sum')}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                        <span className="text-slate-600">🌍 {t('foreigners')} — <b>{stats.foreign}</b> {t('peopleShort')}</span>
                        <span className="font-black text-slate-800 tabular-nums">{fmt(stats.foreignSum)} {t('sum')}</span>
                    </div>
                    {Object.keys(stats.byHostel).length > 1 && (
                        <div className="pt-2 border-t border-slate-200 space-y-1">
                            {Object.entries(stats.byHostel).map(([h, sum]) => (
                                <div key={h} className="flex items-center justify-between text-xs">
                                    <span className="text-slate-500">{hostelName(h)}</span>
                                    <span className="font-bold text-slate-600 tabular-nums">{fmt(sum)} {t('sum')}</span>
                                </div>
                            ))}
                        </div>
                    )}
                    <div className="flex items-center justify-between pt-2 border-t-2 border-slate-200 text-base">
                        <span className="font-black text-slate-700">{t('totalFor')} {period.label}</span>
                        <span className="font-black text-emerald-600 tabular-nums">{fmt(stats.total)} {t('sum')}</span>
                    </div>
                    {stats.legacy > 0 && (
                        <div className="text-[11px] text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">
                            ⚠️ {t('legacyRegsNote').replace('{n}', stats.legacy)}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

// ─── Турсбор: отчёт с портала e-mehmon (/tursborpays) ────────────────────────
// Портал считает сбор сам: гости × прожитые сутки × % от БРВ. Тянем готовые
// цифры по трём типам (иностранцы / местные / самостоятельные) за период.
const TURSBOR_TYPES = [
    { key: 'HT', labelKey: 'foreigners',   emoji: '🌍', portalLabelKey: 'tursborForeignPortal' },
    { key: 'LT', labelKey: 'locals',       flag: 'Узбекистан', portalLabelKey: 'tursborLocalPortal' },
    { key: 'ST', labelKey: 'selfTourists', emoji: '🎒', portalLabelKey: 'tursborSelfPortal' },
];

// Периоды — те же пресеты, что в daterangepicker портала. Конец — не позже
// сегодня: с 12.2026 портал дат из будущего не принимает и на «1–31 число»
// отдавал пустую таблицу, а у нас выходило «0 сум»
const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
const TURSBOR_RANGES = [
    { key: 'prevMonth', labelKey: 'rangePrevMonth', calc: () => { const n = new Date(); return [new Date(n.getFullYear(), n.getMonth() - 1, 1), new Date(n.getFullYear(), n.getMonth(), 0)]; } },
    { key: 'thisMonth', labelKey: 'rangeThisMonth', calc: () => { const n = new Date(); return [new Date(n.getFullYear(), n.getMonth(), 1), n]; } },
    { key: 'last30',    labelKey: 'rangeLast30',    calc: () => { const n = new Date(); const f = new Date(n); f.setDate(f.getDate() - 29); return [f, n]; } },
    { key: 'last7',     labelKey: 'rangeLast7',     calc: () => { const n = new Date(); const f = new Date(n); f.setDate(f.getDate() - 6); return [f, n]; } },
    { key: 'thisYear',  labelKey: 'rangeThisYear',  calc: () => { const n = new Date(); return [new Date(n.getFullYear(), 0, 1), n]; } },
    { key: 'prevYear',  labelKey: 'rangePrevYear',  calc: () => { const n = new Date(); return [new Date(n.getFullYear() - 1, 0, 1), new Date(n.getFullYear() - 1, 11, 31)]; } },
    { key: 'custom',    labelKey: 'rangeCustom',    calc: null },
];

const TursborPanel = ({ hostelId, lang }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    const [rangeKey, setRangeKey] = useState('prevMonth'); // как на портале
    const [customFrom, setCustomFrom] = useState('');
    const [customTo, setCustomTo] = useState('');
    const [typeKey, setTypeKey] = useState('all');         // фильтр «Тип» как на портале
    const [res, setRes] = useState(null);
    const [loading, setLoading] = useState(false);
    const [open, setOpen] = useState(false);

    const period = useMemo(() => {
        if (rangeKey === 'custom') {
            if (!customFrom || !customTo) return { range: '', label: t('selectDates') };
            const today = iso(new Date());
            const to = customTo > today ? today : customTo;
            return { range: `${customFrom} ~ ${to}`, label: `${customFrom} — ${to}` };
        }
        const preset = TURSBOR_RANGES.find(r => r.key === rangeKey) || TURSBOR_RANGES[0];
        const [from, to] = preset.calc();
        return { range: `${iso(from)} ~ ${iso(to)}`, label: t(preset.labelKey) };
    }, [rangeKey, customFrom, customTo, lang]); // eslint-disable-line

    const load = async () => {
        if (!window.electronAPI?.emehmonTursbor) return;
        if (!period.range) return;
        setLoading(true);
        try {
            const { fetchTursbor } = await import('../../utils/emehmon');
            // Филиал обязателен: у каждого своя сессия e-mehmon и свои цифры
            setRes(await fetchTursbor(period.range, hostelId));
        } catch (e) {
            setRes({ status: 'error', message: e?.message || String(e) });
        } finally {
            setLoading(false);
        }
    };
    // Смена фильтров сбрасывает результат — цифры не должны «отставать» от периода
    const changeRange = (k) => { setRangeKey(k); setRes(null); };

    const fmt = n => Number(n || 0).toLocaleString('ru-RU');
    const sumOf = (tp) => (res?.data?.[tp]?.rows || []).reduce((s, r) => s + (r.total || 0), 0);
    const guestsOf = (tp) => (res?.data?.[tp]?.rows || []).reduce((s, r) => s + (r.guests || 0), 0);
    const livedOf = (tp) => (res?.data?.[tp]?.rows || []).reduce((s, r) => s + (r.lived || 0), 0);
    const grand = res?.status === 'ok' ? TURSBOR_TYPES.reduce((s, ty) => s + sumOf(ty.key), 0) : 0;
    // Какие типы показываем: «все» или один выбранный (фильтр как на портале)
    const shownTypes = typeKey === 'all' ? TURSBOR_TYPES : TURSBOR_TYPES.filter(ty => ty.key === typeKey);
    const shownTotal = res?.status === 'ok' ? shownTypes.reduce((s, ty) => s + sumOf(ty.key), 0) : 0;

    if (!window.electronAPI?.emehmonTursbor) return null;

    return (
        <div className="mt-3 bg-white border-2 border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="flex items-center gap-3 px-4 py-3 flex-wrap">
                <span className="text-2xl">🏛</span>
                <div className="flex-1 min-w-0">
                    <div className="text-sm font-black text-slate-800">{t('tursborTitle')}</div>
                    <div className="text-xs text-slate-400">{t('tursborSubtitle')}</div>
                </div>
                {res?.status === 'ok' && (
                    <div className="text-right shrink-0 pl-2 border-l-2 border-slate-100">
                        <div className="text-xl font-black text-indigo-600 tabular-nums">{fmt(shownTotal)}</div>
                        <div className="text-[11px] font-bold text-slate-400">{t('sumToPay')}</div>
                    </div>
                )}
            </div>

            {/* Фильтры — как на портале: Тип + Период */}
            <div className="px-4 pb-3 flex items-end gap-3 flex-wrap md:flex-nowrap border-t border-slate-100 pt-3">
                <div className="flex-1 min-w-[150px]">
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wide mb-1">{t('typeLabel')}</label>
                    <select value={typeKey} onChange={e => setTypeKey(e.target.value)}
                        className="w-full px-3 py-2 bg-white border-2 border-slate-200 rounded-xl text-sm font-bold text-slate-700 outline-none focus:border-indigo-500">
                        <option value="all">{t('allTypesTotal')}</option>
                        {TURSBOR_TYPES.map(ty => <option key={ty.key} value={ty.key}>{t(ty.portalLabelKey)}</option>)}
                    </select>
                </div>
                <div className="flex-1 min-w-[150px]">
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wide mb-1 truncate">{t('period')}{period.range && <span className="ml-1.5 font-bold normal-case tracking-normal tabular-nums">{period.range}</span>}</label>
                    <select value={rangeKey} onChange={e => changeRange(e.target.value)}
                        className="w-full px-3 py-2 bg-white border-2 border-slate-200 rounded-xl text-sm font-bold text-slate-700 outline-none focus:border-indigo-500">
                        {TURSBOR_RANGES.map(r => <option key={r.key} value={r.key}>{t(r.labelKey)}</option>)}
                    </select>
                </div>
                {rangeKey === 'custom' && (
                    <div className="flex items-end gap-2 shrink-0">
                        <div>
                            <label className="block text-[10px] font-black text-slate-400 uppercase mb-1">{t('from')}</label>
                            <input type="date" value={customFrom} onChange={e => { setCustomFrom(e.target.value); setRes(null); }}
                                className="px-3 py-2 bg-white border-2 border-slate-200 rounded-xl text-sm font-bold text-slate-700 outline-none focus:border-indigo-500" />
                        </div>
                        <div>
                            <label className="block text-[10px] font-black text-slate-400 uppercase mb-1">{t('to')}</label>
                            <input type="date" value={customTo} onChange={e => { setCustomTo(e.target.value); setRes(null); }}
                                className="px-3 py-2 bg-white border-2 border-slate-200 rounded-xl text-sm font-bold text-slate-700 outline-none focus:border-indigo-500" />
                        </div>
                    </div>
                )}
                <button onClick={() => { setOpen(true); load(); }} disabled={loading || !period.range}
                    className="shrink-0 whitespace-nowrap flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-black shadow-sm transition-all active:scale-95 disabled:opacity-50">
                    <Search size={15} className={loading ? 'animate-pulse' : ''} />
                    {loading ? t('loading2') : res ? t('update') : t('show')}
                </button>
            </div>

            {open && res && (
                <div className="border-t border-slate-100 px-4 py-3 bg-slate-50/60">
                    {res.status === 'need_login' && (
                        <div className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                            ⚠️ {t('tursborNeedLogin')}
                        </div>
                    )}
                    {res.status === 'error' && (
                        <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                            {t('fetchDataFailed')}: {res.message || t('portalError')}
                        </div>
                    )}
                    {res.status === 'ok' && (
                        <div className="space-y-2">
                            {res.brvText && <div className="text-[11px] text-slate-400">{res.brvText}</div>}
                            {shownTypes.map(ty => {
                                const rows = res.data?.[ty.key]?.rows || [];
                                const err = res.data?.[ty.key]?.error;
                                return (
                                    <div key={ty.key} className="bg-white border border-slate-200 rounded-xl px-3 py-2.5">
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                            <span className="text-sm font-black text-slate-700">{ty.flag ? <Flag country={ty.flag} size={18} /> : ty.emoji} {t(ty.labelKey)}</span>
                                            {err ? <span className="text-xs text-rose-500">{err}</span> : (
                                                <span className="text-base font-black text-slate-800 tabular-nums">{fmt(sumOf(ty.key))} {t('sum')}</span>
                                            )}
                                        </div>
                                        {!err && rows.length > 0 && (
                                            <>
                                                <div className="text-xs text-slate-500 mt-1 flex gap-4 flex-wrap">
                                                    <span>{t('guestsCount')}: <b className="text-slate-700">{fmt(guestsOf(ty.key))}</b></span>
                                                    <span>{t('nightsCount')}: <b className="text-slate-700">{fmt(livedOf(ty.key))}</b></span>
                                                    {rows[0]?.rate > 0 && <span>{t('tursborRate')}: <b className="text-slate-700">{fmt(rows[0].rate)}</b></span>}
                                                    {rows.length > 1 && <span className="text-slate-400">{t('rowsLabel')}: {rows.length}</span>}
                                                </div>
                                                {/* Как прислал портал — для сверки, если цифра выглядит не так */}
                                                <details className="mt-1.5">
                                                    <summary className="text-[11px] text-slate-400 cursor-pointer hover:text-slate-600">{t('asInPortal')}</summary>
                                                    <div className="mt-1 space-y-0.5">
                                                        {rows.map((r, i) => (
                                                            <div key={i} className="text-[11px] text-slate-500 flex gap-2 flex-wrap border-b border-slate-100 pb-0.5">
                                                                <span className="font-semibold text-slate-600">{r.hotel || r.company || '—'}</span>
                                                                <span>{t('guestsCount')} «{r.rawGuests}»</span>
                                                                <span>{t('nightsCount')} «{r.rawLived}»</span>
                                                                <span>{t('totalLower')} «{r.rawTotal}»</span>
                                                                <span className="text-slate-400">→ {fmt(r.total)}</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </details>
                                            </>
                                        )}
                                        {!err && rows.length === 0 && <div className="text-xs text-slate-400 mt-1">{t('noRecordsInPeriod')}</div>}
                                    </div>
                                );
                            })}
                            <div className="flex items-center justify-between pt-2 border-t-2 border-slate-200 text-base">
                                <span className="font-black text-slate-700">
                                    {t('total')} · {period.label}{typeKey !== 'all' && <span className="text-xs font-bold text-slate-400"> {t('onlySelectedType')}</span>}
                                </span>
                                <span className="font-black text-indigo-600 tabular-nums">{fmt(shownTotal)} {t('sum')}</span>
                            </div>
                            {typeKey !== 'all' && grand !== shownTotal && (
                                <div className="text-xs text-slate-500 text-right">{t('allTypesLabel')} <b>{fmt(grand)} {t('sum')}</b></div>
                            )}
                            {res.depositText && (
                                <div className="text-xs text-slate-500 bg-slate-100 rounded-lg px-2.5 py-1.5">{res.depositText}</div>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

// ─── Долг по турсбору и депозит портала (utils/portalAccount) ────────────────
const PortalAccount = ({ hostelId, lang }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    const [acc, setAcc] = useState(() => readAccount(hostelId));
    const [state, setState] = useState('');   // '' | 'loading' | 'need_login' | 'error'
    useEffect(() => {
        const on = (e) => { if (e.detail?.hostelId === hostelId) setAcc(readAccount(hostelId)); };
        window.addEventListener(ACCOUNT_EVENT, on);
        return () => window.removeEventListener(ACCOUNT_EVENT, on);
    }, [hostelId]);
    if (!window.electronAPI?.emehmonAccount) return null;
    const load = async () => {
        setState('loading');
        const r = await refreshAccount(hostelId);
        setState(r.status === 'ok' ? '' : r.status === 'need_login' ? 'need_login' : 'error');
    };
    const fmt = (n) => Math.round(n || 0).toLocaleString('ru-RU');
    const day = (s) => (s ? s.split('-').reverse().join('.') : '');
    const cells = acc ? [
        { k: 'overdue', label: t('accOverdue'), value: acc.current, bad: acc.current > 0, note: acc.penalty > 0 ? `${t('accPenalty')} ${fmt(acc.penalty)}` : '' },
        { k: 'due', label: t('accNext'), value: acc.expected, note: acc.dueDate ? `${t('accUntil')} ${day(acc.dueDate)}` : '' },
        { k: 'dep', label: t('accDeposit'), value: acc.deposit, bad: accountAlerts(acc, '').includes('deposit'), note: acc.months !== null ? t('accMonths').replace('{n}', acc.months) : '' },
    ].filter(c => c.value !== null) : [];
    return (
        <div className="mt-3 bg-white border border-slate-200 rounded-2xl px-4 py-3">
            <div className="flex items-center gap-3 flex-wrap">
                <div className="flex-1 min-w-0">
                    <div className="text-sm font-black text-slate-800">{t('accTitle')}</div>
                    <div className="text-xs text-slate-400">
                        {state === 'need_login' ? t('emaLoginLost') : state === 'error' ? t('fetchDataFailed')
                            : acc ? `${t('accAsOf')} ${new Date(acc.at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : t('accNever')}
                    </div>
                </div>
                <button onClick={load} disabled={state === 'loading'}
                    className="shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold disabled:opacity-50">
                    <RefreshCw size={14} className={state === 'loading' ? 'animate-spin' : ''} />
                    {state === 'loading' ? t('loading2') : t('update')}
                </button>
            </div>
            {cells.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 pt-3 border-t border-slate-100">
                    {cells.map(c => (
                        <div key={c.k} className="min-w-0">
                            <div className="text-xs text-slate-500">{c.label}</div>
                            <div className={`text-lg font-black tabular-nums ${c.bad ? 'text-rose-600' : 'text-slate-800'}`}>{fmt(c.value)} <span className="text-xs font-bold">{t('sum')}</span></div>
                            {c.note && <div className="text-xs text-slate-500">{c.note}</div>}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

// ─── Main ─────────────────────────────────────────────────────────────────────
const RegistrationsView = ({
    onNeedHistory,
    registrations = [],
    guests = [],
    cadastreRegs = [],
    emehmonList = [],
    emehmonHostelId = '',
    emehmonIgnore = null,   // скрытые супером (utils/emehmonIgnore) — подписка в useEmehmonAutomation
    emehmonDepartingIds = null,
    currentUser,
    lang,
    onRemove,
    onExtend,
    onDelete,
    onOpenRegister,
    onSyncEmehmon,
    emehmonSyncing = false,
    onRegisterEmehmon,
    onDepartEmehmon,
    onOpenGuest,
    users = [],
    emehmonSnapshot = { status: 'none', at: null },
    onEmehmonLogin,
    onRecalcAmounts,
    canAct = true,   // false — чужой филиал открыт на просмотр: пишем в него ничего нельзя
}) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    const isAdmin = currentUser?.role === 'admin' || currentUser?.role === 'super';
    const isSuper = currentUser?.role === 'super';
    const canEmehmon = !!window.electronAPI?.openEmehmon;
    const isDeparting = (g) => emehmonDepartingIds && typeof emehmonDepartingIds.has === 'function' && g.id && emehmonDepartingIds.has(g.id);

    const [screen, setScreen] = useState('home'); // home | remove | register | expiring | all | ok | hidden
    const [search, setSearch] = useState('');
    const [extendModal, setExtendModal] = useState(null);
    // Скрытые супером регистрации этого филиала: их нет ни в задачах, ни в
    // «Всё в порядке», и автомат их не выводит (useEmehmonAutomation).
    const ignoredHere = useMemo(() => emehmonIgnore?.[emehmonHostelId] || {}, [emehmonIgnore, emehmonHostelId]);
    const hidden = (g) => isEmehmonHidden(emehmonIgnore, emehmonHostelId, g);

    // ── Данные ──
    const normP = s => (s || '').replace(/\s/g, '').toUpperCase();
    // Кадастр — тоже регистрация; кто чей — один ответ на всю программу (utils/registrationStatus)
    const hasCadastre = (g) => !!validCadastreFor(g, cadastreRegs);   // истёкший кадастр — снова «Оформить»

    const enriched = useMemo(() => registrations.map(r => {
        const staff = users.find(u => u.id === r.staffId || u.login === r.staffId);
        return { ...r, computedStatus: getRegStatus(r), staffName: staff?.name || r.staffId };
    }), [registrations, users]);

    const expiredRegs  = useMemo(() => enriched.filter(r => r.computedStatus === 'expired' && !hidden(r)), [enriched, emehmonIgnore]); // eslint-disable-line
    const expiringRegs = useMemo(() => enriched.filter(r => r.computedStatus === 'expiring' && !hidden(r)), [enriched, emehmonIgnore]); // eslint-disable-line

    // Долговые записи (DEBT_ONLY) — не реальные проживающие, из статуса e-mehmon исключаем.
    const residents = useMemo(() => guests.filter(g => g.status === 'active' && g.roomId !== 'DEBT_ONLY'), [guests]);
    const registered = useMemo(() => residents.filter(g => g.emehmonReg && !hidden(g)), [residents, emehmonIgnore]); // eslint-disable-line
    // Нужно оформить: активные, без e-mehmon и без кадастра (кадастр = уже зарегистрирован по-другому)
    // «Направить в миграционную службу» (emehmonSkip) — решение принято, в задачах не держим
    const needRegister = useMemo(() => residents.filter(g => !g.emehmonReg && !g.emehmonSkip && !hasCadastre(g)), [residents, cadastreRegs]); // eslint-disable-line
    const inCadastre = useMemo(() => residents.filter(g => !g.emehmonReg && hasCadastre(g)), [residents, cadastreRegs]); // eslint-disable-line

    // ── Кого выводить из портала ─────────────────────────────────────────────
    // Источник правды — сам список e-mehmon (/listok). Всё, что есть в портале, но
    // НЕ живёт сейчас, нужно вывести: и незнакомые записи, и гости, которых уже
    // выселили. Раньше сверка шла со всеми гостями за всю историю, поэтому
    // выселенный «находился» в системе и в задачу не попадал вовсе.
    // Список получен именно из портала (а не «пусто, потому что не спросили»)
    const portalLoaded = emehmonSnapshot?.status === 'ok';
    // Сессии этого филиала нет — портал попросил вход (или не ответил)
    const needsEmehmonLogin = emehmonSnapshot?.status === 'need_login' || emehmonSnapshot?.status === 'error';

    const livingByPassport = useMemo(() => new Set(residents.map(g => normP(g.passport)).filter(Boolean)), [residents]);
    const livingByName     = useMemo(() => new Set(residents.map(g => normP(g.fullName)).filter(Boolean)), [residents]);

    const inPortalToRemove = useMemo(() => (!portalLoaded ? [] : (emehmonList || [])
        .filter(r => !((r.passport && livingByPassport.has(normP(r.passport))) ||
                       (r.name && livingByName.has(normP(r.name)))))
        .map(r => {
            // Нашего гостя отдаём целиком: у него есть id, комната и отметки e-mehmon.
            // Паспорт — надёжный ключ; по одному имени связываем, только если паспорта
            // нет ни у нас, ни в портале, иначе полный тёзка из архива подменит человека.
            const known = guests.find(g => g.status === 'checked_out' && (
                (r.passport && g.passport && normP(g.passport) === normP(r.passport)) ||
                (!r.passport && !g.passport && r.name && g.fullName && normP(g.fullName) === normP(r.name))
            ));
            if (known) return { ...known, _inPortal: true };
            return {
                passport: r.passport, fullName: r.displayName || r.name, country: r.country,
                roomNumber: r.room, days: r.days, hostelId: emehmonHostelId, _orphan: true,
            };
        })), [portalLoaded, emehmonList, guests, livingByPassport, livingByName, emehmonHostelId]);

    const departedInPortal = useMemo(() => inPortalToRemove.filter(g => !g._orphan && !hidden(g)), [inPortalToRemove, emehmonIgnore]); // eslint-disable-line
    const orphans          = useMemo(() => inPortalToRemove.filter(g =>  g._orphan && !hidden(g)), [inPortalToRemove, emehmonIgnore]); // eslint-disable-line
    // Незнакомая строка портала может оказаться давно выехавшим гостем: без истории
    // он выглядел бы «нет в программе». Проверяем по всей истории, только когда такие есть.
    useEffect(() => { if (orphans.length > 0) onNeedHistory?.(); }, [orphans.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
    const ignoredList      = useMemo(() => Object.entries(ignoredHere).map(([key, v]) => ({ key, ...v }))
        .sort((a, b) => String(b.at).localeCompare(String(a.at))), [ignoredHere]);

    // Запасной список — когда портал недоступен (веб-версия, нет сессии e-mehmon):
    // судим по своим отметкам. Записи старше STALE_TASK_DAYS не показываем, иначе
    // копятся гости из далёкого прошлого, которых портал давно закрыл сам.
    const departedNotRemoved = useMemo(() => portalLoaded ? [] : guests.filter(g =>
        g.status === 'checked_out' && g.emehmonReg && !g.emehmonOut && !isStaleSince(g.checkOutDate) && !hidden(g)),
        [guests, portalLoaded, emehmonIgnore]); // eslint-disable-line

    const archivedCount = useMemo(() => {
        if (portalLoaded) return 0;   // портал показывает реальное положение дел
        const departedOld = guests.filter(g =>
            g.status === 'checked_out' && g.emehmonReg && !g.emehmonOut && isStaleSince(g.checkOutDate)).length;
        const regsOld = enriched.filter(r => r.computedStatus === 'archived').length;
        return departedOld + regsOld;
    }, [guests, enriched, portalLoaded]);

    const toDepart = useMemo(() => [...departedInPortal, ...departedNotRemoved, ...orphans],
        [departedInPortal, departedNotRemoved, orphans]);

    const removeCount = toDepart.length + expiredRegs.length;

    // Листы убытия за неделю — короткий путь к печати без поиска гостя:
    // автомат снял их в PDF при выводе (utils/emehmonDeparture.js), открыть
    // и отдать гостю можно из карточки. На главном экране, а не внутри
    // «Вывести»: та плитка при нуле выключена, а ноль — ровно момент, когда
    // всех только что вывели и лист нужен.
    const recentSheets = useMemo(() => {
        const since = Date.now() - 7 * 86400e3;
        return guests
            .filter(g => g.emehmonSheet && (g.emehmonSheet.file || g.emehmonSheet.url) && g.emehmonSheet.at && new Date(g.emehmonSheet.at).getTime() >= since)
            .sort((a, b) => String(b.emehmonSheet.at).localeCompare(String(a.emehmonSheet.at)))
            .slice(0, 12);
    }, [guests]);

    // ── Поиск по всем регистрациям ──
    const searched = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return enriched;
        return enriched.filter(r =>
            r.fullName?.toLowerCase().includes(q) ||
            r.passport?.toLowerCase().includes(q) ||
            r.phone?.includes(q));
    }, [enriched, search]);

    const handleExtendSubmit = (extData) => {
        if (extendModal) { onExtend(extendModal, extData); setExtendModal(null); }
    };

    // ── Кнопки-действия для строк ──
    const departBtn = (g) => canAct && canEmehmon && (
        <BigBtn color="rose" onClick={() => onDepartEmehmon?.(g)} disabled={isDeparting(g)}>
            <Plane size={16} className={isDeparting(g) ? 'animate-pulse' : ''} />
            {isDeparting(g) ? t('removing') : t('removeShort')}
        </BigBtn>
    );

    // «Скрыть» — только супер и только в своём филиале (canAct). Правило базы
    // пускает на запись settings/emehmonIgnore тоже только супера.
    const hideBtn = (g) => isSuper && canAct && (
        <BigBtn color="gray" onClick={() => ignoreEmehmonRow(emehmonHostelId, g, currentUser?.login || currentUser?.name).catch(e => console.warn('[emehmonIgnore]', e.message))}>
            <EyeOff size={15} /> {t('emIgnoreBtn')}
        </BigBtn>
    );

    const regRowInfo = (r) => {
        const dl = getDaysLeft(r.endDate);
        const status = r.computedStatus;
        const when = status === 'expired' ? `❗ ${t('expiredDaysAgo').replace('{n}', Math.abs(dl))}`
            : status === 'archived' ? `🗄 ${t('archivedExpiredDaysAgo').replace('{n}', Math.abs(dl))}`
            : status === 'expiring' ? (dl === 0 ? `⏰ ${t('lastDayToday')}` : `⏰ ${t('daysLeftShort').replace('{n}', dl)}`)
            : status === 'removed' ? `✓ ${t('removedMark')}`
            : t('untilDate').replace('{date}', r.endDate);
        const cls = status === 'expired' ? 'text-rose-600' : status === 'expiring' ? 'text-amber-600' : (status === 'removed' || status === 'archived') ? 'text-slate-400' : 'text-emerald-600';
        return <span className={cls}>{when}</span>;
    };

    // ── Плитка задачи на главном экране ──
    const TaskTile = ({ emoji, count, title, hint, color, target, disabled }) => {
        const colors = {
            rose:    { ring: 'border-rose-200 hover:border-rose-400', num: 'text-rose-600', badge: 'bg-rose-500' },
            amber:   { ring: 'border-amber-200 hover:border-amber-400', num: 'text-amber-600', badge: 'bg-amber-500' },
            indigo:  { ring: 'border-indigo-200 hover:border-indigo-400', num: 'text-indigo-600', badge: 'bg-indigo-500' },
            emerald: { ring: 'border-emerald-200 hover:border-emerald-400', num: 'text-emerald-600', badge: 'bg-emerald-500' },
        }[color];
        return (
            <button onClick={() => !disabled && setScreen(target)} disabled={disabled}
                className={`relative bg-white border-2 rounded-3xl p-5 text-left shadow-sm transition-all duration-200 active:scale-[0.98]
                    ${disabled ? 'opacity-60 cursor-default border-slate-200' : `${colors.ring} hover:shadow-lg hover:-translate-y-0.5 cursor-pointer`}`}>
                <div className="flex items-start justify-between">
                    <span className="text-4xl">{emoji}</span>
                    <span className={`text-4xl font-black ${count > 0 ? colors.num : 'text-slate-300'}`}>{count}</span>
                </div>
                <p className="text-base font-black text-slate-800 mt-3 leading-tight">{title}</p>
                <p className="text-sm text-slate-400 mt-1 leading-snug">{hint}</p>
                {!disabled && (
                    <span className="absolute bottom-4 right-4 text-slate-300"><ChevronRight size={20} /></span>
                )}
            </button>
        );
    };

    // ── Шапка внутреннего экрана с большой кнопкой «Назад» ──
    const ScreenHeader = ({ title, emoji }) => (
        <div className="flex items-center gap-3 mb-4">
            <button onClick={() => setScreen('home')}
                className="flex items-center gap-1.5 px-4 py-3 rounded-xl bg-white border-2 border-slate-200 hover:border-slate-400 text-slate-600 text-sm font-black shadow-sm transition-all active:scale-95">
                <ChevronLeft size={18} /> {t('back')}
            </button>
            <h2 className="text-xl font-black text-slate-800">{emoji} {title}</h2>
        </div>
    );

    const guestLine = (g) => [g.roomNumber ? `${t('room')} ${g.roomNumber}` : '', g.passport || ''].filter(Boolean).join(' · ');

    return (
        <div className="min-h-full bg-slate-50">
            <div className="max-w-[1320px] mx-auto px-3 md:px-5 py-4">

                {/* ═══ ГЛАВНЫЙ ЭКРАН ═══ */}
                {screen === 'home' && (
                    <>
                        {/* Заголовок + главные кнопки */}
                        <div className="flex items-center justify-between gap-3 flex-wrap md:flex-nowrap mb-5">
                            <div className="flex items-center gap-3 min-w-0">
                                <span className="shrink-0 w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-500 flex items-center justify-center shadow-md shadow-indigo-200">
                                    <ClipboardCheck size={22} className="text-white" />
                                </span>
                                <div>
                                    {/* Экран всегда про один филиал — чей список портала открыт.
                                        Тому, кто переключает хостелы, пишем, какой именно */}
                                    <h1 className="text-xl font-black text-slate-800">
                                        E-mehmon
                                        {isAdmin && emehmonHostelId && (
                                            <span className="ml-2 text-sm font-bold text-slate-400">
                                                · {hostelNameOf(emehmonHostelId, lang)}
                                            </span>
                                        )}
                                    </h1>
                                    {/* Неприметная отметка сессии филиала: если входа нет —
                                        рядом появляется маленькая кнопка «Войти» */}
                                    <div className="flex items-center gap-1.5 text-sm text-slate-400">
                                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                            emehmonSyncing ? 'bg-indigo-400 animate-pulse'
                                            : portalLoaded ? 'bg-emerald-400'
                                            : needsEmehmonLogin ? 'bg-amber-400' : 'bg-slate-300'}`} />
                                        <span>
                                            {emehmonSyncing ? t('checking')
                                                : portalLoaded ? `${t('connected')}${emehmonSnapshot?.at ? ` · ${minutesAgo(emehmonSnapshot.at, t)}` : ''}`
                                                : needsEmehmonLogin ? t('noPortalLogin')
                                                : t('guestRegistration')}
                                        </span>
                                        {!canAct && (
                                            <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-500 text-[11px] font-black">
                                                {t('viewOnly')}
                                            </span>
                                        )}
                                        {needsEmehmonLogin && onEmehmonLogin && (
                                            <button onClick={onEmehmonLogin}
                                                className="ml-0.5 px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-[11px] font-black hover:bg-amber-100 transition-colors">
                                                {t('signIn')}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 flex-wrap md:flex-nowrap md:shrink-0 whitespace-nowrap">
                                {onSyncEmehmon && (
                                    <button onClick={onSyncEmehmon} disabled={emehmonSyncing}
                                        className="flex items-center gap-2 px-3 lg:px-4 py-3 rounded-xl bg-white border-2 border-slate-200 hover:border-indigo-300 text-slate-600 text-sm font-black shadow-sm transition-all active:scale-95 disabled:opacity-50">
                                        <RefreshCw size={16} className={emehmonSyncing ? 'animate-spin' : ''} />
                                        {emehmonSyncing ? t('checking') : t('update')}
                                    </button>
                                )}
                                {canAct && onRecalcAmounts && (
                                    <button onClick={onRecalcAmounts}
                                        title={t('recalcAmountsTitle')}
                                        className="flex items-center gap-2 px-3 lg:px-4 py-3 rounded-xl bg-white border-2 border-slate-200 hover:border-emerald-300 text-slate-600 text-sm font-black shadow-sm transition-all active:scale-95">
                                        <Calculator size={16} /> {t('amounts')}
                                    </button>
                                )}
                                {canAct && (
                                    <button onClick={onOpenRegister}
                                        className="flex items-center gap-2 px-4 lg:px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-black shadow-md shadow-indigo-200 transition-all active:scale-95">
                                        <Plus size={18} /> {t('registerGuest')}
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Плитки задач */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <TaskTile emoji="✈️" count={removeCount} color="rose" target="remove"
                                title={t('removeFromEmehmon')}
                                hint={removeCount > 0 ? t('removeHintActive') : t('nobodyToRemove')}
                                disabled={removeCount === 0} />
                            <TaskTile emoji="📝" count={needRegister.length} color="indigo" target="register"
                                title={t('registerTask')}
                                hint={needRegister.length > 0 ? t('registerHintActive') : t('allResidentsRegistered')}
                                disabled={needRegister.length === 0} />
                            <TaskTile emoji="⏰" count={expiringRegs.length} color="amber" target="expiring"
                                title={t('expiringSoon')}
                                hint={expiringRegs.length > 0 ? t('expiringHintActive') : t('nothingExpiring')}
                                disabled={expiringRegs.length === 0} />
                            <TaskTile emoji="✅" count={registered.length + inCadastre.length} color="emerald" target="ok"
                                title={t('allGood')}
                                hint={t('registeredAndLiving')}
                                disabled={registered.length + inCadastre.length === 0} />
                        </div>

                        {/* Скрытые — только супер; ссылка с главного, потому что при пустом
                            «Вывести» плитка выключена и до списка иначе не добраться */}
                        {isSuper && ignoredList.length > 0 && (
                            <button type="button" onClick={() => setScreen('hidden')}
                                className="mt-3 flex items-center gap-1.5 text-sm font-bold text-slate-400 hover:text-slate-600">
                                <EyeOff size={14} /> {t('emIgnoredTitle').replace('{n}', ignoredList.length)} <ChevronRight size={14} />
                            </button>
                        )}

                        {/* Листы убытия за неделю: открыть карточку — печать и ссылка гостю */}
                        {recentSheets.length > 0 && (
                            <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-3">
                                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-2">{t('emsRecent')}</div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                                    {recentSheets.map(g => (
                                        <button key={g.id} type="button" onClick={onOpenGuest ? () => onOpenGuest(g) : undefined}
                                            title={t('emsRecentHint')}
                                            className="flex items-center gap-2 min-w-0 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700">
                                            <FileText size={14} className="shrink-0" />
                                            <span className="truncate flex-1 text-left">{g.fullName}</span>
                                            <span className="shrink-0 text-slate-400 tabular-nums">{new Date(g.emehmonSheet.at).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Итог задекларированных сумм — сверка с налоговой */}
                        <TaxTotals guests={guests} lang={lang} onNeedHistory={onNeedHistory} />

                        <PortalAccount key={`acc-${emehmonHostelId}`} hostelId={emehmonHostelId} lang={lang} />

                        {/* Турсбор к оплате — с портала e-mehmon (сессия своего филиала) */}
                        {/* key по филиалу: при переключении панель перемонтируется, иначе
                            на экране остаются цифры турсбора прошлого хостела */}
                        <TursborPanel key={emehmonHostelId} hostelId={emehmonHostelId} lang={lang} />

                        {/* Поиск по всем регистрациям */}
                        <div className="mt-6">
                            <div className="relative">
                                <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    className="w-full pl-11 pr-4 py-3.5 bg-white border-2 border-slate-200 rounded-2xl text-base font-semibold focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none shadow-sm"
                                    placeholder={t('searchGuestByNamePassport')}
                                    value={search}
                                    onChange={e => setSearch(e.target.value)}
                                />
                                {search && (
                                    <button onClick={() => setSearch('')} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"><X size={18} /></button>
                                )}
                            </div>

                            {/* Результаты поиска сразу под полем */}
                            {search.trim() && (
                                <div className="mt-3 space-y-2">
                                    {searched.length === 0 && <p className="text-center text-slate-400 text-sm py-6">{t('nobodyFound')}</p>}
                                    {searched.slice(0, 10).map(r => (
                                        <PersonRow key={r.id} lang={lang}
                                            flag={<Flag country={r.country} />}
                                            name={r.fullName}
                                            line2={`${r.passport || ''} · ${r.startDate} → ${r.endDate}`}
                                            line3={regRowInfo(r)}
                                            actions={<>
                                                {r.computedStatus !== 'removed' && (
                                                    canAct && <BigBtn color="indigo" onClick={() => setExtendModal(r)}><RefreshCw size={15} /> {t('extend')}</BigBtn>
                                                )}
                                                {(r.computedStatus === 'expired' || r.computedStatus === 'expiring' || r.computedStatus === 'archived') && (
                                                    canAct && <BigBtn color="rose" onClick={() => onRemove(r)}><UserX size={15} /> {t('removeShort')}</BigBtn>
                                                )}
                                            </>} />
                                    ))}
                                </div>
                            )}

                            {!search.trim() && (
                                <button onClick={() => setScreen('all')}
                                    className="mt-3 w-full flex items-center justify-between px-5 py-4 rounded-2xl bg-white border-2 border-slate-200 hover:border-slate-400 text-slate-700 shadow-sm transition-all active:scale-[0.99]">
                                    <span className="text-base font-black">📋 {t('allRegistrations')}</span>
                                    <span className="flex items-center gap-2 text-sm text-slate-400 font-bold">{enriched.length} <ChevronRight size={18} /></span>
                                </button>
                            )}
                        </div>
                    </>
                )}

                {/* ═══ ЭКРАН: ВЫВЕСТИ ═══ */}
                {screen === 'remove' && (
                    <>
                        <ScreenHeader emoji="✈️" title={t('removeFromEmehmon')} />
                        {/* Откуда взят список — чтобы наши отметки не читались как данные портала */}
                        {portalLoaded ? (
                            <p className="text-sm text-slate-400 -mt-1 mb-3">
                                ✅ {t('byEmehmonList')}{emehmonSnapshot?.at ? `, ${t('updated')} ${minutesAgo(emehmonSnapshot.at, t)}` : ''}.
                                {' '}{t('removeListHintOk')}
                            </p>
                        ) : (
                            <p className="text-sm text-amber-600 -mt-1 mb-3">
                                ⚠️ {t('emehmonListNotLoaded')}{emehmonSnapshot?.status === 'need_login' ? ` — ${t('needPortalLogin')}` : ''}.
                                {' '}{t('removeListHintFallback')}
                            </p>
                        )}
                        {archivedCount > 0 && (
                            <p className="text-sm text-slate-400 -mt-1 mb-3">
                                🗄 {t('archivedHidden').replace('{n}', archivedCount).replace('{days}', STALE_TASK_DAYS)}
                            </p>
                        )}
                        {removeCount === 0 ? <AllDone text={t('nobodyToRemove')} lang={lang} /> : (
                            <>
                                {/* Массовый вывод одним нажатием */}
                                {canAct && canEmehmon && toDepart.length > 1 && (
                                    <button
                                        onClick={() => onDepartEmehmon?.(toDepart)}
                                        className="w-full mb-4 flex items-center justify-center gap-2 py-4 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-base font-black shadow-md shadow-rose-200 transition-all active:scale-[0.99]">
                                        <Plane size={20} /> {t('removeAllAtOnce').replace('{n}', toDepart.length)}
                                    </button>
                                )}

                                {(departedInPortal.length + departedNotRemoved.length) > 0 && (
                                    <>
                                        <GroupTitle emoji="🏠">
                                            {portalLoaded ? t('checkedOutRemoveThem') : t('checkedOutOurMarks')}
                                        </GroupTitle>
                                        <div className="space-y-2">
                                            {[...departedInPortal, ...departedNotRemoved].map(g => (
                                                <PersonRow key={g.id} tone="rose" lang={lang}
                                                    flag={<Flag country={g.country} />}
                                                    name={g.fullName}
                                                    line2={guestLine(g)}
                                                    line3={g.checkOutDate
                                                        ? <span className="text-rose-600">{t('stillInEmehmon').replace('{date}', new Date(g.checkOutDate).toLocaleDateString('ru-RU'))}</span>
                                                        : null}
                                                    onClick={onOpenGuest ? () => onOpenGuest(g) : undefined}
                                                    actions={<>{departBtn(g)}{hideBtn(g)}</>} />
                                            ))}
                                        </div>
                                    </>
                                )}

                                {expiredRegs.length > 0 && (
                                    <>
                                        <GroupTitle emoji="❗">{t('registrationExpired')}</GroupTitle>
                                        <div className="space-y-2">
                                            {expiredRegs.map(r => (
                                                <PersonRow key={r.id} tone="rose" lang={lang}
                                                    flag={<Flag country={r.country} />}
                                                    name={r.fullName}
                                                    line2={`${r.passport || ''} · ${t('untilDate').replace('{date}', r.endDate)}`}
                                                    line3={regRowInfo(r)}
                                                    actions={<>
                                                        {canAct && <BigBtn color="indigo" onClick={() => setExtendModal(r)}><RefreshCw size={15} /> {t('extend')}</BigBtn>}
                                                        {canAct && <BigBtn color="rose" onClick={() => onRemove(r)}><UserX size={15} /> {t('removeShort')}</BigBtn>}
                                                        {hideBtn(r)}
                                                    </>} />
                                            ))}
                                        </div>
                                    </>
                                )}

                                {orphans.length > 0 && (
                                    <>
                                        <GroupTitle emoji="❓">{t('inEmehmonNotInApp')}</GroupTitle>
                                        <div className="space-y-2">
                                            {orphans.map((g, i) => (
                                                <PersonRow key={g.passport || i} lang={lang}
                                                    flag={<Flag country={g.country} />}
                                                    name={g.fullName}
                                                    line2={guestLine(g)}
                                                    actions={<>{departBtn(g)}{hideBtn(g)}</>} />
                                            ))}
                                        </div>
                                    </>
                                )}
                            </>
                        )}

                    </>
                )}

                {/* ═══ ЭКРАН: СКРЫТЫЕ (только супер) ═══ */}
                {screen === 'hidden' && isSuper && (
                    <>
                        <ScreenHeader emoji="🙈" title={t('emIgnoredTitle').replace('{n}', ignoredList.length)} />
                        <p className="text-sm text-slate-400 -mt-1 mb-3">{t('emHiddenHint')}</p>
                        {ignoredList.length === 0 ? <AllDone text={t('emHiddenEmpty')} lang={lang} /> : (
                            <div className="space-y-2">
                                {ignoredList.map(r => (
                                    <PersonRow key={r.key} tone="white" lang={lang}
                                        flag={<EyeOff size={20} className="text-slate-400" />}
                                        name={r.name || r.passport}
                                        line2={[r.passport, r.at ? new Date(r.at).toLocaleDateString('ru-RU') : '', r.by].filter(Boolean).join(' · ')}
                                        actions={canAct && (
                                            <BigBtn color="gray" onClick={() => unignoreEmehmonRow(emehmonHostelId, r.key).catch(e => console.warn('[emehmonIgnore]', e.message))}>
                                                <Undo2 size={15} /> {t('emUnignoreBtn')}
                                            </BigBtn>
                                        )} />
                                ))}
                            </div>
                        )}
                    </>
                )}

                {/* ═══ ЭКРАН: ОФОРМИТЬ ═══ */}
                {screen === 'register' && (
                    <>
                        <ScreenHeader emoji="📝" title={t('registerTask')} />
                        <p className="text-sm text-slate-400 -mt-1 mb-3">{t('registerScreenHint')}</p>
                        {needRegister.length === 0 ? <AllDone text={t('allResidentsRegistered')} lang={lang} /> : (
                            <div className="space-y-2">
                                {needRegister.map(g => (
                                    <PersonRow key={g.id} lang={lang}
                                        tone={(g.emehmonRegError || (g.kppSituation && !g.kppSituationDecision)) ? 'rose' : 'white'}
                                        flag={<Flag country={g.country} />}
                                        name={g.fullName}
                                        line2={guestLine(g)}
                                        line3={g.emehmonRegError
                                            ? <span className="text-rose-600">⚠️ {g.emehmonRegError}</span>
                                            : (g.kppSituation && !g.kppSituationDecision)
                                                ? <span className="text-rose-600">🚨 {t('kppSituationBadge')}</span>
                                                : g.emehmonRegNote
                                                    ? <span className="text-amber-700">🛏 {g.emehmonRegNote}</span>
                                                    : g.emehmonLastTry
                                                        ? <span className="text-amber-700">⏳ {t('emsLastTry').replace('{status}', t('emsTry_' + g.emehmonLastTry.status) !== 'emsTry_' + g.emehmonLastTry.status ? t('emsTry_' + g.emehmonLastTry.status) : g.emehmonLastTry.status).replace('{n}', g.emehmonLastTry.n || 1)}</span>
                                                        : null}
                                        onClick={onOpenGuest ? () => onOpenGuest(g) : undefined}
                                        actions={canAct && canEmehmon && onRegisterEmehmon && (
                                            <BigBtn color="indigo" onClick={() => onRegisterEmehmon(g)}>
                                                <Plus size={16} /> {t('processBtn')}
                                            </BigBtn>
                                        )} />
                                ))}
                            </div>
                        )}
                    </>
                )}

                {/* ═══ ЭКРАН: СКОРО ИСТЕКАЮТ ═══ */}
                {screen === 'expiring' && (
                    <>
                        <ScreenHeader emoji="⏰" title={t('expiringSoon')} />
                        {expiringRegs.length === 0 ? <AllDone text={t('nothingExpiring')} lang={lang} /> : (
                            <div className="space-y-2">
                                {expiringRegs.map(r => (
                                    <PersonRow key={r.id} tone="amber" lang={lang}
                                        flag={<Flag country={r.country} />}
                                        name={r.fullName}
                                        line2={`${r.passport || ''} · ${t('untilDate').replace('{date}', r.endDate)}`}
                                        line3={regRowInfo(r)}
                                        actions={<>
                                            {canAct && <BigBtn color="indigo" onClick={() => setExtendModal(r)}><RefreshCw size={15} /> {t('extend')}</BigBtn>}
                                            {canAct && <BigBtn color="rose" onClick={() => onRemove(r)}><UserX size={15} /> {t('removeShort')}</BigBtn>}
                                            {hideBtn(r)}
                                        </>} />
                                ))}
                            </div>
                        )}
                    </>
                )}

                {/* ═══ ЭКРАН: ВСЁ В ПОРЯДКЕ ═══ */}
                {screen === 'ok' && (
                    <>
                        <ScreenHeader emoji="✅" title={t('allGood')} />
                        {registered.length > 0 && (
                            <>
                                <GroupTitle emoji="🌐">{t('registeredInEmehmonGroup')}</GroupTitle>
                                <div className="space-y-2">
                                    {registered.map(g => (
                                        <PersonRow key={g.id} tone="emerald" lang={lang}
                                            flag={<Flag country={g.country} />}
                                            name={g.fullName}
                                            line2={guestLine(g)}
                                            onClick={onOpenGuest ? () => onOpenGuest(g) : undefined}
                                            actions={<>{hideBtn(g)}<CheckCircle2 size={22} className="text-emerald-500" /></>} />
                                    ))}
                                </div>
                            </>
                        )}
                        {inCadastre.length > 0 && (
                            <>
                                <GroupTitle emoji="🏠">{t('registeredInCadastre')}</GroupTitle>
                                <div className="space-y-2">
                                    {inCadastre.map(g => (
                                        <PersonRow key={g.id} tone="emerald" lang={lang}
                                            flag={<Flag country={g.country} />}
                                            name={g.fullName}
                                            line2={guestLine(g)}
                                            onClick={onOpenGuest ? () => onOpenGuest(g) : undefined}
                                            actions={<span className="text-sm font-black text-indigo-600">🏠 {t('cadastreBadge')}</span>} />
                                    ))}
                                </div>
                            </>
                        )}
                        {registered.length + inCadastre.length === 0 && <AllDone text={t('nobodyYet')} lang={lang} />}
                    </>
                )}

                {/* ═══ ЭКРАН: ВСЕ РЕГИСТРАЦИИ ═══ */}
                {screen === 'all' && (
                    <>
                        <ScreenHeader emoji="📋" title={t('allRegistrations')} />
                        <div className="relative mb-3">
                            <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                className="w-full pl-11 pr-4 py-3 bg-white border-2 border-slate-200 rounded-2xl text-base font-semibold focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none shadow-sm"
                                placeholder={t('findShort')}
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                            />
                        </div>
                        {searched.length === 0 ? <AllDone text={t('noRegistrations')} lang={lang} /> : (
                            <div className="space-y-2">
                                {searched.map(r => (
                                    <PersonRow key={r.id} lang={lang}
                                        tone={r.computedStatus === 'expired' ? 'rose' : r.computedStatus === 'expiring' ? 'amber' : 'white'}
                                        flag={<Flag country={r.country} />}
                                        name={r.fullName}
                                        line2={`${r.passport || ''} · ${r.startDate} → ${r.endDate} · ${(r.amount || 0).toLocaleString()} ${t('sum')}${r.staffName ? ` · ${r.staffName}` : ''}`}
                                        line3={regRowInfo(r)}
                                        actions={<>
                                            {r.computedStatus !== 'removed' && (
                                                canAct && <BigBtn color="indigo" onClick={() => setExtendModal(r)}><RefreshCw size={15} /> {t('extend')}</BigBtn>
                                            )}
                                            {(r.computedStatus === 'expired' || r.computedStatus === 'expiring') && (
                                                canAct && <BigBtn color="rose" onClick={() => onRemove(r)}><UserX size={15} /> {t('removeShort')}</BigBtn>
                                            )}
                                            {isAdmin && (
                                                <button onClick={() => onDelete(r)} title={t('deleteRecord')}
                                                    className="p-3 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-all active:scale-95">
                                                    <Trash2 size={16} />
                                                </button>
                                            )}
                                        </>} />
                                ))}
                            </div>
                        )}
                    </>
                )}

            </div>

            {/* Продление */}
            {extendModal && (
                <ExtendModal reg={extendModal} lang={lang}
                    onClose={() => setExtendModal(null)} onSubmit={handleExtendSubmit} />
            )}
        </div>
    );
};

// Перерисовка — только когда поменялись данные экрана (см. UI/stableView.jsx)
export default stableView(RegistrationsView);
