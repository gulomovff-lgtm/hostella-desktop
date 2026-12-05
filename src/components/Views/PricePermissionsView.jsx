import React, { useState, useMemo } from 'react';
import { Search, Trash2, Plus, ShieldCheck, X, UserPlus } from 'lucide-react';
import TRANSLATIONS from '../../constants/translations';

const norm = (p) => (p || '').replace(/\s/g, '').toUpperCase();
const fmtDate = (iso) => iso ? new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

const inputCls = 'w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 transition';

/**
 * PricePermissionsView — список клиентов с разрешением на понижение цены.
 * Видно у кого есть «добро», можно добавить вручную и убрать.
 */
const PricePermissionsView = ({ whitelist = [], clients = [], guests = [], onGrant, onRevoke, lang = 'ru' }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    const [search, setSearch] = useState('');
    const [picked, setPicked] = useState(null);
    const [price, setPrice] = useState('');
    const [listSearch, setListSearch] = useState('');
    const [confirmId, setConfirmId] = useState(null); // «Убрать?» прямо в строке — без случайного удаления

    const wlKeys = useMemo(() => new Set(whitelist.map(w => norm(w.passport || w.id))), [whitelist]);

    // Уже одобренные ранее (флаг на госте), но ещё не в списке — для добавления одной кнопкой
    const alreadyApproved = useMemo(() => {
        const byPass = new Map();
        guests.forEach(g => {
            if (!g.priceReductionAllowed && !(parseInt(g.approvedPrice) > 0)) return;
            if (!g.passport) return;
            const key = norm(g.passport);
            if (wlKeys.has(key)) return; // уже в списке
            const price = parseInt(g.approvedPrice) || parseInt(g.pricePerNight) || 0;
            const prev = byPass.get(key);
            // берём запись с самой свежей датой заезда
            if (!prev || new Date(g.checkInDate || 0) > new Date(prev.checkInDate || 0)) {
                byPass.set(key, { passport: g.passport, fullName: g.fullName || '', price, checkInDate: g.checkInDate });
            }
        });
        return [...byPass.values()].sort((a, b) => (a.fullName || '').localeCompare(b.fullName || ''));
    }, [guests, wlKeys]);

    // Кандидаты для добавления — клиенты с паспортом, которых ещё нет в списке
    const candidates = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return [];
        return clients
            .filter(c => c.passport && !wlKeys.has(norm(c.passport)))
            .filter(c => (c.fullName || '').toLowerCase().includes(q) || (c.passport || '').toLowerCase().includes(q))
            .slice(0, 8);
    }, [clients, search, wlKeys]);

    const shownList = useMemo(() => {
        const q = listSearch.trim().toLowerCase();
        const sorted = [...whitelist].sort((a, b) => new Date(b.addedAt || 0) - new Date(a.addedAt || 0));
        if (!q) return sorted;
        return sorted.filter(w => (w.name || '').toLowerCase().includes(q) || (w.passport || '').toLowerCase().includes(q));
    }, [whitelist, listSearch]);

    const submitGrant = () => {
        if (!picked) return;
        onGrant?.(picked, parseInt(price) || 0);
        setPicked(null); setSearch(''); setPrice('');
    };

    return (
        <div className="space-y-4 animate-in fade-in pb-20">
            {/* Шапка в одну строку: название, счётчик и поиск по списку (владелец 06.12.2026: «сделай удобнее») */}
            <div className="pg-head">
                <div className="flex items-center gap-3 min-w-0">
                    <span className="pg-tile"><ShieldCheck size={19} /></span>
                    <div className="min-w-0">
                        <h1 className="pg-title">{t('ppTitle')}</h1>
                        <p className="pg-sub">{t('ppSubtitle').replace('{n}', whitelist.length)}</p>
                    </div>
                </div>
                {whitelist.length > 0 && (
                    <div className="relative ml-auto w-full sm:w-64">
                        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input className={`${inputCls} pl-9`} placeholder={t('search')} value={listSearch} onChange={e => setListSearch(e.target.value)} />
                    </div>
                )}
            </div>

            {/* Добавить вручную — одной строкой: клиент → цена → «Добавить» (Enter тоже добавляет) */}
            <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center gap-2.5">
                    <span className="text-xs font-bold text-slate-600 uppercase flex items-center gap-1.5 shrink-0 md:w-40"><UserPlus size={14} className="text-teal-500" /> {t('ppAddManual')}</span>
                    {!picked ? (
                        <div className="relative flex-1 min-w-0">
                            <Search size={15} className="absolute left-3 top-[21px] -translate-y-1/2 text-slate-400" />
                            <input className={`${inputCls} pl-9`} placeholder={t('ppSearchClient')} value={search} onChange={e => setSearch(e.target.value)} />
                            {search && candidates.length > 0 && (
                                <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl overflow-hidden max-h-60 overflow-y-auto shadow-lg">
                                    {candidates.map(c => (
                                        <button key={c.id} onClick={() => { setPicked(c); setSearch(''); }}
                                            className="w-full text-left px-3 py-2.5 text-sm hover:bg-teal-50 transition-colors border-b border-slate-50 last:border-0 flex items-center justify-between gap-3">
                                            <span className="font-bold text-slate-700 truncate">{c.fullName || '—'}</span>
                                            <span className="text-[11px] text-slate-400 font-mono shrink-0">{c.passport}</span>
                                        </button>
                                    ))}
                                </div>
                            )}
                            {search && candidates.length === 0 && <p className="text-[11px] text-slate-400 mt-1 px-1">{t('ppNotFoundOrInList')}</p>}
                        </div>
                    ) : (
                        <div className="flex-1 min-w-0 flex items-center justify-between gap-2 bg-teal-50 border border-teal-200 rounded-xl px-3 py-2">
                            <span className="min-w-0 flex items-baseline gap-2">
                                <span className="font-bold text-teal-800 text-sm truncate">{picked.fullName || '—'}</span>
                                <span className="text-[11px] text-teal-600 font-mono shrink-0">{picked.passport}</span>
                            </span>
                            <button onClick={() => setPicked(null)} className="p-1 text-slate-400 hover:text-slate-600 rounded-full"><X size={15} /></button>
                        </div>
                    )}
                    <input type="number" className={`${inputCls} md:w-48`} placeholder={t('ppAgreedPrice').split(' (')[0] + ', ' + t('sum')} title={t('ppAgreedPrice')}
                        value={price} onChange={e => setPrice(e.target.value)} onWheel={e => e.target.blur()}
                        onKeyDown={e => { if (e.key === 'Enter') submitGrant(); }} />
                    <button onClick={submitGrant} disabled={!picked} className="pg-primary justify-center shrink-0">
                        <Plus size={16} /> {t('ppAddToList')}
                    </button>
                </div>
            </div>

            {/* Уже одобренные ранее, но не в списке */}
            {alreadyApproved.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 shadow-sm space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p className="text-xs font-bold text-amber-700 uppercase">{t('ppAlreadyApproved').replace('{n}', alreadyApproved.length)}</p>
                        <button onClick={() => alreadyApproved.forEach(g => onGrant?.(g, g.price))}
                            className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white flex items-center gap-1 active:scale-95 transition-all">
                            <Plus size={13} /> {t('ppAddAll')}
                        </button>
                    </div>
                    <div className="space-y-1.5 max-h-72 overflow-y-auto">
                        {alreadyApproved.map(g => (
                            <div key={norm(g.passport)} className="flex items-center gap-3 bg-white rounded-xl px-3 py-2 border border-amber-100">
                                <div className="flex-1 min-w-0">
                                    <div className="font-bold text-slate-700 text-sm truncate">{g.fullName || '—'}</div>
                                    <div className="text-[11px] text-slate-400 flex items-center gap-2 flex-wrap">
                                        <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">{g.passport}</span>
                                        {g.price > 0 && <span className="text-teal-600 font-semibold">{Number(g.price).toLocaleString()} {t('sum')}</span>}
                                    </div>
                                </div>
                                <button onClick={() => onGrant?.(g, g.price)}
                                    className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white flex items-center gap-1 shrink-0 active:scale-95 transition-all">
                                    <Plus size={12} /> {t('ppToList')}
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* List */}
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100">
                    <span className="font-bold text-slate-800 text-sm">{t('ppInList').replace('{n}', whitelist.length)}</span>
                </div>
                {shownList.length === 0 ? (
                    <div className="p-10 text-center text-slate-400">
                        <ShieldCheck size={32} className="mx-auto mb-2 text-slate-300" />
                        <div className="font-semibold text-sm">{whitelist.length === 0 ? t('ppListEmpty') : t('nothingFound')}</div>
                    </div>
                ) : (
                    <div className="divide-y divide-slate-50">
                        {shownList.map(w => (
                            <div key={w.id} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                                <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-100 flex items-center justify-center shrink-0">
                                    <ShieldCheck size={16} className="text-teal-600" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="font-bold text-slate-800 text-sm truncate">{w.name || '—'}</div>
                                    <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
                                        <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">{w.passport || w.id}</span>
                                        <span>{w.source === 'manual' ? t('ppManual') : 'Telegram'} · {w.addedBy || '—'} · {fmtDate(w.addedAt)}</span>
                                    </div>
                                </div>
                                {w.price > 0 && (
                                    <span className="shrink-0 text-right">
                                        <span className="block text-sm font-black text-teal-700 tabular-nums">{Number(w.price).toLocaleString('ru-RU')}</span>
                                        <span className="block text-[10px] font-bold text-slate-400">{t('sum')}</span>
                                    </span>
                                )}
                                {confirmId === w.id ? (
                                    <span className="flex items-center gap-1.5 shrink-0">
                                        <span className="text-xs font-bold text-slate-500 hidden sm:inline">{t('ppRemoveFromList')}?</span>
                                        <button onClick={() => { setConfirmId(null); onRevoke?.(w); }} className="px-2.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold">{t('yes')}</button>
                                        <button onClick={() => setConfirmId(null)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-500 text-xs font-bold">{t('no')}</button>
                                    </span>
                                ) : (
                                    <button onClick={() => setConfirmId(w.id)} title={t('ppRemoveFromList')}
                                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg shrink-0 transition-colors">
                                        <Trash2 size={16} />
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

export default PricePermissionsView;
