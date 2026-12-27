/**
 * Облегчённый вид для слабых ПК (styles/lite.css): без размытия и широких теней.
 * Включается сам, если у компьютера мало ядер или памяти, либо если прокрутка
 * на деле идёт рывками. Ручной выбор в профиле сильнее автомата.
 */
const KEY = 'hostella_lite';            // '1' | '0' — выбрал человек
const AUTO_KEY = 'hostella_lite_auto';  // '1' — включил замер прокрутки
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* хранилище закрыто */ } };

export const isWeakPc = ({ cores, memory } = {}) => (cores > 0 && cores <= 4) || (memory > 0 && memory <= 4);

export const decideLite = ({ manual, auto, cores, memory }) =>
  manual === '1' ? true : manual === '0' ? false : auto === '1' || isWeakPc({ cores, memory });

/** Прокрутка рывками: из кадров за замер заметная доля дольше 45 мс (меньше ~22 к/с). */
export const isJanky = (frames) => frames.length >= 40 && frames.filter(ms => ms > 45).length / frames.length > 0.25;

export const liteEnabled = () => document.documentElement.classList.contains('lite');
const apply = (on) => document.documentElement.classList.toggle('lite', on);

export function setLite(on) { write(KEY, on ? '1' : '0'); apply(on); }

export function initLiteMode() {
  const nav = navigator || {};
  apply(decideLite({ manual: read(KEY), auto: read(AUTO_KEY), cores: nav.hardwareConcurrency, memory: nav.deviceMemory }));
  if (liteEnabled() || read(KEY) === '0') return;

  // Замер только во время прокрутки: в покое ничего не считаем.
  let frames = [], last = 0, until = 0, running = false;
  const tick = (now) => {
    if (last) frames.push(now - last);
    last = now;
    if (frames.length >= 120) {
      if (isJanky(frames) && read(KEY) === null) { write(AUTO_KEY, '1'); apply(true); stop(); return; }
      frames = [];
    }
    if (now < until && !document.hidden) requestAnimationFrame(tick);
    else running = false;
  };
  const onScroll = () => {
    until = performance.now() + 150;
    if (running) return;
    running = true; last = 0;
    requestAnimationFrame(tick);
  };
  const stop = () => { running = false; document.removeEventListener('scroll', onScroll, true); };
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
}
