import React, { useEffect, useRef } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

/**
 * Уведомление (тост) — новая тема (владелец 05.12.2026: «редизайн уведомлений»).
 * Матовое стекло, крестик и полоска оставшегося времени. Цвет по типу (владелец
 * 05.12.2026: «всплывающие уведомления распределить по цветам»): зелёный — готово,
 * синий — сведения (info раньше выглядел как «готово»), жёлтый — внимание,
 * красный — ошибка. Стили — .nt в liquid-glass.css.
 */
const ICONS = { success: CheckCircle2, info: Info, warning: AlertTriangle, error: AlertCircle };
const DURATION = 3000;

const Notification = ({ message, type = 'success', onClose }) => {
  // onClose приходит новой функцией при каждой перерисовке App — таймер от неё не зависит,
  // иначе он перезапускался бы и полоска времени расходилась с реальным закрытием.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const timer = setTimeout(() => closeRef.current(), DURATION);
    return () => clearTimeout(timer);
  }, []);
  const kind = ICONS[type] ? type : 'success';
  const Icon = ICONS[kind];
  return (
    <div className={`nt nt-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span className="nt-ico"><Icon size={18} /></span>
      <span className="nt-msg">{message}</span>
      <button type="button" className="nt-x" onClick={onClose} aria-label="×"><X size={15} /></button>
      <span className="nt-bar" style={{ animationDuration: `${DURATION}ms` }} />
    </div>
  );
};

export default Notification;
