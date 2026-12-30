/**
 * A missed block that the user had put at a new time. Its `meta` says where it came
 * from, so that planning a week does not clear it away.
 */
interface Placed { date: string; start_time: string; end_time: string }
interface WithMeta { status?: string | null; meta?: unknown }

interface Origin {
    /** The day it was missed on. The newest one, when it was missed more than once. */
    rescheduled_from?: string;
    /** Where it was planned at first, for copying that week. */
    rescheduled_first?: Placed;
}
const originOf = (block: WithMeta): Origin => (block.meta && typeof block.meta === 'object' ? block.meta : {}) as Origin;

/** `meta` for a block that is about to leave this place. */
export function metaWhenRescheduled(block: Placed & WithMeta, from: string): Record<string, unknown> {
    const { date, start_time, end_time } = block;
    return {
        ...originOf(block),
        rescheduled_from: from,
        rescheduled_first: originOf(block).rescheduled_first ?? { date, start_time, end_time },
    };
}

/** Rescheduled, and still to be done: not finished, and not called off. */
export const isStillWanted = (block: WithMeta): boolean =>
    !!originOf(block).rescheduled_from && ['planned', 'in_progress', 'missed'].includes(block.status || 'planned');

/** Where it was planned at first. Null for a block that was never rescheduled. */
export function firstPlace(block: Placed & WithMeta): Placed | null {
    const { rescheduled_from, rescheduled_first } = originOf(block);
    if (!rescheduled_from) return null;
    return rescheduled_first ?? { date: rescheduled_from, start_time: block.start_time, end_time: block.end_time };
}

/** Was it missed on this day, and is it now on another one? */
export function wasMovedFrom(block: Placed & WithMeta, date: string): boolean {
    const { rescheduled_from, rescheduled_first } = originOf(block);
    return block.date !== date && !!rescheduled_from && (rescheduled_from === date || rescheduled_first?.date === date);
}

export const NO_ROOM = 'no room left after planning the week';

/** "There was no room left for Gym." Null when everything found a place. */
export function noRoomNote(skipped: { title: string; reason: string }[] | null | undefined): string | null {
    const names = (skipped || []).filter(s => s.reason === NO_ROOM).map(s => s.title);
    if (names.length === 0) return null;
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    return `There was no room left for ${list}.`;
}
