import React, { useState, useRef, useEffect } from 'react';
import {
    LayoutDashboard, BedDouble, Globe, UserCog, Tag, Settings, LogOut, MoreHorizontal, UserPlus, X,
    Building2, Users2, FileText, Lock, Merge, ShoppingBag, Activity, Sun, Moon, CalendarDays, Coins, BookUser,
    Trees, Contact, Landmark, ListChecks, FileBarChart, Receipt, LineChart, PenLine, BadgePercent,
    CalendarClock, Send, Gift, ScrollText, Bug,
} from 'lucide-react';
import HostelSegmented from './HostelSegmented';
import { Avatar, roleLabelOf } from './ProfileCard';
import TRANSLATIONS from '../../constants/translations';

// ─── Primary tabs always shown in the bottom bar ─────────────────────────────
// Админ (владелец 05.12.2026): «номера, календарь, долги и отчёт, потом Ещё»
const PRIMARY_TABS_ADMIN = (t) => [
    { id: 'dashboard', icon: LayoutDashboard, label: t('dashboard') },
    { id: 'rooms',    icon: BedDouble,   label: t('rooms') },
    { id: 'debts',    icon: Coins, label: t('debts') },
    { id: 'reports',  icon: FileBarChart,    label: t('reports') },
    { id: 'chaletguests', icon: Trees, label: t('cgvNav') },
];

const PRIMARY_TABS_CASHIER = (t) => [
    { id: 'rooms',    icon: BedDouble,   label: t('rooms') },
    { id: 'calendar', icon: CalendarDays,    label: t('calendar') },
    { id: 'debts',    icon: Coins, label: t('debts') },
    { id: 'clients',  icon: BookUser,       label: t('clients') },
    { id: 'chaletguests', icon: Trees, label: t('cgvNav') },
];

// ─── Groups for the "Ещё" drawer ─────────────────────────────────────────────
const MORE_GROUPS_ADMIN = (t) => [
    {
        label: t('main2'),
        items: [
            { id: 'calendar',      icon: CalendarDays,    label: t('calendar') },
            { id: 'bookings',      icon: Globe,           label: t('bookings2'), badgeKey: 'bookings' },
            { id: 'clients',       icon: BookUser,           label: t('clients') },
            { id: 'clientdupes',   icon: Merge,           label: t('cdTitle'),   adminOnly: true },
            { id: 'registrations', icon: Contact,  label: t('emehmon'),   badgeKey: 'registrations', permKey: 'viewRegistrations' },
            { id: 'cadastre',      icon: Landmark,          label: t('navCadastre'), permKey: 'viewCadastre' },
            { id: 'manualstay',    icon: PenLine,           label: t('navManualStay'), permKey: 'viewManualStay' },
            { id: 'tasks',         icon: ListChecks,     label: t('tasks'),     badgeKey: 'tasks', permKey: 'viewTasks' },
        ],
    },
    {
        label: t('finance'),
        items: [
            { id: 'timeline',  icon: Activity,  label: t('ctlNav'),    adminOnly: true },
            { id: 'expenses',  icon: Receipt,    label: t('expenses'),  adminOnly: true },
            { id: 'analytics', icon: LineChart, label: t('analytics'), adminOnly: true },
        ],
    },
    {
        label: t('personnel'),
        items: [
            { id: 'staff',  icon: UserCog, label: t('staff'),  adminOnly: true },
            { id: 'pricePerms', icon: BadgePercent, label: t('navPriceLowering'), adminOnly: true },
            { id: 'shifts', icon: CalendarClock,   label: t('shifts'), adminOnly: true },
        ],
    },
    {
        label: t('other2'),
        items: [
            { id: 'shop',         icon: ShoppingBag,   label: t('shNav'), permKey: 'viewShop' },
            { id: 'referrals',    icon: Gift,        label: t('bonuses'), permKey: 'viewReferrals' },
            { id: 'telegram',     icon: Send,      label: t('telegram2'),      adminOnly: true },
            { id: 'promos',       icon: Tag,            label: t('promos2'),        adminOnly: true },
            { id: 'hostelconfig', icon: Settings,       label: t('hostelSettings'), adminOnly: true },
            { id: 'auditlog',     icon: ScrollText,  label: t('auditHistory'),   adminOnly: true },
            { id: 'errors',       icon: Bug,   label: t('navErrors'),      superOnly: true },
        ],
    },
];

const MORE_GROUPS_CASHIER = (t) => [
    {
        label: t('main2'),
        items: [
            { id: 'dashboard', icon: LayoutDashboard, label: t('dashboard'), adminOnly: true, permKey: 'viewStats' },
            { id: 'tasks',     icon: ListChecks,     label: t('tasks'),     badgeKey: 'tasks', permKey: 'viewTasks' },
        ],
    },
    {
        label: t('other2'),
        items: [
            { id: 'bookings',      icon: Globe,          label: t('bookings2'), badgeKey: 'bookings', glow: true },
            { id: 'registrations', icon: Contact, label: t('emehmon'),   badgeKey: 'registrations', permKey: 'viewRegistrations' },
            { id: 'cadastre',      icon: Landmark,         label: t('navCadastre'), permKey: 'viewCadastre' },
            { id: 'manualstay',    icon: PenLine,          label: t('navManualStay'), permKey: 'viewManualStay' },
            { id: 'referrals',     icon: Gift,         label: t('bonuses'), permKey: 'viewReferrals' },
            { id: 'shop',          icon: ShoppingBag,    label: t('shNav'), permKey: 'viewShop' },
        ],
    },
];

// ─── Component ────────────────────────────────────────────────────────────────
const MobileNavigation = ({
    hiddenItems = [],
    currentUser, activeTab, setActiveTab,
    pendingTasksCount, pendingBookingsCount, lang, setLang,
    appTheme, setAppTheme,
    selectedHostelFilter, hostels, availableHostels, setSelectedHostelFilter,
    onLogout,
    canPerformActions, onOpenCheckIn, onOpenGroupCheckIn, onOpenRoomRental, chaletHouses, onChaletCheckIn,
    onOpenShiftClosing, onOpenExpense, onOpenGroupReceipt, anyModalOpen,
    registrationsAlertCount = 0,
}) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] ?? k;
    const [drawerOpen, setDrawerOpen]   = useState(false);
    const [checkinOpen, setCheckinOpen] = useState(false);
    const checkinRef = useRef(null);

    const isAdmin  = currentUser?.role === 'admin' || currentUser?.role === 'super';
    const isSuper  = currentUser?.role === 'super';
    const isCashier = !isAdmin;

    const badges = {
        bookings:      pendingBookingsCount   || 0,
        tasks:         pendingTasksCount      || 0,
        registrations: registrationsAlertCount || 0,
    };

    // Close checkin popup on outside interaction
    useEffect(() => {
        if (!checkinOpen) return;
        const handler = (e) => {
            if (checkinRef.current && !checkinRef.current.contains(e.target))
                setCheckinOpen(false);
        };
        document.addEventListener('mousedown', handler);
        document.addEventListener('touchstart', handler);
        return () => {
            document.removeEventListener('mousedown', handler);
            document.removeEventListener('touchstart', handler);
        };
    }, [checkinOpen]);

    const filterItem = (item) => {
        if (hiddenItems.includes(item.id)) return false;
        if (item.superOnly) return isSuper;
        if (item.adminOnly) {
            if (isAdmin) return !item.permKey || currentUser.permissions?.[item.permKey] !== false;
            // cashier: only if explicit permission granted
            if (item.permKey) return currentUser.permissions?.[item.permKey] === true;
            return false;
        }
        if (item.permKey) return currentUser.permissions?.[item.permKey] !== false;
        return true;
    };

    const moreGroups   = isAdmin ? MORE_GROUPS_ADMIN(t) : MORE_GROUPS_CASHIER(t);
    const PRIMARY_TABS  = (isAdmin ? PRIMARY_TABS_ADMIN(t) : PRIMARY_TABS_CASHIER(t)).filter(x => !hiddenItems.includes(x.id));
    const allMoreIds   = moreGroups.flatMap(g => g.items.map(i => i.id));
    const activeInMore = allMoreIds.includes(activeTab);
    const showHostelBar = availableHostels?.length > 1;
    // Новый стиль (владелец 05.12.2026: «полностью переработай мобильное меню»): капсула
    // матового стекла над низом экрана, шторка «Ещё» — плитки со значком в рамке; один
    // зелёный акцент, без разноцветных кнопок. Стили — .mm-* в liquid-glass.css.
    const barLift = `max(env(safe-area-inset-bottom, 0px), var(--tg-bottom, 0px))`;
    const Badge = ({ n }) => n > 0 ? <span className="mm-badge">{n > 9 ? '9+' : n}</span> : null;

    return (
        <>
            {drawerOpen && <div className="mm-scrim fixed inset-0 z-[100]" onClick={() => setDrawerOpen(false)} />}

            {/* ── Шторка «Ещё» ── */}
            <div
                className={`lg-glass lg-pop lg-sheet mm-sheet fixed left-0 right-0 bottom-0 z-[110] transition-transform duration-300 ease-out ${drawerOpen ? 'translate-y-0' : 'translate-y-full'}`}
                style={{ paddingBottom: `calc(${barLift} + 18px)` }}
                aria-hidden={!drawerOpen}
            >
                <div className="mm-handle" />
                <div className="mm-head">
                    <span>{t('menu')}</span>
                    <button onClick={() => setDrawerOpen(false)} className="mm-x" aria-label="×"><X size={16} /></button>
                </div>

                {canPerformActions && isAdmin && (
                    <div className="mm-sec">
                        <div className="mm-sec-title">{t('quickActions')}</div>
                        <button onClick={() => { setDrawerOpen(false); onOpenExpense?.(); }} className="mm-btn w-full">
                            <Receipt size={16}/> {t('addExpense2')}
                        </button>
                    </div>
                )}

                {canPerformActions && isCashier && (
                    <div className="mm-sec">
                        <div className="mm-sec-title">{t('navCheckinSection')}</div>
                        <div className="mm-grid">
                            {(chaletHouses?.length
                                ? chaletHouses.map(({ room }) => ({ label: room.number, icon: Trees, action: () => { setDrawerOpen(false); onChaletCheckIn?.(room); } }))
                                : [
                                { label: t('checkinOneGuest'), icon: UserPlus, action: () => { setDrawerOpen(false); onOpenCheckIn?.(); } },
                                { id: 'act:group', label: t('checkinGroup'), icon: Users2, action: () => { setDrawerOpen(false); onOpenGroupCheckIn?.(); } },
                                { id: 'act:rental', label: t('checkinRental'), icon: Building2, action: () => { setDrawerOpen(false); onOpenRoomRental?.(); } },
                            ]).filter(x => !hiddenItems.includes(x.id)).map(({ label, icon: Icon, action }) => (
                                <button key={label} onClick={action} className="mm-tile">
                                    <span className="mm-ico"><Icon size={19} /></span>
                                    <span className="mm-label">{label}</span>
                                </button>
                            ))}
                        </div>
                        <div className="grid grid-cols-2 gap-2 mt-2">
                            <button onClick={() => { setDrawerOpen(false); onOpenExpense?.(); }} className="mm-btn is-expense"><Receipt size={15}/> {t('expense')}</button>
                            <button onClick={() => { setDrawerOpen(false); onOpenShiftClosing?.(); }} className="mm-btn is-shift"><CalendarClock size={15}/> {t('shift')}</button>
                        </div>
                        {!hiddenItems.includes('act:sheet') && (
                            <button onClick={() => { setDrawerOpen(false); onOpenGroupReceipt?.(); }} className="mm-btn w-full mt-2">
                                <FileText size={15}/> {t('navAccountingSheet')}
                            </button>
                        )}
                    </div>
                )}

                {moreGroups.map(group => {
                    const visibleItems = group.items.filter(filterItem);
                    if (!visibleItems.length) return null;
                    return (
                        <div key={group.label} className="mm-sec">
                            <div className="mm-sec-title">{group.label}</div>
                            <div className="mm-grid">
                                {visibleItems.map(item => {
                                    const Icon = item.icon;
                                    const act = activeTab === item.id;
                                    return (
                                        <button key={item.id} onClick={() => { setActiveTab(item.id); setDrawerOpen(false); }}
                                            className={`mm-tile ${act ? 'is-on' : ''}`} aria-current={act ? 'page' : undefined}>
                                            <span className="mm-ico"><Icon size={19} /><Badge n={item.badgeKey ? (badges[item.badgeKey] || 0) : 0} /></span>
                                            <span className="mm-label">{item.label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    );
                })}

                {/* Профиль — в стиле шторки (владелец 05.12.2026): строка с аватаром и выходом, язык и тема плитками */}
                <div className="mm-sec">
                    <div className="mm-sec-title">{t('navProfile')}</div>
                    <div className="mm-me">
                        <Avatar name={currentUser?.name} size={38} />
                        <div className="min-w-0 flex-1">
                            <div className="mm-me-name">{currentUser?.name || '—'}</div>
                            <div className="mm-me-role">{roleLabelOf(currentUser, t)}</div>
                        </div>
                        <button type="button" className="mm-out" onClick={() => { setDrawerOpen(false); onLogout(); }}>
                            <LogOut size={15} /> {t('logout')}
                        </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 mt-2">
                        <div className="mm-opt">
                            <span className="mm-opt-label">{t('language')}</span>
                            <div className="mm-seg" role="radiogroup" aria-label={t('language')}>
                                {['ru', 'uz'].map((l) => (
                                    <button key={l} type="button" role="radio" aria-checked={lang === l} className={lang === l ? 'is-on' : ''} onClick={() => setLang(l)}>{l.toUpperCase()}</button>
                                ))}
                            </div>
                        </div>
                        <div className="mm-opt">
                            <span className="mm-opt-label">{t('navTheme')}</span>
                            <div className="mm-seg" role="radiogroup" aria-label={t('navTheme')}>
                                {[{ id: 'green', Icon: Sun, key: 'navThemeLight' }, { id: 'dark', Icon: Moon, key: 'navThemeDark' }].map(({ id, Icon, key }) => (
                                    <button key={id} type="button" role="radio" aria-checked={appTheme === id} className={appTheme === id ? 'is-on' : ''} onClick={() => setAppTheme(id)} title={t(key)} aria-label={t(key)}><Icon size={15} /></button>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* ── Кнопка заселения (кассир) ── */}
            {canPerformActions && isCashier && !anyModalOpen && (
                <div ref={checkinRef} className="fixed z-[90] md:hidden"
                    style={{ bottom: `calc(${barLift} + ${showHostelBar ? 122 : 80}px)`, left: '50%', transform: 'translateX(-50%)' }}>
                    {checkinOpen && (
                        <div className="absolute bottom-[calc(100%+10px)] left-1/2 -translate-x-1/2 flex gap-2 animate-in zoom-in-90 fade-in duration-150">
                            {(chaletHouses?.length
                                ? chaletHouses.map(({ room }) => ({ label: room.number, icon: Trees, action: () => { setCheckinOpen(false); onChaletCheckIn?.(room); } }))
                                : [
                                { label: t('navOne'), icon: UserPlus, action: () => { setCheckinOpen(false); onOpenCheckIn?.(); } },
                                { id: 'act:group', label: t('checkinGroup'), icon: Users2, action: () => { setCheckinOpen(false); onOpenGroupCheckIn?.(); } },
                                { id: 'act:rental', label: t('checkinRental'), icon: Building2, action: () => { setCheckinOpen(false); onOpenRoomRental?.(); } },
                            ]).filter(x => !hiddenItems.includes(x.id)).map(({ label, icon: Icon, action }) => (
                                <button key={label} onClick={action} className="lg-glass lg-pop mm-fab-opt">
                                    <span className="mm-ico"><Icon size={18} /></span>
                                    <span className="mm-label">{label}</span>
                                </button>
                            ))}
                        </div>
                    )}
                    <button onClick={() => setCheckinOpen(o => !o)} className={`mm-fab ${checkinOpen ? 'is-open' : ''}`} aria-label={t('checkinOneGuest')}>
                        {checkinOpen ? <X size={22} strokeWidth={2.4} /> : <UserPlus size={21} strokeWidth={2.4} />}
                    </button>
                </div>
            )}

            {/* ── Нижняя панель: плавающая капсула ── */}
            <div className="mm-dock fixed bottom-0 left-0 right-0 z-50 md:hidden" style={{ paddingBottom: barLift }}>
                <div className="lg-glass lg-bar lg-mob mm-bar">
                    {showHostelBar && (
                        <div className="mm-hostels">
                            <HostelSegmented full ids={availableHostels} value={selectedHostelFilter} onChange={setSelectedHostelFilter} lang={lang} hostels={hostels}/>
                        </div>
                    )}
                    <div className="mm-tabs">
                        {PRIMARY_TABS.map((tab) => {
                            const Icon = tab.icon;
                            const isActive = activeTab === tab.id;
                            return (
                                <button key={tab.id} onClick={() => setActiveTab(tab.id)}
                                    className={`mob-tab ${isActive ? 'is-act' : ''}`} aria-current={isActive ? 'page' : undefined}>
                                    <span className="relative"><Icon size={21} strokeWidth={isActive ? 2.3 : 1.9} /><Badge n={tab.badgeKey ? badges[tab.badgeKey] : 0} /></span>
                                    <span className="mob-tab-label">{tab.label}</span>
                                </button>
                            );
                        })}
                        <button onClick={() => setDrawerOpen(true)} className={`mob-tab ${drawerOpen || activeInMore ? 'is-act' : ''}`}>
                            <span className="relative"><MoreHorizontal size={21} strokeWidth={1.9} /><Badge n={registrationsAlertCount} /></span>
                            <span className="mob-tab-label">{t('navMore')}</span>
                        </button>
                    </div>
                </div>
            </div>
        </>
    );
};

export default MobileNavigation;
