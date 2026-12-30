/**
 * Тарифы для сайта и бота (владелец 30.12.2026: «всё, что создано в программе,
 * должно появляться на сайте и в боте, выключенное — убираться»).
 *
 * Правила те же, что в src/utils/stayPlans.js (сверяет tests/public-tariffs.test.mjs).
 * Отдаём только цены и часы — ни чатов, ни других настроек.
 */
const HOSTELS = ['hostel1', 'hostel2'];
const DEFAULT_PLANS = {
    hostel2: {
        enabled: true, from: '2026-10-01',
        local: { room: 80000, full: 100000 }, foreign: { room: 105000, full: 125000 },
        night: { enabled: true, price: 50000, fromHour: 23, toHour: 7, localOnly: true },
    },
};
const num = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };
const hour = (v, d) => (v !== '' && v != null && Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 23 ? Number(v) : d);
const text = (v) => String(v || '').replace(/[<>{}[\]\r\n]/g, ' ').trim().slice(0, 60);
const today = (now) => new Date(now + 5 * 3600 * 1000).toISOString().slice(0, 10); // Ташкент

function publicTariffs(cfg, now = Date.now()) {
    const pricing = (cfg && cfg.pricing) || {};
    const plans = pricing.plans || DEFAULT_PLANS;
    const day = today(now);
    const hostels = {};
    for (const id of HOSTELS) {
        const h = plans[id];
        const on = h && h.enabled && !(h.from && day < h.from) && num(h.local && h.local.room) > 0;
        hostels[id] = on ? {
            local: { room: num(h.local.room), full: num(h.local.full) },
            foreign: { room: num(h.foreign && h.foreign.room), full: num(h.foreign && h.foreign.full) },
        } : null;
    }
    const raw = Array.isArray(pricing.specials) ? pricing.specials
        : Object.entries(plans).filter(([, h]) => h && h.enabled && h.night && num(h.night.price)).map(([id, h]) => ({
            ...h.night, id: `night_${id}`, name: 'Ночной заезд', nameUz: 'Tungi kirish', hostelIds: [id], from: h.from,
        }));
    const specials = raw.filter(Boolean).map((s) => ({
        id: text(s.id), name: text(s.name), nameUz: text(s.nameUz),
        hostels: (Array.isArray(s.hostelIds) ? s.hostelIds : []).filter((x) => HOSTELS.includes(x)),
        price: num(s.price), fromHour: hour(s.fromHour, 23), toHour: hour(s.toHour, 7),
        localOnly: s.localOnly !== false, on: s.enabled !== false && !(s.from && day < s.from),
    })).filter((s) => s.on && s.price && s.hostels.length && s.fromHour !== s.toHour)
        .map(({ on, ...s }) => s);
    return { hostels, specials };
}

module.exports = { publicTariffs };
