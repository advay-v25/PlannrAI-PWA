'use client';

import { createContext, useContext, useLayoutEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { cn } from '@/lib/utils';

/** Colours of its own for the bar. */
interface Look { className?: string; style?: CSSProperties }

const Bar = createContext<{ slot: HTMLElement | null; setLook: (look: Look | null) => void }>({ slot: null, setLook: () => {} });

/**
 * What a page puts at the right of the bar at the top, on a phone. `look` has to be the same object
 * for as long as it does not change.
 */
export function PhoneBarActions({ look, children }: { look?: Look; children: ReactNode }) {
    const { slot, setLook } = useContext(Bar);
    useLayoutEffect(() => {
        setLook(look ?? {});
        return () => setLook(null);
    }, [look, setLook]);
    return slot && createPortal(children, slot);
}

/** The bar at the top of every page on a phone, and the page under it. The menu's button lies over its left end. */
export function PhoneBar({ hasMenu, children }: { hasMenu: boolean; children: ReactNode }) {
    const [slot, setSlot] = useState<HTMLElement | null>(null);
    /** Null when the page has nothing in the bar. */
    const [look, setLook] = useState<Look | null>(null);

    return (
        <Bar value={{ slot, setLook }}>
            <header
                className={cn("md:hidden shrink-0 pt-[calc(env(safe-area-inset-top)+6px)] pb-1.5 px-2.5 flex items-center gap-2 border-b border-[var(--glass-border)] bg-[var(--color-bg-secondary)]/50 backdrop-blur-md z-20", look?.className)}
                style={look?.style}
            >
                {hasMenu && <span className="w-[38px] shrink-0" />}
                <Image src="/logo.png" alt="" width={24} height={24} className="rounded-md shrink-0" />
                <span className={cn("font-bold text-[15px] leading-[38px] tracking-tight text-[var(--text-primary)]", look && "max-[359.9px]:hidden")}>PlannrAI</span>
                <div ref={setSlot} className="ml-auto flex items-center gap-1.5" />
            </header>
            {children}
        </Bar>
    );
}
