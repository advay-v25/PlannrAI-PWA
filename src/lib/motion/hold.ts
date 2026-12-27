/** From full to empty after letting go. */
export const DRAIN_MS = 400;
/** How far a finger may leave the button. */
export const HOLD_REACH = 20;
/** A slow phone takes up to about this long for a frame. More, and the page hung. */
const LONGEST_FRAME = 200;

/**
 * How full the button is, 0 to 1, after some more time. Time while the page hung counts for
 * nothing: nobody could see how far it was, or have been let go.
 */
export function fillAfter(filled: number, ms: number, isHeld: boolean, holdMs: number): number {
    if (!isHeld) return Math.max(0, filled - Math.max(0, ms) / DRAIN_MS);
    if (ms > LONGEST_FRAME || ms < 0) return filled;
    // Rounding must not keep it at 0.99999
    const next = filled + ms / holdMs;
    return next > 1 - 1e-6 ? 1 : next;
}

export const isWithinReach = (x: number, y: number, box: { left: number; right: number; top: number; bottom: number }) =>
    x >= box.left - HOLD_REACH && x <= box.right + HOLD_REACH && y >= box.top - HOLD_REACH && y <= box.bottom + HOLD_REACH;
