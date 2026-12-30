'use client';

import { useEffect, useRef } from 'react';
import { format } from 'date-fns';

const LOOK_MS = 30_000;

/** Remembers the day, and says once when it is another one. */
export function dayWatch(day = format(new Date(), 'yyyy-MM-dd')) {
    return (now = format(new Date(), 'yyyy-MM-dd')): string | null => {
        if (now === day) return null;
        const before = day;
        day = now;
        return before;
    };
}

/**
 * Runs when a new day has started since the page was opened: as someone comes back to the app,
 * and with `whileOpen` also at midnight. It is given the day that is over.
 */
export function useNewDay(onNewDay: (before: string) => void, whileOpen = false) {
    const latest = useRef(onNewDay);
    useEffect(() => { latest.current = onNewDay; });

    useEffect(() => {
        const passed = dayWatch();
        const look = () => {
            if (document.visibilityState !== 'visible') return;
            const before = passed();
            if (before) latest.current(before);
        };
        document.addEventListener('visibilitychange', look);
        const timer = whileOpen ? setInterval(look, LOOK_MS) : undefined;
        return () => {
            document.removeEventListener('visibilitychange', look);
            clearInterval(timer);
        };
    }, [whileOpen]);
}
