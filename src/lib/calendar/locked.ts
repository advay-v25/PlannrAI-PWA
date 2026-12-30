import { RELEASED_STATUSES } from './released';

interface Lockable { is_locked?: boolean | null; status?: string | null }

/** Locked, and it still takes its time: planning goes around it. */
export const isLocked = (block: Lockable): boolean =>
    !!block.is_locked && !RELEASED_STATUSES.includes(block.status || 'planned');

/** The name of a goal in a block, without what planning puts behind it. */
export const goalName = (title: string | null | undefined): string => (title || '').replace(/ \((Part|Shortened)\)$/, '').trim();

/**
 * Is time in this locked block time for this goal? One that was put on the calendar by hand
 * is not tied to a goal, so there the name says it.
 */
export function isForGoal(
    block: { goal_id?: string | null; commitment_id?: string | null; block_type?: string | null; title?: string | null },
    goal: { id: string; title: string }
): boolean {
    if (block.goal_id) return block.goal_id === goal.id;
    if (block.commitment_id || !['goal', 'flex', undefined, null].includes(block.block_type)) return false;
    return goalName(block.title).toLowerCase() === goal.title.trim().toLowerCase();
}
