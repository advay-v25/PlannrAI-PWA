/** Marks that say how a block went at its old time. Done and partly done are results, and stay. */
const OLD_TIME_MARKS = ['missed', 'skipped', 'in_progress'];

interface Placed { date: string; start_time: string; end_time: string }
interface Marked extends Placed {
    status?: string | null;
    actual_start_time?: string | null;
    actual_end_time?: string | null;
}

const hhmm = (time: string) => (time || '').slice(0, 5);

/**
 * The actual times, for as far as the row that was read has them. Not every database
 * does, and one unknown column makes it refuse the whole change. So pass the row itself.
 */
function actualTimes(was: Marked, value: (time: string | null) => string | null) {
    return {
        ...('actual_start_time' in was ? { actual_start_time: value(was.actual_start_time ?? null) } : {}),
        ...('actual_end_time' in was ? { actual_end_time: value(was.actual_end_time ?? null) } : {}),
    };
}
/** What to write when the mark goes. */
export const clearedTimes = (was: object) => actualTimes(was as Marked, () => null);

/** A marked block's mark, for putting it back with Undo. Nothing for a block a move never changes. */
export function markOf(was: Marked) {
    return OLD_TIME_MARKS.includes(was.status || '') ? { status: was.status, ...actualTimes(was, time => time) } : {};
}

/**
 * A block that moves to a time still ahead is planned again: what happened at
 * its old time no longer says anything about it. Moving it to another time that
 * has gone by corrects the past, so there the mark stays.
 *
 * Returns the fields to change, empty when the mark stays. `now` is in the user's timezone.
 * Not for a change that sets the status itself: that one wins.
 */
export function markAfterMove(was: Marked, to: Placed, now: { date: string; time: string }) {
    const newStart = was.date !== to.date || hhmm(was.start_time) !== hhmm(to.start_time);
    const newEnd = hhmm(was.end_time) !== hhmm(to.end_time);
    // Giving a block that is running more time does not move it
    if (!newStart && (!newEnd || was.status === 'in_progress')) return {};
    if (!OLD_TIME_MARKS.includes(was.status || '')) return {};
    // One that ends "before" it starts runs to the end of the day
    const end = hhmm(to.end_time) <= hhmm(to.start_time) ? '24:00' : hhmm(to.end_time);
    if (to.date < now.date || (to.date === now.date && end <= now.time)) return {};
    return { status: 'planned' as const, ...clearedTimes(was) };
}
