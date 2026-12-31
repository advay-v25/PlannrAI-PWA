import { isImmutableTarget } from './block-resolver';
import { findOpen, loadWeek, minutesIn, untilSunday, type Asked, type Week } from './core-rules';
import { keepsBuffer, nearestFree, roomyFirst, whatIsAt, type CalendarDays, type Room } from './free-time';
import { chatDay, dayName, hhmm, lengthOf, listNames, minutesOf, moveLine, RESCHEDULE_MISSED } from './wording';
import { nextDay } from './understand';
import { aroundBody, mayAddBody } from '@/lib/calendar/body-limit';
import { toHHMM } from '@/lib/calendar/travel';
import { importanceRank, type HasImportance } from '@/lib/goals/importance';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface GoalRow extends HasImportance { id: string; pillar?: string | null }

/** What is read of a block here. */
export interface MissedBlock {
    id: string; date: string; start_time: string; end_time: string
    title?: string | null; context?: string | null; status?: string | null; block_type?: string | null
    goal_id?: string | null; pillar?: string | null; commitment_id?: string | null
}

/** At most this many on one day, as long as another day has room. */
const A_DAY = 2;
const SHORTEST = 30;

/** Missed blocks, most important first: high, medium, low, without a goal, and then the earliest. */
export function mostImportantFirst<B extends { goal_id?: string | null; date: string; start_time: string }>(
    blocks: B[], goals: GoalRow[]
): B[] {
    const rank = (b: B) => importanceRank(goals.find(g => g.id === b.goal_id));
    const when = (b: B) => `${b.date} ${hhmm(b.start_time)}`;
    return [...blocks].sort((a, b) => rank(a) - rank(b) || when(a).localeCompare(when(b)));
}

/** Something that did not happen and could still: not finished, not called off, and not a fixed part of the day. */
export const canBeRescheduled = (block: Pick<MissedBlock, 'status' | 'block_type' | 'commitment_id'>) =>
    ['missed', 'planned', 'in_progress'].includes(block.status || 'planned') && !isImmutableTarget(block) && !block.commitment_id;

/** Has its time gone by? One that ends "before" it starts runs into the next day. */
export function isOver(block: Pick<MissedBlock, 'date' | 'start_time' | 'end_time'>, now: { date: string; time: string }): boolean {
    const past = hhmm(block.end_time) <= hhmm(block.start_time);
    const end = `${past ? nextDay(block.date) : block.date} ${hhmm(block.end_time)}`;
    return end <= `${now.date} ${now.time}`;
}

/** Today up to and including six days from now. Planning a week keeps what was put there. */
export function comingWeek(today: string): string[] {
    const days = [today];
    while (days.length < 7) days.push(nextDay(days[days.length - 1]));
    return days;
}

export interface Move { block: MissedBlock; date: string; start: string; end: string }

/**
 * Finds each block a time, in the order given: the first one has first pick.
 * With `keepPlace` a block has a place already: that one if it is free, then its own day, then the others.
 */
export function planMoves(
    ordered: MissedBlock[], calendar: CalendarDays, goals: GoalRow[], now: { date: string; time: string }, days: string[],
    { keepPlace = false }: { keepPlace?: boolean } = {}
): { moves: Move[]; left: MissedBlock[] } {
    const leaving = ordered.map(b => b.id);
    const isBody = (b: Pick<MissedBlock, 'goal_id' | 'pillar' | 'block_type'>) => (goals.find(g => g.id === b.goal_id)?.pillar || b.pillar) === 'body' && b.block_type === 'goal';
    // Applying a change never goes over a fixed block, not even a cancelled one
    const plan: CalendarDays = {
        ...calendar,
        blocks: calendar.blocks
            .filter(b => !leaving.includes(b.id))
            .map(b => (isImmutableTarget(b) ? { ...b, status: 'planned' } : b)),
    };
    const released = ['missed', 'skipped', 'cancelled'];
    // The next quarter hour, not the one starting this minute
    const notBefore = (date: string) => (date === now.date ? Math.floor(minutesOf(now.time) / 15) * 15 + 15 : 0);
    const moves: Move[] = [];
    const left: MissedBlock[] = [];

    for (const block of ordered) {
        const minutes = minutesIn(block) || SHORTEST;
        const around = minutesOf(block.start_time);
        const own = keepPlace && days.includes(block.date) ? [block.date] : [];
        const bodyOn = (date: string) => (!isBody(block) ? [] : plan.blocks
            .filter(b => b.date === date && !released.includes(b.status) && isBody(b))
            .map(b => ({ goal_id: b.goal_id, start: minutesOf(b.start_time), end: minutesOf(b.start_time) + lengthOf(b.start_time, b.end_time) })));
        const possible = [...own, ...days.filter(date => !own.includes(date))]
            .filter(date => !isBody(block) || mayAddBody(block.goal_id, bodyOn(date), calendar.bodyLimit ?? 1));
        // Two sport blocks on one day only when no other day has room
        const shared = possible.filter(date => bodyOn(date).length > 0);
        const allowed = possible.filter(date => !shared.includes(date));
        const quiet = allowed.filter(date => keepPlace || moves.filter(m => m.date === date).length < A_DAY);
        const start = (date: string, length: number, room: Room = 'any') =>
            nearestFree(plan, date, length, around, { notBefore: notBefore(date), endBy: calendar.windDownStart, keepOff: aroundBody(bodyOn(date)), room });

        // Not only on a quarter hour, and one that has begun may finish
        const free = own.length > 0 && possible.includes(block.date) && !isOver(block, now) && around + minutes <= calendar.windDownStart
            && !aroundBody(bodyOn(block.date)).some(r => r.start < around + minutes && r.end > around)
            && !whatIsAt(plan, block.date, around, around + minutes);
        // It keeps its place. Too close to something else, it goes to one with the buffer that is an hour away at most.
        const crowded = free && around >= notBefore(block.date) && !keepsBuffer(plan, block.date, around, around + minutes);
        const roomier = crowded ? start(block.date, minutes, 'planner') ?? start(block.date, minutes, 'own') : null;
        const kept = roomier !== null && Math.abs(roomier - around) <= 60 ? roomier : around;
        const findIn = (dates: string[], room: Room) => {
            for (const date of dates) {
                const at = start(date, minutes, room);
                if (at !== null) return { date, at, length: minutes };
            }
            return null;
        };
        const longestIn = (dates: string[]) => {
            for (let length = Math.floor((minutes - 1) / 5) * 5; length >= SHORTEST; length -= 5) {
                for (const date of dates) {
                    const at = start(date, length);
                    if (at !== null) return { date, at, length };
                }
            }
            return null;
        };
        const others = allowed.filter(date => !quiet.includes(date));
        const found = (free ? { date: block.date, at: kept, length: minutes } : null) ?? roomyFirst(room => findIn(quiet, room) ?? findIn(others, room))
            ?? longestIn(quiet) ?? longestIn(others) ?? roomyFirst(room => findIn(shared, room)) ?? longestIn(shared);
        if (!found) {
            left.push(block);
            continue;
        }
        const move = { block, date: found.date, start: toHHMM(found.at), end: toHHMM(found.at + found.length) };
        moves.push(move);
        plan.blocks.push({ ...block, date: move.date, start_time: move.start, end_time: move.end, status: 'planned' });
    }
    return { moves, left };
}

/**
 * Open space for each of these by the coach's own rules, in the order given: the first one has first
 * pick. Never shorter, and never instead of something else.
 */
export function spread(week: Week, ordered: MissedBlock[], days: string[]): { moves: Move[]; left: MissedBlock[]; week: Week } {
    const leaving = ordered.map(b => b.id);
    const now: Week = { ...week, calendar: { ...week.calendar, blocks: week.calendar.blocks.filter(b => !leaving.includes(b.id)) } };
    const moves: Move[] = [], left: MissedBlock[] = [];
    for (const block of ordered) {
        const spot = findOpen(now, block, minutesIn(block) || SHORTEST, { days });
        if (!spot) { left.push(block); continue; }
        const move = { block, date: spot.date, start: toHHMM(spot.start), end: toHHMM(Math.min(spot.start + spot.minutes, 1439)) };
        moves.push(move);
        now.calendar.blocks.push({ ...block, date: move.date, start_time: move.start, end_time: move.end, status: 'planned' });
    }
    return { moves, left, week: now };
}

export const nameOf = (b: Pick<MissedBlock, 'title' | 'context'>) => (b.title || b.context || 'a block').trim();
export const moveOps = (moves: Move[]) => moves.map(m => ({ type: 'move_block' as const, block_id: m.block.id, title: nameOf(m.block), new_date: m.date, new_start: m.start, new_end: m.end }));
/** A yes to these moves is a yes to these blocks on these days. */
export const askedOf = (moves: Move[]): Asked => ({ blocks: moves.map(m => m.block.id), dates: [...new Set(moves.map(m => m.date))] });

export interface MissedPlan { said: string; reply: string; ops: any[]; asked: Asked }

/** What Donna answers when these blocks were picked to be rescheduled. Changes nothing. */
export async function rescheduleMissed(
    supabase: SupabaseClient, userId: string, ids: string[], now: { date: string; time: string }
): Promise<MissedPlan> {
    const { data: rows, error } = await supabase
        .from('schedule_blocks').select('*').eq('user_id', userId).in('id', ids);
    if (error) throw new Error(`Could not read the calendar: ${error.message}`);
    const missed = (rows || []).filter((b: MissedBlock) => canBeRescheduled(b) && isOver(b, now));
    if (missed.length === 0) return { said: RESCHEDULE_MISSED, reply: 'Those have already been taken care of.', ops: [], asked: {} };

    const days = comingWeek(now.date), thisWeek = untilSunday(now.date);
    const week = await loadWeek(supabase, userId, [...days, ...thisWeek], now);
    const ordered = mostImportantFirst(missed, week.goals);
    const first = spread(week, ordered, thisWeek);
    // What has no room any more goes into the next one, and the question says which day that is
    const later = spread(first.week, first.left, days.filter(d => !thisWeek.includes(d)));
    const moves = ordered.flatMap(b => [...first.moves, ...later.moves].find(m => m.block === b) ?? []);
    const { left } = later;

    return {
        said: `${RESCHEDULE_MISSED}${onDay(ordered, now.date)}: ${listNames(ordered.map(nameOf))}`,
        reply: [
            moves.length > 0 && `I can move ${moves.length === 1 ? 'this' : 'these'}:\n${moves.map(m => moveLine(m.block, m.date, m.start, m.end, now.date)).join('\n')}`,
            left.length > 0 && `There's no room for ${listNames(left.map(nameOf))} in the next seven days, so ${left.length === 1 ? 'it stays where it is' : 'they stay where they are'}.`,
        ].filter(Boolean).join('\n'),
        ops: moveOps(moves).map((op, i) => ({ ...op, rescheduled_from: moves[i].block.date })), asked: askedOf(moves),
    };
}

/** " on Wednesday", " yesterday", or nothing when the blocks are from different days. */
function onDay(blocks: MissedBlock[], today: string): string {
    if (new Set(blocks.map(b => b.date)).size > 1) return '';
    const { date } = blocks[0];
    const day = dayName(date, today);
    return ['today', 'yesterday'].includes(day) ? ` ${day}` : ` on ${chatDay(date, today)}`;
}
