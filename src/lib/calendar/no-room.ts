import { MEALS, type Meal } from './day-settings';
import { goalName } from './locked';
import { ONE_A_DAY_REASON } from './body-limit';

/** Why a goal is short when the locked blocks are the reason. */
export const LOCKED_REASON = 'locked blocks take up the time';

/**
 * Why a planned block did not get on the calendar.
 * - `commitment`, `daily_limit`, `body_day`, `overlap`, `no_room`: there was no room for it, and that is said.
 * - `there`: it is on the calendar already. `over`: its day is over. `night`: sleep, winding down or the
 *   morning routine, which make way. `malformed`: a mistake of the planner, for the log.
 */
export type SkipCode = 'commitment' | 'daily_limit' | 'body_day' | 'overlap' | 'no_room' | 'there' | 'over' | 'night' | 'malformed';
export const NO_ROOM_CODES: SkipCode[] = ['commitment', 'daily_limit', 'body_day', 'overlap', 'no_room'];

const MOST_NAMES = 4;
const MOST_DAYS = 2;
const listed = (names: string[]) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });

/** "There was no room for Gym on Tuesday." Null when nothing was lost. */
export function noRoomNote(skipped: Array<{ title: string; date: string; code?: SkipCode; body_limit?: boolean }> | null | undefined): string | null {
    const days = new Map<string, Set<string>>();
    for (const s of skipped || []) {
        if (!s.code || !NO_ROOM_CODES.includes(s.code)) continue;
        const name = goalName(s.title) || 'a block';
        days.set(name, (days.get(name) ?? new Set()).add(s.date));
    }
    if (days.size === 0) return null;
    const isMeal = (name: string) => MEALS.includes(name.toLowerCase() as Meal);
    const names = [...days].sort(([a], [b]) => Number(isMeal(a)) - Number(isMeal(b))).map(([name, dates]) => {
        const on = [...dates].filter(Boolean).sort();
        return on.length === 0 ? name : on.length > MOST_DAYS ? `${name} on ${on.length} days` : `${name} on ${listed(on.map(weekday))}`;
    });
    const rest = names.length - MOST_NAMES;
    const isTheLimit = (skipped || []).some(s => s.code === 'body_day' && s.body_limit);
    return `There was no room for ${listed(rest > 0 ? [...names.slice(0, MOST_NAMES), `${rest} more`] : names)}.${isTheLimit ? ` ${ONE_A_DAY_REASON}.` : ''}`;
}

function duration(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return [hours && `${hours} hour${hours === 1 ? '' : 's'}`, rest && `${rest} min`].filter(Boolean).join(' ');
}

/** "Gym is 1 hour short this week: locked blocks take up the time." What a setting does is a sentence of its own. */
export function shortLine(title: string, minutes: number, reasons: string[] = []): string {
    const others = reasons.filter(r => r !== ONE_A_DAY_REASON);
    return `${title} is ${duration(minutes)} short this week${others.length > 0 ? `: ${others.join(', ')}` : ''}.${others.length < reasons.length ? ` ${ONE_A_DAY_REASON}.` : ''}`;
}

/** For where there is no list of what is short: only what is short because of locked blocks, or of one sport block a day. */
export function heldUpNote(shortfalls: Array<{ title: string; short_by_mins: number; held_up_by_locks?: boolean; held_up_by_body_limit?: boolean }> | null | undefined): string | null {
    const lines = (shortfalls || []).filter(s => s.held_up_by_locks).map(s => shortLine(s.title, s.short_by_mins, [LOCKED_REASON]));
    const byLimit = (shortfalls || []).filter(s => s.held_up_by_body_limit && !s.held_up_by_locks);
    // The setting is named once, after the last of them
    lines.push(...byLimit.map((s, i) => shortLine(s.title, s.short_by_mins, i === byLimit.length - 1 ? [ONE_A_DAY_REASON] : [])));
    return lines.length > 0 ? lines.join(' ') : null;
}
