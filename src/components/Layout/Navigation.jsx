import React, { useMemo } from 'react';
import ReactDOM from 'react-dom';
import {
    LayoutDashboard, BedDouble, FileText, Wallet, UserCog, UserPlus, Power, Globe, Tag, Settings, Users2,
    Building2, Monitor, History, Eye, EyeOff, PanelLeft, PanelLeftClose, PanelLeftOpen, PanelRight, PanelTop,
    PanelBottom, SlidersHorizontal, RotateCcw, Sun, Moon, Merge, ShoppingBag, Activity, ChevronsUpDown,
    CalendarDays, Coins, BookUser, Trees, Contact, Landmark, ListChecks, FileBarChart, Receipt, LineChart,
    PenLine, BadgePercent, CalendarClock, Send, Gift, ScrollText, Bug, MonitorSmartphone,
} from 'lucide-react';
import TRANSLATIONS from '../../constants/translations';
import ProfileCard, { Avatar } from './ProfileCard';

/**
 * Можно ли этому человеку открыть раздел (ссылка, восстановление места после перезагрузки) —
 * те же правила, что у меню: adminOnly / superOnly / permKey и скрытые у филиала разделы.
 */
export const canOpenTab = (currentUser, tabId, hiddenItems = []) => {
    if (!currentUser || !tabId || hiddenItems.includes(tabId)) return false;
    const item = ALL_NAV_ITEMS((k) => k).find(i => i.id === tabId);
    if (!item) return false;
    const isAdmin = currentUser.role === 'admin' || currentUser.role === 'super';
    if (item.superOnly) return currentUser.role === 'super';
    if (item.adminOnly) {
        if (isAdmin) return item.permKey ? currentUser.permissions?.[item.permKey] !== false : true;
        return item.permKey ? currentUser.permissions?.[item.permKey] === true : false;
    }
    return item.permKey ? currentUser.permissions?.[item.permKey] !== false : true;
};

// ─── Flat items list ──────────────────────────────────────────────────────────
const ALL_NAV_ITEMS = (t, pendingBookingsCount, pendingTasksCount, registrationsAlertCount) => [
    { id: 'dashboard',      icon: LayoutDashboard, label: t('dashboard'),       adminOnly: true, permKey: 'viewStats'    },
    { id: 'rooms',          icon: BedDouble,        label: t('rooms')                                                    },
    { id: 'calendar',       icon: CalendarDays,          label: t('calendar')                                                 },
    { id: 'debts',          icon: Coins,       label: t('debts'),          permKey: 'viewDebts'                    },
    { id: 'clients',        icon: BookUser,             label: t('clients'),        permKey: 'viewClients'                  },
    { id: 'chaletguests',   icon: Trees,             label: t('cgvNav')                                                   },
    { id: 'clientdupes',    icon: Merge,             label: t('cdTitle'),        adminOnly: true                        },
    { id: 'bookings',       icon: Globe,             label: t('bookings2'),      badge: pendingBookingsCount, glow: (pendingBookingsCount || 0) > 0, permKey: 'viewBookings' },
    { id: 'registrations',  icon: Contact,    label: t('emehmon'),        badge: registrationsAlertCount, glow: (registrationsAlertCount || 0) > 0, permKey: 'viewRegistrations' },
    { id: 'cadastre',       icon: Landmark,              label: t('navCadastre'),    permKey: 'viewCadastre'                 },
    { id: 'tasks',          icon: ListChecks,       label: t('tasks'),          badge: pendingTasksCount, permKey: 'viewTasks' },
    { id: 'shop',           icon: ShoppingBag,       label: t('shNav'),          permKey: 'viewShop'                     },
    { id: 'reports',        icon: FileBarChart,          label: t('reports'),        adminOnly: true, permKey: 'viewReports' },
    { id: 'timeline',       icon: Activity,          label: t('ctlNav'),         adminOnly: true                        },
    { id: 'expenses',       icon: Receipt,            label: t('expenses'),       adminOnly: true, permKey: 'viewExpenses'},
    { id: 'analytics',      icon: LineChart,         label: t('analytics'),      adminOnly: true                        },
    { id: 'guesthistory',   icon: History,           label: t('navGuestHistory'),adminOnly: true                        },
    { id: 'manualstay',     icon: PenLine,             label: t('navManualStay'),  permKey: 'viewManualStay'               },
    { id: 'staff',          icon: UserCog,           label: t('staff'),          adminOnly: true                        },
    { id: 'pricePerms',     icon: BadgePercent,       label: t('navPriceLowering'),adminOnly: true                       },
    { id: 'shifts',         icon: CalendarClock,             label: t('shifts'),         adminOnly: true                        },
    { id: 'telegram',       icon: Send,          label: t('telegram2'),      adminOnly: true                        },
    { id: 'promos',         icon: Tag,               label: t('promos2'),        adminOnly: true                        },
    { id: 'referrals',      icon: Gift,            label: t('bonuses'),        permKey: 'viewReferrals'                },
    { id: 'hostelconfig',   icon: Settings,          label: t('hostelSettings'), adminOnly: true                        },
    { id: 'auditlog',       icon: ScrollText,     label: t('auditHistory'),   adminOnly: true                        },
    { id: 'sessions',       icon: Monitor,           label: t('sessions2'),      superOnly: true                        },
    { id: 'errors',         icon: Bug,      label: t('navErrors'),      superOnly: true                        },
    { id: 'versions',       icon: MonitorSmartphone,    label: t('navClientVersions'),adminOnly: true                      },
];

// ─── Категории меню (владелец 05.12.2026: «сделай сам категории, убери папки, дашборд и отчёты
// всегда первые»). Порядок постоянный; скрытые пункты (navPrefs.hidden) остаются скрытыми. ───
// Владелец 05.12.2026: первыми — Дашборд и Отчёты; в «Гостях» сперва Номера, Календарь, Долги, E-mehmon.
const NAV_SECTIONS = [
    { id: 'top',    labelKey: null,           items: ['dashboard', 'reports'] },
    { id: 'guests', labelKey: 'navSecGuests', items: ['rooms', 'calendar', 'debts', 'registrations', 'bookings', 'clients', 'chaletguests', 'cadastre', 'manualstay', 'guesthistory', 'clientdupes'] },
    { id: 'money',  labelKey: 'navSecMoney',  items: ['expenses', 'timeline', 'analytics', 'shop', 'referrals', 'promos', 'pricePerms'] },
    { id: 'team',   labelKey: 'navSecTeam',   items: ['tasks', 'staff', 'shifts'] },
    { id: 'system', labelKey: 'navSecSystem', items: ['hostelconfig', 'telegram', 'auditlog', 'versions', 'sessions', 'errors'] },
];

const APP_THEMES = [
    { id: 'green', Icon: Sun,  labelKey: 'navThemeLight' },
    { id: 'dark',  Icon: Moon, labelKey: 'navThemeDark'  },
];

const POSITIONS = [
    { id: 'left',   Icon: PanelLeft,   labelKey: 'navPosLeft'   },
    { id: 'right',  Icon: PanelRight,  labelKey: 'navPosRight'  },
    { id: 'top',    Icon: PanelTop,    labelKey: 'navPosTop'    },
    { id: 'bottom', Icon: PanelBottom, labelKey: 'navPosBottom' },
];

// ─── Component ────────────────────────────────────────────────────────────────
const Navigation = ({
    hiddenItems = [],
    currentUser, activeTab, setActiveTab, pendingTasksCount, pendingBookingsCount, lang,
    canPerformActions, onOpenExpense, onOpenCheckIn, onOpenShift,
    onOpenGroupCheckIn, onOpenRoomRental, onOpenGroupReceipt, chaletHouses, onChaletCheckIn,
    onLogout, setLang, onOpenChangePassword,
    registrationsAlertCount = 0,
    appTheme = 'green', setAppTheme,
    navPrefs, onNavPrefs,
}) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] ?? k;
    const isAdmin = currentUser.role === 'admin' || currentUser.role === 'super';
    const isSuper = currentUser.role === 'super';

    const position = navPrefs?.position ?? 'left';
    const isHoriz  = position === 'top' || position === 'bottom';
    const navStyle = navPrefs?.navMenu ?? 'wide';
    const isWide   = !isHoriz && navStyle === 'wide';

    // ── State ── // стекло бокового меню (styles/liquid-glass.css)
    const [profileOpen,   setProfileOpen]   = React.useState(false);
    const [profilePos,    setProfilePos]    = React.useState({});
    const [checkinOpen,   setCheckinOpen]   = React.useState(false);
    const [checkinPos,    setCheckinPos]    = React.useState({});
    const [customizeOpen, setCustomizeOpen] = React.useState(false);

    const profileBtnRef  = React.useRef(null);
    const profileRef     = React.useRef(null);
    const checkinBtnRef  = React.useRef(null);
    const checkinMenuRef = React.useRef(null);
    React.useEffect(() => {
        const handler = (e) => {
            if (
                profileRef.current    && !profileRef.current.contains(e.target) &&
                profileBtnRef.current && !profileBtnRef.current.contains(e.target)
            ) setProfileOpen(false);
            if (
                checkinMenuRef.current && !checkinMenuRef.current.contains(e.target) &&
                checkinBtnRef.current  && !checkinBtnRef.current.contains(e.target)
            ) setCheckinOpen(false);
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    // ── Permission filter ──
    const filterItem = (item) => {
        // Разделы, лишние для выбранного филиала (шале: e-mehmon, понижение цены)
        if (hiddenItems.includes(item.id)) return false;
        if (item.superOnly) return isSuper;
        if (item.adminOnly) {
            if (isAdmin) {
                if (item.permKey) return currentUser.permissions?.[item.permKey] !== false;
                return true;
            }
            if (item.permKey) return currentUser.permissions?.[item.permKey] === true;
            return false;
        }
        if (item.permKey) return currentUser.permissions?.[item.permKey] !== false;
        return true;
    };

    const allItems = ALL_NAV_ITEMS(t, pendingBookingsCount, pendingTasksCount, registrationsAlertCount);
    const accessibleItems = allItems.filter(filterItem);
    const hiddenSet = useMemo(() => new Set(navPrefs?.hidden ?? []), [navPrefs?.hidden]);  

    // ── Категории: пункты, доступные человеку, в постоянном порядке ──
    const sections = useMemo(() => {
        const byId = new Map(accessibleItems.map(i => [i.id, i]));
        const placed = new Set(NAV_SECTIONS.flatMap(sec => sec.items));
        return NAV_SECTIONS.map(sec => ({
            ...sec,
            items: [
                ...sec.items.map(id => byId.get(id)).filter(Boolean),
                // новый раздел, ещё не разложенный по категориям, — в «Систему»
                ...(sec.id === 'system' ? accessibleItems.filter(i => !placed.has(i.id)) : []),
            ],
        }));
    }, [accessibleItems]);
    const visibleSections = sections
        .map(sec => ({ ...sec, items: sec.items.filter(i => !hiddenSet.has(i.id)) }))
        .filter(sec => sec.items.length);

    const toggleHidden = (id) => {
        const hidden = navPrefs?.hidden ?? [];
        onNavPrefs?.(hiddenSet.has(id)
            ? { hidden: hidden.filter(h => h !== id) }
            : { hidden: [...hidden, id] });
    };

    // ── Popup positioning ──
    const handleCheckinToggle = () => {
        if (!checkinOpen && checkinBtnRef.current) {
            const r = checkinBtnRef.current.getBoundingClientRect();
            if (position === 'bottom') setCheckinPos({ bottom: window.innerHeight - r.top + 6, left: r.left });
            else if (position === 'top') setCheckinPos({ top: r.bottom + 6, left: r.left });
            // над кнопкой (владелец 05.12.2026), в пределах бокового меню
            else {
                const side = checkinBtnRef.current.closest('.lg-side')?.getBoundingClientRect() || r;
                setCheckinPos({ bottom: window.innerHeight - r.top + 8, left: Math.max(side.left + 8, Math.min(r.left, side.right - 220 - 8)) });
            }
        }
        setCheckinOpen(o => !o);
    };

    const handleProfileToggle = () => {
        if (!profileOpen && profileBtnRef.current) {
            const r = profileBtnRef.current.getBoundingClientRect();
            if (position === 'bottom') setProfilePos({ bottom: window.innerHeight - r.top + 6, right: window.innerWidth - r.right });
            else if (position === 'top') setProfilePos({ top: r.bottom + 6, right: window.innerWidth - r.right });
            else if (position === 'right') setProfilePos({ bottom: window.innerHeight - r.bottom, right: window.innerWidth - r.left + 8 });
            else setProfilePos({ bottom: window.innerHeight - r.bottom, left: r.right + 8 });
        }
        setProfileOpen(o => !o);
    };

    const roleLabel  = isSuper ? t('superAdmin') : isAdmin ? t('admin') : t('cashier');
    const canCheckin = currentUser.role !== 'admin' && currentUser.role !== 'super';

    // ── Active indicator ──
    const ActiveBar = () => !isHoriz ? (
        <span className="nav-actbar" style={{
            position: 'absolute',
            [position === 'right' ? 'right' : 'left']: 0,
            top: '18%', bottom: '18%', width: 3,
            borderRadius: 3,
            background: 'linear-gradient(180deg,#f5b574,#e88c40)',
            boxShadow: '0 0 10px rgba(232,140,64,0.7)',
        }}/>
    ) : (
        <span className="nav-actbar" style={{
            position: 'absolute',
            [position === 'bottom' ? 'top' : 'bottom']: 0,
            left: '16%', right: '16%', height: 3,
            background: 'linear-gradient(90deg,#f5b574,#e88c40)',
            borderRadius: 3,
            boxShadow: '0 0 10px rgba(232,140,64,0.7)',
        }}/>
    );

    // ── Render single nav item ──
    const renderItem = (item, indent = false) => {
        const Icon = item.icon;
        const act  = activeTab === item.id;
        if (hiddenSet.has(item.id)) return null;
        return (
            <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                title={item.label}
                className={`dsb nav-item hov-soft ${act ? 'act' : ''} relative flex flex-col items-center justify-center transition-all`}
                style={{
                    ...(isHoriz
                        ? { height: '100%', padding: '0 10px', minWidth: 64 }
                        : { width: '100%', paddingLeft: indent && !isHoriz ? 4 : 0 }),
                    background: act ? 'rgba(232,140,64,0.12)' : 'transparent',
                    color: act ? '#f5b574' : 'var(--nav-muted)',
                    outline: 'none', border: 'none', flexShrink: 0,
                }}
            >
                {act && <ActiveBar/>}
                <Icon size={isHoriz ? 19 : 21} strokeWidth={act ? 2.2 : 1.8}/>
                {isHoriz && <span className="nav-lbl" style={{ fontSize: indent ? 9 : 10 }}>{item.label}</span>}
                {(item.badge ?? 0) > 0 && (
                    // Счётчик в свёрнутом меню — маленький (владелец 05.12.2026: «когда меню
                    // свёрнуто, значок большой цифры»): не закрывает значок пункта.
                    <span className="absolute flex items-center justify-center"
                        style={{ top: 5, right: 'calc(50% - 19px)', background: '#e88c40', color: '#fff', fontSize: 8, fontWeight: 800, lineHeight: 1,
                            minWidth: 11, height: 12, padding: '0 2px', borderRadius: 6,
                            border: '1.5px solid var(--nav-bg)', boxSizing: 'content-box',
                            animation: item.glow ? 'booking-pulse 1.5s ease-in-out infinite' : 'none' }}>
                        {item.badge > 99 ? '99+' : item.badge}
                    </span>
                )}
            </button>
        );
    };

    // ── Узкое меню / горизонтальное: категории разделены тонкой линией ──
    const renderNavContent = () => {
        if (isHoriz) return visibleSections.flatMap(sec => sec.items).map(i => renderItem(i));
        return visibleSections.map((sec, idx) => (
            <div key={sec.id} className="nav-sec">
                {idx > 0 && <div className="nav-sec-rule" aria-hidden="true"/>}
                {sec.items.map(item => renderItem(item))}
            </div>
        ));
    };

    // ── Wide sidebar: row-layout item ──
    const renderItemWide = (item) => {
        const Icon = item.icon;
        const act  = activeTab === item.id;
        if (hiddenSet.has(item.id)) return null;
        return (
            <button key={item.id} onClick={() => setActiveTab(item.id)}
                className={`dsb hov-soft ${act ? 'act' : ''}`}
                style={{
                    width: '100%', display: 'flex', alignItems: 'center', gap: 12, minHeight: 38,
                    padding: '8px 12px', position: 'relative', border: 'none', borderRadius: 12,
                    background: act ? 'rgba(232,140,64,0.12)' : 'transparent',
                    color: act ? '#f5b574' : 'var(--nav-muted)',
                    cursor: 'pointer', transition: 'all 0.15s', textAlign: 'left', flexShrink: 0,
                }}
            >
                {act && <span className="nav-actbar" style={{ position:'absolute', left:0, top:0, bottom:0, width:3, background:'#e88c40', borderRadius:'0 3px 3px 0' }}/>}
                <Icon size={18} strokeWidth={act ? 2.2 : 1.8} style={{ flexShrink: 0 }}/>
                <span style={{ fontSize: 13.5, fontWeight: act ? 700 : 600, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
                {(item.badge ?? 0) > 0 && (
                    <span style={{ background: '#e88c40', color: '#fff', fontSize: 9, fontWeight: 900, padding: '1px 5px', borderRadius: 10, minWidth: 16, textAlign: 'center', flexShrink: 0,
                        animation: item.glow ? 'booking-pulse 1.5s ease-in-out infinite' : 'none' }}>
                        {item.badge}
                    </span>
                )}
            </button>
        );
    };

    // ── Широкое меню: категории с подписью, как в Domus work ──
    const renderNavContentWide = () => (
        <div style={{ padding: '4px 8px 6px' }}>
            {visibleSections.map(sec => (
                <div key={sec.id} className="nav-sec">
                    {sec.labelKey && <div className="nav-sec-head">{t(sec.labelKey)}</div>}
                    {sec.items.map(item => renderItemWide(item))}
                </div>
            ))}
        </div>
    );

    // Стеклянная «капля» выделения, как в шапке сайта шале

    // ── Outer container style ──
    const outerStyle = isHoriz
        ? { height: 56, width: '100%', background: 'var(--nav-bg)', padding: 0,
            borderBottom: position === 'top'    ? '1px solid rgba(255,255,255,0.07)' : undefined,
            borderTop:    position === 'bottom' ? '1px solid rgba(255,255,255,0.07)' : undefined }
        : { width: isWide ? 224 : 72, // широкое — 224 (владелец 05.12.2026: «чуть уже»)
            transition: 'width .32s cubic-bezier(.16,1,.3,1)', background: 'var(--nav-bg)',
            borderRight: position === 'left'  ? '1px solid rgba(255,255,255,0.07)' : undefined,
            borderLeft:  position === 'right' ? '1px solid rgba(255,255,255,0.07)' : undefined };

    // ── SIDEBAR MENU (DEFAULT) ──
    return (
        <>
        <div className={`lg-glass ${isHoriz ? 'lg-bar' : 'lg-side'} hidden md:flex shrink-0 overflow-hidden ${isHoriz ? 'flex-row' : 'flex-col'}`} style={{...outerStyle, padding: 0, margin: 0}}>
            <style>{`
                .dsb:focus:not(:focus-visible){outline:none!important;box-shadow:none!important}
                @keyframes booking-pulse{0%,100%{box-shadow:0 0 0 0 rgba(232,140,64,0.8)}50%{box-shadow:0 0 0 6px rgba(232,140,64,0)}}
                @keyframes checkin-border{0%,100%{box-shadow:0 0 0 0 rgba(16,188,111,0.55)}50%{box-shadow:0 0 0 4px rgba(16,188,111,0)}}
                .nav-sec-head{padding:14px 12px 4px;font-size:10.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--nav-muted);opacity:.7}
                .nav-sec-rule{height:1px;margin:6px 14px;background:currentColor;color:var(--nav-muted);opacity:.18}
                .nav-item{padding-top:9px;padding-bottom:9px;position:relative;transition:all .18s cubic-bezier(.4,0,.2,1)}
                .nav-item svg{transition:transform .18s cubic-bezier(.4,0,.2,1)}
                .nav-item:hover svg{transform:translateY(-1px)}
                .nav-item:active svg{transform:scale(.92)}
                .nav-lbl{font-size:10px;font-weight:700;letter-spacing:.02em;line-height:1;margin-top:2px;text-align:center;transition:color .15s;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:74px}
                /* Hover через CSS вместо onMouseOver-мутаций (не «залипает», меньше кода) */
                .hov-soft:not(.act):hover{background:rgba(255,255,255,0.05)!important;color:#c8dad2!important}
                .hov-soft6:hover{background:rgba(255,255,255,0.06)!important;color:#c8dad2!important}
                .hov-row:not(.act):hover{background:rgba(255,255,255,0.08)!important}
                .hov-row-strong:hover{background:rgba(255,255,255,0.1)!important}
                .hov-indigo:hover{background:rgba(165,180,252,0.1)!important}
                .hov-danger:hover{background:rgba(239,68,68,0.15)!important}
                .hov-accent:hover{background:#d4773a!important}
                @media(max-height:680px){.nav-item{padding-top:3px!important;padding-bottom:3px!important}}
                @media(max-height:540px){.nav-lbl{display:none!important}.nav-item{padding-top:2px!important;padding-bottom:2px!important}}
            `}</style>

            {/* ── Items ── */}
            {isHoriz ? (
                <div className="flex-1 flex flex-row overflow-x-auto overflow-y-hidden" style={{ scrollbarWidth: 'none', paddingLeft: '20px', paddingRight: '20px', minWidth: 0 }}>
                    {renderNavContent()}
                </div>
            ) : isWide ? (
                <div className="flex-1 overflow-y-auto overflow-x-hidden" style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(255,255,255,0.08) transparent' }}>
                    {renderNavContentWide()}
                </div>
            ) : (
                <div className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col" style={{ scrollbarWidth: 'none' }}>
                    {renderNavContent()}
                </div>
            )}

            {/* ── Кнопки действий кассира — новый вид (владелец 05.12.2026: «полностью переделай под новый вид»):
                 три плитки одного размера, значок в рамке как в меню (те же значки, что у разделов «Расходы» и «Смены»):
                 «Заселить» — зелёная заливка, «Расход» — жёлтое стекло, «Смена» — красное (владелец 05.12.2026).
                 Стили — .nav-acts / .nav-act в liquid-glass.css. ── */}
            {canPerformActions && (
                <div className={`nav-acts ${isHoriz ? 'is-horiz' : isWide ? 'is-wide' : 'is-compact'}`}>
                    {canCheckin && (
                        <button ref={checkinBtnRef} onClick={handleCheckinToggle} aria-expanded={checkinOpen}
                            className={`nav-act is-primary ${checkinOpen ? 'is-open' : ''}`} title={t('checkin')}>
                            <span className="nav-act-ico"><UserPlus size={18} strokeWidth={2}/></span>
                            {isHoriz && <span>{t('checkin')}</span>}
                        </button>
                    )}
                    <button onClick={onOpenExpense} className="nav-act is-expense" title={t('expense')}>
                        <span className="nav-act-ico"><Receipt size={18} strokeWidth={2}/></span>
                        {isHoriz && <span>{t('expense')}</span>}
                    </button>
                    {canCheckin && (
                        <button onClick={onOpenShift} className="nav-act is-shift" title={t('shift')}>
                            <span className="nav-act-ico"><CalendarClock size={18} strokeWidth={2}/></span>
                            {isHoriz && <span>{t('shift')}</span>}
                        </button>
                    )}
                    {checkinOpen && ReactDOM.createPortal(
                        <div ref={checkinMenuRef} className="lg-glass lg-pop nav-pop" style={{
                            position: 'fixed',
                            left: checkinPos.left,
                            ...(checkinPos.bottom !== undefined ? { bottom: checkinPos.bottom } : { top: checkinPos.top }),
                            zIndex: 180,
                        }}>
                            {chaletHouses?.length ? <>
                                {/* Шале: сначала выбирают дом — дальше то же окно, что «Заселить или бронь» на карточке */}
                                <div className="nav-pop-title">{t('chlNoHouse')}</div>
                                {chaletHouses.map(({ room, people }) => (
                                    <button key={room.id} onClick={() => { setCheckinOpen(false); onChaletCheckIn(room); }} className="nav-pop-item">
                                        <span className="nav-pop-ico"><Trees size={15}/></span>
                                        <span className="min-w-0 flex-1 truncate">{room.number}</span>
                                        <span className={`nav-pop-sub ${people ? 'is-busy' : ''}`}>{people ? t('chlBusyNow').replace('{n}', people) : t('chlFree')}</span>
                                    </button>
                                ))}
                            </> : [
                                { label: t('checkinOneGuest'), Icon: UserPlus, action: () => { setCheckinOpen(false); onOpenCheckIn(); } },
                                { id: 'act:group', label: t('checkinGroup'), Icon: Users2, action: () => { setCheckinOpen(false); onOpenGroupCheckIn(); } },
                                { id: 'act:rental', label: t('checkinRental'), Icon: Building2, action: () => { setCheckinOpen(false); onOpenRoomRental(); } },
                                { id: 'act:sheet', label: t('navAccountingSheet'), Icon: FileText, action: () => { setCheckinOpen(false); onOpenGroupReceipt?.(); } },
                            ].filter(x => !hiddenItems.includes(x.id)).map(({ label, Icon, action }) => (
                                <button key={label} onClick={action} className="nav-pop-item">
                                    <span className="nav-pop-ico"><Icon size={15}/></span>
                                    <span>{label}</span>
                                </button>
                            ))}
                        </div>,
                        document.body,
                    )}
                </div>
            )}

            {/* ── Свернуть / развернуть меню (как в Domus work) ── */}
            {!isHoriz && (
                <div style={{ padding: '4px 8px 0', flexShrink: 0 }}>
                    <button onClick={() => onNavPrefs?.({ navMenu: isWide ? 'compact' : 'wide' })}
                        className="dsb hov-soft nav-collapse"
                        title={isWide ? t('navCollapse') : t('navExpand')}
                        aria-label={isWide ? t('navCollapse') : t('navExpand')}
                        style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: isWide ? 'flex-start' : 'center',
                            gap: 12, minHeight: 36, padding: isWide ? '8px 12px' : '8px 0', border: 'none', borderRadius: 12,
                            background: 'transparent', color: 'var(--nav-muted)', cursor: 'pointer' }}>
                        {isWide ? <PanelLeftClose size={18} style={{ flexShrink: 0 }}/> : <PanelLeftOpen size={18}/>}
                        {isWide && <span style={{ fontSize: 13, fontWeight: 600 }}>{t('navCollapse')}</span>}
                    </button>
                </div>
            )}

            {/* ── Profile ── */}
            <div style={{
                borderTop:  !isHoriz ? '1px solid rgba(255,255,255,0.09)' : 'none',
                borderLeft: isHoriz  ? '1px solid rgba(255,255,255,0.09)' : 'none',
                paddingRight: isHoriz ? '20px' : undefined,
                paddingLeft: isHoriz ? '4px' : undefined,
                display: isHoriz ? 'flex' : undefined,
                alignItems: isHoriz ? 'center' : undefined,
                height: isHoriz ? '100%' : undefined,
                flexShrink: 0,
            }}>
                <button ref={profileBtnRef} onClick={handleProfileToggle}
                    className={`pf-btn ${profileOpen ? 'is-open' : ''} flex items-center justify-center transition-all`}
                    style={{ cursor: 'pointer',
                        ...(isHoriz
                            ? { width: 54, height: 56, flexDirection: 'row' }
                            : isWide
                                ? { width: '100%', flexDirection: 'row', padding: '10px 12px', gap: 10 }
                                : { width: '100%', flexDirection: 'column', padding: '10px 0', gap: 3 }),
                        display: 'flex',
                        background: 'transparent', borderRadius: 12,
                    }}
                >
                    <Avatar name={currentUser.name} size={32} />
                    {isWide && (
                        <div style={{ flex: 1, textAlign: 'left', overflow: 'hidden' }}>
                            <div className="pf-btn-name">{currentUser.name || '?'}</div>
                            <div className="pf-btn-role">{roleLabel}</div>
                        </div>
                    )}
                    {isWide && <ChevronsUpDown size={15} className="pf-chev" />}
                </button>

                {profileOpen && ReactDOM.createPortal(
                    <div ref={profileRef} className="lg-glass lg-pop" style={{
                        position: 'fixed',
                        ...(position === 'bottom'
                            ? { bottom: profilePos.bottom, right: profilePos.right }
                            : position === 'top'
                                ? { top: profilePos.top, right: profilePos.right }
                                : position === 'right'
                                    ? { bottom: profilePos.bottom, right: profilePos.right }
                                    : { bottom: profilePos.bottom, left: profilePos.left }),
                        width: 272, zIndex: 180, borderRadius: 18, overflow: 'hidden',
                    }}>
                        <ProfileCard currentUser={currentUser} lang={lang} setLang={setLang}
                            appTheme={appTheme} setAppTheme={setAppTheme}
                            onCustomize={() => { setProfileOpen(false); setCustomizeOpen(true); }}
                            onChangePassword={() => { setProfileOpen(false); onOpenChangePassword(); }}
                            onLogout={() => { setProfileOpen(false); onLogout(); }} />
                    </div>,
                    document.body,
                )}
            </div>

            {/* ── Customize modal ── */}
            {customizeOpen && ReactDOM.createPortal(
                <div
                    style={{ position: 'fixed', inset: 0, zIndex: 300, background: 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '12px' }}
                    onClick={(e) => { if (e.target === e.currentTarget) setCustomizeOpen(false); }}
                >
                    <div className="lg-glass lg-pop" style={{
                        background: 'var(--nav-popup)', borderRadius: 18, width: '100%', maxWidth: 860,
                        maxHeight: '94vh', display: 'flex', flexDirection: 'column', overflow: 'hidden',
                        border: '1px solid rgba(255,255,255,0.13)', boxShadow: '0 20px 60px rgba(0,0,0,0.6)',
                    }}>
                        {/* Header */}
                        <div style={{ padding: '16px 20px', borderBottom: '1px solid rgba(255,255,255,0.1)', display: 'flex', alignItems: 'center', gap: 10 }}>
                            <SlidersHorizontal size={17} style={{ color: '#a5b4fc' }}/>
                            <span style={{ color: '#fff', fontWeight: 800, fontSize: 15, flex: 1 }}>{t('navMenuSettings')}</span>
                            <button onClick={() => setCustomizeOpen(false)}
                                style={{ color: 'var(--nav-muted)', cursor: 'pointer', background: 'none', border: 'none', padding: 4, fontSize: 16 }}>✕</button>
                        </div>

                        {/* Position picker */}
                        <div style={{ padding: '14px 20px', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                            <div style={{ color: 'rgba(157,209,186,0.5)', fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 10 }}>
                                {t('navMenuPosition')}
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                                {POSITIONS.map(({ id, Icon: PosIcon, labelKey }) => (
                                    <button key={id} onClick={() => onNavPrefs?.({ position: id })}
                                        style={{
                                            padding: '10px 4px', borderRadius: 10, cursor: 'pointer',
                                            border: `1.5px solid ${position === id ? '#e88c40' : 'rgba(255,255,255,0.1)'}`,
                                            background: position === id ? 'rgba(232,140,64,0.2)' : 'rgba(255,255,255,0.04)',
                                            color: position === id ? '#f5b574' : 'rgba(157,209,186,0.6)',
                                            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5,
                                            transition: 'all 0.15s',
                                        }}>
                                        <PosIcon size={18} strokeWidth={position === id ? 2.5 : 2}/>
                                        <span style={{ fontSize: 10, fontWeight: 700 }}>{t(labelKey)}</span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Style picker */}
                        {!isHoriz && (
                            <div style={{ padding: '14px 20px', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                                <div style={{ color: 'rgba(157,209,186,0.5)', fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 10 }}>
                                    {t('navMenuStyle')}
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                                    {[
                                        { id: 'compact', label: t('navStyleCompact'), desc: t('navStyleCompactDesc') },
                                        { id: 'wide',    label: t('navStyleWide'),    desc: t('navStyleWideDesc') },
                                    ].map(s => (
                                        <button key={s.id} onClick={() => onNavPrefs?.({ navMenu: s.id })}
                                            style={{
                                                padding: '10px 12px', borderRadius: 10, cursor: 'pointer',
                                                border: `1.5px solid ${navStyle === s.id ? '#e88c40' : 'rgba(255,255,255,0.1)'}`,
                                                background: navStyle === s.id ? 'rgba(232,140,64,0.2)' : 'rgba(255,255,255,0.04)',
                                                color: navStyle === s.id ? '#f5b574' : 'rgba(157,209,186,0.6)',
                                                display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 3,
                                                transition: 'all 0.15s', textAlign: 'left',
                                            }}
                                        >
                                            <span style={{ fontSize: 12, fontWeight: 800 }}>{s.label}</span>
                                            <span style={{ fontSize: 10, opacity: 0.65 }}>{s.desc}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Пункты меню по категориям: глазок — показать / скрыть */}
                        <div style={{ flex: 1, overflowY: 'auto', padding: '14px 20px' }}>
                            {sections.filter(sec => sec.items.length).map(sec => (
                                <div key={sec.id} style={{ marginBottom: 16 }}>
                                    <div style={{ color: 'var(--nav-muted)', opacity: 0.7, fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.09em', marginBottom: 8 }}>
                                        {sec.labelKey ? t(sec.labelKey) : t('navMainItems')}
                                    </div>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 6 }}>
                                        {sec.items.map(item => {
                                            const hidden = hiddenSet.has(item.id);
                                            return (
                                                <button key={item.id} onClick={() => toggleHidden(item.id)}
                                                    title={hidden ? t('navShowItem') : t('navHideItem')}
                                                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderRadius: 12, cursor: 'pointer',
                                                        border: '1px solid rgba(255,255,255,0.1)', background: hidden ? 'transparent' : 'rgba(255,255,255,0.06)',
                                                        color: 'var(--nav-muted)', opacity: hidden ? 0.5 : 1, textAlign: 'left' }}>
                                                    <item.icon size={16} style={{ flexShrink: 0 }}/>
                                                    <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600, textDecoration: hidden ? 'line-through' : 'none',
                                                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
                                                    {hidden ? <EyeOff size={14}/> : <Eye size={14}/>}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Footer */}
                        <div style={{ padding: '14px 20px', borderTop: '1px solid rgba(255,255,255,0.08)', display: 'flex', gap: 8 }}>
                            <button
                                onClick={() => onNavPrefs?.({
                                    hidden: [], position: 'left', navMenu: 'wide',
                                })}
                                className="hov-row-strong"
                                style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 14px', borderRadius: 10, background: 'rgba(255,255,255,0.06)', color: 'rgba(157,209,186,0.7)', border: '1px solid rgba(255,255,255,0.1)', cursor: 'pointer', fontSize: 12, fontWeight: 700 }}
                            >
                                <RotateCcw size={13}/> {t('resetBtn')}
                            </button>
                            <button
                                onClick={() => setCustomizeOpen(false)}
                                className="hov-accent"
                                style={{ flex: 1, padding: '9px', borderRadius: 10, background: '#e88c40', color: '#fff', border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 800 }}
                            >
                                {t('done')}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body,
            )}
        </div>
        </>
    );
};
export default Navigation;
