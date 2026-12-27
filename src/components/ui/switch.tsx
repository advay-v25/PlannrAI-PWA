'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

interface SwitchProps {
    checked?: boolean;
    onCheckedChange?: (checked: boolean) => void;
    disabled?: boolean;
    className?: string;
}

const SIZE = 20;
const TRAVEL = 20;
const SLIDE_MS = 340;
/** Where the knob rests, inside the border. */
const restAt = (isOn: boolean) => ({ left: `${isOn ? TRAVEL : 0}px`, top: '0px', width: `${SIZE}px`, height: `${SIZE}px` });

/** On its way it is long and a little lower, and it lands with a small squash. */
const stretch = (from: Keyframe, isOn: boolean): Keyframe[] => {
    const width = SIZE * 1.5;
    return [
        { ...from, easing: 'ease-in' },
        { left: `${(TRAVEL + SIZE - width) / 2}px`, top: '1.5px', width: `${width}px`, height: `${SIZE - 3}px`, offset: 0.45, easing: 'ease-out' },
        // The side it lands on stays where it is
        { left: `${isOn ? TRAVEL + 2 : 0}px`, top: '-0.5px', width: `${SIZE - 2}px`, height: `${SIZE + 1}px`, offset: 0.8, easing: 'ease-out' },
        restAt(isOn),
    ];
};

const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(({ className, checked = false, onCheckedChange, disabled, ...props }, ref) => {
    const knob = React.useRef<HTMLSpanElement>(null);
    const shown = React.useRef(checked);
    /** When it was tapped, until that has changed something. Any other change came from somewhere else. */
    const tappedAt = React.useRef(-Infinity);

    React.useLayoutEffect(() => {
        const el = knob.current;
        if (shown.current === checked || !el) return;
        shown.current = checked;
        // Asking for permission takes a moment
        const byHand = performance.now() - tappedAt.current < 3000;
        tappedAt.current = -Infinity;
        if (!el.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        // Turned back halfway it goes back from where it is
        const running = el.getAnimations();
        const { left, top, width, height } = getComputedStyle(el);
        const from = running.length ? { left, top, width, height } : restAt(!checked);
        running.forEach(a => a.cancel());
        el.animate(byHand ? stretch(from, checked) : [from, restAt(checked)], { duration: byHand ? SLIDE_MS : 150, easing: byHand ? 'linear' : 'ease' });
    }, [checked]);

    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            disabled={disabled}
            onClick={() => {
                tappedAt.current = performance.now();
                onCheckedChange?.(!checked);
            }}
            ref={ref}
            className={cn(
                'peer inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-[340ms] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50',
                checked ? 'bg-[var(--color-primary)]' : 'bg-[var(--glass-border)]',
                className
            )}
            {...props}
        >
            <span className="pointer-events-none relative block h-5 w-10">
                <span ref={knob} className="absolute rounded-full bg-white shadow-lg" style={restAt(checked)} />
            </span>
        </button>
    );
});
Switch.displayName = 'Switch';

export { Switch };
