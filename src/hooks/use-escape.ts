'use client';

import { useEffect, useRef } from 'react';

type Close = () => void;

/** The windows that are open, the last one on top. */
const open: Close[] = [];

/** Escape closes the one on top, unless the key was for something else. True when it closed one. */
export function closeTop(e: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'isComposing'>, isAsking: boolean): boolean {
    // A question of the browser's own kind lies above everything and closes itself
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || isAsking || open.length === 0) return false;
    open[open.length - 1]();
    return true;
}

export function putOnTop(close: Close): Close {
    open.push(close);
    return () => { open.splice(open.indexOf(close), 1); };
}

const onKeyDown = (e: KeyboardEvent) => {
    if (closeTop(e, !!document.querySelector('dialog[open]'))) e.preventDefault();
};

/** Escape closes a window, the same way as its cross does. */
export function useEscape(onClose: Close | undefined, isOpen = true) {
    const latest = useRef(onClose);
    useEffect(() => { latest.current = onClose; });

    useEffect(() => {
        if (!isOpen) return;
        if (open.length === 0) document.addEventListener('keydown', onKeyDown);
        const takeOff = putOnTop(() => latest.current?.());
        return () => {
            takeOff();
            if (open.length === 0) document.removeEventListener('keydown', onKeyDown);
        };
    }, [isOpen]);
}
