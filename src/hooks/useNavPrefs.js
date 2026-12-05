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

    // Flag to skip writing back to Firestore when an update came FROM Firestore
    const skipSaveRef = useRef(false);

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
                skipSaveRef.current = true;
                setPrefs(merged);
            }
        }, () => {
            // Firestore error — fall back to localStorage only
        });

        return () => unsubscribe();
    }, [userId]); // eslint-disable-line

    const save = (patch) => {
        setPrefs(prev => {
            const next = { ...prev, ...patch };
            try { if (userId) localStorage.setItem(KEY(userId), JSON.stringify(next)); } catch {}
            // Sync to Firestore (skip if this update was triggered by Firestore itself)
            if (userId && !skipSaveRef.current) {
                setDoc(fsDocRef(userId), { navPrefs: next }, { merge: true }).catch(() => {});
            }
            skipSaveRef.current = false;
            return next;
        });
    };

    return [prefs, save];
}
