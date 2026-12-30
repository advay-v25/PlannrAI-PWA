'use client';

import { useEffect, useRef } from 'react';

/** Away for a shorter time, nothing much can have changed. */
export const AWAY_MS = 20_000;

/** Runs when someone comes back to this tab. In the meantime they may have changed something in another one, or on their phone. */
export function useComeBack(onBack: () => void) {
    const latest = useRef(onBack);
    useEffect(() => { latest.current = onBack; });

    useEffect(() => {
        let left = document.hidden ? Date.now() : Infinity;
        const look = () => {
            if (document.hidden) { left = Date.now(); return; }
            const isDue = Date.now() - left > AWAY_MS;
            left = Infinity;
            if (isDue && navigator.onLine !== false) latest.current();
        };
        document.addEventListener('visibilitychange', look);
        return () => document.removeEventListener('visibilitychange', look);
    }, []);
}
