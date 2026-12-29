/** A page goes into the logo, or comes out of it: every part travels between its own place and one point. */

export interface Flight {
    done: Promise<void>;
    /** Everything is at its end at once. */
    finish: () => void;
    /** Back to how it was before, without a trace. */
    clear: () => void;
}

const MOST_PARTS = 25;

export const isCalm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** What can be seen of these, at most 25. What is off the screen does not move. */
export function onScreen(elements: Iterable<Element>): HTMLElement[] {
    return [...elements].filter((el): el is HTMLElement => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
    }).slice(0, MOST_PARTS);
}

/** Where a part is from the point, how small it gets there and how far it turns. `far` is from 0, close by, to 1, in a corner. */
export function pathOf(box: { left: number; top: number; width: number; height: number }, point: { x: number; y: number }, reach: number) {
    const dx = point.x - (box.left + box.width / 2), dy = point.y - (box.top + box.height / 2);
    const far = Math.min(1, Math.hypot(dx, dy) / reach);
    return { dx, dy, far, scale: Math.max(0.015, 14 / Math.max(box.width, box.height)), turn: (dx > 0 ? 1 : -1) * (14 + far * 16) };
}

/**
 * Moves the parts into the point or out of it. Only `translate`, `rotate`, `scale` and `opacity`, which come on top of a
 * `transform` that a part may have itself. Everything is measured once, before anything starts.
 */
export function fly(parts: HTMLElement[], point: { x: number; y: number }, way: 'in' | 'out'): Flight {
    const isIn = way === 'in';
    const reach = Math.hypot(innerWidth, innerHeight) / 2;
    const paths = parts.map(part => pathOf(part.getBoundingClientRect(), point, reach));
    // Glass and large shadows would be worked out again for every picture
    for (const part of parts) part.classList.add('is-flying');

    const animations = parts.map((part, i) => {
        if (isCalm()) return part.animate(isIn ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1 }], { duration: 180, fill: 'both' });
        const { dx, dy, far, scale, turn } = paths[i];
        const here = { translate: '0px 0px', rotate: '0deg', scale: '1', opacity: 1 };
        const near = { translate: `${dx * 0.86}px ${dy * 0.86}px`, rotate: `${turn * 0.8}deg`, scale: String(scale + 0.12), opacity: 1, offset: isIn ? 0.88 : 0.12 };
        const there = { translate: `${dx}px ${dy}px`, rotate: `${turn}deg`, scale: String(scale), opacity: 0 };
        return part.animate(isIn ? [here, near, there] : [there, near, here], {
            duration: isIn ? 540 : 640,
            // What is close goes in first, and comes out first
            delay: isIn ? far * 160 : 30 + far * 150,
            easing: isIn ? 'cubic-bezier(0.62, 0.02, 0.86, 0.4)' : 'cubic-bezier(0.14, 0.86, 0.24, 1)',
            fill: 'both',
        });
    });

    const land = () => { for (const part of parts) part.classList.remove('is-flying'); };
    return {
        done: Promise.all(animations.map(a => a.finished)).then(() => { if (!isIn) land(); }, () => {}),
        finish: () => { for (const a of animations) a.finish(); },
        clear: () => { land(); for (const a of animations) a.cancel(); },
    };
}
