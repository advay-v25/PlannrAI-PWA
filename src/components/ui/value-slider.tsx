'use client';

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { nearestStep, shareOf, tiltAt, tiltWithin, valueAfterKey, valueAt, type Range } from '@/lib/motion/slider';
import { frameSeconds, springOn } from '@/lib/motion/spring';
import { cn } from '@/lib/utils';

interface ValueSliderProps {
    range: Range;
    value: number;
    /** Every new value on the way. Only ever a real one: a whole step, within the limits. */
    onChange: (value: number) => void;
    /** Once after letting go, or shortly after the last key, and only if it is another value than before. */
    onCommit?: (value: number) => void;
    label: string;
    /** What a screen reader says: "4 days a week". */
    spoken: (value: number) => string;
    /** What stands in the bubble. */
    shown: (value: number) => string;
    color?: string;
    /** One for each step. */
    hasMarks?: boolean;
    className?: string;
}

const KNOB = 22;
/** How far the bubble may stand out over the ends of the line. A card has at least this much padding. */
const OVER = 12;
const BUBBLE_STAYS_MS = 500;
const KEYS_REST_MS = 600;
/** A finger that moved less has tapped. */
const SLOP = 5;

const isCalm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The pointer that is down on it. A finger only slides once it has moved sideways: up and down scrolls the page. */
interface Hold {
    id: number;
    fromX: number;
    fromY: number;
    /** From the middle of the knob, if it was taken there. */
    grab: number;
    isSliding: boolean;
    startValue: number;
}

export function ValueSlider({ range, value, onChange, onCommit, label, spoken, shown, color = 'var(--color-primary)', hasMarks, className }: ValueSliderProps) {
    const track = useRef<HTMLDivElement>(null);
    const input = useRef<HTMLInputElement>(null);
    const [isShown, setIsShown] = useState(false);
    // Drawn by hand from here on, or a new value would throw it off its way
    const [firstShare] = useState(() => shareOf(value, range));

    const hold = useRef<Hold | null>(null);
    const knob = useRef({ at: value, speed: 0 });
    const bubble = useRef({ at: 0, speed: 0 });
    const goal = useRef(value);
    const latest = useRef(value);
    const width = useRef(0);
    const lastX = useRef<number | null>(null);
    const lastFrame = useRef(0);
    const frame = useRef(0);
    const hiding = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const keys = useRef<{ timer: ReturnType<typeof setTimeout>; startValue: number } | null>(null);
    const callbacks = useRef({ onChange, onCommit });
    useEffect(() => { callbacks.current = { onChange, onCommit }; });

    const paint = () => {
        track.current?.style.setProperty('--at', String(shareOf(knob.current.at, range)));
        track.current?.style.setProperty('--tilt', `${bubble.current.at}deg`);
    };

    const tick = (now: number) => {
        const d = frameSeconds(now - lastFrame.current);
        lastFrame.current = now;
        const isSliding = !!hold.current?.isSliding;
        if (!isSliding) knob.current = springOn(knob.current, goal.current, 420, 32, d);

        const x = shareOf(knob.current.at, range) * width.current;
        const speed = lastX.current === null || !d ? 0 : (x - lastX.current) / d;
        lastX.current = x;
        const tilt = springOn(bubble.current, tiltAt(speed), 260, 15, d);
        const room = KNOB / 2 + OVER;
        bubble.current = { at: tiltWithin(tilt.at, x + room, width.current - x + room), speed: tilt.speed };

        const size = range.max - range.min;
        const isMoving = isSliding || Math.abs(goal.current - knob.current.at) > size * 0.001 || Math.abs(knob.current.speed) > size * 0.01
            || Math.abs(bubble.current.at) > 0.2 || Math.abs(bubble.current.speed) > 2;
        if (!isMoving) {
            knob.current = { at: goal.current, speed: 0 };
            bubble.current = { at: 0, speed: 0 };
            lastX.current = null;
        }
        paint();
        frame.current = isMoving ? requestAnimationFrame(tick) : 0;
    };

    const move = () => {
        if (isCalm()) {
            if (!hold.current?.isSliding) knob.current = { at: goal.current, speed: 0 };
            paint();
            return;
        }
        if (frame.current) return;
        width.current = (track.current?.clientWidth || KNOB) - KNOB;
        lastFrame.current = performance.now();
        frame.current = requestAnimationFrame(tick);
    };

    const showBubble = () => {
        clearTimeout(hiding.current);
        setIsShown(true);
    };
    const hideBubble = () => {
        clearTimeout(hiding.current);
        hiding.current = setTimeout(() => setIsShown(false), BUBBLE_STAYS_MS);
    };

    const change = (next: number) => {
        if (next === latest.current) return;
        latest.current = next;
        callbacks.current.onChange(next);
    };
    const commit = (startValue: number) => {
        if (latest.current !== startValue) callbacks.current.onCommit?.(latest.current);
    };

    const endKeys = () => {
        if (!keys.current) return;
        clearTimeout(keys.current.timer);
        const { startValue } = keys.current;
        keys.current = null;
        commit(startValue);
    };
    const changeByKey = (next: number) => {
        const startValue = keys.current?.startValue ?? latest.current;
        clearTimeout(keys.current?.timer);
        keys.current = { startValue, timer: setTimeout(endKeys, KEYS_REST_MS) };
        goal.current = next;
        change(next);
        showBubble();
        hideBubble();
        move();
    };

    // A value from outside: loaded, or put back because it could not be saved. Never while it is being moved.
    useEffect(() => {
        if (hold.current?.isSliding || keys.current || value === latest.current) return;
        latest.current = value;
        goal.current = value;
        move();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);

    // Closed right after a key it is still saved
    const atEnd = useRef(endKeys);
    useEffect(() => { atEnd.current = endKeys; });
    useEffect(() => () => {
        atEnd.current();
        clearTimeout(hiding.current);
        cancelAnimationFrame(frame.current);
        frame.current = 0;
    }, []);

    const follow = (clientX: number) => {
        const box = track.current!.getBoundingClientRect();
        const share = (clientX - (hold.current?.grab ?? 0) - box.left - KNOB / 2) / (box.width - KNOB);
        knob.current = { at: valueAt(share, range), speed: 0 };
        goal.current = nearestStep(knob.current.at, range);
        change(goal.current);
        move();
    };

    const startSliding = () => {
        hold.current!.isSliding = true;
        showBubble();
    };

    const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
        if (hold.current || e.button !== 0) return;
        endKeys();
        const box = e.currentTarget.getBoundingClientRect();
        const off = e.clientX - (box.left + KNOB / 2 + shareOf(knob.current.at, range) * (box.width - KNOB));
        hold.current = {
            id: e.pointerId, fromX: e.clientX, fromY: e.clientY, grab: Math.abs(off) <= KNOB ? off : 0, isSliding: false, startValue: latest.current,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        if (e.pointerType === 'mouse') {
            startSliding();
            follow(e.clientX);
        }
    };
    const onPointerMove = (e: PointerEvent) => {
        const held = hold.current;
        if (held?.id !== e.pointerId) return;
        if (!held.isSliding) {
            const dx = Math.abs(e.clientX - held.fromX), dy = Math.abs(e.clientY - held.fromY);
            if (dx < SLOP || dx < dy) return;
            startSliding();
        }
        follow(e.clientX);
    };
    const onPointerUp = (e: PointerEvent) => {
        const held = hold.current;
        if (held?.id !== e.pointerId) return;
        const isTap = Math.hypot(e.clientX - held.fromX, e.clientY - held.fromY) < SLOP;
        if (!held.isSliding && isTap) {
            showBubble();
            const box = track.current!.getBoundingClientRect();
            // On the knob itself there is nowhere to go
            if (!held.grab) goal.current = nearestStep(valueAt((e.clientX - box.left - KNOB / 2) / (box.width - KNOB), range), range);
            change(goal.current);
        }
        hold.current = null;
        input.current?.focus({ preventScroll: true });
        hideBubble();
        move();
        commit(held.startValue);
    };
    /** The page scrolls after all, or the phone rings: as if it had not been touched. */
    const onPointerCancel = (e: PointerEvent) => {
        const held = hold.current;
        if (held?.id !== e.pointerId) return;
        hold.current = null;
        goal.current = held.startValue;
        change(held.startValue);
        hideBubble();
        move();
    };

    const steps = Math.round((range.max - range.min) / range.step);
    const x = `calc(var(--at) * (100cqw - ${KNOB}px))`;

    return (
        <div
            ref={track}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            className={cn('relative mt-8 h-7 max-md:mt-6 max-md:h-11 max-md:-mb-2 touch-pan-y select-none cursor-pointer [-webkit-touch-callout:none]', className)}
            style={{ containerType: 'inline-size', '--at': firstShare, '--tilt': '0deg' } as CSSProperties}
        >
            <input
                ref={input}
                type="range"
                min={range.min}
                max={range.max}
                step={range.step}
                value={value}
                aria-label={label}
                aria-valuetext={spoken(value)}
                // A screen reader moves it itself
                onChange={e => changeByKey(nearestStep(Number(e.target.value), range))}
                onKeyDown={e => {
                    if (e.altKey || e.ctrlKey || e.metaKey) return;
                    const next = valueAfterKey(e.key, latest.current, range);
                    if (next === null) return;
                    e.preventDefault();
                    changeByKey(next);
                }}
                onBlur={endKeys}
                className="peer absolute inset-0 m-0 h-full w-full opacity-0 pointer-events-none"
            />
            <div aria-hidden="true" className="absolute inset-x-0 top-1/2 -mt-[3px] h-1.5 overflow-hidden rounded-full bg-[var(--glass-border)]">
                <div className="h-full" style={{ backgroundColor: color, transform: `translateX(calc(${KNOB / 2}px + ${x} - 100%))` }} />
            </div>
            {hasMarks && Array.from({ length: steps + 1 }, (_, i) => (
                <span
                    key={i}
                    aria-hidden="true"
                    className="absolute top-1/2 mt-[7px] -ml-px h-[5px] w-0.5 rounded-full bg-[var(--text-primary)]/30"
                    style={{ left: `calc(${KNOB / 2}px + ${i / steps} * (100% - ${KNOB}px))` }}
                />
            ))}
            <div
                aria-hidden="true"
                className="absolute left-0 top-1/2 -mt-[11px] h-[22px] w-[22px] rounded-full bg-white shadow-[0_1px_5px_rgba(0,0,0,0.35)] ring-1 ring-black/5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--text-primary)]"
                style={{ transform: `translateX(${x})` }}
            />
            {/* From 16 to 40 pixels above the middle of the knob, which it swings around */}
            <div
                aria-hidden="true"
                className={cn('pointer-events-none absolute left-[-11px] top-1/2 -mt-10 grid h-6 w-11 place-items-center rounded-full text-xs font-bold tabular-nums text-white transition-opacity duration-200', !isShown && 'opacity-0')}
                style={{ backgroundColor: color, transformOrigin: '50% 40px', transform: `translateX(${x}) rotate(var(--tilt))` }}
            >
                <span className="absolute -bottom-[3px] h-2 w-2 rotate-45 rounded-[1px]" style={{ backgroundColor: color }} />
                <span className="relative">{shown(value)}</span>
            </div>
        </div>
    );
}
