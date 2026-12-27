const { contextBridge, ipcRenderer } = require('electron');

// Подписка на канал, возвращающая функцию отписки. Без неё снять слушателя из
// рендерера невозможно (колбэк оборачивается здесь, наружу ссылка не уходит),
// и при каждом перемонтировании компонента оставался «висячий» обработчик.
const subscribe = (channel, cb) => {
  const handler = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('electronAPI', {
  minimize:     () => ipcRenderer.invoke('window-minimize'),
  maximize:     () => ipcRenderer.invoke('window-maximize'),
  restore:      () => ipcRenderer.invoke('window-restore'),
  close:        () => ipcRenderer.invoke('window-close'),
  isMaximized:  () => ipcRenderer.invoke('window-isMaximized'),
  fetchIcal:    (url) => ipcRenderer.invoke('fetch-ical', url),

  // e-mehmon: открыть окно регистрации иностранца с автозаполнением
  // (логин/пароль приходят в guest из облака; выбор по филиалу гостя)
  openEmehmon:  (guest) => ipcRenderer.invoke('open-emehmon', guest),
  // e-mehmon: фоновое выселение (возвращает статус: done/need_login/not_found/…)
  emehmonDeparture: (guest) => ipcRenderer.invoke('emehmon-departure', guest),
  // e-mehmon: проверка, активен ли гость в /listok (present/absent/need_login/…)
  emehmonCheck: (guest) => ipcRenderer.invoke('emehmon-check', guest),
  // e-mehmon: весь список /listok для синхронизации статусов регистрации
  emehmonList: (payload) => ipcRenderer.invoke('emehmon-list', payload),
  emehmonRecalc: (payload) => ipcRenderer.invoke('emehmon-recalc', payload),
  // Сбои главного процесса: подписка + разбор накопленного при старте
  onMainError: (cb) => subscribe('main-error', cb),
  takePendingErrors: () => ipcRenderer.invoke('take-pending-errors'),
  emehmonAccount: (payload) => ipcRenderer.invoke('emehmon-account', payload),
  emehmonTursbor: (payload) => ipcRenderer.invoke('emehmon-tursbor', payload),
  // e-mehmon: открыть сохранённый лист убытия (PDF) системным просмотрщиком
  emehmonSheetOpen: (file) => ipcRenderer.invoke('emehmon-sheet-open', file),
  // e-mehmon: лист убытия заново со страницы выехавших портала
  emehmonSheetFetch: (guest) => ipcRenderer.invoke('emehmon-sheet-fetch', guest),
  emehmonRoomChange: (payload) => ipcRenderer.invoke('emehmon-room-change', payload),
  // e-mehmon: уведомление об успешной регистрации прибытия (для авто-галочки)
  onEmehmonRegistered: (cb) => subscribe('emehmon-registered', cb),
  // e-mehmon: полная авто-регистрация прибытия (граждане Узбекистана)
  emehmonArrivalAuto: (guest) => ipcRenderer.invoke('emehmon-arrival-auto', guest),
  // e-mehmon: проверка паспорта в госбазе БЕЗ регистрации (разбор дубликатов)
  emehmonPassportCheck: (payload) => ipcRenderer.invoke('emehmon-passport-check', payload),

  // Сайт кадастра (reg.emehmon.uz): вход ЭЦП, листок, оплата. Секреты (пароль
  // ЭЦП, карта) хранит главный процесс; сюда — только «есть/нет» и маски.
  // Настройки кадастра — на сервере (kadastrVault); здесь только перенос прежних с компьютера
  kadastrLocalHas: () => ipcRenderer.invoke('kadastr-local-has'),
  kadastrMigrate: (vault) => ipcRenderer.invoke('kadastr-migrate', { vault }),
  kadastrVaultChanged: (hostelId) => ipcRenderer.invoke('kadastr-vault-changed', hostelId),
  kadastrRegister: (payload) => ipcRenderer.invoke('kadastr-register', payload),
  kadastrOpenPay: (payload) => ipcRenderer.invoke('kadastr-open-pay', payload),
  kadastrPayOtp: (code) => ipcRenderer.invoke('kadastr-pay-otp', { code }),
  kadastrList: (payload) => ipcRenderer.invoke('kadastr-list', payload),
  kadastrStatus: () => ipcRenderer.invoke('kadastr-status'),
  kadastrLogin: (payload) => ipcRenderer.invoke('kadastr-login', payload),
  onKadastrPaid: (cb) => subscribe('kadastr-paid', cb),
  onKadastrStage: (cb) => subscribe('kadastr-stage', cb),

  // Pending payments (offline safety net)
  savePendingPayments: (data) => ipcRenderer.invoke('save-pending-payments', data),
  loadPendingPayments: ()     => ipcRenderer.invoke('load-pending-payments'),

  // Auto-updater
  onUpdateAvailable:  (cb) => subscribe('update-available',  cb),
  onUpdateProgress:   (cb) => subscribe('update-progress',   cb),
  onUpdateDownloaded: (cb) => subscribe('update-downloaded', cb),
  onUpdateError:      (cb) => subscribe('update-error',      cb),
  installUpdate:      () => ipcRenderer.invoke('install-update'),
});
