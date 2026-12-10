import { useState, useEffect, useRef } from 'react';
import { doc, setDoc, onSnapshot } from 'firebase/firestore';
import { db, PUBLIC_DATA_PATH } from '../firebase';

const KEY = (uid) => `nav_prefs_v1_${uid}`;
const fsDocRef = (uid) => doc(db, ...PUBLIC_DATA_PATH, 'userPrefs', uid);

// Папки и свой порядок убраны (владелец 05.12.2026): меню разложено по постоянным категориям
// (Navigation.jsx, NAV_SECTIONS); из настроек остались скрытые пункты, место и ширина меню.
const DEFAULTS = { position: 'left', hidden: [],
    // Владелец 05.12.2026: меню как в Domus work — широкое (значок + подпись), сворачивается до значков.
    // Новый ключ, чтобы у всех, у кого сохранено старое 'compact', открылось широкое.
    navMenu: 'wide' };

// eslint-disable-next-line no-unused-vars -- роль оставлена в подписи: так зовут хук
const getRoleDefaults = (role) => ({ ...DEFAULTS });

export function useNavPrefs(userId, role) {
    const [prefs, setPrefs] = useState(() => {
        try {
            const raw = userId ? localStorage.getItem(KEY(userId)) : null;
            return raw ? { ...getRoleDefaults(role), ...JSON.parse(raw) } : getRoleDefaults(role);
        } catch { return getRoleDefaults(role); }
    });

    // Текущие настройки для save(): запись идёт вне setPrefs, чтобы не повторяться дважды.
    // Раньше тут был флаг «пропустить запись после снимка из базы» — он съедал первое
    // изменение после каждого снимка: место меню сохранялось только на компьютере, а база
    // при следующем входе возвращала старое («меню опять снизу», владелец 08.12.2026).
    // Снимок вызывает setPrefs напрямую, а не save(), так что петли записи нет и без флага.
    const prefsRef = useRef(prefs);
    prefsRef.current = prefs;

    // Re-read when userId changes (user switch) + subscribe to Firestore for cross-device sync
    useEffect(() => {
        if (!userId) {
            setPrefs(getRoleDefaults(role));
            return;
        }

        // Immediately apply localStorage cache while Firestore loads
        try {
            const raw = localStorage.getItem(KEY(userId));
            if (raw) setPrefs({ ...getRoleDefaults(role), ...JSON.parse(raw) });
        } catch {}

        const unsubscribe = onSnapshot(fsDocRef(userId), (snap) => {
            if (!snap.exists()) return;
            const data = snap.data();
            if (data?.navPrefs) {
                const merged = { ...getRoleDefaults(role), ...data.navPrefs };
                // Write to localStorage as offline cache
                try { localStorage.setItem(KEY(userId), JSON.stringify(data.navPrefs)); } catch {}
                setPrefs(merged);
            }
        }, () => {
            // Firestore error — fall back to localStorage only
        });

        return () => unsubscribe();
    }, [userId]); // eslint-disable-line

    const save = (patch) => {
        const next = { ...prefsRef.current, ...patch };
        prefsRef.current = next;
        setPrefs(next);
        if (!userId) return;
        try { localStorage.setItem(KEY(userId), JSON.stringify(next)); } catch {}
        setDoc(fsDocRef(userId), { navPrefs: next }, { merge: true }).catch(() => {});
    };

    return [prefs, save];
}
