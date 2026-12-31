'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { chatDay } from '@/lib/coach/wording';
import { cn } from '@/lib/utils';

/** How long it stays after the scrolling, over messages of today. */
const STAYS_MS = 2000;
/** Where the pill ends, from the top of the messages, and a little more. A note that is up there says it already. */
const REACH = 44;

export const localDate = (at: number) => new Date(at).toLocaleDateString('en-CA');
export const whenSaid = (at: number, today: string) =>
    `${chatDay(localDate(at), today)} ${new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;

/**
 * When the message at the top of the screen was sent. It lies over the chat, and only this part is drawn while it
 * scrolls. For screen readers the notes between the messages say the same.
 * The messages are found by `data-at`, and the notes by `data-note`.
 */
export function ChatWhen({ thread, today, isThere, count, className }: {
    thread: RefObject<HTMLDivElement | null>; today: string; isThere: boolean; count: number; className?: string;
}) {
    const [at, setAt] = useState(0);
    const [isUp, setIsUp] = useState(true);
    const [isSaid, setIsSaid] = useState(true);
    const look = useRef(() => {});

    useEffect(() => {
        const el = thread.current;
        if (!el || !isThere) return;
        let frame = 0, timer: ReturnType<typeof setTimeout> | undefined;
        /** The scrolling is the user's own, and not that of a new message. */
        let isTheirs = false;
        const rest = () => {
            clearTimeout(timer);
            timer = setTimeout(() => { isTheirs = false; setIsUp(false); }, STAYS_MS);
        };
        const see = () => {
            frame = 0;
            const top = el.getBoundingClientRect().top;
            const rows = el.querySelectorAll<HTMLElement>('[data-at]');
            // The first one that ends below the top edge
            let low = 0, high = rows.length;
            while (low < high) {
                const middle = (low + high) >> 1;
                if (rows[middle].getBoundingClientRect().bottom > top + 12) high = middle; else low = middle + 1;
            }
            const isNoteAt = (row?: HTMLElement) => {
                const note = row?.querySelector('[data-note]')?.getBoundingClientRect();
                return !!note && note.bottom > top;
            };
            const next = rows[low + 1]?.querySelector('[data-note]')?.getBoundingClientRect();
            setAt(Number(rows[low]?.dataset.at) || 0);
            setIsSaid(isNoteAt(rows[low]) || (!!next && next.top < top + REACH));
        };
        look.current = () => { frame ||= requestAnimationFrame(see); };
        const theirs = () => { isTheirs = true; };
        const scrolled = () => {
            look.current();
            if (isTheirs) { setIsUp(true); rest(); }
        };
        const size = new ResizeObserver(() => look.current());
        size.observe(el);
        if (el.firstElementChild) size.observe(el.firstElementChild);
        const inputs = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const;
        for (const input of inputs) el.addEventListener(input, theirs, { passive: true });
        el.addEventListener('scroll', scrolled, { passive: true });
        setIsUp(true);
        look.current();
        rest();
        return () => {
            cancelAnimationFrame(frame);
            clearTimeout(timer);
            size.disconnect();
            for (const input of inputs) el.removeEventListener(input, theirs);
            el.removeEventListener('scroll', scrolled);
        };
    }, [thread, isThere]);
    useEffect(() => { look.current(); }, [count]);

    if (!isThere || !at) return null;
    // Of another day it stays, for that is when it is not clear
    const isShown = !isSaid && (isUp || localDate(at) !== today);
    return (
        <div aria-hidden="true" className={cn('relative z-10 h-0 pointer-events-none flex justify-center', className)}>
            <span data-when className={cn('chat-when mt-2 max-md:mt-1.5 h-fit whitespace-nowrap', isShown ? 'opacity-100' : 'opacity-0', !isSaid && 'transition-opacity duration-200')}>
                {whenSaid(at, today)}
            </span>
        </div>
    );
}
