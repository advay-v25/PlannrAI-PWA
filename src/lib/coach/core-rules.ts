import type { SupabaseClient } from '@supabase/supabase-js';
import { aroundBody } from '@/lib/calendar/body-limit';
import { isLocked } from '@/lib/calendar/locked';
import { RELEASED_STATUSES } from '@/lib/calendar/released';
import { importanceRank, type HasImportance } from '@/lib/goals/importance';
import { isImmutableTarget, shiftDate, toWords } from './block-resolver';
import { keepsBuffer, loadCalendarDays, nearestFree, roomyFirst, whatIsAt, type CalendarDays, type Room } from './free-time';
import { hhmm, lengthOf, minutesOf } from './wording';

/**
 * The rules for everything the coach does to the calendar.
 *
 * Where a block goes when nobody said where: open space first, on its own day and then the next
 * ones until Sunday, as close to its usual time as it can be. A place that keeps the buffer from
 * Settings on both sides comes before one that does not. Then the place of a block with a
 * lower priority, the same day first. `findPlace` looks for it, and `brokenRule` is the gate:
 * it compares the calendar before and after, and nothing that breaks a rule is written or offered.
 */

export interface Now { date: string; time: string }
export interface RuleGoal extends HasImportance { id: string; pillar?: string | null; category?: string | null }

/** The calendar as the rules see it. `now` is the user's own clock. */
export interface Week { calendar: CalendarDays; goals: RuleGoal[]; now: Now }

/** The days until Sunday, from this one on. */
export function untilSunday(date: string): string[] {
    const left = (7 - new Date(`${date}T12:00:00Z`).getUTCDay()) % 7;
    return Array.from({ length: left + 1 }, (_, i) => shiftDate(date, i));
}
/** The days a block may go to when nobody said: its own, or today when that is over, until Sunday. */
export const daysFor = (block: { date?: string }, now: Now): string[] =>
    untilSunday(block.date && block.date > now.date ? block.date : now.date);

export async function loadWeek(supabase: SupabaseClient, userId: string, dates: string[], now: Now): Promise<Week> {
    const [calendar, goals] = await Promise.all([
        loadCalendarDays(supabase, userId, [...new Set(dates)]),
        supabase.from('goals').select('id, title, pillar, category, importance, priority').eq('user_id', userId),
    ]);
    // Without them nothing has a priority, so nothing would have to give way
    if (goals.error) console.error('[Coach] Could not read the goals:', goals.error.message);
    return { calendar, goals: goals.data || [], now };
}

const endOf = (b: { start_time: string; end_time: string }) => minutesOf(b.start_time) + (lengthOf(b.start_time, b.end_time) || 1440 - minutesOf(b.start_time));
/** How long it is. 23:59 is how the end of the day is saved, so 23:00 to 23:59 is an hour. */
export const minutesIn = (b: { start_time: string; end_time: string }): number => (hhmm(b.end_time) === '23:59' ? 1440 : endOf(b)) - minutesOf(b.start_time);
const nameOf = (b: { title?: string | null; context?: string | null }) => toWords(b.title || b.context || '').join(' ');
const isReleased = (b: { status?: string | null }) => RELEASED_STATUSES.includes(b.status || '');
export const rankOf = (week: Pick<Week, 'goals'>, block: { goal_id?: string | null }) =>
    importanceRank(week.goals.find(g => g.id === block.goal_id));

/** Stays where it is, whatever happens: unless the user names it, and some of it even then. */
export const isFixed = (b: any, now: Now): boolean => isImmutableTarget(b) || !!b.commitment_id || isLocked(b)
    || (b.status || 'planned') !== 'planned' || b.date < now.date || (b.date === now.date && minutesOf(b.start_time) <= minutesOf(now.time));

/** May this one come off to make room for that one? */
export function mayGiveWay(week: Week, out: any, into: { id?: string; goal_id?: string | null; title?: string | null; context?: string | null }): boolean {
    return out.id !== into.id && !isFixed(out, week.now)
        // Not in the list of goals: its priority is not known
        && week.goals.some(g => g.id === out.goal_id) && rankOf(week, out) > rankOf(week, into)
        && out.goal_id !== into.goal_id && nameOf(out) !== nameOf(into);
}

// ── Finding the place ───────────────────────────────────────────────────────

/** `holds`: something is on then, as with a block, and not only a place that is not wanted. */
export interface Range { date: string; start: number; end: number; holds?: boolean }
export interface Spot {
    date: string; start: number; minutes: number;
    /** The block of a lower priority that comes off for it */
    instead?: any;
}
export interface Search {
    days: string[];
    /** As close to this as it can be. Its usual time when left out. */
    around?: number;
    /** Only between these, on every day */
    from?: number;
    until?: number;
    /** Not here: where it is now, what was offered already, a meeting they told about */
    not?: Range[];
    /** Only later than this */
    after?: { date: string; start: number };
    /** One round only: roomy places, or "right after gym", where the buffer does not count. Both rounds when left out. */
    room?: Room;
}
type Movable = { id?: string; title?: string | null; context?: string | null; goal_id?: string | null; block_type?: string | null; date?: string; start_time?: string; end_time?: string; status?: string | null };

const isSport = (week: Week, b: Movable): boolean => {
    const goal = week.goals.find(g => g.id === b.goal_id);
    return (b.block_type ?? 'goal') === 'goal' && (goal?.category || goal?.pillar) === 'body';
};
/** The first quarter of an hour that is still to come. */
const notBefore = (now: Now, date: string) => (date < now.date ? 1441 : date === now.date ? Math.floor(minutesOf(now.time) / 15) * 15 + 15 : 0);

function openOn(week: Week, block: Movable, minutes: number, date: string, search: Search, ignore: string[] = [], keepOff: Array<{ start: number; end: number }> = [], room: Room = search.room ?? 'any'): number | null {
    const { calendar, now } = week;
    if (search.after && date < search.after.date) return null;
    const from = Math.max(search.from ?? 0, notBefore(now, date), search.after?.date === date ? search.after.start + 1 : 0);
    return nearestFree(calendar, date, minutes, search.around ?? minutesOf(block.start_time || '10:00'), {
        ignore: [...(block.id ? [block.id] : []), ...ignore], notBefore: from, endBy: search.until, room,
        keepOff: [...(search.not || []).filter(r => r.date === date), ...keepOff],
    });
}

/** Rule 1: open space, the first day first, and on all of them with the buffer before anything without it. A day with other sport comes last for sport, as that is planned too. */
export function findOpen(week: Week, block: Movable, minutes: number, search: Search): Spot | null {
    const sportOn = (date: string) => (!isSport(week, block) || date === block.date ? [] : week.calendar.blocks
        .filter(b => b.date === date && b.id !== block.id && !isReleased(b) && isSport(week, b)));
    const first = (days: string[], room: Room, apart = false) => {
        for (const date of days) {
            const keepOff = apart ? aroundBody(sportOn(date).map(b => ({ start: minutesOf(b.start_time), end: endOf(b) }))) : [];
            const start = openOn(week, block, minutes, date, search, [], keepOff, room);
            if (start !== null) return { date, start, minutes };
        }
        return null;
    };
    const quiet = search.days.filter(date => sportOn(date).length === 0);
    const other = search.days.filter(date => !quiet.includes(date));
    const look = (room: Room) => first(quiet, room) ?? first(other, room, true) ?? first(other, room);
    return search.room ? look(search.room) : roomyFirst(look);
}

/** Rules 2 and 3: instead of one block with a lower priority. The free time next to it counts. */
export function findInstead(week: Week, block: Movable, minutes: number, search: Search): Spot | null {
    const usual = search.around ?? minutesOf(block.start_time || '10:00');
    const roomy = (s: Spot) => Number(keepsBuffer(week.calendar, s.date, s.start, s.start + minutes, [s.instead.id, ...(block.id ? [block.id] : [])]));
    for (const date of search.days) {
        const spots = week.calendar.blocks
            .filter(b => b.date === date && mayGiveWay(week, b, block))
            .flatMap(b => {
                const start = openOn(week, block, minutes, date, search, [b.id]);
                const inIts = start !== null && start < endOf(b) && start + minutes > minutesOf(b.start_time);
                return inIts ? [{ date, start, minutes, instead: b }] : [];
            })
            // The least important goes first, then where the buffer is kept, then the one closest to the usual time
            .sort((a, b) => rankOf(week, b.instead) - rankOf(week, a.instead) || roomy(b) - roomy(a) || Math.abs(a.start - usual) - Math.abs(b.start - usual));
        if (spots.length > 0) return spots[0];
    }
    return null;
}

export const findPlace = (week: Week, block: Movable, minutes: number, search: Search): Spot | null =>
    findOpen(week, block, minutes, search) ?? findInstead(week, block, minutes, search);

// ── The gate ────────────────────────────────────────────────────────────────

/** What the user said in so many words, or said yes to. Everything else has to keep to the rules. */
export interface Asked {
    /** The blocks they named: nothing else may move, change or go. */
    blocks?: string[];
    /** They said the time, or how much later */
    time?: boolean;
    /** They said how long, or until when */
    length?: boolean;
    /** The days they named, or agreed to */
    dates?: string[];
    /** The one block that comes off for it */
    instead?: string;
}

export type Rule = 'overlap' | 'not asked' | 'fixed' | 'priority' | 'gone by' | 'night' | 'next week' | 'shorter' | 'quarter';
export interface Broken { rule: Rule; block: any; other?: any }

const samePlace = (a: any, b: any) => a.date === b.date && hhmm(a.start_time) === hhmm(b.start_time) && hhmm(a.end_time) === hhmm(b.end_time);

/** The blocks after these operations. New ones get a name of their own. Ops of the patch service. */
export function afterOps(blocks: any[], ops: any[]): any[] {
    let list = blocks.map(b => ({ ...b }));
    ops.forEach((op, i) => {
        const block = list.find(b => b.id === op.event_id);
        const f = op.fields || op.payload || op.event || {};
        const place = (date?: string, start?: string, end?: string) => {
            if (!block || (!date && !start && !end)) return;
            const was = { ...block };
            Object.assign(block, { date: date || block.date, start_time: start || block.start_time, end_time: end || block.end_time });
            // Somewhere else it is planned again
            if (!samePlace(was, block) && isReleased(block)) block.status = 'planned';
        };
        switch (String(op.op).replace(/_event$/, '')) {
            case 'create':
                if (f.date && f.start_time && f.end_time) list.push({ status: 'planned', ...f, id: `new-${i}`, title: f.title || op.title });
                break;
            case 'move': place(op.date || op.new_date, op.to_start || op.start_time, op.to_end || op.end_time); break;
            case 'update':
                place(f.date, f.start_time, f.end_time);
                if (block && f.status) block.status = f.status;
                break;
            case 'delete': list = list.filter(b => b.id !== op.event_id); break;
        }
    });
    return list;
}

/** Which rule a change breaks, or null. `week` holds the calendar before it, on every day it touches. */
export function brokenRule(week: Week, after: any[], asked: Asked = {}): Broken | null {
    const { calendar, now } = week;
    const before = calendar.blocks;
    const named = (b: any) => !!asked.blocks?.includes(b.id);
    const then: CalendarDays = { ...calendar, blocks: after };
    const placed = after.filter(b => {
        const was = before.find(x => x.id === b.id);
        return !was || !samePlace(was, b) || (isReleased(was) && !isReleased(b));
    });

    const gone = before.filter(b => !after.some(x => x.id === b.id));
    for (const b of gone) {
        if (isImmutableTarget(b)) return { rule: 'fixed', block: b };
        if (named(b)) continue;
        if (b.id !== asked.instead) return { rule: 'not asked', block: b };
        if (isFixed(b, now)) return { rule: 'fixed', block: b };
        if (!placed.some(p => mayGiveWay(week, b, p))) return { rule: 'priority', block: b };
    }

    for (const b of placed) {
        const was = before.find(x => x.id === b.id);
        if (was && isImmutableTarget(was)) return { rule: 'fixed', block: was };
        if (was && !named(b)) return { rule: 'not asked', block: was };
        const start = minutesOf(b.start_time), end = endOf(b);
        const other = whatIsAt(then, b.date, start, end, [b.id]);
        if (other) return { rule: 'overlap', block: b, other };

        const starts = !was || was.date !== b.date || hhmm(was.start_time) !== hhmm(b.start_time);
        // The last minute of the day is 23:59
        if (was && end - start < endOf(was) - minutesOf(was.start_time) - (end === 1439 ? 1 : 0) && !asked.length) return { rule: 'shorter', block: b };
        if (starts && !asked.time) {
            if (b.date < now.date || (b.date === now.date && start < minutesOf(now.time))) return { rule: 'gone by', block: b };
            if (start < calendar.dayStart || end > calendar.windDownStart) return { rule: 'night', block: b };
            if (start % 15 !== 0 && !(was && hhmm(was.start_time) === hhmm(b.start_time))) return { rule: 'quarter', block: b };
        }
        const last = untilSunday(was && was.date > now.date ? was.date : now.date).at(-1)!;
        if (b.date > last && !asked.dates?.includes(b.date)) return { rule: 'next week', block: b };
    }
    return null;
}
