import React, { useRef, useState } from 'react';
import { ScanLine, Loader2 } from 'lucide-react';
import { recognizePassportPhoto, ocrErrorText } from '../../utils/passportAi';

/**
 * Кнопка «Фото паспорта»: камера на телефоне, файл со сканера или с диска на компьютере.
 * Распознаёт через API ChatGPT и отдаёт непустые поля в onResult({ fullName, passport,
 * birthDate, country }). Фото не сохраняется.
 *   scanRef — необязательно: получает функцию scan(file) (для вставки Ctrl+V снаружи).
 */
const PassportScanButton = ({ onResult, notify, label = 'Фото паспорта', className = '', scanRef }) => {
    const input = useRef(null);
    const [busy, setBusy] = useState(false);

    const scan = async (file) => {
        if (!file || busy) return;
        setBusy(true);
        try {
            const r = await recognizePassportPhoto(file);
            const fields = Object.fromEntries(['fullName', 'passport', 'birthDate', 'country'].filter(k => r[k]).map(k => [k, r[k]]));
            if (!Object.keys(fields).length) { notify?.('Не удалось прочитать паспорт — переснимите ровнее, без бликов', 'error'); return; }
            onResult?.(fields, r);
            const today = new Date().toISOString().slice(0, 10);
            if (r.expiryDate && r.expiryDate < today) notify?.(`Паспорт просрочен (действителен до ${r.expiryDate.split('-').reverse().join('.')})`, 'error');
            else notify?.('Данные с фото заполнены — проверьте', 'success');
        } catch (e) {
            notify?.(ocrErrorText(e), 'error');
        } finally {
            setBusy(false);
        }
    };
    if (scanRef) scanRef.current = scan;

    return (
        <>
            <button type="button" disabled={busy} onClick={() => input.current?.click()}
                title="Сфотографируйте разворот с фото или выберите скан. Можно вставить картинку: Ctrl+V"
                className={'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:border-teal-400 hover:text-teal-700 disabled:opacity-60 ' + className}>
                {busy ? <Loader2 size={13} className="animate-spin"/> : <ScanLine size={13}/>}
                {busy ? 'Читаю…' : label}
            </button>
            <input ref={input} type="file" accept="image/*" className="hidden"
                onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; scan(f); }}/>
        </>
    );
};

export default PassportScanButton;
