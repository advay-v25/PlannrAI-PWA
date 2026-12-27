'use client';

import { useEffect, useState } from 'react';

const OFTEN = 250;

/** Is something else open, over the middle of the screen or where a card would go? Few of the app's own dialogs say what they are. */
function hasDialog(): boolean {
    const spots = [[innerWidth / 2, innerHeight / 2], [innerWidth - Math.min(200, innerWidth / 2), innerHeight - 160]];
    return spots.some(([x, y]) => document.elementsFromPoint(x, y).some(el => {
        if (el.closest('[data-review-prompt]')) return false;
        if (el.closest('dialog[open], [role="dialog"], [role="alertdialog"]')) return true;
        for (let e: Element | null = el; e; e = e.parentElement) {
            const { position, zIndex } = getComputedStyle(e);
            const { width, height } = e.getBoundingClientRect();
            if (position === 'fixed' && Number(zIndex) > 0 && width >= innerWidth / 4 && height >= innerHeight / 2) return true;
        }
        return false;
    }));
}

/** Writing something. On a phone an empty field counts too, because the keyboard is open. */
function isTyping(): boolean {
    const el = document.activeElement;
    if (el instanceof HTMLElement && el.isContentEditable) return true;
    const isField = el instanceof HTMLTextAreaElement
        || (el instanceof HTMLInputElement && !/^(radio|checkbox|button|submit|range|color|file)$/.test(el.type));
    return isField && (el.value !== '' || matchMedia('(pointer: coarse)').matches);
}

/** Something long that was left half written in the coach reaches up to where the card would go. */
const hasDraft = () => matchMedia('(pointer: coarse)').matches
    && [...document.querySelectorAll('textarea')].some(field => field.value !== '' && field.offsetHeight > 60);

/** Would a card be in the way now? Only looks while `isAsked`, and says yes until it has looked. */
export function useIsBusy(isAsked: boolean): boolean {
    const [isBusy, setIsBusy] = useState(true);
    useEffect(() => {
        if (!isAsked) return;
        const id = setInterval(() => setIsBusy(hasDialog() || isTyping() || hasDraft()), OFTEN);
        return () => {
            clearInterval(id);
            setIsBusy(true);
        };
    }, [isAsked]);
    return isBusy;
}
