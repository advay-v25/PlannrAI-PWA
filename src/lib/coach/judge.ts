import { DAY_WORDS, hasEnded, resolveComingDay, STOPWORDS } from './block-resolver';
import { isAboutPart, withoutReasons } from './clauses';
import { findDates, leavesItToDonna, parseDestination } from './destination';
import { asksAdvice } from './understand';
import { toWords } from './block-resolver';
import { endsInTheNight } from './busy-window';
import type { CoachContext } from './context-builder';
import { loadCalendarDays, nearestFree, whatIsAt } from './free-time';
import { decideNextStep, type Question } from './next-step';
import { targetsOf } from './offers';
import type { CoachRequest } from './pending';
import { act, advance, say, type CoachEnv, type Outcome } from './requests';
import { alike, asksForNew, mayMeanNew, names } from './second-one';
import { hhmm, listNames, minutesOf, timeAndDay } from './wording';
import { toHHMM } from '@/lib/calendar/travel';
import type { ProposedOption } from '@/types/coach-v4';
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
    remove: /\b(?:cancel|delete|remove|drop|skip|scrap|clear|get rid|take\b.*\b(?:off|out)|replace|swap|instead|free up|call off|ditch)/i,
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
                const to = newTimes(op);
                if ((op.changes || op.fields)?.status === 'done' && part) unasked = true;
                if (!named) unasked = true;
                if (!to.date && !to.start && !to.end) break; // marked done, renamed
                if (!ASKS.move.test(said)) unasked = true;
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
                if (!ASKS.add.test(said)) unasked = true;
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
export function describePlan(ops: any[], ctx: Pick<CoachContext, 'schedule' | 'goals'>, today: string, pushed: string[] = []): string {
    const blocks = new Map(blocksIn(ctx).map(b => [b.id, b]));
    const parts = ops.flatMap(op => {
        const block = blocks.get(blockOf(op)!);
        const title = block?.title || block?.context || op.title || op.data?.title || op.payload?.title || 'a block';
        const to = newTimes(op);
        switch (typeOf(op)) {
            case 'move_block': return [`move ${title} to ${timeAndDay(to.date || block?.date || today, to.start || block?.start_time, today)}`];
            case 'delete_block': return [`take ${title} off your calendar`];
            case 'update_block':
                if ((op.changes || op.fields)?.status === 'done') return [`mark ${title} as done`];
                return [to.start && to.end ? `have ${title} run from ${hhmm(to.start)} to ${hhmm(to.end)}` : `change ${title}`];
            case 'create_block': return [`add ${title}`];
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
    return `I'd ${listNames(parts.length ? parts : ['change a few things'])}.${cost} Should I?`;
}

const CLAIMS_DONE = /^(?:done|moved|added|cancel+ed|deleted|removed|rescheduled|scheduled)\b|\bI(?:'ve|’ve| have| just)? (?:moved|added|cancel+ed|deleted|removed|rescheduled|scheduled|marked)\b/i;

const NOT_FOUND = "I couldn't find the rest of what you meant on your calendar, so I left that.";

/** What talk can leave behind: something to remember. Anything else in it was not asked for. */
const fitsTalk = (op: any) => typeOf(op) === 'update_memory';

/** Null when the model asked something it may no longer ask: call it again with no questions left. */
export async function judge(env: CoachEnv, reading: Reading, asked: Question[], said: string, about = ''): Promise<Outcome | null> {
    const ctx = await env.context();
    const { kind } = reading;
    const plain = reading.say;
    const talk = kind === 'chat' || kind === 'question';
    const meant = kind === 'unclear' ? [] : talk ? reading.ops.filter(fitsTalk) : reading.ops;
    const ops = asNew(meant, said, ctx);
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
        const usable = await onlyFree(env, options);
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
    const pushed = beyond || request ? [] : await inTheWay(env, ops, ctx);
    const unasked = beyond || pushed.length > 0;
    if (!unasked) {
        // One block going somewhere: the same path as a request read without the model, so it lands on free time
        if (request) {
            const chosen = request.kind !== 'move' || saysWhen(ops[0], said, env, ctx) || leavesItToDonna(said);
            // The time is the model's own idea: the user has not said when
            const title = request.kind === 'move' && blocksIn(ctx).find(b => b.id === request.block_id);
            const known = { ...request, may_mean_new: !!title && mayMeanNew(said, title.title || title.context || '') };
            return advance(env, chosen ? known : { ...known, destination: null }, asked);
        }
        const replan = ops.map(typeOf).find(t => t.startsWith('replan_'));
        return act(env, ops, replan ? `Done. I've redone ${replan === 'replan_week' ? 'your week' : 'the rest of today'}.` : plain);
    }
    const next = decideNextStep({ target: 'clear', destination: 'given', slot: 'free', unasked, destructive }, asked);
    if (next.step === 'ask') {
        return {
            content: describePlan(ops, ctx, env.today, pushed), mode: 'propose',
            options: [{ ...(option || {}), id: 'opt_1', title: 'Do it', impact: '', plan: true, recommended: true, ledger: { ops } }],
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
