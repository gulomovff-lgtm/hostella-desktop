import React from 'react';
import { Skeleton } from '../UI/Skeleton';
import './LoginScreen.css';

/**
 * Скелетон под экран входа (владелец 07.12.2026: «скелетон под логин, который подходит»).
 * Та же сетка, что у LoginScreen: слева зелёная стена с местом под эмблему, справа
 * стеклянная карточка формы — пока проверяется вход, экран не «прыгает» с серого каркаса
 * на совсем другой вид.
 */
const onWall = { background: 'rgba(255, 255, 255, 0.09)' };

const LoginSkeleton = () => (
    <div className="hl-root" role="status" aria-live="polite">
        <section className="hl-wall">
            <div style={{ display: 'grid', justifyItems: 'center', gap: 22 }}>
                <Skeleton className="rounded-full" style={{ ...onWall, width: 'min(34vw, 300px)', aspectRatio: '1' }} />
                <Skeleton className="rounded-full" style={{ ...onWall, width: 260, height: 26 }} />
            </div>
        </section>
        <section className="hl-side">
            <div className="hl-top">
                <Skeleton className="rounded-md" style={{ width: 110, height: 12 }} />
                <div className="hl-tools">
                    <Skeleton className="rounded-full" style={{ width: 78, height: 30 }} />
                    <Skeleton className="rounded-full" style={{ width: 58, height: 30 }} />
                </div>
            </div>
            <div className="hl-form-wrap">
                <div className="hl-greet">
                    <Skeleton className="rounded-md" style={{ width: 230, height: 11 }} />
                    <Skeleton className="rounded-lg" style={{ width: '62%', height: 52 }} />
                    <Skeleton className="rounded-lg" style={{ width: '44%', height: 52 }} />
                    <Skeleton className="rounded-md" style={{ width: '80%', height: 14, marginTop: 6 }} />
                </div>
                <div className="hl-form">
                    {[0, 1].map((i) => (
                        <div key={i} className="hl-field">
                            <Skeleton className="rounded-md" style={{ width: 70, height: 10 }} />
                            <Skeleton className="rounded-[14px]" style={{ width: '100%', height: 58 }} />
                        </div>
                    ))}
                    <Skeleton className="rounded-[14px]" style={{ width: '100%', height: 60, marginTop: 4 }} />
                </div>
            </div>
            <div className="hl-foot">
                <Skeleton className="rounded-md" style={{ width: 240, height: 10 }} />
            </div>
        </section>
        <span className="sr-only">Загрузка…</span>
    </div>
);

export default LoginSkeleton;
