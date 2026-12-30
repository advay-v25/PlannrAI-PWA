import { DAY_WORDS, hasEnded, isImmutableTarget, resolveComingDay, STOPWORDS } from './block-resolver';
import { isAboutPart, withoutReasons } from './clauses';
import { findDates, findTimes, leavesItToDonna, parseDestination } from './destination';
import { asksAdvice } from './understand';
import { toWords } from './block-resolver';
import { endsInTheNight, statedLength } from './busy-window';
import type { CoachContext } from './context-builder';
import { loadCalendarDays, nearestFree, whatIsAt } from './free-time';
import { lockedBy } from './apply-patch';
import { decideNextStep, type Question } from './next-step';
import { targetsOf } from './offers';
import type { CoachRequest } from './pending';
import { act, advance, say, type CoachEnv, type Outcome } from './requests';
import { alike, asksForNew, mayMeanNew, names } from './second-one';
import { dayName, hhmm, lengthOf, listNames, nameIs, minutesOf, timeAndDay } from './wording';
import { toHHMM } from '@/lib/calendar/travel';
import type { ProposedOption } from '@/types/coach-v4';
import type { LockedInTheWay } from '@/lib/services/patch-service';
import type { Reading } from './ask-ai';
import { blocksIn } from './facts';

/**
 * The model is told when to ask and when to act. This holds it to that: what it
 * wants to do is weighed here, and `decideNextStep` has the last word.
 */

const typeOf = (op: any): string => String(op.type || op.op || '').replace(/_event$/, '_block');
const blockOf = (op: any): string | undefined => op.block_id || op.event_id;
const newTimes = (op: any) => {
    const f = op.changes || op.fields || {};
    return typeOf(op) === 'move_block'
        ? { date: op.new_date || op.date, start: op.new_start || op.to_start, end: op.new_end || op.to_end }
        : { date: f.date, start: f.start_time, end: f.end_time };
};

const ASKS_FOR_REPLAN = /\b(?:re-?plan|redo|re-?generate|rebuild|re-?organi[sz]e|re-?arrange|plan|start over)\b.*\b(?:day|today|week|schedule|calendar|morning|afternoon|evening|everything)\b/i;
const TO_REPAIR = /\b(?:day|today|schedule|calendar|afternoon|evening|everything)\b.*\b(?:fix|sort)\b|\b(?:fix|sort out)\b.*\b(?:day|today|schedule|calendar|afternoon|evening|everything)\b/i;

/** The days a request names, without the ones it rules out: "tomorrow, not today". */
function daysNamed(said: string, today?: string): string[] {
    if (!today) return [];
    const text = withoutReasons(said);
    return [
        ...[...text.matchAll(new RegExp(`(?<!\\bnot )\\b(?:${DAY_WORDS}|yesterday)\\b`, 'gi'))].map(m => resolveComingDay(m[0], today).targetDate),
        ...findDates(text, today).flatMap(d => d.date || []),
    ];
}

/** Words in a title that do not tell it from any other, so finding one in a message means nothing. */
const COMMON = new Set([...STOPWORDS, 'morning', 'afternoon', 'evening', 'night', 'session', 'daily', 'weekly', 'and', 'your', 'you', 'time']);
/** Naming something is not asking for it to change: "gym was tough" asks for nothing. */
const ASKS = {
    remove: /\b(?:cancel|delete|remove|drop|skip|scrap|clear|get rid|take\b.*\b(?:off|out)|replace|swap|instead|free up|call off|ditch|(?:don['’]?t|do not|no longer) need|any ?more\b)/i,
    move: /\b(?:moved?|moving|remove|take|prefer|rather|nicer|(?<!\b(?:was|felt|went|is)\s)better|re-?schedule|shift|push|postpone|delay|bring|change|put|swap|switch|replace|make|fit|find|place|later|earlier|sooner|instead|miss|missed|catch up|make up|didn['’]?t|did not|couldn['’]?t|can['’]?t|extend|longer|short|shorter|shorten|cut|reduce|trim|start|end|finish|until|back|forward|tomorrow|schedule|split|do)\b/i,
    add: /\b(?:add|schedule|put|book|plan|block|create|set|make|find|fit|need|want|remind|pencil|start|include|squeeze|give me|new|split|do|have|got|break|at \d)\b/i,
};

export interface Weighed { unasked: boolean; destructive: boolean }

/** What the user asked for, against what these operations would do. Pure, so it can be tested directly. */
export function weigh(ops: any[], said: string, ctx: Pick<CoachContext, 'schedule' | 'goals' | 'commitments'> & { current?: { date: string; calendar_date?: string; time?: string } }, /** The messages before, when this one points back at them */ about = ''): Weighed {
    const words = toWords(`${said}\n${about}`);
    const mentions = (title?: string | null) => {
        const all = toWords(title || '').filter(w => w.length > 2);
        const telling = all.filter(w => !COMMON.has(w));
        // A block called just "Morning" has nothing else to go by
        return telling.length > 0 ? telling.some(w => words.includes(w)) : all.length > 0 && all.every(w => words.includes(w));
    };
    const clock = ctx.current?.time ? { calendarDate: ctx.current.calendar_date ?? ctx.current.date, time: ctx.current.time } : null;
    const blocks = new Map(blocksIn(ctx).map(b => [b.id, b]));
    const goalTitle = (id: string) => (ctx.goals || []).find(g => g.id === id)?.title;

    const part = isAboutPart(said);
    const days = daysNamed(said, ctx.current?.date);
    /** Is this the day or the time they wrote? Then it was asked for, whatever the verb: "football is on sunday now". */
    const times = findTimes(said).flatMap(t => t.readings);
    const saidWhere = (to: { date?: string; start?: string }) =>
        (!!to.date && days.includes(to.date)) || (!!to.start && times.includes(hhmm(to.start)));
    const length = statedLength(said);
    let unasked = asksAdvice(said);
    let destructive = false;
    for (const op of ops) {
        const block = blocks.get(blockOf(op)!);
        const named = mentions(block?.title || block?.context || op.title);
        switch (typeOf(op)) {
            case 'delete_block':
                destructive = true;
                if (!named || !ASKS.remove.test(said) || part || (block && days.length > 0 && !days.includes(block.date))) unasked = true;
                // What is over or done is a record of the day
                if (block && (block.status === 'done' || (clock && hasEnded(block, clock)))) unasked = true;
                break;
            case 'move_block':
            case 'update_block': {
                if (op.corrects) break; // "no i meant saturday", about what was just added
                const to = newTimes(op);
                if ((op.changes || op.fields)?.status === 'done' && part) unasked = true;
                if (!named) unasked = true;
                if (!to.date && !to.start && !to.end) break; // marked done, renamed
                const minutes = to.start && to.end ? minutesOf(to.end) - minutesOf(to.start) : 0;
                if (!ASKS.move.test(said) && !saidWhere({ date: to.date === block?.date ? undefined : to.date, start: to.start }) && length !== minutes) unasked = true;
                const shorter = block && to.start && to.end
                    && minutesOf(to.end) - minutesOf(to.start) < minutesOf(block.end_time) - minutesOf(block.start_time);
                if (shorter && !/\b(?:short|shorter|shorten|cut|reduce|trim|less|only|just|\d+\s*(?:min|minutes?|h|hours?))\b/i.test(said)) unasked = true;
                break;
            }
            case 'create_goal':
                destructive = true;
                if (!/\bgoal\b|\bstart\b|\bwant to\b/i.test(said)) unasked = true;
                break;
            case 'update_goal':
            case 'delete_goal':
                destructive = true;
                // The block and the goal have the same name; only "goal" says which is meant
                if (!mentions(goalTitle(op.goal_id)) || !/\bgoals?\b/i.test(said)) unasked = true;
                break;
            case 'create_block':
                // "cricket on sunday 2 to 4"
                if (!ASKS.add.test(said) && !(mentions(op.title) && saidWhere({ date: op.payload?.date, start: op.payload?.start_time }))) unasked = true;
                break;
            case 'delete_todo':
                destructive = true;
                if (!mentions(op.title) || !ASKS.remove.test(said)) unasked = true;
                break;
            case 'create_todo':
            case 'update_todo':
            case 'update_memory':
            case 'create_habit_stack':
                break;
            case 'create_anchor':
            case 'delete_anchor':
                destructive = true;
                if (!mentions(op.title || op.data?.title || op.payload?.title
                    || (ctx.commitments || []).find(c => c.id === op.anchor_id)?.title)) unasked = true;
                break;
            case 'replan_day':
            case 'replan_week':
                if (!ASKS_FOR_REPLAN.test(said)) unasked = true;
                break;
            default: // settings, habit stacks, and anything added later
                destructive = true;
                unasked = true;
        }
    }
    // Several at once is fine when every one of them was named
    return { unasked, destructive };
}

/** "I'd move Gym to 17:00 today and take Reading off your calendar. Should I?" */
export function describePlan(ops: any[], ctx: Pick<CoachContext, 'schedule' | 'goals'>, today: string, pushed: string[] = [], /** Pushed as well, but locked */ locked: LockedInTheWay[] = []): string {
    const blocks = new Map(blocksIn(ctx).map(b => [b.id, b]));
    const parts = ops.flatMap(op => {
        const block = blocks.get(blockOf(op)!);
        const title = block?.title || block?.context || op.title || op.data?.title || op.payload?.title || 'a block';
        const to = newTimes(op);
        switch (typeOf(op)) {
            case 'move_block': {
                const other = block && to.start && to.end && lengthOf(to.start, to.end) !== lengthOf(block.start_time, block.end_time);
                return [`move ${title} to ${timeAndDay(to.date || block?.date || today, to.start || block?.start_time, today)}${other ? `, until ${hhmm(to.end)}` : ''}`];
            }
            case 'delete_block': return [`take ${block && block.date !== today ? `${dayName(block.date, today)}'s ` : ''}${title} off your calendar`];
            case 'update_block':
                if ((op.changes || op.fields)?.status === 'done') return [`mark ${title} as done`];
                return [to.start && to.end ? `have ${title} run from ${hhmm(to.start)} to ${hhmm(to.end)}` : `change ${title}`];
            case 'create_block': {
                const { date, start_time } = op.data || op.payload || {};
                return [`add ${title}${date && start_time ? ` at ${timeAndDay(date, start_time, today)}` : ''}`];
            }
            case 'replan_day': return ['redo the rest of today'];
            case 'replan_week': return ['redo your week'];
            case 'create_goal': return [`add a goal, ${title}`];
            case 'update_goal': return [`change your ${(ctx.goals || []).find(g => g.id === op.goal_id)?.title || ''} goal`.replace('  ', ' ')];
            case 'delete_goal': return [`delete your ${(ctx.goals || []).find(g => g.id === op.goal_id)?.title || ''} goal`.replace('  ', ' ')];
            case 'create_anchor': return [`block out ${title}`];
            case 'delete_anchor': return ['remove that commitment'];
            case 'create_todo': return [`add ${title} to your list`];
            case 'update_todo': return [(op.changes || op.fields)?.is_completed ? `tick off ${title}` : `change ${title} on your list`];
            case 'delete_todo': return [`take ${title} off your list`];
            case 'update_memory': return ['remember something about you'];
            case 'create_habit_stack': return ['add a habit stack'];
            case 'update_settings': return ['change your settings'];
            case 'update_habit_stack': return ['change a habit stack'];
            case 'delete_habit_stack': return ['delete a habit stack'];
            default: return ['change something else'];
        }
    });
    const cost = pushed.length > 0 ? ` That pushes ${listNames(pushed)} later.` : '';
    const held = locked.length > 0 ? ` ${listNames(locked.map(b => b.title))} ${locked.length > 1 ? 'are' : 'is'} locked and would move to ${listNames(locked.map(b => hhmm(b.to!)))}.` : '';
    return `I'd ${listNames(parts.length ? parts : ['change a few things'])}.${cost}${held} Should I?`;
}

const CLAIMS_DONE = /^(?:done|moved|added|cancel+ed|deleted|removed|rescheduled|scheduled)\b|\bI(?:'ve|’ve| have| just)? (?:moved|added|cancel+ed|deleted|removed|rescheduled|scheduled|marked)\b/i;

const NOT_FOUND = "I couldn't find the rest of what you meant on your calendar, so I left that.";

/** What talk can leave behind: something to remember. Anything else in it was not asked for. */
const fitsTalk = (op: any) => typeOf(op) === 'update_memory';

/** Null when the model asked something it may no longer ask: call it again with no questions left. */
export async function judge(env: CoachEnv, reading: Reading, asked: Question[], said: string, about = '', agreed: string | null = null): Promise<Outcome | null> {
    const ctx = await env.context();
    const { kind } = reading;
    // Asked about one thing, she agreed, and they said yes: that is the order for it
    if (agreed && reading.ops.length === 1 && await isOneFreeBlock(env, reading.ops[0], agreed, ctx)) [said, about] = [agreed, ''];
    const plain = reading.say;
    const talk = kind === 'chat' || kind === 'question';
    const meant = kind === 'unclear' ? [] : talk ? reading.ops.filter(fitsTalk) : reading.ops;
    // "my day got messed up, fix it" asks for a day that works, not for an empty one
    const emptied = meant.length > 1 && meant.every(op => typeOf(op) === 'delete_block') && (TO_REPAIR.test(said) || ASKS_FOR_REPLAN.test(said)) && !ASKS.remove.test(said);
    const wanted = emptied ? [{ op: 'replan_day', payload: { mode: 'balanced' } }] : meant.map(op => asSaid(op, said, meant.length === 1, env, ctx));
    const isThere = (op: any) => typeOf(op) === 'create_block' && blocksIn(ctx).find(b => b.date === op.payload?.date
        && hhmm(b.start_time) === op.payload.start_time && (b.title || '').toLowerCase() === op.payload.title?.toLowerCase());
    // Hours nobody named are made up, and would block out every week
    const madeUp = wanted.find(op => typeOf(op) === 'create_anchor' && !/\d|\bnoon\b/.test(`${said}\n${about}`));
    if (madeUp) return say(`From when to when is ${madeUp.title}, and on which days? Then I'll keep that time free every week.`, 'ask');
    // "around 8", and it wants to remove something that is not at 8 and that nobody mentioned
    const times = findTimes(said).flatMap(t => t.readings);
    const besides = (op: any) => {
        const block = typeOf(op) === 'delete_block' && blocksIn(ctx).find(b => b.id === blockOf(op));
        return !!block && times.length > 0 && !ASKS.remove.test(said) && !names(block.title || block.context || '', `${said}\n${about}`)
            && !times.some(t => t >= hhmm(block.start_time) && t < hhmm(block.end_time));
    };
    if (wanted.length > 0 && wanted.every(besides)) return say('Do you want me to change something for that, or were you just telling me?', 'ask');
    const ops = asNew(wanted.filter(op => !isThere(op)), said, ctx);
    const double = wanted.map(isThere).find(Boolean);
    if (double && ops.length === 0) return say(`${nameIs(double.title)} already at ${timeAndDay(double.date, double.start_time, env.today)}.`);
    const options = (kind === 'change' ? reading.options : []).slice(0, 3)
        .map(o => ({ ...o, ledger: { ...o.ledger, ops: asNew(o.ledger.ops, said, ctx) } }));

    if (talk && ops.length > 0) {
        const outcome = await act(env, ops, plain);
        return outcome.mode === 'executed' && plain ? { ...outcome, content: plain } : outcome;
    }
    if (ops.length > 0) {
        const outcome = await weighAndAct(env, ops, plain, asked, said, about, ctx);
        return reading.dropped > 0 && outcome.mode === 'executed' ? { ...outcome, content: `${outcome.content} ${NOT_FOUND}` } : outcome;
    }
    if (options.length === 1) return weighAndAct(env, options[0].ledger.ops, plain, asked, said, about, ctx, options[0]);

    if (options.length > 1) {
        const usable = await withLocked(env, await onlyFree(env, options));
        if (usable.length === 0) {
            // Every time she had is taken: look for others, or say so
            const request = asRequest(options[0].ledger.ops[0], said);
            return request ? advance(env, { ...request, destination: null }, asked) : say("Those times are all taken, so I've left everything as it is.");
        }
        const next = decideNextStep({
            target: 'clear', destination: 'given', slot: 'free', unasked: false, destructive: false, modelAsks: true,
        }, asked);
        if (next.step === 'ask') {
            return {
                content: plain || 'Which works?', mode: 'propose', options: usable.map((o, i) => tidy(o, i, ctx, said)),
                pending: { request: null, asked: [...asked, 'open'] },
            };
        }
        const safe = usable.find(o => !weigh(o.ledger.ops, said, ctx, about).unasked);
        return safe ? act(env, safe.ledger.ops, plain) : say("I'd have to change something you didn't mention, so I've left it.");
    }

    // It knew what to do, but to something that does not exist
    if (kind === 'change' && reading.dropped > 0 && !plain.endsWith('?')) {
        return say("I can't find that on your calendar or your list, so I haven't changed anything. What is it called?", 'ask');
    }
    if (!plain) return say("I didn't get that. Can you say it another way?", 'ask');
    if (plain.endsWith('?') && !talk) {
        const next = decideNextStep({
            target: 'clear', destination: 'given', slot: 'not_needed', unasked: false, destructive: false, modelAsks: true,
        }, asked);
        if (next.step !== 'ask') return null;
        return { content: plain, mode: 'ask', pending: { request: null, asked: [...asked, 'open'] } };
    }
    if (kind !== 'question' && CLAIMS_DONE.test(plain)) {
        console.warn('[Coach] The model claimed a change it did not make');
        return say("I haven't changed anything yet. Tell me what to move and when, and I'll do it.");
    }
    return say(plain, plain.endsWith('?') ? 'ask' : 'acknowledge');
}

/** One block that can be undone, not locked, and no doubt about which. */
async function isOneFreeBlock(env: CoachEnv, op: any, asked: string, ctx: CoachContext): Promise<boolean> {
    if (!['delete_block', 'move_block'].includes(typeOf(op))) return false;
    const clock = { calendarDate: env.calendarDate, time: env.time };
    const ahead = blocksIn(ctx).filter(b => b.status === 'planned' && !hasEnded(b, clock));
    const block = ahead.find(b => b.id === blockOf(op));
    if (!block || isImmutableTarget(block)) return false;
    // "gym" without a day is today's, or the only one there is
    const same = ahead.filter(b => names(b.title || b.context || '', asked));
    const onDay = same.filter(b => b.date === block.date);
    if (onDay.length !== 1 || onDay[0].id !== block.id) return false;
    if (daysNamed(asked, env.today).length === 0 && block.date !== env.today && same.length > 1) return false;
    const { data, error } = await env.supabase.from('schedule_blocks').select('id, is_locked').eq('user_id', env.userId).eq('id', block.id).maybeSingle();
    return !error && !!data && !data.is_locked;
}

const ABOUT_LENGTH = /\b(?:short\w*|long\w*|less|more|only|just|till?|until|ends?|finish\w*|extend\w*|cut|trim|reduce|half|from|\d+(?:\.\d+)?\s*(?:m|mins?|minutes?|h|hrs?|hours?))\b|\d\s*(?:-|–|to)\s*\d/i;
/** The time in these may be that of something else: "i have a meeting at 6, put study before it" */
const OTHER_TIME = /\b(?:before|after|by|till?|until|so|because|cause|since|then|when|while|have|got|but)\b|\d\s*(?:-|–|to)\s*\d/i;
/** "actually no, tomorrow", "i meant saturday": only counts as one when they also say the new day or time. */
const TAKES_BACK = /^\W*(?:(?:actually|oh|oops|ah|hm+)\W+)*(?:no|nope|wait|sorry)\b|\bi meant?\b/i;
const ONE_MORE = /\b(?:and|too|also|as well|again|both|plus|twice|more)\b/i;
const CORRECTS = /\b(?:i meant?|no|not|wait|sorry|instead|rather)\b/i;

/**
 * What the user wrote counts for more than what the model made of it, and what they did not
 * say stays as it is: the one day they named, the time, how long a block is.
 */
function asSaid(raw: any, said: string, alone: boolean, env: CoachEnv, ctx: CoachContext): any {
    const newest = said.split('\n').at(-1)!;
    let op = raw;
    // "i called the dentist": it is done, and nobody asked to throw it away
    if (typeOf(op) === 'delete_todo' && !ASKS.remove.test(said) && names(op.title || '', said)) {
        return { op: 'update_todo', todo_id: op.todo_id, title: op.title, fields: { is_completed: true } };
    }
    const justDone = (title?: string | null) => !!title && !!ctx.changes_today?.at(-1)?.startsWith(`${title}: `);
    // "no i meant saturday" about what was just added moves it, and does not add another
    // So does only a time: "i need to study chemistry", "today, after dinner"
    if (typeOf(op) === 'create_block' && alone && !asksForNew(newest)
        && (CORRECTS.test(newest) || (!names(op.payload.title, newest) && !ONE_MORE.test(newest)))) {
        const same = blocksIn(ctx).filter(b => (b.title || '').toLowerCase() === op.payload.title.toLowerCase());
        if (same.length === 1 && justDone(same[0].title)) {
            const { date, start_time, end_time } = op.payload;
            op = { op: 'move_event', corrects: true, event_id: same[0].id, title: same[0].title, date, to_start: start_time, to_end: end_time };
        }
    }
    const type = typeOf(op);
    const block = type === 'move_block' ? blocksIn(ctx).find(b => b.id === blockOf(op)) : null;
    if (block && alone && TAKES_BACK.test(newest) && justDone(block.title)
        && (daysNamed(newest, env.today).includes(op.date) || findTimes(newest).some(t => t.readings.includes(hhmm(op.to_start))))) op = { ...op, corrects: true };
    if (!(type === 'create_block' && op.payload) && !(block && op.to_start)) return op;

    const now = block ? { date: op.date, start: op.to_start, end: op.to_end } : { date: op.payload.date, start: op.payload.start_time, end: op.payload.end_time };
    let { date, start } = now;
    let minutes = lengthOf(now.start, now.end);
    if (block && !ABOUT_LENGTH.test(said)) minutes = lengthOf(block.start_time, block.end_time);
    // "a bit earlier" is half an hour, or the nearest that is free
    const bit = block && date === block.date && !/\d/.test(said) && newest.match(/\b(?:a (?:little )?bit|a little|slightly)\b.*\b(earlier|sooner|later)\b/i)?.[1].toLowerCase();
    if (bit) start = toHHMM(Math.max(0, minutesOf(block!.start_time) + (bit === 'later' ? 30 : -30)));
    if (alone) {
        const days = [...new Set(daysNamed(newest, env.today))];
        if (days.length === 1 && days[0] !== block?.date && days[0] >= env.today) [date] = days;
        const place = parseDestination(newest, env, !block);
        if (place?.times && place.bound === 'at' && findTimes(newest).length === 1 && !OTHER_TIME.test(newest) && !place.times.includes(hhmm(start))) {
            const off = (t: string) => Math.abs(minutesOf(t) - minutesOf(start));
            [start] = [...place.times].sort((a, b) => off(a) - off(b));
        }
        // Only another day: the time stays
        const all = parseDestination(said, env, true);
        if (block && date !== block.date && all?.date && !all.times && !all.part && !all.near && all.shift === undefined) start = hhmm(block.start_time);
    }
    if (date === now.date && start === now.start && minutes === lengthOf(now.start, now.end)) return op;
    const end = toHHMM(Math.min(minutesOf(start) + minutes, 1439));
    return block ? { ...op, date, to_start: start, to_end: end } : { ...op, payload: { ...op.payload, date, start_time: start, end_time: end } };
}

/** "Add" and "another" never move what is there, also when the model thinks so. */
function asNew(ops: any[], said: string, ctx: CoachContext): any[] {
    if (!asksForNew(said)) return ops;
    return ops.map(op => {
        const block = ['move_block', 'update_block'].includes(typeOf(op)) && blocksIn(ctx).find(b => b.id === blockOf(op));
        const to = newTimes(op);
        const date = to.date || (block && block.date);
        // The same start is a change of its length: "add 30 min to gym"
        // A block nobody mentioned is not wanted twice: moving that one has to be asked
        if (!block || !names(block.title || block.context || '', said) || !to.start || !to.end || (date === block.date && hhmm(to.start) === hhmm(block.start_time))) return op;
        return { type: 'create_block', data: alike(block, { date, start: to.start, end: to.end }) };
    });
}

async function weighAndAct(
    env: CoachEnv, ops: any[], plain: string, asked: Question[], said: string, about: string, ctx: CoachContext, option?: ProposedOption
): Promise<Outcome> {
    const { unasked: beyond, destructive } = weigh(ops, said, ctx, about);
    const request = ops.length === 1 ? asRequest(ops[0], said) : null;
    // One move or addition finds a free place by itself. Anything else would push what is in the way.
    const locked = request && !beyond ? [] : (await lockedBy(env.userId, { operations: ops }, env.supabase)).pushed;
    const held = locked.map(b => b.title);
    const pushed = beyond || request ? [] : (await inTheWay(env, ops, ctx)).filter(title => !held.includes(title));
    // Only something locked is in the way, or it cannot make way: `act` asks about that, or says so
    if (locked.length > 0 && ((!beyond && pushed.length === 0) || locked.some(b => !b.to))) return act(env, ops, plain);
    const unasked = beyond || pushed.length > 0;
    if (!unasked) {
        // One block going somewhere: the same path as a request read without the model, so it lands on free time
        if (request) {
            const chosen = request.kind !== 'move' || saysWhen(ops[0], said, env, ctx) || leavesItToDonna(said);
            // The time is the model's own idea: the user has not said when
            const title = request.kind === 'move' && blocksIn(ctx).find(b => b.id === request.block_id);
            const own = request.kind === 'add' ? parseDestination(said, env, true) : null;
            const guessed = request.kind === 'add' && !own?.times;
            // "after dinner", "in the evening": the code finds the free time there
            const near = own?.near && blocksIn(ctx).some(b => b.date === request.destination?.date && names(b.title || '', own.near!.name));
            const place = guessed && (near || own?.part) ? { ...own, date: request.destination?.date } : request.destination;
            const known = { ...request, destination: place, ...(guessed ? { guessed } : {}), may_mean_new: !!title && mayMeanNew(said, title.title || title.context || '') };
            return advance(env, chosen ? known : { ...known, destination: null }, asked);
        }
        const replan = ops.map(typeOf).find(t => t.startsWith('replan_'));
        return act(env, ops, replan ? `Done. I've redone ${replan === 'replan_week' ? 'your week' : 'the rest of today'}.` : plain);
    }
    const next = decideNextStep({ target: 'clear', destination: 'given', slot: 'free', unasked, destructive }, asked);
    if (next.step === 'ask') {
        return {
            content: describePlan(ops, ctx, env.today, pushed, locked), mode: 'propose',
            options: [{ ...(option || {}), id: 'opt_1', title: 'Do it', impact: '', plan: true, recommended: true, ledger: { ops, ...(locked.length > 0 ? { may_move: locked.map(b => b.id) } : {}) } }],
            pending: { request: null, asked: [...asked, next.question] },
        };
    }
    return say(`${describePlan(ops, ctx, env.today).replace(/\. Should I\?$/, '')}, but you didn't ask for that, so I've left it.`);
}

/** Did the user say where it should go? The day or time the block has now is not an answer to that. */
function saysWhen(op: any, said: string, env: CoachEnv, ctx: CoachContext): boolean {
    if (parseDestination(said, env)) return true;
    const block = blocksIn(ctx).find(b => b.id === blockOf(op));
    const to = newTimes(op);
    // Only its length changes
    if (block && (to.date || block.date) === block.date && hhmm(to.start) === hhmm(block.start_time)) return true;
    // "cancel gym today and do it tomorrow" names two days
    if (to.date && to.date !== block?.date && daysNamed(said, env.today).includes(to.date)) return true;
    // "a bit earlier": how much is left to her
    const by = block && (to.date || block.date) === block.date ? minutesOf(to.start) - minutesOf(block.start_time) : 0;
    if ((by < 0 && /\b(?:earlier|sooner)\b/i.test(said)) || (by > 0 && /\blater\b/i.test(said))) return true;
    const loose = parseDestination(said, env, true);
    if (!loose) return false;
    return !!(loose.part || loose.near || loose.shift !== undefined)
        || (!!loose.times && !loose.times.includes(hhmm(block?.start_time || '')))
        || (!!loose.date && loose.date !== block?.date);
}

/** The titles of blocks these operations would land on, which are not part of them. */
async function inTheWay(env: CoachEnv, ops: any[], ctx: CoachContext): Promise<string[]> {
    const blocks = new Map(blocksIn(ctx).map(b => [b.id, b]));
    const own = ops.map(blockOf).filter(Boolean) as string[];
    const targets = ops.flatMap(op => {
        const type = typeOf(op);
        const block = blocks.get(blockOf(op)!);
        const data = op.data || op.payload || op.event || {};
        const to = type === 'create_block' ? { date: data.date, start: data.start_time, end: data.end_time } : newTimes(op);
        if (!['create_block', 'move_block', 'update_block'].includes(type) || !(to.date || to.start || to.end)) return [];
        const date = to.date || block?.date, start = to.start || block?.start_time, end = to.end || block?.end_time;
        return date && start && end ? [{ date, start: minutesOf(start), end: minutesOf(end) }] : [];
    });
    if (targets.length === 0) return [];
    const calendar = await loadCalendarDays(env.supabase, env.userId, [...new Set(targets.map(t => t.date))]);
    const titles = targets.flatMap(t => {
        const block = t.end > t.start && whatIsAt(calendar, t.date, t.start, t.end, own);
        return block ? [block.title || 'something else'] : [];
    });
    return [...new Set(titles)];
}

/** How long that is. An end in the night means until midnight: a block ends on the day it starts. */
function minutesTo(start: string, end: string): number {
    const from = minutesOf(start), to = minutesOf(end);
    return to > from ? to - from : endsInTheNight(from, to) ? 1440 - from : 0;
}

/** A single move or addition with a time, in the engine's terms. */
function asRequest(op: any, text: string): CoachRequest | null {
    const type = typeOf(op);
    if (type === 'move_block') {
        const { date, start, end } = newTimes(op);
        if (!blockOf(op) || !start || !end) return null;
        return {
            kind: 'move', text: '', block_id: blockOf(op), destination: { date, times: [hhmm(start)], bound: 'at' },
            minutes: minutesTo(start, end) || undefined,
        };
    }
    if (type === 'create_block') {
        const data = op.data || op.payload || op.event || {};
        if (!data.title || !data.date || !data.start_time) return null;
        const { title, date, start_time, end_time, ...details } = data;
        const minutes = end_time ? minutesTo(start_time, end_time) : 0;
        return {
            kind: 'add', text, title, details, minutes: minutes > 0 ? minutes : undefined,
            destination: { date, times: [hhmm(start_time)], bound: 'at' },
        };
    }
    return null;
}

/** Options that only move or add one block must land on free time. One that does not gets the nearest that is. */
async function onlyFree(env: CoachEnv, options: ProposedOption[]): Promise<ProposedOption[]> {
    const single = (o: ProposedOption) => (o.ledger.ops.length === 1 ? targetsOf(o)[0] : undefined);
    const dates = [...new Set(options.map(o => single(o)?.date).filter(Boolean))] as string[];
    if (dates.length === 0) return options;
    const calendar = await loadCalendarDays(env.supabase, env.userId, dates);
    return options.flatMap(option => {
        const target = single(option);
        if (!target) return [option];
        const start = minutesOf(target.start);
        const minutes = minutesOf(target.end) - start;
        const past = target.date < env.calendarDate ? 1441 : target.date === env.calendarDate ? minutesOf(env.time) : 0;
        const own = target.id ? [target.id] : [];
        if (minutes <= 0) return [];
        if (start >= past && !whatIsAt(calendar, target.date, start, start + minutes, own)) return [option];
        const free = nearestFree(calendar, target.date, minutes, start, { ignore: own, notBefore: past });
        if (free === null) return [];
        const [op] = option.ledger.ops as any[];
        const times = { from: toHHMM(free), to: toHHMM(Math.min(free + minutes, 1439)) };
        const data = op.data || op.payload || op.event;
        const moved = typeOf(op) === 'move_block'
            ? { type: 'move_block', block_id: blockOf(op), title: op.title, new_date: target.date, new_start: times.from, new_end: times.to }
            : { type: 'create_block', data: { ...data, start_time: times.from, end_time: times.to } };
        return [{ ...option, ledger: { ...option.ledger, ops: [moved as any] } }];
    });
}

/** An option of several steps may push something locked. Its row says so, and picking it is the yes to that. */
async function withLocked(env: CoachEnv, options: ProposedOption[]): Promise<ProposedOption[]> {
    const looked = await Promise.all(options.map(async option => {
        if (option.ledger.ops.length < 2) return option;
        const { pushed } = await lockedBy(env.userId, { operations: option.ledger.ops }, env.supabase);
        if (pushed.length === 0) return option;
        if (pushed.some(b => !b.to)) return null;
        return {
            ...option, description: `Moves ${listNames(pushed.map(b => `${b.title} (locked) to ${hhmm(b.to!)}`))}`,
            ledger: { ...option.ledger, may_move: pushed.map(b => b.id) },
        };
    }));
    return looked.filter((o): o is ProposedOption => !!o);
}

/** The row says when, or what; the second line says what it costs. */
function tidy(option: ProposedOption, i: number, ctx: CoachContext, said: string): ProposedOption {
    const blocks = blocksIn(ctx);
    const removed = (option.ledger.ops as any[]).filter(op => typeOf(op) === 'delete_block')
        .map(op => blocks.find(b => b.id === blockOf(op))?.title || op.title).filter(Boolean);
    const { unasked } = weigh(option.ledger.ops, said, ctx);
    return {
        ...option, id: `opt_${i + 1}`,
        ...(removed.length && unasked ? { replaces: listNames(removed), description: `Replaces ${listNames(removed)}` } : {}),
    };
}
