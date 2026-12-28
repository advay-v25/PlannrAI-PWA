'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { fillAfter, isWithinReach } from '@/lib/motion/hold';
import { cn } from '@/lib/utils';

interface HoldButtonProps {
    label: string;
    /** While the server works. */
    busyLabel: string;
    /** How long it is held until it happens. */
    holdMs: number;
    /** Runs once per full hold. True when it can never be pressed again, and stays as it is until the page has gone. */
    onHeld: () => Promise<boolean>;
    className?: string;
}

/** Let go sooner than this it was a tap: it says what to do instead. */
const TAP_MS = 400;
const HINT_MS = 1400;

/**
 * For what cannot be taken back. Holding it is the confirmation: it fills up, and only when it is
 * full something happens. Letting go drains it.
 */
export function HoldButton({ label, busyLabel, holdMs, onHeld, className }: HoldButtonProps) {
    const [isBusy, setIsBusy] = useState(false);
    const [isHint, setIsHint] = useState(false);

    const fill = useRef<HTMLSpanElement>(null);
    const white = useRef<HTMLSpanElement>(null);
    /** What holds it: a finger or button of the mouse, or a key. */
    const holder = useRef<number | string | null>(null);
    const filled = useRef(0);
    const heldSince = useRef(0);
    const lastFrame = useRef(0);
    const frame = useRef(0);
    const isRunning = useRef(false);
    const hint = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    const paint = () => {
        if (fill.current) fill.current.style.transform = `scaleX(${filled.current})`;
        if (white.current) white.current.style.clipPath = `inset(0 ${100 - filled.current * 100}% 0 0)`;
    };

    const run = async () => {
        isRunning.current = true;
        holder.current = null;
        setIsBusy(true);
        let isOver = false;
        try {
            isOver = await onHeld();
        } finally {
            if (!isOver) {
                isRunning.current = false;
                filled.current = 0;
                paint();
                setIsBusy(false);
            }
        }
    };

    const tick = (now: number) => {
        const isHeld = holder.current !== null;
        filled.current = fillAfter(filled.current, now - lastFrame.current, isHeld, holdMs);
        lastFrame.current = Math.max(now, lastFrame.current);
        paint();
        frame.current = 0;
        if (isHeld && filled.current >= 1) void run();
        else if (isHeld || filled.current > 0) frame.current = requestAnimationFrame(tick);
    };

    const start = (by: number | string) => {
        if (isRunning.current || holder.current !== null) return;
        holder.current = by;
        clearTimeout(hint.current);
        setIsHint(false);
        heldSince.current = performance.now();
        if (!frame.current) {
            lastFrame.current = heldSince.current;
            frame.current = requestAnimationFrame(tick);
        }
    };

    const stop = () => { holder.current = null; };

    /** Let go by hand, which is where someone who only tapped learns what it wants. */
    const letGo = (by: number | string) => {
        if (holder.current !== by) return;
        stop();
        if (performance.now() - heldSince.current > TAP_MS) return;
        setIsHint(true);
        hint.current = setTimeout(() => setIsHint(false), HINT_MS);
    };

    // Whatever takes the eyes or the finger elsewhere ends it
    useEffect(() => {
        const onPointer = (e: globalThis.PointerEvent) => { if (e.pointerId !== holder.current) stop(); };
        // Not a menu that wants to open: on Android that is a finger held down, and it is kept shut
        const events = ['blur', 'pagehide', 'resize'] as const;
        events.forEach(name => window.addEventListener(name, stop));
        window.addEventListener('scroll', stop, { capture: true, passive: true });
        window.addEventListener('pointerdown', onPointer, true);
        document.addEventListener('visibilitychange', stop);
        return () => {
            events.forEach(name => window.removeEventListener(name, stop));
            window.removeEventListener('scroll', stop, { capture: true });
            window.removeEventListener('pointerdown', onPointer, true);
            document.removeEventListener('visibilitychange', stop);
            stop();
            cancelAnimationFrame(frame.current);
            frame.current = 0;
            clearTimeout(hint.current);
        };
    }, []);

    const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
        if (e.button !== 0 || !e.isPrimary || (e.pointerType === 'mouse' && e.ctrlKey)) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
        if (e.pointerId === holder.current && !isWithinReach(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect())) stop();
    };
    const onKeyDown = (e: KeyboardEvent) => {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        e.preventDefault();
        if (!e.repeat) start(e.key);
    };

    const text = isBusy ? busyLabel : isHint ? 'Keep holding' : label;

    return (
        <>
            <button
                type="button"
                aria-disabled={isBusy}
                aria-busy={isBusy}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={e => letGo(e.pointerId)}
                onPointerCancel={stop}
                onLostPointerCapture={stop}
                onKeyDown={onKeyDown}
                onKeyUp={e => letGo(e.key)}
                onBlur={stop}
                onContextMenu={e => e.preventDefault()}
                onDragStart={e => e.preventDefault()}
                className={cn(
                    'relative w-full overflow-hidden rounded-xl border border-[var(--color-error)]/20 py-2.5 max-md:min-h-11 text-sm font-semibold text-[var(--color-error)]',
                    'select-none [-webkit-touch-callout:none] touch-pan-y',
                    isBusy ? 'cursor-default' : 'hover:bg-[var(--color-error)]/5',
                    className
                )}
            >
                {text}
                <span ref={fill} aria-hidden="true" className="absolute inset-0 origin-left bg-red-600" style={{ transform: 'scaleX(0)' }} />
                <span ref={white} aria-hidden="true" className="absolute inset-0 grid place-items-center text-white" style={{ clipPath: 'inset(0 100% 0 0)' }}>
                    {text}
                </span>
            </button>
            <span role="status" className="sr-only">{text === label ? '' : text}</span>
        </>
    );
}
