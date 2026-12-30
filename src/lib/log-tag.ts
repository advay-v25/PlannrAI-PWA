/**
 * What the log says instead of the names of blocks, goals and commitments. Those are the user's own words, and whoever
 * runs the server can read the log.
 */
const ID = /^[0-9a-f]{8}-/i;

/** "block 1a2b3c4d", "goal 1a2b3c4d", or its kind when it has no id yet. */
export function tagOf(thing: unknown): string {
    const { id, goal_id, goalId, block_type } = (thing ?? {}) as Record<string, unknown>;
    const goal = goal_id ?? goalId;
    const short = (value: unknown) => (ID.test(String(value)) ? String(value).slice(0, 8) : String(value));
    if (goal) return `goal ${short(goal)}`;
    if (id) return `${block_type ? 'block' : 'item'} ${short(id)}`;
    return typeof block_type === 'string' ? `a ${block_type} block` : 'a block';
}

const NAMES = new Set(['title', 'context', 'name', 'goal', 'goal_title', 'description', 'content', 'summary', 'label']);

/** An object for the log: without names, also where a sentence has one between quotes. */
export const logText = (value: unknown): string =>
    JSON.stringify(value, (key, v) => (NAMES.has(key) ? undefined : typeof v === 'string' ? v.replace(/"[^"]*"/g, '"…"') : v)) ?? '';
