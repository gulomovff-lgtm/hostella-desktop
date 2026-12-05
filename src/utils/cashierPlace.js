/**
 * Место кассира и ссылки в программу (владелец 05.12.2026).
 *
 * 1) Место: раздел, филиал и открытое окно (заселение, карточка гостя, расход, группа)
 *    запоминаются у каждого вошедшего. Перезагрузка или обновление программы — человек
 *    возвращается туда же, окно открывается снова с черновиком (hooks/useFormDraft).
 *    Выход из программы место стирает.
 *
 * 2) Ссылки: https://<программа>/?booking=КОД (или id), ?guest=id, ?tab=раздел, ?hostel=hostel3.
 *    Ссылку запоминаем ДО входа (адрес очищаем, чтобы обновление не открыло её снова) и
 *    открываем после логина и загрузки данных. Ссылка главнее запомненного места.
 */
const PLACE_PREFIX = 'hostella_place_v1:';
const LINK_KEY = 'hostella_link_v1';
export const PLACE_TTL_MS = 12 * 60 * 60 * 1000;
export const LINK_TTL_MS = 30 * 60 * 1000;
export const LINK_PARAMS = ['booking', 'guest', 'tab', 'hostel'];

const clean = (v, max = 80) => String(v ?? '').trim().slice(0, max);

export const savePlace = (login, place, now = Date.now()) => {
    if (!login) return;
    try { localStorage.setItem(PLACE_PREFIX + login, JSON.stringify({ ...place, at: now })); } catch { /* нет места */ }
};

export const loadPlace = (login, now = Date.now()) => {
    if (!login) return null;
    try {
        const p = JSON.parse(localStorage.getItem(PLACE_PREFIX + login) || 'null');
        if (!p || typeof p !== 'object' || !(now - (Number(p.at) || 0) < PLACE_TTL_MS)) return null;
        return p;
    } catch { return null; }
};

export const clearPlace = (login) => {
    if (!login) return;
    try { localStorage.removeItem(PLACE_PREFIX + login); } catch { /* нет хранилища */ }
};

/** Разобрать адрес: { booking, guest, tab, hostel } или null, если ссылки нет. */
export const parseLink = (search) => {
    let q;
    try { q = new URLSearchParams(search || ''); } catch { return null; }
    const out = {};
    for (const k of LINK_PARAMS) {
        const v = clean(q.get(k));
        if (v && /^[\w\-.:]+$/.test(v)) out[k] = v;
    }
    return Object.keys(out).length ? out : null;
};

/**
 * При запуске: ссылку из адреса — в sessionStorage (переживёт вход), адрес очистить.
 * Возвращает найденную ссылку (или null).
 */
export const captureLink = (loc = typeof window !== 'undefined' ? window.location : null, now = Date.now()) => {
    if (!loc) return null;
    const link = parseLink(loc.search);
    if (!link) return null;
    try { sessionStorage.setItem(LINK_KEY, JSON.stringify({ ...link, at: now })); } catch { /* нет хранилища */ }
    try {
        const q = new URLSearchParams(loc.search);
        LINK_PARAMS.forEach(k => q.delete(k));
        const rest = q.toString();
        window.history.replaceState(null, '', loc.pathname + (rest ? '?' + rest : '') + (loc.hash || ''));
    } catch { /* старый браузер — адрес останется */ }
    return link;
};

/** Взять отложенную ссылку один раз (после входа). */
export const takeLink = (now = Date.now()) => {
    try {
        const raw = sessionStorage.getItem(LINK_KEY);
        sessionStorage.removeItem(LINK_KEY);
        const l = JSON.parse(raw || 'null');
        if (!l || !(now - (Number(l.at) || 0) < LINK_TTL_MS)) return null;
        const { at: _at, ...link } = l;
        return link;
    } catch { return null; }
};

/** Найти по ссылке запись гостя/брони: код брони (без учёта регистра) или id. */
export const findLinked = (guests = [], value) => {
    const v = clean(value);
    if (!v) return null;
    const up = v.toUpperCase();
    return guests.find(g => g.id === v)
        || guests.find(g => String(g.bookingCode || '').toUpperCase() === up && g.status === 'booking')
        || guests.find(g => String(g.bookingCode || '').toUpperCase() === up && !g.chaletCompanion)
        || null;
};

/** Окно для запоминания: то, что открыто сейчас (или null). */
export const modalPlace = ({ checkInModal, guestDetailsModal, expenseModal, expenseModalCategory, groupCheckInModal }) => {
    if (checkInModal?.open) {
        return { type: 'checkin', roomId: checkInModal.room?.id || '', bedId: checkInModal.bedId || '', date: checkInModal.date || '', bookingId: checkInModal.bookingId || '' };
    }
    if (guestDetailsModal?.open && guestDetailsModal.guest?.id) {
        return { type: 'guest', guestId: guestDetailsModal.guest.id, view: guestDetailsModal.initialView || '' };
    }
    if (expenseModal) return { type: 'expense', category: expenseModalCategory || '' };
    if (groupCheckInModal) return { type: 'group' };
    return null;
};
