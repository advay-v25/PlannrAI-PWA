import { DAY_WORDS, resolveTargetDay } from './block-resolver';
import { isAboutPart, withoutReasons } from './clauses';
import { findDates } from './destination';
import { asksAdvice } from './understand';
import { toWords } from './block-resolver';
import type { CoachContext } from './context-builder';
import { loadCalendarDays, nearestFree, whatIsAt } from './free-time';
import { CoachIntent } from './intent-classifier';
import { decideNextStep, type Question } from './next-step';
import { targetsOf } from './offers';
import type { CoachRequest } from './pending';
import { act, advance, say, type CoachEnv, type Outcome } from './requests';
import { hhmm, listNames, minutesOf, timeAndDay } from './wording';
import { toHHMM } from '@/lib/calendar/travel';
import type { CoachResponse, ProposedOption } from '@/types/coach-v4';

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
        ...[...text.matchAll(new RegExp(`(?<!\\bnot )\\b(?:${DAY_WORDS}|yesterday)\\b`, 'gi'))].map(m => resolveTargetDay(m[0], today).targetDate),
        ...findDates(text, today).flatMap(d => d.date || []),
    ];
}

export interface Weighed { unasked: boolean; destructive: boolean }

/** What the user asked for, against what these operations would do. Pure, so it can be tested directly. */
export function weigh(ops: any[], said: string, ctx: Pick<CoachContext, 'schedule' | 'goals' | 'commitments'> & { current?: { date: string } }): Weighed {
    const words = toWords(said);
    const mentions = (title?: string | null) => toWords(title || '').some(w => w.length > 2 && words.includes(w));
    const blocks = new Map([...(ctx.schedule.this_week || []), ...(ctx.schedule.tomorrow || []), ...(ctx.schedule.today || [])]
        .map((b: any) => [b.id, b]));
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
                if (!named || part || (block && days.length > 0 && !days.includes(block.date))) unasked = true;
                break;
            case 'move_block':
            case 'update_block': {
                const to = newTimes(op);
                if ((op.changes || op.fields)?.status === 'done' && part) unasked = true;
                if (!to.date && !to.start && !to.end) break; // marked done, renamed
                if (!named) unasked = true;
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
                if (!mentions(goalTitle(op.goal_id))) unasked = true;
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
        }
    }
    // Several at once is fine when every one of them was named
    return { unasked, destructive };
}

/** "I'd move Gym to 17:00 today and take Reading off your calendar. Should I?" */
export function describePlan(ops: any[], ctx: Pick<CoachContext, 'schedule' | 'goals'>, today: string): string {
    const blocks = new Map([...(ctx.schedule.this_week || []), ...(ctx.schedule.today || [])].map((b: any) => [b.id, b]));
    const parts = ops.flatMap(op => {
        const block = blocks.get(blockOf(op)!);
        const title = block?.title || block?.context || op.title || op.data?.title || op.payload?.title || 'a block';
        const to = newTimes(op);
        switch (typeOf(op)) {
            case 'move_block': return [`move ${title} to ${timeAndDay(to.date || block?.date || today, to.start || block?.start_time, today)}`];
            case 'delete_block': return [`take ${title} off your calendar`];
            case 'update_block':
                if ((op.changes || op.fields)?.status === 'done') return [`mark ${title} as done`];
                return [to.start && to.end ? `change ${title} to ${hhmm(to.start)} to ${hhmm(to.end)}` : `change ${title}`];
            case 'create_block': return [`add ${title}`];
            case 'replan_day': return ['redo the rest of today'];
            case 'replan_week': return ['redo your week'];
            case 'create_goal': return [`add a goal, ${title}`];
            case 'update_goal': return [`change your ${(ctx.goals || []).find(g => g.id === op.goal_id)?.title || ''} goal`.replace('  ', ' ')];
            case 'delete_goal': return [`delete your ${(ctx.goals || []).find(g => g.id === op.goal_id)?.title || ''} goal`.replace('  ', ' ')];
            case 'create_anchor': return [`block out ${title}`];
            case 'delete_anchor': return ['remove that commitment'];
            default: return [];
        }
    });
    return `I'd ${listNames(parts.length ? parts : ['change a few things'])}. Should I?`;
}

const CHAT = new Set<string>([
    CoachIntent.GENERAL_CHAT, CoachIntent.OUT_OF_SCOPE, CoachIntent.WHAT_NEXT, CoachIntent.EXPLAIN_SCHEDULE,
    CoachIntent.PROGRESS_CHECK, CoachIntent.GOAL_PROGRESS,
]);
export const isChat = (intent: string) => CHAT.has(intent);

const CLAIMS_DONE = /^(?:done|moved|added|cancel+ed|deleted|removed|rescheduled|scheduled)\b|\bI(?:'ve|’ve| have| just)? (?:moved|added|cancel+ed|deleted|removed|rescheduled|scheduled|marked)\b/i;

/** Null when the model asked something it may no longer ask: call it again with no questions left. */
export async function judge(
    env: CoachEnv, response: CoachResponse, message: string, intent: string, asked: Question[], said: string
): Promise<Outcome | null> {
    const ctx = await env.context();
    const plain = (response.dialogue_response || '').trim();
    const ops = response.execution_mode === 'AUTO_EXECUTE' ? response.executed_ledger?.ops || [] : [];
    const options = (response.proposed_options || []).filter(o => o.ledger?.ops?.length).slice(0, 3);

    if (ops.length > 0) return weighAndAct(env, ops, plain, asked, said, ctx);
    if (options.length === 1) return weighAndAct(env, options[0].ledger.ops, plain, asked, said, ctx, options[0]);

    if (options.length > 1) {
        const usable = await onlyFree(env, options);
        const next = decideNextStep({
            target: 'clear', destination: 'given', slot: 'free', unasked: false, destructive: false, modelAsks: true,
        }, asked);
        if (next.step === 'ask') {
            return {
                content: plain || 'Which works?', mode: 'propose', options: usable.map((o, i) => tidy(o, i, ctx, said)),
                pending: { request: null, asked: [...asked, 'open'], intent },
            };
        }
        const safe = usable.find(o => !weigh(o.ledger.ops, said, ctx).unasked);
        return safe ? act(env, safe.ledger.ops, plain) : say("I'd have to change something you didn't mention, so I've left it.");
    }

    if (plain.endsWith('?') && !isChat(intent)) {
        const next = decideNextStep({
            target: 'clear', destination: 'given', slot: 'not_needed', unasked: false, destructive: false, modelAsks: true,
        }, asked);
        if (next.step !== 'ask') return null;
        return { content: plain, mode: 'ask', pending: { request: null, asked: [...asked, 'open'], intent } };
    }
    if (!isChat(intent) && CLAIMS_DONE.test(plain)) {
        console.warn('[Coach] The model claimed a change it did not make');
        return say("I haven't changed anything yet. Tell me what to move and when, and I'll do it.");
    }
    return say(plain, plain.endsWith('?') ? 'ask' : 'acknowledge');
}

async function weighAndAct(
    env: CoachEnv, ops: any[], plain: string, asked: Question[], said: string, ctx: CoachContext, option?: ProposedOption
): Promise<Outcome> {
    const { unasked, destructive } = weigh(ops, said, ctx);
    if (!unasked) {
        // One block going somewhere: the same path as a request read without the model, so it lands on free time
        const request = ops.length === 1 ? asRequest(ops[0], said) : null;
        if (request) return advance(env, request, asked);
        const replan = ops.map(typeOf).find(t => t.startsWith('replan_'));
        return act(env, ops, replan ? `Done. I've redone ${replan === 'replan_week' ? 'your week' : 'the rest of today'}.` : plain);
    }
    const next = decideNextStep({ target: 'clear', destination: 'given', slot: 'free', unasked, destructive }, asked);
    if (next.step === 'ask') {
        return {
            content: describePlan(ops, ctx, env.today), mode: 'propose',
            options: [{ ...(option || {}), id: 'opt_1', title: 'Do it', impact: '', plan: true, recommended: true, ledger: { ops } }],
            pending: { request: null, asked: [...asked, next.question] },
        };
    }
    return say(`${describePlan(ops, ctx, env.today).replace(/\. Should I\?$/, '')}, but you didn't ask for that, so I've left it.`);
}

/** A single move or addition with a time, in the engine's terms. */
function asRequest(op: any, text: string): CoachRequest | null {
    const type = typeOf(op);
    if (type === 'move_block') {
        const { date, start, end } = newTimes(op);
        if (!blockOf(op) || !start || !end) return null;
        return {
            kind: 'move', text: '', block_id: blockOf(op), destination: { date, times: [hhmm(start)], bound: 'at' },
            minutes: minutesOf(end) > minutesOf(start) ? minutesOf(end) - minutesOf(start) : undefined,
        };
    }
    if (type === 'create_block') {
        const data = op.data || op.payload || op.event || {};
        if (!data.title || !data.date || !data.start_time) return null;
        const { title, date, start_time, end_time, ...details } = data;
        const minutes = minutesOf(end_time) - minutesOf(start_time);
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
    const blocks = [...(ctx.schedule.this_week || []), ...(ctx.schedule.today || [])] as any[];
    const removed = (option.ledger.ops as any[]).filter(op => typeOf(op) === 'delete_block')
        .map(op => blocks.find(b => b.id === blockOf(op))?.title || op.title).filter(Boolean);
    const { unasked } = weigh(option.ledger.ops, said, ctx);
    return {
        ...option, id: `opt_${i + 1}`,
        ...(removed.length && unasked ? { replaces: listNames(removed), description: `Replaces ${listNames(removed)}` } : {}),
    };
}
