'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { scrollerOf } from '@/lib/scroller';

/** Opens the one around it, which would hide again what was opened. */
const Around = createContext(() => {});

/**
 * Around what comes later, such as the text of the AI. It may be longer or shorter than what held its place, and still
 * nothing on the screen moves by itself: below the screen it takes the room it needs, above it the page is scrolled
 * along, and in sight it keeps the height it had. What does not fit then is one tap away.
 */
export function Steady({ children }: { children: ReactNode }) {
    const outer = useRef<HTMLDivElement>(null);
    const inner = useRef<HTMLDivElement>(null);
    const openAround = useContext(Around);
    const [isCut, setIsCut] = useState(false);
    const [isOpen, setIsOpen] = useState(false);

    useEffect(() => {
        const box = outer.current, content = inner.current, scroller = scrollerOf(box);
        if (!box || !content || !scroller || isOpen) return;
        let { width, height } = content.getBoundingClientRect();
        // Told before anything is drawn
        const sizes = new ResizeObserver(() => {
            const next = content.getBoundingClientRect();
            const before = height, isTurned = Math.abs(next.width - width) > 1;
            ({ width, height } = next);
            if (isTurned) {
                box.style.height = '';
                setIsCut(false);
                return;
            }
            if (Math.abs(next.height - before) < 1) return;
            const held = box.style.height ? parseFloat(box.style.height) : before;
            const view = scroller === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
            const { top } = box.getBoundingClientRect();
            if (top >= view.bottom) box.style.height = '';
            else if (top + held <= view.top) {
                box.style.height = '';
                scroller.scrollTop += next.height - held;
            } else {
                box.style.height = `${held}px`;
                setIsCut(next.height > held + 1);
            }
        });
        sizes.observe(content);
        return () => sizes.disconnect();
    }, [isOpen]);

    const open = () => {
        if (outer.current) outer.current.style.height = '';
        setIsCut(false);
        setIsOpen(true);
        openAround();
    };
    return (
        <div ref={outer} className="relative [overflow-anchor:none]">
            <div className={isCut ? 'h-full overflow-hidden [mask-image:linear-gradient(#000_calc(100%-72px),transparent_calc(100%-28px))]' : undefined}>
                <div ref={inner}><Around.Provider value={open}>{children}</Around.Provider></div>
            </div>
            {isCut && (
                <button onClick={open} className="absolute bottom-0 left-1/2 -translate-x-1/2 h-9 px-4 whitespace-nowrap rounded-full bg-[var(--color-bg-primary)] border border-[var(--glass-border-hover)] text-sm font-medium text-[var(--text-primary)]">
                    Read on
                </button>
            )}
        </div>
    );
}
