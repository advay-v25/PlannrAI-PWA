/**
 * Planning starts now. What was before now stays as it is, and so does what is ticked or
 * running, wherever it is. The planner, the writer and the preview all ask here.
 * `now` is where the user lives.
 */
import { isForGoal, isLocked } from './locked';
import { RELEASED_STATUSES } from './released';

export interface Now { date: string; time: string }
interface Placed { date: string; start_time: string; end_time: string; status?: string | null; is_locked?: boolean | null }

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
/** One that ends "before" it starts runs to the end of its day. */
const endOf = (b: Placed) => (minutesOf(b.end_time) <= minutesOf(b.start_time) ? 1440 : minutesOf(b.end_time));

/** The goal cards count these as done. */
export const isDone = (b: { status?: string | null }): boolean => ['done', 'completed', 'partial'].includes(b.status || '');
const isReleased = (b: { status?: string | null }): boolean => RELEASED_STATUSES.includes(b.status || '');

/** The first quarter of an hour that is still to come, in minutes. 1440 when this day has none left. */
export const nextQuarter = (time: string): number => (Math.floor(minutesOf(time) / 15) + 1) * 15;

export const hasStarted = (b: Placed, now: Now): boolean =>
    b.date < now.date || (b.date === now.date && b.start_time.slice(0, 5) <= now.time.slice(0, 5));

const hasEnded = (b: Placed, now: Now): boolean => b.date < now.date || (b.date === now.date && endOf(b) <= minutesOf(now.time));

/** Planning a week that has begun leaves this block where it is. Locked ones and commitments stay besides. */
export const keepsItsPlace = (b: Placed, now: Now): boolean => hasStarted(b, now) || isDone(b) || b.status === 'in_progress';

/** What the preview of a plan shows next to the new blocks. */
export function blocksThatStay<B extends Placed & { block_type?: string | null }>(blocks: B[], from: string | undefined, now: Now): B[] {
    return blocks.filter(b => !isReleased(b) && (isLocked(b) || b.block_type === 'anchor' || (from !== undefined && (b.date < from || keepsItsPlace(b, now)))));
}

/** It is time for its goal: done, or still to come. What nobody did is not, and neither is what was called off. */
export const countsAsTime = (b: Placed, now: Now): boolean => isDone(b) || (!isReleased(b) && !hasEnded(b, now));

/** Minutes a goal has already in a week that is planned from `from` on. */
export function minutesTaken(
    blocks: Array<Placed & { goal_id?: string | null; commitment_id?: string | null; block_type?: string | null; title?: string | null }>,
    goal: { id: string; title: string }, from: string, now: Now
): number {
    return blocks
        .filter(b => (b.goal_id ? b.goal_id === goal.id : b.is_locked && isForGoal(b, goal)))
        .filter(b => countsAsTime(b, now) && (b.date < from || isLocked(b) || keepsItsPlace(b, now)))
        .reduce((sum, b) => sum + endOf(b) - minutesOf(b.start_time), 0);
}
