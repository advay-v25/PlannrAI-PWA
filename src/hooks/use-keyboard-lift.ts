import { useLayoutEffect, useRef, type RefObject } from 'react';

/** About as an iPhone moves its keyboard. */
const MOVE = { duration: 250, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'forwards' } as const;
/** Between the foot and the keyboard. Without one, the foot stays clear of the line at the bottom of an iPhone instead. */
const GAP = 8;

interface Parts {
    /** Holds the other two. The room for the keyboard is its padding. */
    column: RefObject<HTMLElement | null>;
    /** Scrolls, and fills what the foot leaves. */
    thread: RefObject<HTMLElement | null>;
    foot: RefObject<HTMLElement | null>;
    /** Puts the thread where it should be scrolled to, after its height has changed. */
    settle: () => void;
}

/**
 * Lifts the foot of a page above the keyboard, and the end of the thread with it, in one movement.
 * Only `transform` and `clip-path` change on the way. The layout is made once: after going up, and before coming down.
 */
export function useKeyboardLift({ column, thread, foot, settle }: Parts, keyboard: number) {
    const room = useRef(0);
    const running = useRef<Animation[]>([]);

    useLayoutEffect(() => {
        const [all, list, end] = [column.current, thread.current, foot.current];
        if (!all || !list || !end) return;

        const place = (px: number) => {
            room.current = px;
            all.style.paddingBottom = px ? `${px}px` : '';
            settle();
            return list.lastElementChild!.getBoundingClientRect().bottom;
        };
        const stop = () => {
            running.current.forEach(a => a.cancel());
            running.current = [];
        };

        const below = parseFloat(getComputedStyle(end).paddingBottom);
        const target = keyboard && Math.max(0, keyboard - below + GAP);
        const lifted = room.current - new DOMMatrix(getComputedStyle(end).transform).m42;
        stop();
        if (Math.abs(target - lifted) < 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
            place(target);
            return;
        }

        const [low, high] = target > lifted ? [lifted, target] : [target, lifted];
        // Measured in the layout that is there now first, and left in the lower one
        const [first, second] = target > lifted ? [place(low), place(high)] : [place(high), place(low)];
        if (target > lifted) place(low);
        /** How much of the way the messages go along: all of it at the end of a chat, none when someone reads further up. */
        const share = Math.min(1, Math.abs(second - first) / (high - low));

        const at = (px: number) => ({ transform: `translateY(${-(px - low)}px)` });
        const listAt = (px: number) => ({ transform: `translateY(${-(px - low) * share}px)`, clipPath: `inset(0 0 ${(px - low) * (1 - share)}px 0)` });
        running.current = [
            end.animate([at(lifted), at(target)], MOVE),
            list.animate([listAt(lifted), listAt(target)], MOVE),
        ];
        running.current[0].onfinish = () => {
            stop();
            place(target);
        };
    }, [keyboard, column, thread, foot, settle]);
}
