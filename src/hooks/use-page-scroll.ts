import { useEffect, useLayoutEffect, useRef } from 'react';

/** How long a page that is come back to may take to be as tall as it was. */
const PATIENCE = 3000;

/** For each entry in the history, how far its page was scrolled. */
const places = new Map<string, number>();

/** In the state of an entry in the history, next to what Next has there. */
const KEY = '__scroll';
const keyOf = (): string | undefined => window.history.state?.[KEY];
const mark = (key: string) => window.history.replaceState({ ...window.history.state, [KEY]: key }, '');

/**
 * On a phone the long pages scroll the document. A page that is gone to starts at its top, and "back" returns
 * to where one was, also when the page first has to load again.
 */
export function usePageScroll(pathname: string | null) {
    const isBack = useRef(false);
    const here = useRef<string | null>(null);

    useEffect(() => {
        const onBack = () => { isBack.current = true; };
        // Only what someone scrolls counts, and not what happens while one page makes way for another
        const onScroll = () => {
            if (!here.current) return;
            // Next writes over the state when a page changes its own address
            if (!keyOf()) mark(here.current);
            if (keyOf() === here.current) places.set(here.current, window.scrollY);
        };
        window.addEventListener('popstate', onBack);
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            window.removeEventListener('popstate', onBack);
            window.removeEventListener('scroll', onScroll);
        };
    }, []);

    useLayoutEffect(() => {
        const cameBack = isBack.current;
        const isFirst = here.current === null;
        isBack.current = false;
        here.current = keyOf() ?? Math.random().toString(36).slice(2);
        if (!keyOf()) mark(here.current);
        // The browser does it for a page that is opened or loaded again
        if (isFirst) return;
        const top = cameBack ? places.get(here.current) ?? 0 : 0;
        const go = () => window.scrollTo({ top, behavior: 'instant' });
        go();
        if (top === 0) return;

        const isThere = () => window.scrollY >= top - 1;
        const stop = () => { clearTimeout(timer); watcher.disconnect(); window.removeEventListener('touchstart', stop); window.removeEventListener('wheel', stop); };
        const watcher = new ResizeObserver(() => { go(); if (isThere()) stop(); });
        const timer = setTimeout(stop, PATIENCE);
        watcher.observe(document.body);
        window.addEventListener('touchstart', stop, { passive: true });
        window.addEventListener('wheel', stop, { passive: true });
        return stop;
    }, [pathname]);
}
