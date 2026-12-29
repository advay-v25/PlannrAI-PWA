import { useCallback, useEffect } from 'react';
import { format } from 'date-fns';
import { copyPage, keepCopy } from '@/lib/page-copies';

/** Opened, a page fills in for a moment. Then the first copy is made, and tried again while it is still loading. */
const FIRST_MS = 1500;
const TRIES = 8;

const whenIdle = (work: () => void) => {
    if (!window.requestIdleCallback) {
        const timer = setTimeout(work, 50);
        return () => clearTimeout(timer);
    }
    const id = requestIdleCallback(work);
    return () => cancelIdleCallback(id);
};

export const today = () => format(new Date(), 'yyyy-MM-dd');

/**
 * Keeps how the open page looks, for the previews in the menu. `take` makes a fresh copy: the mouse is in the menu, so
 * the page may be left soon. Both wait until the browser has nothing else to do.
 */
export function usePageCopies(href: string | null, look: string) {
    const take = useCallback((onLoading?: () => void) => whenIdle(() => {
        const root = document.querySelector<HTMLElement>('.page-scroll');
        if (!href || !root || location.pathname !== href) return;
        const copy = copyPage(root, today(), look);
        if (copy) keepCopy(href, copy);
        else onLoading?.();
    }), [href, look]);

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
