'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { FADE_MS } from '@/lib/loading';
import { scrollerOf } from '@/lib/scroller';
import { cn } from '@/lib/utils';

/**
 * One part of the review at a time. The next one comes over the last one while that goes, so there is never nothing.
 * `part` is null while it is not known what is next: the last one stays as it was.
 */
export function ReviewParts({ part, children }: { part: string | null; children: ReactNode }) {
    const place = useRef<HTMLDivElement>(null);
    /** What was on the screen last, to go on showing it. */
    const last = useRef<ReactNode>(null);
    const [on, setOn] = useState(part);
    const [out, setOut] = useState<{ part: string; node: ReactNode; scrolled: number; height?: number } | null>(null);

    if (part !== null && part !== on) {
        if (on !== null) setOut({ part: on, node: last.current, scrolled: scrollerOf(place.current)?.scrollTop ?? 0, height: place.current?.offsetHeight });
        setOn(part);
    }
    useLayoutEffect(() => { if (part !== null) last.current = children; });
    // The next part begins at its beginning
    useLayoutEffect(() => { if (out) scrollerOf(place.current)?.scrollTo({ top: 0, behavior: 'instant' }); }, [out]);
    useEffect(() => {
        if (!out) return;
        const timer = setTimeout(() => setOut(null), FADE_MS);
        return () => clearTimeout(timer);
    }, [out]);

    const layers = [
        ...(out && out.part !== on ? [{ key: out.part, node: out.node, isOut: true }] : []),
        ...(on !== null ? [{ key: on, node: part === null ? last.current : children, isOut: false }] : []),
    ];
    return (
        <div ref={place} className="flex-1 grid grid-cols-[minmax(0,1fr)]">
            {layers.map(({ key, node, isOut }) => (
                <div
                    key={key}
                    inert={isOut || part === null}
                    className={cn(
                        'min-w-0 [grid-area:1/1] flex flex-col items-center',
                        // No higher than the next one. The heartbeat is wider than its place
                        isOut && cn('handoff-out h-0 min-h-full', key !== 'loading' && 'overflow-hidden'),
                        !isOut && out && 'handoff-in',
                    )}
                >
                    {/* The same elements in both, so that what is in it goes on. One that goes keeps its height and stays where it was */}
                    <div
                        className="w-full flex-1 flex flex-col items-center"
                        style={isOut ? { flex: 'none', height: out!.height, transform: out!.scrolled ? `translateY(-${out!.scrolled}px)` : undefined } : undefined}
                    >
                        {node}
                    </div>
                </div>
            ))}
        </div>
    );
}
