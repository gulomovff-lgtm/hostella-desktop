import React from 'react';
import { BedDouble, Trees } from 'lucide-react';
import { HOSTEL_INFO, hostelName } from '../../constants/hostels.js';

/**
 * Переключатель филиала — один и тот же на компьютере (верхняя панель) и на
 * телефоне (над нижним меню). Владелец 05.12.2026: с тремя филиалами выбирать
 * стало неудобно — сегменты равной ширины, значок и цвет филиала, крупная зона
 * нажатия; стиль iOS — дорожка из стекла, выбранный сегмент «приподнят».
 */
const HostelSegmented = ({ ids = [], value, onChange, lang = 'ru', hostels, full = false, size }) => {
    // Выбранный филиал — светлое стекло, как выделение в Domus work (без анимации)
    return (
    <div role="tablist" aria-label="Филиал"
        className={`lg-seg ${size === 'sm' ? 'lg-seg-sm' : ''} ${full ? 'grid w-full' : 'inline-grid'}`}
        style={{ gridTemplateColumns: `repeat(${ids.length}, minmax(0, 1fr))` }}>
        {ids.map(hid => {
            const on = value === hid;
            const info = HOSTEL_INFO[hid];
            const Icon = info?.kind === 'chalet' ? Trees : BedDouble;
            return (
                <button key={hid} type="button" role="tab" aria-selected={on} aria-pressed={on}
                    onClick={() => !on && onChange(hid)}
                    className={`lg-seg-btn ${on ? 'is-on' : ''}`}
                    >
                    <Icon size={size === 'sm' ? 12 : 14} className="shrink-0" style={{ color: info?.color }}/>
                    {(() => {
                        const name = info ? hostelName(hid, lang) : (hostels?.[hid]?.name ?? hid);
                        // Узкая кнопка (телефон 320 px): «Хостел №1» → «№1», чтобы не было «Хосте…»
                        const short = String(name).replace(/^(Хостел|Hostel|Xostel)\s*/i, '') || name;
                        return (<>
                            <span className="lg-seg-full truncate">{name}</span>
                            {short !== name && <span className="lg-seg-short truncate">{short}</span>}
                        </>);
                    })()}
                </button>
            );
        })}
    </div>
    );
};

export default HostelSegmented;
