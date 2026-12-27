export interface Range {
    min: number;
    max: number;
    step: number;
}

export const DAYS: Range = { min: 1, max: 7, step: 1 };
export const MINUTES: Range = { min: 5, max: 180, step: 5 };

export const daysSpoken = (days: number) => (days === 1 ? '1 day a week' : `${days} days a week`);
export const minutesSpoken = (minutes: number) => `${minutes} minutes a day`;

export const LARGEST_TILT = 32;
/** Pixels a second under which the bubble hangs straight. */
const STILL = 60;

export const within = (value: number, { min, max }: Range) => Math.min(max, Math.max(min, value));

/** The value it lands on. Never anything between two steps, or past an end. */
export function nearestStep(value: number, range: Range): number {
    if (!Number.isFinite(value)) return range.min;
    const { min, step } = range;
    return within(min + Math.round((within(value, range) - min) / step) * step, range);
}

/** How far along the line, 0 to 1. */
export const shareOf = (value: number, range: Range) => (within(value, range) - range.min) / (range.max - range.min);

export const valueAt = (share: number, { min, max }: Range) => min + Math.min(1, Math.max(0, share)) * (max - min);

/** The degrees the bubble leans at this many pixels a second. To the right it hangs back to the left. */
export function tiltAt(speed: number): number {
    const over = Math.sign(speed) * Math.max(0, Math.abs(speed) - STILL);
    // + 0: never -0
    return Math.max(-LARGEST_TILT, Math.min(LARGEST_TILT, -over * 0.035)) + 0;
}

/** The bubble, from the middle of the knob: how far up its top is, and half its width. */
export const BUBBLE = { top: 40, half: 22 };

/** The same tilt, but not so far that the bubble's upper corner passes an edge this many pixels away. */
export function tiltWithin(tilt: number, roomLeft: number, roomRight: number): number {
    const room = tilt > 0 ? roomRight : roomLeft;
    const reach = Math.hypot(BUBBLE.top, BUBBLE.half);
    if (room >= reach) return tilt;
    const most = (Math.asin(Math.max(0, room) / reach) - Math.atan2(BUBBLE.half, BUBBLE.top)) * 180 / Math.PI;
    return Math.sign(tilt) * Math.min(Math.abs(tilt), Math.max(0, most)) + 0;
}

/** What a key makes of the value. Null for a key that is nothing to a slider. */
export function valueAfterKey(key: string, value: number, range: Range): number | null {
    const { min, max, step } = range;
    // From between two steps (an older goal) to the next one, not past it
    const steps = (value - min) / step;
    switch (key) {
        case 'ArrowRight': case 'ArrowUp': return within(min + (Math.floor(steps + 1e-9) + 1) * step, range);
        case 'ArrowLeft': case 'ArrowDown': return within(min + (Math.ceil(steps - 1e-9) - 1) * step, range);
        case 'PageUp': return nearestStep(value + step * 3, range);
        case 'PageDown': return nearestStep(value - step * 3, range);
        case 'Home': return min;
        case 'End': return max;
        default: return null;
    }
}
