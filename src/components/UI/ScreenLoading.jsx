import React from 'react';
import { ScreenSkeleton } from './Skeleton';

/**
 * Загрузка на месте экрана — каркас-скелетон (UI/Skeleton.jsx). Появляется с короткой
 * задержкой (.screen-loading в index.css), чтобы быстрые переключения не мигали.
 */
const ScreenLoading = ({ text }) => <ScreenSkeleton text={text} />;

export default ScreenLoading;
