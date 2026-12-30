'use client';

import { Component, useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '@/components/theme-provider';
import { today, usePageCopies } from '@/hooks/use-page-copies';
import { usePagesAhead } from '@/hooks/use-pages-ahead';
import type { PageCopy } from '@/lib/page-copies';
import { cn } from '@/lib/utils';
import { PREVIEWED, previewOf } from './menu-items';

const WIDTH = 372, HEIGHT = 236;
/** To the menu, and at least this much to the edges of the window. */
const GAP = 12;
/** The mouse has to rest on a word this long. Once the panel is open it follows at once. */
const REST_MS = 220;
/** From the menu to its button at the edge and back is not leaving it. */
const LEAVE_MS = 90;
const NAME_HEIGHT = 30;
/** Something lies over the page, or the page is not what is looked at. The small card about a review covers nothing. */
const OVER = '[role="dialog"]:not([data-review-prompt]), [aria-modal="true"], .fixed.inset-0.z-50, .fixed.inset-0.z-\\[60\\]';

/** `on` says which one is in front: the highest. */
type Look = { href: string; copy: PageCopy | null; on: number };
/** `top` of the panel, and the middle of the word measured from there. */
type Place = { left: number; top: number; word: number };

const isCovered = () => [...document.querySelectorAll(OVER)].some(el => el.checkVisibility?.() ?? true);

/** A page that cannot be drawn has no picture, and that is all: the app goes on. */
class NoDrawing extends Component<{ onFail: () => void; children: ReactNode }, { hasFailed: boolean }> {
    state = { hasFailed: false };
    static getDerivedStateFromError = () => ({ hasFailed: true });
    componentDidCatch() { this.props.onFail(); }
    render() { return this.state.hasFailed ? null : this.props.children; }
}

const frontOf = (looks: Look[]) => looks.reduce<Look | undefined>((a, b) => (a && a.on > b.on ? a : b), undefined);

/** Puts one in front. What is in the panel stays where it is in there: an element that is moved loses its place in a list. */
function inFront(looks: Look[], href: string, copy: PageCopy | null): Look[] {
    const on = Math.max(0, ...looks.map(l => l.on)) + 1;
    const isIt = (l: Look) => l.href === href && l.copy === copy;
    return looks.some(isIt) ? looks.map(l => (isIt(l) ? { ...l, on } : l)) : [...looks, { href, copy, on }];
}

/** The last look of a page, set down in the panel. Its lists are put in their place each time it comes to the front. */
function Copy({ copy, on }: { copy: PageCopy; on: number }) {
    const box = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (copy.page.parentNode !== box.current) box.current?.append(copy.page);
        for (const [element, left, top] of copy.scrolled) element.scrollTo({ left, top, behavior: 'instant' });
    }, [copy, on]);
    return <div ref={box} className="contents [&>div]:h-full" />;
}

/**
 * On a computer, a small picture of the page whose word the mouse rests on. It is only that: a copy of how the page was
 * left or of a drawing of what is in it now, or its outline while that is on its way. It is never the page, since opening
 * one can change something, and what is fetched for it is only read.
 */
export function MenuPreview({ menu, pathname, isFolded }: { menu: RefObject<HTMLElement | null>; pathname: string | null; isFolded: boolean }) {
    const { resolvedTheme } = useTheme();
    const look = resolvedTheme ?? '';
    const take = usePageCopies(PREVIEWED.find(item => item.href === pathname)?.href ?? null, look);

    /** Every page that has been in the panel since it opened. */
    const [looks, setLooks] = useState<Look[]>([]);
    const [shown, setShown] = useState<{ href: string; place: Place } | null>(null);
    /** Where it shrinks back to. */
    const [lastPlace, setLastPlace] = useState<Place | null>(null);
    const isOpen = useRef(false);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    /** The word the mouse rests on, when there is nothing to show for it yet: not even an outline. */
    const awaited = useRef<{ href: string; open: () => void } | null>(null);

    // What comes while it is looked at fades in over the outline
    const onCopy = useCallback((href: string, copy: PageCopy) => {
        if (awaited.current?.href === href) awaited.current.open();
        if (!isOpen.current) return;
        setLooks(old => (frontOf(old)?.href === href ? inFront(old, href, copy) : old));
    }, []);
    const { drawing, onDrawn, first, refresh } = usePagesAhead(look, pathname, onCopy);
    const [Drawing, setDrawing] = useState<ComponentType<{ href: string; look: string; onDrawn: (copy: PageCopy | null) => void }> | null>(null);
    useEffect(() => {
        if (!drawing || Drawing) return;
        void import('./page-drawings').then(m => setDrawing(() => m.PageDrawing)).catch(() => onDrawn(null));
    }, [drawing, Drawing, onDrawn]);

    // Fetched when nothing else is going on, long before it is needed, or when the mouse comes into the menu before that
    const [Outline, setOutline] = useState<ComponentType<{ href: string }> | null>(null);
    const fetchParts = useCallback(() => {
        void import('./menu-outlines').then(m => setOutline(() => m.MenuOutline)).catch(() => {});
        void import('./page-drawings').then(m => setDrawing(() => m.PageDrawing)).catch(() => {});
    }, []);
    useEffect(() => {
        const start = setTimeout(fetchParts, 2500);
        return () => clearTimeout(start);
    }, [fetchParts]);
    useEffect(() => { if (Outline) awaited.current?.open(); }, [Outline]);

    const close = useCallback(() => {
        clearTimeout(timer.current);
        awaited.current = null;
        isOpen.current = false;
        setShown(null);
    }, []);

    const open = useCallback((href: string, link: Element) => {
        if (!link.isConnected || !menu.current || isCovered()) return;
        const what = previewOf(href, location.pathname, today(), look);
        if (!what || (what === 'outline' && !Outline)) {
            close();
            if (what) awaited.current = { href, open: () => openLatest.current(href, link) };
            return;
        }
        awaited.current = null;
        const copy = what === 'outline' ? null : what;
        const word = link.getBoundingClientRect();
        const middle = word.top + word.height / 2;
        const top = Math.round(Math.max(GAP, Math.min(innerHeight - HEIGHT - GAP, middle - HEIGHT / 2)));
        const place = { left: Math.round(menu.current.getBoundingClientRect().right) + GAP, top, word: middle - top };
        const isFirst = !isOpen.current;
        setLooks(old => inFront(isFirst ? [] : old, href, copy));
        setLastPlace(place);
        setShown({ href, place });
        isOpen.current = true;
    }, [menu, look, Outline, close]);

    const openLatest = useRef(open);
    useLayoutEffect(() => { openLatest.current = open; }, [open]);

    useEffect(() => {
        const el = menu.current;
        if (!el) return;
        let over: Element | null = null, stopTaking = () => {};
        const onOver = (e: PointerEvent) => {
            if (e.pointerType !== 'mouse') return;
            const link = (e.target as Element).closest('a[href]');
            if (link === over) {
                // Back in the menu, on the same word
                if (isOpen.current) clearTimeout(timer.current);
                return;
            }
            over = link;
            clearTimeout(timer.current);
            awaited.current = null;
            // Next to the words it stays as it is
            if (!link) return;
            const href = link.getAttribute('href') ?? '';
            first(href);
            if (e.buttons) close();
            // Once it is open, also for the page that is open, which closes it
            else timer.current = setTimeout(() => open(href, link), isOpen.current ? 0 : REST_MS);
        };
        const onEnter = (e: PointerEvent) => {
            if (e.pointerType !== 'mouse') return;
            stopTaking();
            stopTaking = take();
            fetchParts();
            refresh();
        };
        const onLeave = () => {
            over = null;
            first(null);
            clearTimeout(timer.current);
            timer.current = setTimeout(close, LEAVE_MS);
        };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
        el.addEventListener('pointerover', onOver);
        el.addEventListener('pointerenter', onEnter);
        el.addEventListener('pointerleave', onLeave);
        el.addEventListener('pointerdown', close);
        window.addEventListener('keydown', onKey);
        window.addEventListener('blur', close);
        window.addEventListener('resize', close);
        // The lists in the panel, and in what is drawn for it, are scrolled into place. That is nobody's scrolling
        const onScroll = (e: Event) => { if (!(e.target instanceof Element && e.target.closest('.menu-preview, .page-drawing'))) close(); };
        window.addEventListener('wheel', close, { passive: true });
        window.addEventListener('scroll', onScroll, { capture: true, passive: true });
        return () => {
            stopTaking();
            clearTimeout(timer.current);
            el.removeEventListener('pointerover', onOver);
            el.removeEventListener('pointerenter', onEnter);
            el.removeEventListener('pointerleave', onLeave);
            el.removeEventListener('pointerdown', close);
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('blur', close);
            window.removeEventListener('resize', close);
            window.removeEventListener('wheel', close);
            window.removeEventListener('scroll', onScroll, { capture: true });
        };
    }, [menu, take, open, close, first, refresh, fetchParts]);

    useEffect(() => close, [pathname, isFolded, close]);

    return createPortal(<>
        {drawing && Drawing && <NoDrawing key={`${drawing} ${look}`} onFail={() => onDrawn(null)}><Drawing href={drawing} look={look} onDrawn={onDrawn} /></NoDrawing>}
        {lastPlace && looks.length > 0 && <MenuPanel looks={looks} shown={shown?.href ?? null} place={shown?.place ?? lastPlace} hasNames={isFolded} Outline={Outline} onGone={() => { if (!isOpen.current) setLooks([]); }} />}
    </>, document.body,
    );
}

function MenuPanel({ looks, shown, place, hasNames, Outline, onGone }: { looks: Look[]; shown: string | null; place: Place; hasNames: boolean; Outline: ComponentType<{ href: string }> | null; onGone: () => void }) {
    const mover = useRef<HTMLDivElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        // In the first picture it is small and in the word, and from there it grows. After that it glides.
        void panel.current?.offsetWidth;
        panel.current?.classList.toggle('is-open', !!shown);
        if (shown) mover.current?.classList.add('is-moving');
    }, [shown]);

    const page = document.querySelector<HTMLElement>('.page-scroll');
    const front = frontOf(looks)?.on;
    return (
        <div
            ref={mover}
            aria-hidden="true"
            inert
            className="menu-preview fixed left-0 top-0 z-40 pointer-events-none"
            style={{ width: WIDTH, height: HEIGHT, transform: `translate(${place.left}px, ${place.top}px)` }}
        >
            <div
                ref={panel}
                className="menu-preview-panel w-full h-full relative overflow-hidden rounded-[20px] border border-[var(--glass-border-hover)] bg-[var(--color-bg-primary)] text-[var(--text-primary)]"
                style={{ transformOrigin: `-${GAP}px ${place.word}px` }}
                onTransitionEnd={e => { if (e.target === e.currentTarget && e.propertyName === 'opacity' && !shown) onGone(); }}
            >
                {looks.map(({ href, copy, on }) => {
                    const hasName = hasNames || !copy;
                    const width = copy?.width ?? page?.clientWidth ?? 1000;
                    const scale = WIDTH / width;
                    const height = HEIGHT - (hasName ? NAME_HEIGHT : 0);
                    return (
                        <div key={`${href} ${copy?.at ?? ''}`} className={cn('absolute inset-0 bg-[var(--color-bg-primary)]', on === front && looks.length > 1 && 'menu-preview-in')} data-front={on === front || undefined} style={{ zIndex: on }}>
                            {hasName && <div className="flex items-center px-3.5 text-[13px] font-semibold border-b border-[var(--glass-border)]" style={{ height: NAME_HEIGHT }}>{PREVIEWED.find(item => item.href === href)?.label}</div>}
                            <div className="relative overflow-hidden" style={{ height }}>
                                {/* As large as the page is, and all of it made small at once */}
                                <div className="menu-preview-page absolute left-0 top-0 isolate overflow-hidden origin-top-left" style={{ width, height: copy?.height ?? page?.clientHeight ?? 800, transform: `scale(${scale})` }}>
                                    {copy ? <Copy copy={copy} on={on} /> : Outline && <Outline href={href} />}
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
