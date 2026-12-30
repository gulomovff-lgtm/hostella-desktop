import React, { useState } from 'react';
import { Clock, Plus, Pencil, Trash2, ToggleLeft, ToggleRight } from 'lucide-react';
import { specialsOf, specialHours, specialActive, plansOf, plansWithNight, normalizeSpecial } from '../../utils/stayPlans';
import { getConfig, saveAppConfig } from '../../utils/appConfig';
import { fmtSum } from '../../utils/helpers';
import TRANSLATIONS from '../../constants/translations';

/**
 * Тарифы по времени (ночной заезд и другие): выключатель, правка, новые.
 * Каждое действие сохраняется сразу. Отсюда же их берут сайт и бот
 * (функция getPublicTariffs), поэтому выключенный пропадает везде.
 */
const inp = 'w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500';
const lbl = 'text-xs font-semibold text-slate-500';
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const two = (n) => `${String(n).padStart(2, '0')}:00`;

export default function SpecialTariffsCard({ hostels, notify, lang = 'ru' }) {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    const [list, setList] = useState(() => specialsOf(getConfig()));
    const [form, setForm] = useState(null); // открытая форма: новый или правка
    const [busy, setBusy] = useState(false);

    const persist = async (next) => {
        setBusy(true);
        try {
            const pricing = getConfig().pricing || {};
            await saveAppConfig({ pricing: { ...pricing, specials: next, plans: plansWithNight(plansOf(getConfig()), next) } });
            setList(next);
            notify?.(t('spcSaved'), 'success');
            return true;
        } catch (e) {
            notify?.(t('psSaveError').replace('{msg}', e?.message || e), 'error');
            return false;
        } finally { setBusy(false); }
    };

    const openNew = () => setForm({ id: '', name: '', nameUz: '', hostelIds: hostels.map(h => h.id), price: '', fromHour: 23, toHour: 7, localOnly: true, enabled: true });
    const submit = async (e) => {
        e.preventDefault();
        const s = normalizeSpecial({ ...form, id: form.id || `sp_${Date.now().toString(36)}` });
        if (!s.name || !specialActive({ ...s, enabled: true })) { notify?.(t('spcBad'), 'error'); return; }
        if (await persist(form.id ? list.map(x => (x.id === s.id ? s : x)) : [...list, s])) setForm(null);
    };
    const remove = (s) => {
        if (window.confirm(t('spcDelConfirm').replace('{name}', s.name))) persist(list.filter(x => x.id !== s.id));
    };
    const upd = (patch) => setForm(f => ({ ...f, ...patch }));
    const hostelLabel = (s) => hostels.filter(h => s.hostelIds.includes(h.id)).map(h => t(h.labelKey)).join(', ');

    const formUi = form && (
        <form onSubmit={submit} className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className={lbl}>{t('spcName')}<input className={inp} value={form.name} autoFocus onChange={e => upd({ name: e.target.value })} /></label>
                <label className={lbl}>{t('spcNameUz')}<input className={inp} value={form.nameUz} onChange={e => upd({ nameUz: e.target.value })} /></label>
                <label className={lbl}>{t('spcPrice')}<input className={inp} inputMode="numeric" value={form.price ? fmtSum(String(form.price)) : ''} onChange={e => upd({ price: e.target.value.replace(/\D/g, '') })} /></label>
                <div className="grid grid-cols-2 gap-3">
                    {[['fromHour', 'spcFrom'], ['toHour', 'spcTo']].map(([k, l]) => (
                        <label key={k} className={lbl}>{t(l)}
                            <select className={inp} value={form[k]} onChange={e => upd({ [k]: Number(e.target.value) })}>
                                {HOURS.map(h => <option key={h} value={h}>{two(h)}</option>)}
                            </select>
                        </label>
                    ))}
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-700">
                {hostels.map(h => (
                    <label key={h.id} className="flex items-center gap-1.5">
                        <input type="checkbox" checked={form.hostelIds.includes(h.id)}
                            onChange={e => upd({ hostelIds: e.target.checked ? [...form.hostelIds, h.id] : form.hostelIds.filter(x => x !== h.id) })} />
                        {t(h.labelKey)}
                    </label>
                ))}
                <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={form.localOnly} onChange={e => upd({ localOnly: e.target.checked })} /> {t('spcLocalOnly')}
                </label>
            </div>
            <div className="flex gap-2">
                <button type="submit" disabled={busy} className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 disabled:opacity-50">{t('save')}</button>
                <button type="button" onClick={() => setForm(null)} className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-600">{t('cancel')}</button>
            </div>
        </form>
    );

    return (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
                <div className="font-black text-slate-800 flex items-center gap-2"><Clock size={16} className="text-indigo-600" /> {t('spcTitle')}</div>
                {!form && <button type="button" onClick={openNew} className="text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 flex items-center gap-1 shrink-0"><Plus size={13} /> {t('spcAdd')}</button>}
            </div>
            <p className="text-xs text-slate-500">{t('spcHint')}</p>
            {list.length === 0 && !form && <p className="text-sm text-slate-500">{t('spcEmpty')}</p>}
            <div className="divide-y divide-slate-100">
                {list.map(s => (form?.id === s.id ? <div key={s.id} className="py-2">{formUi}</div> : (
                    <div key={s.id} className="flex items-center gap-3 py-2.5">
                        <div className={`flex-1 min-w-0 ${s.enabled ? '' : 'opacity-60'}`}>
                            <div className="text-sm font-bold text-slate-800">{(lang === 'uz' && s.nameUz) || s.name} · <span className="tabular-nums">{s.price.toLocaleString('ru-RU')}</span></div>
                            <div className="text-xs text-slate-500">{specialHours(s)} · {hostelLabel(s)} · {t(s.localOnly ? 'spcForLocal' : 'spcForAll')}</div>
                        </div>
                        <button type="button" role="switch" aria-checked={s.enabled} disabled={busy}
                            onClick={() => persist(list.map(x => (x.id === s.id ? { ...x, enabled: !x.enabled } : x)))}
                            className={`flex items-center gap-1.5 text-xs font-bold shrink-0 disabled:opacity-50 ${s.enabled ? 'text-emerald-700' : 'text-slate-400'}`}>
                            {s.enabled ? <ToggleRight size={30} /> : <ToggleLeft size={30} />}
                            <span className="hidden sm:inline w-20 text-left">{t(s.enabled ? 'spcOn' : 'spcOff')}</span>
                        </button>
                        <button type="button" onClick={() => setForm({ ...s })} title={t('edit')} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 shrink-0"><Pencil size={15} /></button>
                        <button type="button" onClick={() => remove(s)} disabled={busy} title={t('delete')} className="p-2 rounded-lg text-slate-400 hover:text-rose-600 shrink-0"><Trash2 size={15} /></button>
                    </div>
                )))}
            </div>
            {form && !form.id && formUi}
        </div>
    );
}
