import { useEffect, useMemo, useRef, type TouchEvent } from 'react';

/** As long as one that can be moved is held before it moves, and as far as a finger may go in that time. */
const HOLD = 250;
const SLACK = 8;

/** Says no with a short shake when something that cannot be moved is held to move it. */
export function useShake(isOn: boolean) {
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);

    return useMemo(() => {
        if (!isOn) return {};
        let start = { x: 0, y: 0 };
        const stop = () => clearTimeout(timer.current);
        return {
            onTouchStart: ({ currentTarget, touches }: TouchEvent<HTMLElement>) => {
                stop();
                if (touches.length > 1) return;
                start = { x: touches[0].clientX, y: touches[0].clientY };
                timer.current = setTimeout(() => {
                    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
                    // Not `transform`, which the block's own animation writes
                    currentTarget.animate({ translate: ['0', '-4px', '4px', '-3px', '2px', '0'] }, { duration: 320, easing: 'ease-in-out' });
                }, HOLD);
            },
            onTouchMove: ({ touches }: TouchEvent) => {
                if (Math.hypot(touches[0].clientX - start.x, touches[0].clientY - start.y) > SLACK) stop();
            },
            onTouchEnd: stop,
            onTouchCancel: stop,
        };
    }, [isOn]);
}
