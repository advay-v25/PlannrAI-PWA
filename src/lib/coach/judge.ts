import { hasEnded, isDestinationAt, isImmutableTarget, STOPWORDS, toWords } from './block-resolver';
import { act, say, type CoachEnv, type Outcome } from './act';
import { carryOut } from './carry-out';
import { splitClauses } from './clauses';
import type { CoachContext } from './context-builder';
import { findTimes, isClose, parseDestination, type DayPart, type Destination } from './destination';
import { blocksIn } from './facts';
import { decideNextStep, type Question } from './next-step';
import type { CoachRequest } from './pending';
import { handleAnswers, kindOf, lastReply, putBackWrongOne } from './requests';
import { answerTopic, answerWhich, givesWay, moveTopic } from './about-topic';
import { clashes, daysRefused, readShort, shortFor, withoutRefusals } from './casual';
import { topicOf } from './topic';
import { asksAdvice, lengthSaid, readRequest } from './understand';
import { undoCoachChange } from './undo';
import { asksForNew, mayMeanNew, names } from './second-one';
import { statedLength } from './busy-window';
import { dayName, hhmm, lengthOf, listNames, minutesOf, nameIs, timeAndDay } from './wording';
import { toHHMM } from '@/lib/calendar/travel';
import type { Reading, Want, Where } from './ask-ai';
import { daysSaid, fixedOne, inFull, isMeant, leavesTopic, namedIn, partsSaid, pointsAt, sameTitle, unknownWords, type Goes, type Look } from './which';
import { describeImmutableBlock } from './response-generator';

/**
 * Holds what the AI read to what they wrote. The AI says which blocks and what they said about the
 * new place. Here it is checked that those are the blocks, and that they did say it. Then the
 * code does it (carry-out.ts), or asks.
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
/** Words in a title that do not tell it from any other, so finding one in a message means nothing. */
const COMMON = new Set([...STOPWORDS, 'morning', 'afternoon', 'evening', 'night', 'session', 'daily', 'weekly', 'and', 'your', 'you', 'time']);
/** Naming something is not asking for it to change: "gym was tough" asks for nothing. */
const ASKS = {
    move: /\b(?:mov(?:e|ed|ing)|re-?schedul\w*|shift\w*|push\w*|put|postpon\w*|delay\w*|bring|swap|switch|change|start|make|miss(?:ed|ing)?|can['’]?t|cannot|won['’]?t|could ?n['’]?t|not able|not (?:gonna|going to)|gotta|needs? to|has to|should|later|earlier|sooner|instead|rather|better|shorter|longer|shorten|extend|until|till|do|fit|find|another|other|new|kar\w*|badal\w*|baad|pehle)\b/i,
    remove: /\b(?:cancel\w*|delete|remove|drop|skip\w*|scrap|clear|get rid|take\b.*\b(?:off|out)|replace|swap|instead|free up|call off|ditch|off|no|not|won['’]?t|can['’]?t|(?:don['’]?t|do not|no longer) need|any ?more|hata\w*|nahi|mat|chhod\w*|chod\w*)\b/i,
    add: /\b(?:add|schedule|put|book|plan|block|create|set|make|find|fit|need|want|remind|pencil|start|include|squeeze|give me|new|split|do|have|got|break|daal\w*|rakh\w*|meeting|at \d)\b/i,
};

/** Goals, commitments, settings: did they ask for this? Blocks are looked at one by one, in `judge`. */
export function unaskedFor(ops: any[], said: string, ctx: Pick<CoachContext, 'goals' | 'commitments'>): boolean {
    const words = toWords(said);
    const mentions = (title?: string | null) => {
        const all = toWords(title || '').filter(w => w.length > 2);
        const telling = all.filter(w => !COMMON.has(w));
        return telling.length > 0 ? telling.some(w => words.includes(w)) : all.length > 0 && all.every(w => words.includes(w));
    };
    return asksAdvice(said) || ops.some(op => {
        switch (typeOf(op)) {
            case 'create_goal': return !/\bgoals?\b/i.test(said);
            // The block and the goal have the same name; only "goal" says which is meant
            case 'update_goal': case 'delete_goal':
                return !mentions((ctx.goals || []).find(g => g.id === op.goal_id)?.title) || !/\bgoals?\b/i.test(said);
            case 'update_block': return !mentions(op.title); // another name for it
            case 'delete_todo': return !mentions(op.title) || !ASKS.remove.test(said);
            case 'create_todo': case 'update_todo': case 'update_memory': return false;
            case 'create_anchor': case 'delete_anchor':
                return !mentions(op.title || op.data?.title || op.payload?.title || (ctx.commitments || []).find(c => c.id === op.anchor_id)?.title);
            case 'replan_day': case 'replan_week': return !ASKS_FOR_REPLAN.test(said) && !TO_REPAIR.test(said);
            default: return true; // settings, and anything added later
        }
    });
}

/** "I'd move Gym to 17:00 today and take Reading off your calendar. Should I?" */
export function describePlan(ops: any[], ctx: Pick<CoachContext, 'schedule' | 'goals'>, today: string): string {
    const blocks = new Map(blocksIn(ctx).map(b => [b.id, b]));
    const parts = ops.flatMap(op => {
        const block = blocks.get(blockOf(op)!);
        const title = String(block?.title || block?.context || op.title || op.data?.title || op.payload?.title || 'a block').trim();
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
            case 'update_settings': return ['change your settings'];
            default: return ['change something else'];
        }
    });
    return `I'd ${listNames(parts.length ? parts : ['change a few things'])}. Should I?`;
}

const CANNOT = /\b(?:(?:won['’]?t|can['’]?t|cannot|not able to|not going to) (?:make|do|be|get|go|come|attend)|i['’]?(?:ll| will) miss|(?:ai ?n['’]?t|is ?n['’]?t|not) (?:happening|gonna happen|going to happen))\b/i;
/** "Padhai ho gayi" */
const DID = /\b(?:done|finished|completed|did it|ho gay[ai]|kar li(?:ya)?|khatam)\b/i;
/** Not "put it back to 6" or "push it back" */
const BACK = /\b(?:change|put|switch|take|move) (?:it|that|this) back\b(?!\s+(?:to|by|an?|\d))|\bundo\b/i;
const TAKE_OFF = /\b(?:cancel\w*|delete|remove|drop|skip\w*|scrap|clear|get rid|off|ditch|any ?more|no longer|this week)\b/i;
const KEEP = /\b(?:keep|leave)\b|\b(?:don['’]?t|do not)\s+(?:cancel|remove|skip|delete|drop|take)\b/i;
const CLAIMS_DONE = /^(?:done|moved|added|cancel+ed|deleted|removed|rescheduled|scheduled)\b|\bI(?:'ve|’ve| have| just)? (?:moved|added|cancel+ed|deleted|removed|rescheduled|scheduled|marked)\b/i;


/** What talk can leave behind: something to remember. Anything else in it was not asked for. */
const fitsTalk = (op: any) => typeOf(op) === 'update_memory';

// ── Where it goes, as far as they said so ───────────────────────────────────

const REFUSES = /\b(?:miss|can['’]?t|cannot|won['’]?t|not able|no time)\b/i;
const CORRECTS = /^\W*(?:(?:actually|oh|oops|ah|hm+)\W+)*(?:no|nope|wait|sorry|not that)\b|\bi mean?t?\b/i;
const LONGER = /\b(?:longer|extend\w*|extra|more|add)\b/i;
const SHORTER = /\b(?:shorter|shorten|less|cut|reduce|trim|remove|off)\b/i;
const VAGUE = /\b(?:bit|little|lil|slightly|thod[aie])\b/i;
/** "The last half hour of gym", "I did 30 minutes of it": a part, not the whole of it. */
const isPart = (text: string) => statedLength(text) !== null || /\b(?:half|part|some|most) of\b/i.test(text);

/** Only the parts of a message about this one, when several things are asked. */
function partFor(text: string, title: string, others: string[]): string {
    if (others.length === 0) return text;
    const parts = splitClauses(text).map(c => c.text);
    const own = parts.findIndex(p => names(title, p));
    if (own < 0) return text;
    // "move gym to 6 and to friday": what follows without a name of its own belongs to it
    const until = parts.findIndex((p, i) => i > own && others.some(other => names(other, p)));
    return parts.slice(own, until < 0 ? undefined : until).join(', ');
}

/** What they said about how long it takes, in minutes. */
function lengthFrom(text: string, to: Where | null, block: any | null, start: string | null): number | undefined {
    const own = block ? lengthOf(block.start_time, block.end_time) : 0;
    const amount = statedLength(text);
    if (to?.until && findTimes(text).some(t => t.readings.includes(to.until!))) {
        const from = minutesOf(start ?? block?.start_time ?? '');
        const minutes = minutesOf(to.until) - from;
        if (minutes > 0) return minutes;
    }
    if (block && (LONGER.test(text) || SHORTER.test(text)) && (amount || to?.length)) {
        if (!amount) return LONGER.test(text) ? own + 30 : own > 45 ? own - 30 : Math.max(15, Math.round(own / 2 / 5) * 5);
        if (!/\bto\s+(?:just |only |about )?(?:half|an?|\d)/i.test(text)) return LONGER.test(text) ? own + amount : own > amount ? own - amount : undefined;
    }
    if (block && !to?.length && !to?.until) return undefined;
    // "half of gym"
    if (block && !amount && /\bhalf\b/i.test(text)) return Math.max(15, Math.round(own / 2 / 5) * 5);
    return lengthSaid(text) ?? amount ?? undefined;
}

/** The numbers in a text that can be a time. */
const NUMBERS = /(?<![\d:.])(\d{1,2})(?:[:.](\d\d))?(?![\d:])(?!\s*(?:min|h(?:ou)?rs?\b|days?\b|weeks?\b|times?\b|%|x\b|k\b))/gi;
/** "Friday, 6 or so" is 18:00 or 06:00. */
function isWritten(text: string, time: string): boolean {
    const [h, m] = time.split(':').map(Number);
    return [...text.matchAll(NUMBERS)].some(([, hour, minute]) => +hour % 12 === h % 12 && +hour <= 24 && Number(minute ?? 0) === m);
}
/** The one hour they wrote, when the AI made something else of it. */
function hourSaid(text: string): string[] | null {
    const all = [...text.matchAll(NUMBERS)].filter(([, h]) => +h >= 1 && +h <= 12);
    if (all.length !== 1) return null;
    const [, h, m = '00'] = all[0];
    return [+h % 12, (+h % 12) + 12].map(x => `${String(x).padStart(2, '0')}:${m}`);
}
/** "2 to 4", "2-4pm": how long that is. */
function spanSaid(text: string, start: string): number | null {
    const span = text.match(/(?<![\d:])(\d{1,2}(?::\d\d)?)\s*(?:am|pm)?\s*(?:to|till|until|-|–)\s*(\d{1,2}(?::\d\d)?)(?![\d:])/i);
    if (!span) return null;
    const [from, to] = [span[1], span[2]].map(t => minutesOf(t.includes(':') ? t : `${t}:00`) % 720);
    return from === minutesOf(start) % 720 ? (to - from + 720) % 720 || null : null;
}

interface Held { destination: Destination | null; minutes?: number; goes: Goes }

/** What the AI read about the new place, without what they did not say. */
export function held(to: Where | null, block: any | null, text: string, env: Pick<CoachEnv, 'today' | 'calendarDate' | 'time'>, corrects = false): Held {
    // "I'll miss studying tomorrow morning, reschedule it": tomorrow morning is where it does not go
    const parts = splitClauses(text).map(c => c.text);
    const open = block && parts.length > 1 ? parts.filter(p => !REFUSES.test(p)).join(', ') : text;
    const dest: Destination = {};
    const own = parseDestination(open, env, !block);
    const days = daysSaid(open, env);
    const lengthOnly = !!block && (LONGER.test(open) || SHORTER.test(open)) && statedLength(open) !== null;

    const said = days.find(d => to?.day && d.dates.includes(to.day)) ?? (to?.day && days.length === 1 ? days[0] : undefined);
    if (said) {
        const day = said.dates.includes(to!.day!) && to!.day! >= env.today ? to!.day! : said.dates[0];
        const date = day === env.today ? env.calendarDate : day;
        // "tomorrow's gym" is where it is now
        const whose = !!block && /^['’]?s\s/.test(open.slice(said.index + said.word.length)) && namedIn(open.slice(said.index + said.word.length + 2, said.index + said.word.length + 40), [block]).length > 0;
        if (!whose && (!block || date !== block.date || isDestinationAt(open, said.index))) dest.date = date;
    } else if (own?.date && days.some(d => isDestinationAt(open, d.index) && d.dates.includes(own.date!))) dest.date = own.date;

    const times = findTimes(open);
    const time = times.find(t => to?.time && t.readings.includes(to.time)) ?? (to?.time && times.length === 1 ? times[0] : undefined)
        ?? (own?.times && !to?.until && !lengthOnly ? times.find(t => own.times!.every(r => t.readings.includes(r))) : undefined);
    const span = to?.time ? spanSaid(open, to.time) : null;
    if (to?.time && (span || (!time && isWritten(open, to.time)))) {
        dest.times = [to.time];
        dest.bound = 'at';
    } else if (to?.time && !time && hourSaid(open)) {
        dest.times = hourSaid(open)!;
        dest.bound = 'at';
    } else if (time) {
        const isWhereItIs = !!block && !dest.date && time.readings.includes(hhmm(block.start_time))
            && (corrects || (!isDestinationAt(open, time.index) && !/\b(?:put|set|make|keep)\b/i.test(open)));
        if (!isWhereItIs) {
            dest.times = to?.time && time.readings.includes(to.time) ? [to.time, ...time.readings.filter(r => r !== to.time)] : time.readings;
            const lead = open.slice(0, time.index).match(/\b(after|before|by)\s+(?:about\s+|around\s+)?$/i)?.[1].toLowerCase();
            dest.bound = lead === 'after' ? 'after' : lead ? 'before' : 'at';
        }
    }
    // "To Saturday morning", and the AI only gave Saturday. "The evening one to Friday" says which one it is
    const goal = open.match(/\b(?:mov\w*|put|shift\w*|push\w*|re-?schedul\w*|chang\w*|postpon\w*|bring)\b[^]*\b(?:to|into|for|on|in)\b([^]*)$/i)?.[1] ?? '';
    const part = (partsSaid(open).find(p => p === (to?.part === 'night' || to?.part === 'tonight' ? 'evening' : to?.part))
        ?? (partsSaid(goal).length === 1 && !to?.part ? partsSaid(goal)[0] : undefined)) as DayPart | undefined;
    if (part && !dest.times) dest.part = part;
    const side = to?.after ? 'after' : to?.before ? 'before' : null;
    let besideId: string | undefined;
    if (side && !dest.times && /\b(?:after|before|once|baad|pehle|pahle)\b/i.test(open) || (side && !dest.times && names((side === 'after' ? to!.after : to!.before)!, open))) {
        besideId = side === 'after' ? to!.afterId : to!.beforeId;
        dest.near = { side, name: (side === 'after' ? to!.after : to!.before)!.toLowerCase(), ...(besideId ? { id: besideId } : {}), ...(isClose(open) ? { close: true } : {}) };
    } else if (own?.near && !dest.times) dest.near = own.near;
    if (block && !dest.times && !dest.near && !lengthOnly) {
        if (own?.shift !== undefined) dest.shift = own.shift;
        else if (VAGUE.test(open) && /\b(?:earlier|sooner|later)\b/i.test(open)) dest.shift = /\blater\b/i.test(open) ? 30 : -30;
        // "Push it a bit"
        else if (VAGUE.test(open) && to?.later) dest.shift = to.later > 0 ? 30 : -30;
        // Later on its own is for the search in carry-out.ts, which may take another day
        else if (/\b(?:earlier|sooner)\b/i.test(open) && !/\bearlier (?:today|this|on)\b/i.test(open) && !dest.date && !dest.part) Object.assign(dest, { times: [hhmm(block.start_time)], bound: 'before', date: block.date });
    }
    const minutes = span ?? lengthFrom(open, to, block, dest.times?.[0] ?? null);
    return {
        destination: Object.keys(dest).length > 0 ? dest : null, minutes: minutes && minutes > 0 ? minutes : undefined,
        goes: { date: dest.date, time: dest.times?.[0], part: dest.part, besideId },
    };
}

// ── The verdict ─────────────────────────────────────────────────────────────

const MANY = /\b(?:all|both|every\w*|each|rest|dono|sab|sabhi)\b/i;
const KIND = { move: 'move', remove: 'cancel', done: 'done', swap: 'swap', replace: 'replace' } as const;

export interface Said {
    /** The newest message */
    message: string;
    /** That, with what it answers */
    text: string;
    /** The last two messages before it */
    about: string;
    /** "Should I skip gym?" "Better to rest." "Yes": the question, as an order */
    agreed: string | null;
}

/**
 * `again` asks the AI once more, told what does not fit. Null when it is not to be asked again.
 */
export async function judge(env: CoachEnv, reading: Reading, asked: Question[], said: Said, again: ((hint: string) => Promise<Reading | null>) | null): Promise<Outcome> {
    const ctx = await env.context();
    const { kind, say: plain } = reading;
    const message = inFull(said.message), text = said.agreed ? inFull(said.agreed) : inFull(said.text);
    const blocks = blocksIn(ctx);
    const topic = topicOf(env.conversation);
    const onTopic = !!topic && topic.blocks.length > 0 && !leavesTopic(message, blocks) && !reading.wants.some(w => w.missing && names(w.missing, message));
    // "Another day", "you pick": the AI says which of the few answers it is, and the code does the rest
    const which = reading.reply ? ['first', 'second', 'both'].indexOf(reading.reply) : -1;
    // "The class one": a word that neither of them has is a guess of the AI, and then the first one is likelier
    const guessed = which >= 0 && which < 2 && isGuess(message, blocks);
    const chosen = which >= 0 ? await answerWhich(env, which === 2 ? 'both' : guessed ? 0 : which) : null;
    if (chosen) return chosen;
    // "I've got my piano lesson then": no yes, whatever the AI makes of it, and nothing about the lesson
    if (topic?.blocks.length && ['offered', 'asked yes or no', 'moved'].includes(topic.state) && clashes(message) && !/\b(?:mov(?:e|ing)|put|shift|push|swap|skip|cancel)\b/i.test(message) && !placeSaid(message, env)) {
        const outcome = await answerTopic(env, shortFor('another time')!, message);
        if (outcome) return outcome;
    }
    const short = topic && reading.reply && !reading.wants.length && !reading.ops.length && !leavesFor(reading.reply, message, blocks) ? shortFor(reading.reply) : null;
    if (short) {
        const outcome = await answerTopic(env, short, message) ?? (short.means === 'undo' ? await handleAnswers(env, 'undo') : short.means === 'thanks' ? say('Any time.') : null);
        if (outcome) return outcome;
    }
    const talk = kind === 'chat' || kind === 'question';
    if (talk) return talkBack(env, reading, asked);
    const to = onTopic && (kind === 'unclear' || reading.wants.length === 0) && reading.ops.length === 0 && !message.includes('?') && !asksAdvice(message) && !MAYBE.test(message) ? placeSaid(message, env) : null;
    if (to) return await moveTopic(env, message, to, undefined) ?? talkBack(env, reading, asked);
    if (kind === 'unclear' || (onTopic && reading.wants.length + reading.ops.length + reading.dropped === 0)) return talkBack(env, reading, asked, onTopic && !message.includes('?') && !asksAdvice(message) ? message : undefined);

    // "Put Studying there instead of Reading?" "Reading can wait", "not instead of reading": an answer, and no order about Reading
    const gives = topic?.state === 'asked yes or no' && topic.kind === 'move' ? await givesWay(env) : null;
    const [sole] = reading.wants;
    // "Sorry, I thought it was another one, change it back"
    if (onTopic && topic.state === 'moved' && reading.wants.length > 0 && BACK.test(message)) return await handleAnswers(env, 'undo') ?? talkBack(env, reading, asked);
    const about = gives ? namedIn(message, blocks) : [];
    if (gives && reading.wants.length > 0 && !reading.ops.length && (about.length > 0 ? about.some(b => b.id === gives) && about.every(b => sameTitle(b, about[0])) : sole.block?.id === gives) && !/\b(?:move|put|shift|push|re-?schedule|swap)\b/i.test(message)) {
        const refuses = /\b(?:no|nah|nope|not|don['’]?t|keep|need|want|important|nahi|mat)\b/i.test(message);
        const answer = refuses ? (/\b(?:instead|something else|other)\b/i.test(message) ? shortFor('another time') : shortFor('no')) : reading.wants.some(w => (w.do === 'remove' && w.block?.id === gives) || (w.do === 'move' && topic!.blocks.includes(w.block?.id))) ? shortFor('yes') : shortFor('no');
        const outcome = await answerTopic(env, answer!, message);
        if (outcome) return outcome;
    }
    // "The class one": a word that neither of the two has. What the AI makes of it is a guess, and then the first one is likelier
    if (topic?.state === 'asked which one' && isGuess(message, blocks) && reading.wants.length === 1 && !reading.ops.length && topic.candidates?.includes(sole.block?.id)) {
        const outcome = await answerWhich(env, 0);
        if (outcome) return outcome;
    }

    // Without a name it is about what they were talking about, whichever block the AI took
    const [first] = reading.wants;
    if (onTopic && first && reading.ops.length === 0 && reading.wants.every(w => ['move', 'add'].includes(w.do) && (w.do === 'move' || (!asksForNew(message) && !MORE.test(message) && !names(w.title ?? '', message))))
        && readShort(message, 'offered', env.today)?.means !== 'yes') {
        const row = blocks.find(b => b.id === topic.blocks[0]) ?? null;
        const read = held(first.to, row, message, env, CORRECTS.test(message));
        const outcome = !read.destination && !read.minutes && !placeSaid(message, env) && topic.state !== 'offered' && topic.state !== 'asked which day' && !ASKS.move.test(message)
            ? say('Do you want me to change something, or were you just telling me?', 'ask') : await moveTopic(env, message, daysRefused(message).days.length > 0 ? placeSaid(message, env) : read.destination ?? (read.minutes ? null : placeSaid(message, env)), read.minutes);
        if (outcome) return outcome;
    }
    const last = await lastReply(env);
    const changed = last?.patch_applied?.undo_token && !last.patch_applied.undone ? last.patch_applied.changes || [] : [];
    const corrects = CORRECTS.test(message);
    const many = MANY.test(text);

    // "My whole day got messed up, can you fix it": planning it again, not emptying it
    const named = (w: Want) => names(w.block?.title || w.block?.context || w.title || '', text);
    if (reading.wants.length > 0 && !reading.wants.some(named) && TO_REPAIR.test(text)) {
        const replan = [{ op: 'replan_day' }];
        return { content: describePlan(replan, ctx, env.today), mode: 'propose', options: [{ id: 'opt_1', title: 'Do it', impact: '', plan: true, recommended: true, ledger: { ops: replan } }], pending: { request: null, asked: [...asked, 'confirm'] } };
    }
    const requests: CoachRequest[] = [], notes: string[] = [], hints: string[] = [];
    let unsure = asksAdvice(text), open: CoachRequest | null = null;
    const several = reading.wants.length > 1;
    const titleOf = (w: Want): string => w.block?.title || w.block?.context || w.title || '';
    const wants = onTopic ? aboutTopic(reading.wants, topic.blocks.flatMap(id => blocks.find(b => b.id === id) ?? []), message) : reading.wants;
    for (const read of wants) {
        const title = titleOf(read);
        const own = partFor(text, title, reading.wants.filter(w => w !== read && titleOf(w) !== title).map(titleOf));
        // "I won't make it to the project": it needs another time, and nobody said that it can go
        let want: Want = read.do === 'remove' && read.block && CANNOT.test(own) && !TAKE_OFF.test(own) ? { ...read, do: 'move', to: null }
            : read.do === 'remove' && read.block && DID.test(own) && !TAKE_OFF.test(own) ? { ...read, do: 'done' } : read;
        // "I missed gym, reschedule it", read as a new gym: it is the one that is there
        if (want.do === 'add' && !asksForNew(own) && /\b(?:re-?schedul\w*|mov(?:e|ing)|postpone|shift)\b/i.test(own)) {
            const { fits, how } = pointsAt(own, {}, { blocks, clock: env, kind: 'move', topic: topic?.blocks });
            if (how === 'name' && fits.length === 1 && names(title, fits[0].title || fits[0].context || '')) {
                if (reading.wants.some(w => w !== read && w.block?.id === fits[0].id)) continue;
                want = { ...want, do: 'move', block: fits[0], title: undefined };
            }
        }
        if (want.do === 'add') {
            const request = asAddition(want, own, message, env, blocks, changed);
            if (!request) { unsure = true; continue; }
            const talkedOf = request.destination?.date ? null : dayTalkedAbout(want.to, own, inFull(said.about), env);
            if (talkedOf) request.destination = { ...request.destination, date: talkedOf };
            if (request.kind === 'add') {
                // "One hour is enough for gym", with Gym there already
                const there = !asksForNew(text) && !request.destination?.times && blocks.find(b => b.date === (request.destination?.date ?? env.calendarDate)
                    && b.status === 'planned' && !hasEnded(b, env) && toWords(b.title || b.context || '').join(' ') === toWords(request.title!).join(' '));
                // "I want to study for 5 hours tomorrow", with one hour of it there: they want more of it
                if (there && request.minutes && request.minutes > lengthOf(there.start_time, there.end_time)) {
                    requests.push({ kind: 'move', text: own, block_id: there.id, destination: null, minutes: request.minutes, may_mean_new: false });
                    continue;
                }
                if (there) { notes.push(`${nameIs((there.title || there.context).trim())} already at ${timeAndDay(there.date, there.start_time, env.today)}.`); continue; }
                if (!request.destination && (!ASKS.add.test(own) || (NEEDS_TO.test(own) && !PUTS.test(own)))) unsure = true;
            }
            requests.push(request);
            continue;
        }
        const verb = KIND[want.do as keyof typeof KIND];
        if (want.missing || !want.block) {
            const look: Look = { blocks, clock: env, kind: verb, topic: topic?.blocks };
            const fixed = want.missing ? fixedOne(own, {}, look, want.missing) ?? (ctx.commitments || []).filter(c => namedIn(want.missing!, [c]).length > 0).map(c => ({ ...c, block_type: 'anchor' }))[0] : null;
            if (fixed) { notes.push(describeImmutableBlock(fixed, undefined, verb)); continue; }
            // A second thing that they never wrote about
            if (several && want.missing && !names(want.missing, text)) continue;
            // It gave only a name, and there is one block they can mean by it
            const { fits, how, elsewhere } = pointsAt(own, held(want.to, null, own, env).goes, look);
            if (how !== 'name' || elsewhere || !fits.every(b => sameTitle(b, fits[0])) || unknownWords(own, blocks).length > 0) {
                notes.push(`I can't find ${want.missing ?? 'that'} on your calendar.`);
                continue;
            }
            want = { ...want, missing: undefined, block: fits[0] };
        }
        let block = want.block!;
        // "Keep the one on Saturday though"
        const keeps = KEEP.test(message) && !/\b(?:cancel|remove|skip|delete|drop|mov(?:e|ing)|re-?schedul\w*|shift|put|push|swap)\b/i.test(message.replace(KEEP, ''));
        // "Don't move guitar"
        const not = want.do === 'move' && splitClauses(message).some(c => /\b(?:don['’]?t|do not|not)\s+(?:move|re-?schedule|shift|touch|change|push)\b/i.test(c.text) && namedIn(c.text, [block]).length > 0);
        if (not || keeps && (want.do === 'remove' || (want.do === 'move' && findTimes(message).length === 0 && namedIn(message, [block]).length > 0))) {
            notes.push(`OK, ${title.trim()} stays${block.date === env.today ? '' : ` ${/^[A-Z]/.test(dayName(block.date, env.today)) ? 'on ' : ''}${dayName(block.date, env.today)}`}.`);
            continue;
        }
        let { destination, minutes, goes } = want.do === 'move' ? held(want.to, block, own, env, corrects) : { destination: null, minutes: undefined, goes: {} };
        const request: CoachRequest = {
            kind: verb, text: own, destination, minutes, ...(want.with ? { with_id: otherOne(want, own, blocks, env).id } : {}), ...(want.title ? { title: want.title } : {}),
            may_mean_new: want.do === 'move' && mayMeanNew(own, title),
        };
        const look: Look = { blocks, clock: env, kind: verb, about: inFull(`${said.about}\n${text}`), recent: changed.flatMap(c => c.block_id ?? []), topic: topic?.blocks };
        // Lunch, sleep, college: she can only say that it stays
        const stuck = want.do === 'swap' || want.do === 'replace'
            ? [block, want.do === 'swap' ? want.with : null].find(b => b && isImmutableTarget(b) && namedIn(text, [b]).length > 0)
            : isImmutableTarget(block) && !['name', 'place'].includes(pointsAt(own, goes, look).how) ? block : null;
        if (stuck) {
            const [unknown] = namedIn(own, [stuck]).length > 0 ? [] : unknownWords(own, blocks);
            notes.push(unknown ? `I can't find ${unknown} on your calendar.` : describeImmutableBlock(namedIn(own, [stuck]).length > 0 ? fixedOne(own, goes, look, stuck.title || stuck.context) ?? stuck : stuck, undefined, verb));
            continue;
        }
        // "Remove reading today" "And tomorrow": the newest message says which one, the ones before only what
        let verdict = isMeant(block, text.includes('\n') && namedIn(message, blocks).length === 0 ? message : own, goes, look);
        const fixed = verdict.ok ? null : fixedOne(own, goes, look);
        if (fixed && ASKS[want.do === 'move' ? 'move' : 'remove'].test(own)) { notes.push(describeImmutableBlock(fixed, undefined, verb)); continue; }
        // What they do mean is in the list already: this one the AI added by itself
        if (!verdict.ok && several && !many && verdict.candidates.length > 0 && verdict.candidates.every(c => c.id !== block.id && reading.wants.some(w => w !== read && w.block?.id === c.id))) continue;
        // One name, and one block that it fits: the code knows which one, whatever the AI says
        const known = !verdict.ok && !many && !verdict.elsewhere && !verdict.unknown && verdict.candidates.length === 1 && verdict.candidates[0].id !== block.id
            && namedIn(own, verdict.candidates).length > 0 ? verdict.candidates[0] : null;
        if (known && again) hints.push(`${called([known], own)} That is ${reading.shortFor(known.id)}. ${reading.shortFor(block.id)} is ${title.trim()}, ${dayName(block.date, env.today)} ${hhmm(block.start_time)}.`);
        if (known) {
            block = known;
            if (want.do === 'move') ({ destination, minutes, goes } = held(want.to, block, own, env, corrects));
            Object.assign(request, { destination, minutes });
            verdict = { ok: true };
        }
        const covered = !verdict.ok && many && verdict.candidates.length > 0 && verdict.candidates.every(c => reading.wants.some(w => w.do === want.do && w.block?.id === c.id));
        // "Everything after 5 tomorrow": not one of them has a name here, so she says which ones she takes
        const oneOfAll = !verdict.ok && many && several && verdict.candidates.length === 0;
        if (oneOfAll) unsure = true;
        // "Moved Studying to 12:00." "No, studying at 8": it is the right one, and 8 is where it goes
        const instead = !verdict.ok && want.do === 'move' && corrects && !destination && changed.some(c => c.kind === 'moved' && c.block_id === block.id)
            ? parseDestination(own, env, true) : null;
        if (instead?.times) { requests.push({ ...request, destination: instead, block_id: block.id }); continue; }
        if (verdict.ok || covered || oneOfAll) {
            if (want.do === 'remove' && (!ASKS.remove.test(text) || isPart(own))) unsure = true;
            if (want.do === 'done' && isPart(own)) unsure = true;
            // "Gym was tough today"
            // "No, studying at 8", when the last one she moved was wrong: that asks for the same again
            const sameAgain = corrects && changed.some(c => c.kind === 'moved');
            if (want.do === 'move' && !destination && !minutes && !sameAgain && !ASKS.move.test(text) && !CANNOT.test(own)) unsure = true;
            // "Add another gym" is never about the one that is there
            if (want.do === 'move' && asksForNew(own) && destination && names(title, own)) {
                requests.push({ kind: 'add', text: own, title, destination, minutes: minutes ?? lengthOf(block.start_time, block.end_time), details: { block_type: block.block_type, goal_id: block.goal_id, pillar: block.pillar } });
            } else requests.push({ ...request, block_id: block.id });
            continue;
        }
        // "My friend comes around 8" asks for nothing
        if (want.do !== 'swap' && want.do !== 'replace' && namedIn(own, [block]).length === 0 && !(want.do === 'done' ? /\b(?:done|did|finish\w*|complete\w*|tick\w*|mark\w*|ho gay[ai]|kar li(?:ya)?|khatam|already|\w+ied)\b/i : ASKS[want.do]).test(own)) {
            notes.push('Do you want me to change something, or were you just telling me?');
            continue;
        }
        if (again && !verdict.unknown && verdict.candidates.length > 0 && !verdict.candidates.some(c => c.id === block.id)) {
            hints.push(`${called(verdict.candidates, own)} That is ${orList(verdict.candidates.map(c => reading.shortFor(c.id)))}. ${reading.shortFor(block.id)} is ${title.trim()}, ${dayName(block.date, env.today)} ${hhmm(block.start_time)}.`);
        }
        // Nothing they wrote is about it, and something else is: the AI added that by itself
        if (several && verdict.candidates.every(c => c.id === block.id)) continue;
        if (verdict.candidates.length > 0) open ??= { ...request, candidates: verdict.candidates.slice(0, 5).map(c => c.id) };
        else notes.push('Which one do you mean?');
    }

    if (hints.length > 0 && again) {
        const second = await again(`Your first answer had the wrong block. ${[...new Set(hints)].join(' ')} Answer again.`);
        if (second) return judge(env, second, asked, said, null);
    }

    // "I bought the milk": done, not taken off
    const ops = reading.ops.map(op => (typeOf(op) === 'delete_todo' && !ASKS.remove.test(text) && names(op.title || '', text)
        ? { op: 'update_todo', todo_id: op.todo_id, title: op.title, fields: { is_completed: true } } : op)).filter(op => {
        // "Cancel college tomorrow" is one day, and that would take it off every week
        const weekly = typeOf(op) === 'delete_anchor' && daysSaid(text, env).length > 0 && !EVERY_WEEK.test(text)
            && (ctx.commitments || []).find(c => c.id === op.anchor_id);
        if (weekly) notes.push(describeImmutableBlock({ ...weekly, block_type: 'anchor' }, undefined, 'cancel'));
        // "Today, after dinner" for chemistry: a goal of that name as well is the AI's own idea
        return !weekly && !(typeOf(op) === 'create_goal' && reading.wants.length > 0 && !/\bgoals?\b/i.test(text));
    });
    // "Add dentist friday at 5", read as a task: on the list the 5 would be lost
    for (const op of ops.filter(op => typeOf(op) === 'create_todo' && !/\blist\b/i.test(text))) {
        const own = partFor(text, op.title, ops.filter(o => o !== op && o.title).map(o => o.title));
        const { destination, minutes } = held(dayIn(own, env), null, own, env);
        if (!destination?.times) continue;
        ops.splice(ops.indexOf(op), 1);
        const read = readRequest(own, env);
        requests.push({ kind: 'add', text: own, title: read?.kind === 'add' && read.title ? read.title : op.title, destination, minutes, leftToDonna: true });
    }
    // "I need to study chemistry" is not a goal yet, and no task to forget about: she offers the first free place
    if (requests.length === 0 && notes.length === 0 && ops.length === 1 && isWork(ops[0], text)) {
        const [op] = ops.splice(0);
        const { destination, minutes } = held(dayIn(text, env), null, text, env);
        requests.push({ kind: 'add', text, title: op.title, destination, minutes, leftToDonna: true });
        unsure = true;
    }
    // Hours nobody named are made up, and would block out every week
    const madeUp = ops.find(op => typeOf(op) === 'create_anchor' && !/\d|\bnoon\b/.test(`${text}\n${said.about}`));
    if (madeUp) return say(`From when to when is ${madeUp.title}, and on which days? Then I'll keep that time free every week.`, 'ask');
    // "My day got messed up, can you fix it" is not yet "plan it again": everything would move
    if (ops.length > 0 && (unaskedFor(ops, text, ctx) || (ops.some(op => typeOf(op).startsWith('replan_')) && !ASKS_FOR_REPLAN.test(text)))) unsure = true;

    // One that is not clear is asked about, after the others are done
    if (open) requests.push(open);
    if (requests.length === 0 && ops.length === 0) {
        if (notes.length > 0) {
            const all = [...new Set(notes)].join(' ');
            return say(all.replace(/calendar\.$/, "calendar, so I haven't changed anything. What is it called?"), /already at|^OK, |I can't (?:move|cancel|replace|change) /.test(all) ? 'acknowledge' : 'ask');
        }
        if (reading.dropped > 0) return say("I can't find that on your calendar or your list, so I haven't changed anything. What is it called?", 'ask');
        return talkBack(env, reading, asked);
    }

    // "Oh wait, he can come after all": what was just taken off goes back, and that is all
    const [only] = requests;
    if (corrects && requests.length === 1 && ops.length === 0 && only.kind === 'add' && changed.length === 1 && changed[0].kind === 'removed' && sameTitle(changed[0], only)) {
        const token = last!.patch_applied!.undo_token!;
        const undone = await undoCoachChange(env.supabase, env.userId, token, env.today, false);
        if (undone.ok) return { ...say(undone.say), undoneToken: token };
    }

    const right = corrects ? await putBackWrongOne(env, requests.flatMap(r => [r.block_id, ...(r.candidates || [])]).filter((id): id is string => !!id)) : (o: Outcome) => o;
    if (requests.length === 0) {
        const replan = ops.map(typeOf).find(t => t.startsWith('replan_'));
        if (!unsure) return act(env, ops, { wording: replan ? `Done. I've redone ${replan === 'replan_week' ? 'your week' : 'the rest of today'}.` : plain });
    }
    const outcome = right(await carryOut(env, requests, asked, { more: ops, check: unsure ? all => describePlan(all, ctx, env.today) : undefined }));
    return notes.length > 0 ? { ...outcome, content: `${outcome.content} ${[...new Set(notes)].join(' ')}` } : outcome;
}

const isGuess = (message: string, blocks: any[]) => unknownWords(message, blocks).length > 0 && namedIn(message, blocks).length === 0;
/** "I might skip it", "today was so long": nothing is asked there */
const MAYBE = /\b(?:might|maybe|not sure|idk if|don['’]?t know if|was|were)\b/i;
/** "And tomorrow too" */
const MORE = /\b(?:and|too|also|as well|again|both|plus|twice|more|bhi)\b/i;
/** Where they said it goes, without a word like "to". Empty when they only say where not. */
function placeSaid(message: string, env: CoachEnv): Destination | null {
    const { days, other } = daysRefused(message);
    const refuses = days.length > 0 || other;
    const text = refuses ? withoutRefusals(message) : message;
    const read = parseDestination(text, env, true);
    if (read) return read;
    // "At night pls"
    const [part] = partsSaid(text), date = daysSaid(text, env).flatMap(d => d.dates.find(x => x >= env.today) ?? [])[0];
    return part || date ? { ...(part ? { part } : {}), ...(date ? { date: date === env.today ? env.calendarDate : date } : {}) } : refuses ? {} : null;
}
/** "Yes" and "no" need no name. With another block in the message the others are not about the topic. */
const leavesFor = (reply: string, message: string, blocks: any[]) => (reply === 'yes'
    ? /^\W*(?:no|nah|nope|don['’]?t)\b/i.test(message) : reply !== 'no' && leavesTopic(message, blocks));
/** "Skip it", and the AI took another block or none. */
function aboutTopic(wants: Want[], rows: any[], message: string): Want[] {
    if (rows.length === 0) return wants;
    let done = false;
    return wants.flatMap(want => {
        if (!['remove', 'done', 'move'].includes(want.do) || (want.missing && names(want.missing, message))) return [want];
        if (done) return [];
        done = true;
        return rows.map(block => ({ ...want, missing: undefined, block }));
    });
}

/** "Am I free tomorrow evening?" "Put a movie there at 8": tomorrow, when the AI says so too, or when "there" can only be that day. */
function dayTalkedAbout(to: Where | null, text: string, about: string, env: CoachEnv): string | null {
    if (daysSaid(text, env).length > 0) return null;
    const days = daysSaid(about, env).map(d => d.dates.find(date => date >= env.today)).filter((d): d is string => !!d);
    const only = /\b(?:there|that day)\b/i.test(text) && new Set(days).size === 1 ? days[0] : null;
    const day = to?.day && days.includes(to.day) ? to.day : only;
    return day === env.today ? env.calendarDate : day;
}
/** The day they wrote, in the way the AI gives it. */
const dayIn = (text: string, env: CoachEnv): Where | null => {
    const day = daysSaid(text, env).flatMap(d => d.dates).find(date => date >= env.today);
    return day ? { day } : null;
};
const NEEDS_TO = /\b(?:need|have|want|got) to\b|\b(?:gotta|must|should)\b/i;
const PUTS = /\b(?:add|schedule|put|book|plan|block|fit|squeeze|find)\b/i;
/** A goal nobody called a goal, or studying put on the list. How often a week makes it a goal after all. */
function isWork(op: any, text: string): boolean {
    if (/\b(?:goals?|list|remind|daily|every|each)\b|\b(?:times|days|hours) (?:a|per) (?:day|week)\b/i.test(text)) return false;
    return typeOf(op) === 'create_goal' || (typeOf(op) === 'create_todo' && !op.payload?.due_date && NEEDS_TO.test(text) && /\b(?:study|revise|practi[sc]e|prepare)\b/i.test(text));
}
const EVERY_WEEK = /\b(?:every|always|any ?more|for good|forever|commitment|no longer|from now on)\b/i;
/** The other one of two that trade places, by the name and the day they wrote. */
function otherOne(want: Want, text: string, blocks: any[], env: CoachEnv): any {
    if (want.do !== 'swap') return want.with;
    const { fits, how, elsewhere } = pointsAt(text, {}, { blocks, clock: env, kind: 'swap' }, want.with);
    return how === 'name' && !elsewhere && fits.length === 1 && sameTitle(fits[0], want.with) ? fits[0] : want.with;
}
const orList = (list: string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} or ${list.at(-1)}`);
/** They wrote "studying". */
function called(candidates: any[], text: string): string {
    const word = toWords(text).find(w => w.length > 2 && candidates.some(c => names(c.title || c.context || '', w)));
    return word ? `They wrote "${word}".` : 'They mean another one.';
}

/** A new block, or the one she just added when they put it right: "no i meant saturday". */
function asAddition(want: Want, text: string, message: string, env: CoachEnv, blocks: any[], changed: Array<{ block_id?: string; title: string; kind: string }>): CoachRequest | null {
    const title = want.title!;
    const just = changed.find(c => c.kind === 'added' && c.block_id && c.title.toLowerCase() === title.toLowerCase());
    const block = just && blocks.find(b => b.id === just.block_id);
    if (block && !asksForNew(message) && (CORRECTS.test(message) || (!names(title, message) && !/\b(?:and|too|also|as well|again|both|plus|twice|more)\b/i.test(message)))) {
        const { destination, minutes } = held(want.to, block, message, env);
        return { kind: 'move', text: message, block_id: block.id, destination, minutes, may_mean_new: false };
    }
    const { destination, minutes } = held(want.to, null, text, env);
    return {
        kind: 'add', text, title, destination, minutes, leftToDonna: true,
        ...(want.goal ? { details: { block_type: 'goal', goal_id: want.goal.id, pillar: want.goal.category || want.goal.pillar } } : {}),
    };
}

/** Nothing on the calendar changes. */
async function talkBack(env: CoachEnv, { kind, say: plain, ops: all, wants }: Reading, asked: Question[], /** What they wrote, when it can only be about the topic */ answer?: string): Promise<Outcome> {
    const talk = kind !== 'change' && kind !== 'unclear';
    const ops = talk ? all.filter(fitsTalk) : [];
    if (ops.length > 0) {
        const outcome = await act(env, ops, { wording: plain });
        return outcome.mode === 'executed' && plain ? { ...outcome, content: plain } : outcome;
    }
    if (!plain) return say("I didn't get that. Can you say it another way?", 'ask');
    if (kind !== 'question' && (CLAIMS_DONE.test(plain) || (talk && wants.length > 0 && /\bI(?:'ll|’ll| will)\b/i.test(plain)))) {
        console.warn('[Coach] The model claimed a change it did not make');
        return say("I haven't changed anything yet. Tell me what to move and when, and I'll do it.");
    }
    if (plain.endsWith('?') && !talk) {
        // She asked for the day already, and one answer is enough: the first place that fits, and there is Undo
        const settled = answer && topicOf(env.conversation)?.state === 'asked which day' ? await moveTopic(env, answer, null, undefined) : null;
        if (settled) return settled;
        const next = decideNextStep({ target: 'clear', destination: 'given', slot: 'not_needed', unasked: false, destructive: false, modelAsks: true }, asked);
        if (next.step !== 'ask') return say("I can't tell what you want changed, so I've left everything as it is.");
        const about = topicOf(env.conversation);
        const request: CoachRequest | null = about?.blocks.length === 1 ? { kind: about.kind === 'cancel' ? 'cancel' : 'move', text: '', block_id: about.blocks[0], may_mean_new: false } : null;
        return { content: plain, mode: 'ask', pending: { request, asked: [...asked, 'open'] } };
    }
    return say(plain, plain.endsWith('?') ? 'ask' : 'acknowledge');
}
