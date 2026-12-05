import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';

/**
 * Черновики окон (владелец 05.12.2026): кассир заполняет окно, программа обновилась или
 * перезагрузилась — окно открывается снова с тем, что он ввёл. Закрыл окно сам (крестик,
 * «Отмена», сохранил) — черновик стирается. Кнопка «Очистить» — начать окно заново.
 *
 * Хранится в localStorage по кассиру (на одном компьютере работают разные люди) и по виду
 * окна; ctx — то, для чего окно открыто (комната, место, бронь): черновик другой комнаты
 * не подставляется. Через DRAFT_TTL_MS черновик считается устаревшим.
 */
const PREFIX = 'hostella_draft_v1:';
export const DRAFT_TTL_MS = 12 * 60 * 60 * 1000;

let owner = '';
/** App ставит логин вошедшего: черновики у каждого свои. */
export const setDraftOwner = (login) => { owner = String(login || ''); };

const keyOf = (kind) => `${PREFIX}${owner}:${kind}`;
const ctxKey = (ctx) => JSON.stringify(ctx || {});

export const loadDraft = (kind, ctx, now = Date.now()) => {
    if (!kind || !owner) return null;
    try {
        const raw = localStorage.getItem(keyOf(kind));
        if (!raw) return null;
        const d = JSON.parse(raw);
        if (!d || typeof d !== 'object' || !d.values) return null;
        if (!(now - (Number(d.at) || 0) < DRAFT_TTL_MS) || d.ctx !== ctxKey(ctx)) return null;
        return d.values;
    } catch { return null; }
};

export const saveDraft = (kind, ctx, values, now = Date.now()) => {
    if (!kind || !owner) return;
    try { localStorage.setItem(keyOf(kind), JSON.stringify({ at: now, ctx: ctxKey(ctx), values })); } catch { /* место кончилось */ }
};

export const clearDraft = (kind) => {
    if (!kind || !owner) return;
    try { localStorage.removeItem(keyOf(kind)); } catch { /* нет хранилища */ }
};

const DraftCtx = createContext(null);

/**
 * Обёртка окна: kind — вид окна, ctx — для чего открыто. «Очистить» (reset) стирает
 * черновик и строит окно заново с пустыми полями.
 */
export const DraftScope = ({ kind, ctx, children }) => {
    const [round, setRound] = useState(0);
    const ck = ctxKey(ctx);
    const value = useMemo(() => ({
        kind, ctx,
        reset: () => { clearDraft(kind); setRound(n => n + 1); },
    }), [kind, ck]); // eslint-disable-line react-hooks/exhaustive-deps
    return <DraftCtx.Provider value={value}><React.Fragment key={round}>{children}</React.Fragment></DraftCtx.Provider>;
};

/**
 * В окне: const draft = useFormDraft(); draft.initial — сохранённые поля (или null),
 * draft.reset() — «Очистить» (null без DraftScope: окно работает как раньше, ничего не хранит).
 * Сохранять поля: useDraftSave(draft, { ...поля }, enabled) — после всех useState окна;
 * enabled=false — пока идёт запись (иначе после перезагрузки посреди записи окно повторит её).
 */
export const useFormDraft = () => {
    const scope = useContext(DraftCtx);
    const [initial] = useState(() => (scope ? loadDraft(scope.kind, scope.ctx) : null));
    // drop — стереть черновик в начале записи (перезагрузка посреди записи не повторит её)
    return { initial, reset: scope ? scope.reset : null, scope, drop: () => { if (scope) clearDraft(scope.kind); } };
};

export const useDraftSave = (draft, values, enabled = true) => {
    const scope = draft?.scope;
    const s = scope && enabled ? JSON.stringify(values) : '';
    const lastRef = useRef(s);
    useEffect(() => {
        if (!scope) return undefined;
        // Пока идёт запись — не храним; после неё (ошибка, окно осталось) сохраним заново
        if (!enabled) { lastRef.current = ''; return undefined; }
        if (s === lastRef.current) return undefined;
        const tm = setTimeout(() => { lastRef.current = s; saveDraft(scope.kind, scope.ctx, JSON.parse(s)); }, 250);
        return () => clearTimeout(tm);
    }, [scope, s, enabled]);
};

/** Кнопка «Очистить» для шапки окна (видна только у окон с черновиком). */
export const DraftResetButton = ({ draft, label = 'Очистить', className = '' }) => {
    if (!draft?.reset) return null;
    return (
        <button type="button" onClick={draft.reset} title="Стереть введённое и начать окно заново"
            className={className || 'text-xs font-bold text-slate-500 border border-slate-200 hover:border-rose-300 hover:text-rose-600 rounded-lg px-2.5 py-1'}>
            {label}
        </button>
    );
};
