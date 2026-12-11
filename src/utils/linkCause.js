/**
 * Чей обрыв связи с базой: касса без сети, провайдер или наш сервер.
 *
 * navigator.onLine знает только про кабель до роутера: при сбое провайдера он
 * остаётся true, и журнал писал «сервер не отвечал при работающем интернете»,
 * хотя интернета не было (сводка 10.12.2026). Поэтому во время обрыва
 * проверяем посторонние сайты и решаем по большинству проверок.
 * Чистый модуль (без Firebase) — его проверяет tests/link-cause.test.mjs.
 */
const MIN_MS = 60 * 1000;
const CRITICAL_MS = 5 * 60 * 1000;
const PROBE_EVERY_MS = 30 * 1000;

const CONTEXT = { offline: 'internet.offline', provider: 'internet.provider', server: 'firestore.unreachable' };
const TEXT = {
  offline: (m) => `Касса была без сети ${m} мин`,
  provider: (m) => `Не было интернета от провайдера ${m} мин`,
  server: (m) => `Сервер не отвечал ${m} мин при работающем интернете`,
};

/**
 * @param {object} p
 * @param {(kind, context, message, details, opts) => void} p.report
 * @param {() => boolean} p.isOffline        — нет сети у самого компьютера
 * @param {() => Promise<boolean>} p.probe   — открывается ли посторонний сайт
 */
export function createLinkTracker({ report, isOffline, probe }) {
  let since = 0, lastProbe = 0, alerted = false, last = '';
  let seen = { offline: 0, provider: 0, server: 0 };

  const add = (c) => { seen[c] += 1; last = c; };
  const sample = async (now) => {
    if (now - lastProbe < PROBE_EVERY_MS) return;
    lastProbe = now;
    if (isOffline()) { add('offline'); return; }
    const mine = since;
    let ok = false;
    try { ok = await probe(); } catch { ok = false; }
    if (since === mine) add(ok ? 'server' : 'provider'); // обрыв ещё тот же
  };
  // Проверить не успели — причина неизвестна, считаем по-старому: сервер
  const cause = () => ['server', 'provider', 'offline'].reduce((a, b) => (seen[b] > seen[a] ? b : a));

  return {
    /** Подписка на комнаты: есть ли связь с сервером. */
    async note(connected, now = Date.now()) {
      if (!connected) {
        if (!since) { since = now; lastProbe = 0; alerted = false; last = ''; seen = { offline: 0, provider: 0, server: 0 }; }
        await sample(now);
        return;
      }
      if (!since) return;
      const ms = now - since, was = cause(), hadAlert = alerted;
      since = 0; last = ''; alerted = false;
      if (ms < MIN_MS) return;
      const min = Math.round(ms / MIN_MS);
      report('server', CONTEXT[was], TEXT[was](min),
        { minutes: min, from: new Date(now - ms).toISOString(), to: new Date(now).toISOString() },
        // Важная — если тревогу ещё не слали во время обрыва
        { severity: ms >= CRITICAL_MS && !hadAlert && was === 'server' ? 'critical' : 'warning' });
    },
    /** Раз в 10 с: обрыв сервера тянется 5 минут — тревога, не дожидаясь конца. */
    async tick(now = Date.now()) {
      if (!since) return;
      await sample(now);
      if (!since || alerted || now - since < CRITICAL_MS || last !== 'server' || cause() !== 'server') return;
      alerted = true;
      report('server', CONTEXT.server, 'Сервер не отвечает больше 5 минут при работающем интернете',
        { since: new Date(since).toISOString() }, { severity: 'critical' });
    },
    /** Последняя проверка показала: интернета нет (у кассы или у провайдера). */
    noInternet: () => last === 'offline' || last === 'provider',
  };
}
