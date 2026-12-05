import React, { useEffect, useState } from 'react';
import { Bot, Plus, Trash2, UserPlus } from 'lucide-react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db, PUBLIC_DATA_PATH } from '../../firebase';

/**
 * Бот шале: кому и какие уведомления приходят. settings/telegram.shale.recipients =
 * [{ chatId, name, active, off:[типы] }] — сервер (sendShale) шлёт только включённым и только
 * не выключенные у человека типы. Владелец 05.12.2026: «контролировать уведомления для определённого айди».
 * Ключ бота здесь не вводится — он в Secret Manager (SHALE_BOT_TOKEN).
 */
export const SHALE_NOTIFY = [
    { id: 'newBooking', label: 'Новые брони', keys: ['newBooking'] },
    { id: 'holdExpired', label: 'Снята — не оплачена', keys: ['holdExpired'] },
    { id: 'bookingCancelled', label: 'Гость отменил', keys: ['bookingCancelled'] },
    { id: 'reschedule', label: 'Переносы', keys: ['reschedule'] },
    { id: 'guestMessage', label: 'Сообщения гостей', keys: ['guestMessage'] },
    { id: 'payment', label: 'Чеки оплаты', keys: ['payment'] },
    { id: 'bookingAccepted', label: 'Бронь подтверждена', keys: ['bookingAccepted', 'bookingRejected'] },
    { id: 'checkin', label: 'Заселение', keys: ['checkin'] },
    { id: 'checkout', label: 'Выселение', keys: ['checkout', 'autoCheckout'] },
    { id: 'guestExtended', label: 'Продление', keys: ['guestExtended'] },
    { id: 'paymentAdded', label: 'Оплаты в кассе', keys: ['paymentAdded', 'debtPaid', 'refund', 'debtAlert'] },
    { id: 'expenseAdded', label: 'Расходы', keys: ['expenseAdded'] },
    { id: 'shift', label: 'Смены', keys: ['shiftStart', 'shiftEnd'] },
    { id: 'delete', label: 'Удаления', keys: ['deleteGuest', 'deleteBooking', 'deleteRecord'] },
    { id: 'other', label: 'Прочее', keys: ['other', 'dailyReport'] },
];

const lbl = 'text-[10px] font-black uppercase tracking-wider text-slate-400';
const inp = 'px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-800 tabular-nums focus:border-amber-600 outline-none';
const tgRef = () => doc(db, ...PUBLIC_DATA_PATH, 'settings', 'telegram');

const ShaleBotPanel = ({ notify = () => {} }) => {
    const [sh, setSh] = useState(null);
    const [newId, setNewId] = useState('');
    const [newName, setNewName] = useState('');
    const [confirmDel, setConfirmDel] = useState('');
    const [saving, setSaving] = useState(false);

    useEffect(() => onSnapshot(tgRef(), s => setSh((s.exists() && s.data().shale) || {}), () => setSh({})), []);

    const recipients = Array.isArray(sh?.recipients) ? sh.recipients : [];
    const save = async (list) => {
        setSaving(true);
        try {
            await setDoc(tgRef(), { shale: { recipients: list } }, { merge: true });
        } catch (e) {
            notify('Не сохранилось: ' + (e?.message || e), 'error');
        } finally { setSaving(false); }
    };
    const patch = (chatId, fn) => save(recipients.map(r => (String(r.chatId) === String(chatId) ? fn(r) : r)));
    const toggleType = (r, item) => patch(r.chatId, x => {
        const off = new Set(x.off || []);
        const isOn = !item.keys.some(k => off.has(k));
        item.keys.forEach(k => (isOn ? off.add(k) : off.delete(k)));
        return { ...x, off: [...off] };
    });
    const add = (chatId, name) => {
        const id = String(chatId).trim();
        if (!/^-?\d{5,20}$/.test(id)) { notify('ID — только цифры (у группы начинается с -100)', 'error'); return; }
        if (recipients.some(r => String(r.chatId) === id)) { notify('Этот ID уже в списке', 'error'); return; }
        save([...recipients, { chatId: id, name: String(name || '').trim().slice(0, 60) || id, active: true, off: [] }]);
        setNewId(''); setNewName('');
    };

    const seen = Object.entries(sh?.seenChats || {})
        .filter(([id]) => !recipients.some(r => String(r.chatId) === id))
        .sort((a, b) => String(b[1]?.at || '').localeCompare(String(a[1]?.at || '')))
        .slice(0, 8);

    if (!sh) return null;
    return (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 space-y-4">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h3 className="text-base font-black text-slate-800 flex items-center gap-2"><Bot size={16} className="text-amber-700"/>Бот шале</h3>
                {sh.botUsername
                    ? <span className="text-[10.5px] font-black px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600">@{sh.botUsername} подключён</span>
                    : <span className="text-[10.5px] font-black px-2 py-0.5 rounded-full bg-amber-50 text-amber-600">подключается — до 10 минут</span>}
                <span className="text-xs text-slate-400">кому приходят уведомления шале · нажмите на тип, чтобы выключить его человеку</span>
            </div>

            {recipients.length === 0 && <p className="text-sm text-slate-500">Пока никого — уведомления шале никуда не уходят.</p>}

            <div className="space-y-3">
                {recipients.map(r => {
                    const active = r.active !== false;
                    const off = new Set(r.off || []);
                    return (
                        <div key={r.chatId} className={`rounded-2xl border p-3 space-y-2 ${active ? 'border-slate-200' : 'border-slate-200 bg-slate-50 opacity-70'}`}>
                            <div className="flex flex-wrap items-center gap-2">
                                <input className={inp + ' flex-1 min-w-[140px]'} defaultValue={r.name || ''} placeholder="Имя"
                                    onBlur={e => { const v = e.target.value.trim().slice(0, 60); if (v !== (r.name || '')) patch(r.chatId, x => ({ ...x, name: v })); }}/>
                                <span className="text-xs font-bold text-slate-500 tabular-nums">ID {r.chatId}</span>
                                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
                                    <input type="checkbox" checked={active} disabled={saving} onChange={e => patch(r.chatId, x => ({ ...x, active: e.target.checked }))}/> получает
                                </label>
                                {confirmDel === String(r.chatId)
                                    ? <span className="flex items-center gap-1">
                                        <button className="text-xs font-bold text-white bg-rose-500 hover:bg-rose-600 rounded-lg px-2.5 py-1"
                                            onClick={() => { setConfirmDel(''); save(recipients.filter(x => String(x.chatId) !== String(r.chatId))); }}>Убрать</button>
                                        <button className="text-xs font-bold text-slate-500 border border-slate-200 rounded-lg px-2.5 py-1" onClick={() => setConfirmDel('')}>Нет</button>
                                    </span>
                                    : <button title="Убрать из получателей" className="p-1.5 text-slate-400 hover:text-rose-500" onClick={() => setConfirmDel(String(r.chatId))}><Trash2 size={15}/></button>}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {SHALE_NOTIFY.map(item => {
                                    const on = !item.keys.some(k => off.has(k));
                                    return (
                                        <button key={item.id} disabled={saving || !active} onClick={() => toggleType(r, item)}
                                            className={`text-[11px] font-bold rounded-full px-2.5 py-1 border transition-colors ${on
                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                : 'bg-white text-slate-400 border-slate-200 line-through'}`}>
                                            {item.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    );
                })}
            </div>

            <div className="space-y-1.5">
                <span className={lbl}>Добавить получателя</span>
                <div className="flex flex-wrap gap-2">
                    <input className={inp + ' w-44'} value={newId} onChange={e => setNewId(e.target.value)} placeholder="Telegram ID"/>
                    <input className={inp + ' flex-1 min-w-[140px]'} value={newName} onChange={e => setNewName(e.target.value)} placeholder="Имя (например, Менеджер)"/>
                    <button disabled={saving || !newId.trim()} onClick={() => add(newId, newName)}
                        className="flex items-center gap-1.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-bold rounded-lg px-3 py-1.5">
                        <Plus size={14}/>Добавить
                    </button>
                </div>
                <p className="text-xs text-slate-400">Человек должен сначала написать боту (или добавить бота в группу) — иначе Telegram не даст боту ему писать.</p>
            </div>

            {seen.length > 0 && (
                <div className="space-y-1.5">
                    <span className={lbl}>Писали боту / добавили в группу</span>
                    {seen.map(([id, c]) => (
                        <div key={id} className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="font-bold text-slate-700">{c?.title || '—'}</span>
                            <span className="text-xs text-slate-400 tabular-nums">{c?.type === 'private' ? 'личный' : 'группа'} · ID {id}</span>
                            <button disabled={saving} onClick={() => add(id, c?.title)}
                                className="flex items-center gap-1 text-xs font-bold text-slate-600 border border-slate-200 hover:border-orange-300 rounded-lg px-2.5 py-1">
                                <UserPlus size={13}/>В получатели
                            </button>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

export default ShaleBotPanel;
