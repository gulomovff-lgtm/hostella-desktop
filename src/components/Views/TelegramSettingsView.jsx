import React, { useState } from 'react';
import {
    Send, Plus, Trash2, Edit2, Check, X, Eye, EyeOff,
    Bell, BellOff, User, Users, RefreshCw, Copy,
    ChevronDown, ChevronUp, MessageSquare, Settings,
    ToggleLeft, ToggleRight, Sparkles, AlertTriangle,
    Clock, TestTube2, History, BookTemplate, Zap,
    LogIn, LogOut, AlarmClock, CalendarPlus, UserX, Contact, UserMinus, Landmark, MapPin, CalendarCheck,
    CheckCircle2, XCircle, Banknote, Coins, BadgeCheck, Undo2, Receipt, Play, Square, BarChart3, BedDouble, Wallet, Inbox, Upload
} from 'lucide-react';
import TRANSLATIONS from '../../constants/translations';

// ─── Notification types catalogue ────────────────────────────────────────────
// label — translation key resolved via t() at render sites
export const NOTIFICATION_TYPES = {
    // ── Гости ──────────────────────────────────────────────────────────────
    checkin:         { label: 'tgNtCheckin',            icon: LogIn, category: 'guests',   },
    checkout:        { label: 'tgNtCheckout',           icon: LogOut, category: 'guests',   },
    autoCheckout:    { label: 'tgNtAutoCheckout',       icon: AlarmClock, category: 'guests',   },
    guestExtended:   { label: 'tgNtGuestExtended',      icon: CalendarPlus, category: 'guests',   },
    deleteGuest:     { label: 'tgNtDeleteGuest',        icon: UserX, category: 'guests',   },
    deleteBooking:   { label: 'tgNtDeleteBooking',      icon: Trash2, category: 'guests',   },
    registration:       { label: 'tgNtRegistration',       icon: Contact, category: 'guests',   },
    registrationExtend: { label: 'tgNtRegistrationExtend', icon: RefreshCw, category: 'guests',   },
    registrationRemove: { label: 'tgNtRegistrationRemove', icon: UserMinus, category: 'guests',   },
    cadastreNew:        { label: 'tgNtCadastreNew',        icon: Landmark, category: 'guests',  },
    cadastreExpiring:   { label: 'tgNtCadastreExpiring',   icon: AlertTriangle, category: 'guests',  },
    kppAlert:           { label: 'tgNtKppAlert',           icon: MapPin, category: 'guests',  },
    // ── Бронирование ───────────────────────────────────────────────────────
    newBooking:      { label: 'tgNtNewBooking',         icon: CalendarCheck, category: 'booking',  },
    bookingAccepted: { label: 'tgNtBookingAccepted',    icon: CheckCircle2, category: 'booking',  },
    bookingRejected: { label: 'tgNtBookingRejected',    icon: XCircle, category: 'booking',  },
    // ── Финансы ────────────────────────────────────────────────────────────
    paymentAdded:    { label: 'tgNtPaymentAdded',       icon: Banknote, category: 'finance',  },
    debtAlert:       { label: 'tgNtDebtAlert',          icon: Coins, category: 'finance',  },
    debtPaid:        { label: 'tgNtDebtPaid',           icon: BadgeCheck, category: 'finance',  },
    refund:          { label: 'tgNtRefund',             icon: Undo2, category: 'finance',  },
    expenseAdded:    { label: 'tgNtExpenseAdded',       icon: Receipt, category: 'finance',  },
    deleteRecord:    { label: 'tgNtDeleteRecord',       icon: Trash2, category: 'finance',  },
    // ── Персонал ────────────────────────────────────────────────────────────
    shiftStart:      { label: 'tgNtShiftStart',         icon: Play, category: 'staff',    },
    shiftEnd:        { label: 'tgNtShiftEnd',           icon: Square, category: 'staff',    },
    // ── Отчёты ──────────────────────────────────────────────────────────────
    dailyReport:     { label: 'tgNtDailyReport',        icon: BarChart3, category: 'reports',  },
};

// Значок типа: у встроенных — lucide (одним цветом, без «светофора»), у своих типов — символ, введённый владельцем
const ico = (icon, size = 15) => !icon ? null : typeof icon === 'string'
    ? <span className="tg-ico">{icon}</span>
    : <span className="tg-ico">{React.createElement(icon, { size })}</span>;
const icoText = (icon) => (typeof icon === 'string' ? icon + ' ' : '');

const CATEGORIES = {
    guests:  { label: 'tgCatGuests',  icon: BedDouble },
    booking: { label: 'tgCatBooking', icon: CalendarCheck },
    finance: { label: 'tgCatFinance', icon: Wallet },
    staff:   { label: 'tgCatStaff',   icon: Users },
    reports: { label: 'tgCatReports', icon: BarChart3 },
};

// ─── Default templates ────────────────────────────────────────────────────────
export const DEFAULT_TEMPLATES = {
    checkin:         '🏨 <b>Новое заселение</b>\n👤 {{guestName}}\n🛏 {{hostel}} · Комната {{room}}, место {{bed}}\n📅 {{checkIn}} → {{checkOut}} ({{days}} дн.)\n💰 Оплачено: {{amount}} сум\n👷 Кассир: {{staffName}}',
    checkout:        '🚪 <b>Выселение</b>\n👤 {{guestName}}\n🛏 {{hostel}} · Комната {{room}}\n📅 Заехал: {{checkIn}}\n💰 Итого: {{amount}} сум\n👷 Кассир: {{staffName}}',
    autoCheckout:    '⏰ <b>Авто-выселение</b>\n👤 {{guestName}} — просрочка > 24ч\n🛏 {{hostel}} · Комната {{room}}\n📅 Должен был выехать: {{checkOut}}',
    guestExtended:   '📅 <b>Продление проживания</b>\n👤 {{guestName}}\n➕ +{{extendDays}} дн. → {{checkOut}}\n💵 Доплачено: {{amount}} сум\n👷 Кассир: {{staffName}}',
    deleteGuest:     '🚫 <b>Удалена запись гостя</b>\n👤 {{guestName}}\n🛏 {{hostel}} · Ком. {{room}}\n📅 {{checkIn}} → {{checkOut}}\n👤 Удалил: {{staffName}}',
    deleteBooking:   '🗑️ <b>Удалено бронирование</b>\n👤 {{guestName}}\n🛏 {{hostel}} · Ком. {{room}}\n📅 {{checkIn}} → {{checkOut}}\n👤 Удалил: {{staffName}}',
    registration:       '🪪 <b>Регистрация E-mehmon</b>\n👤 {{guestName}}\n🪪 Паспорт: {{passport}}\n📅 {{checkIn}} → {{checkOut}} ({{days}} дн.)\n💰 {{amount}} сум\n👷 {{staffName}}',
    registrationExtend: '🔄 <b>Продление (E-mehmon)</b>\n👤 {{guestName}}\n🪪 {{passport}}\n📅 +{{extendDays}} дн. → {{checkOut}}\n💰 {{amount}} сум\n👷 {{staffName}}',
    registrationRemove: '🔴 <b>Вывод из E-mehmon</b>\n👤 {{guestName}}\n🪪 {{passport}}\n👷 {{staffName}}',
    newBooking:      '📋 <b>Новая онлайн-бронь</b>\n👤 {{guestName}}\n📅 {{checkIn}} → {{checkOut}}\n🏨 {{hostel}}\n📞 {{phone}}',
    bookingAccepted: '✅ <b>Бронь принята</b>\n👤 {{guestName}}\n📅 {{checkIn}}\n🏨 {{hostel}}',
    bookingRejected: '❌ <b>Бронь отклонена</b>\n👤 {{guestName}}\n📅 {{checkIn}}\n🏨 {{hostel}}',
    paymentAdded:    '💵 <b>Оплата принята</b>\n👤 {{guestName}}\n🛏 {{hostel}} · Ком. {{room}}\n💰 {{amount}} сум\n👷 Кассир: {{staffName}}',
    debtAlert:       '⚠️ <b>Новая задолженность</b>\n👤 {{guestName}}\n💰 Долг: {{debtAmount}} сум\n👷 Кассир: {{staffName}}',
    debtPaid:        '💰 <b>Долг погашен</b>\n👤 {{guestName}}\n✅ Оплачено: {{amount}} сум\n👷 Кассир: {{staffName}}',
    refund:          '💸 <b>Возврат средств</b>\n👤 {{guestName}}\n💵 Сумма: {{amount}} сум\n👷 Кассир: {{staffName}}',
    expenseAdded:    '💳 <b>Расход</b>\n📂 {{category}}\n💰 {{amount}} сум\n👤 Кассир: {{staffName}}\n💬 {{comment}}',
    deleteRecord:    '🗑 <b>Удалена финансовая запись</b>\nТип: {{recordType}}\n👤 {{guestName}}\n💵 {{amount}} сум\n📅 {{checkIn}}\n👤 Удалил: {{staffName}}',
    shiftStart:      '🟢 <b>Смена начата</b>\n👤 {{staffName}}\n🏨 {{hostel}}\n🕐 {{time}}',
    shiftEnd:        '🔴 <b>Смена закрыта</b>\n👤 {{staffName}}\n🏨 {{hostel}}\n💰 Наличные: {{cash}} | Терминал: {{card}} | QR: {{qr}}\n🕐 {{time}}',
    dailyReport:     '📊 <b>Ежедневный отчёт — {{date}}</b>\n🏨 {{hostel}}\n👥 Гостей: {{activeGuests}}\n📈 Выручка: {{revenue}} сум\n💸 Расходы: {{expenses}} сум',
    cadastreNew:      '🏠 <b>Кадастр-регистрация добавлена</b>\n👤 {{guestName}}\n🪪 {{passport}}\n📍 {{address}}\n📅 {{checkIn}} → {{checkOut}} ({{days}} дн.)\n💰 {{amount}} сум\n🏨 {{hostel}}\n👷 {{staffName}}',
    cadastreExpiring: '⚠️ <b>Кадастр-регистрация истекает</b>\n👤 {{guestName}}\n🪪 {{passport}}\n📍 {{address}}\n📅 Окончание: <b>{{checkOut}}</b>\n⏰ Осталось: <b>{{daysLeft}} дн.</b>',    kppAlert:         '📍 <b>Нужна регистрация!</b>\n👤 {{guestName}}\n� {{passport}}\n🎂 Д/р: {{birthDate}}\n📋 Паспорт выдан: {{passportIssueDate}}\n🌐 {{country}}\n📅 Дата КПП: {{kppDate}}\n⏰ Прошло {{days}} дн. — требуется регистрация\n🏨 {{hostel}} · Ком. {{room}}, место {{bed}}',};

// Variables per type
const TEMPLATE_VARS = {
    checkin:         ['guestName','hostel','room','bed','checkIn','checkOut','days','amount','staffName'],
    checkout:        ['guestName','hostel','room','checkIn','amount','staffName'],
    autoCheckout:    ['guestName','hostel','room','checkOut'],
    guestExtended:   ['guestName','extendDays','checkOut','amount','staffName'],
    deleteGuest:     ['guestName','hostel','room','checkIn','checkOut','staffName'],
    deleteBooking:   ['guestName','hostel','room','checkIn','checkOut','staffName'],
    registration:       ['guestName','passport','checkIn','checkOut','days','amount','staffName'],
    registrationExtend: ['guestName','passport','extendDays','checkOut','amount','staffName'],
    registrationRemove: ['guestName','passport','staffName'],
    newBooking:      ['guestName','hostel','checkIn','checkOut','phone'],
    bookingAccepted: ['guestName','hostel','checkIn'],
    bookingRejected: ['guestName','hostel','checkIn'],
    paymentAdded:    ['guestName','hostel','room','amount','staffName'],
    debtAlert:       ['guestName','debtAmount','staffName'],
    debtPaid:        ['guestName','amount','staffName'],
    refund:          ['guestName','amount','staffName'],
    expenseAdded:    ['category','amount','staffName','comment'],
    deleteRecord:    ['recordType','guestName','amount','checkIn','staffName'],
    shiftStart:      ['staffName','hostel','time'],
    shiftEnd:        ['staffName','hostel','cash','card','qr','time'],
    dailyReport:     ['date','hostel','activeGuests','revenue','expenses'],
    cadastreNew:      ['guestName','passport','address','checkIn','checkOut','days','amount','hostel','staffName'],
    cadastreExpiring: ['guestName','passport','address','checkOut','daysLeft'],
    kppAlert:         ['guestName','passport','birthDate','passportIssueDate','country','kppDate','days','hostel','room','bed'],
};

const SAMPLE_DATA = {
    guestName: 'Иванов Иван',
    hostel: 'Хостел №1',
    room: '101',
    bed: '2',
    checkIn: '22.02.2026',
    checkOut: '25.02.2026',
    days: '3',
    amount: '150 000',
    phone: '+998 90 123-45-67',
    debtAmount: '50 000',
    category: 'Хозтовары',
    staffName: 'Дилафруз',
    comment: 'Чистящие средства',
    cash: '200 000',
    card: '100 000',
    qr: '0',
    time: '09:00',
    date: '22.02.2026',
    activeGuests: '12',
    revenue: '850 000',
    expenses: '45 000',
    extendDays: '3',
    recordType: 'Расход',
    address: 'Ташкент, ул. Навои, 12',
    daysLeft: '2',
    passport: 'AA1234567',
    birthDate: '15.03.1990',
    passportIssueDate: '12.07.2020',
};

const fillTemplate = (tpl, data) =>
    tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => data[k] ?? `{{${k}}}`);

// Безопасный рендер шаблона для предпросмотра: экранируем весь HTML,
// затем разрешаем только <b> и <i> из тела шаблона.
const escHtml = (s) =>
    String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const safeRenderTemplate = (tpl, data) => {
    // 1. Экранируем весь HTML в теле шаблона
    const escaped = escHtml(tpl);
    // 2. Заменяем {{key}} на экранированные значения переменных
    const filled = escaped.replace(/\{\{(\w+)\}\}/g, (_, k) =>
        escHtml(String(data[k] ?? `{{${k}}}`)));
    // 3. Восстанавливаем только &lt;b&gt; → <strong> и &lt;i&gt; → <em>
    return filled
        .replace(/&lt;b&gt;(.*?)&lt;\/b&gt;/gs, '<strong>$1</strong>')
        .replace(/&lt;i&gt;(.*?)&lt;\/i&gt;/gs, '<em>$1</em>');
};

// ─── Input style ──────────────────────────────────────────────────────────────
const inp = "w-full px-3 py-2 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all text-sm text-slate-700";
const card = "bg-white rounded-2xl border border-slate-200 shadow-sm";

// ─── Toggle ───────────────────────────────────────────────────────────────────
const Toggle = ({ val, onChange }) => (
    <button onClick={() => onChange(!val)}
        className={`relative w-10 h-5 rounded-full transition-colors shrink-0 ${val ? 'bg-emerald-500' : 'bg-slate-200'}`}>
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${val ? 'left-5' : 'left-0.5'}`}/>
    </button>
);

// ─── Recipient Modal ──────────────────────────────────────────────────────────
const RecipientModal = ({ recipient, onSave, onClose, t = (k) => k }) => {
    const [form, setForm] = useState(() => recipient || {
        name: '', telegramId: '', active: true,
        notifications: Object.fromEntries(Object.keys(NOTIFICATION_TYPES).map(k => [k, k === 'kppAlert' ? false : true]))
    });
    const [err, setErr] = useState('');
    const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
    const setNotif = (k, v) => setForm(f => ({ ...f, notifications: { ...f.notifications, [k]: v } }));

    // Detect if user entered a group ID without the required -100 prefix
    const tid = form.telegramId.trim();
    const looksLikeWrongGroupId = tid.startsWith('-') && !tid.startsWith('-100') && /^-\d+$/.test(tid);
    const fixedGroupId = tid.startsWith('-') ? `-100${tid.slice(1)}` : tid;

    const handleSave = () => {
        if (!form.name.trim()) { setErr(t('tgErrEnterName')); return; }
        if (!form.telegramId.trim()) { setErr(t('tgErrEnterTgId')); return; }
        if (!/^-?\d+$/.test(tid)) { setErr(t('tgErrTgIdDigits')); return; }
        if (form.threadId && !/^\d+$/.test(form.threadId.trim())) { setErr(t('tgErrThreadDigits')); return; }
        onSave({ ...form, telegramId: tid, name: form.name.trim(), threadId: form.threadId?.trim() || '' });
    };

    const selectAll = (val) =>
        setForm(f => ({ ...f, notifications: Object.fromEntries(Object.keys(NOTIFICATION_TYPES).map(k => [k, val])) }));

    return (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 px-4 pt-4 pb-20 md:pb-4">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[calc(90vh-4rem)] md:max-h-[90vh] flex flex-col overflow-hidden">
                <div className="sticky top-0 bg-white border-b border-slate-100 px-6 py-4 flex items-center justify-between">
                    <div className="font-black text-lg text-slate-800">
                        {recipient ? t('tgEditRecipient') : `+ ${t('tgNewRecipient')}`}
                    </div>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors">
                        <X size={20}/>
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-6 space-y-4">
                    <div className="bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 text-xs text-blue-700 space-y-1.5">
                        <div className="font-black text-blue-800 mb-1">📖 {t('tgHowToGetId')}</div>
                        <div><b>{t('tgIdHelpPersonalLabel')}</b> {t('tgIdHelpPersonalPre')} <code className="bg-blue-100 px-1 rounded">@userinfobot</code> {t('tgIdHelpPersonalPost')}</div>
                        <div><b>{t('tgIdHelpGroup1Label')}</b> {t('tgIdHelpGroup1Pre')} <code className="bg-blue-100 px-1 rounded">web.telegram.org</code> {t('tgIdHelpGroup1Mid')} <code className="bg-blue-100 px-1 rounded">.../#-1001234567890</code> {t('tgIdHelpGroup1Post')}</div>
                        <div><b>{t('tgIdHelpGroup2Label')}</b> {t('tgIdHelpGroup2Pre')} <code className="bg-blue-100 px-1 rounded">@userinfobot</code> {t('tgIdHelpGroup2Post')}</div>
                        <div><b>{t('tgIdHelpThreadLabel')}</b> {t('tgIdHelpThreadPre')} <code className="bg-blue-100 px-1 rounded">@RawDataBot</code> {t('tgIdHelpThreadMid')} <code className="bg-blue-100 px-1 rounded">message_thread_id</code></div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase">{t('tgNameDesc')}</label>
                            <input className={inp} placeholder={t('tgNamePlaceholder')} value={form.name} onChange={e => set('name', e.target.value)}/>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase">Telegram ID <span className="text-slate-400 normal-case">{t('tgPersonalOrGroup')}</span></label>
                            <input className={inp} placeholder={t('tgTgIdPlaceholder')} value={form.telegramId} onChange={e => set('telegramId', e.target.value)}/>
                        </div>
                    </div>
                    {/* Предупреждение о неправильном формате группового ID */}
                    {looksLikeWrongGroupId && (
                        <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 flex items-start gap-2">
                            <span className="text-amber-500 mt-0.5">⚠️</span>
                            <div className="flex-1 text-xs text-amber-800">
                                <div className="font-bold mb-1">{t('tgWrongGroupIdTitle')}</div>
                                <div>{t('tgSupergroupNeedPrefix')} <code className="bg-amber-100 px-1 rounded font-mono">-100</code>. {t('tgYourId')} <code className="bg-amber-100 px-1 rounded font-mono">{tid}</code> {t('tgShouldProbablyBe')} <code className="bg-amber-100 px-1 rounded font-mono">{fixedGroupId}</code></div>
                                <button onClick={() => set('telegramId', fixedGroupId)}
                                    className="mt-1.5 px-3 py-1 bg-amber-500 text-white rounded-lg font-bold text-[11px] hover:bg-amber-600 transition-colors">
                                    {t('tgFixAuto')} {fixedGroupId}
                                </button>
                            </div>
                        </div>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase">Thread ID <span className="text-slate-400 normal-case">{t('tgGroupTab')}</span></label>
                            <input className={inp} placeholder={t('tgOptional')} value={form.threadId || ''} onChange={e => set('threadId', e.target.value)}/>
                            <p className="text-[10px] text-slate-400 mt-1">{t('tgThreadHint')}</p>
                        </div>
                        <div className="flex items-center p-3 bg-slate-50 rounded-xl">
                            <div className="flex-1">
                                <div className="text-sm font-semibold text-slate-700">{t('tgActiveLabel')}</div>
                                <div className="text-[10px] text-slate-400">{t('tgReceivesNotifs')}</div>
                            </div>
                            <Toggle val={form.active} onChange={v => set('active', v)}/>
                        </div>
                    </div>

                    <div>
                        <div className="flex items-center justify-between mb-2">
                            <label className="text-xs font-black text-slate-500 uppercase">{t('tgNotifications')}</label>
                            <div className="flex gap-2">
                                <button onClick={() => selectAll(true)} className="text-xs text-emerald-600 hover:text-emerald-700 font-bold">{t('tgAll')}</button>
                                <span className="text-slate-300">|</span>
                                <button onClick={() => selectAll(false)} className="text-xs text-rose-500 hover:text-rose-600 font-bold">{t('tgNone')}</button>
                            </div>
                        </div>
                        <div className="space-y-2">
                            {Object.entries(CATEGORIES).map(([catKey, cat]) => {
                                const types = Object.entries(NOTIFICATION_TYPES).filter(([, v]) => v.category === catKey);
                                if (!types.length) return null;
                                return (
                                    <div key={catKey} className="border border-slate-100 rounded-xl overflow-hidden">
                                        <div className="bg-slate-50 px-3 py-1.5 text-xs font-black text-slate-500 uppercase tracking-wide">
                                            {ico(cat.icon)} {t(cat.label)}
                                        </div>
                                        <div className="divide-y divide-slate-50">
                                            {types.map(([typeKey, type]) => (
                                                <div key={typeKey} className="flex items-center justify-between px-3 py-2">
                                                    <span className="text-sm text-slate-700">{ico(type.icon)} {t(type.label)}</span>
                                                    <Toggle val={form.notifications?.[typeKey] ?? true} onChange={v => setNotif(typeKey, v)}/>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>

                {err && <div className="px-4 py-2 text-sm text-red-500 font-semibold bg-red-50 border-t border-red-100">{err}</div>}
                <div className="p-4 border-t border-slate-100 flex items-center gap-2">
                    <button onClick={onClose} className="btn-cancel flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold text-sm hover:bg-slate-50 transition-colors">
                        {t('cancel')}
                    </button>
                    <button onClick={handleSave} className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white font-bold text-sm hover:bg-indigo-700 transition-colors">
                        {recipient ? t('save') : t('add')}
                    </button>
                </div>
            </div>
        </div>
    );
};

// ─── Template Editor ──────────────────────────────────────────────────────────
const TemplateEditor = ({ typeKey, template, onSave, onClose, t = (k) => k }) => {
    const type = NOTIFICATION_TYPES[typeKey];
    const vars = TEMPLATE_VARS[typeKey] || [];
    const [body, setBody] = useState(template || DEFAULT_TEMPLATES[typeKey] || '');
    const [showPreview, setShowPreview] = useState(false);
    const textareaRef = React.useRef();

    const insertVar = (v) => {
        const ta = textareaRef.current;
        if (!ta) return;
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        const newVal = body.slice(0, start) + `{{${v}}}` + body.slice(end);
        setBody(newVal);
        setTimeout(() => { ta.selectionStart = ta.selectionEnd = start + v.length + 4; ta.focus(); }, 0);
    };

    const resetToDefault = () => {
        if (DEFAULT_TEMPLATES[typeKey]) setBody(DEFAULT_TEMPLATES[typeKey]);
    };

    return (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
                <div className="sticky top-0 bg-white border-b border-slate-100 px-6 py-4 flex items-center justify-between">
                    <div>
                        <div className="font-black text-lg text-slate-800">
                            {ico(type?.icon)} {t('tgTemplateLabel')} {type ? t(type.label) : ''}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">{t('tgHtmlFormatting')} &lt;b&gt; &lt;i&gt; &lt;code&gt;</div>
                    </div>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors">
                        <X size={20}/>
                    </button>
                </div>
                <div className="p-6 space-y-4">
                    {/* Variable chips */}
                    <div>
                        <div className="text-xs font-black text-slate-500 uppercase mb-2">{t('tgAvailableVars')}</div>
                        <div className="flex flex-wrap gap-1.5">
                            {vars.map(v => (
                                <button key={v} onClick={() => insertVar(v)}
                                    className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-mono font-bold transition-colors border border-indigo-100">
                                    {`{{${v}}}`}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Editor / Preview tabs */}
                    <div className="flex rounded-xl overflow-hidden border border-slate-200">
                        <button onClick={() => setShowPreview(false)}
                            className={`flex-1 py-2 text-sm font-bold transition-colors ${!showPreview ? 'bg-slate-800 text-white' : 'bg-slate-50 text-slate-500 hover:bg-slate-100'}`}>
                            ✏️ {t('tgEditor')}
                        </button>
                        <button onClick={() => setShowPreview(true)}
                            className={`flex-1 py-2 text-sm font-bold transition-colors ${showPreview ? 'bg-slate-800 text-white' : 'bg-slate-50 text-slate-500 hover:bg-slate-100'}`}>
                            👁 {t('preview')}
                        </button>
                    </div>

                    {!showPreview ? (
                        <textarea ref={textareaRef}
                            className={`${inp} h-52 resize-none font-mono text-xs leading-relaxed`}
                            value={body} onChange={e => setBody(e.target.value)}
                            placeholder={t('tgNotifTextPlaceholder')}/>
                    ) : (
                        <div className="bg-[#efebe9] rounded-2xl p-4 min-h-[13rem]">
                            <div className="bg-white rounded-xl p-3 shadow-sm inline-block max-w-xs w-full">
                                <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-100">
                                    <div className="w-8 h-8 rounded-full bg-blue-500 flex items-center justify-center text-white text-xs font-bold">H</div>
                                    <div>
                                        <div className="text-xs font-bold text-slate-700">Hostella Bot</div>
                                        <div className="text-[10px] text-slate-400">{t('tgJustNow')}</div>
                                    </div>
                                </div>
                                <pre className="text-sm text-slate-800 whitespace-pre-wrap font-sans leading-relaxed"
                                    dangerouslySetInnerHTML={{
                                        __html: safeRenderTemplate(body, SAMPLE_DATA)
                                    }}
                                />
                            </div>
                        </div>
                    )}

                    <div className="flex items-center gap-2">
                        <button onClick={resetToDefault}
                            className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-500 border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors">
                            <RefreshCw size={13}/> {t('tgDefault')}
                        </button>
                        <div className="flex-1"/>
                        <button onClick={onClose} className="btn-cancel px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold text-sm hover:bg-slate-50 transition-colors">
                            {t('cancel')}
                        </button>
                        <button onClick={() => onSave(body)}
                            className="px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold text-sm hover:bg-indigo-700 transition-colors">
                            {t('save')}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

// ─── Custom type modal ────────────────────────────────────────────────────────
const CustomTypeModal = ({ onSave, onClose, t = (k) => k }) => {
    const [form, setForm] = useState({ id: '', label: '', icon: '🔔', category: 'guests' });
    const [err, setErr] = useState('');
    const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

    const handleSave = () => {
        const id = form.id.trim().replace(/[^a-zA-Z0-9_]/g, '');
        if (!id) { setErr(t('tgErrEnterId')); return; }
        if (NOTIFICATION_TYPES[id]) { setErr(t('tgErrTypeExists')); return; }
        if (!form.label.trim()) { setErr(t('tgErrEnterLabel')); return; }
        onSave({ id, label: form.label.trim(), icon: form.icon, category: form.category });
    };

    return (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                    <div className="font-black text-lg text-slate-800">✨ {t('tgNewNotifType')}</div>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X size={20}/></button>
                </div>
                <div className="p-6 space-y-3">
                    <div className="grid grid-cols-5 gap-2">
                        <div className="col-span-1">
                            <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase">{t('tgIcon')}</label>
                            <input className={inp + ' text-center text-lg'} maxLength={2} value={form.icon} onChange={e => set('icon', e.target.value)}/>
                        </div>
                        <div className="col-span-4">
                            <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase">{t('tgTypeName')}</label>
                            <input className={inp} placeholder={t('tgTypeNamePlaceholder')} value={form.label} onChange={e => set('label', e.target.value)}/>
                        </div>
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase">{t('tgIdLatin')}</label>
                        <input className={inp + ' font-mono'} placeholder="myCustomType" value={form.id} onChange={e => set('id', e.target.value)}/>
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase">{t('category')}</label>
                        <select className={inp} value={form.category} onChange={e => set('category', e.target.value)}>
                            {Object.entries(CATEGORIES).map(([k, v]) => (
                                <option key={k} value={k}>{icoText(v.icon)}{t(v.label)}</option>
                            ))}
                        </select>
                    </div>
                    {err && <div className="text-sm text-red-500 font-semibold">{err}</div>}
                    <div className="flex gap-2 pt-1">
                        <button onClick={onClose} className="btn-cancel flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold text-sm hover:bg-slate-50 transition-colors">{t('cancel')}</button>
                        <button onClick={handleSave} className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white font-bold text-sm hover:bg-indigo-700 transition-colors">{t('tgCreate')}</button>
                    </div>
                </div>
            </div>
        </div>
    );
};

// ─── Main View ────────────────────────────────────────────────────────────────
const TelegramSettingsView = ({ settings, onSaveSettings, onTestMessage, currentUser, lang = 'ru' }) => {
    const t = k => TRANSLATIONS[lang]?.[k] || k;
    const [tab, setTab] = useState('recipients');

    // ── Recipients ──
    const [editRecipient, setEditRecipient] = useState(null);
    const [recipientModal, setRecipientModal] = useState(false);
    const [expandedRecipient, setExpandedRecipient] = useState(null);

    // ── Templates ──
    const [editTemplate, setEditTemplate] = useState(null);
    const [showCustomTypeModal, setShowCustomTypeModal] = useState(false);

    // ── Test ──
    const [testType, setTestType] = useState('checkin');
    const [testRecipientId, setTestRecipientId] = useState('');
    const [isTesting, setIsTesting] = useState(false);
    const [testResult, setTestResult] = useState(null);
    const [saving, setSaving] = useState(false);

    const recipients = settings?.recipients || [];
    const templates = { ...DEFAULT_TEMPLATES, ...(settings?.templates || {}) };
    const customTypes = settings?.customTypes || {};
    const allTypes = { ...NOTIFICATION_TYPES, ...customTypes };

    // Derived stats
    const activeCount = recipients.filter(r => r.active).length;
    const totalNotifEnabled = recipients.reduce((sum, r) => {
        return sum + Object.values(r.notifications || {}).filter(Boolean).length;
    }, 0);

    // ─────────────── Handlers ────────────────────────────────────────────────
    const saveSettings = async (patch) => {
        setSaving(true);
        try {
            await onSaveSettings({ ...settings, ...patch });
        } finally {
            setSaving(false);
        }
    };

    const handleSaveRecipient = async (data) => {
        const existing = [...recipients];
        const idx = existing.findIndex(r => r.id === data.id);
        if (idx >= 0) existing[idx] = data;
        else existing.push({ ...data, id: Date.now().toString() });
        await saveSettings({ recipients: existing });
        setRecipientModal(false);
        setEditRecipient(null);
    };

    const handleDeleteRecipient = async (id) => {
        if (!confirm(t('tgConfirmDeleteRecipient'))) return;
        await saveSettings({ recipients: recipients.filter(r => r.id !== id) });
    };

    const handleToggleRecipient = async (id, active) => {
        await saveSettings({ recipients: recipients.map(r => r.id === id ? { ...r, active } : r) });
    };

    const handleSaveTemplate = async (typeKey, body) => {
        await saveSettings({ templates: { ...(settings?.templates || {}), [typeKey]: body } });
        setEditTemplate(null);
    };

    const handleResetTemplate = async (typeKey) => {
        if (!confirm(t('tgConfirmResetTemplate'))) return;
        const tpls = { ...(settings?.templates || {}) };
        delete tpls[typeKey];
        await saveSettings({ templates: tpls });
    };

    const handleToggleType = async (typeKey, active) => {
        const disabledTypes = new Set(settings?.disabledTypes || []);
        if (active) disabledTypes.delete(typeKey); else disabledTypes.add(typeKey);
        await saveSettings({ disabledTypes: [...disabledTypes] });
    };

    const handleAddCustomType = async (data) => {
        await saveSettings({ customTypes: { ...(settings?.customTypes || {}), [data.id]: { label: data.label, icon: data.icon, category: data.category, } } });
        setShowCustomTypeModal(false);
    };

    const handleDeleteCustomType = async (typeKey) => {
        if (!confirm(t('tgConfirmDeleteType'))) return;
        const ct = { ...(settings?.customTypes || {}) };
        delete ct[typeKey];
        await saveSettings({ customTypes: ct });
    };

    const handleTest = async () => {
        if (!testRecipientId) { setTestResult({ ok: false, msg: t('tgSelectRecipientErr') }); return; }
        setIsTesting(true);
        setTestResult(null);
        try {
            const recipient = recipients.find(r => r.id === testRecipientId);
            const body = templates[testType] || DEFAULT_TEMPLATES[testType] || '🔔 Тест';
            const text = `🧪 <b>ТЕСТОВАЯ ЗАПИСЬ</b>\n${fillTemplate(body, { ...SAMPLE_DATA, _test: true })}`;
            await onTestMessage({ text, chatIds: [{ chatId: recipient.telegramId, threadId: recipient.threadId || '' }] });
            setTestResult({ ok: true, msg: t('tgSentTo').replace('{name}', recipient.name).replace('{id}', recipient.telegramId) });
        } catch (e) {
            setTestResult({ ok: false, msg: e.message || t('tgSendError') });
        } finally {
            setIsTesting(false);
        }
    };

    // ─────────────── Render ──────────────────────────────────────────────────
    // КПП-бот получатели
    const [kppRecipientModal, setKppRecipientModal]     = useState(false);
    const [kppEditRecipient, setKppEditRecipient]       = useState(null);
    const [kppExpandedRec, setKppExpandedRec]           = useState(null);

    const kppRecipients = settings?.kppBotRecipients || [];

    const handleSaveKppRecipient = async (data) => {
        const existing = [...kppRecipients];
        const idx = existing.findIndex(r => r.id === data.id);
        if (idx >= 0) existing[idx] = data;
        else existing.push({ ...data, id: Date.now().toString() });
        await saveSettings({ kppBotRecipients: existing });
        setKppRecipientModal(false);
        setKppEditRecipient(null);
    };

    const handleDeleteKppRecipient = async (id) => {
        if (!confirm(t('tgConfirmDeleteRecipient'))) return;
        await saveSettings({ kppBotRecipients: kppRecipients.filter(r => r.id !== id) });
    };

    const handleToggleKppRecipient = async (id, active) => {
        await saveSettings({ kppBotRecipients: kppRecipients.map(r => r.id === id ? { ...r, active } : r) });
    };

    const tabList = [
        { id: 'recipients', icon: Users, label: t('tgTabRecipients'), badge: activeCount },
        { id: 'templates',  icon: MessageSquare, label: t('tgTabTemplates') },
        { id: 'bots',       icon: Settings, label: t('tgTabBots') },
        { id: 'test',       icon: TestTube2, label: t('tgTabTest') },
    ];

    return (
        <div className="space-y-4">
            {/* Шапка экрана — как в настройках */}
            <div className="pg-head">
                <div className="flex items-center gap-3 min-w-0">
                    <span className="pg-tile"><Send size={19}/></span>
                    <div className="min-w-0">
                        <h1 className="pg-title">{t('tgTitle')}</h1>
                        <p className="pg-sub">{t('tgHeaderStats').replace('{a}', activeCount).replace('{b}', totalNotifEnabled)}</p>
                    </div>
                </div>
                {saving && (
                    <div className="flex items-center gap-2 text-sm text-slate-500 px-3 py-1.5 rounded-xl border border-slate-200">
                        <RefreshCw size={13} className="animate-spin"/>
                        {t('tgSaving')}
                    </div>
                )}
            </div>

            <div className="pg-tabs" role="tablist">
                {tabList.map(tb => {
                    const Icon = tb.icon;
                    return (
                        <button key={tb.id} role="tab" aria-selected={tab === tb.id} onClick={() => setTab(tb.id)} className={tab === tb.id ? 'is-on' : ''}>
                            <Icon size={15}/>
                            {tb.label}
                            {tb.badge > 0 && <span className="tg-badge">{tb.badge}</span>}
                        </button>
                    );
                })}
            </div>

            {/* ── TAB: RECIPIENTS ── */}
            {tab === 'recipients' && (
                <div className="space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-3">
                        <div className="text-sm text-slate-500 min-w-0 flex-1">
                            {recipients.length === 0 && t('tgNoRecipientsAddFirst')}
                        </div>
                        <button onClick={() => { setEditRecipient(null); setRecipientModal(true); }}
                            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-xl font-bold text-sm hover:bg-indigo-700 transition-colors shadow-sm">
                            <Plus size={16}/> {t('tgAddRecipient')}
                        </button>
                    </div>

                    {recipients.length === 0 ? (
                        <div className={`${card} p-8 text-center`}>
                            <div className="flex justify-center mb-3"><span className="pg-tile"><Inbox size={20}/></span></div>
                            <div className="text-lg font-black text-slate-700 mb-1">{t('tgRecipientsEmpty')}</div>
                            <div className="text-sm text-slate-400 mb-5">{t('tgRecipientsEmptyDesc1')}<br/>{t('tgRecipientsEmptyDesc2')}</div>
                            <button onClick={() => { setEditRecipient(null); setRecipientModal(true); }}
                                className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 transition-colors">
                                <Plus size={16}/> {t('tgAddFirstRecipient')}
                            </button>
                            <div className="mt-5 pt-5 border-t border-slate-100">
                                <div className="text-xs text-slate-400 mb-3">{t('tgOrImportPreset')}</div>
                                <button onClick={async () => {
                                    const defaults = [
                                        { id: Date.now().toString(), name: 'Admin 1 (Sherzod)', telegramId: '7029598539', active: true, notifications: Object.fromEntries(Object.keys(allTypes).map(k => [k, true])) },
                                        { id: (Date.now()+1).toString(), name: 'Admin 2 (Farhodjon)', telegramId: '6953132612', active: true, notifications: Object.fromEntries(Object.keys(allTypes).map(k => [k, true])) },
                                        { id: (Date.now()+2).toString(), name: 'Admin 3 (Sardor)', telegramId: '972047654', active: true, notifications: Object.fromEntries(Object.keys(allTypes).map(k => [k, true])) },
                                    ];
                                    await saveSettings({ recipients: defaults });
                                }} className="inline-flex items-center gap-2 px-4 py-2 bg-slate-100 text-slate-700 rounded-xl font-bold text-sm hover:bg-slate-200 transition-colors">
                                    <Upload size={14}/> {t('tgImport3Preset')}
                                </button>
                            </div>
                        </div>
                    ) : (
                        recipients.map(r => {
                            const enabledCount = Object.keys(allTypes).filter(k => r.notifications?.[k] !== false).length;
                            const totalCount = Object.keys(allTypes).length;
                            const isExpanded = expandedRecipient === r.id;

                            return (
                                <div key={r.id} className={`${card} overflow-hidden transition-all`}>
                                    <div className="p-4">
                                        <div className="flex items-center gap-3">
                                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0 ${r.active ? 'bg-emerald-100' : 'bg-slate-100'}`}>
                                                {r.active ? '🟢' : '⚫'}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <span className="font-black text-slate-800">{r.name}</span>
                                                    {!r.active && <span className="text-[10px] font-bold bg-slate-100 text-slate-400 px-2 py-0.5 rounded-full">{t('tgDisabledBadge')}</span>}
                                                </div>
                                                <div className="text-xs text-slate-400 font-mono mt-0.5">
                                                    ID: {r.telegramId}{r.threadId ? ` · 💬 ${t('tgThreadShort')} ${r.threadId}` : ''} · {enabledCount}/{totalCount} {t('tgNotifsWord')}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <Toggle val={r.active} onChange={v => handleToggleRecipient(r.id, v)}/>
                                                <button onClick={() => setExpandedRecipient(isExpanded ? null : r.id)}
                                                    className="p-1.5 text-slate-400 hover:text-slate-600 transition-colors"
                                                    title={t('tgSubscriptions')}>
                                                    {isExpanded ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}
                                                </button>
                                                <button onClick={() => { setEditRecipient(r); setRecipientModal(true); }}
                                                    className="p-1.5 text-indigo-400 hover:text-indigo-600 transition-colors" title={t('edit')}>
                                                    <Edit2 size={16}/>
                                                </button>
                                                <button onClick={() => handleDeleteRecipient(r.id)}
                                                    className="p-1.5 text-red-400 hover:text-red-600 transition-colors" title={t('delete')}>
                                                    <Trash2 size={16}/>
                                                </button>
                                            </div>
                                        </div>

                                        {/* Progress bar */}
                                        <div className="mt-3 flex items-center gap-2">
                                            <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                                <div className="h-full bg-emerald-400 rounded-full transition-all"
                                                    style={{ width: `${totalCount > 0 ? (enabledCount / totalCount) * 100 : 0}%` }}/>
                                            </div>
                                            <span className="text-xs text-slate-400 font-bold shrink-0">{enabledCount}/{totalCount}</span>
                                        </div>
                                    </div>

                                    {/* Expanded subscriptions */}
                                    {isExpanded && (
                                        <div className="border-t border-slate-100 bg-slate-50/50 p-4">
                                            <div className="space-y-3">
                                                {Object.entries(CATEGORIES).map(([catKey, cat]) => {
                                                    const types = Object.entries(allTypes).filter(([, v]) => v.category === catKey);
                                                    if (!types.length) return null;
                                                    return (
                                                        <div key={catKey}>
                                                            <div className="text-[10px] font-black text-slate-400 uppercase mb-1.5">{ico(cat.icon)} {t(cat.label)}</div>
                                                            <div className="grid grid-cols-2 gap-1">
                                                                {types.map(([typeKey, type]) => {
                                                                    const on = r.notifications?.[typeKey] ?? true;
                                                                    return (
                                                                        <div key={typeKey} className="flex items-center gap-2 text-xs text-slate-600">
                                                                            <span className={on ? 'text-emerald-500' : 'text-slate-300'}>●</span>
                                                                            <span className={on ? '' : 'text-slate-400 line-through'}>{ico(type.icon)} {t(type.label)}</span>
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })
                    )}
                </div>
            )}

            {/* ── TAB: TEMPLATES ── */}
            {tab === 'templates' && (
                <div className="space-y-3">
                    <div className="flex items-center justify-between">
                        <div className="text-xs text-slate-400">{t('tgTemplatesHint')}</div>
                        <button onClick={() => setShowCustomTypeModal(true)}
                            className="flex items-center gap-2 px-4 py-2 bg-purple-600 text-white rounded-xl font-bold text-sm hover:bg-purple-700 transition-colors shadow-sm">
                            <Sparkles size={15}/> {t('tgNewType')}
                        </button>
                    </div>

                    {Object.entries(CATEGORIES).map(([catKey, cat]) => {
                        const types = Object.entries(allTypes).filter(([, v]) => v.category === catKey);
                        if (!types.length) return null;
                        return (
                            <div key={catKey} className={card}>
                                <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2">
                                    <span className="text-base">{ico(cat.icon)}</span>
                                    <span className="font-black text-slate-700 text-sm uppercase tracking-wide">{t(cat.label)}</span>
                                </div>
                                <div className="divide-y divide-slate-50">
                                    {types.map(([typeKey, type]) => {
                                        const isCustom = !!customTypes[typeKey];
                                        const hasCustomTpl = !!(settings?.templates?.[typeKey]);
                                        const isDisabled = (settings?.disabledTypes || []).includes(typeKey);
                                        const tplPreview = (templates[typeKey] || '').split('\n')[0];

                                        return (
                                            <div key={typeKey} className={`flex items-center gap-3 px-4 py-3 ${isDisabled ? 'opacity-50' : ''}`}>
                                                <span className="text-xl shrink-0">{ico(type.icon)}</span>
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-sm font-bold text-slate-700">{t(type.label)}</span>
                                                        {hasCustomTpl && <span className="text-[10px] text-amber-600 font-black">★ {t('tgModifiedBadge')}</span>}
                                                        {isCustom && <span className="text-[10px] bg-purple-100 text-purple-600 font-black px-1.5 py-0.5 rounded-full">custom</span>}
                                                    </div>
                                                    <div className="text-xs text-slate-400 truncate mt-0.5 font-mono">{tplPreview}</div>
                                                </div>
                                                <div className="flex items-center gap-1 shrink-0">
                                                    <Toggle val={!isDisabled} onChange={v => handleToggleType(typeKey, v)}/>
                                                    <button onClick={() => setEditTemplate(typeKey)}
                                                        className="p-1.5 text-indigo-400 hover:text-indigo-600 transition-colors" title={t('tgEditTemplate')}>
                                                        <Edit2 size={15}/>
                                                    </button>
                                                    {hasCustomTpl && (
                                                        <button onClick={() => handleResetTemplate(typeKey)}
                                                            className="p-1.5 text-amber-400 hover:text-amber-600 transition-colors" title={t('tgResetToDefault')}>
                                                            <RefreshCw size={15}/>
                                                        </button>
                                                    )}
                                                    {isCustom && (
                                                        <button onClick={() => handleDeleteCustomType(typeKey)}
                                                            className="p-1.5 text-red-400 hover:text-red-600 transition-colors" title={t('tgDeleteType')}>
                                                            <Trash2 size={15}/>
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* ── TAB: BOTS ── */}
            {tab === 'bots' && (
                <div className="space-y-4">
                    {/* Основной бот */}
                    <div className={`${card} p-5`}>
                        <div className="flex items-center justify-between mb-2">
                            <div className="text-sm font-black text-slate-700">🤖 {t('tgMainBot')}</div>
                            <span className="text-xs bg-emerald-100 text-emerald-700 font-bold px-2.5 py-0.5 rounded-full">
                                {t('tgActiveCount').replace('{n}', recipients.filter(r => r.active).length)}
                            </span>
                        </div>
                        <div className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3">
                            {t('tgTokenViaVar')} <code className="bg-slate-200 px-1 rounded font-mono">TELEGRAM_BOT_TOKEN</code> Firebase Cloud Functions.
                            {' '}{t('tgRecipientsManagedIn')} <b>{t('tgTabRecipients')}</b>.
                        </div>
                    </div>

                    {/* КПП-бот */}
                    <div className={`${card} overflow-hidden`}>
                        {/* Заголовок */}
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <div className="text-sm font-black text-slate-700 flex items-center gap-2">
                                    📍 {t('tgKppBot')}
                                    <span className="text-[11px] bg-emerald-100 text-emerald-700 font-bold px-2 py-0.5 rounded-full">🔒 {t('tgTokenOnServer')}</span>
                                </div>
                                <div className="text-xs text-slate-400 mt-0.5">{t('tgActiveTotal').replace('{a}', kppRecipients.filter(r=>r.active).length).replace('{b}', kppRecipients.length)}</div>
                            </div>
                            <button onClick={() => { setKppEditRecipient(null); setKppRecipientModal(true); }}
                                className="flex items-center gap-1.5 px-3 py-2 bg-indigo-600 text-white rounded-xl font-bold text-xs hover:bg-indigo-700 transition-colors">
                                <Plus size={14}/> {t('tgAddRecipient')}
                            </button>
                        </div>

                        {/* Токен — на сервере (Secret Manager), не в Firestore */}
                        <div className="px-5 py-4 border-b border-slate-100">
                            <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                                🔒 {t('tgKppTokenServerInfo')} <code className="bg-slate-200 px-1 rounded font-mono">firebase functions:secrets:set KPP_BOT_TOKEN</code>.
                            </div>
                        </div>

                        {/* Получатели КПП-бота */}
                        {kppRecipients.length === 0 ? (
                            <div className="px-5 py-8 text-center">
                                <div className="flex justify-center mb-2"><span className="pg-tile"><Inbox size={20}/></span></div>
                                <div className="text-sm font-bold text-slate-600 mb-1">{t('tgNoRecipients')}</div>
                                <div className="text-xs text-slate-400 mb-4">{t('tgKppEmptyDesc')}</div>
                                <button onClick={() => { setKppEditRecipient(null); setKppRecipientModal(true); }}
                                    className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-xl font-bold text-sm hover:bg-indigo-700 transition-colors">
                                    <Plus size={15}/> {t('tgAddFirstRecipient')}
                                </button>
                            </div>
                        ) : (
                            <div className="divide-y divide-slate-50">
                                {kppRecipients.map(r => {
                                    const enabledCount = Object.keys(allTypes).filter(k => r.notifications?.[k] !== false).length;
                                    const totalCount = Object.keys(allTypes).length;
                                    const isExpanded = kppExpandedRec === r.id;
                                    return (
                                        <div key={r.id} className="p-4">
                                            <div className="flex items-center gap-3">
                                                <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-base shrink-0 ${r.active ? 'bg-indigo-100' : 'bg-slate-100'}`}>
                                                    {r.active ? '📍' : '⚫'}
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-black text-slate-800 text-sm">{r.name}</span>
                                                        {!r.active && <span className="text-[10px] font-bold bg-slate-100 text-slate-400 px-2 py-0.5 rounded-full">{t('tgDisabledBadge')}</span>}
                                                    </div>
                                                    <div className="text-xs text-slate-400 font-mono mt-0.5">
                                                        ID: {r.telegramId}{r.threadId ? ` · 💬 ${r.threadId}` : ''} · {enabledCount}/{totalCount}
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    <Toggle val={r.active} onChange={v => handleToggleKppRecipient(r.id, v)}/>
                                                    <button onClick={() => setKppExpandedRec(isExpanded ? null : r.id)}
                                                        className="p-1.5 text-slate-400 hover:text-slate-600 transition-colors">
                                                        {isExpanded ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}
                                                    </button>
                                                    <button onClick={() => { setKppEditRecipient(r); setKppRecipientModal(true); }}
                                                        className="p-1.5 text-indigo-400 hover:text-indigo-600 transition-colors">
                                                        <Edit2 size={16}/>
                                                    </button>
                                                    <button onClick={() => handleDeleteKppRecipient(r.id)}
                                                        className="p-1.5 text-red-400 hover:text-red-600 transition-colors">
                                                        <Trash2 size={16}/>
                                                    </button>
                                                </div>
                                            </div>
                                            <div className="mt-2 flex items-center gap-2">
                                                <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                                    <div className="h-full bg-indigo-400 rounded-full transition-all"
                                                        style={{ width: `${totalCount > 0 ? (enabledCount / totalCount) * 100 : 0}%` }}/>
                                                </div>
                                                <span className="text-xs text-slate-400 font-bold shrink-0">{enabledCount}/{totalCount}</span>
                                            </div>
                                            {isExpanded && (
                                                <div className="mt-3 pt-3 border-t border-slate-100 bg-slate-50/50 rounded-xl p-3 space-y-2">
                                                    {Object.entries(CATEGORIES).map(([catKey, cat]) => {
                                                        const types = Object.entries(allTypes).filter(([, v]) => v.category === catKey);
                                                        if (!types.length) return null;
                                                        return (
                                                            <div key={catKey}>
                                                                <div className="text-[10px] font-black text-slate-400 uppercase mb-1">{ico(cat.icon)} {t(cat.label)}</div>
                                                                <div className="grid grid-cols-2 gap-1">
                                                                    {types.map(([typeKey, type]) => {
                                                                        const on = r.notifications?.[typeKey] ?? true;
                                                                        return (
                                                                            <div key={typeKey} className="flex items-center gap-1.5 text-xs text-slate-600">
                                                                                <span className={on ? 'text-indigo-500' : 'text-slate-300'}>●</span>
                                                                                <span className={on ? '' : 'text-slate-400 line-through'}>{ico(type.icon)} {t(type.label)}</span>
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ── TAB: TEST ── */}
            {tab === 'test' && (
                <div className="space-y-4">
                    <div className={`${card} p-5 space-y-4`}>
                        <div className="text-sm font-black text-slate-700 flex items-center gap-2">
                            <TestTube2 size={16} className="text-indigo-500"/> {t('tgSendTestNotif')}
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase">{t('tgNotifType')}</label>
                                <select className={inp} value={testType} onChange={e => setTestType(e.target.value)}>
                                    {Object.entries(allTypes).map(([k, v]) => (
                                        <option key={k} value={k}>{icoText(v.icon)}{t(v.label)}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase">{t('tgRecipient')}</label>
                                <select className={inp} value={testRecipientId} onChange={e => setTestRecipientId(e.target.value)}>
                                    <option value="">{t('tgSelectRecipientOption')}</option>
                                    {recipients.map(r => (
                                        <option key={r.id} value={r.id}>{r.name} ({r.telegramId})</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        {/* Preview */}
                        <div>
                            <div className="text-xs font-bold text-slate-500 mb-2 uppercase">{t('preview')}</div>
                            <div className="bg-[#efebe9] rounded-2xl p-4">
                                <div className="bg-white rounded-xl p-3 shadow-sm inline-block max-w-xs w-full">
                                    <pre className="text-sm text-slate-800 whitespace-pre-wrap font-sans leading-relaxed"
                                        dangerouslySetInnerHTML={{
                                            __html: safeRenderTemplate(templates[testType] || DEFAULT_TEMPLATES[testType] || '🔔 Тест', SAMPLE_DATA)
                                        }}
                                    />
                                </div>
                            </div>
                        </div>

                        <button onClick={handleTest} disabled={isTesting || !testRecipientId}
                            className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 text-white rounded-xl font-bold text-sm hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
                            {isTesting ? <RefreshCw size={16} className="animate-spin"/> : <Send size={16}/>}
                            {isTesting ? t('tgSending') : t('tgSendTest')}
                        </button>

                        {testResult && (
                            <div className={`flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-semibold ${
                                testResult.ok ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-600 border border-red-200'
                            }`}>
                                {testResult.ok ? <Check size={16}/> : <AlertTriangle size={16}/>}
                                {testResult.msg}
                            </div>
                        )}
                    </div>

                    {/* Info card */}
                    <div className={`${card} p-5`}>
                        <div className="text-sm font-black text-slate-700 mb-3">💡 {t('tgHowToGetIdTitle')}</div>
                        <ol className="space-y-2 text-sm text-slate-600">
                            <li className="flex gap-2"><span className="font-black text-indigo-500 shrink-0">1.</span>{t('tgTestStep1')} <code className="bg-slate-100 px-1.5 py-0.5 rounded text-xs font-mono">@userinfobot</code></li>
                            <li className="flex gap-2"><span className="font-black text-indigo-500 shrink-0">2.</span>{t('tgTestStep2Pre')} <strong>/start</strong> {t('tgTestStep2Post')}</li>
                            <li className="flex gap-2"><span className="font-black text-indigo-500 shrink-0">3.</span>{t('tgTestStep3')}</li>
                            <li className="flex gap-2"><span className="font-black text-indigo-500 shrink-0">4.</span>{t('tgTestStep4')}</li>
                        </ol>
                    </div>
                </div>
            )}

            {/* Modals */}
            {recipientModal && (
                <RecipientModal
                    recipient={editRecipient}
                    onSave={handleSaveRecipient}
                    onClose={() => { setRecipientModal(false); setEditRecipient(null); }}
                    t={t}
                />
            )}
            {kppRecipientModal && (
                <RecipientModal
                    recipient={kppEditRecipient}
                    onSave={handleSaveKppRecipient}
                    onClose={() => { setKppRecipientModal(false); setKppEditRecipient(null); }}
                    t={t}
                />
            )}
            {editTemplate && (
                <TemplateEditor
                    typeKey={editTemplate}
                    template={templates[editTemplate]}
                    onSave={(body) => handleSaveTemplate(editTemplate, body)}
                    onClose={() => setEditTemplate(null)}
                    t={t}
                />
            )}
            {showCustomTypeModal && (
                <CustomTypeModal
                    onSave={handleAddCustomType}
                    onClose={() => setShowCustomTypeModal(false)}
                    t={t}
                />
            )}
        </div>
    );
};

export default TelegramSettingsView;
