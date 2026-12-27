import { useEffect, useState } from 'react';

/** Less than this is a bar of the browser and not a keyboard. */
const LOWEST_KEYBOARD = 120;

/**
 * Where a window that fills the screen has to be while a keyboard is open on a phone: an iPhone
 * lays it over the page and leaves everything `fixed` as it was, partly behind it. Undefined
 * without a keyboard.
 */
export function useAboveKeyboard(): { top: number; bottom: number } | undefined {
    const [place, setPlace] = useState<{ top: number; bottom: number }>();

    useEffect(() => {
        const seen = window.visualViewport;
        if (!seen) return;
        const measure = () => {
            const bottom = Math.round(document.documentElement.clientHeight - seen.offsetTop - seen.height);
            const top = Math.max(0, Math.round(seen.offsetTop));
            // Zoomed in it is smaller too
            const isKeyboard = seen.scale < 1.05 && top + bottom > LOWEST_KEYBOARD;
            setPlace(old => {
                if (!isKeyboard) return undefined;
                return old?.top === top && old.bottom === bottom ? old : { top, bottom: Math.max(0, bottom) };
            });
        };
        measure();
        seen.addEventListener('resize', measure);
        seen.addEventListener('scroll', measure);
        return () => {
            seen.removeEventListener('resize', measure);
            seen.removeEventListener('scroll', measure);
        };
    }, []);

    return place;
}
