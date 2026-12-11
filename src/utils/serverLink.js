/**
 * Учёт обрывов связи с базой для журнала ошибок (utils/errorLog.js).
 *
 * Связь видна по метаданным подписки на комнаты (useAppData): fromCache —
 * сервер не отвечает, данные из локальной базы. Чей обрыв — решает
 * utils/linkCause.js. Обрыв дольше минуты — строка в журнал с длительностью;
 * сервер не отвечает дольше 5 минут — важная (сразу в Telegram).
 */
import { reportError } from './errorLog';
import { createLinkTracker } from './linkCause';

// Посторонние сайты: открылся хоть один — интернет есть. no-cors: ответ не
// читаем, важно только, что он пришёл; ничего о кассе не отправляем.
const PROBES = ['https://cp.cloudflare.com/generate_204', 'https://yandex.uz/favicon.ico'];
const probe = async () => {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    await Promise.any(PROBES.map((u) => fetch(u, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal })));
    return true;
  } catch { return false; } finally { clearTimeout(t); ctl.abort(); }
};

const tracker = createLinkTracker({
  report: reportError,
  isOffline: () => typeof navigator !== 'undefined' && navigator.onLine === false,
  probe,
});

export const noteServerLink = (connected) => { tracker.note(connected); };
export const serverLinkTick = () => { tracker.tick(); };
export const noInternetNow = () => tracker.noInternet();
