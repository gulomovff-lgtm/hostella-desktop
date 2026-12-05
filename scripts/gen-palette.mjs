// node scripts/gen-palette.mjs — собирает цветные классы Tailwind из src/ и пишет src/styles/palette.css
// Сводит цветовые семейства Tailwind к трём цветам Hostella (владелец 05.12.2026: «убери всё разноцветное, три цвета максимум»).
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const outFile = join(ROOT, 'src/styles/palette.css');
const FAMILY = {
  green: ['indigo', 'violet', 'purple', 'blue', 'sky', 'cyan', 'teal', 'emerald', 'green', 'lime'],
  orange: ['orange', 'amber', 'yellow'],
  red: ['rose', 'red', 'pink', 'fuchsia'],
};
const famOf = {};
for (const [f, list] of Object.entries(FAMILY)) for (const c of list) famOf[c] = f;

// Шкалы: зелёный — фирменный #1a3c40, оранжевый — акцент #e88c40, красный — долг/опасность
const SCALE = {
  green: { 50: '#eef5f6', 100: '#dcebec', 200: '#bad6d8', 300: '#8cb9bd', 400: '#5b9aa0', 500: '#2f7a80', 600: '#276a70', 700: '#22585d', 800: '#1a3c40', 900: '#143033', 950: '#0d2224' },
  orange: { 50: '#fdf6ee', 100: '#fbe8d2', 200: '#f6d0a4', 300: '#f0b26e', 400: '#eb9c52', 500: '#e88c40', 600: '#cc7128', 700: '#a5571c', 800: '#824418', 900: '#683814', 950: '#3d200b' },
  red: { 50: '#fdf2f2', 100: '#fae1e1', 200: '#f4c1c1', 300: '#eb9595', 400: '#de6868', 500: '#cc4646', 600: '#b53636', 700: '#962c2c', 800: '#7a2626', 900: '#632121', 950: '#3a1111' },
};
// Тёмная тема: светлые оттенки текста, прозрачные подложки
const DARK_TEXT = { 50: 50, 100: 100, 200: 200, 300: 300, 400: 300, 500: 300, 600: 300, 700: 200, 800: 200, 900: 100, 950: 100 };
const BASE = { green: '91,154,160', orange: '232,140,64', red: '222,104,104' };
const DARK_BG = { 50: 0.12, 100: 0.18, 200: 0.26, 300: 0.34 };

const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(',');
const esc = (s) => s.replace(/([:/.\[\]])/g, '\\$1');

const PSEUDO = { hover: ':hover', focus: ':focus', active: ':active', 'focus-within': ':focus-within', disabled: ':disabled' };
const GROUP = { 'group-hover': '.group:hover ', 'group-focus-within': '.group:focus-within ' };

const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  if (statSync(p).isDirectory()) return walk(p);
  return /\.(jsx?|tsx?)$/.test(n) ? [p] : [];
});
const RX = /(?:^|["'`\s])((?:[a-z0-9-]+:)*(?:bg|text|border|ring|from|to|via|divide|shadow|fill|stroke|accent|outline|placeholder|decoration)(?:-[trblxy])?-(?:indigo|violet|purple|blue|sky|cyan|teal|emerald|green|lime|orange|amber|yellow|rose|red|pink|fuchsia)-\d{2,3}(?:\/\d{1,3})?)(?=["'`\s]|$)/g;
const tokens = [...new Set(walk(join(ROOT, 'src')).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(RX)].map((m) => m[1])))].sort();
const light = [];
const dark = [];
for (const tok of tokens) {
  const parts = tok.split(':');
  const util = parts.pop();
  if (parts.some((p) => p === 'file' || /^(sm|md|lg|xl|2xl|dark)$/.test(p))) continue;
  const m = util.match(/^(bg|text|border|ring|from|to|via|divide|shadow|fill|stroke|accent|outline|placeholder|decoration)(-[trblxy])?-([a-z]+)-(\d{2,3})(?:\/(\d{1,3}))?$/);
  if (!m) continue;
  const [, kind, side = '', col, shadeS, alphaS] = m;
  const fam = famOf[col];
  if (!fam) continue;
  const shade = +shadeS;
  const alpha = alphaS ? +alphaS / 100 : 1;
  const hex = SCALE[fam][shade];
  if (!hex) continue;
  const rgb = hex2rgb(hex);
  const val = alpha < 1 ? `rgba(${rgb},${alpha})` : hex;

  let pre = 'html.lg ';
  let post = '';
  for (const p of parts) {
    if (PSEUDO[p]) post += PSEUDO[p];
    else if (GROUP[p]) pre += GROUP[p];
  }
  const sel = (root) => `${root}${pre.slice(8)}.${esc(tok)}${post}`;
  const L = sel('html.lg ');
  const D = sel("html.lg[data-theme='dark'] ");

  let decl = null;
  let ddecl = null;
  const darkBg = () => {
    const a = DARK_BG[shade];
    return a != null ? `rgba(${BASE[fam]},${(a * (alphaS ? alpha * 1.5 : 1)).toFixed(2)})` : null;
  };
  switch (kind) {
    case 'bg': decl = `background-color: ${val} !important;`; { const d = darkBg(); if (d) ddecl = `background-color: ${d} !important;`; } break;
    case 'text': decl = `color: ${val} !important;`; ddecl = `color: ${SCALE[fam][DARK_TEXT[shade]]} !important;`; break;
    case 'border': {
      const prop = side ? { '-t': 'border-top-color', '-b': 'border-bottom-color', '-l': 'border-left-color', '-r': 'border-right-color', '-x': 'border-left-color', '-y': 'border-top-color' }[side] : 'border-color';
      decl = `${prop}: ${val} !important;`;
      if (side === '-x') decl += ` border-right-color: ${val} !important;`;
      if (side === '-y') decl += ` border-bottom-color: ${val} !important;`;
      if (shade <= 300) ddecl = `${prop}: rgba(${BASE[fam]},0.28) !important;`;
      break;
    }
    case 'divide': decl = null; light.push(`${L} > :not([hidden]) ~ :not([hidden]) { border-color: ${val} !important; }`); break;
    case 'ring': decl = `--tw-ring-color: ${val} !important;`; break;
    case 'from': decl = `--tw-gradient-from: ${val} var(--tw-gradient-from-position) !important; --tw-gradient-to: rgba(${rgb},0) var(--tw-gradient-to-position) !important; --tw-gradient-stops: var(--tw-gradient-from), var(--tw-gradient-to) !important;`; break;
    case 'via': decl = `--tw-gradient-stops: var(--tw-gradient-from), ${val} var(--tw-gradient-via-position), var(--tw-gradient-to) !important;`; break;
    case 'to': decl = `--tw-gradient-to: ${val} var(--tw-gradient-to-position) !important;`; break;
    case 'shadow': decl = `--tw-shadow-color: ${val} !important; --tw-shadow: var(--tw-shadow-colored) !important;`; break;
    case 'accent': decl = `accent-color: ${val} !important;`; break;
    case 'fill': decl = `fill: ${val} !important;`; break;
    case 'stroke': decl = `stroke: ${val} !important;`; break;
    case 'outline': decl = `outline-color: ${val} !important;`; break;
    case 'placeholder': light.push(`${L}::placeholder { color: ${val} !important; }`); break;
    case 'decoration': decl = `text-decoration-color: ${val} !important;`; break;
    default: break;
  }
  if (decl) light.push(`${L} { ${decl} }`);
  if (ddecl) dark.push(`${D} { ${ddecl} }`);
}

const head = `/*
 * Палитра Hostella — три цвета (владелец 05.12.2026: «проведи полный аудит, убери всё разноцветное и сделай
 * единый стиль, три цвета максимум»). ФАЙЛ СГЕНЕРИРОВАН: scripts/gen-palette.mjs — правки вносить туда.
 *
 *  зелёный (фирменный #1a3c40) — главное действие, «хорошо», занято, оплачено, брони, ссылки
 *      ← indigo, violet, purple, blue, sky, cyan, teal, emerald, green, lime
 *  оранжевый (акцент #e88c40)  — внимание, предупреждение, ожидание
 *      ← orange, amber, yellow
 *  красный                     — долг, расход, опасность, ошибка
 *      ← rose, red, pink, fuchsia
 *  серые (slate/gray) — нейтральные, не считаются цветом.
 * Без :not(.chl *) — у шале нет цветных классов Tailwind, а исключение замедляло пересчёт стилей.
 */
`;
writeFileSync(outFile, head + light.join('\n') + '\n\n/* тёмная тема */\n' + dark.join('\n') + '\n');
console.log('rules', light.length, dark.length);
