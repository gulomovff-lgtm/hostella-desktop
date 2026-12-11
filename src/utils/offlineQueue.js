/**
 * offlineQueue.js
 * Очередь платежей и отложенных уведомлений для работы в оффлайн-режиме.
 * Хранит записи в localStorage. При восстановлении интернета —
 * флашится в Firestore через колбэк синхронизации.
 * В Electron также сохраняется в файл через IPC при закрытии приложения.
 *
 * Типы записей в очереди (_type):
 *  - undefined   → обычный платёж (legacy, совместимость)
 *  - 'telegram'  → отложенное Telegram-уведомление (Cloud Function)
 */

const QUEUE_KEY = 'hostella_offline_payment_queue';

/**
 * Срок годности отложенного уведомления. Позже отправлять нельзя:
 * «Новое заселение» или «Регистрация», пришедшие через неделю после события,
 * дезинформируют — гостя уже давно нет.
 */
export const TELEGRAM_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/**
 * Деньги — исключение: расход, возврат, оплата, долг, выселение с расчётом и
 * закрытие смены владелец должен увидеть и через несколько дней (решение
 * владельца 2026-10-24). Такие уведомления живут неделю и уходят с пометкой
 * «с задержкой» и временем события.
 */
export const MONEY_TELEGRAM_TYPES = new Set(['expenseAdded', 'refund', 'paymentAdded', 'debtAlert', 'checkout', 'shiftEnd']);
export const MONEY_TELEGRAM_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** true — запись не telegram-уведомление либо уведомление ещё не протухло */
export const isFreshTelegram = (entry, now = Date.now()) => {
  if (!entry || entry._type !== 'telegram') return true;
  const ts = entry._queuedAt ? new Date(entry._queuedAt).getTime() : NaN;
  if (!Number.isFinite(ts)) return false; // без метки времени считаем протухшим
  const max = MONEY_TELEGRAM_TYPES.has(entry.notifType) ? MONEY_TELEGRAM_MAX_AGE_MS : TELEGRAM_MAX_AGE_MS;
  return now - ts <= max;
};

/**
 * Сервер не принял уведомление, но оно тут ни при чём: функция закрыта или
 * удалена, вход протух, лимит, сбой внутри функции. 7–10.12.2026 так
 * выбросились уведомления о расходах: отказ считался окончательным. Теперь
 * такие ждут в очереди свой срок (деньги — 7 дней). Сбой внутри функции
 * ('internal') мог случиться уже после отправки — повторяем не больше 5 раз,
 * чтобы не засыпать владельца копиями.
 */
export const MAX_INTERNAL_TRIES = 5;
export const isRetryableRefusal = (error, tries = 0) => {
  const code = String(error?.code || '').replace(/^functions\//, '');
  if (code === 'internal') return tries < MAX_INTERNAL_TRIES;
  return ['unauthenticated', 'permission-denied', 'not-found', 'resource-exhausted'].includes(code);
};

/** Текст отложенного уведомления: опоздало больше чем на 2 минуты — пометка со временем события. */
export const delayedTelegramText = (entry, now = Date.now()) => {
  const ts = entry?._queuedAt ? new Date(entry._queuedAt).getTime() : NaN;
  if (!Number.isFinite(ts) || now - ts < 2 * 60 * 1000) return entry?.text || '';
  const d = new Date(ts);
  const p2 = (n) => String(n).padStart(2, '0');
  const when = `${p2(d.getDate())}.${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  return `⏳ <i>Отправлено с задержкой. Событие: ${when}</i>
${entry.text || ''}`;
};

/** Получить очередь из localStorage */
export const getQueue = () => {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
  } catch {
    return [];
  }
};

/** Добавить произвольную запись в очередь */
export const enqueuePayment = (item) => {
  const queue = getQueue();
  const entry = {
    ...item,
    _id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
    _queuedAt: new Date().toISOString(),
  };
  queue.push(entry);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  persistToElectron(queue);
  return entry._id;
};

/**
 * Поставить Telegram-уведомление в очередь для отправки при восстановлении сети.
 * Fix 15: дедупликация — не добавляем, если такое же сообщение уже есть в очереди
 * @param {string} text - HTML-текст сообщения
 * @param {string} [notifType] - тип уведомления ('refund', 'checkout', ...)
 */
export const enqueueTelegram = (text, notifType, hostelId = null) => {
  const existing = getQueue();
  const isDup = existing.some(e => e._type === 'telegram' && e.text === text && e.notifType === notifType);
  if (isDup) return null;
  return enqueuePayment({ _type: 'telegram', text, notifType, ...(hostelId ? { hostelId } : {}) });
};

/** Отметить неудачную попытку отправки */
export const markTried = (id) => {
  const queue = getQueue().map(i => (i._id === id ? { ...i, _tries: (i._tries || 0) + 1 } : i));
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  persistToElectron(queue);
};

/** Удалить один элемент из очереди по _id */
export const dequeuePayment = (id) => {
  const queue = getQueue().filter(i => i._id !== id);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  persistToElectron(queue);
};

/** Очистить всю очередь */
export const clearQueue = () => {
  localStorage.removeItem(QUEUE_KEY);
  persistToElectron([]);
};

/** Количество элементов в очереди */
export const queueLength = () => getQueue().length;

/**
 * Загрузить очередь из Electron-файла (вызывается при старте приложения).
 * Если файл есть — мёрджит записи в localStorage (без дублей по _id).
 * Протухшие telegram-уведомления из файла отбрасываем: приложение могло
 * не запускаться неделями, и старые сообщения ушли бы «задним числом».
 */
export const loadFromElectron = async () => {
  try {
    if (!window.electronAPI?.loadPendingPayments) return;
    const data = await window.electronAPI.loadPendingPayments();
    if (!data || !data.length) return;
    const existing = getQueue();
    const existingIds = new Set(existing.map(i => i._id));
    const fresh = data.filter(i => !existingIds.has(i._id) && isFreshTelegram(i));
    if (!fresh.length) return;
    localStorage.setItem(QUEUE_KEY, JSON.stringify([...existing, ...fresh]));
  } catch (e) {
    console.warn('offlineQueue: не удалось загрузить из Electron-файла', e);
  }
};

/** Сохранить очередь в Electron-файл */
const persistToElectron = (queue) => {
  try {
    if (window.electronAPI?.savePendingPayments) {
      window.electronAPI.savePendingPayments(queue);
    }
  } catch {
    // не Electron-среда, игнорируем
  }
};
