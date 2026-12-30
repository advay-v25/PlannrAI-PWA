/**
 * What the other pages will show, fetched while someone is on the first one: for the previews in the menu of a computer,
 * and so that a page is there at once. Only in memory, like the copies of pages: a full page load empties it, and so
 * does whoever leaves an account (`leaveFor`).
 */
import type { DailyReviewResponse } from '@/app/api/daily-review/route';
import type { PastChat } from '@/components/coach/ChatList';
import type { GoalCapacity } from '@/hooks/use-goals-manager';
import type { TodoItem } from '@/hooks/use-todos';
import type { ProfilePreferences } from '@/lib/types/settings';
import type { Commitment, Goal, HabitStack, ScheduleBlock } from '@/types/database';

export interface Ahead {
    /** Of the week with today in it, or of the one it names. */
    calendar: { week: string; blocks: (ScheduleBlock & { goal?: Goal })[]; goals: Goal[]; commitments: Commitment[]; habitStacks: HabitStack[]; inbox: ScheduleBlock[] };
    notes: TodoItem[];
    goals: { goals: Goal[]; capacity: GoalCapacity | null };
    /** Yesterday's. Fetched, and by that not opened. */
    review: DailyReviewResponse;
    /** The messages are in the coach's own store. This says which chat they were. */
    chat: string;
    chats: PastChat[];
    settings: { profile: any; preferences: ProfilePreferences };
}
export type AheadKey = keyof Ahead;

/** Older than this it is asked for again when the mouse goes into the menu. */
export const STALE_MS = 5 * 60_000;

interface Kept { value: unknown; text: string; day: string; at: number; changed: number; isStale: boolean }
const kept = new Map<AheadKey, Kept>();
/** Goes up when an account is left: an answer that was still on its way is not kept. */
let account = 0;
/** Counts the changes to each. */
const changes = new Map<AheadKey, number>();
export interface Asked { account: number; change: number }
/** Taken before something is asked for, and given to `keepAhead` with the answer. */
export const asking = (key: AheadKey): Asked => ({ account, change: changes.get(key) ?? 0 });

const localDay = () => new Date().toLocaleDateString('en-CA');
const holds = (k: Kept | undefined): k is Kept => !!k && k.day === localDay();

export function keepAhead<K extends AheadKey>(key: K, value: Ahead[K], asked: Asked) {
    if (asked.account !== account) return;
    const old = kept.get(key), text = JSON.stringify(value), at = performance.now();
    kept.set(key, { value, text, day: localDay(), at, changed: old?.text === text && holds(old) ? old.changed : at, isStale: asked.change !== (changes.get(key) ?? 0) });
}

/** The last answer, for a picture of the page. */
export const lastAhead = <K extends AheadKey>(key: K): Ahead[K] | undefined => {
    const k = kept.get(key);
    return holds(k) ? (k.value as Ahead[K]) : undefined;
};
/** When what it says last became different. */
export const changedAt = (key: AheadKey) => kept.get(key)?.changed ?? 0;

export const isFresh = (key: AheadKey) => {
    const k = kept.get(key);
    return holds(k) && !k.isStale && performance.now() - k.at < STALE_MS;
};
/** Something was changed since. */
export const isOutdated = (key: AheadKey) => !!kept.get(key)?.isStale;
/** For a page that opens: nothing it knows to be old. It still asks for itself. */
export const freshAhead = <K extends AheadKey>(key: K) => (isFresh(key) ? lastAhead(key) : undefined);

export function forgetAhead() {
    account++;
    kept.clear();
}

const all: AheadKey[] = ['calendar', 'notes', 'goals', 'review', 'chat', 'chats', 'settings'];
/** What a change can show up in, by its address. Anything else, like opening a review, changes no page. */
const TOUCHES: [RegExp, AheadKey[]][] = [
    [/^\/api\/todos/, ['notes', 'calendar']],
    [/^\/api\/coach\/(message|apply|undo|quick-action|conversations)/, all],
    [/^\/api\/(settings|profile|anchors|commitments)/, ['settings', 'calendar', 'goals']],
    [/^\/api\/(calendar|schedule|patch|deviation|next-move|goals|weekly-review|habit|onboarding|ai\/)/, ['calendar', 'goals', 'review', 'notes']],
];
/** Something was changed at this address. What was fetched before that no longer counts as new. */
export function changedAtAddress(address: string) {
    const touched = TOUCHES.find(([pattern]) => pattern.test(address))?.[1] ?? [];
    for (const key of touched) {
        changes.set(key, (changes.get(key) ?? 0) + 1);
        const k = kept.get(key);
        if (k) k.isStale = true;
    }
    if (touched.length > 0 && typeof window !== 'undefined') window.dispatchEvent(new Event('plannrai-changed'));
}
/** Heard of a change made somewhere else. */
export const changedElsewhere = () => changedAtAddress('/api/calendar');
