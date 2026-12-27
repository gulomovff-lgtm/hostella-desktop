import React, { useState } from 'react';
import { Sun, Moon, SlidersHorizontal, Lock, LogOut, ChevronRight } from 'lucide-react';
import TRANSLATIONS from '../../constants/translations';
import { liteEnabled, setLite } from '../../utils/liteMode';

/**
 * Профиль — одна карточка для компьютера (всплывает из меню) и телефона (низ шторки «Ещё»).
 * Владелец 05.12.2026: «полностью редизайн профиля». Стиль — Domus work: матовое стекло,
 * шапка с аватаром, настройки строками с переключателями справа, действия списком,
 * выход отдельно внизу. Цвета — только через классы .pf-* (liquid-glass.css), без инлайна.
 */
const THEMES = [
    { id: 'green', Icon: Sun, key: 'navThemeLight' },
    { id: 'dark', Icon: Moon, key: 'navThemeDark' },
];

export const roleLabelOf = (user, t) =>
    user?.role === 'super' ? t('superAdmin') : user?.role === 'admin' ? t('admin') : t('cashier');

export const Avatar = ({ name, size = 32 }) => (
    <span className="pf-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>
        {(name || '?').trim()[0]?.toUpperCase() || '?'}
    </span>
);

const ProfileCard = ({ currentUser, lang, setLang, appTheme, setAppTheme, onCustomize, onChangePassword, onLogout }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] ?? k;
    const [lite, setLiteState] = useState(liteEnabled);
    const pickLite = (on) => { setLite(on); setLiteState(on); };
    const actions = [
        onCustomize && { id: 'menu', Icon: SlidersHorizontal, label: t('navCustomizeMenu'), run: onCustomize },
        onChangePassword && { id: 'pass', Icon: Lock, label: t('changePassword'), run: onChangePassword },
    ].filter(Boolean);
    return (
        <div className="pf">
            <div className="pf-head">
                <Avatar name={currentUser?.name} size={40} />
                <div className="min-w-0 flex-1">
                    <div className="pf-name">{currentUser?.name || '—'}</div>
                    <span className="pf-role">{roleLabelOf(currentUser, t)}</span>
                </div>
            </div>

            <div className="pf-group">
                {setLang && (
                    <div className="pf-row">
                        <span className="pf-label">{t('language')}</span>
                        <div className="pf-seg" role="radiogroup" aria-label={t('language')}>
                            {['ru', 'uz'].map((l) => (
                                <button key={l} type="button" role="radio" aria-checked={lang === l}
                                    className={lang === l ? 'is-on' : ''} onClick={() => setLang(l)}>
                                    {l.toUpperCase()}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                {setAppTheme && (
                    <div className="pf-row">
                        <span className="pf-label">{t('navTheme')}</span>
                        <div className="pf-seg" role="radiogroup" aria-label={t('navTheme')}>
                            {THEMES.map(({ id, Icon, key }) => (
                                <button key={id} type="button" role="radio" aria-checked={appTheme === id}
                                    className={appTheme === id ? 'is-on' : ''} onClick={() => setAppTheme(id)} title={t(key)}>
                                    <Icon size={13} /><span>{t(key)}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                <div className="pf-row">
                    <span className="pf-label">{t('navLook')}</span>
                    <div className="pf-seg" role="radiogroup" aria-label={t('navLook')}>
                        {[false, true].map((on) => (
                            <button key={String(on)} type="button" role="radio" aria-checked={lite === on}
                                className={lite === on ? 'is-on' : ''} onClick={() => pickLite(on)}>
                                <span>{t(on ? 'navLookLite' : 'navLookFull')}</span>
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {actions.length > 0 && (
                <div className="pf-group">
                    {actions.map(({ id, Icon, label, run }) => (
                        <button key={id} type="button" className="pf-item" onClick={run}>
                            <span className="pf-ico"><Icon size={15} /></span>
                            <span className="flex-1 truncate">{label}</span>
                            <ChevronRight size={15} className="pf-chev" />
                        </button>
                    ))}
                </div>
            )}

            <button type="button" className="pf-item pf-out" onClick={onLogout}>
                <span className="pf-ico"><LogOut size={15} /></span>
                <span className="flex-1">{t('logout')}</span>
            </button>
        </div>
    );
};

export default ProfileCard;
