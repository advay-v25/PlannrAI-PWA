'use client';

import { useEffect, useRef, type CSSProperties, type TouchEvent } from 'react';
import Link from 'next/link';
import { isDailyReview, isOpenItem, MENU_ITEMS } from '@/components/navigation/menu-items';
import { cn } from '@/lib/utils';

const DOT = 'absolute w-2.5 h-2.5 rounded-full bg-[var(--color-primary)] border-2 border-[var(--color-bg-primary)]';
/** How far a finger goes to the left before it is a swipe. */
const SWIPE = 40;

interface PhoneMenuProps {
    pathname: string | null;
    isOpen: boolean;
    onToggle: (open: boolean) => void;
    isReviewWaiting: boolean;
}

/**
 * The menu on a phone. It grows out of its button and lies over the page. How it moves is in
 * globals.css, under .phone-menu. It is outside the bar at the top: the blur of that would break its glass.
 */
export function PhoneMenu({ pathname, isOpen, onToggle, isReviewWaiting }: PhoneMenuProps) {
    const button = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLElement>(null);
    const start = useRef<{ x: number; y: number } | null>(null);
    const close = () => onToggle(false);

    useEffect(() => {
        if (!isOpen) return;
        const opener = button.current;
        (menu.current?.querySelector<HTMLElement>('[aria-current]') ?? menu.current?.querySelector('a'))?.focus({ preventScroll: true });
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            onToggle(false);
        };
        // Before the panels of a page, which close on Escape too
        window.addEventListener('keydown', onKeyDown, true);
        return () => {
            window.removeEventListener('keydown', onKeyDown, true);
            opener?.focus({ preventScroll: true });
        };
    }, [isOpen, onToggle]);

    const swipe = {
        onTouchStart: (e: TouchEvent) => { start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; },
        onTouchEnd: (e: TouchEvent) => {
            if (!start.current || !isOpen) return;
            const left = start.current.x - e.changedTouches[0].clientX;
            if (left > SWIPE && left > Math.abs(start.current.y - e.changedTouches[0].clientY)) close();
        },
    };

    return (
        // Home has the bar at the bottom instead
        <div className={cn('phone-menu md:hidden', isOpen && 'is-open', pathname === '/app' && !isOpen && 'is-away')} {...swipe}>
            <div className="phone-menu-veil" onClick={close} />
            <nav ref={menu} id="phone-menu" aria-label="Menu" inert={!isOpen} className="phone-menu-panel">
                <ul className="liquid-glass">
                    {MENU_ITEMS.menu.map((item, i) => {
                        const isCurrent = isOpenItem(item, pathname, 'menu');
                        const isWaiting = isDailyReview(item) && isReviewWaiting;
                        return (
                            <li key={item.href} style={{ '--i': i } as CSSProperties} className={item.href === '/app/settings' ? 'mt-1.5 pt-1.5 border-t border-[var(--glass-line)]' : undefined}>
                                <Link
                                    href={item.href}
                                    onClick={close}
                                    aria-current={isCurrent ? 'page' : undefined}
                                    className={cn(
                                        'flex items-center gap-3 h-11 px-3 rounded-[14px] text-[15px] font-medium',
                                        isCurrent ? 'text-[var(--glass-accent)] bg-[var(--color-primary)]/15' : 'text-[var(--glass-text)]',
                                    )}
                                >
                                    <span className="relative">
                                        <item.icon className="w-5 h-5" aria-hidden="true" />
                                        {isWaiting && <span aria-hidden="true" className={cn(DOT, '-top-1 -right-1')} />}
                                    </span>
                                    {item.label}
                                    {isWaiting && <span className="sr-only">, yesterday&apos;s is ready</span>}
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            </nav>
            <button
                ref={button}
                onClick={() => onToggle(!isOpen)}
                aria-label={isReviewWaiting ? "Menu, yesterday's review is ready" : 'Menu'}
                aria-expanded={isOpen}
                aria-controls="phone-menu"
                className="phone-menu-button after:absolute after:-inset-[5px]"
            >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="w-5 h-5" aria-hidden="true">
                    <path d="M4 6h16" />
                    <path d="M4 12h16" />
                    <path d="M4 18h16" />
                </svg>
                {isReviewWaiting && <span aria-hidden="true" className={cn(DOT, 'phone-menu-dot -top-1 -right-1')} />}
            </button>
        </div>
    );
}
