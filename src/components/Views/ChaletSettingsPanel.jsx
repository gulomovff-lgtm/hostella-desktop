import React from 'react';
import { Home } from 'lucide-react';
import { fmtSum, parseSum } from '../../utils/helpers';
import { CHALET_DEFAULTS, weekendOf } from '../../utils/chalet';

/**
 * Настройки шале (hostel3): цены домов, выходные, вместимость, залог, правила брони,
 * допуслуги. Пишутся в settings/hostelConfig.hostel3 — их же читают касса и сервер
 * (getChaletAvailability / createChaletBooking). Владелец 05.12.2026: у шале свои настройки.
 *   s — settings.hostel3; onChange(field, value) — поле hostel3.
 */
const lbl = 'text-[10px] font-black uppercase tracking-wider text-slate-400';
const inp = 'w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-800 tabular-nums focus:border-amber-600 outline-none';

const ChaletSettingsPanel = ({ s = {}, onChange }) => {
    const chalets = { ...CHALET_DEFAULTS.chalets, ...(s.chalets || {}) };
    const extras = { ...CHALET_DEFAULTS.extras, ...(s.extras || {}) };
    const val = (k) => (s[k] ?? CHALET_DEFAULTS[k]);
    const setHouse = (id, field, v) => onChange('chalets', { ...chalets, [id]: { ...chalets[id], [field]: v } });
    const setExtra = (id, field, v) => onChange('extras', { ...extras, [id]: { ...extras[id], [field]: v } });
    const num = (v) => parseInt(parseSum(v)) || 0;

    return (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 space-y-5">
            <div className="flex items-baseline gap-3">
                <h3 className="text-base font-black text-slate-800 flex items-center gap-2"><Home size={16} className="text-amber-700"/>Дома и цены</h3>
                <span className="text-xs text-slate-400">цена за дом за ночь · выходные — ночи с пятницы и субботы</span>
            </div>

            <div className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead>
                        <tr className={lbl}>
                            <th className="text-left pb-2 pr-2">Дом</th>
                            <th className="text-left pb-2 pr-2">Будни, сум</th>
                            <th className="text-left pb-2 pr-2">Выходные, сум</th>
                            <th className="text-left pb-2 pr-2">Гостей до</th>
                            <th className="text-left pb-2">Бронь с сайта</th>
                        </tr>
                    </thead>
                    <tbody>
                        {Object.entries(chalets).map(([id, c]) => (
                            <tr key={id}>
                                <td className="pr-2 py-1"><input className={inp + ' min-w-[110px]'} value={c.name || ''} onChange={e => setHouse(id, 'name', e.target.value)}/></td>
                                <td className="pr-2 py-1"><input className={inp + ' min-w-[110px]'} value={fmtSum(c.price)} onChange={e => setHouse(id, 'price', num(e.target.value))}/></td>
                                <td className="pr-2 py-1">
                                    <input className={inp + ' min-w-[110px]'} value={fmtSum(c.weekendPrice ?? '')} placeholder={fmtSum(weekendOf(num(c.price)))}
                                        onChange={e => setHouse(id, 'weekendPrice', e.target.value.trim() ? num(e.target.value) : null)}/>
                                </td>
                                <td className="pr-2 py-1"><input type="number" min={1} max={20} className={inp + ' w-20'} value={c.capacity ?? 6} onChange={e => setHouse(id, 'capacity', Math.max(1, parseInt(e.target.value) || 1))}/></td>
                                <td className="py-1">
                                    <label className="flex items-center gap-2 text-xs font-bold text-slate-500">
                                        <input type="checkbox" checked={c.active !== false} onChange={e => setHouse(id, 'active', e.target.checked)}/> открыт
                                    </label>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                <p className="text-xs text-slate-400 mt-1">Пусто в «Выходные» — будни × 1,25 (округление до 10 000), как на сайте.</p>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <label className="space-y-1" title="Бронь с сайта держит даты столько часов; не подтвердили оплатой — снимается сама">
                    <span className={lbl}>Держать бронь, ч</span>
                    <input type="number" min={1} max={48} className={inp} value={val('holdHours')} onChange={e => onChange('holdHours', Math.max(1, Math.min(48, parseInt(e.target.value) || 1)))}/></label>
                <label className="space-y-1"><span className={lbl}>Залог, сум</span>
                    <input className={inp} value={fmtSum(val('depositAmount'))} onChange={e => onChange('depositAmount', num(e.target.value))}/></label>
                <label className="space-y-1"><span className={lbl}>Предоплата, %</span>
                    <input type="number" min={0} max={100} className={inp} value={Math.round((Number(val('prepayShare')) || 0) * 100)} onChange={e => onChange('prepayShare', Math.max(0, Math.min(100, parseInt(e.target.value) || 0)) / 100)}/></label>
                <label className="space-y-1"><span className={lbl}>Мин. ночей на пт/сб</span>
                    <input type="number" min={1} max={7} className={inp} value={val('minNightsWeekend')} onChange={e => onChange('minNightsWeekend', Math.max(1, parseInt(e.target.value) || 1))}/></label>
                <label className="space-y-1"><span className={lbl}>Макс. ночей</span>
                    <input type="number" min={1} max={60} className={inp} value={val('maxNights')} onChange={e => onChange('maxNights', Math.max(1, parseInt(e.target.value) || 1))}/></label>
            </div>
            <label className="flex items-center gap-2 text-sm font-bold text-slate-600">
                <input type="checkbox" checked={val('active') !== false} onChange={e => onChange('active', e.target.checked)}/>
                Принимать брони с сайта шале
            </label>

            <div className="space-y-2">
                <span className={lbl}>Допуслуги (сайт)</span>
                {Object.entries(extras).map(([id, x]) => (
                    <div key={id} className="grid grid-cols-12 gap-2 items-center">
                        <input className={inp + ' col-span-6'} value={x.name || ''} onChange={e => setExtra(id, 'name', e.target.value)}/>
                        <input className={inp + ' col-span-3'} value={fmtSum(x.price)} onChange={e => setExtra(id, 'price', num(e.target.value))}/>
                        <span className="col-span-3 text-xs text-slate-500">{x.per === 'guestNight' ? 'за гостя за ночь' : 'разово'}</span>
                    </div>
                ))}
            </div>
        </div>
    );
};

export default ChaletSettingsPanel;
