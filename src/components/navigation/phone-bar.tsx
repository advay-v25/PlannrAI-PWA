'use client';

import { createContext, useContext, useLayoutEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { Still } from '@/components/ui/handoff';
import { cn } from '@/lib/utils';

/** Colours of its own for the bar. */
interface Look { className?: string; style?: CSSProperties }

interface Places {
    slot: HTMLElement | null;
    title: HTMLElement | null;
    backdrop: HTMLElement | null;
    setLook: (look: Look | null) => void;
}
const Bar = createContext<Places>({ slot: null, title: null, backdrop: null, setLook: () => {} });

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

/** What a page puts where the logo is. The bar has to know of it with `hasOwnTitle`, so that the logo is never seen first. */
export function PhoneBarTitle({ children }: { children: ReactNode }) {
    const { title } = useContext(Bar);
    return title && createPortal(children, title);
}

/**
 * The one colour in which a page ends at the bottom of a phone, if it is not that of all pages. The browser
 * shows it behind its own buttons. See "The edges of a phone" in globals.css.
 */
export function ScreenEnd({ colour }: { colour: string }) {
    const isStill = useContext(Still);
    useLayoutEffect(() => {
        if (isStill) return;
        const root = document.documentElement;
        root.style.setProperty('--screen-end', colour);
        return () => { root.style.removeProperty('--screen-end'); };
    }, [colour, isStill]);
    return null;
}

/** What lies behind a page on a phone, over the whole screen: it stays still when a keyboard opens. It runs into `end`. */
export function PageBackdrop({ background, end }: { background: string; end: string }) {
    const { backdrop } = useContext(Bar);
    return (
        <>
            <ScreenEnd colour={end} />
            {backdrop && createPortal(
                <div className="fixed inset-x-0 top-0 h-[100lvh] bg-[var(--screen-end)]">
                    <div className="absolute inset-0" style={{ background }} />
                    {/* What is seen of it ends above the browser's buttons, and that is at 100svh */}
                    <div className="absolute inset-0 bg-[linear-gradient(transparent_calc(100svh_-_var(--run-out)),var(--screen-end)_100svh)]" />
                </div>,
                backdrop,
            )}
        </>
    );
}

interface PhoneBarProps {
    hasMenu: boolean;
    hasOwnTitle: boolean;
    /** The place for a `PageBackdrop`, behind everything. */
    backdrop: HTMLElement | null;
    children: ReactNode;
}

/** The bar at the top of every page on a phone, and the page under it. Pinned and in one solid colour: the browser shows that behind the clock. The menu's button lies over its left end. */
export function PhoneBar({ hasMenu, hasOwnTitle, backdrop, children }: PhoneBarProps) {
    const [slot, setSlot] = useState<HTMLElement | null>(null);
    const [title, setTitle] = useState<HTMLElement | null>(null);
    /** Null when the page has nothing in the bar. */
    const [look, setLook] = useState<Look | null>(null);

    return (
        <Bar value={{ slot, title, backdrop, setLook }}>
            <header
                className={cn("phone-bar md:hidden sticky top-0 shrink-0 pt-[calc(env(safe-area-inset-top)+6px)] pb-1.5 px-2.5 flex items-center gap-2 border-b border-[var(--glass-border)] bg-[var(--color-bg-primary)] z-20", look?.className)}
                style={look?.style}
            >
                {hasMenu && <span className="w-[38px] shrink-0" />}
                {hasOwnTitle ? <div ref={setTitle} className="h-[38px] min-w-0 flex items-center gap-2" /> : (
                    <>
                        <Image src="/logo.png" alt="" width={24} height={24} className="rounded-md shrink-0" />
                        <span className={cn("font-bold text-[15px] leading-[38px] tracking-tight text-[var(--text-primary)]", look && "max-[359.9px]:hidden")}>PlannrAI</span>
                    </>
                )}
                <div ref={setSlot} className="ml-auto shrink-0 flex items-center gap-1.5" />
            </header>
            {children}
        </Bar>
    );
}
