'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { hasReached, isAtRest, isGoingDown, movePill, pillAt, type Pill, type Span } from '@/lib/motion/pill';
import { frameSeconds } from '@/lib/motion/spring';
import { cn } from '@/lib/utils';
import { isOpenItem, MENU_ITEMS } from './menu-items';
import { MenuLink, type ChosenPage } from './menu-link';

const ITEMS = MENU_ITEMS.sidebar;
const SETTINGS = '/app/settings';
const PART = 'absolute left-4 right-4 top-0 bg-[var(--glass-bg)] border-[var(--glass-border)]';
/** The middle, which is stretched to any length. */
const MIDDLE = 100;

/** Before anything can be measured: the list starts 16px down, its items are 52px high and 8px apart. */
const FIRST = { top: 16, height: 52, gap: 8 };

const isCalm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The pages in the sidebar. One pill behind them marks the open one and travels to the next. It is
 * three parts that only move: its two round ends, and a middle between them that gets longer.
 */
export function SidebarNav({ pathname, page, isCollapsed, hasPreviews }: { pathname: string | null; page: ChosenPage; isCollapsed: boolean; hasPreviews: boolean }) {
    const marked = ITEMS.find(item => isOpenItem(item, page.marked, 'sidebar'))?.href ?? null;
    // Settings has its own card under the list: the pill goes down there, and comes back from there
    const isBelow = !marked && page.marked === SETTINGS;

    const nav = useRef<HTMLElement>(null);
    const links = useRef(new Map<string, HTMLElement>());
    const box = useRef<HTMLDivElement>(null);
    const [upper, lower, between] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
    const [lit, setLit] = useState(marked);

    // In place in the page as the server sends it. From then on it is moved by hand.
    const [first] = useState(() => {
        const at = ITEMS.findIndex(item => item.href === marked);
        return { opacity: at < 0 ? 0 : 1, top: FIRST.top + Math.max(0, at) * (FIRST.height + FIRST.gap) - 1, half: FIRST.height / 2 + 1 };
    });

    const pill = useRef<Pill | null>(null);
    const to = useRef<Span | null>(null);
    const isDown = useRef(true);
    const target = useRef<string | null>(null);
    const frame = useRef(0);
    const lastFrame = useRef(0);

    const paint = () => {
        if (!pill.current || !to.current) return;
        const sharp = (n: number) => Math.round(n * devicePixelRatio) / devicePixelRatio;
        const half = sharp((to.current.bottom - to.current.top) / 2);
        const top = sharp(pill.current.top.at);
        // Never shorter than its two ends
        const end = Math.max(top + half, sharp(pill.current.bottom.at) - half);
        if (upper.current) upper.current.style.transform = `translateY(${top}px)`;
        if (lower.current) lower.current.style.transform = `translateY(${end}px)`;
        if (between.current) between.current.style.transform = `translateY(${top + half}px) scaleY(${(end - top - half) / MIDDLE})`;
    };

    const tick = (now: number) => {
        frame.current = 0;
        if (!pill.current || !to.current) return;
        pill.current = movePill(pill.current, to.current, isDown.current, frameSeconds(now - lastFrame.current));
        lastFrame.current = now;
        if (hasReached(pill.current, to.current, isDown.current)) setLit(target.current);
        if (isAtRest(pill.current, to.current)) pill.current = pillAt(to.current);
        else frame.current = requestAnimationFrame(tick);
        paint();
    };

    /** Where it belongs now. The one time anything is measured, and never while it moves. */
    const measure = (href: string | null) => {
        const el = href ? links.current.get(href) : null;
        const height = (el ?? links.current.get(ITEMS[0].href))?.offsetHeight ?? 0;
        const top = el ? el.offsetTop : (nav.current?.clientHeight ?? 0) + 8;
        to.current = { top: top - 1, bottom: top + height + 1 };
        const half = `${Math.round((height + 2) / 2 * devicePixelRatio) / devicePixelRatio}px`;
        for (const part of [upper, lower]) if (part.current) part.current.style.height = half;
    };

    const place = () => {
        cancelAnimationFrame(frame.current);
        frame.current = 0;
        if (to.current) pill.current = pillAt(to.current);
        setLit(target.current);
        paint();
    };

    useLayoutEffect(() => {
        const isElsewhere = !marked && !isBelow;
        const wasHidden = box.current?.style.opacity !== '1';
        if (box.current) box.current.style.opacity = isElsewhere ? '0' : '1';
        target.current = marked;
        if (isElsewhere) {
            setLit(null);
            return;
        }
        measure(marked);
        if (!pill.current || wasHidden || isCalm()) {
            place();
            return;
        }
        isDown.current = isGoingDown(pill.current, to.current!);
        if (!hasReached(pill.current, to.current!, isDown.current)) setLit(null);
        if (!frame.current) {
            lastFrame.current = performance.now();
            frame.current = requestAnimationFrame(tick);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [marked, isBelow]);

    // Folded in or out, or in another window, the items are in other places: it stays with its own
    useEffect(() => {
        const sizes = new ResizeObserver(() => {
            if (!pill.current || (!target.current && box.current?.style.opacity !== '1')) return;
            const old = to.current;
            measure(target.current);
            if (old?.top === to.current?.top && old?.bottom === to.current?.bottom) return;
            if (!frame.current) place();
        });
        if (nav.current) sizes.observe(nav.current);
        links.current.forEach(el => sizes.observe(el));
        return () => {
            sizes.disconnect();
            cancelAnimationFrame(frame.current);
            frame.current = 0;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <nav ref={nav} className="relative flex-1 p-4 space-y-2 overflow-hidden mt-2">
            <div ref={box} aria-hidden="true" className="absolute inset-0 m-0! pointer-events-none transition-opacity duration-200" style={{ opacity: first.opacity }}>
                {/* Each part cuts off its shadow where the next one begins */}
                <div ref={upper} className={cn(PART, 'rounded-t-xl border border-b-0 shadow-[var(--shadow-sm)] [clip-path:inset(-12px_-12px_0_-12px)]')} style={{ height: first.half, transform: `translateY(${first.top}px)` }} />
                <div ref={between} className={cn(PART, 'origin-top border-x')} style={{ height: MIDDLE, transform: 'scaleY(0)' }} />
                <div ref={lower} className={cn(PART, 'rounded-b-xl border border-t-0 shadow-[var(--shadow-sm)] [clip-path:inset(0_-12px_-12px_-12px)]')} style={{ height: first.half, transform: `translateY(${first.top + first.half}px)` }} />
            </div>
            {ITEMS.map(item => {
                const isMarked = item.href === marked, isLit = item.href === lit;
                return (
                    <MenuLink
                        key={item.href}
                        ref={(el: HTMLAnchorElement | null) => { if (el) links.current.set(item.href, el); else links.current.delete(item.href); }}
                        href={item.href}
                        page={page}
                        aria-label={isCollapsed ? item.label : undefined}
                        title={isCollapsed && (!hasPreviews || isOpenItem(item, pathname, 'sidebar')) ? item.label : undefined}
                        aria-current={isOpenItem(item, pathname, 'sidebar') ? 'page' : undefined}
                        className={cn(
                            "relative flex items-center gap-3 px-4 py-3.5 rounded-xl transition-colors group overflow-hidden whitespace-nowrap",
                            isLit ? "text-[var(--color-primary)]" : "text-[var(--text-secondary)]",
                            !isMarked && "hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]",
                            isCollapsed && "justify-center px-0 py-3"
                        )}
                    >
                        <item.icon className={cn("w-5 h-5 flex-shrink-0 transition-colors", isLit ? "text-[var(--color-primary)]" : "text-[var(--text-tertiary)]", !isMarked && "group-hover:text-[var(--text-primary)]")} />
                        {!isCollapsed && (
                            <span className="font-medium text-base flex-1 truncate">{item.label}</span>
                        )}
                    </MenuLink>
                );
            })}
        </nav>
    );
}
