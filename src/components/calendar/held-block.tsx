'use client';

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

export interface Point { x: number; y: number }
/** A place on the screen, as if the block there had not grown under the mouse. */
export interface Place { left: number; top: number; width: number; height: number }

/** Where an element is. It grows evenly to all sides, so its middle is always right. */
export function placeOf(element: HTMLElement): Place {
    const { left, top, width, height } = element.getBoundingClientRect();
    const [ownWidth, ownHeight] = [element.offsetWidth, element.offsetHeight];
    return { left: left + (width - ownWidth) / 2, top: top + (height - ownHeight) / 2, width: ownWidth, height: ownHeight };
}

interface HeldBlockProps {
    /** Where the block was when it was taken, and the point it was taken at. */
    from: Place;
    grabbedAt: Point;
    /** Where the mouse or finger is now. */
    pointer: RefObject<Point>;
    /** The place it goes to once it is let go. Null while it is held. */
    target: (() => HTMLElement | null) | null;
    onLanded: () => void;
    /** The calendar's own colours, which stand on an element that this is not in. */
    look: HTMLElement | null;
    className: string;
    children: ReactNode;
}

const GLIDE = { duration: 160, easing: 'cubic-bezier(0.2, 0, 0, 1)' };

/**
 * The block that is being moved, under the mouse or finger. Only something to look at: what is
 * measured is the block in the grid, so this cannot change where one lands. It is outside the
 * calendar, because nothing in there can get over the names of the days and out of a day that is past.
 */
export function HeldBlockCard({ from, grabbedAt, pointer, target, onLanded, look, className, children }: HeldBlockProps) {
    const ref = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const card = ref.current;
        if (!card || target) return;
        const follow = () => {
            card.style.transform = `translate3d(${pointer.current.x - grabbedAt.x}px, ${pointer.current.y - grabbedAt.y}px, 0)`;
        };
        const onMouse = (e: MouseEvent) => { pointer.current = { x: e.clientX, y: e.clientY }; follow(); };
        const onTouch = ({ touches: [touch] }: TouchEvent) => {
            if (!touch) return;
            pointer.current = { x: touch.clientX, y: touch.clientY };
            follow();
        };
        follow();
        window.addEventListener('mousemove', onMouse);
        window.addEventListener('touchmove', onTouch, { passive: true });
        return () => {
            window.removeEventListener('mousemove', onMouse);
            window.removeEventListener('touchmove', onTouch);
        };
    }, [target, pointer, grabbedAt]);

    const landed = useRef(onLanded);
    useLayoutEffect(() => { landed.current = onLanded; });
    useLayoutEffect(() => {
        const card = ref.current;
        if (!card || !target) return;
        const to = target();
        // Its new place is not on the screen, for example on another day than the one that is shown
        if (!to || matchMedia('(prefers-reduced-motion: reduce)').matches) return landed.current();
        const now = card.getBoundingClientRect();
        const px = ({ left, top, width, height }: Place) => ({ left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, transform: 'none' });
        const glide = card.animate([{ ...px(now), opacity: 0.85 }, { ...px(placeOf(to)), opacity: 1 }], { ...GLIDE, fill: 'forwards' });
        glide.onfinish = () => landed.current();
        return () => glide.cancel();
    }, [target]);

    return createPortal(
        <div
            ref={node => {
                if (!node || !look) return;
                node.className = look.className;
                node.style.cssText = look.style.cssText;
            }}
            aria-hidden="true"
        >
            <div ref={ref} data-held-block className={className}
                style={{ position: 'fixed', zIndex: 60, pointerEvents: 'none', opacity: 0.85, willChange: 'transform', ...from }}>
                {children}
            </div>
        </div>,
        document.body
    );
}
