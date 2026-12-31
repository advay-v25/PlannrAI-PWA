import { callAI } from '@/lib/ai/unified-client';
import { shiftDate } from './block-resolver';
import type { CoachContext } from './context-builder';
import { buildFacts, weekdayOf, type Named, type Names } from './facts';
import { exampleLines } from './examples';
import { hhmm } from './wording';

/**
 * The one call for a message. The AI reads: what kind of message it is, which blocks are meant,
 * and what they said about the new place. It never chooses a time: the code finds the place
 * (core-rules.ts), checks that it is the right block (which.ts), and says what was done.
 */

export type Kind = 'chat' | 'question' | 'change' | 'unclear';

/** What they said about the new place, as the AI read it. Not yet held to what they wrote. */
export interface Where {
    day?: string; time?: string; part?: string; until?: string;
    /** A block or a commitment, or a name such as "dinner" */
    after?: string; before?: string;
    afterId?: string; beforeId?: string;
    /** Minutes. Less than 0 is earlier. */
    later?: number;
    length?: number;
}
export interface Want {
    do: 'move' | 'remove' | 'done' | 'swap' | 'replace' | 'add';
    /** The block that is meant */
    block?: any;
    /** The name they used, when there is no such block */
    missing?: string;
    with?: any;
    title?: string;
    goal?: any;
    to: Where | null;
}

export interface Reading {
    kind: Kind;
    say: string;
    wants: Want[];
    /** Everything that is not a block: tasks, goals, settings. In the terms of the patch service. */
    ops: any[];
    /** One of the few things an answer to her can mean: "another day", "you pick" (casual.ts) */
    reply?: string;
    /** It answers what the coach asked last, so it is still about the same request. */
    answers: boolean;
    /** What named something that does not exist, or made no sense. */
    dropped: number;
    /** b3, for a block */
    shortFor: (id: string) => string;
}

/** How Donna writes. */
export const HOW_TO_WRITE = `Write like a text message: one or two short sentences, never more than three, with contractions. Answer first. No headings, lists or emoji, and no words like protocol, optimize or schedule block. 24-hour times, and 90 minutes is an hour and a half. Say today, tomorrow or a weekday. Be direct and honest. Don't end with a question out of habit.`;

export function instructions({ user }: Pick<CoachContext, 'user'>): string {
    return `You are ${user.coach_name}. Say your name only when they ask who you are.
You are ${user.first_name && user.first_name !== 'there' ? `${user.first_name}'s` : "the user's"} coach in a planner app: warm, direct, on their side.
Read their last message. The earlier ones only say what "it" is about.

Answer with one JSON object and nothing else: {"kind":"change","wants":[],"say":"","answers":false}
kind: chat (talk, feelings, thanks), question (they want to know something), change (calendar, list, goals or settings), unclear (nothing is named: ask which one in say).
answers: true if this answers your last question.

A CHANGE. The app finds the free time and answers. Leave say empty. Never choose or ask for a day, a time or a length. A block or goal they name that can't happen or needs a place is a move with to null.
wants: one for each thing they ask for, in their order.
{"do":"move","id":"b2","to":null} also for reschedule, "missing it today", "no time for it", "can't make it", longer, shorter
to: only what they said about the new place, otherwise null. Together when they said more:
{"day":"2027-01-02"} {"time":"18:00"} {"part":"evening"} {"after":"b7"} {"before":"b7"} {"later":30}, earlier is {"later":-30} {"length":90} {"until":"21:30"}
{"do":"remove","id":"b3"} cancel, skip, drop: a block, task, goal or commitment
{"do":"done","id":"b3"} a block or task
{"do":"swap","id":"b2","with":"b5"} they trade places
{"do":"replace","id":"b2","with":"b5"} b2 comes off and b5 takes its place, or "title":"Gym" for something new
{"do":"add","title":"Groceries","to":{"day":"2027-01-02","time":"18:00","length":60},"goal":"g1"} time on the calendar. goal only if it belongs to one
{"do":"add_task","title":"Buy milk","due":"2027-01-02"} something to remember. With a clock time it is add
{"do":"add_goal","title":"Spanish","pillar":"mind","minutes_per_day":30,"days_per_week":4} only when they say goal, otherwise add. pillar: mind, body or craft
{"do":"change","id":"g1","days_per_week":3} also title, due, minutes_per_day, status (paused, active), time_of_day
{"do":"add_commitment","title":"Choir","start":"18:00","end":"19:30","days":[2]} every week, 0 is Sunday. Only with days and times they gave
{"do":"replan","scope":"day"} or week: only when they want all of it planned again ("fix my day")
{"do":"settings","wake_time":"06:30"} also sleep_start, allow_weekend_work, dinner:"20:00-21:00"
{"do":"remember","key":"commute","value":"30 minutes"}

WHICH ONE. The wrong block is the worst mistake.
- By name, day, time ("my 3 o'clock") or place ("the one after lunch"). Two of one name: the day and time they wrote decide.
- "it", "that": first what they name in the same message, then what the last messages were about.
- "no, yoga at 8" after you took a block of another name: the same request as before, now for the yoga that is at 8. That 8 is not a new time.
- Nothing has that name: {"do":"move","id":null,"name":"yoga"}. Never take something else.
- They text in slang and Hinglish: kal is tomorrow, or yesterday for what is over. "kal ka gym shift kar do" is moving tomorrow's gym.

AN ANSWER TO YOU. If the facts end with what you are talking about, and they only answer that: {"kind":"change","reply":"another day"}, no wants.
reply: yes, no (leave it), another day (not the one you said), not friday, another time, later, earlier, you pick, undo, first, second, both.
A day, a time or "after dinner" is where it goes: a move of that one.

TALK AND QUESTIONS. No wants. Answer in say from the facts below. Never make up a block, a time or a fact: if it isn't there, say you don't know. Never say you changed something, or that you will. Something is only done when the facts say done; "now" is still going on.
A feeling is not an order: react to it, without reading out their day or a pep talk. "Should I?": pick one and say why, and back them when they have decided. About a day, name the few things that matter, not meals and routines.
${HOW_TO_WRITE}

"should i skip yoga" {"kind":"chat","say":"I'd go. If you're tired do half, that still counts."}
"yoga to friday and skip painting" {"kind":"change","wants":[{"do":"move","id":"b3","to":{"day":"2027-01-01"}},{"do":"remove","id":"b9"}]}`;
}

export const HISTORY_MESSAGES = 6;
const LONGEST_OLD_MESSAGE = 300;
type Turn = { role: 'user' | 'assistant'; content: string };

/** Everything that is sent, so a test can measure it. */
export function requestFor(message: string, history: Turn[], ctx: CoachContext, repair?: string) {
    const { text, names, topic } = buildFacts(ctx, message);
    const examples = `More examples:\n${exampleLines(message, ctx, names)}`;
    return {
        names,
        systemPrompt: `${instructions(ctx)}\n\nFacts from the app, not from the user:\n\n${text}\n\n${examples}${topic.length ? `\n\n${topic.join('\n')}` : ''}${repair ? `\n\n${repair}` : ''}`,
        messages: history.slice(-HISTORY_MESSAGES).map(({ role, content }) => ({
            role, content: content.length > LONGEST_OLD_MESSAGE ? `${content.slice(0, LONGEST_OLD_MESSAGE)}…` : content,
        })),
        prompt: message,
    };
}
export const ANSWER_TOKENS = 500;

/** Null when no AI answered. `repair` says what was wrong with the first try. */
export async function askAI(message: string, history: Turn[], ctx: CoachContext, repair?: string): Promise<Reading | null> {
    const { names, ...request } = requestFor(message, history, ctx, repair);
    const answer = await callAI({
        ...request, purpose: 'read', temperature: 0.2, maxTokens: ANSWER_TOKENS, requireJSON: true, deadline: ctx.deadline,
        // One that says something we have no use for is an answer too: the next service would say the same
        accept: data => { const r = readReading(data, names, ctx, message); return !!r.say || !!r.reply || r.ops.length > 0 || r.wants.length > 0 || r.dropped > 0; },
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
    if (data.say === undefined && !data.wants) {
        const inside = Object.values(data).find(v => v && typeof v === 'object' && (Array.isArray(v) || 'say' in v));
        if (inside) return oneOf(inside);
    }
    return data;
}

/** Only words: no code, no short names. */
function onlyWords(said: unknown, names: Names, message: string): string {
    const text = typeof said === 'string' ? said : Array.isArray(said) ? said.find(s => typeof s === 'string') ?? '' : '';
    return text
        // A dash between two halves is not how anybody texts
        .replace(/(?<=\p{L}|[,.!?'’])\s+[—–]\s+(?=\p{L})/gu, ', ').replace(/([,.!?]),(?= )/g, '$1')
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
    const wants: Want[] = [], ops: any[] = [];
    for (const raw of Array.isArray(answer.wants) ? answer.wants : answer.wants ? [answer.wants] : []) {
        const want = toWant(raw, names, ctx);
        const op = want ? null : toOperation(raw, names, ctx);
        if (want) wants.push(want);
        else if (op) ops.push(op);
        else dropped++;
    }
    const kinds: Kind[] = ['chat', 'question', 'change', 'unclear'];
    const some = wants.length > 0 || ops.length > 0 || !!answer.reply;
    return {
        kind: kinds.includes(answer.kind) ? answer.kind : some ? 'change' : 'chat',
        say: onlyWords(answer.say, names, message),
        wants: asOne(wants), ops, answers: answer.answers === true, dropped,
        ...(typeof answer.reply === 'string' && answer.reply.trim() ? { reply: answer.reply.trim().toLowerCase().slice(0, 40) } : {}),
        shortFor: id => [...names].find(([, n]) => n.id === id)?.[0] ?? 'another one',
    };
}

/** Taking something off and putting the same thing back elsewhere is moving it. The same thing twice is once. */
function asOne(wants: Want[]): Want[] {
    const gone = wants.find(w => w.do === 'remove' && w.block && wants.some(o => o.do === 'add' && o.title?.toLowerCase() === w.block.title?.toLowerCase()));
    if (gone) {
        const back = wants.find(o => o.do === 'add' && o.title?.toLowerCase() === gone.block.title?.toLowerCase())!;
        return asOne(wants.filter(w => w !== back).map(w => (w === gone ? { do: 'move', block: gone.block, to: back.to } : w)));
    }
    const key = (w: Want) => `${w.do} ${w.block?.id ?? w.missing ?? w.title} ${JSON.stringify(w.to)}`;
    return wants.filter((w, i) => wants.findIndex(o => key(o) === key(w)) === i);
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
const amount = (value: unknown) => (Number(value) > 0 ? Math.round(Number(value)) : undefined);
const defined = (fields: Record<string, unknown>) => Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null));
const MEALS = ['breakfast', 'lunch', 'dinner'];
const TIMES_OF_DAY = ['morning', 'afternoon', 'evening', 'flexible'];
const PLAIN_SETTINGS = ['wind_down_min', 'allow_weekend_work', 'weekend_intensity', 'notifications_enabled', 'is_workout_protected'];

/** A block or a commitment by its short name, or by its own name when the AI wrote that. */
function named(value: unknown, names: Names): Named | undefined {
    const said = String(value ?? '').trim().toLowerCase();
    if (!said) return undefined;
    const byName = [...names.values()].filter(n => n.kind === 'block' && n.title.trim().toLowerCase() === said);
    return names.get(said) ?? (byName.length === 1 ? byName[0] : undefined);
}

function toWhere(raw: any, names: Names, ctx: CoachContext): Where | null {
    if (!raw || typeof raw !== 'object') return null;
    const beside = (value: unknown) => {
        const at = named(value, names);
        const text = at?.title ?? (typeof value === 'string' && /[a-z]/i.test(value) && !/^b\d+$/i.test(value) ? value.trim() : undefined);
        return { name: text, id: at?.kind === 'block' ? at.id : undefined, time: timeOf(value) ?? undefined };
    };
    const after = beside(raw.after), before = beside(raw.before);
    const number = (value: unknown) => (typeof value !== 'boolean' && value !== null && value !== '' && Number.isFinite(Number(value)) ? Math.round(Number(value)) : undefined);
    const where = defined({
        day: dateOf(raw.day ?? raw.date, ctx.current.date), time: timeOf(raw.time ?? raw.start) ?? after.time ?? before.time,
        part: typeof raw.part === 'string' ? raw.part.toLowerCase() : undefined, until: timeOf(raw.until ?? raw.end),
        after: after.name, afterId: after.id, before: before.name, beforeId: before.id,
        later: number(raw.later) || undefined, length: amount(raw.length),
    }) as Where;
    return Object.keys(where).length > 0 ? where : null;
}

/** What is about a block. Null for anything else. */
function toWant(raw: any, names: Names, ctx: CoachContext): Want | null {
    if (!raw || typeof raw !== 'object') return null;
    let what = String(raw.do ?? '').toLowerCase();
    // {"do":"change","id":"b16","length":120}: all services write it like that now and then
    const beside = Object.fromEntries(['day', 'time', 'part', 'after', 'before', 'later', 'length', 'until'].flatMap(k => (raw[k] != null ? [[k, raw[k]]] : [])));
    const to = toWhere({ ...beside, ...(raw.to && typeof raw.to === 'object' ? raw.to : {}) }, names, ctx);
    if (what === 'change' && to && named(raw.id, names)?.kind === 'block') what = 'move';
    const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 120) : '';
    if (what === 'add') {
        const goal = names.get(String(raw.goal ?? '').toLowerCase());
        return title ? { do: 'add', title, to, ...(goal?.kind === 'goal' ? { goal: goal.row } : {}) } : null;
    }
    if (!['move', 'remove', 'done', 'swap', 'replace'].includes(what)) return null;
    const target = named(raw.id, names);
    // A commitment or a goal, where a block was meant: its name says which one
    if (target && (target.kind === 'commitment' || target.kind === 'goal') && what !== 'remove' && what !== 'done') return { do: what as Want['do'], missing: target.title.trim(), to };
    if (target && target.kind !== 'block') return null;
    if (!target) {
        // A short name that is not there is made up. A word is what they called it
        const called = [raw.name, raw.id].find(v => typeof v === 'string' && v.trim() && !/^[bgtc]?\d+$/i.test(v.trim()) && v !== 'null');
        if (called) return { do: what as Want['do'], missing: called.trim().slice(0, 60), to };
        // No block at all: then it is the one they are talking about
        return ctx.topic?.blocks.length && ['move', 'remove', 'done'].includes(what) ? { do: what as Want['do'], to } : null;
    }
    const other = named(raw.with, names);
    if (what === 'swap' && other?.kind !== 'block') return null;
    if (what === 'replace' && other?.kind !== 'block' && !title) return null;
    return { do: what as Want['do'], block: target.row, to, ...(other?.kind === 'block' ? { with: other.row } : {}), ...(title ? { title } : {}) };
}

/** From the model's words to what the patch service expects. Null when it names nothing real. */
function toOperation(raw: any, names: Names, ctx: CoachContext): any | null {
    if (!raw || typeof raw !== 'object') return null;
    const target = names.get(String(raw.id ?? '').trim().toLowerCase());
    const start = timeOf(raw.start), end = timeOf(raw.end);
    const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 120) : '';

    switch (String(raw.do ?? '').toLowerCase()) {
        case 'remove':
            switch (target?.kind) {
                case 'todo': return { op: 'delete_todo', todo_id: target.id, title: target.title };
                case 'goal': return { op: 'delete_goal', goal_id: target.id, title: target.title };
                case 'commitment': return { op: 'delete_anchor', anchor_id: target.id, title: target.title };
                default: return null;
            }
        case 'done':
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
