'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';

const Slot = createContext<HTMLElement | null>(null);

/** What a page puts at the right of the bar at the top, on a phone. */
export function PhoneBarActions({ children }: { children: ReactNode }) {
    const slot = useContext(Slot);
    return slot && createPortal(children, slot);
}

/** The bar at the top of every page on a phone, and the page under it. The menu's button lies over its left end. */
export function PhoneBar({ hasMenu, children }: { hasMenu: boolean; children: ReactNode }) {
    const [slot, setSlot] = useState<HTMLElement | null>(null);

    return (
        <Slot value={slot}>
            <header className="md:hidden shrink-0 pt-[calc(env(safe-area-inset-top)+6px)] pb-1.5 px-2.5 flex items-center gap-2 border-b border-[var(--glass-border)] bg-[var(--color-bg-secondary)]/50 backdrop-blur-md z-20">
                {hasMenu && <span className="w-[38px] shrink-0" />}
                <Image src="/logo.png" alt="" width={24} height={24} className="rounded-md" />
                <span className="font-bold text-[15px] leading-[38px] tracking-tight text-[var(--text-primary)]">PlannrAI</span>
                <div ref={setSlot} className="ml-auto flex items-center gap-1.5" />
            </header>
            {children}
        </Slot>
    );
}
