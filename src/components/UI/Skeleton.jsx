import React from 'react';

/**
 * Скелетоны вместо крутящихся колец (владелец 05.12.2026: «анимации скелетоны везде
 * вместо загрузки»). Серые плашки по форме будущего экрана, по ним пробегает блик.
 * Блик — отдельный слой, который двигается через transform (.sk в liquid-glass.css):
 * браузер ведёт его сам, без перерисовки, поэтому слабые кассы не нагружает.
 */
export const Skeleton = ({ className = '', style }) => (
    <span aria-hidden="true" className={`sk block ${className}`} style={style} />
);

/** Каркас экрана: заголовок, ряд показателей, два блока. */
export const ScreenSkeleton = ({ text, cards = 4 }) => (
    <div className="screen-loading flex flex-col gap-4" role="status" aria-live="polite">
        <div className="flex items-center gap-3">
            <Skeleton className="w-10 h-10 rounded-xl" />
            <div className="flex flex-col gap-2">
                <Skeleton className="w-40 h-4 rounded-md" />
                <Skeleton className="w-24 h-3 rounded-md" />
            </div>
            {text && <span className="ml-auto text-xs font-bold text-slate-400 truncate">{text}</span>}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {Array.from({ length: cards }, (_, i) => (
                <div key={i} className="sk-card rounded-2xl p-4 flex flex-col gap-3">
                    <Skeleton className="w-9 h-9 rounded-xl" />
                    <Skeleton className="w-16 h-5 rounded-md" />
                    <Skeleton className="w-24 h-3 rounded-md" />
                </div>
            ))}
        </div>
        <div className="grid md:grid-cols-3 gap-3">
            <div className="sk-card rounded-2xl p-4 flex flex-col gap-3 md:col-span-2">
                <Skeleton className="w-48 h-4 rounded-md" />
                <Skeleton className="w-full h-40 rounded-xl" />
            </div>
            <div className="sk-card rounded-2xl p-4 flex flex-col gap-3">
                <Skeleton className="w-32 h-4 rounded-md" />
                {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="w-full h-3 rounded-md" />)}
            </div>
        </div>
        <span className="sr-only">{text}</span>
    </div>
);

/** Несколько строк — для блоков внутри экрана (настройки, списки). */
export const RowsSkeleton = ({ rows = 3, className = '' }) => (
    <div className={`flex flex-col gap-2.5 ${className}`} role="status" aria-live="polite">
        {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex items-center gap-3">
                <Skeleton className="w-8 h-8 rounded-lg shrink-0" />
                <div className="flex-1 flex flex-col gap-1.5">
                    <Skeleton className="h-3 rounded-md" style={{ width: `${70 - i * 12}%` }} />
                    <Skeleton className="h-2.5 rounded-md" style={{ width: `${45 - i * 6}%` }} />
                </div>
            </div>
        ))}
    </div>
);

/**
 * Свой каркас календаря (владелец 06.12.2026: «для календаря свой скелетон особенный»):
 * сетка «кровати × дни» — колонка мест слева, шапка дней с отметкой «сегодня»,
 * и полоски броней, которые один раз «вытягиваются» слева направо, а дальше
 * по ним идёт обычный блик. Раскладка полосок фиксированная — без случайностей,
 * чтобы каркас не прыгал между показами.
 */
const CAL_DAYS = 14;
const CAL_TODAY = 3;
const CAL_ROWS = [
    [[0, 4, "a"], [6, 5, "b"]],
    [[2, 7, "c"]],
    [[0, 2, "b"], [4, 3, "a"], [9, 4, "c"]],
    [],
    [[1, 9, "a"]],
    [[5, 6, "b"]],
    [[0, 3, "c"], [8, 6, "a"]],
    [[3, 4, "b"]],
];
export const CalendarSkeleton = ({ text }) => (
    <div className="screen-loading cal-sk flex flex-col gap-3" role="status" aria-live="polite">
        <div className="flex items-center gap-2 flex-wrap">
            <Skeleton className="w-9 h-9 rounded-xl" />
            <Skeleton className="w-44 h-5 rounded-md" />
            <div className="ml-auto flex gap-2">
                {[0, 1, 2].map((i) => <Skeleton key={i} className="w-20 h-8 rounded-lg" />)}
            </div>
        </div>
        <div className="sk-card rounded-2xl overflow-hidden">
            <div className="cal-sk-grid" style={{ "--cal-days": CAL_DAYS }}>
                <div className="cal-sk-corner"><Skeleton className="w-16 h-3 rounded-md" /></div>
                {Array.from({ length: CAL_DAYS }, (_, d) => (
                    <div key={d} className={`cal-sk-day${d === CAL_TODAY ? " is-today" : ""}`}>
                        <Skeleton className="w-4 h-2 rounded" />
                        <Skeleton className="w-5 h-3.5 rounded" />
                    </div>
                ))}
                {CAL_ROWS.map((bars, r) => (
                    <React.Fragment key={r}>
                        <div className="cal-sk-bed">
                            <Skeleton className="w-6 h-6 rounded-md shrink-0" />
                            <Skeleton className="h-3 rounded-md" style={{ width: `${52 - (r % 3) * 10}%` }} />
                        </div>
                        <div className="cal-sk-lane">
                            <span className="cal-sk-todayline" style={{ left: `calc(${CAL_TODAY} / ${CAL_DAYS} * 100%)`, width: `calc(100% / ${CAL_DAYS})` }} />
                            {bars.map(([from, len, tone], i) => (
                                <span key={i} className={`sk cal-sk-bar cal-sk-${tone}`}
                                    style={{
                                        left: `calc(${from} / ${CAL_DAYS} * 100% + 3px)`,
                                        width: `calc(${len} / ${CAL_DAYS} * 100% - 6px)`,
                                        animationDelay: `${r * 55 + i * 90}ms`,
                                    }} />
                            ))}
                        </div>
                    </React.Fragment>
                ))}
            </div>
        </div>
        {text && <span className="text-xs font-bold text-slate-400">{text}</span>}
        <span className="sr-only">{text}</span>
    </div>
);

export default Skeleton;
