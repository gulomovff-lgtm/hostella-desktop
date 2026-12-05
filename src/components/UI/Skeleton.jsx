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

export default Skeleton;
