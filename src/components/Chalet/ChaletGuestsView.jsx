import React, { useEffect, useMemo, useState } from 'react';
import { Search, Crown, Ban, Phone, Copy, Check, Users } from 'lucide-react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db, PUBLIC_DATA_PATH } from '../../firebase';
import TRANSLATIONS from '../../constants/translations';
import { saveChaletClientMeta, staysOfClient } from '../../utils/chaletClients';
import { GUESTS_PHOTO } from './chaletPhotos';
import './chalet.css';

/**
 * «Гости шале» — своя база гостей шале (владелец 05.12.2026), отдельно от клиентов хостелов.
 * Сколько раз приезжал, сколько ночей, сколько оставил, когда был последний раз, в каком доме;
 * метки VIP / чёрный список и заметка (видны кассиру при заселении).
 */
const money = (n) => (Number(n) || 0).toLocaleString('ru-RU');
const SORTS = [['last', 'cgvSortLast'], ['visits', 'cgvSortVisits'], ['spent', 'cgvSortSpent'], ['name', 'cgvSortName']];

const ChaletGuestsView = ({ guests = [], lang = 'ru', notify = () => {}, onOpenGuest }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || TRANSLATIONS.ru[k] || k;
    const [list, setList] = useState(null);
    const [q, setQ] = useState('');
    const [sort, setSort] = useState('last');
    const [only, setOnly] = useState('all');
    const [open, setOpen] = useState('');
    const [copied, setCopied] = useState('');

    useEffect(() => onSnapshot(collection(db, ...PUBLIC_DATA_PATH, 'chaletClients'),
        s => setList(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => setList([])), []);

    const shown = useMemo(() => {
        const s = q.trim().toUpperCase();
        const digits = s.replace(/\D/g, '');
        return (list || [])
            .filter(c => only === 'all' || (c.tags || []).includes(only))
            .filter(c => !s || String(c.fullName || '').toUpperCase().includes(s) || String(c.passport || '').toUpperCase().includes(s)
                || (digits.length >= 3 && String(c.phone || '').replace(/\D/g, '').includes(digits)))
            .sort((a, b) => sort === 'name' ? String(a.fullName).localeCompare(String(b.fullName))
                : sort === 'visits' ? (b.visits || 0) - (a.visits || 0)
                    : sort === 'spent' ? (b.spent || 0) - (a.spent || 0)
                        : String(b.lastVisit || '').localeCompare(String(a.lastVisit || '')));
    }, [list, q, sort, only]);

    const toggleTag = async (c, tag) => {
        const tags = new Set(c.tags || []);
        if (tags.has(tag)) tags.delete(tag); else tags.add(tag);
        try { await saveChaletClientMeta(c.id, { tags: [...tags] }); } catch (e) { notify(t('cgvSaveErr') + (e?.message || e), 'error'); }
    };
    const saveNote = async (c, note) => {
        if ((c.note || '') === note) return;
        try { await saveChaletClientMeta(c.id, { note: note.slice(0, 300) }); notify(t('cgvNoteSaved'), 'success'); } catch (e) { notify(t('cgvSaveErr') + (e?.message || e), 'error'); }
    };
    const copy = (v) => { navigator.clipboard?.writeText(v).then(() => { setCopied(v); setTimeout(() => setCopied(''), 1200); }).catch(() => {}); };

    const totals = useMemo(() => ({
        n: (list || []).length,
        back: (list || []).filter(c => (c.visits || 0) > 1).length,
        spent: (list || []).reduce((s, c) => s + (Number(c.spent) || 0), 0),
    }), [list]);

    return (
        <div className="chl chl-page h-full overflow-y-auto">
            <div className="px-4 md:px-6 pt-5 pb-24 space-y-5 max-w-[1200px] mx-auto">
                <header className="chl-photo no-shade rounded-[16px] min-h-[130px]">
                    <img src={GUESTS_PHOTO} alt="" decoding="async" style={{ objectPosition: '50% 60%' }}/>
                    <div className="relative z-[1] min-h-[130px] px-5 md:px-7 py-5 flex flex-wrap items-end gap-x-4 gap-y-3" style={{ color: '#F2F6F5', background: 'linear-gradient(90deg, rgba(20,32,36,.85) 0%, rgba(20,32,36,.5) 55%, rgba(20,32,36,.25) 100%)' }}>
                        <div>
                            <div className="text-[10.5px] font-bold uppercase tracking-[.18em] opacity-80">SHALEUZ · {t('cgvKicker')}</div>
                            <h1 className="chl-serif text-[30px] md:text-[38px] leading-none mt-2">{t('cgvTitle')}</h1>
                        </div>
                        <label className="ml-auto relative w-full sm:w-80" style={{ color: 'var(--chl-ink)' }}>
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 chl-muted"/>
                            <input className="chl-input chl-input-search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('cgvSearch')}/>
                        </label>
                    </div>
                </header>

                <div className="grid grid-cols-3 gap-3">
                    {[[t('cgvAll'), totals.n], [t('cgvBack'), totals.back], [t('cgvSpentAll'), money(totals.spent)]].map(([l, v]) => (
                        <div key={l} className="chl-card dash-card px-3 sm:px-4 py-3 min-w-0"><div className="chl-val font-bold chl-num whitespace-nowrap">{v}</div><div className="text-[11px] font-bold chl-muted mt-1">{l}</div></div>
                    ))}
                </div>

                <div className="flex flex-wrap gap-2 items-center">
                    {[['all', t('cgvAll')], ['vip', 'VIP'], ['black', t('chgBlack')]].map(([k, l]) => (
                        <button key={k} type="button" onClick={() => setOnly(k)} className={`chl-tab ${only === k ? 'is-on' : ''}`}>{l}</button>
                    ))}
                    <span className="ml-auto chl-label">{t('cgvSort')}</span>
                    <select className="chl-input chl-input-auto" value={sort} onChange={e => setSort(e.target.value)}>
                        {SORTS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
                    </select>
                </div>

                {list === null ? <div className="chl-muted">{t('cgvLoading')}</div>
                    : shown.length === 0 ? <div className="chl-card p-8 text-center chl-muted"><Users className="mx-auto mb-2" size={22}/>{list.length ? t('chlNothingFound') : t('cgvEmpty')}</div>
                        : (
                            <div className="chl-card divide-y" style={{ borderColor: 'var(--chl-line)' }}>
                                {shown.map(c => {
                                    const tags = c.tags || [];
                                    const isOpen = open === c.id;
                                    const stays = isOpen ? staysOfClient(guests, c) : [];
                                    return (
                                        <div key={c.id} className="px-4 py-3">
                                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                                                <button type="button" onClick={() => setOpen(isOpen ? '' : c.id)} className="text-left min-w-0 flex-1 basis-full sm:basis-0">
                                                    <div className="font-bold truncate flex items-center gap-2">
                                                        <span className="chl-serif text-[17px]">{c.fullName || '—'}</span>
                                                        {tags.includes('vip') && <span className="chl-chip chl-chip-busy"><Crown size={11}/>VIP</span>}
                                                        {tags.includes('black') && <span className="chl-chip chl-chip-debt"><Ban size={11}/>{t('chgBlack')}</span>}
                                                    </div>
                                                    <div className="text-xs chl-muted chl-num mt-0.5 flex flex-wrap gap-x-3">
                                                        {c.passport && <span>{c.passport}</span>}
                                                        {c.lastVisit && <span>{t('cgvLast').replace('{d}', new Date(c.lastVisit).toLocaleDateString('ru-RU'))}{c.lastHouse ? ` · ${c.lastHouse}` : ''}</span>}
                                                    </div>
                                                </button>
                                                {c.phone && <button type="button" onClick={() => copy(c.phone)} className="chl-btn chl-btn-ghost chl-btn-sm chl-num"><Phone size={13}/>{c.phone}{copied === c.phone ? <Check size={12}/> : <Copy size={12}/>}</button>}
                                                <div className="flex gap-4 chl-num text-sm">
                                                    <span><b>{c.visits || 0}</b> <span className="chl-muted text-xs">{t('cgvVisitsShort')}</span></span>
                                                    <span><b>{c.nights || 0}</b> <span className="chl-muted text-xs">{t('cgvNightsShort')}</span></span>
                                                    <span><b>{money(c.spent)}</b> <span className="chl-muted text-xs">{t('chlSum')}</span></span>
                                                </div>
                                            </div>
                                            {isOpen && (
                                                <div className="mt-3 grid md:grid-cols-2 gap-3">
                                                    <div className="space-y-2">
                                                        <div className="flex gap-2">
                                                            <button type="button" className={`chl-btn chl-btn-sm ${tags.includes('vip') ? 'chl-btn-main' : 'chl-btn-ghost'}`} onClick={() => toggleTag(c, 'vip')}><Crown size={13}/>VIP</button>
                                                            <button type="button" className={`chl-btn chl-btn-sm ${tags.includes('black') ? 'chl-btn-danger' : 'chl-btn-ghost'}`} onClick={() => toggleTag(c, 'black')}><Ban size={13}/>{t('chgBlack')}</button>
                                                        </div>
                                                        <textarea className="chl-input" rows={2} defaultValue={c.note || ''} placeholder={t('cgvNotePh')} onBlur={e => saveNote(c, e.target.value.trim())}/>
                                                    </div>
                                                    <div className="space-y-1">
                                                        <div className="chl-label">{t('cgvStays')}</div>
                                                        {stays.length === 0 ? <div className="text-sm chl-muted">{t('cgvNoStays')}</div> : stays.slice(0, 8).map(g => (
                                                            <button key={g.id} type="button" onClick={() => onOpenGuest?.(g)} className="w-full flex justify-between gap-2 text-sm rounded-xl px-2.5 py-1.5 hover:brightness-95" style={{ background: 'var(--chl-bg)' }}>
                                                                <span className="chl-num">{new Date(g.checkInDate).toLocaleDateString('ru-RU')} · {g.roomNumber}</span>
                                                                <span className="font-bold chl-num">{money(g.totalPrice)}</span>
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
            </div>
        </div>
    );
};

export default ChaletGuestsView;
