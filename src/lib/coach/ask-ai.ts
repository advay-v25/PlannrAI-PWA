import { callAI } from '@/lib/ai/unified-client';
import type { MutationLedger, ProposedOption } from '@/types/coach-v4';
import { shiftDate } from './block-resolver';
import type { CoachContext } from './context-builder';
import { buildFacts, weekdayOf, type Names } from './facts';
import { MAX_QUESTIONS } from './next-step';
import { hhmm, lengthOf, minutesOf } from './wording';
import { toHHMM } from '@/lib/calendar/travel';

/**
 * The one call for a message that the code did not understand by itself. The model says what
 * kind of message it is, what Donna says, and what should change, all in one step.
 * What it wants to change is checked in judge.ts before anything happens.
 */

export type Kind = 'chat' | 'question' | 'change' | 'unclear';

export interface Reading {
    kind: Kind;
    say: string;
    ops: any[];
    options: ProposedOption[];
    /** It answers what Donna asked last, so it is still about the same request. */
    answers: boolean;
    /** Operations that named something that does not exist, or that made no sense. */
    dropped: number;
}

/** How Donna writes. */
export const HOW_TO_WRITE = `HOW TO WRITE:
- Write like a text message: one to three short sentences, with contractions.
- Answer first. Don't restate the question, the time or the date.
- No headings, bullet lists or emoji. Never say protocol, optimize, execute, architect, ledger or block ID.
- Use 24-hour times. Say today, tomorrow or a weekday; add the date only for days beyond this week.
- Ask only when you need the answer. Don't end a reply with a question out of habit.
- Be direct and honest. Say so when something is a bad idea.`;

/** How Donna decides between doing something and asking. `decideNextStep` enforces the same rules on what comes back. */
export function actOrAskRules(left: number): string {
    return `WHEN TO JUST DO IT:
- Do it when it is clear which block or task is meant, the user said where it goes or left that to you, and nothing else gets removed, shortened or moved. This covers moving or cancelling one named block, to any day, adding a block or task, marking something done, and saving a preference.
- If the user wants part of a block removed, shorten the block, don't delete it.
- If a message asks for several things, do all of them, or say which one you did not do.
- Fill small gaps with a sensible default and say so: "Added groceries, 18:00 to 19:00."
- If the user asks what you think ("should I skip gym?"), answer that and change nothing.
- If the user asked for exactly that ("replace Reading with Gym"), do not ask them to confirm it.
- There is no setting for this. If they want to be asked first: you ask before you remove something they did not mention, or touch what is locked.

WHEN TO ASK:
Only when the answer changes what happens and you cannot find it in the calendar, the goals, the saved preferences or this conversation:
- two or more blocks fit equally well,
- there is no destination and the user did not leave it to you. Offer times, not an open question,
- it would remove, replace or shorten something the user did not mention,
- it changes a fixed commitment, a goal, or several blocks at once.
One question per message. Never ask the same thing twice. Never ask "are you sure?" about something Undo can reverse.
${left > 0 ? `You may ask ${left} more ${left === 1 ? 'question' : 'questions'} about this request.`
        : 'You have asked enough about this request. Do NOT ask anything: act on your best reading of it. If a wrong guess would delete something or change a goal or commitment, say in one line what is missing and stop.'}`;
}

export function instructions({ user }: Pick<CoachContext, 'user'>, left: number): string {
    return `You are ${user.coach_name}. Your name is ${user.coach_name}. Say it only when they ask who you are.
You are ${user.first_name && user.first_name !== 'there' ? `${user.first_name}'s` : "the user's"} coach in a planner app: warm, direct, on their side.

Answer only their last message. The earlier ones have been answered; they only tell you what "it", "that" or "tomorrow instead" is about.
About a day, name the few things that matter, not meals, routines and free time.
Everything you know is in the facts below. Never make up a block, a time or a fact. If it isn't there, say you don't know.
A feeling is not an order. When they are tired, sad or happy, talk to the person and leave the calendar alone. When they have decided something, back them. When they only tell you something, react to it, don't plan it.

${HOW_TO_WRITE}

${actOrAskRules(left)}

Answer with one JSON object and nothing else:
{"kind":"change","say":"...","ops":[],"options":[],"answers":false}
kind: chat (talk, feelings, thanks, jokes), question (they want to know something), change (calendar, list, goals or settings), unclear (you can't tell what they mean: ask one short question with their own word in it).
ops: what to do now. options: one to three times to choose from, each {"title":"Today at 18:30","ops":[...]}. Leave both empty unless something should change, and never say it is done, or that you will do it, without an op for it.
answers: true if this answers your last question.

Ops. Names like b3 are in the facts; copy them, and never put them in say:
{"do":"move","id":"b3","date":"2026-05-20","start":"17:00","end":"18:00"} also for longer or shorter
{"do":"add","title":"Groceries","date":"2026-05-20","start":"18:00","end":"19:00","goal":"g1"} goal only if it belongs to one
{"do":"remove","id":"b3"} a block, task, goal or commitment
{"do":"done","id":"b3"} a block or task
{"do":"add_task","title":"Buy milk","due":"2026-05-20"} when there is no time
{"do":"add_goal","title":"Spanish","pillar":"mind","minutes_per_day":30,"days_per_week":4} pillar: mind, body or craft
{"do":"change","id":"g1","days_per_week":3} also title, due, minutes_per_day, status (paused, active), time_of_day
{"do":"add_commitment","title":"Choir","start":"18:00","end":"19:30","days":[2]} every week, 0 is Sunday. Only with days and times they gave
{"do":"replan","scope":"day"} or week: when it went wrong and they want it fixed
{"do":"settings","wake_time":"06:30"} also sleep_start, allow_weekend_work, dinner:"20:00-21:00"
{"do":"remember","key":"commute","value":"30 minutes"}

Examples (short: empty fields left out):
"my friend moved to delhi" {"kind":"chat","say":"That's a big change. Were you two close?"}
"gym was too easy today" {"kind":"chat","say":"Nice, you're getting stronger. Add some weight next time."}
"feeling low, everyone's busy" {"kind":"chat","say":"That's a lonely feeling. Text one person anyway, people like being asked."}
"is it going to rain" {"kind":"question","say":"I can't see the weather, only your calendar."}
"still tired but i'll go to practice" {"kind":"chat","say":"Respect. Keep it light if your body complains."}
"what's left tonight" {"kind":"question","say":"Dinner at 19:00, then Yoga from 20:00 to 21:00."}
"when's yoga" {"kind":"question","say":"Tomorrow, 08:00 to 09:00."}
"take call grandma off my list" {"kind":"change","say":"Call grandma is off your list.","ops":[{"do":"remove","id":"t1"}]}
"yoga till 9:30" {"kind":"change","say":"Yoga now runs till 09:30.","ops":[{"do":"move","id":"b3","date":"2026-05-20","start":"08:00","end":"09:30"}]}
"do the other stuff" {"kind":"unclear","say":"What do you mean by the other stuff?"}`;
}

export const HISTORY_MESSAGES = 8;
const LONGEST_OLD_MESSAGE = 300;
type Turn = { role: 'user' | 'assistant'; content: string };

/** Everything that is sent, so a test can measure it. */
export function requestFor(message: string, history: Turn[], ctx: CoachContext, repair?: string) {
    const { text, names } = buildFacts(ctx, message);
    return {
        names,
        systemPrompt: `${instructions(ctx, ctx.questions_left ?? MAX_QUESTIONS)}\n\nFacts from the app, not from the user:\n\n${text}${repair ? `\n\n${repair}` : ''}`,
        messages: history.slice(-HISTORY_MESSAGES).map(({ role, content }) => ({
            role, content: content.length > LONGEST_OLD_MESSAGE ? `${content.slice(0, LONGEST_OLD_MESSAGE)}…` : content,
        })),
        prompt: message,
    };
}
export const ANSWER_TOKENS = 700;

/** Null when no AI answered. `repair` says what was wrong with the first try. */
export async function askAI(message: string, history: Turn[], ctx: CoachContext, repair?: string): Promise<Reading | null> {
    const { names, ...request } = requestFor(message, history, ctx, repair);
    const answer = await callAI({
        ...request, purpose: 'coach', temperature: 0.3, maxTokens: ANSWER_TOKENS, requireJSON: true, deadline: ctx.deadline,
        accept: data => { const r = readReading(data, names, ctx, message); return !!r.say || r.ops.length > 0; },
    });
    if (!answer.success) {
        // What the user wrote stays out of the log
        console.error('[Coach] No AI could be reached');
        return null;
    }
    return readReading(answer.data, names, ctx, message);
}

// ── Reading what came back ──────────────────────────────────────────────────

/** One answer, also when there is a list of them or something around it. The last one is about the newest message. */
function oneOf(data: any): any {
    if (Array.isArray(data)) return data.map(oneOf).filter(d => d && typeof d === 'object').at(-1) ?? null;
    if (!data || typeof data !== 'object') return null;
    if (data.say === undefined && !data.ops) {
        const inside = Object.values(data).find(v => v && typeof v === 'object' && (Array.isArray(v) || 'say' in v));
        if (inside) return oneOf(inside);
    }
    return data;
}

/** Only words: no code, no short names. */
function onlyWords(said: unknown, names: Names, message: string): string {
    const text = typeof said === 'string' ? said : Array.isArray(said) ? said.find(s => typeof s === 'string') ?? '' : '';
    return text
        .replace(/```[\s\S]*?(?:```|$)/g, ' ')
        .replace(/[{[]\s*["{][\s\S]*$/, ' ')
        .replace(/\s*\((?:[bgtc]\d+(?:,\s*)?)+\)/g, '')
        .replace(/\b[bgtc]\d+\b/g, short => (message.includes(short) ? short : names.get(short)?.title ?? short))
        .replace(/\p{Extended_Pictographic}\uFE0F?/gu, '')
        .replace(/[ \t]+/g, ' ').replace(/ ([.,!?])/g, '$1').trim();
}

export function readReading(data: any, names: Names, ctx: CoachContext, message: string): Reading {
    const answer = oneOf(data) ?? {};
    let dropped = 0;
    const read = (list: unknown) => (Array.isArray(list) ? list : list ? [list] : []).flatMap(raw => {
        const op = toOperation(raw, names, ctx);
        if (!op) dropped++;
        return op ?? [];
    });
    const ops = asMoves(read(answer.ops), names);
    const options = (Array.isArray(answer.options) ? answer.options : []).flatMap((o: any, i: number) => {
        const own = read(o?.ops);
        return own.length === 0 ? [] : [{
            id: `opt_${i + 1}`, title: onlyWords(o.title, names, message) || `Option ${i + 1}`, impact: '',
            recommended: i === 0, ledger: { ops: own } as MutationLedger,
        }];
    });
    const kinds: Kind[] = ['chat', 'question', 'change', 'unclear'];
    return {
        kind: kinds.includes(answer.kind) ? answer.kind : ops.length || options.length ? 'change' : 'chat',
        say: onlyWords(answer.say, names, message),
        ops, options, answers: answer.answers === true, dropped,
    };
}

/** Taking something off and putting the same thing back elsewhere is moving it. */
function asMoves(ops: any[], names: Names): any[] {
    const pair = ops.flatMap(gone => {
        const block = gone.op === 'delete_event' && [...names.values()].find(n => n.id === gone.event_id);
        const back = block && ops.find(o => o.op === 'create_event' && o.payload.title.toLowerCase() === block.title.toLowerCase());
        return back ? [{ gone, back }] : [];
    })[0];
    if (!pair) return ops;
    const { gone, back } = pair;
    const { date, start_time, end_time } = back.payload;
    return asMoves(ops.filter(o => o !== back).map(o => (o === gone
        ? { op: 'move_event', event_id: gone.event_id, title: gone.title, date, to_start: start_time, to_end: end_time } : o)), names);
}

const TIME = /^([01]?\d|2[0-4]):([0-5]\d)(?::\d{2})?$/;
const timeOf = (value: unknown): string | null => {
    const m = String(value ?? '').trim().match(TIME);
    return m ? (m[1] === '24' ? '23:59' : `${m[1].padStart(2, '0')}:${m[2]}`) : null;
};
const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

function dateOf(value: unknown, today: string): string | null {
    if (isDate(value)) return Number.isNaN(Date.parse(value)) ? null : value;
    const word = String(value ?? '').trim().toLowerCase();
    if (word === 'today' || word === 'tomorrow') return shiftDate(today, word === 'today' ? 0 : 1);
    return [1, 2, 3, 4, 5, 6, 7].map(n => shiftDate(today, n)).find(d => weekdayOf(d).toLowerCase() === word) ?? null;
}
/** The end of something this long. It ends on the day it starts. */
const endAfter = (start: string, minutes: number) => toHHMM(Math.min(minutesOf(start) + minutes, 1439));
const amount = (value: unknown) => (Number(value) > 0 ? Math.round(Number(value)) : undefined);
const defined = (fields: Record<string, unknown>) => Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null));
const MEALS = ['breakfast', 'lunch', 'dinner'];
const TIMES_OF_DAY = ['morning', 'afternoon', 'evening', 'flexible'];
const PLAIN_SETTINGS = ['wind_down_min', 'allow_weekend_work', 'weekend_intensity', 'notifications_enabled', 'is_workout_protected'];

/** From the model's words to what the patch service expects. Null when it names nothing real. */
function toOperation(raw: any, names: Names, ctx: CoachContext): any | null {
    if (!raw || typeof raw !== 'object') return null;
    const today = ctx.current.calendar_date ?? ctx.current.date;
    const target = names.get(String(raw.id ?? '').trim().toLowerCase());
    const date = dateOf(raw.date, ctx.current.date);
    const start = timeOf(raw.start), end = timeOf(raw.end);
    const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 120) : '';

    switch (String(raw.do ?? '').toLowerCase()) {
        case 'move': {
            if (target?.kind !== 'block' || !start) return null;
            const { row } = target;
            const on = date ?? row.date;
            const until = end ?? endAfter(start, lengthOf(row.start_time, row.end_time));
            // Only its length: what comes after it is looked at before it is done
            return on === row.date && start === hhmm(row.start_time)
                ? { op: 'update_event', event_id: target.id, title: target.title, fields: { start_time: start, end_time: until } }
                : { op: 'move_event', event_id: target.id, title: target.title, date: on, to_start: start, to_end: until };
        }
        case 'add': {
            if (!title) return null;
            if (!start) return { op: 'create_todo', title, payload: defined({ title, due_date: date, priority: 'medium' }) };
            const goal = names.get(String(raw.goal ?? '').toLowerCase());
            const until = end ?? endAfter(start, 60);
            const payload = defined({
                title, date: date ?? today, start_time: start, end_time: until,
                block_type: goal?.kind === 'goal' ? 'goal' : 'flex',
                goal_id: goal?.kind === 'goal' ? goal.id : undefined,
                pillar: goal?.kind === 'goal' ? goal.row.category || goal.row.pillar : undefined,
            });
            return { op: 'create_event', title, payload };
        }
        case 'remove':
            switch (target?.kind) {
                case 'block': return { op: 'delete_event', event_id: target.id, title: target.title };
                case 'todo': return { op: 'delete_todo', todo_id: target.id, title: target.title };
                case 'goal': return { op: 'delete_goal', goal_id: target.id, title: target.title };
                case 'commitment': return { op: 'delete_anchor', anchor_id: target.id, title: target.title };
                default: return null;
            }
        case 'done':
            if (target?.kind === 'block') return { op: 'update_event', event_id: target.id, title: target.title, fields: { status: 'done' } };
            return target?.kind === 'todo' ? { op: 'update_todo', todo_id: target.id, title: target.title, fields: { is_completed: true } } : null;
        case 'add_task':
            return title ? { op: 'create_todo', title, payload: defined({ title, due_date: dateOf(raw.due, ctx.current.date), priority: 'medium' }) } : null;
        case 'add_goal':
            return title ? {
                op: 'create_goal', title, payload: defined({
                    title, pillar: ['mind', 'body', 'craft'].includes(raw.pillar) ? raw.pillar : 'mind',
                    minutes_per_day: amount(raw.minutes_per_day) ?? 60, days_per_week: Math.min(amount(raw.days_per_week) ?? 5, 7),
                    preferred_windows: TIMES_OF_DAY.includes(raw.time_of_day) ? { time_of_day: raw.time_of_day } : undefined,
                }),
            } : null;
        case 'change': {
            if (target?.kind === 'block') return title ? { op: 'update_event', event_id: target.id, title: target.title, fields: { title } } : null;
            if (target?.kind === 'todo') {
                const fields = defined({ title: title || undefined, due_date: dateOf(raw.due, ctx.current.date) });
                return Object.keys(fields).length ? { op: 'update_todo', todo_id: target.id, title: target.title, fields } : null;
            }
            if (target?.kind !== 'goal') return null;
            const fields = defined({
                title: title || undefined, minutes_per_day: amount(raw.minutes_per_day), days_per_week: amount(raw.days_per_week),
                status: ['paused', 'active'].includes(raw.status) ? raw.status : undefined,
                preferred_windows: TIMES_OF_DAY.includes(raw.time_of_day) ? { time_of_day: raw.time_of_day } : undefined,
            });
            return Object.keys(fields).length ? { op: 'update_goal', goal_id: target.id, title: target.title, fields } : null;
        }
        case 'add_commitment': {
            const days = (Array.isArray(raw.days) ? raw.days : []).map(Number).filter((d: number) => d >= 0 && d <= 6);
            return title && start && end && days.length ? { op: 'create_anchor', title, payload: { title, start_time: start, end_time: end, days_of_week: days } } : null;
        }
        case 'replan':
            return raw.scope === 'week' ? { op: 'replan_week', payload: { mode: 'balanced', allow_weekend: true } }
                : raw.scope === 'day' ? { op: 'replan_day', payload: { mode: 'balanced' } } : null;
        case 'settings': {
            const meals = Object.fromEntries(MEALS.flatMap(meal => {
                const [from, to] = String(raw[meal] ?? '').split('-').map(timeOf);
                return from && to ? [[meal, { start: from, end: to }]] : [];
            }));
            const payload = defined({
                wake_time: timeOf(raw.wake_time), sleep_start: timeOf(raw.sleep_start),
                meal_windows: Object.keys(meals).length ? { ...ctx.user.meal_windows, ...meals } : undefined,
                ...Object.fromEntries(PLAIN_SETTINGS.map(k => [k, raw[k]])),
            });
            return Object.keys(payload).length ? { op: 'update_settings', payload } : null;
        }
        case 'remember':
            return typeof raw.key === 'string' && raw.key.trim() && raw.value != null
                ? { op: 'update_memory', key: raw.key.trim().slice(0, 60), value: raw.value, kind: 'preference' } : null;
        default:
            return null;
    }
}
