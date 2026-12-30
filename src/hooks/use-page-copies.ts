import { useCallback, useEffect } from 'react';
import { format } from 'date-fns';
import { ALWAYS_DRAWN, copyPage, keepCopy } from '@/lib/page-copies';

/** Opened, a page fills in for a moment. Then the first copy is made, and tried again while it is still loading. */
const FIRST_MS = 1500;
const TRIES = 8;

/** Until the browser has nothing else to do, or this long at most. */
export const idle = (most = 3000) => new Promise<void>(resolve => {
    if (typeof window.requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: most });
    else setTimeout(resolve, 50);
});

export const today = () => format(new Date(), 'yyyy-MM-dd');

/**
 * Keeps how the open page looks, for the previews in the menu. `take` makes a fresh copy: the mouse is in the menu, so
 * the page may be left soon. Both wait until the browser has nothing else to do. The calendar is never copied.
 */
export function usePageCopies(href: string | null, look: string) {
    const take = useCallback((onFail?: () => void) => {
        let isWanted = !!href && href !== ALWAYS_DRAWN;
        const isOpen = () => isWanted && location.pathname === href;
        void idle().then(async () => {
            const root = document.querySelector<HTMLElement>('.page-scroll');
            if (!href || !root || !isOpen()) return;
            const copy = await copyPage(root, today(), look, idle, isOpen);
            if (!isOpen()) return;
            if (copy) keepCopy(href, copy);
            else onFail?.();
        });
        return () => { isWanted = false; };
    }, [href, look]);

    useEffect(() => {
        let stop = () => {}, tries = 0;
        const later = () => {
            if (tries++ >= TRIES) return;
            const timer = setTimeout(() => { stop = take(later); }, FIRST_MS);
            stop = () => clearTimeout(timer);
        };
        later();
        return () => stop();
    }, [take]);

    return take;
}
