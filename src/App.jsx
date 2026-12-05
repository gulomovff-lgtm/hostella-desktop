import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense, startTransition } from 'react';
import ReactDOM from 'react-dom';
import {
  signInAnonymously,
  onAuthStateChanged
} from 'firebase/auth';
import { collection, doc, increment, deleteField, arrayUnion } from 'firebase/firestore';
import { addDoc, updateDoc, deleteDoc, setDoc, setWriteErrorHandler } from './utils/fsWrite';
import { httpsCallable } from 'firebase/functions';
import { db, auth, functions, PUBLIC_DATA_PATH } from './firebase';
import { useAppData } from './hooks/useAppData';
import { useAutoClientSync } from './hooks/useAutoClientSync';
import { useOfflineQueue } from './hooks/useOfflineQueue';
import { useSystemHealth } from './hooks/useSystemHealth';
import { useAutoCheckout } from './hooks/useAutoCheckout';
import { useEmehmonAutomation } from './hooks/useEmehmonAutomation';
import { hostelName as hostelNameOf, noRegistration, isChaletHostel } from './constants/hostels.js';
import {
  HOSTELS,
  getKppDayNumber,
  getRegistrationWindow,
  isStaleSince,
  Flag
} from './utils/helpers';
import { sendTelegramMessage, escapeTg, setTelegramHostel } from './utils/telegram';
import { notifyExpense } from './utils/expenseNotify';
import { useSyncWatchdog } from './hooks/useSyncWatchdog';
import { reportError, setErrorLogUser } from './utils/errorLog';
import { checkAndMarkAlert } from './utils/alertsLog';

import { 
  LayoutDashboard, 
  BedDouble, 
  Users, 
  LogOut, 
  Plus, 
  Wallet,
  Edit,
  Building2,
  Calendar,
  CalendarIcon,
  User,
  Lock,
  CheckCircle2,
  MapPin,
  FileText,
  PlusCircle,
  Power,
  ChevronDown,
  ChevronUp,
  Trash2,
  AlertCircle,
  AlertTriangle,
  ShieldCheck,
  ShieldAlert,
  Ban,
  Copy,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Search,
  Download,
  XCircle,
  UserCog,
  Split, 
  ArrowLeftRight,
  ArrowRight,
  Check,
  Printer, 
  Clock,   
  Coins,    
  Magnet, 
  Wrench,
  CalendarDays,
  X,
  Smartphone, 
  Wifi,
  WifiOff,
  Globe,
  History,
  Scissors,
  Upload,
  FileSpreadsheet,
  Merge,
  Square,
  CheckSquare,
  ScanLine,
  Timer,
  Home,
  UserPlus,
  DollarSign,
  CreditCard,
  QrCode,
  Activity,    // < ДОБАВЛЕНО (для ChartsSection и CalendarView)
  BarChart3,   // < ДОБАВЛЕНО (для ChartsSection)
  TrendingUp,
  TrendingDown,
  Phone,
  Minus,
  ArrowUp,
  RefreshCw
} from 'lucide-react';

// --- Вынесенные компоненты ---
import LoginScreen from './components/LoginScreen/LoginScreen';
import HostelPickerScreen from './components/UI/HostelPickerScreen';
import Button from './components/UI/Button';
import Notification from './components/UI/Notification';
import ConfirmDialog from './components/UI/ConfirmDialog';
import ShiftBlockScreen from './components/UI/ShiftBlockScreen';
import TopBar from './components/Layout/TopBar';
import Navigation, { canOpenTab } from './components/Layout/Navigation';
import { DraftScope, setDraftOwner, clearDraft } from './hooks/useFormDraft';
import { captureLink, takeLink, findLinked, savePlace, loadPlace, clearPlace, modalPlace } from './utils/cashierPlace';
import MobileNavigation from './components/Layout/MobileNavigation';
import GlobalSearch from './components/Search/GlobalSearch';
import ChangePasswordModal from './components/Modals/ChangePasswordModal';
import ClientEditModal from './components/Modals/ClientEditModal';
import CreateDebtModal from './components/Modals/CreateDebtModal';
// --- Views ---
import DashboardView from './components/Views/DashboardView';
import EmehmonPendingBanner from './components/UI/EmehmonPendingBanner';
import StaffView from './components/Views/StaffView';
import TaskManager from './components/Views/TasksView';
import DebtsView from './components/Views/DebtsView';
import ExpensesView from './components/Views/ExpensesView';
import RoomsView from './components/Views/RoomsView';
import ChaletBoardView from './components/Chalet/ChaletBoardView';
import ChaletGuestModal from './components/Chalet/ChaletGuestModal';
import CalendarView from './components/Views/CalendarView';
import ClientsView from './components/Views/ClientsView';
import ShiftsView from './components/Views/ShiftsView';
import TelegramSettingsView from './components/Views/TelegramSettingsView';
import AuditLogView from './components/Views/AuditLogView';
import { startExpenseCatsSync } from './utils/expenseCats';
import SessionsView from './components/Views/SessionsView';
import PromoCodesView from './components/Views/PromoCodesView';
import ManualStayView from './components/Views/ManualStayView';
import { logAction } from './utils/auditLog';
import { loadAppConfig, getConfig } from './utils/appConfig';
import { createSession, closeSession, heartbeatSession, closeAbandonedSessions, getLoginAt, LOGIN_AT_KEY } from './utils/session';
import { openEmehmonArrival, openEmehmonLogin } from './utils/emehmon';
import { minNightPrice } from './utils/pricing';
import { useGuestActions }        from './hooks/useGuestActions';

import { useClientActions }       from './hooks/useClientActions';
import { useShiftActions }        from './hooks/useShiftActions';
import { useRegistrationActions } from './hooks/useRegistrationActions';
import { useCadastreActions }     from './hooks/useCadastreActions';
import { useCadastreAlerts }      from './hooks/useCadastreAlerts';
import { hasRegistration, isLivingNow, cadastreHouseFor, cadastreDaysFor, cadastreEndFor, localYmd } from './utils/registrationStatus';
import { kadastrPayload, kadastrMissing, kadastrPortalAvailable, portalFromResult, dmySlashToYmd, cadastreLimitEnd } from './utils/kadastrPortal';
import { KadastrOtpModal } from './components/UI/KadastrCardPicker';
import { vaultArg, vaultPublic } from './utils/kadastrVault';
import { kadReasonText } from './components/UI/KadastrStages';
import { planKadastrSync } from './utils/kadastrSync';
import { HISTORY_TABS } from './utils/historyWindow';
import ScreenLoading from './components/UI/ScreenLoading';
import { ScreenSkeleton, CalendarSkeleton } from './components/UI/Skeleton';
import { KeepAliveTab, lazyScreen } from './components/UI/screenTabs';
// Экраны, которым нужен журнал действий (подписка только пока они открыты)
const AUDIT_TABS = new Set(['auditlog', 'timeline', 'guesthistory']);
import { useExpenseActions }      from './hooks/useExpenseActions';
import { useShopActions }         from './hooks/useShopActions';
import { useRecurringExpenses }   from './hooks/useRecurringExpenses';
import { useNavPrefs }            from './hooks/useNavPrefs';
import CheckInModal from './components/Modals/CheckInModal';
import ChaletCheckInModal from './components/Modals/ChaletCheckInModal';
import { holdExpired as chaletHoldExpired } from './utils/chalet';
import ClientHistoryModal from './components/Modals/ClientHistoryModal';
import GuestRegistrationModal from './components/Modals/GuestRegistrationModal';
import RegistrationsView from './components/Views/RegistrationsView';
import CadastreView     from './components/Views/CadastreView';
import ExpenseModal from './components/Modals/ExpenseModal';
import GuestDetailsModal from './components/Modals/GuestDetailsModal';
import MoveGuestModal from './components/Modals/MoveGuestModal';
import BookingAlertModal from './components/Modals/BookingAlertModal';
import KppFixDataModal from './components/Modals/KppFixDataModal';
import KppSituationModal from './components/Modals/KppSituationModal';
import RoomFormModal from './components/Modals/RoomFormModal';
import ShiftClosingModal from './components/Modals/ShiftClosingModal';
import BookingsView from './components/Views/BookingsView';
import GroupCheckInModal from './components/Modals/GroupCheckInModal';
import RoomRentalModal from './components/Modals/RoomRentalModal';
import RentalExtendModal from './components/Modals/RentalExtendModal';
import RentalPayModal from './components/Modals/RentalPayModal';
import TemplateEditorModal from './components/Modals/TemplateEditorModal';
import GroupReceiptModal from './components/Modals/GroupReceiptModal';
import SaleModal from './components/Modals/SaleModal';
import ShopView from './components/Views/ShopView';
import OnboardingTour, { LS_KEY as ONBOARDING_KEY } from './components/UI/OnboardingTour';
import UndoHistoryModal from './components/Modals/UndoHistoryModal';
import TRANSLATIONS from './constants/translations';
import { COUNTRY_MAP, COUNTRIES, COUNTRY_FLAGS } from './constants/countries';
import { DAILY_SALARY, DEFAULT_USERS, APP_VERSION, MIN_REQUIRED_VERSION } from './constants/config';
import { changeStamp } from './utils/collectionStore';


// Constants outside component to avoid recreation on every render
const SEEN_BOOKINGS_KEY = 'hostella_seen_booking_ids';



// Firebase config, db, auth, functions, PUBLIC_DATA_PATH – imported from './firebase'









// --- UI COMPONENTS ---












// --- ВСПОМОГАТЕЛЬНЫЕ КОМПОНЕНТЫ (Вставить перед const App) ---

// ─── Утилиты версий ────────────────────────────────────────────────────────
const parseVer = (v = '') => v.replace(/[^\d.]/g, '').split('.').map(n => parseInt(n) || 0);
const versionLt = (a, b) => {
  const [a0, a1, a2] = parseVer(a);
  const [b0, b1, b2] = parseVer(b);
  if (a0 !== b0) return a0 < b0;
  if (a1 !== b1) return a1 < b1;
  return a2 < b2;
};

// ─── Экран устаревшей версии ──────────────────────────────────────────────
function OutdatedVersionScreen({ currentVersion, minVersion, latestVersion, downloadUrl }) {
  const C = { primary: '#1a3c40', accent: '#e88c40' };
  const url = downloadUrl || 'https://github.com/gulomovff-lgtm/hostella-desktop/releases';
  return (
    <div className="fixed inset-0 flex items-center justify-center z-[200]"
         style={{ background: 'linear-gradient(135deg, #1a3c40 0%, #2a5c60 100%)' }}>
      <div className="bg-white rounded-2xl shadow-2xl p-10 max-w-md w-full text-center mx-4">
        <div className="text-6xl mb-4">⚠️</div>
        <h1 className="text-2xl font-black mb-2" style={{ color: C.primary }}>
          Версия устарела
        </h1>
        <p className="text-slate-500 mb-1 text-sm">
          Ваша версия&nbsp;
          <span className="font-bold text-rose-500">v{currentVersion}</span>
          &nbsp;больше не поддерживается.
        </p>
        <p className="text-slate-500 mb-4 text-sm">
          Минимально требуемая:&nbsp;
          <span className="font-bold" style={{ color: C.primary }}>v{minVersion}</span>
        </p>
        {latestVersion && (
          <p className="text-slate-400 text-xs mb-6">
            Доступна актуальная версия:&nbsp;<strong>v{latestVersion}</strong>
          </p>
        )}
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block px-8 py-3.5 rounded-xl font-bold text-white text-base transition-all hover:opacity-90 active:scale-95"
          style={{ background: C.accent, boxShadow: `0 6px 20px ${C.accent}55` }}
        >
          ⬇️ Скачать актуальную версию
        </a>
        <p className="mt-4 text-xs text-slate-400">
          После установки перезапустите приложение
        </p>
      </div>
    </div>
  );
}






// ? ГЛАВНЫЙ КОМПОНЕНТ APP
// Редкие и тяжёлые экраны — отдельными файлами: кассиру их код не нужен при запуске
const AnalyticsView = lazyScreen(() => import('./components/Views/AnalyticsView'));
const ReportsView = lazyScreen(() => import('./components/Views/ReportsView'));
const GuestHistoryView = lazyScreen(() => import('./components/Views/GuestHistoryView'));
const ClientDuplicatesView = lazyScreen(() => import('./components/Views/ClientDuplicatesView'));
const HostelSettingsView = lazyScreen(() => import('./components/Views/HostelSettingsView'));
const ReferralView = lazyScreen(() => import('./components/Views/ReferralView'));
const ClientVersionsView = lazyScreen(() => import('./components/Views/ClientVersionsView'));
const ErrorsView = lazyScreen(() => import('./components/Views/ErrorsView'));
const CashierTimelineView = lazyScreen(() => import('./components/Views/CashierTimelineView'));
const PricePermissionsView = lazyScreen(() => import('./components/Views/PricePermissionsView'));
const ChaletGuestsView = lazyScreen(() => import('./components/Chalet/ChaletGuestsView'));
// Экраны, на которые постоянно возвращаются: остаются построенными (UI/screenTabs)
const KEEP_ALIVE_TABS = new Set(['rooms', 'dashboard']);

// Сколько экран ждёт полную историю, прежде чем показать то, что уже загружено
const HISTORY_WAIT_MS = 15000;

// Разделы и быстрые действия, скрытые в шале (см. chaletMode в App)
const CHALET_HIDDEN_NAV = ['registrations', 'pricePerms', 'manualstay', 'referrals', 'bookings', 'clients', 'clientdupes',
  'debts', 'promos', 'guesthistory', 'act:group', 'act:rental', 'act:sheet'];

// Ссылка в программу (?booking=КОД, ?guest=, ?tab=, ?hostel=) — запоминаем до входа, адрес чистим
captureLink();

function App() {
  // ── Dev preview: вычисляем ДО хуков, но не делаем ранний return — иначе нарушение Rules of Hooks
  const isPreview = new URLSearchParams(window.location.search).get('preview') === 'login-new';

  const [firebaseUser, setFirebaseUser] = useState(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
            e.preventDefault();
            setIsSearchOpen(prev => !prev);
        }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);
  // Prevent mouse wheel from changing number input values
  useEffect(() => {
    const prevent = () => {
      if (document.activeElement?.type === 'number') document.activeElement.blur();
    };
    document.addEventListener('wheel', prevent, { passive: true });
    return () => document.removeEventListener('wheel', prevent);
  }, []);
  const [currentUser, setCurrentUser] = useState(null);
  const [hostelPickerPending, setHostelPickerPending] = useState(false);
  const [activeTab, setActiveTab] = useState('dashboard');
  // Рабочий по договору: из карточки гостя — в его договор (вкладка «Рабочие»)
  const [focusContractId, setFocusContractId] = useState(null);
  const [selectedHostelFilter, setSelectedHostelFilter] = useState('hostel1');
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [notifications, setNotifications] = useState([]);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState(null);
  const [confirmEndRental, setConfirmEndRental] = useState(null);
  const [lang, setLang] = useState(() => getConfig().defaultLang || 'ru');
  const [loginThemeId, setLoginThemeId] = useState(
    () => localStorage.getItem('hostella_login_theme') || 'auto'
  );
  const handleSetLoginTheme = (id) => {
    setLoginThemeId(id);
    localStorage.setItem('hostella_login_theme', id);
  };
  const [appTheme, setAppTheme] = useState(() => {
    const saved = localStorage.getItem('hostella_app_theme') || getConfig().defaultTheme || 'green';
    const valid  = saved === 'dark' ? 'dark' : 'green'; // сброс старых тем
    if (valid === 'dark') document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    return valid;
  });
  const [hasUpdate, setHasUpdate] = useState(false);
  const [updateDownloaded, setUpdateDownloaded] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(null); // 0-100

  const showNotification = useCallback((message, type = 'success') => {
    const id = Date.now() + Math.random();
    setNotifications(prev => [...prev.slice(-2), { id, message, type }]);
  }, []);
  // Записи кассы не ждут сервер (utils/fsWrite.js): его отказ приходит позже —
  // показываем кассиру, иначе пропавшая из базы запись осталась бы незамеченной.
  useEffect(() => {
    setWriteErrorHandler((e) => {
      console.error('[fsWrite]', e);
      reportError('write', 'firestore.write', e?.code || e?.message || e, { message: String(e?.message || '').slice(0, 200) });
      showNotification((TRANSLATIONS[lang]?.writeRejected || 'Сервер не принял запись: ') + (e?.code || e?.message || e), 'error');
    });
  }, [showNotification, lang]);

  // ─── Тема навигации ────────────────────────────────────────────────────────
  useEffect(() => {
    localStorage.setItem('hostella_app_theme', appTheme);
    if (appTheme === 'green') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = appTheme;
  }, [appTheme]);

  // Версия клиента и перехват ошибок (JS, промисы, главный процесс) —
  // см. hooks/useSystemHealth: всё уходит в журнал и мгновенным алертом в Telegram
  const { remoteVersionInfo, versionBlocked } = useSystemHealth({ currentUser, versionLt });

  // --- Data from Firebase (via custom hook) ---
  const {
    rooms, guests, expenses, clients, payments,
    usersList: usersListRaw, tasks, shifts, tgSettings, auditLog, promos, registrations,
    catalog, sales, stockMoves,
    recurringExpenses, hostelConfig, sessions, cadastres, cadastreRegs,
    manualStayGroups,
    priceWhitelist,
    clientVersions,
    isOnline, permissionError, isDataReady, isAllDataReady, historyReady, requestHistory, releaseHistory,
  } = useAppData(firebaseUser, currentUser, { wantAudit: AUDIT_TABS.has(activeTab) });

  // Удалённый сотрудник (владелец 30.11.2026): документ остаётся, чтобы смены,
  // оплаты и отчёты показывали имя, — с пометкой «удалён». В выборе людей
  // (вход, передача смены, задачи, зарплата…) его нет: activeUsersList.
  const usersList = useMemo(() => usersListRaw.map(u => u.deleted
    ? { ...u, name: `${u.name || u.deletedLogin || u.id} (${TRANSLATIONS[lang]?.userDeletedMark || "удалён"})` }
    : u), [usersListRaw, lang]);
  const activeUsersList = useMemo(() => usersList.filter(u => !u.deleted), [usersList]);

  // Полная история — только когда она нужна (utils/historyWindow): экран
  // отчётов, долгов, истории… или «за всё время» на панели. Раньше админ и
  // супер грузили её фоном через полминуты после входа и держали до выхода:
  // все экраны пересчитывались по тысячам старых записей на каждое действие
  // любой кассы, и админка висла (жалоба 30.10.2026). Ушли с таких экранов —
  // через 25 минут история отпускается, приложение снова лёгкое. Не раньше:
  // Firestore берёт деньги за ВСЕ документы заново, если подписку открыть
  // позже чем через 30 минут, а в пределах 30 минут — только за изменения.
  const [dashAllTime, setDashAllTime] = useState(false);
  // Экран, который просит историю сам, когда она ему понадобилась (архив договоров,
  // давняя дата в календаре, налоговые итоги e-mehmon). Держим имя экрана, а не флаг:
  // эффект экрана при открытии срабатывает раньше эффекта App.
  const [historyAskedBy, setHistoryAskedBy] = useState(null);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const needsHistoryTab = HISTORY_TABS.has(activeTab) || (activeTab === 'dashboard' && dashAllTime) || historyAskedBy === activeTab;
  useEffect(() => { if (needsHistoryTab) requestHistory(); }, [needsHistoryTab, requestHistory]);
  useEffect(() => {
    if (needsHistoryTab) return undefined;
    const tm = setTimeout(releaseHistory, 25 * 60 * 1000);
    return () => clearTimeout(tm);
  }, [needsHistoryTab, releaseHistory]);
  useEffect(() => { if (activeTab !== 'dashboard') setDashAllTime(false); }, [activeTab]);
  useEffect(() => { setHistoryAskedBy(asked => (asked === activeTab ? asked : null)); }, [activeTab]);
  const askTabHistory = useCallback(() => setHistoryAskedBy(activeTabRef.current), []);
  // С открытой подпиской на всю историю каждая запись договора занимает секунды
  // вместо десятков мс (замер 05.11.2026), поэтому пришли с «Отчётов» — отпускаем
  // сразу, а не через 25 минут.
  useEffect(() => {
    if (activeTab === 'manualstay' && historyAskedBy !== 'manualstay') releaseHistory();
  }, [activeTab, historyAskedBy, releaseHistory]);
  const loadDashAllTime = useCallback(() => setDashAllTime(true), []);

  // Экран строится после того, как на его месте показана загрузка: иначе окно замирает
  // ещё до отклика на нажатие. Пункт меню подсвечивается сразу (activeTab), сам экран —
  // следующим шагом (shownTab). Запасной таймер — на свёрнутое окно, где кадров нет.
  const [shownTab, setShownTab] = useState(activeTab);
  useEffect(() => {
    if (shownTab === activeTab) return undefined;
    let done = false;
    let inner = null;
    // В переходе React строит экран частями и не держит поток: нажатия обрабатываются,
    // а новое переключение отменяет ненужную постройку.
    const go = () => { if (!done) { done = true; startTransition(() => setShownTab(activeTab)); } };
    const frame = requestAnimationFrame(() => { inner = setTimeout(go, 0); });
    const fallback = setTimeout(go, 150);
    return () => { done = true; cancelAnimationFrame(frame); clearTimeout(inner); clearTimeout(fallback); };
  }, [activeTab, shownTab]);
  // Экран с полной историей ждёт её целиком, а не пересчитывается на каждой порции.
  // Без связи история может не прийти: тогда через HISTORY_WAIT_MS показываем что есть.
  const historyPending = HISTORY_TABS.has(activeTab) && !historyReady;
  const [historyWaitOver, setHistoryWaitOver] = useState(false);
  useEffect(() => {
    setHistoryWaitOver(false);
    if (!historyPending) return undefined;
    const tm = setTimeout(() => setHistoryWaitOver(true), HISTORY_WAIT_MS);
    return () => clearTimeout(tm);
  }, [historyPending, activeTab]);
  const historyGate = historyPending && !historyWaitOver;
  const keptTabs = useRef(new Set());
  if (shownTab === activeTab && KEEP_ALIVE_TABS.has(activeTab)) keptTabs.current.add(activeTab);
  const viewTab = ((shownTab === activeTab || keptTabs.current.has(activeTab)) && !historyGate) ? activeTab : null;

  const [checkInModal, setCheckInModal] = useState({ open: false, room: null, bedId: null, date: null, client: null, bookingId: null }); 
  const [groupCheckInModal,  setGroupCheckInModal ] = useState(false);
  const [roomRentalModal,    setRoomRentalModal   ] = useState(false);
  const [rentalEditModal,    setRentalEditModal   ] = useState(null); // room object or null
  const [rentalExtendModal,  setRentalExtendModal ] = useState(null); // room object or null
  const [rentalPayModal,     setRentalPayModal    ] = useState(null); // room object or null
  const [templateEditorModal, setTemplateEditorModal] = useState(false);
  const [groupReceiptOpen, setGroupReceiptOpen] = useState(false);
  // Продажа услуги/товара: гостю (guest) или «с улицы» (guest: null)
  const [saleModal, setSaleModal] = useState({ open: false, guest: null });
  const [registrationModal,  setRegistrationModal ] = useState(false);
  const [showOnboarding,     setShowOnboarding    ] = useState(() => localStorage.getItem(ONBOARDING_KEY) !== 'done');
  const [undoStack,         setUndoStack         ] = useState(() => {
    try {
      const saved = localStorage.getItem('hostella_undo_v1');
      if (!saved) return [];
      const now = Date.now();
      return JSON.parse(saved).filter(i => (now - new Date(i.timestamp).getTime()) < 30 * 60 * 1000);
    } catch { return []; }
  });
  const [undoHistoryOpen,   setUndoHistoryOpen   ] = useState(false);

  // Persist undo stack across logouts/refreshes (30 min window)
  useEffect(() => {
    try { localStorage.setItem('hostella_undo_v1', JSON.stringify(undoStack)); } catch {}
  }, [undoStack]);

  // Purge expired undo items every 30 seconds
  useEffect(() => {
    const EXPIRY = 30 * 60 * 1000;
    const id = setInterval(() => {
      const now = Date.now();
      setUndoStack(prev => {
        const fresh = prev.filter(i => (now - new Date(i.timestamp).getTime()) < EXPIRY);
        return fresh.length === prev.length ? prev : fresh;
      });
    }, 30_000);
    return () => clearInterval(id);
  }, []);
  const [guestDetailsModal, setGuestDetailsModal] = useState({ open: false, guest: null });
  // Лента кассира: переход из «Смен» (открытая смена) — сразу этот кассир
  const [timelinePreset, setTimelinePreset] = useState(null);
  const [moveGuestModal, setMoveGuestModal] = useState({ open: false, guest: null });
  const [expenseModal, setExpenseModal] = useState(false);
  const [expenseModalCategory, setExpenseModalCategory] = useState('');
  const contentScrollRef = useRef(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [expenseCatFilter, setExpenseCatFilter] = useState('Все');
  const [expSearch, setExpSearch] = useState('');
  const [shiftModal, setShiftModal] = useState(false);
  const [addRoomModal, setAddRoomModal] = useState(false);
  const [editRoomModal, setEditRoomModal] = useState({ open: false, room: null });
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState(false);
  const [clientHistoryModal, setClientHistoryModal] = useState({ open: false, client: null });

  // Авто-выселение просроченных гостей — см. hooks/useAutoCheckout (5 гейтов защиты)
  useAutoCheckout({ guests, rooms, payments, hostelConfig, currentUser, isDataReady: isAllDataReady, showNotification, lang });

  // Отложенные операции без сети (Telegram-уведомления) — см. hooks/useOfflineQueue
  useOfflineQueue({ isOnline, showNotification });
  const unsyncedCount = useSyncWatchdog();
  // Журнал ошибок подписывает записи тем, кто работает, и до входа копит их в памяти
  useEffect(() => { setErrorLogUser(currentUser); }, [currentUser?.id, currentUser?.login, currentUser?.role, currentUser?.hostelId]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeShiftInMyHostel = useMemo(() => {
      if (!currentUser || currentUser.role === 'admin' || currentUser.role === 'super') return null;
      // Для мульти-хостел кассиров используем selectedHostelFilter (выбранный хостел),
      // а не currentUser.hostelId (который может быть просто первым хосетлом).
      const effectiveHostel = (currentUser.allowedHostels?.length > 1)
          ? selectedHostelFilter
          : currentUser.hostelId;
      return shifts.find(s =>
          s.hostelId === effectiveHostel &&
          !s.endTime &&
          s.staffId !== currentUser.id &&
          (s.staffLogin ? s.staffLogin !== currentUser.login : true) &&
          // Игнорируем «призрачные» смены удалённых пользователей —
          // иначе удаление кассира блокирует вход всем остальным.
          usersList.some(u => u.id === s.staffId || (s.staffLogin && u.login === s.staffLogin))
      );
  }, [shifts, currentUser, usersList, selectedHostelFilter]);

  const activeUserForBlock = useMemo(() => {
      if (!activeShiftInMyHostel) return null;
      return usersList.find(u => u.id === activeShiftInMyHostel.staffId || (activeShiftInMyHostel.staffLogin && u.login === activeShiftInMyHostel.staffLogin));
  }, [activeShiftInMyHostel, usersList]);

  // Есть ли у самого кассира активная смена в ДРУГОМ хостеле (не в том, куда его не пускают)
  const myOtherActiveShiftHostelId = useMemo(() => {
      if (!activeShiftInMyHostel || !currentUser) return null;
      const blockedHostel = activeShiftInMyHostel.hostelId;
      const mine = shifts.find(s =>
          !s.endTime &&
          s.hostelId !== blockedHostel &&
          (s.staffId === currentUser.id || (s.staffLogin && s.staffLogin === currentUser.login))
      );
      return mine?.hostelId ?? null;
  }, [activeShiftInMyHostel, shifts, currentUser]);

  // Своя открытая смена — нужна окну закрытия смены, чтобы передать её напарнику
  const myActiveShift = useMemo(() => {
      if (!currentUser) return null;
      return shifts.find(s => !s.endTime &&
          (s.staffId === currentUser.id || (s.staffLogin && s.staffLogin === currentUser.login))) || null;
  }, [shifts, currentUser]);

  // Кому кассир может передать смену: кассиры того же хостела
  const cashiersForTransfer = useMemo(() => {
      if (!currentUser || !myActiveShift) return [];
      const hostel = myActiveShift.hostelId || currentUser.hostelId;
      return usersList.filter(u =>
          u.role === 'cashier' && !u.deleted &&
          u.id !== currentUser.id &&
          (u.login ? u.login !== currentUser.login : true) &&
          (!hostel || u.hostelId === hostel || (u.allowedHostels || []).includes(hostel))
      );
  }, [usersList, currentUser, myActiveShift]);

  useEffect(() => {
    const handleEsc = (event) => {
        if (event.key === 'Escape') {
            setCheckInModal(m => m.open ? {open: false, room: null, bedId: null, date: null} : m);
            setGuestDetailsModal(m => m.open ? {open: false, guest: null} : m);
            setMoveGuestModal(m => m.open ? {open: false, guest: null} : m);
            setExpenseModal(false);
            setShiftModal(false);
            setAddRoomModal(false);
            setEditRoomModal(m => m.open ? {open: false, room: null} : m);
            setClientHistoryModal(m => m.open ? {open: false, client: null} : m);
        }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, []);

  // Авто-обновление через electron-updater (IPC)
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return; // в браузере не работаем

    // Каждая подписка возвращает функцию отписки — снимаем их при размонтировании,
    // иначе обработчики остаются жить и срабатывают на каждый тик прогресса.
    const offs = [
      api.onUpdateAvailable?.((info) => {
        setHasUpdate(true);
        setUpdateProgress(prev => (prev !== null && prev > 0) ? prev : 0);
      }),
      api.onUpdateProgress?.((p) => {
        setUpdateProgress(Math.round(p.percent || 0));
      }),
      api.onUpdateDownloaded?.(() => {
        setUpdateProgress(null);
        setUpdateDownloaded(true);
      }),
      api.onUpdateError?.((msg) => {
        setHasUpdate(false);
        setUpdateProgress(null);
      }),
    ];
    return () => offs.forEach(off => { if (typeof off === 'function') off(); });
  }, []);

  // Свои статьи расходов — общие для всех устройств (settings/expenseCats →
  // тот же кэш localStorage, что читают «Расходы» и окно расхода).
  useEffect(() => {
    if (!currentUser?.id && !currentUser?.login) return;
    return startExpenseCatsSync((hostelKey) => {
      try { window.dispatchEvent(new CustomEvent('hostella:expense-cats', { detail: hostelKey })); } catch { /* no-op */ }
    });
  }, [currentUser?.id, currentUser?.login]);

  // Загружаем глобальный конфиг приложения (настройки без кода)
  useEffect(() => {
    loadAppConfig().then(cfg => {
      try { if (cfg?.appName) document.title = cfg.appName; } catch { /* ignore */ }
      try { if (cfg?.brandColor) document.documentElement.style.setProperty('--brand', cfg.brandColor); } catch { /* ignore */ }
    });
  }, []);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setIsLoadingAuth(false);
      // Анонимная сессия нужна ДО входа: брендинг и список персонала грузятся на
      // экране логина. Поднимаем её ТОЛЬКО когда не вошёл никто.
      // Раньше signInAnonymously вызывался безусловно при каждом монтировании и на
      // перезагрузке затирал сессию с claims (hostellaRole) — кассир оставался
      // залогинен в приложении, но без прав в базе, и ловил «Нет доступа к данным».
      if (!user) signInAnonymously(auth).catch(err => console.error(err));
    });
    
    // ? ИСПРАВЛЕНИЕ: Восстановление пользователя и выбор правильного хостела
    const savedUser = sessionStorage.getItem('hostella_user_v4');
    if (savedUser) {
        const u = JSON.parse(savedUser);
        setCurrentUser(u);
        // Если loginAt отсутствует (напр., Electron перезапустился, старый формат данных),
        // устанавливаем текущее время — это предотвращает ложное срабатывание force-logout
        // (любой прошлый forceLogoutAfter будет <= loginAtNow → не сработает)
        if (!sessionStorage.getItem(LOGIN_AT_KEY)) {
          sessionStorage.setItem(LOGIN_AT_KEY, new Date().toISOString());
        }
        if (u.hostelId && u.hostelId !== 'all') setSelectedHostelFilter(u.hostelId);
        if (u.role === 'cashier') setActiveTab('rooms');
    }

    // Закрываем сессию при закрытии вкладки/Electron-окна (best-effort)
    const handlePageHide = () => closeSession();
    window.addEventListener('pagehide', handlePageHide);
    
    return () => {
      unsubAuth();
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, []);

  // Автосинхронизация сессии: синхронизируем currentUser со свежими данными из Firestore.
  // Срабатывает при изменении id (смена document ID), роли или прав — защита от подмены
  // данных через sessionStorage (DevTools).
  useEffect(() => {
    if (!currentUser || !usersList.length) return;
    const fresh = usersList.find(u => u.login === currentUser.login);
    if (!fresh) return;
    const roleChanged        = fresh.role        !== currentUser.role;
    const idChanged          = fresh.id          !== currentUser.id;
    const permissionsChanged = JSON.stringify(fresh.permissions || {}) !== JSON.stringify(currentUser.permissions || {});
    if (idChanged || roleChanged || permissionsChanged) {
      // Сохраняем hostelId из сессии (кассир выбрал хостел при входе)
      const merged = { ...fresh, hostelId: currentUser.hostelId };
      const { pass: _p, ...sessionUser } = merged;
      setCurrentUser(merged);
      sessionStorage.setItem('hostella_user_v4', JSON.stringify(sessionUser));
    }
  }, [usersList]); // eslint-disable-line react-hooks/exhaustive-deps

  // Сброс флага при смене пользователя (логин/логаут)
  useEffect(() => {
    autoShiftStartedRef.current = false;
    // БАГ-1 FIX: сбрасываем forceLogout-флаг при каждой смене currentUser.id
    // Без этого: если предыдущий юзер был force-разлогинен (ref=true),
    // следующий юзер на том же устройстве НИКОГДА не получит force-logout.
    forceLogoutTriggeredRef.current = false;
  }, [currentUser?.id]);  

  // Сброс флага когда мультихостел кассир выбрал хостел — чтобы авто-старт сработал
  useEffect(() => {
    if (!hostelPickerPending && currentUser?.role === 'cashier') {
      autoShiftStartedRef.current = false;
    }
  }, [hostelPickerPending]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!currentUser || currentUser.role !== 'cashier') return;
    if (shifts.length === 0) return;
    // Не запускаем автостарт пока кассир не выбрал хостел (мультихостел)
    if (hostelPickerPending) return;
    // Не запускаем автостарт повторно — только один раз за сессию
    if (autoShiftStartedRef.current) return;

    // Идентифицируем кассира и по login: document ID пользователя мог смениться
    // после правок в настройках, и тогда своя смена выглядит чужой (или наоборот).
    const isMine = (s) => s.staffId === currentUser.id ||
      (s.staffLogin && currentUser.login && s.staffLogin === currentUser.login);
    const myActiveShift = shifts.find(s => isMine(s) && !s.endTime);

    if (myActiveShift) {
      // Смена уже есть — помечаем, больше не трогаем
      autoShiftStartedRef.current = true;
      return;
    }

    const effectiveHostel = (currentUser.allowedHostels?.length > 1)
      ? selectedHostelFilter
      : currentUser.hostelId;

    const otherActiveShift = shifts.find(s =>
      s.hostelId === effectiveHostel &&
      !s.endTime &&
      !isMine(s) &&
      // Не учитываем смены удалённых пользователей при авто-старте
      // (по обоим идентификаторам — иначе смена живого кассира считается «призрачной»)
      usersList.some(u => u.id === s.staffId || (s.staffLogin && u.login === s.staffLogin))
    );

    if (!otherActiveShift) {
      autoShiftStartedRef.current = true;
      handleStartShift(effectiveHostel);
    }
  }, [currentUser, shifts, hostelPickerPending]); // eslint-disable-line react-hooks/exhaustive-deps

  // Хартбит: обновляем lastSeen каждые 30с, чтобы сжигать сессию как активную
  useEffect(() => {
    if (!currentUser) return;
    const timer = setInterval(() => heartbeatSession(), 30_000);
    return () => clearInterval(timer);
  }, [currentUser]);

  // Авто-закрытие "зависших" сессий (active:true, но без хартбита > 15 мин).
  // closeSession() при закрытии вкладки/выключении ноута часто не долетает до Firestore,
  // поэтому подчищаем по lastSeen. Список сессий есть только у admin/super — они и чистят.
  // Снапшот сессий обновляется при каждом хартбите (в т.ч. своём), давая авто-перепроверку.
  useEffect(() => {
    if (currentUser?.role !== 'admin' && currentUser?.role !== 'super') return;
    if (!sessions.length) return;
    closeAbandonedSessions(sessions);
  }, [sessions, currentUser]);

  // Ref-флаг: предотвращает повторный тригер force-logout при множественных
  // обновлениях usersList (Firestore может прислать несколько патчей подряд)
  const forceLogoutTriggeredRef = useRef(false);

  // Ref-флаг: автостарт смены срабатывает только один раз за сессию.
  // Без него: при закрытии смены Firestore обновляет shifts, useEffect видит
  // «нет активной смены» и тут же создаёт новую — пока setCurrentUser(null)
  // ещё не успел обновить state (race condition).
  const autoShiftStartedRef = useRef(false);

  // ─── Force-logout: умный автовыход ───────────────────────────────────────
  // Алгоритм:
  //   1. Игнорируем, если уже сработал (один раз за сессию, по ref)
  //   2. Ищем forceLogoutAfter в собственном user-doc текущего пользователя
  //   3. forceLogoutAfter должен быть СТРОГО ПОЗЖЕ момента нашего логина
  //   4. Буфер 5 с: если флаг выставлен почти одновременно с логином —
  //      вероятна гонка (новый кассир вошёл пока закрывалась старая смена)
  //   5. Флаги старше 8 часов считаются устаревшими и игнорируются
  //   6. Admins и super-admin никогда не выселяются этим механизмом,
  //      даже если в их документе появился forceLogoutAfter
  //      (исключение: явный «выгнать» от super-admin через SessionsView)
  useEffect(() => {
    if (!currentUser?.id) return;
    // Admins/super работают без смен — force-logout для них не применяется
    // (SessionsView всё равно может выгнать через прямое обращение к этому эффекту,
    //  но только если явно задан forceLogoutAfter)
    if (currentUser.role === 'super') return; // super нельзя выгнать вообще

    if (forceLogoutTriggeredRef.current) return; // уже обработали

    // Если loginAt не установлен (Electron restart, старый формат) — используем текущее время.
    // forceLogoutAfter из прошлого будет <= nowMs → не сработает, что безопасно.
    const loginAt = getLoginAt() || new Date().toISOString();
    if (!loginAt) return;

    // Ищем документ по login (стабильный), а не по id — защита от смены Firestore document ID
    const myDoc = usersList.find(u => u.login === currentUser.login && u.role !== 'super')
                ?? usersList.find(u => u.id === currentUser.id);
    if (!myDoc?.forceLogoutAfter) return;

    const forceAtMs = new Date(myDoc.forceLogoutAfter).getTime();
    const loginAtMs = new Date(loginAt).getTime();
    const nowMs     = Date.now();

    // Условие 1: флаг должен быть выставлен ПОСЛЕ начала нашей сессии
    if (forceAtMs <= loginAtMs) return;

    // Условие 2: минимальный буфер 5 с между логином и флагом
    // (защита от гонки: закрытие смены и новый логин почти одновременно)
    if (forceAtMs - loginAtMs < 5_000) return;

    // Условие 3: флаг не устарел — не старше 8 часов
    if (nowMs - forceAtMs > 8 * 60 * 60 * 1_000) return;

    // ✅ Все условия выполнены — инициируем выход
    forceLogoutTriggeredRef.current = true;

    const reason = (myDoc.lastShiftEnd && myDoc.lastShiftEnd === myDoc.forceLogoutAfter)
      ? 'shift_closed'
      : 'admin_revoke';

    showNotification(
      reason === 'shift_closed'
        ? 'Смена закрыта. Выполняется автоматический выход...'
        : 'Сессия завершена администратором. Выполняется выход...',
      'warning',
    );
    logAction(currentUser, 'force_logout', {
      reason,
      forceAt: myDoc.forceLogoutAfter,
      loginAt,
    });

    const tid = setTimeout(() => handleLogout(), 2_000);
    return () => clearTimeout(tid);
  }, [usersList]); // eslint-disable-line react-hooks/exhaustive-deps

  // БАГ-4 FIX: авто-logout когда документ юзера удалён из Firestore.
  // Если кассир/admin залогинен, но его doc исчез из usersList (команда удалила) —
  // выходим автоматически. Проверяем только когда usersList загружен (> 0).
  useEffect(() => {
    if (!currentUser || currentUser.role === 'super') return;
    if (usersList.length === 0) return; // ещё не загружен
    const myDoc = usersList.find(u => u.login === currentUser.login);
    if (!myDoc) {
      showNotification('Ваш аккаунт был удалён. Выполняется выход...', 'warning');
      setTimeout(() => handleLogout(), 1_500);
    }
  }, [usersList]); // eslint-disable-line react-hooks/exhaustive-deps

  // Проверка занятости смены в хостеле (для LoginScreen)
  const checkHostelShift = useCallback((hostelId, userId, userLogin) => {
    const activeShift = shifts.find(s =>
      s.hostelId === hostelId &&
      !s.endTime &&
      s.staffId !== userId &&
      (userLogin ? s.staffLogin !== userLogin : true) &&
      usersList.some(u => u.id === s.staffId || (s.staffLogin && u.login === s.staffLogin))
    );
    if (!activeShift) return null;
    const owner = usersList.find(u => u.id === activeShift.staffId || (activeShift.staffLogin && u.login === activeShift.staffLogin));
    return owner?.name || activeShift.staffLogin || 'другой сотрудник';
  }, [shifts, usersList]);

  const handleKppConfirm = useCallback(async (guestId) => {
    try {
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', guestId), { ...changeStamp(), 
        kppRegistered: true,
        kppRegisteredAt: new Date().toISOString(),
      });
      logAction(currentUser, 'kpp_confirm', { guestId });
      showNotification('КПП регистрация подтверждена', 'success');
    } catch (e) {
      showNotification('Ошибка: ' + e.message, 'error');
    }
  }, [currentUser]);

  const handleKppReset = useCallback(async (guestId, newKppDate) => {
    try {
      const updates = {
        kppRegistered: false,
        kppRegisteredAt: deleteField(),
      };
      if (newKppDate) updates.kppDate = newKppDate;
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', guestId), { ...updates, ...changeStamp() });
      logAction(currentUser, 'kpp_reset', { guestId, newKppDate });
      showNotification('Отсчёт КПП сброшен', 'success');
    } catch (e) {
      showNotification('Ошибка: ' + e.message, 'error');
    }
  }, [currentUser]);

  // Пока кассир в окне заселения или карточке гостя, фоновые походы в портал
  // откладываются — иначе скрытые окна e-mehmon подвешивают ввод.
  const uiBusyRef = useRef(false);
  uiBusyRef.current = !!(checkInModal.open || guestDetailsModal.open);

  // Вся автоматика госпортала — см. hooks/useEmehmonAutomation
  const {
    emehmonReminder, setEmehmonReminder,
    emehmonChecking,
    emehmonArrivalPrompt, setEmehmonArrivalPrompt,
    emehmonDepartingIds,
    emehmonHostelId, emehmonList, emehmonSnapshot, emehmonSyncing, emehmonIgnore,
    handleEmehmonFlag, handleEmehmonDepart,
    handleEmehmonDone, handleEmehmonAutoArrival,
    runEmehmonSync, runEmehmonRecalc, departForCadastre,
    kppFixPrompt, setKppFixPrompt,
    kppSituation, setKppSituation,
    handleForeignArrival, handleKppRecheck, handleRegisterAuto, handleSituationDecision,
    handleFetchSheet,
  } = useEmehmonAutomation({
    guests, registrations, cadastreRegs, currentUser, selectedHostelFilter,
    isDataReady, showNotification, setGuestDetailsModal, lang, uiBusyRef, rooms,
  });

  const handleLogin = (user) => {
    const defEntry = DEFAULT_USERS.find(d => d.login === user.login);
    const enrichedUser = (defEntry?.canViewHostel1 && !user.canViewHostel1)
      ? { ...user, canViewHostel1: true }
      : user;
    setCurrentUser(enrichedUser); 
    const { pass: _p, ...sessionUser } = enrichedUser;
    sessionStorage.setItem('hostella_user_v4', JSON.stringify(sessionUser)); 

    // Новый LoginScreen сам обрабатывает выбор хостела внутри карточки → selectedHostel уже задан
    if (enrichedUser.role === 'cashier' && (enrichedUser.allowedHostels || []).length > 1 && enrichedUser.selectedHostel) {
      const hostelId = enrichedUser.selectedHostel;
      const updated = { ...enrichedUser, hostelId };
      setCurrentUser(updated);
      setSelectedHostelFilter(hostelId);
      const { pass: _p2, ...sessionUser2 } = updated;
      sessionStorage.setItem('hostella_user_v4', JSON.stringify(sessionUser2));
      setActiveTab('rooms');
      createSession(updated);
      logAction(updated, 'login', { device: navigator.platform, role: updated.role, selectedHostel: hostelId });
      return;
    }

    // Кассир с несколькими хостелами без выбора → показываем экран выбора хостела (fallback)
    if (enrichedUser.role === 'cashier' && (enrichedUser.allowedHostels || []).length > 1) {
      setHostelPickerPending(true);
      return; // сессия и лог — после выбора хостела
    }

    if (enrichedUser.hostelId && enrichedUser.hostelId !== 'all') setSelectedHostelFilter(enrichedUser.hostelId);
    if (enrichedUser.role === 'cashier') setActiveTab('rooms'); 
    else setActiveTab('dashboard'); 
    // Создаем запись сессии и логируем вход
    createSession(enrichedUser);
    logAction(enrichedUser, 'login', { device: navigator.platform, role: enrichedUser.role });
  };
  
  const handleLogout = () => {
    if (currentUser) {
      // Вышел сам — место не восстанавливаем (оно только для перезагрузки и обновления)
      clearPlace(currentUser.login);
      logAction(currentUser, 'logout', {});
      closeSession(); // async, не блокируем UX
    }
    setCurrentUser(null); 
    setHostelPickerPending(false);
    sessionStorage.removeItem('hostella_user_v4'); 
  };

  const handleHostelPick = (hostelId) => {
    const updated = { ...currentUser, hostelId };
    setCurrentUser(updated);
    setSelectedHostelFilter(hostelId);
    const { pass: _p, ...sessionUser } = updated;
    sessionStorage.setItem('hostella_user_v4', JSON.stringify(sessionUser));
    setHostelPickerPending(false);
    setActiveTab('rooms');
    createSession(updated);
    logAction(updated, 'login', { device: navigator.platform, role: updated.role, selectedHostel: hostelId });
  };
  
  // ? ФУНКЦИЯ ЗАСЕЛЕНИЯ (ИСПРАВЛЕННАЯ)
  // ─── Action hooks ────────────────────────────────────────────────────────

  const {
    handleUndo, pushUndo,
    handleCheckInSubmit, handleChaletCheckIn, handleChaletConfirmBooking, handleChaletMoveBooking,
    handleCheckOut, handleCheckOutWorkers, handlePayment, handleExtendGuest,
    handleSuperPayment, handleBulkExtend,
    handleCreateDebt, handleActivateBooking,
    handleSplitGuest, handleMoveGuest, handleDeleteGuest,
    handleSwitchPlan, handleApplyNewPrices, autoApplyNewPrices,
    handleRescheduleGuest, handleGuestUpdate,
    handleAdminReduceDays, handleAdminReduceDaysNoRefund,
    handlePayDebt, handleAdminAdjustDebt,
    handleRejectBooking, handleTrimDays,
  } = useGuestActions({
    currentUser, rooms, guests, clients,
    cadastreRegs,
    selectedHostelFilter, lang,
    checkInModal, setCheckInModal,
    setGuestDetailsModal, setMoveGuestModal,
    setUndoStack, setUndoHistoryOpen,
    showNotification, isOnline,
    setEmehmonReminder,
    setEmehmonArrivalPrompt,
    onEmehmonDepart: handleEmehmonDepart,
    onEmehmonAutoArrival: handleEmehmonAutoArrival,
    onForeignArrival: handleForeignArrival,
    // оплата гостя сначала гасит неоплаченные услуги по счёту (utils/shop.js)
    payments, sales,
  });

  // Новые тарифы (второй хостел с 01.10): заселённые по старым ценам
  // пересчитываются сами — через 20 с после загрузки и раз в 10 минут, пока
  // программа открыта (решение владельца 2026-10-01). Пересчёт идемпотентный:
  // транзакция на гостя, см. useGuestActions.applyNewPriceTx.
  const autoPricesRef = useRef(autoApplyNewPrices);
  autoPricesRef.current = autoApplyNewPrices;
  useEffect(() => {
    if (!currentUser || !isAllDataReady || !isOnline) return undefined;
    let busy = false;
    const run = async () => {
      if (busy) return;
      busy = true;
      try { await autoPricesRef.current(); } catch (e) { console.error('[autoPrices]', e); } finally { busy = false; }
    };
    const first = setTimeout(run, 20000);
    const every = setInterval(run, 10 * 60 * 1000);
    return () => { clearTimeout(first); clearInterval(every); };
  }, [currentUser?.id, currentUser?.login, isAllDataReady, isOnline]); // eslint-disable-line react-hooks/exhaustive-deps

  const {
    handleUpdateClient, handleImportClients, handleMergeClients,
    handleBulkDeleteClients, handleNormalizeCountries, handleSyncClientsFromGuests,
    handleTopUpBalance, handleAddClient, handleAdjustBalance,
  } = useClientActions({ currentUser, clients, showNotification, setUndoStack });

  // Плановое пополнение базы клиентов из гостей — см. hooks/useAutoClientSync.
  // Вызов стоит ПОСЛЕ useClientActions: handleSyncClientsFromGuests рождается там,
  // а обратиться к нему раньше объявления нельзя (ReferenceError при первом рендере).
  useAutoClientSync({ guests, hostelConfig, isDataReady: isAllDataReady, onSync: handleSyncClientsFromGuests });

  const {
    handleStartShift, handleEndShift,
    handleTransferShift,
    handleAdminSplitShift, handleAdminUnsplitShift,
    handleAdminAddShift, handleAdminUpdateShift, handleAdminDeleteShift,
    handleAddUser, handleUpdateUser, handleDeleteUser: deleteUserById,
    handleChangePassword,
  } = useShiftActions({
    currentUser, setCurrentUser,
    usersList, shifts, payments,
    showNotification, onLogout: handleLogout, lang,
  });

  const {
    handleRegistrationSubmit, handleExtendRegistration,
    handleRemoveFromEmehmon, handleDeleteRegistration,
  } = useRegistrationActions({
    currentUser, selectedHostelFilter, lang,
    setRegistrationModal, showNotification, guests,
  });

  const {
    handleAddCadastre, handleUpdateCadastre, handleDeleteCadastre,
    handleAddCadastreReg, handleExtendCadastreReg, handleUpdateCadastreReg,
    handleAddRegToExpenses, handleCadastrePortal, handleCadastreSyncFix,
  } = useCadastreActions({
    currentUser, selectedHostelFilter, lang, showNotification, tgSettings, isOnline,
    setUndoStack,
  });

  // «В кадастр» из карточки гостя (2026-11-11): запись на дом-кадастр
  // (у обоих филиалов он один) и вывод из e-mehmon, если кадастр уже начался;
  // начнётся позже — выведет сверка в день начала. По окончании кадастра
  // автомат сам регистрирует гостя обратно (registrationStatus.cadastreBlocksAuto).
  // Листок на сайте кадастра (reg.emehmon.uz, 13.11.2026): программа входит
  // ключом ЭЦП, заполняет 5 шагов, берёт сумму итога в расходы и вписывает карту
  // в окно оплаты — SMS-код вводит кассир. Только касса на Electron и только с
  // дня начала (сайт ставит дату регистрации «сейчас»).
  // progress — окно хода на экране (перевод в кадастр кнопкой): этапы входа и
  // листка, затем поле для SMS-кода; без него (фоновая сверка) — только тосты
  // и окно кода, когда сайт прислал SMS (14.11.2026: «окно сразу закрывается,
  // некуда вводить SMS»)
  const runKadastrPortal = async (guest, days, card, { progress = false, retry = null } = {}) => {
    const tr = (k) => TRANSLATIONS[lang]?.[k] || TRANSLATIONS.ru[k] || k;
    const p = kadastrPayload(guest, days, card);
    const miss = kadastrMissing(p);
    if (miss.length) {
      showNotification(tr('cadPortalMissing').replace('{fields}', miss.map(k => tr('cadPortalF_' + k)).join(', ')), 'warning');
      return { status: 'missing', message: miss.join(',') };
    }
    const name = guest.fullName || '';
    if (progress && card) setKadOtp({ stage: 'working', steps: 'register', name });
    else showNotification(tr('cadPortalStarted').replace('{name}', name), 'info');
    let r;
    // Пароль ЭЦП и карты филиала главный процесс заберёт с сервера сам
    try { r = await window.electronAPI.kadastrRegister({ ...p, vault: await vaultArg(guest.hostelId || 'hostel1') }); } catch (e) { r = { status: 'error', message: e.message }; }
    if (r?.status === 'saved') {
      const msg = r.pay === 'otp' ? 'cadPortalSavedOtp' : 'cadPortalSaved';
      showNotification(tr(msg).replace('{name}', guest.fullName || '').replace('{sum}', Number(r.amount || 0).toLocaleString('ru-RU')), 'success');
      if (r.pay === 'otp') setKadOtp({ stage: 'code', name, phone: r.payPhone || '', amount: r.payAmount || r.amount || 0, payUrl: r.payUrl || '' });
      else if (r.pay === 'card_error' || r.pay === 'no_pay_form' || r.pay === 'error') {
        // Листок оформлен, оплата не пошла — объясняем в окне, оплатить можно позже
        const why = r.pay === 'card_error' ? tr('cadPayCardError') + (r.payMessage ? ': ' + r.payMessage : '') : tr('cadPortal_' + r.pay);
        // Листок есть — повтор только оплаты, по ссылке оплаты листка
        if (progress) setKadOtp({ stage: 'error', name, error: tr('cadSavedPayLater').replace('{why}', why),
          retry: r.payUrl ? () => handleKadastrPay({ guestName: name, hostelId: guest.hostelId, portal: { payUrl: r.payUrl, amount: r.payAmount || r.amount } }, card) : null });
        else showNotification(tr('cadPayCardError') + (r.payMessage ? ': ' + r.payMessage : ''), 'warning');
      } else if (progress) setKadOtp(null);
    } else {
      const errText = r?.status === 'need_login' ? kadReasonText(r.reason, tr) : tr('cadPortal_' + (r?.status || 'error')) + (r?.message ? ': ' + r.message : '');
      if (progress) setKadOtp({ stage: 'error', name, error: errText, retry });
      showNotification(tr('cadPortalFail').replace('{name}', guest.fullName || '').replace('{status}', tr('cadPortal_' + (r?.status || 'error')) + (r?.message ? ': ' + r.message : '')), 'warning');
      reportError('emehmon', 'kadastr.portal', String(r?.status || 'error') + ' ' + String(r?.message || r?.reason || '').slice(0, 200), { guestId: guest.id, guest: guest.fullName || '', status: r?.status || 'error' }, { severity: 'warning' });
    }
    return r;
  };

  const handleMoveToCadastre = async (guest, { startDate, endDate, days, card }) => {
    const tr = (k) => TRANSLATIONS[lang]?.[k] || TRANSLATIONS.ru[k] || k;
    if (!guest?.id || !startDate || !endDate || !(days > 0)) return false;
    const house = cadastreHouseFor(guest.hostelId || 'hostel1', cadastres);
    if (!house) { showNotification(tr('cadMoveNoHouse'), 'error'); return false; }
    const rate = Number(house.dailyRate) || 0;
    // Сайт кадастра — в фоне, ПОСЛЕ записи: вход и листок идут до пары минут,
    // и раньше окно «В кадастр» всё это время держало затемнение (жалоба
    // 13.11.2026 «окно виснет»). Сумму с сайта и расход допишет applyPortal.
    const portalRun = kadastrPortalAvailable() && startDate <= localYmd();
    const regData = {
      guestId: guest.id, guestName: guest.fullName, passport: guest.passport || '',
      birthDate: guest.birthDate || '', country: guest.country || '', phone: guest.phone || '',
      cadastreId: house.id, cadastreAddress: house.address || house.name || '',
      cadastreName: house.name || '', cadastreOwner: house.owner || '',
      hostelId: guest.hostelId || 'hostel1',
      startDate, endDate, days,
      amount: portalRun ? 0 : (rate > 0 ? Math.round(rate * days) : 0),
      addToExpenses: false, backToEmehmon: true, quiet: true,
      ...(portalRun ? { portal: { status: 'pending', at: new Date().toISOString() } } : {}),
    };
    const id = await handleAddCadastreReg(regData);
    if (!id) return false;
    if (portalRun) {
      const reg = { ...regData, id, createdAt: new Date().toISOString(), expenseAdded: false };
      kadInFlightRef.current.add(guest.id);
      // «Попытаться снова» в окне хода — та же цепочка: листок, оплата, запись
      const attempt = () => runKadastrPortal(guest, days, card, { progress: true, retry: () => { attempt().then((r) => applyPortalResult(reg, r)).catch(() => {}); } });
      attempt()
        .then((r) => applyPortalResult(reg, r))
        .catch((e) => reportError('emehmon', 'kadastr.portal', e, { guestId: guest.id }, { severity: 'warning' }))
        .finally(() => kadInFlightRef.current.delete(guest.id));
    }
    const fmt = (d) => new Date(d + 'T12:00:00').toLocaleDateString('ru-RU');
    showNotification(tr('cadMoveDone').replace('{name}', guest.fullName).replace('{from}', fmt(startDate)).replace('{to}', fmt(endDate)), 'success');
    if (guest.emehmonReg && startDate <= localYmd()) {
      if (window.electronAPI?.emehmonDeparture) departForCadastre(guest);
      else showNotification(tr('cadMoveDepartManual'), 'warning');
    }
    return true;
  };

  // Ответ сайта → запись кадастра: отметка листка, сумма с сайта и расход
  // Сайт даёт кадастр максимум 30 дней от въезда (13.11.2026): дату въезда
  // и предел берём с сайта и запоминаем; оформили меньше дней — правим конец
  // в Hostella; не дали ни дня — продление откатываем к последнему листку.
  const applyPortalResult = async (reg, r, ctx = {}) => {
    const tr = (k) => TRANSLATIONS[lang]?.[k] || TRANSLATIONS.ru[k] || k;
    const fmtD = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('ru-RU') : '');
    const portal = portalFromResult(r);
    // В расходы — сумма, которую сайт выставил к оплате; нет её — итог листка
    if (portal.status === 'saved' && Number(r?.payAmount) > 0) portal.amount = Number(r.payAmount);
    const border = dmySlashToYmd(r?.border) || reg.portal?.borderDate || '';
    if (border) { portal.borderDate = border; portal.maxEnd = cadastreLimitEnd(border); }
    await handleCadastrePortal(reg.id, portal);
    if (r?.status === 'days_limit') {
      const back = ctx.siteEnd && ctx.siteEnd < reg.endDate ? ctx.siteEnd : '';
      if (back) await handleCadastreSyncFix(reg.id, { endDate: back, days: cadastreDaysFor(reg.startDate, back) });
      showNotification(tr('cadPortalLimit').replace('{name}', reg.guestName || '').replace('{date}', fmtD(portal.maxEnd || back || reg.endDate)), 'warning');
      return;
    }
    if (portal.status !== 'saved') return;
    let endDate = reg.endDate, days = reg.days;
    const used = Math.round(Number(r?.wdays) || 0);
    if (used > 0) {
      const siteEndNew = cadastreEndFor(localYmd(), used);
      if (siteEndNew && siteEndNew < reg.endDate) {
        endDate = siteEndNew; days = cadastreDaysFor(reg.startDate, endDate);
        await handleCadastreSyncFix(reg.id, { endDate, days });
        showNotification(tr('cadPortalShortened').replace('{name}', reg.guestName || '').replace('{date}', fmtD(endDate)), 'warning');
      }
    }
    // Расход — только когда оплата прошла (решение владельца 16.11.2026):
    // листок оформлен, а SMS не ввели или карту отклонили — расхода нет.
    // На сколько суток листок — запоминаем для расхода и уведомления.
    const wdays = used > 0 ? used : Math.max(1, cadastreDaysFor(localYmd(), endDate));
    const saved = { ...portal, wdays, endDate, ...payTailOf(r) };
    await handleCadastrePortal(reg.id, saved);
    if (r?.pay === 'paid') await kadastrPaidExpense({ ...reg, endDate, days, portal: saved });
  };

  // Оплата листка одобрена: отметка «оплачено» и расход на сумму сайта —
  // сегодняшним днём (в смену того, кто оплатил), с числом суток листка.
  const kadPaidDoneRef = useRef(new Set());
  // Чем платили: последние 4 цифры карты и телефона (для уведомления о расходе)
  const payTailOf = (r) => {
    const o = {};
    if (/^\d{4}$/.test(String(r?.payCard || ''))) o.payCard = String(r.payCard);
    const ph = String(r?.payCardPhone || '').replace(/\D/g, '').slice(-4) || String(r?.payPhone || '').replace(/\D/g, '').slice(-4);
    if (ph.length === 4) o.payPhone = ph;
    return o;
  };
  const kadastrPaidExpense = async (reg) => {
    const p = reg?.portal || {};
    const key = reg.id + '|' + (p.listokId || p.payUrl || p.savedAt || '');
    if (!reg?.id || kadPaidDoneRef.current.has(key) || p.expensedAt) return;
    kadPaidDoneRef.current.add(key);
    const nowIso = new Date().toISOString();
    await handleCadastrePortal(reg.id, { ...p, paidAt: p.paidAt || nowIso, expensedAt: nowIso });
    const sum = Number(p.amount) || 0;
    if (sum <= 0) return;
    const amount = (Number(reg.amount) || 0) + sum;
    await handleUpdateCadastreReg(reg, { guestName: reg.guestName, startDate: reg.startDate, endDate: reg.endDate, days: reg.days, amount, regLink: reg.regLink });
    await handleAddRegToExpenses({ ...reg, amount, createdAt: nowIso, listokDays: Number(p.wdays) || 0, listokFrom: localYmd(), listokTo: p.endDate || reg.endDate,
      payCard: p.payCard || '', payPhone: p.payPhone || '' });
  };

  // Продление в окне кадастра (16.11.2026: «листок не пересоздался, SMS не
  // попросил, в расходах нет»): прежде срок менялся только в Hostella, а
  // листок на сайте оформляла фоновая сверка раз в час и только касса своего
  // филиала. Теперь, если добавленные дни начинаются сегодня или раньше,
  // листок на сайте оформляется сразу — с окном хода, кодом из SMS и суммой
  // сайта в расходах. Дни, что начнутся позже, оформит сверка в свой день.
  const handleExtendCadastreRegNow = async (reg, extData) => {
    await handleExtendCadastreReg(reg, extData);
    const today = localYmd();
    const newEnd = extData?.newEndDate || '';
    const from = extData?.startFrom || reg.endDate || '';
    if (!kadastrPortalAvailable() || !newEnd || newEnd < today || (from && from > today)) return;
    const guest = guests.find(g => g && g.status === 'active' && g.roomId !== 'DEBT_ONLY' &&
      ((reg.guestId && g.id === reg.guestId) || (reg.passport && String(g.passport || '').replace(/\s/g, '').toUpperCase() === String(reg.passport).replace(/\s/g, '').toUpperCase())));
    if (!guest) return;
    if (kadInFlightRef.current.has(guest.id)) return;
    const startFrom = extData?.startFrom || reg.endDate;
    const addDays = startFrom ? Math.max(0, Math.round((new Date(newEnd + 'T12:00:00') - new Date(startFrom + 'T12:00:00')) / 86400000)) : (Number(extData?.days) || 0);
    const next = { ...reg, endDate: newEnd, days: (Number(reg.days) || 0) + addDays, extendedAt: new Date().toISOString(), status: 'active' };
    const days = Math.max(1, cadastreDaysFor(today, newEnd));
    kadInFlightRef.current.add(guest.id);
    await handleCadastrePortal(reg.id, { ...(reg.portal || {}), status: 'pending', at: new Date().toISOString() });
    const attempt = () => runKadastrPortal(guest, days, 'default', { progress: true, retry: () => { attempt().then((r) => applyPortalResult(next, r, { siteEnd: reg.endDate })).catch(() => {}); } });
    attempt()
      .then((r) => applyPortalResult(next, r, { siteEnd: reg.endDate }))
      .catch((e) => reportError('emehmon', 'kadastr.portal', e, { guestId: guest.id }, { severity: 'warning' }))
      .finally(() => kadInFlightRef.current.delete(guest.id));
  };
  // Гость, которого программа оформляет на сайте прямо сейчас (не дважды)
  const kadInFlightRef = useRef(new Set());
  // «Оплатить» в течение суток: окно оплаты сайта с картой
  const handleKadastrPay = async (reg, card) => {
    const tr = (k) => TRANSLATIONS[lang]?.[k] || TRANSLATIONS.ru[k] || k;
    if (!reg?.portal?.payUrl || !window.electronAPI?.kadastrOpenPay) return;
    // Окошко сразу, с крутилкой: вход и карта на сайте идут до минуты
    const manual = !card;
    lastPayCardRef.current = card || null;   // для «Попытаться снова»
    if (!manual) setKadOtp({ stage: 'working', name: reg.guestName || '' });
    else showNotification(tr('cadPortalPayOpening'), 'info');
    vaultArg(reg.hostelId || 'hostel1')
      .then((vault) => window.electronAPI.kadastrOpenPay({ payUrl: reg.portal.payUrl, card: card || null, vault }))
      .catch((e) => ({ status: 'error', message: e.message }))
      .then((r) => afterKadastrPay(reg, r, manual));
  };
  const afterKadastrPay = (reg, r, manual = false) => {
    const tr = (k) => TRANSLATIONS[lang]?.[k] || TRANSLATIONS.ru[k] || k;
    const name = reg.guestName || '';
    // Карта и телефон оплаты — в запись, для уведомления о расходе после оплаты
    if (r?.status === 'opened' && reg?.id && reg.portal) {
      const tail = payTailOf(r);
      if (Object.keys(tail).length) handleCadastrePortal(reg.id, { ...reg.portal, ...tail });
    }
    if (r?.status === 'opened' && r.pay === 'paid' && reg?.id) { kadastrPaidExpense({ ...reg, portal: { ...reg.portal, ...payTailOf(r) } }).catch(() => {}); setKadOtp(null); return; }
    if (r?.status === 'opened' && r.pay === 'otp') {
      setKadOtp({ stage: 'code', name, phone: r.payPhone || '', amount: r.payAmount || reg.portal?.amount || 0, payUrl: reg.portal?.payUrl || '' });
      return;
    }
    if (r?.status === 'opened' && r.pay === 'manual') { setKadOtp(null); return; }   // карту вводят на сайте — окно сайта открыто
    // Любой другой исход — причиной в том же окошке, а не тишиной
    const why = r?.status !== 'opened'
      ? (r?.status === 'need_login' ? kadReasonText(r.reason, tr) : tr('cadPortal_' + (r?.status || 'error')) + (r?.message ? ': ' + r.message : ''))
      : r.pay === 'card_error' ? tr('cadPayCardError') + (r.payMessage ? ': ' + r.payMessage : '')
      : tr('cadPortal_' + (r.pay || 'error')) + (r.payMessage ? ': ' + r.payMessage : '');
    if (manual) { showNotification(tr('cadPortalFail').replace('{name}', name).replace('{status}', why), 'warning'); return; }
    setKadOtp({ stage: 'error', name, error: why, retry: () => handleKadastrPay(reg, manual ? null : (lastPayCardRef.current || 'default')) });
  };
  // Окно «Код из SMS» — оплата турсбора без окна сайта (13.11.2026)
  const [kadOtp, setKadOtp] = useState(null);
  const lastPayCardRef = useRef(null);
  const cadRegsForPayRef = useRef(cadastreRegs);
  cadRegsForPayRef.current = cadastreRegs;
  // Свежая функция для подписки на «оплачено» (подписка живёт с первого рендера)
  const kadPaidFnRef = useRef(null);
  kadPaidFnRef.current = kadastrPaidExpense;
  useEffect(() => {
    if (!window.electronAPI?.onKadastrPaid) return undefined;
    return window.electronAPI.onKadastrPaid(({ payUrl } = {}) => {
      const reg = (cadRegsForPayRef.current || []).find(x => x?.portal?.payUrl && x.portal.payUrl === payUrl);
      if (!reg) return;
      // Оплата одобрена — теперь и расход (до этого его не было)
      kadPaidFnRef.current(reg).catch((e) => reportError('emehmon', 'kadastr.paid', e, { regId: reg.id }, { severity: 'warning' }));
      const tr = (k) => TRANSLATIONS[lang]?.[k] || TRANSLATIONS.ru[k] || k;
      showNotification(tr('cadPortalPaid').replace('{name}', reg.guestName || ''), 'success');
    });
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const { handleSale, handleCancelSale, handleSaveItem, handleStockIn, handleStockAdjust, handleServeBreakfast } =
    useShopActions({ currentUser, lang, showNotification });
  const HOSTEL_OPTIONS = useMemo(() => Object.entries(HOSTELS).map(([id, h]) => ({ id, name: h.name })), []);
  // Хостел кассира для продаж: где открыта его смена, иначе его привязка.
  // Админ и супер выбирают сами (null).
  const cashierHostelId = useMemo(() => {
      if (!currentUser || currentUser.role === 'admin' || currentUser.role === 'super') return null;
      const sh = shifts.find(s => !s.endTime && (s.staffId === currentUser.id || (s.staffLogin && s.staffLogin === currentUser.login)));
      if (sh?.hostelId) return sh.hostelId;
      return (currentUser.hostelId && currentUser.hostelId !== 'all') ? currentUser.hostelId : null;
  }, [currentUser, shifts]);

  // Сверка с сайтом кадастра (13.11.2026): касса с паролем ЭЦП через 1,5 мин
  // после входа и раз в час берёт листки сайта, правит сроки записей и
  // заводит запись живущим, кто на сайте есть, а в Hostella не указан
  // (заводит только касса своего филиала — чтобы не было двойных записей).
  const kadSyncRef = useRef({});
  kadSyncRef.current = { guests, cadastreRegs, cadastres, cashierHostelId };
  useEffect(() => {
    if (!currentUser || !window.electronAPI?.kadastrList) return undefined;
    let busy = false;
    // manual — сразу после «Войти в кадастр»: итог показываем всегда
    // (14.11.2026: листки, оформленные на сайте до автоматики, должны
    // появиться в Hostella, а владелец — видеть, что сверка прошла)
    const run = async ({ manual = false } = {}) => {
      if (busy) return;
      busy = true;
      const tr = (k) => TRANSLATIONS[lang]?.[k] || TRANSLATIONS.ru[k] || k;
      try {
        // Пароль ЭЦП филиала задан на сервере — иначе фоновой сверке войти нечем
        const own = kadSyncRef.current.cashierHostelId;
        const hostel = own || (/^hostel\d+$/.test(currentUser.hostelId || '') ? currentUser.hostelId : 'hostel1');
        const st = await vaultPublic(hostel).catch(() => null);
        if (!st?.hasPassword) { if (manual) showNotification(tr('cadSyncNoPassword'), 'warning'); return; }
        const r = await window.electronAPI.kadastrList({ length: 250, vault: await vaultArg(hostel) });
        if (r?.status !== 'ok') {
          if (r?.status && r.status !== 'no_password') reportError('emehmon', 'kadastr.sync', String(r.status) + ' ' + String(r.reason || r.message || ''), {}, { severity: 'warning' });
          return;
        }
        const ref = kadSyncRef.current;
        // Админ/супер заводят недостающие записи гостям любого филиала,
        // касса — только своего (иначе у админа сверка лишь правила сроки)
        const isBoss = currentUser.role === 'admin' || currentUser.role === 'super';
        const plan = planKadastrSync({ rows: r.rows, regs: ref.cadastreRegs, guests: ref.guests, cadastres: ref.cadastres, createHostelId: ref.cashierHostelId || (isBoss ? '*' : null) });
        let fixed = 0, created = 0;
        for (const fx of plan.fixes) if (await handleCadastreSyncFix(fx.regId, fx.patch)) fixed++;
        for (const c of plan.creates) if (await handleAddCadastreReg(c)) created++;
        for (const it of plan.toRegister || []) {
          if (kadInFlightRef.current.has(it.guest.id)) continue;
          kadInFlightRef.current.add(it.guest.id);
          await handleCadastrePortal(it.reg.id, { ...(it.reg.portal || {}), status: 'pending', at: new Date().toISOString() });
          try {
            const r = await runKadastrPortal(it.guest, it.days, 'default');
            await applyPortalResult(it.reg, r, { siteEnd: it.siteEnd });
          } finally { kadInFlightRef.current.delete(it.guest.id); }
        }
        if (manual) {
          showNotification(tr('cadSyncSummary').replace('{rows}', (r.rows || []).length).replace('{created}', created).replace('{fixed}', fixed)
            + (plan.unmatched.length ? ' ' + tr('cadSyncUnmatched').replace('{n}', plan.unmatched.length) : ''), created || fixed ? 'success' : 'info');
        } else if (fixed || created) {
          showNotification(tr('cadSyncDone').replace('{fixed}', fixed).replace('{created}', created), 'info');
        }
      } catch (e) {
        reportError('emehmon', 'kadastr.sync', e, {}, { severity: 'warning' });
      } finally { busy = false; }
    };
    const t = setTimeout(run, 90 * 1000);
    const iv = setInterval(run, 60 * 60 * 1000);
    // Вошли в кадастр кнопкой — сверяем сразу
    const onNow = () => run({ manual: true });
    window.addEventListener('hostella:kadastr-sync', onNow);
    return () => { clearTimeout(t); clearInterval(iv); window.removeEventListener('hostella:kadastr-sync', onNow); };
  }, [currentUser?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const { handleAddExpense, handleAddExpensesBulk, handleDeletePayment, handleCashToTerminal, handleEditExpenseCategory, handleUpdateExpense, handleSuperSavePayment } = useExpenseActions({
    currentUser, selectedHostelFilter,
    lang,
    clients,
    setExpenseModal, setUndoStack,
    showNotification, isOnline,
  });

  const { addRecurring, updateRecurring, deleteRecurring, toggleActive: toggleRecurringActive, fireNow: fireRecurringNow, getRecurringAdvances } = useRecurringExpenses({
    currentUser, selectedHostelFilter,
    recurringExpenses, expenses, showNotification, lang,
  });
  // Считается при смене расходов, а не на каждую перерисовку App (шаблоны × все расходы)
  const recurringAdvances = useMemo(() => getRecurringAdvances(), [getRecurringAdvances]);

  // Уведомления об истекающих кадастр-регистрациях
  useCadastreAlerts({ cadastreRegs, guests, clients, tgSettings, isOnline, lang });

  // КПП подтверждается само, если регистрация где-нибудь есть — e-mehmon или
  // действующий кадастр (решение владельца 13.11.2026). Раньше кассир жал
  // «Подтвердить» вручную, хотя гость давно зарегистрирован.
  const kppAutoTriedRef = useRef(new Set());
  useEffect(() => {
    if (!isOnline || !currentUser || !guests?.length) return;
    const due = guests.filter(g => g && g.kppDate && !g.kppRegistered && !noRegistration(g.hostelId) && isLivingNow(g) &&
      hasRegistration(g, cadastreRegs) && !kppAutoTriedRef.current.has(g.id)).slice(0, 10);
    for (const g of due) {
      kppAutoTriedRef.current.add(g.id);
      updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', g.id), { ...changeStamp(),
        kppRegistered: true, kppRegisteredAt: new Date().toISOString(), kppRegisteredAuto: true,
      }).then(() => logAction(currentUser, 'kpp_confirm_auto', { guestId: g.id, by: g.emehmonReg ? 'emehmon' : 'cadastre' }))
        .catch(() => { kppAutoTriedRef.current.delete(g.id); });
    }
  }, [guests, cadastreRegs, isOnline, currentUser?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 🔔 Уведомление Telegram в день дедлайна и на следующий день (срок зависит от гражданства)
  useEffect(() => {
    if (!isOnline || !guests?.length || !currentUser) return;
    const disabledTypes = new Set(tgSettings?.disabledTypes || []);
    if (disabledTypes.has('kppAlert')) return;
    const today = new Date().toISOString().slice(0, 10);
    guests.forEach(g => {
      // Только тем, кто живёт сейчас: срок проживания вышел — гость уехал,
      // даже если запись забыли выселить (utils/registrationStatus.isLivingNow).
      if (!isLivingNow(g)) return;
      if (noRegistration(g.hostelId)) return;   // шале — без регистрации
      if (!g.kppDate || !g.country || g.country === 'Узбекистан') return;
      // Зарегистрирован любым путём — e-mehmon (в т.ч. автоматом), журнал, кадастр.
      // Раньше смотрели только на журнал (kppRegistered), и иностранцу,
      // зарегистрированному автоматом, «Нужна регистрация!» шло каждый день.
      if (g.kppRegistered || g.emehmonSkip || hasRegistration(g, cadastreRegs)) return;
      // День прибытия = 1. Срок без регистрации зависит от гражданства (дедлайн = regWindow).
      // Шлём КАЖДЫЙ день начиная с дня дедлайна, пока не зарегистрируют (kppRegistered).
      // Раньше слали только 2 дня — пропустил их (приложение закрыто) и гость терялся.
      // Дубли исключены: ключ alertsLog уникален на гостя+день (kpp_id_dayN_дата).
      const regWindow = getRegistrationWindow(g.country);
      const days = getKppDayNumber(g.kppDate);
      if (days < regWindow) return;
      // Не напоминаем по «забытым» записям: если расчётный выезд был больше
      // STALE_TASK_DAYS назад, гость давно уехал, а запись просто не закрыли
      // (авто-выселение выключено для хостела или нет даты выезда).
      // Без этой отсечки такие гости шлют «Нужна регистрация!» каждый день вечно.
      if (!g.checkOutDate && !g.bonusCheckOutDate && isStaleSince(g.kppDate)) {
        return;                                       // даты выезда нет — судим по возрасту записи
      }
      const key = `kpp_${g.id}_day${days}_${today}`;
      const hostelName = hostelNameOf(g.hostelId || 'hostel1');
      const room = rooms.find(r => r.id === g.roomId);
      const fmt = (d) => d ? new Date(d).toLocaleDateString('ru-RU') : '—';
      const msg = [
        `📍 <b>Нужна регистрация!</b>`,
        `👤 ${escapeTg(g.fullName)}`,
        `🪪 ${g.passport || '—'}`,
        `🎂 Д/р: ${fmt(g.birthDate)}`,
        `📋 Паспорт выдан: ${fmt(g.passportIssueDate)}`,
        `🌐 ${g.country}`,
        `📅 Дата КПП: ${fmt(g.kppDate)}`,
        `⏰ Прошло <b>${days} дн.</b> из ${regWindow} — требуется регистрация`,
        `🏨 ${hostelName} · Комната ${room?.number || g.roomNumber || '?'}, место ${g.bedId}`,
      ].join('\n');
      // checkAndMarkAlert атомарно проверяет Firestore: один раз на все устройства
      checkAndMarkAlert(key).then(shouldFire => {
        if (shouldFire) sendTelegramMessage(msg, 'kppAlert');
      });
    });
    // «Ситуация»: гость за пределами окна и с разрывом после другого отеля —
    // в КПП-бот один раз на ситуацию (ключ — момент её обнаружения).
    guests.forEach(g => {
      if (!isLivingNow(g) || noRegistration(g.hostelId) || hasRegistration(g, cadastreRegs) || !g.kppSituation || g.kppSituationDecision) return;
      const sit = g.kppSituation;
      const key = `kppsit_${g.id}_${String(sit.at || '').slice(0, 16)}`;
      const hostelName = hostelNameOf(g.hostelId || 'hostel1');
      const room = rooms.find(r => r.id === g.roomId);
      const fmt = (d) => d ? new Date(d).toLocaleDateString('ru-RU') : '—';
      const last = Array.isArray(g.emehmonStays) && g.emehmonStays.length ? g.emehmonStays[g.emehmonStays.length - 1] : null;
      const msg = [
        `🚨 <b>Нарушение срока регистрации</b>`,
        `👤 ${escapeTg(g.fullName)}`,
        `🪪 ${g.passport || '—'} · ${g.country}`,
        `📅 Дата КПП: ${fmt(g.kppDate)} — день <b>${sit.dayNumber}</b> из ${sit.window}`,
        last ? `🏨 Последний отель: ${escapeTg(last.hotel || '—')} до ${fmt(last.to)}` : `🏨 Прошлых проживаний в портале нет`,
        `⏰ Разрыв без регистрации: <b>${sit.gapDays} дн.</b>`,
        `⚖️ По закону — направить в миграционную службу. Регистрация остановлена до решения.`,
        `🏨 ${hostelName} · Комната ${room?.number || g.roomNumber || '?'}, место ${g.bedId}`,
      ].join('\n');
      checkAndMarkAlert(key).then(shouldFire => {
        if (shouldFire) sendTelegramMessage(msg, 'kppAlert');
      });
    });
  }, [guests, cadastreRegs, isOnline, tgSettings]); // eslint-disable-line react-hooks/exhaustive-deps

  // 🔔 Окно «ситуация» возвращается раз в 6 часов, пока решение не принято.
  // Данные берём из документа гостя (список отелей уже сохранён) — портал
  // ради повторного показа не дёргаем.
  // Свежие данные — через ref: с guests в зависимостях каждый снимок базы
  // перезапускал таймеры, и на оживлённой кассе окно не появлялось вовсе.
  const situationRef = useRef({});
  situationRef.current = { guests, kppSituation, checkInOpen: checkInModal.open, emehmonHostelId, cadastreRegs };
  useEffect(() => {
    if (!currentUser) return;
    const check = () => {
      const { guests, kppSituation, checkInOpen, emehmonHostelId, cadastreRegs } = situationRef.current;
      if (kppSituation || checkInOpen) return;
      // Только свой филиал: окно чужого гостя на этой кассе — шум и путаница.
      const pending = (guests || []).find(g =>
        isLivingNow(g) && !noRegistration(g.hostelId) && !hasRegistration(g, cadastreRegs) && g.kppSituation && !g.kppSituationDecision &&
        g.country && g.country !== 'Узбекистан' &&
        (g.hostelId || 'hostel1') === emehmonHostelId &&
        Date.now() - parseInt(localStorage.getItem(`hostella_kpp_situation_ts_${g.id}`) || '0') > 6 * 60 * 60 * 1000);
      if (!pending) return;
      const sit = pending.kppSituation;
      localStorage.setItem(`hostella_kpp_situation_ts_${pending.id}`, String(Date.now()));
      setKppSituation({
        guest: pending,
        assessment: { ok: false, reason: sit.reason, dayNumber: sit.dayNumber, window: sit.window, gapDays: sit.gapDays },
        stays: Array.isArray(pending.emehmonStays) ? pending.emehmonStays : [],
      });
    };
    const t = setTimeout(check, 12000);
    const iv = setInterval(check, 5 * 60 * 1000);
    return () => { clearTimeout(t); clearInterval(iv); };
  }, [currentUser?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleAddAdvance = async ({ staffExpense, amount }) => {
    try {
      const hostelId = staffExpense.hostelId || selectedHostelFilter || currentUser.hostelId;
      await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'expenses'), {
        category: 'Аванс',
        amount: Number(amount),
        comment: `Аванс${staffExpense.comment ? ': ' + staffExpense.comment : ''}`,
        hostelId,
        staffId: staffExpense.staffId || currentUser.id || currentUser.login,
        date: new Date().toISOString(),
        linkedSalaryId: staffExpense.id,
      });
      notifyExpense({ currentUser, lang, hostelId, category: 'Аванс', amount: Number(amount), comment: staffExpense.comment || '' });
      showNotification('Аванс зафиксирован', 'success');
    } catch (err) {
      console.error('Ошибка аванса:', err);
      showNotification('Ошибка: ' + (err.message || 'не удалось сохранить'), 'error');
    }
  };

  const handleAddRecurringAdvance = async ({ template, amount }) => {
    try {
      const hostelId =
        template.hostelId && template.hostelId !== 'all'
          ? template.hostelId
          : selectedHostelFilter && selectedHostelFilter !== 'all'
            ? selectedHostelFilter
            : currentUser.hostelId || 'hostel1';
      await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'expenses'), {
        category: 'Аванс',
        amount: Number(amount),
        comment: `Аванс: ${template.name}`,
        hostelId,
        staffId: currentUser.id || currentUser.login,
        date: new Date().toISOString(),
        recurringId: template.id,
      });
      notifyExpense({ currentUser, lang, hostelId, category: 'Аванс', amount: Number(amount), comment: template.name });
      showNotification(`Аванс выдан: ${Number(amount).toLocaleString()} сум`, 'success');
    } catch (err) {
      console.error('Ошибка аванса:', err);
      showNotification('Ошибка: ' + (err.message || 'не удалось сохранить'), 'error');
    }
  };

  // ─── UI-only handlers (remain in App) ────────────────────────────────────

  const handleRepeatStay = (client) => {
    setClientHistoryModal({ open: false, client: null });
    const room = rooms.find(r => r.id === client.roomId);
    setCheckInModal({ open: true, room: room || null, bedId: client.bedId || null, date: null, client });
  };

  const handleOpenClientHistory = (client) => setClientHistoryModal({ open: true, client });

  const handleDeleteUser       = (id) => setConfirmDeleteUser(id);
  const handleConfirmDeleteUser = async () => {
    if (!confirmDeleteUser) return;
    await deleteUserById(confirmDeleteUser);
    setConfirmDeleteUser(null);
  };

  // ─── Settings ────────────────────────────────────────────────────────────

  const seedUsers = async () => {
    if (usersList.length === DEFAULT_USERS.length && usersList[0].id === undefined) {
      try {
        for (const u of DEFAULT_USERS) await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'users'), u);
        showNotification('Database initialized successfully', 'success');
      } catch (e) { showNotification('Error initializing database: ' + e.message, 'error'); }
    }
  };

  const handleSaveTgSettings = async (data) => {
    try { await setDoc(doc(db, ...PUBLIC_DATA_PATH, 'settings', 'telegram'), data); }
    catch (e) { showNotification('Ошибка сохранения настроек: ' + e.message, 'error'); throw e; }
  };

  const handleTestTgMessage = async ({ text, chatIds }) => {
    let result;
    try { result = await sendTelegramMessage(text, null, chatIds, true); }
    catch (e) { throw new Error(`Ошибка Cloud Function: ${e?.message || String(e)}`); }
    if (!result) throw new Error('Нет ответа от сервера — попробуйте позже');
    if (result.sent === 0) {
      const detail = result.failed?.[0]?.msg || result.errors?.[0] || 'неизвестная ошибка';
      throw new Error(`Не доставлено: ${detail}`);
    }
    return result;
  };

  // ─── Promos ───────────────────────────────────────────────────────────────

  const handleSavePromo = async (promo) => {
    const existing = promos.find(p => p.id === promo.id);
    if (existing) await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'promos', promo.id), promo);
    else { const { id: _id, ...d } = promo; await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'promos'), d); }
    logAction(currentUser, 'promo_create', { code: promo.code, discount: promo.discount, type: promo.type });
    showNotification('Промокод сохранён', 'success');
  };

  const handleDeletePromo = async (promoId) => {
    const promo = promos.find(p => p.id === promoId);
    await deleteDoc(doc(db, ...PUBLIC_DATA_PATH, 'promos', promoId));
    logAction(currentUser, 'promo_delete', { code: promo?.code });
    showNotification('Промокод удалён', 'success');
  };

const filterByHostel = (items) => {
    if (!currentUser) return [];
    if (currentUser.role === 'super') return items;
    const allowed = currentUser.allowedHostels || [];
    if (currentUser.canViewHostel1 || allowed.length > 1) {
        return items.filter(i => i.hostelId === selectedHostelFilter);
    }
    const target = currentUser.role === 'admin' ? selectedHostelFilter : currentUser.hostelId;
    return items.filter(i => i.hostelId === target);
  };
  
  const filteredUsersForReports = useMemo(() => {
     if (!currentUser) return [];
     const targetHostel = currentUser.role === 'admin' ? selectedHostelFilter : currentUser.hostelId;
     if (currentUser.role === 'super') return usersList; 
     return usersList.filter(u =>
       u.hostelId === targetHostel ||
       (u.allowedHostels || []).includes(targetHostel) ||
       u.role === 'super' || u.hostelId === 'all'
     );
  }, [usersList, currentUser, selectedHostelFilter]);

  const filteredPayments = useMemo(() => {
    if (!currentUser) return [];
    const targetHostel = currentUser.role === 'admin' ? selectedHostelFilter : currentUser.hostelId;
    if (currentUser.role === 'super') return payments;
    return payments.filter(p => {
        // Приоритет: hostelId сохранённый в платеже — зафиксирован в момент транзакции,
        // не меняется при переводе кассира в другой хостел.
        if (p.hostelId) return p.hostelId === targetHostel;
        // Фолбэк для старых платежей без hostelId
        const staff = usersList.find(u => u.id === p.staffId || u.login === p.staffId);
        return staff && (staff.hostelId === targetHostel || staff.hostelId === 'all');
    });
  }, [payments, usersList, currentUser, selectedHostelFilter]);

  const filteredRooms = useMemo(() => filterByHostel(rooms), [rooms, currentUser, selectedHostelFilter]);
  // Договоры для отчёта по долгам: у старых записей филиала нет — считаем их первым
  const visibleContractGroups = useMemo(
    () => filterByHostel((manualStayGroups || []).map(g => ({ ...g, hostelId: g.hostelId || 'hostel1' }))),
    [manualStayGroups, currentUser, selectedHostelFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  const filteredGuests = useMemo(() => filterByHostel(guests), [guests, currentUser, selectedHostelFilter]);

  const filteredExpenses = useMemo(() => filterByHostel(expenses), [expenses, currentUser, selectedHostelFilter]);
  const filteredShifts = useMemo(() => filterByHostel(shifts), [shifts, currentUser, selectedHostelFilter]);
  const filteredTasks = useMemo(() => filterByHostel(tasks), [tasks, currentUser, selectedHostelFilter]);
  const filteredRegistrations = useMemo(() => filterByHostel(registrations || []), [registrations, currentUser, selectedHostelFilter]);
  const filteredCadastres     = useMemo(() => filterByHostel(cadastres || []),     [cadastres,     currentUser, selectedHostelFilter]);
  const filteredCadastreRegs  = useMemo(() => filterByHostel(cadastreRegs || []),  [cadastreRegs,  currentUser, selectedHostelFilter]);

  // Экран e-mehmon — ровно один филиал: тот, чей список портала открыт
  // (emehmonHostelId). Суперу filterByHostel отдаёт ВСЕ хостелы, и список
  // портала первого сверялся с гостями обоих — регистрации путались.
  const emOfHostel = (items) => (items || []).filter(i => (i.hostelId || 'hostel1') === emehmonHostelId);
  const emehmonGuests        = useMemo(() => emOfHostel(filteredGuests),        [filteredGuests, emehmonHostelId]); // eslint-disable-line react-hooks/exhaustive-deps
  const emehmonRegistrations = useMemo(() => emOfHostel(filteredRegistrations), [filteredRegistrations, emehmonHostelId]); // eslint-disable-line react-hooks/exhaustive-deps
  const emehmonCadastreRegs  = useMemo(() => emOfHostel(filteredCadastreRegs),  [filteredCadastreRegs, emehmonHostelId]); // eslint-disable-line react-hooks/exhaustive-deps

  const pendingTasksCount = useMemo(() => {
    return filteredTasks.filter(t => t.status !== 'done').length;
  }, [filteredTasks]);

  // Регистрации E-mehmon с истёкшим сроком.
  // Старше STALE_TASK_DAYS не считаем: гость давно уехал, это архив, а не задача —
  // иначе бейдж копит записи за всю историю и перестаёт что-либо значить.
  const registrationsAlertCount = useMemo(() => {
    const now = Date.now();
    return filteredRegistrations.filter(r => {
      if (r.status === 'removed') return false;
      const end = new Date((r.endDate || '') + 'T23:59:59').getTime();
      if (!Number.isFinite(end) || end > now) return false;
      return !isStaleSince(r.endDate);
    }).length;
  }, [filteredRegistrations]);

  // Бронирования с сайта (все гости, не фильтруем по хостелу — админ видит все)
  const websiteBookings = useMemo(() => {
    if (!currentUser) return [];
    // shaleuz — брони с сайта шале (hostel3), тот же поток подтверждения
    // Шале: подтверждённые оплатой брони уже обработаны; не оплаченные за 5 ч — сняты (даты свободны)
    const nowMs = Date.now();
    const all = guests.filter(g => g.status === 'booking' && (g.source === 'website'
      || (g.source === 'shaleuz' && !g.confirmedAt && !chaletHoldExpired(g, nowMs))));
    if (currentUser.role === 'super') return all;
    if (currentUser.role === 'admin') return all.filter(g => g.hostelId === selectedHostelFilter);
    return all.filter(g => g.hostelId === currentUser.hostelId);
  }, [guests, currentUser, selectedHostelFilter]);

  const pendingBookingsCount = websiteBookings.length;

  // 🔔 Большое окно-напоминание о необработанных бронях.
  // Всплывает: (а) сразу при появлении новой брони, (б) каждые 6 часов, пока
  // есть необработанные. Закрывается только вручную.
  const [bookingAlertOpen, setBookingAlertOpen] = useState(false);
  const BOOKING_ALERT_TS_KEY = 'hostella_booking_alert_closed_ts';
  const closeBookingAlert = useCallback(() => {
    localStorage.setItem(BOOKING_ALERT_TS_KEY, String(Date.now()));
    setBookingAlertOpen(false);
  }, []);
  useEffect(() => {
    if (!currentUser) return;
    const check = () => {
      if (pendingBookingsCount === 0) { setBookingAlertOpen(false); return; }
      const lastClosed = parseInt(localStorage.getItem(BOOKING_ALERT_TS_KEY) || '0');
      if (Date.now() - lastClosed > 6 * 60 * 60 * 1000) setBookingAlertOpen(true);
    };
    const t = setTimeout(check, 7000);            // после загрузки данных
    const iv = setInterval(check, 5 * 60 * 1000); // проверка каждые 5 минут
    return () => { clearTimeout(t); clearInterval(iv); };
  }, [currentUser?.id, pendingBookingsCount]); // eslint-disable-line react-hooks/exhaustive-deps

  // 🔔 Уведомление при появлении новой брони с сайта
  // Храним уже замеченные ID в localStorage, чтобы не слать Telegram при Ctrl+R
  // (SEEN_BOOKINGS_KEY объявлен выше за пределами компонента)
  const bookingsInitialized = useRef(false);
  useEffect(() => {
    if (!currentUser) return;
    // Пока гости не загружены (пустой массив в начале) — ничего не делаем
    if (!bookingsInitialized.current && pendingBookingsCount === 0) return;

    const seenIds = new Set(JSON.parse(localStorage.getItem(SEEN_BOOKINGS_KEY) || '[]'));
    const newOnes = websiteBookings.filter(b => b.id && !seenIds.has(b.id));

    if (!bookingsInitialized.current) {
      // Первая загрузка данных — просто запоминаем текущие ID, не шлём Telegram
      bookingsInitialized.current = true;
    } else if (newOnes.length > 0) {
      // Только всплывающее уведомление в приложении. В Telegram уведомляет
      // Cloud Function createWebBooking (один раз на сервере при создании брони),
      // поэтому клиент НЕ шлёт — иначе дубли с каждого онлайн-устройства.
      showNotification(`🔔 Новая заявка с сайта! (всего: ${pendingBookingsCount})`, 'success');
      // Новая бронь → большое окно сразу (не ждём 6-часовой таймер)
      setBookingAlertOpen(true);
    }

    // Сохраняем актуальные ID (только pending-брони, чтобы сет не раздувался)
    localStorage.setItem(SEEN_BOOKINGS_KEY, JSON.stringify(websiteBookings.map(b => b.id)));
  }, [pendingBookingsCount]);

  // ⏰ Ежедневное напоминание в Telegram о необработанных бронях
  useEffect(() => {
    if (!currentUser) return;
    const REMINDER_KEY = 'hostella_booking_reminder_ts';
    const lastSent = parseInt(localStorage.getItem(REMINDER_KEY) || '0');
    if (Date.now() - lastSent <= 24 * 60 * 60 * 1000) return; // не чаще 1 раза в сутки

    // Откладываем на 5 сек — даём Firebase загрузить данные прежде чем решать слать ли
    const timer = setTimeout(() => {
      if (pendingBookingsCount > 0 && isOnline) {
        const list = websiteBookings.slice(0, 5).map(b =>
          `• ${escapeTg(b.fullName || '—')} — ${hostelNameOf(b.hostelId)}, заезд ${b.checkInDate ? new Date(b.checkInDate).toLocaleDateString('ru-RU') : '?'}`
        ).join('\n');
        sendTelegramMessage(`🔔 <b>Необработанные брони с сайта: ${pendingBookingsCount}</b>\n${list}`, 'newBooking');
      }
      // Всегда обновляем метку, чтобы при следующем входе не отправлять снова
      localStorage.setItem(REMINDER_KEY, String(Date.now()));
    }, 5000);
    return () => clearTimeout(timer);
  }, [currentUser?.id]);

  const availableHostelsForUser = useMemo(() => {
    if (!currentUser) return []; 
    
    if (currentUser.role === 'admin' || currentUser.role === 'super') {
      return Object.keys(HOSTELS);
    }
    // allowedHostels — основной механизм. canViewHostel1 — устаревший fallback
    const allowed = currentUser.allowedHostels || [];
    if (allowed.length > 1) return allowed;
    if (currentUser.canViewHostel1) return ['hostel1', 'hostel2'];
    return [];
  }, [currentUser]);

  // Филиал уведомлений: выбранный в фильтре, иначе свой у кассира. Шале (hostel3)
  // сервер шлёт только в бот шале — уведомления менеджера шале не идут в бот хостелов.
  useEffect(() => {
    const picked = selectedHostelFilter && selectedHostelFilter !== 'all' ? selectedHostelFilter : null;
    setTelegramHostel(picked || (currentUser?.role === 'cashier' ? currentUser?.hostelId : null));
  }, [currentUser?.id, currentUser?.role, currentUser?.hostelId, selectedHostelFilter]);

  // Шале (hostel3): своё короткое меню (владелец 05.12.2026) — только нужное шале: Номера (там же
  // уборка «Убрано»), Календарь, Задачи, Услуги и товары, Кадастр; управление — у администратора.
  // Хостельные разделы (e-mehmon, ручной учёт, бонусы, брони сайта, клиенты, долги, понижение цены,
  // промокоды) и быстрые действия «Группа», «Аренда», «Лист в бухгалтерию» в шале не показываются.
  const chaletMode = isChaletHostel(selectedHostelFilter && selectedHostelFilter !== 'all' ? selectedHostelFilter : currentUser?.hostelId);
  const hiddenNavItems = useMemo(() => (chaletMode ? CHALET_HIDDEN_NAV : ['chaletguests']), [chaletMode]);
  useEffect(() => { if (hiddenNavItems.includes(activeTab)) setActiveTab('rooms'); }, [hiddenNavItems, activeTab]);
  // «Заселить» в шале — выбор дома, а не «Один гость / Группа / Аренда» (владелец 05.12.2026)
  const chaletHouses = useMemo(() => !chaletMode ? null : filteredRooms
      .filter(r => isChaletHostel(r.hostelId))
      .sort((a, b) => String(a.number).localeCompare(String(b.number), 'ru', { numeric: true }))
      .map(room => ({ room, people: filteredGuests.filter(g => g.roomId === room.id && g.status === 'active').length })),
    [chaletMode, filteredRooms, filteredGuests]);

  const [navPrefs, saveNavPrefs] = useNavPrefs(currentUser?.id, currentUser?.role);
  const navPos = navPrefs?.position ?? 'left';

  const canPerformActions = useMemo(() => {
    if (!currentUser) return false;
    if (currentUser.role === 'admin' || currentUser.role === 'super') return true;
    // Кассир с несколькими хостелами — может селить в любом из своих
    const allowed = currentUser.allowedHostels || [currentUser.hostelId];
    const isAllowedHostel = allowed.includes(selectedHostelFilter);
    // Устаревший canViewHostel1 — режим только чтения для чужого хостела
    if (currentUser.canViewHostel1 && !isAllowedHostel && selectedHostelFilter !== currentUser.hostelId) return false;
    if (!isAllowedHostel && !currentUser.canViewHostel1) return false;
    const hostelId = selectedHostelFilter || currentUser.hostelId;
    if (hostelId === 'hostel1' && currentUser.permissions?.canPayInHostel1 === false) return false;
    if (hostelId === 'hostel2' && currentUser.permissions?.canPayInHostel2 === false) return false;
    return true;
  }, [currentUser, selectedHostelFilter]);

  // Оптимизация для вкладки Номера (группировка гостей)
  // Данные экранов считаются здесь один раз, а не в JSX: экраны кэшируются
  // (UI/stableView) и новое множество/массив на каждой перерисовке ломал кэш.
  const activePassports = useMemo(
      () => new Set(filteredGuests.filter(g => g.status === 'active' && g.passport).map(g => g.passport)),
      [filteredGuests]);
  const visibleRecurringExpenses = useMemo(
      () => (recurringExpenses || []).filter(t => !t.hostelId || t.hostelId === 'all' || t.hostelId === selectedHostelFilter),
      [recurringExpenses, selectedHostelFilter]);

  const guestsByRoom = useMemo(() => {
      const map = {};
      filteredGuests.forEach(g => {
          if (!map[g.roomId]) map[g.roomId] = [];
          map[g.roomId].push(g);
      });
      return map;
  }, [filteredGuests]);

  // Стабильная функция клика по койке
  const guestsRef = useRef(guests);
  guestsRef.current = guests;
  const handleAcceptBookingRef = useRef(null);
  const handleBedClick = useCallback((room, bedId, guest, isGhost) => {
      if (room?.rental?.active) {
          showNotification('Комната сдана в аренду — заселение недоступно', 'error');
          return;
      }
      // Шале: бронь дома — сразу в заселение; спутник — открываем главного (счёт у него)
      // (и кассирская бронь с chaletGroupId тоже: раньше она открывалась хостельным окном гостя)
      if (guest && guest.status === 'booking' && isChaletHostel(guest.hostelId)) {
          const bMain = guest.chaletCompanion && guest.chaletMainId ? (guestsRef.current.find(x => x.id === guest.chaletMainId) || guest) : guest;
          handleAcceptBookingRef.current?.(bMain);
          return;
      }
      if (guest?.chaletCompanion && guest.chaletMainId) {
          guest = guestsRef.current.find(x => x.id === guest.chaletMainId) || guest;
      }
      if (guest) {
          setGuestDetailsModal({ open: true, guest, initialView: isGhost === 'extend' ? 'extend' : 'dashboard' });
      } else { 
          if(!canPerformActions) {
              showNotification("Режим просмотра", 'error');
          } else if(currentUser.role === 'admin' || currentUser.role === 'super') {
              showNotification('Администратор не может выполнять заселение', 'error');
          } else {
              setCheckInModal({ open: true, room, bedId, date: null, bookingId: null });
          }
      } 
  }, [canPerformActions, currentUser]);

  handleAcceptBookingRef.current = (b) => handleAcceptBooking(b);
  const handleAcceptBooking = (booking) => {
    // Открываем CheckInModal с предзаполненными данными гостя
    if (!canPerformActions && currentUser.role !== 'admin') {
      showNotification('Нет прав для заселения', 'error');
      return;
    }
    setCheckInModal({
      open: true,
      room: null,
      bedId: null,
      date: booking.checkInDate || null,
      bookingId: booking.id,
      client: booking,
    });
  };

  // ─── Место кассира и ссылки в программу (utils/cashierPlace.js, владелец 05.12.2026) ───
  // После входа и первой загрузки: ссылка (если пришли по ней) или запомненное место —
  // раздел, филиал, открытое окно (его поля вернёт черновик, hooks/useFormDraft).
  useEffect(() => { setDraftOwner(currentUser?.login || ''); }, [currentUser?.login]);
  const placeDoneRef = useRef('');
  const lt = (k) => TRANSLATIONS[lang]?.[k] || TRANSLATIONS.ru[k] || k;
  const isStaffAdmin = currentUser?.role === 'admin' || currentUser?.role === 'super';
  const hostelAllowed = (hid) => !hid || isStaffAdmin || hid === currentUser?.hostelId;
  const openLinkedGuest = (g, code) => {
    if (isStaffAdmin && g.hostelId) setSelectedHostelFilter(g.hostelId);
    if (g.status === 'booking') { handleAcceptBooking(g); return; }
    if (g.status === 'cancelled') showNotification(lt('linkCancelled').replace('{x}', g.bookingCode || code || ''), 'info');
    const main = g.chaletCompanion && g.chaletMainId ? (guests.find(x => x.id === g.chaletMainId) || g) : g;
    setGuestDetailsModal({ open: true, guest: main, initialView: 'dashboard' });
  };
  // Данные приходят частями: ссылка или окно ждут свою запись до 15 с, потом — «не найдено»
  const pendingPlaceRef = useRef(null);
  const tryPending = () => {
    const pd = pendingPlaceRef.current;
    if (!pd) return;
    const late = Date.now() > pd.until;
    if (pd.link) {
      const link = pd.link;
      if (!pd.started) {
        pd.started = true;
        if (link.hostel && isStaffAdmin && /^hostel\d+$/.test(link.hostel)) setSelectedHostelFilter(link.hostel);
        if (link.hostel && !hostelAllowed(link.hostel)) showNotification(lt('linkNoAccess'), 'error');
        if (link.tab) {
          if (canOpenTab(currentUser, link.tab, hiddenNavItems)) setActiveTab(link.tab);
          else showNotification(lt('linkNotFound').replace('{x}', link.tab), 'error');
        }
      }
      const want = link.booking || link.guest;
      if (!want) { pendingPlaceRef.current = null; return; }
      const g = findLinked(guests, want);
      if (!g) {
        if (late) { pendingPlaceRef.current = null; showNotification(lt('linkNotFound').replace('{x}', want), 'error'); }
        return;
      }
      pendingPlaceRef.current = null;
      if (!hostelAllowed(g.hostelId)) { showNotification(lt('linkNoAccess'), 'error'); return; }
      if (!link.tab) setActiveTab('rooms');
      openLinkedGuest(g, want);
      return;
    }
    const p = pd.place;
    if (!pd.started) {
      pd.started = true;
      if (p.hostel && isStaffAdmin && p.hostel !== 'all') setSelectedHostelFilter(p.hostel);
      if (p.tab && canOpenTab(currentUser, p.tab, hiddenNavItems)) setActiveTab(p.tab);
    }
    const m = p.modal;
    if (!m) { pendingPlaceRef.current = null; return; }
    const done = () => { pendingPlaceRef.current = null; };
    if (m.type === 'checkin') {
      if (m.bookingId) {
        const b = guests.find(x => x.id === m.bookingId);
        if (!b) { if (late) done(); return; }
        done();
        if (b.status === 'booking' && hostelAllowed(b.hostelId)) handleAcceptBooking(b);
        return;
      }
      if (!canPerformActions || isStaffAdmin) { done(); return; }
      const room = m.roomId ? rooms.find(r => r.id === m.roomId) : null;
      if (m.roomId && !room) { if (late) done(); return; }
      done();
      setCheckInModal({ open: true, room, bedId: m.bedId || null, date: m.date || null, bookingId: null });
    } else if (m.type === 'guest') {
      const g = guests.find(x => x.id === m.guestId);
      if (!g) { if (late) done(); return; }
      done();
      setGuestDetailsModal({ open: true, guest: g, initialView: m.view || 'dashboard' });
    } else if (m.type === 'expense') {
      done();
      setExpenseModalCategory(m.category || '');
      setExpenseModal(true);
    } else if (m.type === 'group') {
      done();
      if (canPerformActions && !isStaffAdmin) setGroupCheckInModal(true);
    } else done();
  };
  const tryPendingRef = useRef(tryPending);
  tryPendingRef.current = tryPending;
  useEffect(() => {
    if (!currentUser?.login || hostelPickerPending || !isDataReady) return undefined;
    if (placeDoneRef.current === currentUser.login) return undefined;
    placeDoneRef.current = currentUser.login;
    const link = takeLink();
    const p = link ? null : loadPlace(currentUser.login);
    if (!link && !p) return undefined;
    pendingPlaceRef.current = { link, place: p, until: Date.now() + 15000 };
    tryPendingRef.current();
    const tm = setTimeout(() => tryPendingRef.current(), 15500);
    return () => clearTimeout(tm);
  }, [currentUser?.login, hostelPickerPending, isDataReady]);
  useEffect(() => { tryPendingRef.current(); }, [guests, rooms]);
  // Запоминать место — только после восстановления (иначе первая отрисовка затрёт запомненное)
  useEffect(() => {
    if (!currentUser?.login || placeDoneRef.current !== currentUser.login) return;
    if (pendingPlaceRef.current?.place) return; // окно ещё восстанавливается — не затирать
    savePlace(currentUser.login, {
      tab: activeTab, hostel: selectedHostelFilter,
      modal: modalPlace({ checkInModal, guestDetailsModal, expenseModal, expenseModalCategory, groupCheckInModal }),
    });
  }, [currentUser?.login, activeTab, selectedHostelFilter, checkInModal, guestDetailsModal, expenseModal, expenseModalCategory, groupCheckInModal]);
  // Окно закрыли (крестик, «Отмена», сохранили) — его черновик больше не нужен
  const openFlagsRef = useRef({});
  useEffect(() => {
    const now = { checkin: !!checkInModal.open, group: !!groupCheckInModal, expense: !!expenseModal };
    const was = openFlagsRef.current;
    if (was.checkin && !now.checkin) { clearDraft('checkin'); clearDraft('chalet'); }
    if (was.group && !now.group) clearDraft('group');
    if (was.expense && !now.expense) clearDraft('expense');
    openFlagsRef.current = now;
  }, [checkInModal.open, groupCheckInModal, expenseModal]);

  const handleCreateRoom = async (d) => { 
    setAddRoomModal(false); 
    await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'rooms'), {
      ...d, 
      hostelId: currentUser.role === 'admin' ? selectedHostelFilter : currentUser.hostelId, 
      occupied: 0
    }); 
  };

  const handleCloneRoom = async (r) => { showNotification('Функция клонирования недоступна', 'error'); };
  const handleEditRoom = async (d) => {
    if (!editRoomModal.room?.id) return;
    const { id } = editRoomModal.room;
    await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', id), {
      number:      d.number,
      capacity:    d.capacity,
      prices:      d.prices,
      bookingName: d.bookingName || '',
    });
    setEditRoomModal({ open: false, room: null });
  };
  const handleDeleteRoom = async (r) => {
    if (currentUser?.role !== 'super') {
      showNotification('Удаление комнат доступно только супер-администратору', 'error');
      return;
    }
    const hasGuests = guests.some(g => g.roomId === r.id && g.status === 'active');
    if (hasGuests) {
      showNotification('Нельзя удалить комнату — в ней есть активные гости', 'error');
      return;
    }
    try {
      await deleteDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', r.id));
      showNotification(`Комната №${r.number} удалена`, 'success');
      logAction(currentUser, 'room_delete', { roomId: r.id, number: r.number });
    } catch (e) {
      showNotification('Ошибка удаления: ' + e.message, 'error');
    }
  };

  // Записываем оплату аренды в кассу (коллекция payments) — иначе она не попадает в смену/отчёты
  const logRentalPayments = async (room, { cash = 0, card = 0, qr = 0 } = {}, tenantName = '') => {
    const date = new Date().toISOString();
    const hostelId = room?.hostelId || currentUser?.hostelId || null;
    const staffId = currentUser?.id || currentUser?.login || '';
    const comment = `Аренда №${room?.number || ''}${tenantName ? ' · ' + tenantName : ''}`;
    const mk = (amount, method) => ({ staffId, amount: Number(amount) || 0, method, date, hostelId, comment, rentalRoomId: room?.id || null });
    const items = [];
    if (Number(cash) > 0) items.push(mk(cash, 'cash'));
    if (Number(card) > 0) items.push(mk(card, 'card'));
    if (Number(qr)   > 0) items.push(mk(qr,   'qr'));
    const ids = [];
    for (const it of items) {
      try { const ref = await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'payments'), it); ids.push(ref.id); }
      catch (e) { console.error('[rental payment]', e.message); }
    }
    return ids;
  };

  // Снимок состояния комнаты для отмены действий с арендой
  const rentalUndoSnapshot = (room) => ({
    roomId: room?.id,
    prevRental: room?.rental || null,
    prevRentalHistory: room?.rentalHistory ?? null,
  });

  const handleRentRoom = async (roomId, rentalData) => {
    try {
      const room = filteredRooms.find(r => r.id === roomId);
      const snap = rentalUndoSnapshot(room);
      const updates = { rental: rentalData };
      if (room?.rental?.active && room.rental.tenantName) {
        updates.rentalHistory = arrayUnion({ ...room.rental, closedAt: new Date().toISOString() });
      }
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', roomId), updates);
      // Засчитываем оплату аренды в кассу/смену
      const paymentIds = await logRentalPayments(room, { cash: rentalData.paidCash, card: rentalData.paidCard, qr: rentalData.paidQR }, rentalData.tenantName);
      pushUndo({ type: 'rental', ...snap, paymentIds, label: `Сдача в аренду · Комната №${room?.number || ''}` });
      showNotification(`Комната №${room?.number || ''} сдана в аренду`, 'success');
      logAction(currentUser, 'room_rental', { roomId, tenantName: rentalData.tenantName });
      setRoomRentalModal(false);
    } catch (e) {
      showNotification(e.message, 'error');
    }
  };

  const handleEndRental = (room) => {
    setConfirmEndRental(room);
  };

  const handleConfirmEndRental = async () => {
    const room = confirmEndRental;
    if (!room) return;
    setConfirmEndRental(null);
    try {
      const snap = rentalUndoSnapshot(room);
      const updates = { rental: { active: false } };
      if (room.rental?.tenantName) {
        updates.rentalHistory = arrayUnion({ ...room.rental, closedAt: new Date().toISOString(), active: false });
      }
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', room.id), updates);
      pushUndo({ type: 'rental', ...snap, paymentIds: [], label: `Выселение · Комната №${room.number} · ${room.rental?.tenantName || ''}` });
      showNotification(`Аренда комнаты №${room.number} завершена`, 'success');
      logAction(currentUser, 'room_rental_end', { roomId: room.id, roomNumber: room.number });
    } catch (e) {
      showNotification(e.message, 'error');
    }
  };

  const handleEditRental = (room) => {
    setRentalEditModal({ room, initialTab: 'info' });
  };

  const handleExtendRental = (room) => {
    setRentalExtendModal(room);
  };

  const handleConfirmExtendRental = async (roomId, { extDays, paidCash, paidCard, paidQR, newCheckOut, newDays, newTotal }) => {
    try {
      const room = filteredRooms.find(r => r.id === roomId);
      const rental = room?.rental;
      const snap = rentalUndoSnapshot(room);
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', roomId), {
        rental: {
          ...rental,
          days:        newDays,
          totalAmount: newTotal,
          checkOutStr: newCheckOut,
          checkOutDate: new Date(newCheckOut + 'T12:00:00').toISOString(),
          paidCash:    (rental?.paidCash  || 0) + paidCash,
          paidCard:    (rental?.paidCard  || 0) + paidCard,
          paidQR:      (rental?.paidQR    || 0) + paidQR,
          updatedAt:   new Date().toISOString(),
        },
      });
      // Доплата за продление — в кассу/смену
      const paymentIds = await logRentalPayments(room, { cash: paidCash, card: paidCard, qr: paidQR }, rental?.tenantName);
      pushUndo({ type: 'rental', ...snap, paymentIds, label: extDays > 0 ? `Продление +${extDays} дн. · Комната №${room?.number || ''}` : `Оплата при выселении · Комната №${room?.number || ''}` });
      showNotification(extDays > 0 ? `Продлено на ${extDays} дн. → ${newCheckOut}` : 'Оплата принята', 'success');
      logAction(currentUser, 'room_rental_extend', { roomId, extDays, newCheckOut });
      setRentalExtendModal(null);
    } catch (e) {
      showNotification(e.message, 'error');
    }
  };

  const handleUpdateRental = async (roomId, rentalData) => {
    try {
      const room = filteredRooms.find(r => r.id === roomId);
      const old = room?.rental || {};
      const snap = rentalUndoSnapshot(room);
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', roomId), { rental: rentalData });
      // Доплата при редактировании — в кассу разницу (если оплат стало больше)
      const dCash = Math.max(0, (Number(rentalData.paidCash) || 0) - (Number(old.paidCash) || 0));
      const dCard = Math.max(0, (Number(rentalData.paidCard) || 0) - (Number(old.paidCard) || 0));
      const dQR   = Math.max(0, (Number(rentalData.paidQR)   || 0) - (Number(old.paidQR)   || 0));
      const paymentIds = (dCash + dCard + dQR > 0) ? await logRentalPayments(room, { cash: dCash, card: dCard, qr: dQR }, rentalData.tenantName) : [];
      pushUndo({ type: 'rental', ...snap, paymentIds, label: `\u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0435 \u0430\u0440\u0435\u043D\u0434\u044B \u00B7 \u041A\u043E\u043C\u043D\u0430\u0442\u0430 \u2116${room?.number || ''}` });
      showNotification(`\u0410\u0440\u0435\u043D\u0434\u0430 \u043A\u043E\u043C\u043D\u0430\u0442\u044B \u2116${room?.number || ''} \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0430`, 'success');
      logAction(currentUser, 'room_rental_update', { roomId, tenantName: rentalData.tenantName });
      setRentalEditModal(null);
    } catch (e) {
      showNotification(e.message, 'error');
    }
  };

  // \u041E\u043F\u043B\u0430\u0442\u0430 \u0437\u0430\u0434\u043E\u043B\u0436\u0435\u043D\u043D\u043E\u0441\u0442\u0438 \u043F\u043E \u0430\u0440\u0435\u043D\u0434\u0435 \u0438\u0437 \u00AB\u041E\u0431\u0449\u0435\u0439 \u0431\u0430\u0437\u044B\u00BB (\u0414\u043E\u043B\u0433\u0438)
  const handlePayRentalDebt = async (room, { cash = 0, card = 0, qr = 0 } = {}) => {
    if (!room?.id) return;
    const c = Number(cash) || 0, k = Number(card) || 0, q = Number(qr) || 0;
    if (c + k + q <= 0) return;
    try {
      const snap = rentalUndoSnapshot(room);
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'rooms', room.id), {
        'rental.paidCash': increment(c),
        'rental.paidCard': increment(k),
        'rental.paidQR':   increment(q),
        'rental.updatedAt': new Date().toISOString(),
      });
      const paymentIds = await logRentalPayments(room, { cash: c, card: k, qr: q }, room.rental?.tenantName);
      pushUndo({ type: 'rental', ...snap, paymentIds, label: `Оплата аренды · Комната №${room.number || ''}` });
      logAction(currentUser, 'room_rental_pay_debt', { roomId: room.id, roomNumber: room.number, amount: c + k + q });
      showNotification(`\u2705 \u041E\u043F\u043B\u0430\u0442\u0430 \u0430\u0440\u0435\u043D\u0434\u044B \u2116${room.number || ''}: ${(c + k + q).toLocaleString()} \u0441\u0443\u043C`, 'success');
    } catch (e) {
      showNotification(e.message, 'error');
    }
  };

  // Запрос на понижение цены: создаём заявку + шлём в Telegram с кнопками одобрения
  const handleRequestPriceReduction = async (guest, requestedPrice) => {
    const price = parseInt(requestedPrice) || 0;
    if (!guest?.id || price <= 0) { showNotification('Укажите корректную цену', 'error'); return; }
    try {
      const chatIds = getConfig().priceApprovalChatIds || [];
      if (!chatIds.length) { showNotification('Не задан Telegram ID для одобрения', 'error'); return; }
      const payload = {
        guestName: guest.fullName || '',
        roomNumber: guest.roomNumber || '',
        hostelId: guest.hostelId || currentUser?.hostelId || '',
        cashierName: currentUser?.name || currentUser?.login || '',
        currentPrice: parseInt(guest.pricePerNight) || 0,
        requestedPrice: price,
      };
      const ref = await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'priceRequests'), {
        guestId: guest.id,
        passport: guest.passport || '',
        cashierId: currentUser?.id || currentUser?.login || '',
        status: 'pending',
        createdAt: new Date().toISOString(),
        ...payload,
      });
      await httpsCallable(functions, 'sendPriceRequest')({ requestId: ref.id, chatIds, ...payload });
      logAction(currentUser, 'price_request', { guestId: guest.id, requestedPrice: price });
      showNotification('🔻 Запрос на понижение отправлен на одобрение', 'success');
    } catch (e) {
      showNotification('Ошибка запроса: ' + (e?.message || e), 'error');
    }
  };

  // Запрос на понижение цены ДО заселения (гостя ещё нет) — возвращает id заявки для отслеживания
  const handleCheckinPriceRequest = async ({ guestName, passport, roomNumber, hostelId, requestedPrice }) => {
    const price = parseInt(requestedPrice) || 0;
    if (price <= 0) { showNotification('Укажите корректную цену', 'error'); return null; }
    const chatIds = getConfig().priceApprovalChatIds || [];
    if (!chatIds.length) { showNotification('Не задан Telegram ID для одобрения', 'error'); return null; }
    try {
      const payload = {
        guestName: guestName || '',
        roomNumber: roomNumber || '',
        hostelId: hostelId || currentUser?.hostelId || '',
        cashierName: currentUser?.name || currentUser?.login || '',
        currentPrice: 0,
        requestedPrice: price,
      };
      const ref = await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'priceRequests'), {
        type: 'checkin',
        guestId: null,
        passport: passport || '',
        cashierId: currentUser?.id || currentUser?.login || '',
        status: 'pending',
        createdAt: new Date().toISOString(),
        ...payload,
      });
      await httpsCallable(functions, 'sendPriceRequest')({ requestId: ref.id, chatIds, ...payload });
      logAction(currentUser, 'price_request_checkin', { passport, requestedPrice: price });
      showNotification('🔻 Запрос отправлен на одобрение', 'success');
      return ref.id;
    } catch (e) {
      showNotification('Ошибка запроса: ' + (e?.message || e), 'error');
      return null;
    }
  };

  // Перевод существующего гостя на стандартный тариф (минимум по комнате) без перезаселения
  const handleUpgradeToStandardTariff = async (guest, price) => {
    if (!guest?.id) return;
    const days = parseInt(guest.days) || 0;
    const newPrice = parseInt(price) || minNightPrice(guest.hostelId, guest.roomNumber, guest.checkInDate ? new Date(guest.checkInDate) : new Date(), undefined, { country: guest.country, days: guest.days });
    try {
      await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'guests', guest.id), { ...changeStamp(), 
        pricePerNight: newPrice,
        totalPrice: newPrice * days,
        tariff: 'standard',
        nonRefundable: false,
      });
      logAction(currentUser, 'tariff_upgrade_std', { guestId: guest.id, days, price: newPrice });
      showNotification(`✅ Гость переведён на тариф ${newPrice.toLocaleString()}`, 'success');
    } catch (e) {
      showNotification(e.message, 'error');
    }
  };

  // Ручное добавление клиента в список разрешённых на понижение цены (админ)
  const handleGrantPriceReduction = async (client, price) => {
    // Только админ/супер: иначе кассир сам вносил паспорт в whitelist и заселял
    // по любой цене мимо Telegram-одобрения (разницу — в карман).
    if (currentUser?.role !== 'admin' && currentUser?.role !== 'super') {
      showNotification('Разрешение на понижение цены выдаёт только администратор', 'error'); return;
    }
    const key = (client?.passport || '').replace(/\s/g, '').toUpperCase();
    if (!key) { showNotification('У клиента нет паспорта — нельзя добавить', 'error'); return; }
    try {
      await setDoc(doc(db, ...PUBLIC_DATA_PATH, 'priceWhitelist', key), {
        passport: client.passport || '',
        name: client.fullName || '',
        price: parseInt(price) || 0,
        addedBy: currentUser?.name || currentUser?.login || '',
        addedAt: new Date().toISOString(),
        source: 'manual',
      }, { merge: true });
      logAction(currentUser, 'price_whitelist_add', { passport: key, price: parseInt(price) || 0 });
      showNotification('✅ Добавлен в список разрешённых на понижение', 'success');
    } catch (e) { showNotification(e.message, 'error'); }
  };

  const handleRevokePriceReduction = async (entry) => {
    if (currentUser?.role !== 'admin' && currentUser?.role !== 'super') {
      showNotification('Только администратор', 'error'); return;
    }
    const key = entry?.id || (entry?.passport || '').replace(/\s/g, '').toUpperCase();
    if (!key) return;
    try {
      await deleteDoc(doc(db, ...PUBLIC_DATA_PATH, 'priceWhitelist', key));
      logAction(currentUser, 'price_whitelist_remove', { passport: key });
      showNotification('Удалён из списка', 'success');
    } catch (e) { showNotification(e.message, 'error'); }
  };

  const handleAddTask = async (task) => {
    await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'tasks'), task); 
    showNotification("Task Added"); 
  };

  const handleCompleteTask = async (id) => { 
    const task = tasks.find(t => t.id === id);
    await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'tasks', id), { status: 'done' });
    // Если задача повторяющаяся — автоматически создаём следующую
    if (task && task.recurringType && task.recurringType !== 'none' && task.deadline) {
      const nextDeadline = new Date(task.deadline);
      if (task.recurringType === 'daily') nextDeadline.setDate(nextDeadline.getDate() + 1);
      else if (task.recurringType === 'weekly') nextDeadline.setDate(nextDeadline.getDate() + 7);
      const { id: _id, ...taskWithoutId } = task;
      await addDoc(collection(db, ...PUBLIC_DATA_PATH, 'tasks'), {
        ...taskWithoutId,
        status: 'pending',
        deadline: nextDeadline.toISOString().split('T')[0],
        createdAt: new Date().toISOString(),
      });
    }
  };

  const handleUpdateTask = async (id, updates) => { 
    await updateDoc(doc(db, ...PUBLIC_DATA_PATH, 'tasks', id), updates); 
    showNotification("Task Updated"); 
  };

  const handleDeleteTask = async (id) => { 
    await deleteDoc(doc(db, ...PUBLIC_DATA_PATH, 'tasks', id)); 
    showNotification("Task Deleted"); 
  };
if (isLoadingAuth) return (
    <div className="min-h-screen bg-slate-50 p-6"><ScreenSkeleton /></div>
);

if (versionBlocked) return (
    <OutdatedVersionScreen
        currentVersion={APP_VERSION}
        minVersion={remoteVersionInfo?.minVersion || MIN_REQUIRED_VERSION}
        latestVersion={remoteVersionInfo?.version}
        downloadUrl={remoteVersionInfo?.downloadUrl}
    />
);

// ── Dev preview: показываем ПОСЛЕ хуков ──────────────────────────────────
  if (isPreview) {
    return <LoginScreen users={[]} onLogin={() => {}} lang="ru" setLang={() => {}} themeId="auto" setThemeId={() => {}} />;
  }

if (!currentUser) return (
    <LoginScreen 
        users={activeUsersList} 
        onLogin={handleLogin} 
        onSeed={seedUsers}
        lang={lang} 
        setLang={setLang}
        themeId={loginThemeId}
        setThemeId={handleSetLoginTheme}
        hostelNames={Object.fromEntries(Object.entries(HOSTELS).map(([k,v]) => [k, v.name]))}
        checkHostelShift={checkHostelShift}
        hasUpdate={hasUpdate}
        updateDownloaded={updateDownloaded}
        updateProgress={updateProgress}
    />
);

if (hostelPickerPending) return (
    <HostelPickerScreen
        user={currentUser}
        onPick={handleHostelPick}
        onLogout={handleLogout}
        lang={lang}
        themeId={loginThemeId}
    />
);

if (activeShiftInMyHostel) {
    return (
        <ShiftBlockScreen 
            activeShift={activeShiftInMyHostel} 
            activeUser={activeUserForBlock} 
            currentUser={currentUser} 
            onLogout={handleLogout}
            onSwitchHostel={handleHostelPick}
            myOtherActiveShiftHostelId={myOtherActiveShiftHostelId}
            lang={lang}
        />
    );
}

const activeUserDoc = usersList.find(u => u.id === currentUser?.id) || currentUser;
const currentHostelInfo = HOSTELS[currentUser.role === 'admin' ? selectedHostelFilter : currentUser.hostelId] || HOSTELS['hostel1'];
const currentHostelKey = currentUser.role === 'admin' ? selectedHostelFilter : (currentUser.hostelId || 'hostel1');
const currentCheckInHour = hostelConfig?.[currentHostelKey]?.checkInHour ?? 14;
const currentCheckOutHour = hostelConfig?.[currentHostelKey]?.checkOutHour ?? 12;
// Заселение в шале (hostel3) — своё окно: дом целиком, до 6 человек, один счёт
const isChaletCheckIn = (() => {
  const r = checkInModal.room, b = checkInModal.client;
  if (r) return isChaletHostel(r.hostelId) || r.kind === 'chalet';
  if (b?.hostelId) return isChaletHostel(b.hostelId);
  return isChaletHostel(selectedHostelFilter !== 'all' ? selectedHostelFilter : currentUser?.hostelId);
})();
return (
    <div className="app-root w-full font-sans flex flex-col overflow-hidden text-slate-800 bg-[#f0f2f5]" style={{height:'100dvh', paddingTop:'env(safe-area-inset-top, 0px)' }}>

        {/* Баннер «нет доступа»: база отклонила чтение. Раньше это состояние
            приложение получало, но никак не показывало — кассир видел пустые
            экраны и не понимал причины. Офлайн-баннер при этом прячем: связь
            есть, дело в правах. */}
        {permissionError && (
          <div className="flex items-center justify-between gap-3 px-4 py-2 bg-rose-600 text-white text-sm z-50">
            <span className="flex items-center gap-2">
              <ShieldAlert size={15} className="shrink-0"/>
              <span><strong>Нет доступа к данным.</strong> База отклонила запрос — обычно аккаунт отключён или изменились права. Выйдите и войдите снова; если не помогло, сообщите администратору.</span>
            </span>
            <button onClick={handleLogout} className="ml-2 shrink-0 px-3 py-1 bg-white text-rose-700 rounded font-semibold text-xs hover:bg-rose-50">Выйти</button>
          </div>
        )}

        {/* Баннер офлайн */}
        {!isOnline && !permissionError && (
          <div className="flex items-center justify-between px-4 py-2 bg-amber-600 text-white text-sm z-50">
            <span className="flex items-center gap-2"><WifiOff size={15} className="shrink-0"/><span><strong>Нет подключения к интернету.</strong> Данные сохраняются локально и синхронизируются при восстановлении связи. Telegram-уведомления будут отправлены автоматически.</span></span>
          </div>
        )}

        {/* Записи не дошли до сервера: связь с базой залипла при живом интернете */}
        {isOnline && !permissionError && unsyncedCount > 0 && (
          <div className="flex items-center justify-between px-4 py-2 bg-amber-600 text-white text-sm z-50">
            <span className="flex items-center gap-2"><RefreshCw size={15} className="shrink-0"/><span><strong>Не отправлено на сервер: {unsyncedCount}.</strong> Записи сохранены в программе, но в отчётах их пока нет. Программа переподключается сама; если полоска не уходит — проверьте интернет.</span></span>
          </div>
        )}

        {/* Баннер обновления */}
        {updateDownloaded && (
          <div className="flex items-center justify-between px-4 py-2 bg-green-600 text-white text-sm z-50">
            <span className="flex items-center gap-2"><CheckCircle2 size={15} className="shrink-0"/><span>Обновление загружено. Перезапустить приложение для установки.</span></span>
            <button onClick={() => window.electronAPI?.installUpdate()} className="ml-4 px-3 py-1 bg-white text-green-700 rounded font-semibold text-xs hover:bg-green-50">Перезапустить</button>
          </div>
        )}
        {hasUpdate && !updateDownloaded && updateProgress !== null && (
          <div className="px-4 py-1.5 bg-blue-600 text-white text-xs z-50">
            <span className="inline-flex items-center gap-1.5"><Download size={13} className="shrink-0"/>Загрузка обновления... {updateProgress}%</span>
            <div className="mt-0.5 h-1 bg-blue-400 rounded overflow-hidden"><div className="h-full bg-white transition-all" style={{width: `${updateProgress}%`}} /></div>
          </div>
        )}

        <TopBar
            isOnline={isOnline}
            lang={lang}
            onOpenSearch={() => setIsSearchOpen(true)}
            selectedHostelFilter={selectedHostelFilter}
            hostels={HOSTELS}
            availableHostels={availableHostelsForUser}
            setSelectedHostelFilter={setSelectedHostelFilter}
            hasUpdate={hasUpdate}
            updateDownloaded={updateDownloaded}
            chaletMode={chaletMode}
        />

        <MobileNavigation
            hiddenItems={hiddenNavItems}
            currentUser={currentUser}
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            pendingTasksCount={pendingTasksCount}
            pendingBookingsCount={pendingBookingsCount}
            lang={lang}
            setLang={setLang}
            appTheme={appTheme}
            setAppTheme={setAppTheme}
            selectedHostelFilter={selectedHostelFilter}
            hostels={HOSTELS}
            availableHostels={availableHostelsForUser}
            setSelectedHostelFilter={setSelectedHostelFilter}
            onLogout={handleLogout}
            canPerformActions={canPerformActions}
            onOpenCheckIn={() => setCheckInModal({ open: true, room: null, bedId: null, date: null, bookingId: null })}
            chaletHouses={chaletHouses}
            onChaletCheckIn={(room) => handleBedClick(room, '1', null, false)}
            onOpenGroupCheckIn={() => setGroupCheckInModal(true)}
            onOpenRoomRental={() => setRoomRentalModal(true)}
            onOpenShiftClosing={() => setShiftModal(true)}
            onOpenExpense={() => setExpenseModal(true)}
            onOpenGroupReceipt={() => setGroupReceiptOpen(true)}
            anyModalOpen={
                checkInModal.open || guestDetailsModal.open || moveGuestModal.open ||
                expenseModal || shiftModal || addRoomModal || editRoomModal.open ||
                clientHistoryModal?.open || groupCheckInModal || roomRentalModal ||
                undoHistoryOpen
            }
            registrationsAlertCount={registrationsAlertCount}
        />

        <div className="fixed top-3 md:top-[78px] right-3 md:right-4 z-[60] flex flex-col items-end gap-2 pointer-events-none">
            {notifications.map(n => (
                <Notification key={n.id} message={n.message} type={n.type}
                    onClose={() => setNotifications(prev => prev.filter(x => x.id !== n.id))} />
            ))}
        </div>

        {/* Below top nav: sidebar + content */}
        <div className={`flex flex-1 overflow-hidden ${navPos === 'top' || navPos === 'bottom' ? '' : 'app-body-under'} ${
            navPos === 'right'  ? 'flex-row-reverse' :
            navPos === 'top'    ? 'flex-col' :
            navPos === 'bottom' ? 'flex-col-reverse' :
            'flex-row'
        }`}>

            <Navigation
                hiddenItems={hiddenNavItems}
                currentUser={currentUser}
                activeTab={activeTab}
                setActiveTab={setActiveTab}
                pendingTasksCount={pendingTasksCount}
                pendingBookingsCount={pendingBookingsCount}
                lang={lang}
                canPerformActions={canPerformActions}
                onOpenExpense={() => setExpenseModal(true)}
                onOpenCheckIn={() => setCheckInModal({ open: true, room: null, bedId: null, date: null, bookingId: null })}
                chaletHouses={chaletHouses}
                onChaletCheckIn={(room) => handleBedClick(room, '1', null, false)}
                onOpenShift={() => { if (currentUser?.role !== 'admin' && currentUser?.role !== 'super') setShiftModal(true); }}
                onOpenGroupCheckIn={() => setGroupCheckInModal(true)}
                onOpenRoomRental={() => setRoomRentalModal(true)}
                onOpenGroupReceipt={() => setGroupReceiptOpen(true)}
                onLogout={handleLogout}
                setLang={setLang}
                onOpenChangePassword={() => setIsChangePasswordModalOpen(true)}
                registrationsAlertCount={registrationsAlertCount}
                appTheme={appTheme}
                setAppTheme={setAppTheme}
                navPrefs={navPrefs}
                onNavPrefs={saveNavPrefs}
            />

            <main className="flex-1 flex flex-col overflow-hidden relative">
                <EmehmonPendingBanner
                    lang={lang}
                    guests={filteredGuests}
                    emehmonIgnore={emehmonIgnore}
                    onDepart={(g) => handleEmehmonDepart(g)}
                    onDone={(g) => handleEmehmonDone(g)}
                    checkingId={emehmonChecking}
                    departingIds={emehmonDepartingIds}
                    onOpen={(g) => setGuestDetailsModal({ open: true, guest: g })}
                />
                <div ref={contentScrollRef}
                    onScroll={(e) => setShowScrollTop(e.currentTarget.scrollTop > 400)}
                    className={`app-content-scroll flex-1 overflow-y-auto overflow-x-hidden ${
                    activeTab === 'rooms'
                        ? 'py-3 md:py-6 pt-2 pb-32 md:pb-6'
                        : 'p-3 md:p-6 pt-2 pb-32 md:pb-6'
                }`}>
                {viewTab === null && activeTab === 'calendar' && (
                    <CalendarSkeleton text={historyGate ? (TRANSLATIONS[lang]?.historyLoading || 'Загружаю историю') : undefined} />
                )}
                {viewTab === null && activeTab !== 'calendar' && (
                    <ScreenLoading text={historyGate
                        ? (TRANSLATIONS[lang]?.historyLoading || 'Загружаю историю')
                        : (TRANSLATIONS[lang]?.screenLoading || 'Загрузка…')} />
                )}
                <Suspense fallback={<ScreenLoading text={TRANSLATIONS[lang]?.screenLoading || 'Загрузка…'} />}>
                {viewTab !== null && needsHistoryTab && !historyReady && (
                    <div className="mb-3 flex items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-700">
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse" />
                        {TRANSLATIONS[lang]?.historyLoading || 'Загружаю историю — цифры за прошлые месяцы появятся через несколько секунд'}
                    </div>
                )}
                <KeepAliveTab active={viewTab === 'dashboard'}>
                {(currentUser.role === 'admin' || currentUser.role === 'super' || currentUser.permissions?.viewStats === true) && (
                    <DashboardView
                        rooms={filteredRooms}
                        guests={filteredGuests}
                        payments={filteredPayments}
                        expenses={filteredExpenses}
                        lang={lang}
                        currentHostelId={selectedHostelFilter}
                        users={usersList}
                        onBulkExtend={handleBulkExtend}
                        clients={clients}
                        onGuestClick={(client) => handleOpenClientHistory(client)}
                        registrations={filteredRegistrations}
                        onOpenGuest={(g) => setGuestDetailsModal({ open: true, guest: g })}
                        onMoveWorker={(g) => setMoveGuestModal({ open: true, guest: g })}
                        onMarkEmehmonOut={(id) => handleEmehmonFlag(id, { emehmonOut: true, emehmonOutAt: new Date().toISOString() })}
                        catalog={catalog}
                        onServeBreakfast={handleServeBreakfast}
                        historyFull={historyReady}
                        onLoadAllTime={loadDashAllTime}
                    />
                )}
                </KeepAliveTab>

                <KeepAliveTab active={viewTab === 'rooms'}>
                {chaletMode ? (
                    <ChaletBoardView
                        rooms={filteredRooms}
                        guests={filteredGuests}
                        currentUser={currentUser}
                        lang={lang}
                        onCheckIn={(room) => handleBedClick(room, '1', null, false)}
                        onOpenGuest={(g) => setGuestDetailsModal({ open: true, guest: g })}
                        onOpenBooking={(b) => handleAcceptBooking(b)}
                    />
                ) : (
                    <RoomsView
                        filteredRooms={filteredRooms}
                        guestsByRoom={guestsByRoom}
                        currentUser={currentUser}
                        onBedClick={(room, bedId, guest, isGhost) => handleBedClick(room, bedId, guest, isGhost)}
                        onAddExtraGuest={(room) => handleBedClick(room, 'extra', null, false)}
                        onEditRoom={(room) => setEditRoomModal({ open: true, room })}
                        onCloneRoom={(room) => handleCloneRoom(room)}
                        onDeleteRoom={(room) => handleDeleteRoom(room)}
                        onAddRoom={() => setAddRoomModal(true)}
                        onKppConfirm={handleKppConfirm}
                        onKppReset={handleKppReset}
                        onEndRental={handleEndRental}
                        onEditRental={handleEditRental}
                        onExtendRental={handleExtendRental}
                        onPayRental={(room) => setRentalPayModal(room)}
                        onOpenGroupReceipt={() => setGroupReceiptOpen(true)}
                        lang={lang}
                        cadastreRegs={filteredCadastreRegs}
                        contractGroups={manualStayGroups}
                        payments={filteredPayments}
                        allGuests={filteredGuests}
                        catalog={catalog}
                        onServeBreakfast={handleServeBreakfast}
                        onOpenGuest={(g) => setGuestDetailsModal({ open: true, guest: g })}
                    />
                )}
                </KeepAliveTab>
                
                {viewTab === 'calendar' && (
                    <div className="h-full flex flex-col bg-white rounded-2xl border border-slate-300 shadow-sm overflow-hidden">
                        <CalendarView
                            onNeedHistory={askTabHistory}
                            rooms={filteredRooms}
                            guests={filteredGuests}
                            clients={clients}
                            payments={filteredPayments}
                            onSlotClick={(room, bedId, guest, dateISO) => { 
                                if (guest) setGuestDetailsModal({ open: true, guest }); 
                                else { 
                                    if(!canPerformActions) {
                                        showNotification("Режим просмотра", 'error');
                                    } else if(currentUser.role === 'admin' || currentUser.role === 'super') {
                                        showNotification('Администратор не может выполнять заселение', 'error');
                                    } else {
                                        setCheckInModal({ open: true, room, bedId, date: dateISO, bookingId: null });
                                    }
                                } 
                            }} 
                            lang={lang} 
                            currentUser={currentUser} 
                            onDeleteGuest={handleDeleteGuest}
                            onRescheduleGuest={handleRescheduleGuest}
                            onRentalClick={(room) => setRentalEditModal({ room, initialTab: 'info' })}
                            onPayRental={(room) => setRentalPayModal(room)}
                        />
                    </div>
                )}
                
                {viewTab === 'bookings' && currentUser.permissions?.viewBookings !== false && (
                    <BookingsView
                        bookings={websiteBookings}
                        onAccept={handleAcceptBooking}
                        onReject={handleRejectBooking}
                        currentUser={currentUser}
                        lang={lang}
                        rooms={rooms}
                    />
                )}

                {viewTab === 'shop' && currentUser.permissions?.viewShop !== false && (
                    <ShopView
                        catalog={catalog}
                        sales={sales}
                        stockMoves={stockMoves}
                        users={usersList}
                        currentUser={currentUser}
                        hostels={HOSTEL_OPTIONS}
                        selectedHostelFilter={cashierHostelId || selectedHostelFilter}
                        lang={lang}
                        onNewSale={() => setSaleModal({ open: true, guest: null })}
                        onCancelSale={handleCancelSale}
                        onSaveItem={handleSaveItem}
                        onStockIn={handleStockIn}
                        shifts={shifts}
                        onStockAdjust={handleStockAdjust}
                    />
                )}

                {viewTab === 'reports' && (
                    (currentUser.role === 'admin' || currentUser.role === 'super')
                        ? currentUser.permissions?.viewReports !== false
                        : currentUser.permissions?.viewReports === true
                ) && (
                    <ReportsView
                        payments={filteredPayments}
                        expenses={filteredExpenses}
                        users={filteredUsersForReports}
                        guests={filteredGuests}
                        currentUser={currentUser}
                        onDeletePayment={handleDeletePayment}
                        onSuperSavePayment={currentUser.role === 'super' ? handleSuperSavePayment : null}
                        onCashToTerminal={handleCashToTerminal}
                        selectedHostelFilter={selectedHostelFilter}
                        hostels={HOSTELS}
                        lang={lang}
                        rooms={filteredRooms}
                        contractGroups={visibleContractGroups}
                    />
                )}
                
                {viewTab === 'debts' && currentUser.permissions?.viewDebts !== false && (
    <DebtsView 
        guests={filteredGuests} 
        users={usersList} 
        lang={lang} 
        onPayDebt={handlePayDebt} 
        currentUser={currentUser} 
        onAdminAdjustDebt={handleAdminAdjustDebt} 
        clients={clients} 
        onCreateDebt={handleCreateDebt}
        onOpenGuest={(guest) => setGuestDetailsModal({ open: true, guest })}
        rooms={filteredRooms}
        onPayRentalDebt={handlePayRentalDebt}
    />
)}

                
                {viewTab === 'tasks' && (
                    <TaskManager 
                        tasks={filteredTasks} 
                        users={usersList} 
                        currentUser={currentUser} 
                        onAddTask={handleAddTask} 
                        onCompleteTask={handleCompleteTask} 
                        onUpdateTask={handleUpdateTask} 
                        onDeleteTask={handleDeleteTask} 
                        lang={lang} 
                        selectedHostelFilter={selectedHostelFilter} 
                    />
                )}

                {viewTab === 'shifts' && (
                    <ShiftsView 
                        shifts={shifts} 
                        users={filteredUsersForReports}
                        allUsers={usersList}
                        currentUser={currentUser} 
                        onStartShift={handleStartShift} 
                        onEndShift={handleEndShift}
                        lang={lang}
                        hostelId={currentUser.role === 'super' ? 'all' : selectedHostelFilter} 
                        onAdminAddShift={handleAdminAddShift}
                        onAdminUpdateShift={handleAdminUpdateShift}
                        onAdminDeleteShift={handleAdminDeleteShift}
                        onAdminSplitShift={handleAdminSplitShift}
                        onAdminUnsplitShift={handleAdminUnsplitShift}
                        payments={filteredPayments}
                        expenses={filteredExpenses}
                        onPaySalary={(d) => handleAddExpense({ category: 'Зарплата', amount: d.amount, targetStaffId: d.staffId, comment: d.comment })}
                        onOpenTimeline={(currentUser.role === 'admin' || currentUser.role === 'super') ? (s) => {
                            setTimelinePreset({ staffKey: String(s.staffId || '') });
                            setActiveTab('timeline');
                        } : null}
                    />
                )}

                {viewTab === 'timeline' && (currentUser.role === 'super' || currentUser.role === 'admin') && (
                    <CashierTimelineView
                        auditLog={auditLog}
                        payments={filteredPayments}
                        expenses={filteredExpenses}
                        shifts={filteredShifts}
                        users={usersList}
                        guests={guests}
                        currentUser={currentUser}
                        lang={lang}
                        preset={timelinePreset}
                        onOpenGuest={(g) => setGuestDetailsModal({ open: true, guest: g })}
                    />
                )}

                {viewTab === 'clients' && currentUser.permissions?.viewClients !== false && (
                    <ClientsView 
                        clients={clients} 
                        onUpdateClient={handleUpdateClient}
                        onAddClient={handleAddClient}
                        onImportClients={handleImportClients} 
                        onOpenDuplicates={() => setActiveTab('clientdupes')}
                        onBulkDelete={handleBulkDeleteClients} 
                        onNormalizeCountries={handleNormalizeCountries}
                        onSyncFromGuests={() => handleSyncClientsFromGuests(currentUser.role === 'super' ? guests : filteredGuests)}
                        lang={lang} 
                        currentUser={currentUser} 
                        onOpenClientHistory={handleOpenClientHistory}
                        activePassports={activePassports}
                        onAdjustBalance={handleAdjustBalance}
                    />
                )}

                {viewTab === 'registrations' && (
                    <RegistrationsView
                        onNeedHistory={askTabHistory}
                        registrations={emehmonRegistrations}
                        guests={emehmonGuests}
                        cadastreRegs={emehmonCadastreRegs}
                        emehmonIgnore={emehmonIgnore}
                        emehmonList={emehmonList}
                        emehmonSnapshot={emehmonSnapshot}
                        emehmonDepartingIds={emehmonDepartingIds}
                        emehmonHostelId={emehmonHostelId}
                        currentUser={currentUser}
                        lang={lang}
                        users={usersList}
                        onOpenRegister={() => setRegistrationModal(true)}
                        onRemove={handleRemoveFromEmehmon}
                        onExtend={handleExtendRegistration}
                        onDelete={handleDeleteRegistration}
                        onSyncEmehmon={() => runEmehmonSync(true, emehmonHostelId)}
                        emehmonSyncing={emehmonSyncing}
                        canAct={canPerformActions}
                        onRecalcAmounts={() => runEmehmonRecalc(true, emehmonHostelId)}
                        onEmehmonLogin={() => {
                            // Открываем портал в сессии ИМЕННО этого филиала — main.js
                            // пересоздаёт окно, если партиция принадлежит другому хостелу
                            if (!window.electronAPI?.openEmehmon) {
                                showNotification('Вход в e-mehmon доступен только в десктоп-приложении', 'info');
                                return;
                            }
                            openEmehmonLogin(emehmonHostelId);
                            showNotification('Открываю e-mehmon — войдите и нажмите «Обновить»', 'info');
                        }}
                        onRegisterEmehmon={(g) => { openEmehmonArrival(g); showNotification('Открываю e-mehmon — нажмите «Заполнить из Hostella»', 'info'); }}
                        onDepartEmehmon={handleEmehmonDepart}
                        onOpenGuest={(g) => setGuestDetailsModal({ open: true, guest: g })}
                    />
                )}

                {viewTab === 'cadastre' && (
                    <CadastreView
                        cadastreRegs={currentUser.role === 'admin' || currentUser.role === 'super' ? (cadastreRegs || []) : filteredCadastreRegs}
                        cadastres={currentUser.role === 'admin' || currentUser.role === 'super' ? (cadastres || []) : filteredCadastres}
                        clients={clients}
                        guests={guests}
                        rooms={rooms}
                        currentUser={currentUser}
                        selectedHostelFilter={selectedHostelFilter}
                        onExtendReg={canPerformActions ? handleExtendCadastreRegNow : null}
                        onPay={canPerformActions && kadastrPortalAvailable() ? (reg) => handleKadastrPay(reg, 'default') : null}
                        onAddCadastre={handleAddCadastre}
                        onUpdateCadastre={handleUpdateCadastre}
                        onDeleteCadastre={handleDeleteCadastre}
                        lang={lang}
                    />
                )}
                
                {viewTab === 'staff' && currentUser.role === 'admin' && (
                    <StaffView
                        users={usersList}
                        onAdd={handleAddUser}
                        onDelete={handleDeleteUser}
                        onUpdate={handleUpdateUser}
                        currentUser={currentUser}
                        lang={lang}
                    />
                )}

                {viewTab === 'pricePerms' && (currentUser.role === 'admin' || currentUser.role === 'super') && (
                    <PricePermissionsView
                        whitelist={priceWhitelist}
                        clients={clients}
                        guests={guests}
                        onGrant={handleGrantPriceReduction}
                        onRevoke={handleRevokePriceReduction}
                        lang={lang}
                    />
                )}
                
                {viewTab === 'expenses' && (
                    (currentUser.role === 'admin' || currentUser.role === 'super')
                        ? currentUser.permissions?.viewExpenses !== false
                        : currentUser.permissions?.viewExpenses === true
                ) && (
                    <ExpensesView
                        lang={lang}
                        filteredExpenses={filteredExpenses}
                        expenseCatFilter={expenseCatFilter}
                        setExpenseCatFilter={setExpenseCatFilter}
                        expSearch={expSearch}
                        setExpSearch={setExpSearch}
                        usersList={usersList}
                        onAddExpense={(cat) => { setExpenseModalCategory(cat || ''); setExpenseModal(true); }}
                        onEditExpenseCategory={handleEditExpenseCategory}
                        onDeleteExpense={(id, rec) => handleDeletePayment(id, 'expense', rec)}
                        recurringExpenses={visibleRecurringExpenses}
                        themeKey={appTheme}
                        currentUser={currentUser}
                        onAddRecurring={addRecurring}
                        onUpdateRecurring={updateRecurring}
                        onDeleteRecurring={deleteRecurring}
                        onToggleActive={toggleRecurringActive}
                        onFireNow={fireRecurringNow}
                        onAddAdvance={handleAddAdvance}
                        onAddRecurringAdvance={handleAddRecurringAdvance}
                        recurringAdvances={recurringAdvances}
                        onUpdateExpense={handleUpdateExpense}
                        onAddExpensesBulk={handleAddExpensesBulk}
                        notify={showNotification}
                        selectedHostelFilter={selectedHostelFilter}
                    />
                )}

                {viewTab === 'telegram' && (currentUser.role === 'admin' || currentUser.role === 'super') && (
                    <TelegramSettingsView
                        settings={tgSettings}
                        onSaveSettings={handleSaveTgSettings}
                        onTestMessage={handleTestTgMessage}
                        currentUser={currentUser}
                        lang={lang}
                    />
                )}

                {viewTab === 'promos' && (currentUser.role === 'admin' || currentUser.role === 'super') && (
                    <PromoCodesView
                        promos={promos}
                        onSave={handleSavePromo}
                        onDelete={handleDeletePromo}
                        currentUser={currentUser}
                        lang={lang}
                    />
                )}

                {viewTab === 'auditlog' && (currentUser.role === 'super' || currentUser.role === 'admin') && (
                    <AuditLogView auditLog={auditLog} currentUser={currentUser} lang={lang}
                        onEditEntry={currentUser.role === 'super' ? async (entry, patch) => {
                            try { await updateDoc(doc(db, ...PUBLIC_DATA_PATH, entry._col || 'auditLog', entry.id), patch); showNotification((TRANSLATIONS[lang]?.alEntrySaved || ''), 'success'); return true; }
                            catch (e) { showNotification((TRANSLATIONS[lang]?.alEntryFailed || '') + e.message, 'error'); return false; }
                        } : null}
                        onDeleteEntry={currentUser.role === 'super' ? async (entry) => {
                            try { await deleteDoc(doc(db, ...PUBLIC_DATA_PATH, entry._col || 'auditLog', entry.id)); showNotification((TRANSLATIONS[lang]?.alEntryDeleted || ''), 'success'); return true; }
                            catch (e) { showNotification((TRANSLATIONS[lang]?.alEntryFailed || '') + e.message, 'error'); return false; }
                        } : null} />
                )}

                {viewTab === 'sessions' && currentUser.role === 'super' && (
                    <SessionsView sessions={sessions} users={usersList} lang={lang} />
                )}

                {viewTab === 'errors' && currentUser.role === 'super' && (
                    <ErrorsView currentUser={currentUser} showNotification={showNotification} />
                )}

                {viewTab === 'versions' && (currentUser.role === 'admin' || currentUser.role === 'super') && (
                    <ClientVersionsView clientVersions={clientVersions} lang={lang} />
                )}

                {viewTab === 'clientdupes' && (currentUser.role === 'admin' || currentUser.role === 'super') && (
                    <ClientDuplicatesView
                        clients={clients}
                        onMerge={handleMergeClients}
                        currentUser={currentUser}
                        lang={lang}
                    />
                )}

                {viewTab === 'chaletguests' && chaletMode && (
                    <ChaletGuestsView guests={filteredGuests} lang={lang} notify={showNotification}
                        onOpenGuest={(g) => setGuestDetailsModal({ open: true, guest: g })} />
                )}
                {viewTab === 'guesthistory' && (currentUser.role === 'admin' || currentUser.role === 'super') && (
                    <GuestHistoryView
                        guests={guests}
                        payments={payments}
                        shifts={shifts}
                        users={usersList}
                        currentUser={currentUser}
                        auditLog={auditLog}
                        lang={lang}
                    />
                )}

                {viewTab === 'manualstay' && (
                    <ManualStayView
                        guests={guests}
                        groups={manualStayGroups}
                        onNeedHistory={askTabHistory}
                        focusContractId={focusContractId}
                        onFocusDone={() => setFocusContractId(null)}
                        onCheckOutWorkers={handleCheckOutWorkers}
                        onOpenGuest={(g) => setGuestDetailsModal({ open: true, guest: g })}
                        rooms={filteredRooms}
                        currentUser={currentUser}
                        payments={filteredPayments}
                        hostelFilter={selectedHostelFilter}
                        lang={lang}
                    />
                )}

                {viewTab === 'analytics' && (currentUser.role === 'admin' || currentUser.role === 'super') && (
                    <AnalyticsView
                        payments={filteredPayments}
                        expenses={filteredExpenses}
                        guests={filteredGuests}
                        rooms={filteredRooms}
                        users={usersList}
                        currentUser={currentUser}
                        lang={lang}
                        themeKey={appTheme}
                    />
                )}

                {viewTab === 'hostelconfig' && (currentUser.role === 'admin' || currentUser.role === 'super') && (
                    <HostelSettingsView
                        currentUser={currentUser}
                        guests={guests}
                        lang={lang}
                        notify={showNotification}
                        onOpenTemplateEditor={() => setTemplateEditorModal(true)}
                        catalog={catalog}
                        onApplyNewPrices={handleApplyNewPrices}
                        chaletMode={chaletMode}
                    />
                )}

                {viewTab === 'referrals' && (
                    <div className="-m-3 md:-m-6 -mt-2 min-h-full">
                        <ReferralView
                            clients={clients}
                            guests={guests}
                            hostelId={selectedHostelFilter}
                            showNotification={showNotification}
                            currentUser={currentUser}
                            lang={lang}
                        />
                    </div>
                )}
                </Suspense>
            </div>

            {/* Кнопка «Наверх» — появляется при прокрутке вниз */}
            {showScrollTop && (
                <button
                    onClick={() => contentScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
                    title="Наверх"
                    className="fixed z-40 right-4 w-11 h-11 rounded-full flex items-center justify-center shadow-lg active:scale-95 transition-transform"
                    style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 96px)', background: 'var(--nav-bg)', color: '#fff', border: '1px solid rgba(255,255,255,0.18)' }}
                >
                    <ArrowUp size={20} />
                </button>
            )}
        </main>
        </div>{/* end flex flex-1 overflow-hidden (sidebar+content) */}

        {/* Модальные окна */}
        {registrationModal && (
            <GuestRegistrationModal
                onClose={() => setRegistrationModal(false)}
                onSubmit={handleRegistrationSubmit}
                lang={lang}
                currentUser={currentUser}
                notify={showNotification}
            />
        )}

        {groupCheckInModal && (
            <DraftScope kind="group" ctx={{ hostel: selectedHostelFilter }}>
            <GroupCheckInModal
                allRooms={filteredRooms}
                guests={guests}
                onClose={() => setGroupCheckInModal(false)}
                onSubmitOne={handleCheckInSubmit}
                notify={showNotification}
                lang={lang}
                currentUser={currentUser}
                checkInHour={currentCheckInHour}
                checkOutHour={currentCheckOutHour}
            />
            </DraftScope>
        )}

        {roomRentalModal && (
            <RoomRentalModal
                allRooms={filteredRooms}
                guests={guests}
                onClose={() => setRoomRentalModal(false)}
                onRent={handleRentRoom}
                notify={showNotification}
                lang={lang}
                currentUser={currentUser}
            />
        )}

        {rentalEditModal && (
            <RoomRentalModal
                allRooms={filteredRooms}
                guests={guests}
                mode="edit"
                initialRoom={rentalEditModal.room}
                initialTab={rentalEditModal.initialTab}
                onClose={() => setRentalEditModal(null)}
                onUpdate={handleUpdateRental}
                notify={showNotification}
                lang={lang}
                currentUser={currentUser}
            />
        )}

        {rentalExtendModal && (
            <RentalExtendModal
                room={rentalExtendModal}
                onClose={() => setRentalExtendModal(null)}
                onExtend={handleConfirmExtendRental}
                onEndRental={handleEndRental}
                notify={showNotification}
                currentUser={currentUser}
                guests={guests}
                lang={lang}
            />
        )}

        {rentalPayModal && (
            <RentalPayModal
                room={rentalPayModal}
                onClose={() => setRentalPayModal(null)}
                onSubmit={handlePayRentalDebt}
                lang={lang}
            />
        )}

        {templateEditorModal && (
            <TemplateEditorModal
                onClose={() => setTemplateEditorModal(false)}
                notify={showNotification}
                lang={lang}
            />
        )}

        {showOnboarding && (
            <OnboardingTour
                onComplete={() => setShowOnboarding(false)}
                lang={lang}
            />
        )}

        {/* Большое напоминание о необработанных бронях (закрыть только вручную) */}
        {bookingAlertOpen && !checkInModal.open && (
            <BookingAlertModal
                bookings={websiteBookings}
                onAccept={(b) => { closeBookingAlert(); handleAcceptBooking(b); }}
                onClose={closeBookingAlert}
                lang={lang}
            />
        )}

        {/* Госбаза не нашла иностранца — исправить данные и проверить снова */}
        {kadOtp && (
          <KadastrOtpModal t={(k) => TRANSLATIONS[lang]?.[k] || TRANSLATIONS.ru[k] || k} otp={kadOtp} onClose={() => setKadOtp(null)}
            onPaid={() => { const u = kadOtp?.payUrl; const reg = u && (cadastreRegs || []).find(x => x?.portal?.payUrl === u); if (reg) kadPaidFnRef.current(reg).catch(() => {}); }} />
        )}
        {kppFixPrompt && !checkInModal.open && (
            <KppFixDataModal
                guest={kppFixPrompt.guest}
                notFoundText={kppFixPrompt.notFoundText}
                lang={lang}
                onSave={(id, updates) => handleGuestUpdate(id, updates)}
                onRetry={(g) => { setKppFixPrompt(null); handleForeignArrival(g); }}
                onLater={() => setKppFixPrompt(null)}
                onSkip={(g) => { handleEmehmonFlag(g.id, { emehmonSkip: true, emehmonSkipAt: new Date().toISOString() }); setKppFixPrompt(null); }}
            />
        )}

        {/* Ситуация: иностранец за пределами окна, разрыв после другого отеля */}
        {kppSituation && !checkInModal.open && (
            <KppSituationModal
                guest={kppSituation.guest}
                assessment={kppSituation.assessment}
                stays={kppSituation.stays || []}
                lang={lang}
                onDecide={(d) => { localStorage.setItem(`hostella_kpp_situation_ts_${kppSituation.guest.id}`, String(Date.now())); handleSituationDecision(kppSituation.guest, d); }}
                onOpenGuest={() => { const g = guests.find(x => x.id === kppSituation.guest.id) || kppSituation.guest; setKppSituation(null); setGuestDetailsModal({ open: true, guest: g }); }}
            />
        )}

        {/* Шале (hostel3): дом целиком, до 6 человек с паспортами, один счёт */}
        {checkInModal.open && isChaletCheckIn && (
            <DraftScope kind="chalet" ctx={{ roomId: checkInModal.room?.id || '', bookingId: checkInModal.bookingId || '' }}>
            <ChaletCheckInModal
                room={checkInModal.room}
                rooms={rooms.filter(r => isChaletHostel(r.hostelId))}
                guests={guests}
                booking={checkInModal.bookingId ? checkInModal.client : null}
                hostelConfig={hostelConfig}
                onClose={() => setCheckInModal({open: false, room: null, bedId: null, date: null, client: null})}
                onSubmit={handleChaletCheckIn}
                onConfirm={handleChaletConfirmBooking}
                onMove={handleChaletMoveBooking}
                onReject={(b) => { handleRejectBooking(b); setCheckInModal({open: false, room: null, bedId: null, date: null, client: null}); }}
                notify={showNotification}
                lang={lang}
                checkInHour={hostelConfig?.hostel3?.checkInHour ?? 15}
                checkOutHour={hostelConfig?.hostel3?.checkOutHour ?? 12}
            />
            </DraftScope>
        )}
        {checkInModal.open && !isChaletCheckIn && (
            <DraftScope kind="checkin" ctx={{ roomId: checkInModal.room?.id || '', bedId: String(checkInModal.bedId || ''), bookingId: checkInModal.bookingId || '' }}>
            <CheckInModal
                initialRoom={checkInModal.room}
                preSelectedBedId={checkInModal.bedId}
                initialDate={checkInModal.date}
                initialClient={checkInModal.client}
                isFromBooking={!!checkInModal.bookingId}
                allRooms={filteredRooms}
                guests={guests}
                clients={guests}
                clientsDb={clients}
                onClose={() => setCheckInModal({open: false, room: null, bedId: null, date: null, client: null})}
                onSubmit={handleCheckInSubmit}
                contractGroups={manualStayGroups}
                onCheckinPriceRequest={handleCheckinPriceRequest}
                priceWhitelist={priceWhitelist}
                notify={showNotification}
                lang={lang}
                currentUser={currentUser}
                checkInHour={currentCheckInHour}
                checkOutHour={currentCheckOutHour}
            />
            </DraftScope>
        )}
        
        {guestDetailsModal.open && (() => {
            // Берём живые данные гостя из Firebase-массива (kppRegistered обновляется сразу)
            const liveGuest = guests.find(g => g.id === guestDetailsModal.guest?.id) || guestDetailsModal.guest;
            // Шале — своё окно гостя; «Полная карточка» открывает обычное (classic).
            if (isChaletHostel(liveGuest?.hostelId) && !guestDetailsModal.classic) return (
            <ChaletGuestModal
                guest={liveGuest}
                guests={filteredGuests}
                rooms={rooms}
                payments={filteredPayments}
                hostelConfig={hostelConfig}
                currentUser={currentUser}
                lang={lang}
                initialView={guestDetailsModal.initialView}
                checkOutHour={hostelConfig?.hostel3?.checkOutHour ?? 12}
                onClose={() => setGuestDetailsModal({ open: false, guest: null })}
                onPayment={handlePayment}
                onExtend={handleExtendGuest}
                onCheckOut={handleCheckOut}
                onUpdate={handleGuestUpdate}
                onOpenSale={(g) => setSaleModal({ open: true, guest: g })}
                onOpenClassic={(g) => setGuestDetailsModal({ open: true, guest: g, classic: true })}
                notify={showNotification}
            />
            );
            return (
            <GuestDetailsModal 
                guest={liveGuest} 
                room={filteredRooms.find(r => r.id === guestDetailsModal.guest.roomId)} 
                onOpenContract={(g) => { setGuestDetailsModal({ open: false, guest: null }); setFocusContractId(g.contractGroupId || null); setActiveTab('manualstay'); }}
                currentUser={currentUser}
                clients={clients}
                guests={filteredGuests}
                initialView={guestDetailsModal.initialView || 'dashboard'}
                onClose={() => setGuestDetailsModal({open: false, guest: null})} 
                onUpdate={handleGuestUpdate} 
                onPayment={handlePayment} 
                onSuperPayment={handleSuperPayment}
                onCheckOut={handleCheckOut}
                onEmehmonDepart={handleEmehmonDepart}
                onFetchSheet={handleFetchSheet}
                emehmonDepartingIds={emehmonDepartingIds}
                onSplit={handleSplitGuest}
                onOpenMove={() => setMoveGuestModal({ open: true, guest: guestDetailsModal.guest })} 
                onDelete={handleDeleteGuest} 
                notify={showNotification} 
                onReduceDays={handleAdminReduceDays} 
                onActivateBooking={handleActivateBooking} 
                onReduceDaysNoRefund={handleAdminReduceDaysNoRefund} 
                hostelInfo={currentHostelInfo} 
                lang={lang}
                onExtend={handleExtendGuest}
                onTrimDays={handleTrimDays}
                isOnline={isOnline}
                onTopUpBalance={handleTopUpBalance}
                cadastreRegs={cadastreRegs || []}
                onKppConfirm={handleKppConfirm}
                onKppReset={handleKppReset}
                onKppRecheck={handleKppRecheck}
                sales={sales}
                onOpenSale={(g) => setSaleModal({ open: true, guest: g })}
                onCancelSale={handleCancelSale}
                onRegisterAuto={handleRegisterAuto}
                onMoveToCadastre={canPerformActions ? handleMoveToCadastre : null}
                onKadastrPay={canPerformActions && kadastrPortalAvailable() ? handleKadastrPay : null}
                onPriceRequest={handleRequestPriceReduction}
                onUpgradeTariff={handleUpgradeToStandardTariff}
                onSwitchPlan={handleSwitchPlan}
                priceWhitelist={priceWhitelist}
                onOpenHistory={() => {
                    const g = guestDetailsModal.guest;
                    const norm = s => (s || '').replace(/\s/g, '').toUpperCase();
                    const clientRecord = clients.find(c =>
                        (c.passport && g.passport && norm(c.passport) === norm(g.passport)) ||
                        (g.fullName && norm(c.fullName) === norm(g.fullName))
                    );
                    if (clientRecord) {
                        setGuestDetailsModal({ open: false, guest: null });
                        setClientHistoryModal({ open: true, client: clientRecord });
                    } else {
                        showNotification('Карточка клиента не найдена. Сначала синхронизируйте клиентов.', 'warning');
                    }
                }}
            />
            );
        })()}
        
        {moveGuestModal.open && (
            <MoveGuestModal 
                guest={moveGuestModal.guest} 
                allRooms={filteredRooms} 
                guests={filteredGuests} 
                onClose={() => setMoveGuestModal({open: false, guest: null})} 
                onMove={handleMoveGuest} 
                notify={showNotification} 
                lang={lang} 
            />
        )}
        
        {expenseModal && (canPerformActions || currentUser?.login === 'fazliddin') && (
            <DraftScope key={expenseModalCategory} kind="expense" ctx={{ category: expenseModalCategory, hostel: selectedHostelFilter }}>
            <ExpenseModal
                onClose={() => { setExpenseModal(false); setExpenseModalCategory(''); }}
                onSubmit={handleAddExpense}
                lang={lang}
                currentUser={currentUser}
                initialCategory={expenseModalCategory}
                usersList={activeUsersList}
                selectedHostelFilter={selectedHostelFilter}
            />
            </DraftScope>
        )}
        
        {addRoomModal && (
            <RoomFormModal 
                title="Add Room" 
                onClose={() => setAddRoomModal(false)} 
                onSubmit={handleCreateRoom} 
                lang={lang} 
            />
        )}
        
        {editRoomModal.open && (
            <RoomFormModal 
                title="Edit Room" 
                initialData={editRoomModal.room} 
                onClose={() => setEditRoomModal({open: false, room: null})} 
                onSubmit={handleEditRoom} 
                lang={lang} 
            />
        )}
        
        {shiftModal && currentUser?.role !== 'admin' && currentUser?.role !== 'super' && (
            <ShiftClosingModal 
                user={activeUserDoc} 
                payments={payments} 
                expenses={filteredExpenses} 
                guests={guests}
                onClose={() => setShiftModal(false)}
                onEndShift={handleEndShift}
                onLogout={handleLogout}
                notify={showNotification}
                lang={lang}
                sendTelegramMessage={sendTelegramMessage}
                myShift={myActiveShift}
                cashiersForTransfer={cashiersForTransfer}
                onTransferShift={handleTransferShift}
                opening={myActiveShift?.opening || myActiveShift?.openingCash || null}
                openingFrom={myActiveShift?.openingFrom || null}
            />
        )}
        
        {isChangePasswordModalOpen && (
            <ChangePasswordModal 
                currentUser={currentUser}
                users={usersList}
                onClose={() => setIsChangePasswordModalOpen(false)}
                onChangePassword={handleChangePassword}
                lang={lang}
            />
        )}
        
        {/* --- МОДАЛКА ИСТОРИИ КЛИЕНТА (Оставляем как было) --- */}
            {clientHistoryModal.open && (() => {
                const norm = s => (s || '').replace(/\s/g, '').toUpperCase();
                const orig = clientHistoryModal.client;
                // Каноническая запись клиента (база): по id → по паспорту → по имени.
                // Нужна, чтобы при правке через карточку обновлялась ОСНОВА, а не создавался дубликат.
                const resolvedClient =
                    clients.find(c => orig?.id && c.id === orig.id) ||
                    (orig?.passport ? clients.find(c => c.passport && norm(c.passport) === norm(orig.passport)) : null) ||
                    (orig?.fullName ? clients.find(c => norm(c.fullName) === norm(orig.fullName)) : null) ||
                    orig;
                return (
                <ClientHistoryModal
                    client={resolvedClient}
                    guests={guests}
                    users={usersList}
                    rooms={rooms}
                    currentUser={currentUser}
                    onClose={() => setClientHistoryModal({open: false, client: null})}
                    onRepeatStay={handleRepeatStay}
                    onCheckOut={handleCheckOut}
                    onActivateBooking={handleActivateBooking}
                    onDeleteGuest={handleDeleteGuest}
                    onTopUpBalance={handleTopUpBalance}
                    onAdjustBalance={handleAdjustBalance}
                    onEditClient={(form) => {
                        const { id: _omit, ...data } = form || {};
                        const found =
                            clients.find(c => resolvedClient?.id && c.id === resolvedClient.id) ||
                            (data.passport ? clients.find(c => c.passport && norm(c.passport) === norm(data.passport)) : null) ||
                            (data.fullName ? clients.find(c => norm(c.fullName) === norm(data.fullName)) : null);
                        if (found) handleUpdateClient(found.id, data);
                        else handleAddClient(data);
                    }}
                    lang={lang}
                />
                );
            })()}

            {/* e-mehmon: напоминание вывести при выселении */}
            {emehmonReminder && (
                <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
                    <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden">
                        <div className="h-1.5 bg-amber-400 w-full" />
                        <div className="p-6 space-y-4">
                            <div className="flex items-start gap-3">
                                <div className="w-11 h-11 rounded-full bg-amber-100 flex items-center justify-center shrink-0 text-xl">🛫</div>
                                <div>
                                    <h3 className="font-black text-slate-800 text-base">Не забудьте вывести из e-mehmon</h3>
                                    <p className="text-sm text-slate-500 mt-1"><b>{emehmonReminder.fullName}</b> выселен{emehmonReminder.roomNumber ? ` (ком. ${emehmonReminder.roomNumber})` : ''}. Оформите убытие в e-mehmon, затем отметьте.</p>
                                </div>
                            </div>
                            <div className="flex flex-col gap-2">
                                {window.electronAPI?.openEmehmon && (
                                    <button onClick={() => handleEmehmonDepart(emehmonReminder)}
                                        className="w-full py-2.5 rounded-xl bg-rose-500 text-white font-bold text-sm hover:bg-rose-600">✈️ Вывести в e-mehmon</button>
                                )}
                                <button onClick={() => handleEmehmonDone(emehmonReminder)} disabled={emehmonChecking === emehmonReminder.id}
                                    className="w-full py-2.5 rounded-xl bg-emerald-500 text-white font-bold text-sm hover:bg-emerald-600 disabled:opacity-50">{emehmonChecking === emehmonReminder.id ? 'Проверка в e-mehmon…' : '✓ Уже выведен'}</button>
                                <button onClick={() => setEmehmonReminder(null)}
                                    className="w-full py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold text-sm hover:bg-slate-50">Позже (останется в списке)</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {emehmonArrivalPrompt && (
                <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
                    <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden">
                        <div className="h-1.5 bg-indigo-500 w-full" />
                        <div className="p-6 space-y-4">
                            <div className="flex items-start gap-3">
                                <div className="w-11 h-11 rounded-full bg-indigo-100 flex items-center justify-center shrink-0 text-xl">🌐</div>
                                <div>
                                    <h3 className="font-black text-slate-800 text-base">Оформить регистрацию в e-mehmon?</h3>
                                    <p className="text-sm text-slate-500 mt-1"><b>{emehmonArrivalPrompt.fullName}</b>{emehmonArrivalPrompt.roomNumber ? ` · ком. ${emehmonArrivalPrompt.roomNumber}` : ''}{emehmonArrivalPrompt.country ? ` · ${emehmonArrivalPrompt.country}` : ''}</p>
                                </div>
                            </div>
                            <div className="flex flex-col gap-2">
                                <button onClick={() => { openEmehmonArrival(emehmonArrivalPrompt); showNotification('Открываю e-mehmon — нажмите «Заполнить из Hostella»', 'info'); setEmehmonArrivalPrompt(null); }}
                                    className="w-full py-2.5 rounded-xl bg-indigo-600 text-white font-bold text-sm hover:bg-indigo-700">🌐 Оформить сейчас</button>
                                <button onClick={() => { handleEmehmonFlag(emehmonArrivalPrompt.id, { emehmonSkip: true, emehmonSkipAt: new Date().toISOString() }); showNotification('Регистрация пропущена для этого гостя', 'info'); setEmehmonArrivalPrompt(null); }}
                                    className="w-full py-2.5 rounded-xl bg-slate-100 text-slate-600 font-bold text-sm hover:bg-slate-200">Пропустить (без регистрации)</button>
                                <button onClick={() => setEmehmonArrivalPrompt(null)}
                                    className="w-full py-2 rounded-xl border border-slate-200 text-slate-400 font-bold text-xs hover:bg-slate-50">Позже</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {saleModal.open && (
                <SaleModal
                    guest={saleModal.guest ? (guests.find(g => g.id === saleModal.guest.id) || saleModal.guest) : null}
                    catalog={catalog}
                    hostels={HOSTEL_OPTIONS}
                    defaultHostelId={(currentUser.hostelId && currentUser.hostelId !== 'all') ? currentUser.hostelId : selectedHostelFilter}
                    lockedHostelId={cashierHostelId || ''}
                    lang={lang}
                    sales={sales}
                    onSubmit={(p) => handleSale({ ...p, catalog, sales })}
                    onClose={() => setSaleModal({ open: false, guest: null })}
                />
            )}

            {/* Лист в бухгалтерию (доступен всем, включая кассиров) */}
            <GroupReceiptModal
                open={groupReceiptOpen}
                onClose={() => setGroupReceiptOpen(false)}
                defaultHostelId={(currentUser.role === 'admin' || currentUser.role === 'super')
                    ? (selectedHostelFilter && selectedHostelFilter !== 'all' ? selectedHostelFilter : 'hostel1')
                    : (currentUser.hostelId || 'hostel1')}
                activeGuests={(filteredGuests || []).filter(g => g.status === 'active')}
                lang={lang}
            />

            {/* Компонент глобального поиска */}
            <GlobalSearch
                isOpen={isSearchOpen}
                onClose={() => setIsSearchOpen(false)}
                guests={guests}
                clients={clients}
                rooms={rooms}
                lang={lang}
                onSelectGuest={(guest) => {
                    setClientHistoryModal({ open: true, client: guest });
                }}
                onSelectRoom={(room) => {
                    setCheckInModal({ open: true, room: room, bedId: null, date: null });
                }}
            />

            {/* Floating undo button — visible to cashiers with pending undo items */}
            {undoStack.length > 0 && (
                <button
                    onClick={() => setUndoHistoryOpen(true)}
                    className="undo-fab fixed bottom-20 right-4 md:bottom-6 z-40 flex items-center gap-2 px-4 py-2.5 rounded-full active:scale-95 font-black text-sm transition-all duration-150"
                    style={{ WebkitAppRegion: 'no-drag', ...(navPos === 'bottom' ? { bottom: 72 } : {}) }}
                >
                    <span className="text-base">↩</span>
                    Отменить
                    <span className="undo-n text-xs font-black w-5 h-5 rounded-full flex items-center justify-center">
                        {undoStack.length}
                    </span>
                </button>
            )}

            {/* Undo history modal */}
            {undoHistoryOpen && (
                <UndoHistoryModal
                    undoStack={undoStack}
                    onClose={() => setUndoHistoryOpen(false)}
                    onUndo={handleUndo}
                    lang={lang}
                />
            )}

            <ConfirmDialog
                open={!!confirmEndRental}
                title="Выселить арендатора?"
                message={confirmEndRental ? `Комната №${confirmEndRental.number} · ${confirmEndRental.rental?.tenantName || ''}` : ''}
                confirmText="Выселить"
                onConfirm={handleConfirmEndRental}
                onCancel={() => setConfirmEndRental(null)}
                danger
                lang={lang}
            />

            {/* Confirm delete user modal */}
            {confirmDeleteUser && (
                <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
                    <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl p-6 text-center">
                        <div className="w-14 h-14 rounded-full bg-rose-100 flex items-center justify-center mx-auto mb-4">
                            <span className="text-2xl">🗑️</span>
                        </div>
                        <h3 className="font-black text-slate-800 text-lg mb-2">Удалить сотрудника?</h3>
                        <p className="text-sm text-slate-500 mb-6">Это действие нельзя отменить.</p>
                        <div className="flex gap-3">
                            <button onClick={() => setConfirmDeleteUser(null)}
                                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-600 hover:bg-slate-50">
                                Отмена
                            </button>
                            <button onClick={handleConfirmDeleteUser}
                                className="flex-1 py-2.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-sm font-bold transition-colors">
                                Удалить
                            </button>
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
};

export default App;