import React from 'react';
import { Wifi, WifiOff, Search, Minus, Square, X } from 'lucide-react';
import TRANSLATIONS from '../../constants/translations';
import { APP_VERSION } from '../../constants/config';
import HostelSegmented from './HostelSegmented';
import shaleWordGreen from '../Chalet/assets/shale-wordmark-green.png';
import shaleWordCream from '../Chalet/assets/shale-wordmark-cream.png';

const TopBar = ({ isOnline, onOpenSearch, lang,
    selectedHostelFilter, hostels, availableHostels, setSelectedHostelFilter,
    hasUpdate = false, updateDownloaded = false, chaletMode = false }) => {
    const t = (k) => TRANSLATIONS[lang]?.[k] ?? k;
    const btnBase = { transition: 'all 0.15s', cursor: 'pointer' };

    const handleMinimize = () => window.electronAPI?.minimize();
    const handleMaximize = () => window.electronAPI?.maximize();
    const handleClose = () => window.electronAPI?.close();
    return (
        <div className="lg-glass lg-bar lg-top flex-shrink-0 hidden md:flex" style={{WebkitAppRegion:'drag', zIndex: 2}}>
            <style>{`
                /* Hover через CSS вместо onMouseOver-мутаций */
                .tb-win:hover{background:rgba(255,255,255,0.1)!important;color:#fff!important}
                .tb-close:hover{background:#dc2626!important;color:#fff!important}
            `}</style>
            {/* Три части: слева логотип | связь, по центру филиал, справа поиск, версия и кнопки окна */}
            <div className="grid items-center pl-5 pr-2 gap-4 w-full" style={{height: 54, gridTemplateColumns:'1fr auto 1fr'}}>

                <div className="flex items-center gap-3 min-w-0">
                    {/* Logo mark */}
                    <div className="shrink-0 flex items-center gap-2" style={{WebkitAppRegion:'no-drag'}}>
                        {/* В шале — надпись SHALEUZ с сайта шале (владелец 05.12.2026): зелёная в светлой теме, кремовая в тёмной */}
                        {chaletMode ? <>
                            <img src={shaleWordGreen} alt="SHALEUZ" className="tb-shale-g h-[22px] w-auto shrink-0"/>
                            <img src={shaleWordCream} alt="" className="tb-shale-c h-[22px] w-auto shrink-0"/>
                        </> : <>
                            <div className="w-7 h-7 rounded-lg overflow-hidden shrink-0">
                                <img src="https://hostella.uz/logo.png" alt="H" className="w-full h-full object-cover"/>
                            </div>
                            <span className="text-sm font-black text-white tracking-tight">Hostella</span>
                        </>}
                    </div>
                    <div className="w-px h-5 shrink-0" style={{background:'currentColor', color:'var(--nav-muted)', opacity:0.3}}/>
                    <div className="flex items-center justify-center shrink-0" style={{WebkitAppRegion:'no-drag'}} title={isOnline ? t('online') : t('offline')}>
                        {isOnline ? <Wifi size={15} style={{color:'#2f7a80'}}/> : <WifiOff size={15} style={{color:'#cc4646'}}/>}
                    </div>
                    <div className="flex-1 self-stretch" style={{WebkitAppRegion:'drag'}}/>
                </div>

                {/* Филиал — по центру, компактный переключатель (тот же, что на телефоне) */}
                <div className="flex justify-center" style={{WebkitAppRegion:'no-drag'}}>
                    {availableHostels?.length > 0 && (
                        <HostelSegmented size="sm" ids={availableHostels} value={selectedHostelFilter} onChange={setSelectedHostelFilter} lang={lang} hostels={hostels}/>
                    )}
                </div>

                <div className="flex items-center justify-end gap-1.5 min-w-0">
                <div className="flex-1 self-stretch" style={{WebkitAppRegion:'drag'}}/>
                {/* Справа: поиск (только лупа), версия */}
                <div className="flex items-center gap-1.5 shrink-0" style={{WebkitAppRegion:'no-drag'}}>
                    <button onClick={onOpenSearch} title={`${t('tbSearchTip')} (Ctrl+K)`} aria-label={t('search').replace('...','').trim()}
                        className="tb-win flex items-center justify-center"
                        style={{...btnBase, width:32, height:32, background:'transparent', border:'none', borderRadius:8, color:'var(--nav-muted)', outline:'none'}}>
                        <Search size={16}/>
                    </button>
                    {/* Версия приложения — видна всегда, в том числе кассиру */}
                    <div title={updateDownloaded ? t('tbUpdateReady') : (hasUpdate ? t('tbUpdateLoading') : t('hsVersion'))}>
                        <span className="tb-ver" style={{fontSize:10, fontWeight:700, letterSpacing:'0.02em', padding:'2px 7px', borderRadius:6,
                            background: updateDownloaded ? 'rgba(47,122,128,0.14)' : hasUpdate ? 'rgba(232,140,64,0.14)' : 'transparent',
                            color: updateDownloaded ? '#276a70' : hasUpdate ? '#cc7128' : 'var(--nav-muted)'}}>
                            v{APP_VERSION}{(hasUpdate || updateDownloaded) ? ' ↑' : ''}
                        </span>
                    </div>
                    <div className="w-px h-5 mx-1" style={{background:'currentColor', color:'var(--nav-muted)', opacity:0.25}}/>
                </div>

                {/* Window controls */}
                <div className="flex items-center gap-1 shrink-0" style={{WebkitAppRegion:'no-drag'}}>
                    <button onClick={handleMinimize} aria-label={t('tbMinimize')} className="tb-win p-2 transition-colors"
                        style={{background:'transparent', border:'none', borderRadius:8, color:'var(--nav-muted)', cursor:'pointer', outline:'none', transition:'all .15s'}}
                        title={t('msCollapse')}>
                        <Minus size={18}/>
                    </button>
                    <button onClick={handleMaximize} aria-label={t('tbMaximize')} className="tb-win p-2 transition-colors"
                        style={{background:'transparent', border:'none', borderRadius:8, color:'var(--nav-muted)', cursor:'pointer', outline:'none', transition:'all .15s'}}
                        title={t('psExpand')}>
                        <Square size={16}/>
                    </button>
                    <button onClick={handleClose} aria-label={t('tbCloseWin')} className="tb-close p-2 transition-colors"
                        style={{background:'transparent', border:'none', borderRadius:8, color:'var(--nav-muted)', cursor:'pointer', outline:'none', transition:'all .15s'}}
                        title={t('close')}>
                        <X size={18}/>
                    </button>
                </div>
                </div>
            </div>
        </div>
    );
};

export default TopBar;
