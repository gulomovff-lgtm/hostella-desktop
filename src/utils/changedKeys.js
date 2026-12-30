/**
 * Только изменённые поля `next` относительно `prev`.
 * Экран настроек держит копию конфига с момента открытия: сохранять её целиком
 * нельзя — она вернёт старые значения того, что поменяли в другом месте
 * (так включался обратно выключенный ночной тариф, владелец 31.12.2026).
 */
export const changedKeys = (prev = {}, next = {}) => Object.fromEntries(
    Object.entries(next).filter(([k, v]) => v !== undefined && JSON.stringify(v) !== JSON.stringify(prev?.[k])));
