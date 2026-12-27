export interface Spring {
    at: number;
    speed: number;
}

/** Longer than this between two frames and the page was busy: the movement goes on from where it was. */
const LONGEST_FRAME = 0.064;
const STEP = 1 / 240;

/** The seconds between two frames that a movement may count. */
export const frameSeconds = (ms: number) => Math.min(LONGEST_FRAME, Math.max(0, ms / 1000));

/**
 * A spring some seconds later. In small steps, so that it moves the same on a slow phone as on a
 * fast one and cannot fly off when a frame takes long.
 */
export function springOn({ at, speed }: Spring, to: number, stiffness: number, damping: number, seconds: number): Spring {
    for (let left = seconds; left > 1e-6; left -= STEP) {
        const d = Math.min(STEP, left);
        speed += ((to - at) * stiffness - speed * damping) * d;
        at += speed * d;
    }
    return { at, speed };
}
