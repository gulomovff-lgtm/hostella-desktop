import React, { useState, useRef, useMemo, useCallback } from 'react';
import { X, Camera, Trash2, ChevronLeft, CalendarClock, Plus, Banknote } from 'lucide-react';
import CategoryIcon from '../../utils/categoryIcon';
import { uniformCat } from '../../constants/brandPalette';
import { fmtSum } from '../../utils/helpers';
import { evalExpr, hasOperator } from '../../utils/expenseCalc';
import { getConfig } from '../../utils/appConfig';
import TRANSLATIONS from '../../constants/translations';
import { HOSTEL_IDS } from '../../constants/hostels';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '../../firebase';
import { useFormDraft, useDraftSave, DraftResetButton } from '../../hooks/useFormDraft';

// Встроенные категории — тот же набор, что в разделе «Расходы» (ExpensesView.CAT_META,
// кроме служебных «Аванс»/«Возврат» — они создаются своими потоками).
const BUILTIN_CATS = [
    { key: 'Аренда',              icon: '🏠', bg: '#ede9fe', text: '#6d28d9' },
    { key: 'Коммунальные услуги', icon: '💡', bg: '#e0f2fe', text: '#0369a1' },
    { key: 'Зарплата',            icon: '💼', bg: '#eef2ff', text: '#4338ca' },
    { key: 'Продукты',            icon: '🛒', bg: '#dcfce7', text: '#15803d' },
    { key: 'Налоги',              icon: '🏛️', bg: '#f1f5f9', text: '#475569' },
    { key: 'Регистрация',          icon: '📋', bg: '#ffedd5', text: '#c2410c' },
    { key: 'Интернет',            icon: '🌐', bg: '#ccfbf1', text: '#1a774e' },
    { key: 'Реклама',             icon: '📣', bg: '#fce7f3', text: '#be185d' },
    { key: 'Газ',                 icon: '🔥', bg: '#fff7ed', text: '#c2410c' },
    { key: 'Электричество',       icon: '⚡', bg: '#fefce8', text: '#ca8a04' },
    { key: 'Вода',                icon: '💧', bg: '#eff6ff', text: '#1d4ed8' },
    { key: 'Ремонт',              icon: '🔧', bg: '#f8fafc', text: '#475569' },
    // Раньше всё это кассиры писали в «Другое» (02.11.2026)
    { key: 'Завтрак',             icon: '☕', bg: '#fef3c7', text: '#b45309' },
    { key: 'Яндекс (рабочие)',    icon: '🚕', bg: '#fef9c3', text: '#a16207' },
    { key: 'Хозтовары',           icon: '🧴', bg: '#e0f2fe', text: '#0369a1' },
    { key: 'Вода для кулера',     icon: '🚰', bg: '#eff6ff', text: '#1d4ed8' },
    // Платит админ, не касса — кассиру в плитках не показываем
    { key: 'Турсбор',             icon: '🧳', bg: '#ede9fe', text: '#6d28d9', adminOnly: true },
    { key: 'Охрана',              icon: '🛡️', bg: '#f1f5f9', text: '#475569', adminOnly: true },
    { key: 'Сервисы',             icon: '💻', bg: '#ecfff6', text: '#0b9356', adminOnly: true },
    { key: 'Другое',              icon: '📦', bg: '#f8fafc', text: '#64748b' },
];
// Единый стиль (владелец 05.12.2026): все плитки в фирменном зелёном
BUILTIN_CATS.forEach((m, i) => Object.assign(m, uniformCat(m, i)));

// Карта перевода ДИСПЛЕЯ встроенных категорий. Ключ — то, что хранится в БД
// (не менять!), значение — ключ словаря для показа. Пользовательские категории
// (не из этой карты) показываются как есть.
const CAT_LABEL_KEY = {
    'Аренда': 'emCatRent',
    'Коммунальные услуги': 'utilities',
    'Зарплата': 'salary',
    'Продукты': 'groceries',
    'Налоги': 'emCatTaxes',
    'Регистрация': 'registration',
    'Интернет': 'emCatInternet',
    'Реклама': 'emCatAds',
    'Газ': 'emCatGas',
    'Электричество': 'emCatElectricity',
    'Вода': 'emCatWater',
    'Ремонт': 'emCatRepair',
    'Завтрак': 'emCatBreakfast',
    'Яндекс (рабочие)': 'emCatTaxi',
    'Хозтовары': 'emCatHousehold',
    'Вода для кулера': 'emCatCooler',
    'Другое': 'other',
};

// Палитра для пользовательских категорий (циклично)
const CUSTOM_PALETTE = [uniformCat({})];

// Подбор иконки по названию (копия эвристики раздела «Расходы»)
const guessIcon = (name) => {
    const n = (name || '').toLowerCase().replace(/ё/g, 'е');
    const map = [
        ['газ', '🔥'], ['свет', '⚡'], ['электр', '⚡'], ['вода', '💧'],
        ['аренд', '🏠'], ['помещен', '🏢'], ['офис', '🏢'],
        ['интернет', '🌐'], ['связ', '📡'], ['телефон', '📱'],
        ['зарплат', '💼'], ['аванс', '💰'], ['налог', '🏛️'], ['штраф', '⚠️'],
        ['еда', '🍽️'], ['продукт', '🛒'], ['магазин', '🛍️'],
        ['реклам', '📣'], ['ремонт', '🔧'], ['строит', '🏗️'], ['матери', '🧱'],
        ['уборк', '🧹'], ['регистрац', '📋'], ['докумен', '📄'],
        ['медиц', '💊'], ['транспорт', '🚗'], ['бензин', '⛽'], ['топлив', '⛽'],
        ['банк', '🏦'], ['кредит', '💳'], ['охран', '🛡️'], ['мебел', '🪑'],
        ['техник', '🖥️'], ['принтер', '🖨️'], ['канцеляр', '✏️'], ['посуд', '🍽️'],
        ['бель', '🛏️'], ['стирк', '🧺'], ['прачеч', '🧺'], ['мыл', '🧼'], ['химия', '🧴'],
        ['такси', '🚕'], ['доставк', '📦'], ['подарк', '🎁'], ['праздник', '🎉'],
        ['обучен', '📚'], ['курс', '📚'], ['подписк', '📱'], ['программ', '💻'],
    ];
    const hit = map.find(([k]) => n.includes(k));
    if (hit) return hit[1];
    // Не нашли по смыслу — детерминированно выбираем уникальную иконку по названию,
    // чтобы у каждой категории была СВОЯ (а не общий 📦 на всех).
    const POOL = ['🧾','🗂️','📌','🎯','🧰','🔩','🪣','🧯','🔌','🚪','🪟','🧲','⚙️','🗜️','🛠️','📎','🏷️','🎒','⏰','🔑','💡','🎨','🧿','🌿'];
    let h = 0;
    for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return POOL[h % POOL.length];
};

// Читаем пользовательские категории раздела «Расходы» (localStorage, per-hostel)
const readLsJson = (key, fb) => {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fb; } catch { return fb; }
};

const QUICK_SUMS = [10000, 50000, 100000, 500000];

const MODAL_STYLE = `
    @keyframes exp-step-in { from { opacity: 0; transform: translateX(14px); } to { opacity: 1; transform: translateX(0); } }
    @keyframes exp-step-back { from { opacity: 0; transform: translateX(-14px); } to { opacity: 1; transform: translateX(0); } }
    .exp-step-fwd { animation: exp-step-in 0.22s cubic-bezier(0.4,0,0.2,1) forwards; }
    .exp-step-bwd { animation: exp-step-back 0.22s cubic-bezier(0.4,0,0.2,1) forwards; }
`;

const ExpenseModal = ({ onClose, onSubmit, lang = 'ru', currentUser, initialCategory = '', usersList = [], selectedHostelFilter = '' }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] || k;
    // Показать перевод названия встроенной категории; пользовательские — как есть.
    const catLabel = (key) => (CAT_LABEL_KEY[key] ? t(CAT_LABEL_KEY[key]) : key);
    const isAdmin = currentUser?.role === 'admin' || currentUser?.role === 'super';

    // Полный список категорий — как в разделе «Расходы»: встроенные + центральные
    // (Настройки) + пользовательские, минус архив. У каждого хостела СВОИ категории
    // (ключ localStorage per-hostel), сюда же подмешиваются общие (ключ 'all').
    // Хостелы между собой НЕ смешиваются; админ с фильтром «все» видит всё.
    const hostelKey = ((isAdmin ? selectedHostelFilter : currentUser?.hostelId) || 'all');
    const allCats = useMemo(() => {
        let central = [];
        try { central = (getConfig().expenseCategories || []).filter(c => c && c.name); } catch { /* ignore */ }
        const keys = hostelKey === 'all' ? ['all', ...HOSTEL_IDS] : ['all', hostelKey];
        const custom = [], icons = {}, archived = [];
        keys.forEach(k => {
            readLsJson(`exp_custom_cats_${k}`, []).forEach(n => { if (n && !custom.includes(n)) custom.push(n); });
            Object.assign(icons, readLsJson(`exp_custom_icons_${k}`, {}));
            readLsJson(`exp_archived_cats_${k}`, []).forEach(n => { if (!archived.includes(n)) archived.push(n); });
        });
        const extras = [...new Set([...custom, ...central.map(c => c.name)])]
            .filter(n => n && !BUILTIN_CATS.some(b => b.key === n));
        const extraCats = extras.map((n, i) => ({
            key: n,
            icon: icons[n] || (central.find(c => c.name === n)?.icon) || guessIcon(n),
            ...CUSTOM_PALETTE[i % CUSTOM_PALETTE.length],
        }));
        return [...BUILTIN_CATS.filter(c => isAdmin || !c.adminOnly), ...extraCats].filter(c => !archived.includes(c.key));
    }, [hostelKey, isAdmin]);
    const getLocalDateTimeValue = () => {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        return `${y}-${m}-${d}T${hh}:${mm}`;
    };

    // Черновик: окно переживает перезагрузку программы (DraftScope в App)
    const draft = useFormDraft();
    const d0 = draft.initial || {};
    const [step, setStep] = useState(d0.step || (initialCategory ? 2 : 1)); // 1 = категория, 2 = сумма и детали
    const [stepDir, setStepDir] = useState('fwd');
    const [category, setCategory] = useState(d0.category || initialCategory);
    const [targetStaffId, setTargetStaffId] = useState(d0.targetStaffId || '');
    const [amount, setAmount] = useState(d0.amount || '');
    const [comment, setComment] = useState(d0.comment || '');
    const [expenseDate, setExpenseDate] = useState(() => getLocalDateTimeValue());
    const [currency, setCurrency] = useState(d0.currency || 'uzs'); // 'uzs' | 'usd'
    const [usdAmount, setUsdAmount] = useState(d0.usdAmount || '');
    const [usdRate, setUsdRate] = useState(() => d0.usdRate || getConfig().defaultUsdRate || '');
    const [skipCashbox, setSkipCashbox] = useState(!!d0.skipCashbox);
    const [method, setMethod] = useState(d0.method === 'transfer' ? 'transfer' : 'cash'); // тип расхода — только у админа
    const [loading, setLoading] = useState(false);
    // Фото чека в черновик не попадает — его выбирают заново
    useDraftSave(draft, { step, category, targetStaffId, amount, comment, currency, usdAmount, usdRate, skipCashbox, method }, !loading);
    const [photoFile, setPhotoFile] = useState(null);
    const [photoPreview, setPhotoPreview] = useState(null);
    const [photoUploading, setPhotoUploading] = useState(false);
    const [showDate, setShowDate] = useState(false);
    // Пока курсор в поле суммы — показываем набранное как есть. Разряды на лету
    // («50000» → «50 000») сдвигали курсор на телефоне, и следующий «+» вставал
    // в середину числа: «50000+3000+3000» превращалось в «50+50003+3000».
    const [amountFocused, setAmountFocused] = useState(false);
    const fileRef = useRef();
    const amountRef = useRef();
    const maxExpenseDate = useMemo(() => getLocalDateTimeValue(), []);
    const canBackdate = isAdmin || currentUser?.login === 'fazliddin';
    const canSkipCashbox = currentUser?.login === 'fazliddin';

    const catMeta = allCats.find(c => c.key === category)
        || (category ? { key: category, icon: guessIcon(category), ...CUSTOM_PALETTE[0] } : null);

    // Вычисляем итоговую сумму в сумах
    const computedUzs = useMemo(() => {
        if (currency === 'usd') {
            const d = parseFloat(usdAmount);
            const r = parseFloat(usdRate);
            if (d > 0 && r > 0) return Math.round(d * r);
            return 0;
        }
        const v = evalExpr(amount);
        return isFinite(v) && v > 0 ? Math.round(v) : 0;
    }, [currency, usdAmount, usdRate, amount]);

    const pickCategory = (key) => {
        setCategory(key);
        setStepDir('fwd');
        setStep(2);
        setTimeout(() => amountRef.current?.focus(), 250);
    };
    const goBack = () => { setStepDir('bwd'); setStep(1); };

    // Быстрые суммы: прибавляем к текущему значению
    const addQuick = (v) => {
        const cur = evalExpr(amount);
        const base = isFinite(cur) && cur > 0 ? Math.round(cur) : 0;
        setAmount(String(base + v));
        amountRef.current?.focus();
    };

    const handlePhotoSelect = (file) => {
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) { alert(t('emFileTooBig')); return; }
        setPhotoFile(file);
        const reader = new FileReader();
        reader.onload = (e) => setPhotoPreview(e.target.result);
        reader.readAsDataURL(file);
    };

    const handleDrop = useCallback((e) => {
        e.preventDefault();
        const file = e.dataTransfer.files?.[0];
        if (file && file.type.startsWith('image/')) handlePhotoSelect(file);
    }, []);

    const uploadPhoto = async (file) => {
        try {
            const path = `expenses/${Date.now()}_${file.name}`;
            const sRef = storageRef(storage, path);
            await uploadBytes(sRef, file);
            return await getDownloadURL(sRef);
        } catch {
            return photoPreview;
        }
    };

    // Вычислить выражение в поле суммы и подставить результат (по Enter)
    const evaluateAmount = () => {
        const v = evalExpr(amount);
        if (isFinite(v) && v > 0) setAmount(String(Math.round(v)));
    };

    const canSubmit = category && computedUzs > 0 && !loading;

    const handleSubmit = async (e) => {
        e.preventDefault();
        const finalAmount = currency === 'usd' ? computedUzs : Math.round(evalExpr(amount) || 0);
        if (!category || !finalAmount || finalAmount <= 0) { alert(t('emFillRequiredAmount')); return; }
        if (currency === 'usd' && (!parseFloat(usdAmount) || !parseFloat(usdRate))) {
            alert(t('emSpecifyUsd'));
            return;
        }
        const parsedDate = expenseDate ? new Date(expenseDate) : null;
        if (canBackdate && (!parsedDate || Number.isNaN(parsedDate.getTime()))) {
            alert(t('emSpecifyDate'));
            return;
        }
        setLoading(true);
        draft.drop();
        try {
            let photoUrl = null;
            if (photoFile) {
                setPhotoUploading(true);
                photoUrl = await uploadPhoto(photoFile);
                setPhotoUploading(false);
            }
            const usdNote = currency === 'usd' ? `$${usdAmount} × ${usdRate} = ${finalAmount.toLocaleString()} ${t('sum')}` : '';
            const finalComment = usdNote ? (comment ? `${usdNote} | ${comment}` : usdNote) : comment;
            await onSubmit({
                category, amount: finalAmount, comment: finalComment,
                ...(currency === 'usd' ? { usdAmount: parseFloat(usdAmount), usdRate: parseFloat(usdRate) } : {}),
                date: canBackdate ? parsedDate.toISOString() : new Date().toISOString(),
                staffId: currentUser.id || currentUser.login,
                ...(category === 'Зарплата' && targetStaffId ? { targetStaffId } : {}),
                hostelId: currentUser.hostelId,
                ...(skipCashbox ? { skipCashbox: true } : {}),
                ...(isAdmin ? { method } : {}),
                ...(photoUrl ? { photoUrl } : {}),
            });
        } finally {
            setLoading(false);
            setPhotoUploading(false);
        }
    };

    // ── Цвета — роли стиля «Мята» (styles/glass-modal.css), обе темы через CSS-переменные ──
    const txtMain  = 'var(--gm-ink)';
    const txtMuted = 'var(--gm-muted)';
    const lbl = { marginBottom: 8 };

    // Пилюля-переключатель дополнительного поля
    const TogglePill = ({ active, onClick, Icon, label }) => (
        <button type="button" onClick={onClick} className={`gm-chip${active ? ' is-on' : ''}`}>
            <Icon size={13}/> {label}
        </button>
    );
    const bigInput = { padding: '12px 14px', fontSize: 22, fontWeight: 900, textAlign: 'center' };

    return (
        <>
            <style>{MODAL_STYLE}</style>
            <div className="gm-scrim fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
                <div className="gm-card sm:rounded-[26px] rounded-t-[26px] w-full max-w-lg flex flex-col overflow-hidden" style={{ maxHeight: '92dvh' }}>

                    {/* Шапка — светлая, значок в зелёной плашке */}
                    <div className="gm-head">
                        {step === 2 && !initialCategory ? (
                            <button type="button" onClick={goBack} className="gm-x" style={{ width: 44, height: 44, borderRadius: 14 }} title={t('emBackToCategories')}>
                                <ChevronLeft size={20}/>
                            </button>
                        ) : (
                            <div className="gm-icon">
                                {step === 2 && catMeta
                                    ? <CategoryIcon cat={catMeta.key} emoji={catMeta.icon} size={20} color="#fff" />
                                    : <Banknote size={21} color="#fff" />}
                            </div>
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="gm-title">
                                {step === 1 ? t('emNewExpense') : (category ? catLabel(category) : t('emNewExpense'))}
                            </div>
                            <div className="gm-sub">
                                {step === 1 ? t('emChooseCategory') : (currentUser?.name || currentUser?.login)}
                            </div>
                        </div>
                        {/* Шаги */}
                        <div style={{ display: 'flex', gap: 5, marginRight: 4 }}>
                            {[1, 2].map(s => (
                                <span key={s} style={{ width: s === step ? 18 : 7, height: 7, borderRadius: 99, transition: 'all .25s cubic-bezier(.4,0,.2,1)',
                                    background: s === step ? 'var(--gm-green)' : 'var(--gm-mint-border)' }}/>
                            ))}
                        </div>
                        <DraftResetButton draft={draft} label={t('draftClear')} className="gm-chip"/>
                        <button type="button" onClick={onClose} className="gm-x" aria-label={t('close')}>
                            <X size={16}/>
                        </button>
                    </div>

                    {/* ── ШАГ 1: категория ── */}
                    {step === 1 && (
                        <div className={stepDir === 'bwd' ? 'exp-step-bwd' : ''} style={{ padding: '6px 20px 20px', overflowY: 'auto' }}>
                            <div className="grid grid-cols-3 gap-2.5">
                                {allCats.map(c => (
                                    <button key={c.key} type="button" className="gm-tile"
                                        onClick={() => pickCategory(c.key)}
                                        style={{ outline: 'none', padding: '16px 6px 12px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                                        <span style={{ width: 44, height: 44, borderRadius: 14, background: 'var(--gm-mint)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>
                                            <CategoryIcon cat={c.key} emoji={c.icon} size={22} color="var(--gm-green-ink)" />
                                        </span>
                                        <span style={{ fontSize: 11.5, lineHeight: 1.25, textAlign: 'center', fontWeight: 700, color: 'var(--gm-ink-2)' }}>{catLabel(c.key)}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* ── ШАГ 2: сумма и детали ── */}
                    {step === 2 && (
                    <form onSubmit={handleSubmit} className="exp-step-fwd flex flex-col flex-1 overflow-hidden">
                        <div className="px-5 pt-1 pb-5 space-y-4 overflow-y-auto flex-1">

                            {/* Сумма — главный элемент */}
                            <div className="gm-pane" style={{ padding: 16 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                                    <label className="gm-label">{currency === 'uzs' ? `${t('amount')} *` : `${t('amount')} (USD) *`}</label>
                                    <div className="gm-seg">
                                        {[['uzs','UZS'],['usd','USD']].map(([v,l]) => (
                                            <button key={v} type="button" onClick={() => setCurrency(v)} className={currency === v ? 'is-on' : ''}>{l}</button>
                                        ))}
                                    </div>
                                </div>

                                {currency === 'uzs' ? (
                                    <>
                                        <div style={{ position: 'relative' }}>
                                            <input
                                                ref={amountRef}
                                                type="text" inputMode="text" autoCapitalize="off" autoCorrect="off" spellCheck={false} className="gm-field gm-num"
                                                value={amountFocused || hasOperator(amount) || /[.,]/.test(amount) ? amount : fmtSum(String(amount).replace(/^0+(?=\d)/, ''))}
                                                onFocus={() => setAmountFocused(true)}
                                                onBlur={() => setAmountFocused(false)}
                                                onChange={e => setAmount(e.target.value.replace(/[^0-9+\-*/.,×÷]/g, ''))}
                                                onKeyDown={e => { if (e.key === 'Enter' && (hasOperator(amount) || /[.,]/.test(amount))) { e.preventDefault(); evaluateAmount(); } }}
                                                placeholder="0" required autoFocus={!!initialCategory}
                                                style={{ padding: '16px 64px 16px 64px', borderRadius: 16, fontSize: 30, fontWeight: 900, letterSpacing: '0.02em', textAlign: 'center' }}
                                            />
                                            <span style={{ position: 'absolute', right: 18, top: '50%', transform: 'translateY(-50%)', fontSize: 13, fontWeight: 800, color: txtMuted, pointerEvents: 'none' }}>{t('sum')}</span>
                                        </div>
                                        {(amountFocused || hasOperator(amount) || /[.,]/.test(amount)) && isFinite(evalExpr(amount)) && evalExpr(amount) > 0 && (
                                            <div className="gm-num" style={{ marginTop: 6, textAlign: 'center', fontSize: 13, fontWeight: 800, color: 'var(--gm-green-ink)' }}>
                                                = {fmtSum(String(Math.round(evalExpr(amount))))} {t('sum')}{hasOperator(amount) ? ' · Enter' : ''}
                                            </div>
                                        )}
                                        {/* Быстрые суммы */}
                                        <div style={{ display: 'flex', gap: 6, marginTop: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
                                            {QUICK_SUMS.map(v => (
                                                <button key={v} type="button" className="gm-chip gm-num" onClick={() => addQuick(v)} style={{ padding: '6px 11px', gap: 3 }}>
                                                    <Plus size={11}/>{fmtSum(String(v))}
                                                </button>
                                            ))}
                                        </div>
                                    </>
                                ) : (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                                            <div>
                                                <label className="gm-label" style={{ marginBottom: 4 }}>{t('emAmountUsd')}</label>
                                                <input type="text" inputMode="decimal" className="gm-field gm-num" autoFocus
                                                    value={usdAmount} onChange={e => setUsdAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                                                    placeholder="0.00" required style={bigInput}
                                                />
                                            </div>
                                            <div>
                                                <label className="gm-label" style={{ marginBottom: 4 }}>{t('emRate')}</label>
                                                <input type="text" inputMode="decimal" className="gm-field gm-num"
                                                    value={usdRate} onChange={e => setUsdRate(e.target.value.replace(/[^0-9.]/g, ''))}
                                                    placeholder="12900" required style={bigInput}
                                                />
                                            </div>
                                        </div>
                                        {computedUzs > 0 && (
                                            <div style={{ background: 'var(--gm-mint)', border: '1px solid var(--gm-mint-border)', borderRadius: 12, padding: '8px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                                <span style={{ fontSize: 11, color: 'var(--gm-green-ink)', fontWeight: 700 }}>{t('emTotalInSum')}</span>
                                                <span className="gm-num" style={{ fontSize: 18, fontWeight: 900, color: 'var(--gm-green-ink)' }}>{computedUzs.toLocaleString()} {t('sum')}</span>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Тип расхода: чем платим (владелец 30.12.2026) — только у админа */}
                            {isAdmin && (
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                                    <label className="gm-label">{t('expPayType')}</label>
                                    <div className="gm-seg">
                                        {[['cash', t('cash')], ['transfer', t('transferMethod')]].map(([v, l]) => (
                                            <button key={v} type="button" onClick={() => setMethod(v)} className={method === v ? 'is-on' : ''} aria-pressed={method === v} style={{ padding: '8px 16px', fontSize: 13 }}>{l}</button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Сотрудник для Зарплаты */}
                            {category === 'Зарплата' && usersList.length > 0 && (
                                <div>
                                    <label className="gm-label" style={lbl}>{t('employee')}</label>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 8 }}>
                                        {[...usersList.filter(u => u.role !== 'super'), { id: '__cleaning__', name: t('expCleaning') }, { id: '__accountant__', name: t('expAccountant') }].map(u => {
                                            const sel = targetStaffId === (u.id || u.login);
                                            return (
                                                <button key={u.id || u.login} type="button" className={`gm-tile${sel ? ' is-on' : ''}`}
                                                    onClick={() => setTargetStaffId(sel ? '' : (u.id || u.login))}
                                                    style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 12, outline: 'none' }}>
                                                    <div style={{ width: 28, height: 28, borderRadius: '50%', background: sel ? 'var(--gm-green)' : 'var(--gm-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 11, fontWeight: 800, flexShrink: 0 }}>
                                                        {(u.name || u.login || '?').charAt(0).toUpperCase()}
                                                    </div>
                                                    <span style={{ fontSize: 12, fontWeight: sel ? 800 : 600, lineHeight: 1.2 }}>
                                                        {u.name || u.login}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* Комментарий — всегда открыт */}
                            <div>
                                <label className="gm-label" style={lbl}>{t('comment')} <span style={{ opacity: 0.7, textTransform: 'none', letterSpacing: 0 }}>{t('optionalLabel')}</span></label>
                                <textarea
                                    value={comment} onChange={e => setComment(e.target.value)}
                                    placeholder={t('emCommentPlaceholder')} rows={2} className="gm-field"
                                    style={{ padding: '11px 14px', borderRadius: 12, fontSize: 13, resize: 'none' }}
                                />
                            </div>

                            {/* Детали — по требованию */}
                            <div>
                                <label className="gm-label" style={lbl}>{t('emDetails')}</label>
                                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                    <TogglePill active={!!photoPreview} onClick={() => fileRef.current?.click()} Icon={Camera} label={photoPreview ? `${t('photo')} ✓` : t('emReceiptPhoto')}/>
                                    {canBackdate && <TogglePill active={showDate} onClick={() => setShowDate(v => !v)} Icon={CalendarClock} label={t('date')}/>}
                                </div>
                                <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden"
                                    onChange={e => handlePhotoSelect(e.target.files[0])}/>

                                {photoPreview && (
                                    <div style={{ position: 'relative', marginTop: 8, borderRadius: 14, overflow: 'hidden', border: '1px solid var(--gm-mint-border)' }}
                                        onDrop={handleDrop} onDragOver={e => e.preventDefault()}>
                                        <img src={photoPreview} alt={t('emReceiptAlt')} style={{ width: '100%', maxHeight: 130, objectFit: 'cover', display: 'block' }}/>
                                        <button type="button" onClick={() => { setPhotoFile(null); setPhotoPreview(null); }}
                                            style={{ position: 'absolute', top: 8, right: 8, width: 28, height: 28, background: 'rgba(192,57,43,0.9)', border: 'none', borderRadius: '50%', cursor: 'pointer', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                            <Trash2 size={13}/>
                                        </button>
                                    </div>
                                )}

                                {showDate && canBackdate && (
                                    <input
                                        type="datetime-local" className="gm-field"
                                        value={expenseDate} max={maxExpenseDate}
                                        onChange={e => setExpenseDate(e.target.value)}
                                        style={{ marginTop: 8, padding: '11px 14px', borderRadius: 12, fontSize: 13, fontWeight: 600, color: txtMain }}
                                    />
                                )}

                                {canSkipCashbox && (
                                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, color: 'var(--gm-ink-2)', marginTop: 10 }}>
                                        <input type="checkbox" checked={skipCashbox} onChange={e => setSkipCashbox(e.target.checked)}
                                            style={{ width: 16, height: 16, accentColor: '#1f8a5b' }} />
                                        <span>{t('emSkipCashbox')}</span>
                                    </label>
                                )}
                            </div>
                        </div>

                        {/* Низ окна */}
                        <div className="gm-foot">
                            <button type="button" onClick={onClose} className="gm-btn-ghost" style={{ flex: 1 }}>
                                {t('cancel')}
                            </button>
                            <button type="submit" disabled={!canSubmit} className="gm-btn gm-num" style={{ flex: 2 }}>
                                {photoUploading ? t('emUploadingPhoto') : loading ? t('emSaving')
                                    : computedUzs > 0 ? `${t('add')} · ${computedUzs.toLocaleString()} ${t('sum')}` : t('addExpense2')}
                            </button>
                        </div>
                    </form>
                    )}

                </div>
            </div>
        </>
    );
};

export default ExpenseModal;
