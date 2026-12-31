import { isImmutableTarget, shiftDate } from './block-resolver';
import type { CoachContext } from './context-builder';
import { findTimes, parseDestination } from './destination';
import { untilSunday } from './core-rules';
import { topicLines } from './topic';
import { daysSaid, inFull } from './which';
import { hhmm, lengthOf, minutesOf } from './wording';
import { getCommitmentTravel, toHHMM } from '@/lib/calendar/travel';

/**
 * What the model gets to know, in as few words as possible. Blocks, goals, tasks and
 * commitments have short names (b1, g2, t3, c1), which only the code can turn back.
 */

export interface Named { kind: 'block' | 'goal' | 'todo' | 'commitment'; id: string; title: string; row: any }
export type Names = Map<string, Named>;

/** About three letters to a token in lists like these. */
export const tokensIn = (text: string) => Math.ceil(text.length / 3);
/** For the facts alone, so that every free service takes it with the instructions, the chat and the answer. */
export const MOST_TOKENS = 1_600;

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayOf = (date: string) => DAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
const OVER = ['missed', 'skipped', 'cancelled'];
const LEAST_FREE = 20;

export const blocksIn = (ctx: Pick<CoachContext, 'schedule'>): any[] => [...new Map(
    [...(ctx.schedule.this_week || []), ...(ctx.schedule.around || []), ...(ctx.schedule.tomorrow || []), ...(ctx.schedule.today || [])]
        .map((b: any) => [b.id, b])).values()]
    .sort((a, b) => `${a.date} ${a.start_time}`.localeCompare(`${b.date} ${b.start_time}`));

/** What is fixed every week and has no block of its own that day. It takes its time all the same. */
export const commitmentsOn = (ctx: Partial<Pick<CoachContext, 'commitments'>>, date: string, blocks: any[]): any[] => (ctx.commitments || [])
    .filter(c => (c.days_of_week || []).map(Number).includes(new Date(`${date}T12:00:00Z`).getUTCDay())
        && !blocks.some(b => b.date === date && (b.commitment_id === c.id || (b.title === c.title && hhmm(b.start_time) === hhmm(c.start_time)))))
    .map(c => ({ ...c, date, status: 'planned', block_type: 'anchor', commitment_id: c.id, weekly: true }));

const titleOf = (b: any): string => b.title || String(b.context || '').replace(/^\[LOCKED\/IMMUTABLE\]\s*/, '') || 'Untitled';
const endOf = (b: any) => minutesOf(b.start_time) + (lengthOf(b.start_time, b.end_time) || 1440);

export function buildFacts(ctx: CoachContext, message = ''): { text: string; names: Names; /** What the chat is about, for the end */ topic: string[] } {
    const { current, user } = ctx;
    const clockDate = current.calendar_date ?? current.date;
    const now = minutesOf(current.time);
    const names: Names = new Map();
    const count = { b: 0, g: 0, t: 0, c: 0 };
    const name = (letter: keyof typeof count, kind: Named['kind'], row: any, title: string) => {
        const short = `${letter}${++count[letter]}`;
        names.set(short, { kind, id: row.id, title, row });
        return short;
    };

    const blocks = blocksIn(ctx);
    const today = current.date;
    const isOver = (b: any) => b.date < clockDate || (b.date === clockDate && endOf(b) <= now);

    const line = (b: any) => {
        const notes = [
            b.weekly ? 'every week' : isImmutableTarget(b) && 'fixed',
            b.status === 'done' ? 'done' : OVER.includes(b.status) ? b.status : isOver(b) ? (b.weekly ? 'over' : 'over, not ticked off')
                : b.date === clockDate && minutesOf(b.start_time) <= now && 'now',
        ].filter(Boolean);
        return `${b.weekly ? '' : `${name('b', 'block', b, titleOf(b))} `}${hhmm(b.start_time)}-${hhmm(b.end_time)} ${titleOf(b)}${notes.length ? ` (${notes.join(', ')})` : ''}`;
    };
    /** Where nothing is, on a day with these on it. */
    const free = (date: string, list: any[]) => {
        const wake = minutesOf(user.sleep_end || '07:00');
        let bed = minutesOf(user.sleep_start || '23:00');
        if (bed <= wake) bed = 1439;
        let from = Math.max(wake, date < clockDate ? 1440 : date === clockDate ? now : 0);
        const gaps: string[] = [];
        const gap = (to: number) => { if (to - from >= LEAST_FREE) gaps.push(`${toHHMM(from)}-${toHHMM(to)}`); };
        const taken = list.map(b => {
            const { before, after } = b.weekly ? getCommitmentTravel(b) : { before: 0, after: 0 };
            return { start: minutesOf(b.start_time) - before, end: endOf(b) + after };
        }).sort((a, b) => a.start - b.start);
        for (const { start, end } of taken) {
            gap(Math.min(start, bed));
            from = Math.max(from, end);
        }
        gap(bed);
        return gaps;
    };
    const day = (date: string) => {
        const called = date === today ? 'Today, ' : date === shiftDate(today, 1) ? 'Tomorrow, ' : '';
        const own = blocks.filter(b => b.date === date);
        // What was taken off and would still be to come: its time is free, so it is not told as part of the day
        const off = own.filter(b => OVER.includes(b.status) && !isOver(b));
        const list = [...own.filter(b => !off.includes(b)), ...commitmentsOn(ctx, date, blocks)].sort((a, b) => hhmm(a.start_time).localeCompare(hhmm(b.start_time)));
        const gaps = free(date, list);
        return [`${called}${weekdayOf(date)} ${date}`, ...(list.length ? list.map(line) : ['Nothing planned']),
            gaps.length ? `Free: ${gaps.join(', ')}` : 'No free time',
            ...(off.length ? [`Taken off: ${off.map(line).join('; ')}`] : [])].join('\n');
    };

    const always = [
        `Now: ${weekdayOf(today)} ${today}, ${current.time}.${clockDate !== today
            ? ` It is after midnight and they have not slept yet: "today" and "tonight" are still ${weekdayOf(today)}.` : ''}`,
        `Their day runs from ${hhmm(user.sleep_end || '07:00')} to ${hhmm(user.sleep_start || '23:00')}.`,
        ...atTheTimesNamed(message, ctx, blocks),
    ];
    const near = [day(today), day(shiftDate(today, 1))];
    // Two days back, without what is there every day. "How much did I read this week" needs all of the week
    const monday = shiftDate(untilSunday(today).at(-1)!, -6), twoBack = shiftDate(today, -2);
    const since = /\bweek\b/i.test(message) && monday < twoBack ? monday : twoBack;
    const about = [...(ctx.topic?.blocks ?? []), ...(ctx.topic?.candidates ?? [])];
    const back = blocks.filter(b => b.date < today && (b.date >= since || about.includes(b.id)) && !isImmutableTarget(b));
    if (back.length) near.unshift(['Earlier', ...back.map(b => `${weekdayOf(b.date)} ${b.date} ${line(b)}`)].join('\n'));

    const lists: string[] = [];
    if (ctx.goals.length) lists.push(`Goals: ${ctx.goals.slice(0, 15).map((g: any) => `${name('g', 'goal', g, g.title)} ${g.title}`).join(', ')}`);
    const todos = ctx.todos.filter(t => !t.is_completed).slice(0, 20);
    lists.push(todos.length ? ['To-do list', ...todos.map(t => `${name('t', 'todo', t, t.title)} ${t.title}${t.due_date ? `, due ${t.due_date}` : ''}`)].join('\n') : 'To-do list: empty');
    if (ctx.commitments.length) {
        lists.push(['Fixed every week', ...ctx.commitments.slice(0, 12).map(c => `${name('c', 'commitment', c, c.title)} ${c.title} ${hhmm(c.start_time)}-${hhmm(c.end_time)}, ${(c.days_of_week || []).map(d => DAYS[d]?.slice(0, 3)).join(' ')}`)].join('\n'));
    }
    const known = (ctx.learned_preferences || []).slice(0, 8).map(p => {
        const value = typeof p.preference_value === 'string' || typeof p.preference_value === 'number' ? String(p.preference_value) : p.natural_language;
        return value ? `${p.preference_key.replace(/_/g, ' ')}: ${value}`.slice(0, 120) : '';
    }).filter(Boolean);
    if (known.length) lists.push(['They told you', ...known].join('\n'));
    if (ctx.changes_today?.length) lists.push(['You changed today', ...ctx.changes_today.slice(-3)].join('\n'));

    // Until Sunday, or a week when they name a day after it. The days furthest away go first when it is too much
    const sunday = untilSunday(today).at(-1)!;
    const said = inFull(message);
    const further = /\bnext week\b/i.test(said) || daysSaid(said, { today, calendarDate: clockDate, time: current.time }).some(d => d.dates[0] > sunday);
    const until = further ? shiftDate(today, 7) : sunday;
    const later: string[] = [];
    let used = tokensIn([...always, ...near, ...lists].join('\n\n'));
    const last = blocks.at(-1)?.date ?? today;
    for (let date = shiftDate(today, 2); date <= last && date <= until; date = shiftDate(date, 1)) {
        const before = count.b;
        const text = day(date);
        if (used + tokensIn(text) > MOST_TOKENS) {
            for (let i = before + 1; i <= count.b; i++) names.delete(`b${i}`);
            later.push(`From ${weekdayOf(date)} ${date} on: not listed here. Say so if they ask about it.`);
            break;
        }
        used += tokensIn(text);
        later.push(text);
    }
    // One that is too far away for the list has a name all the same when they are talking about it
    const short = (id: string) => {
        const known = [...names].find(([, n]) => n.id === id)?.[0], row = known ? null : blocks.find(b => b.id === id);
        return known ?? (row && name('b', 'block', row, titleOf(row))) ?? undefined;
    };
    const topic = ctx.topic ? topicLines(ctx.topic, blocks, short, today) : [];
    return { text: [always.join('\n'), ...near, ...later, ...lists].join('\n\n'), names, topic };
}

/** "Am I free at 5?" is worked out here: the model misreads the calendar often enough to matter. */
export function atTheTimesNamed(message: string, ctx: Pick<CoachContext, 'current' | 'user'> & Partial<Pick<CoachContext, 'commitments'>>, known: any[]): string[] {
    const times = findTimes(message);
    if (times.length === 0) return [];
    const today = ctx.current.date;
    const date = parseDestination(message, { today, calendarDate: ctx.current.calendar_date ?? today }, true)?.date ?? today;
    const wake = minutesOf(ctx.user.sleep_end || '07:00');
    const blocks = [...known, ...commitmentsOn(ctx, date, known)].sort((a, b) => `${a.date} ${a.start_time}`.localeCompare(`${b.date} ${b.start_time}`));
    return times.slice(0, 3).map(({ readings }) => {
        const at = readings.find(t => minutesOf(t) >= wake) ?? readings[0];
        const there = blocks.find(b => b.date === date && !OVER.includes(b.status) && minutesOf(b.start_time) <= minutesOf(at) && minutesOf(at) < endOf(b));
        const next = blocks.find(b => b.date === date && !OVER.includes(b.status) && minutesOf(b.start_time) > minutesOf(at));
        return `At ${at} on ${weekdayOf(date)} ${date}: ${there ? `not free, ${titleOf(there)} is on from ${hhmm(there.start_time)} to ${hhmm(there.end_time)}` : `free${next ? ` until ${hhmm(next.start_time)}` : ''}`}.`;
    });
}
