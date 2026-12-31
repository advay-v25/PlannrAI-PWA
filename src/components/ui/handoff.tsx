'use client';

import { createContext, useCallback, useContext, useLayoutEffect, useReducer, useRef, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { nextLoad, type Load, type LoadPhase } from '@/lib/loading';
import { cn } from '@/lib/utils';

/**
 * When a skeleton was last on the screen. Next shows the one of `loading.tsx` first, and the page's
 * own takes over from it: without this it would be gone for a moment in between.
 */
let lastSeen = -Infinity;
const seenJustNow = () => typeof performance !== 'undefined' && performance.now() - lastSeen < 100;

/** Around what is only a picture of a page, such as a preview in the menu: nothing is being loaded, so nothing is timed, and its links fetch nothing ahead. */
export const Still = createContext(false);

/** For what cannot lie in a `Handoff`. Another `place` is something new that has to load. */
export function useLoad(isLoading: boolean, hasFailed: boolean, place = '') {
    const isStill = useContext(Still);
    const load = useRef<Load>({ phase: isLoading ? 'quiet' : 'done', since: 0 });
    const [, redraw] = useReducer((n: number) => n + 1, 0);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const news = useRef({ isLoading, hasFailed });

    const again = useRef(() => {});
    const step = useCallback(() => {
        clearTimeout(timer.current);
        const { wait, ...next } = nextLoad(load.current, performance.now(), news.current.isLoading, news.current.hasFailed);
        const isNew = next.phase !== load.current.phase;
        load.current = next;
        if (wait !== undefined) timer.current = setTimeout(() => again.current(), wait + 1);
        if (isNew) redraw();
    }, []);

    const isFirst = useRef(true);
    const lastPlace = useRef(place);
    useLayoutEffect(() => {
        if (isStill) return;
        news.current = { isLoading, hasFailed };
        again.current = step;
        if (lastPlace.current !== place) {
            lastPlace.current = place;
            load.current = { phase: isLoading ? 'quiet' : 'done', since: performance.now() };
            redraw();
        }
        if (isFirst.current) {
            isFirst.current = false;
            if (load.current.phase === 'quiet') {
                load.current = { phase: seenJustNow() ? 'shown' : 'quiet', since: performance.now() };
                if (load.current.phase === 'shown') redraw();
            }
        }
        step();
    }, [isLoading, hasFailed, place, step, isStill]);
    // Before the page that comes after it looks
    useLayoutEffect(() => () => {
        clearTimeout(timer.current);
        if (load.current.phase === 'shown' && !isStill) lastSeen = performance.now();
    }, [isStill]);

    const restart = () => {
        load.current = { phase: 'shown', since: performance.now() };
        redraw();
        step();
    };
    return { phase: isStill ? (isLoading ? ('shown' as const) : ('done' as const)) : load.current.phase, restart };
}

/** The classes of a skeleton that is drawn by its page. */
export const skeletonLook = (phase: LoadPhase, isBlank = false) =>
    cn('handoff-skeleton', isBlank && 'skeleton-blank', phase === 'quiet' && 'is-quiet', phase === 'fading' && 'handoff-out');

interface HandoffProps {
    /** Nothing is there yet. A refresh is not loading: the old content stays. */
    isLoading: boolean;
    hasFailed?: boolean;
    onRetry?: () => void;
    /** "your goals", as in "Loading your goals". */
    what: string;
    skeleton: ReactNode;
    /** The page itself. A function, since it can only be made once there is something to show. */
    children: () => ReactNode;
    className?: string;
    /** For both layers, the page and its skeleton. */
    layerClassName?: string;
    /** In place of the usual message. */
    problem?: ReactNode;
}

/** A skeleton in the shape of what is coming, and then that, faded in over it. Nothing moves. */
export function Handoff({ isLoading, hasFailed = false, onRetry, what, skeleton, children, className, layerClassName, problem }: HandoffProps) {
    const { phase, restart } = useLoad(isLoading, hasFailed);
    const isThere = phase === 'fading' || phase === 'done';
    const isSkeleton = phase === 'quiet' || phase === 'shown' || phase === 'fading';

    return (
        // Both layers are in one cell. Not `relative`: what a page places itself goes by the page, as without this
        <div className={cn('grid grid-cols-[minmax(0,1fr)]', className)}>
            {isThere && <div className={cn('min-w-0 [grid-area:1/1]', layerClassName, phase === 'fading' && 'handoff-in')}>{children()}</div>}
            {isSkeleton && (
                <div
                    aria-hidden="true"
                    className={cn(
                        'handoff-skeleton min-w-0 [grid-area:1/1]', layerClassName,
                        phase === 'quiet' && 'is-quiet',
                        // As high as the page now, whatever it was itself
                        phase === 'fading' && 'handoff-out h-0! min-h-full overflow-hidden',
                    )}
                >
                    {skeleton}
                </div>
            )}
            <span role="status" className="sr-only">{phase === 'shown' ? `Loading ${what}` : ''}</span>
            {(phase === 'late' || phase === 'failed') && (problem ?? (
                <LoadProblem
                    text={phase === 'late' ? `Loading ${what} takes longer than usual.` : `Couldn't load ${what}.`}
                    onRetry={onRetry && (() => { restart(); onRetry(); })}
                />
            ))}
        </div>
    );
}

export function LoadProblem({ text, onRetry, className }: { text: string; onRetry?: () => void; className?: string }) {
    return (
        <div role="alert" className={cn('mx-auto my-6 max-w-md self-center rounded-2xl border border-[var(--glass-border)] bg-[var(--color-bg-primary)] p-6 text-center', className)}>
            <p className="font-medium text-[var(--text-primary)]">{text}</p>
            {onRetry && (
                <button onClick={onRetry} className="mt-4 h-11 px-6 inline-flex items-center gap-2 rounded-xl border border-[var(--glass-border-hover)] text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--glass-bg-hover)]">
                    <RefreshCw className="w-4 h-4" aria-hidden="true" /> Try again
                </button>
            )}
        </div>
    );
}

/** For `loading.tsx`: the same skeleton, until the page itself is there. */
export function RouteSkeleton({ what, className, children }: { what: string; className?: string; children: ReactNode }) {
    return <Handoff isLoading what={what} skeleton={children} className={className} layerClassName={className}>{() => null}</Handoff>;
}
