/** From the most to the least important. The only place with this order. */
const ORDER = ['high', 'medium', 'low'] as const;
export type Importance = (typeof ORDER)[number];

export interface HasImportance { importance?: string | number | null; priority?: string | number | null }

export function importanceOf(goal: HasImportance): Importance {
    // `importance` is what the app writes; `priority` sits at its default
    const p = goal.importance ?? goal.priority;
    if (typeof p === 'number') return p >= 7 ? 'high' : p >= 4 ? 'medium' : 'low';
    return p === 'high' || p === 'low' ? p : 'medium';
}

/** 0 for high, 1 for medium, 2 for low, and 3 without a goal. */
export const importanceRank = (goal: HasImportance | null | undefined): number =>
    goal ? ORDER.indexOf(importanceOf(goal)) : ORDER.length;

const LABELS: Record<Importance, string> = { high: 'High priority', medium: 'Medium priority', low: 'Low priority' };
export const importanceLabel = (importance: Importance): string => LABELS[importance];

/** A new list: high, medium, low. Goals with the same priority stay in the order they were in. */
export const mostImportantGoalsFirst = <G extends HasImportance>(goals: G[]): G[] =>
    [...goals].sort((a, b) => importanceRank(a) - importanceRank(b));

/**
 * The same goals in the places they had, for as long as one of them is open. `places` are the ids
 * as they were shown last. A goal that was not there yet comes at the end, so that nothing moves.
 */
export function keepPlaces<G extends HasImportance & { id: string }>(goals: G[], places: string[]): G[] {
    const known = places.flatMap(id => goals.filter(g => g.id === id));
    return [...known, ...mostImportantGoalsFirst(goals.filter(g => !places.includes(g.id)))];
}
