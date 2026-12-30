import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveDaySettings, type Meal } from '@/lib/calendar/day-settings';
import { applyCoachPatch, lockedBy } from './apply-patch';
import {
    findNamedBlocks, hasEnded, isImmutableTarget, resolveComingDay, resolveTargetBlock, resolveTargetDay, shiftDate, toWords,
} from './block-resolver';
import { getBusyWindows } from './busy-window';
import type { CoachContext } from './context-builder';
import type { DayConversation } from './day-conversation';
import { DAY_PARTS, partOf, type Destination } from './destination';
import { loadCalendarDays, nearestFree, whatIsAt, type CalendarDays } from './free-time';
import { claimOption, releaseOption, type AppliedRecord, type ReplyMode } from './messages';
import { lockedQuestion } from './locked-question';
import { decideNextStep, type Question, type Situation } from './next-step';
import { checkOffer, targetsOf } from './offers';
import { pendingOf, type CoachRequest, type Pending } from './pending';
import { mayMeanNew, secondOne, type FirstOne } from './second-one';
import {
    buildCoachOption, computeRescheduleOptions, describeImmutableBlock, describeWhichBlock,
} from './response-generator';
import { suggestImprovement, takeSuggestion } from './suggestions';
import { undoableChanges, undoCoachChange } from './undo';
import { asksForLater, goodbye, isThanks, lengthSaid, mergeDestination, NEXT_BLOCK, nextDay, readAnswer, readRequest, readTakeBack, unread, withoutName, type ReadRequest } from './understand';
import { type ChangeRecord, describeApplied, hhmm, lengthOf, listNames, othersDone, minutesOf, nameIs, timeAndDay, dayName, whenLabel } from './wording';
import { toHHMM } from '@/lib/calendar/travel';

export interface CoachEnv {
    supabase: SupabaseClient;
    userId: string;
    conversation: DayConversation;
    /** The coach's day */
    today: string;
    /** The date on the user's phone; a day ahead of `today` after midnight */
    calendarDate: string;
    /** HH:MM */
    time: string;
    /** What the user calls her */
    coachName: string;
    /** The user pressed Stop, so nothing may be changed any more. */
    stopped?: () => Promise<boolean>;
    /** Built on first use: only some requests need all of it. */
    context: () => Promise<CoachContext>;
}

export interface Outcome {
    content: string;
    mode: ReplyMode;
    options?: any[] | null;
    applied?: AppliedRecord | null;
    /** What Donna waits for next. `null` when the request is finished or dropped. */
    pending: Omit<Pending, 'message_id'> | null;
    /** A message whose change was just undone */
    undoneToken?: string;
}

const BROKEN = 'Something went wrong on my side. Try that again?';
const HALF = 'Only part of that went through. Have a look at your calendar before trying again.';
const FIXED = "Something fixed is already there, so I haven't changed anything.";
export const say = (content: string, mode: ReplyMode = 'acknowledge'): Outcome => ({ content, mode, pending: null });

const clockOf = (env: CoachEnv) => ({ today: env.today, calendarDate: env.calendarDate });
/** First minute of that date that has not gone by. */
const notBefore = (env: CoachEnv, date: string) =>
    date < env.calendarDate ? 1441 : date === env.calendarDate ? minutesOf(env.time) : 0;
const endAt = (start: number, minutes: number) => toHHMM(Math.min(start + minutes, 1439));

/** The button under a move, in words. */
const SECOND_ONE = /^(?:no[,.]?\s+|i meant\s+|please\s+)*(?:add|make|put in|i want(?:ed)?)?\s*(?:a|the) second one(?: (?:instead|too|as well|please))*[.!\s]*$/i;

// ── Entry points ────────────────────────────────────────────────────────────

/**
 * Handles a message without the model when it is a plain request, or an answer
 * to what Donna last asked. Null hands it to the model.
 */
export async function handleMessage(env: CoachEnv, typed: string): Promise<Outcome | null> {
    const message = await unaddressed(env, typed);
    const pending = pendingOf(env.conversation);

    if (SECOND_ONE.test(message.trim())) {
        const last = await lastReply(env);
        const second = last && !last.selected_option_id && !last.patch_applied?.undone && last.options?.find(o => o.second);
        if (second) return chooseOption(env, last, second, { request: null, asked: [] });
    }

    const takeBack = readTakeBack(message);
    const agrees = /^\W*(?:yes|yeah|yep|yup|ya|sure|ok|okay)\b/i.test(message);
    if (takeBack === 'cancel' && pending) {
        // "I'd take Gym off your calendar. Should I?" "Yes, cancel it": that is Gym, not her question
        const offered = agrees ? (await lastReply(env))?.options : null;
        const removes = offered?.length === 1 && offered[0].ledger?.ops?.length > 0
            && offered[0].ledger.ops.every((op: any) => /^delete_/.test(op.type || op.op));
        return (removes && await handleAnswer(env, pending, 'yes')) || say('OK, leaving it.');
    }
    // "yes, cancel it" with nothing to take back is about what they were talking about, and that takes the model
    if (takeBack === 'cancel') {
        const last = await justChanged(env);
        if (!last) return null;
        // It is off already, and they agree: that is not "put it back"
        if (agrees && last.changes?.length && last.changes.every(c => c.kind === 'removed')) return say(`${nameIs(last.changes[0].title)} off already.`);
    }
    if (takeBack) return undoLatest(env, message);

    // Whatever she asked last is dropped with it
    const bye = goodbye(message);
    if (bye) return say(bye);

    if (pending) {
        const outcome = await handleAnswer(env, pending, message);
        if (outcome) return outcome;
    } else if (isThanks(message) && !(await lastReply(env))?.content?.trim().endsWith('?')) {
        return say('Any time.');
    }

    const request = readRequest(message, clockOf(env));
    return request && startRequest(env, request, pending);
}

/** "Max, move gym" is "move gym", unless something of the user's own is called Max. */
async function unaddressed(env: CoachEnv, message: string): Promise<string> {
    const rest = withoutName(message, env.coachName);
    if (rest === message) return message;
    const [blocks, todos] = await Promise.all([
        env.supabase.from('schedule_blocks').select('title, context').eq('user_id', env.userId).gte('date', shiftDate(env.today, -7)),
        env.supabase.from('todos').select('title').eq('user_id', env.userId).eq('is_completed', false),
    ]);
    if (blocks.error || todos.error) {
        console.error('[Coach] Could not check the name against titles:', (blocks.error || todos.error)!.message);
        return message;
    }
    const name = toWords(env.coachName);
    const titles = [...(blocks.data || []).map(b => b.title || b.context), ...(todos.data || []).map(t => t.title)];
    return titles.some(t => { const words = toWords(t || ''); return name.every((w, i) => words[i] === w); }) ? message : rest;
}

interface LastReply {
    id: string; created_at: string; content: string; patch_applied: AppliedRecord | null; options: any[] | null; selected_option_id: string | null;
}
async function lastReply(env: CoachEnv): Promise<LastReply | undefined> {
    const { data, error } = await env.supabase
        .from('coach_messages').select('id, created_at, content, patch_applied, options, selected_option_id')
        .eq('conversation_id', env.conversation.id).eq('user_id', env.userId).eq('role', 'assistant')
        .order('created_at', { ascending: false }).limit(1);
    if (error) throw new Error(`Could not read the last message: ${error.message}`);
    return data?.[0];
}

/** Was Donna's last message a change that still stands? Only then does "cancel that" mean it. */
async function justChanged(env: CoachEnv): Promise<{ changes?: ChangeRecord[] } | null> {
    const applied = (await lastReply(env))?.patch_applied;
    return applied?.undo_token && !applied.undone ? applied : null;
}

/** What "undo the gym one" names, without the words that are only about undoing. */
const UNDO_WORDS = new Set(`undo please pls can could you the that this it my last latest previous recent change changes one thing just now again
    move moving moved add adding added cancel cancelling removal removing removed delete deleting swap for me ok okay no and
    yes yeah yep yup sure please revert reverse go back put take actually wait sorry oh so then nah nope actually leave keep where how as like way was were before hey donna want to i`.split(/\s+/));

async function undoLatest(env: CoachEnv, message: string): Promise<Outcome> {
    const changes = await undoableChanges(env.supabase, env.userId, env.conversation.id);
    const words = toWords(message);
    // "undo the gym one"
    const named = changes.find(a => a.changes.some(c => toWords(c.title).some(w => w.length > 2 && words.includes(w))));
    if (changes.length === 0) return say("There's nothing to undo from today.");
    // It named something else: the newest change is not what was meant
    if (!named && words.some(w => !UNDO_WORDS.has(w))) return say("I can't find that among today's changes, so I haven't undone anything.");
    const change = named ?? changes[0];
    const result = await undoCoachChange(env.supabase, env.userId, change.undo_token!, env.today, false);
    return { ...say(result.say), ...(result.ok ? { undoneToken: change.undo_token! } : {}) };
}

// ── Answers ─────────────────────────────────────────────────────────────────

async function handleAnswer(env: CoachEnv, pending: Pending, message: string): Promise<Outcome | null> {
    const { supabase, userId } = env;
    const { request, asked } = pending;

    if (pending.suggestion) {
        const answer = readAnswer(message, clockOf(env), { options: [{ id: 'yes' }] });
        if (answer.type === 'drop') return say("OK, I'll leave it as it is.");
        return answer.type === 'option' ? takeSuggestion(env, pending.suggestion) : null;
    }

    let offer: any = null;
    if (pending.message_id) {
        const { data } = await supabase
            .from('coach_messages').select('id, options, selected_option_id, created_at')
            .eq('id', pending.message_id).eq('user_id', userId).maybeSingle();
        if (data?.options?.length && !data.selected_option_id) offer = data;
    }
    const usable = ((offer?.options || []) as any[]).filter(o => o.ledger?.ops?.length);
    const candidates = request?.candidates && !request.block_id ? await readBlocks(env, request.candidates) : [];
    const subject = request?.block_id ? (await readBlocks(env, [request.block_id]))[0]?.title : request?.title;

    const answer = readAnswer(message, clockOf(env), {
        subject,
        candidates,
        options: usable.map(o => {
            const targets = targetsOf(o);
            return { id: o.id, date: targets[0]?.date, start: targets[0]?.start, costs: !!(o.replaces || o.shortened || o.plan || o.ledger.may_move) };
        }),
    });

    switch (answer.type) {
        case 'drop':
            return say('OK, leaving it.');
        case 'option':
            return chooseOption(env, offer, usable.find(o => o.id === answer.id), pending);
        case 'which': {
            if (!request) return null;
            const destination = answer.destination ? mergeDestination(request.destination, answer.destination) : request.destination;
            const known = answer.ids.length === 1 ? { block_id: answer.ids[0], candidates: undefined } : { candidates: answer.ids };
            return advance(env, { ...request, ...known, destination }, asked);
        }
        case 'destination':
            return request && ['move', 'add'].includes(request.kind)
                ? advance(env, {
                    ...request, destination: mergeDestination(request.destination, answer.destination),
                    minutes: lengthSaid(message) ?? request.minutes,
                }, asked)
                : null;
        case 'chosen': {
            // Best is the first that costs nothing. If they all do, she still has to say what it costs.
            // "Whatever" is not a yes to "Should I?".
            if (usable.some(o => o.plan)) return say("OK, I'll leave it as it is.");
            const best = usable.find(o => !o.replaces && !o.shortened && !o.ledger.may_move);
            if (best) return chooseOption(env, offer, best, pending);
            if (request) return advance(env, { ...request, destination: null, leftToDonna: true }, asked);
            if (usable[0]?.ledger.may_move) return say("OK, I'll leave it as it is.");
            return usable[0] ? chooseOption(env, offer, usable[0], pending) : null;
        }
        default:
            return null;
    }
}

/** An option picked in words. The same checks as a tap. */
async function chooseOption(env: CoachEnv, offer: any, option: any, pending: Pending): Promise<Outcome> {
    const check = await checkOffer(env.supabase, env.userId, offer, option, { today: env.today, date: env.calendarDate, time: env.time });
    if (check.ok) {
        // Claimed first: a tap at the same moment would do it twice
        if (!(await claimOption(env.supabase, env.userId, offer.id, option.id))) return say("You've already picked one of those.");
        const outcome = await act(env, option.ledger.ops, undefined, { may_move: option.ledger.may_move });
        if (outcome.mode !== 'executed' && outcome.content !== HALF) await releaseOption(env.supabase, env.userId, offer.id, option.id);
        // Still to be asked about: the button to have both comes after that
        if (option.first && outcome.options?.length && outcome.mode === 'propose') outcome.options[0].first = option.first;
        return option.first ? orSecond(outcome, option.first) : outcome;
    }
    if (check.reason !== 'taken' || !check.option) return say(check.say);
    const next = decideNextStep(
        { target: 'clear', destination: 'given', slot: 'taken', unasked: false, destructive: false }, pending.asked);
    return next.step === 'ask'
        ? {
            content: check.say, mode: 'propose', options: [check.option],
            pending: { ...pending, asked: [...pending.asked, next.question] },
        }
        : act(env, check.option.ledger.ops, undefined, { may_move: check.option.ledger.may_move });
}

// ── A new request ───────────────────────────────────────────────────────────

async function startRequest(env: CoachEnv, read: ReadRequest, pending: Pending | null): Promise<Outcome | null> {
    const { object, refersBack, orAdd, clause, reasons, ...request } = read;
    /** Only a request understood to the last word is acted on here. */
    const understood = (blocks: any[], others: any[] = [], said = read) => {
        const names = (b: any) => toWords(b.title || b.context || '').filter(w => w.length > 2);
        const meant = blocks.flatMap(names);
        const known = blocks.map(b => ({ ...b, title: b.title || b.context || '' }));
        // "I'm behind on reading, cancel gym" is about more than gym
        const about = toWords(reasons.join(' '));
        return unread(said, known, clockOf(env)).length === 0
            && !others.some(b => !isImmutableTarget(b) && names(b).some(w => !meant.includes(w) && about.includes(w)));
    };
    if (request.kind === 'add') return advance(env, request, []);

    if (refersBack) {
        const id = pending?.request?.block_id ?? await lastChangedBlock(env);
        return id && understood(await readBlocks(env, [id])) ? advance(env, { ...request, block_id: id }, []) : null;
    }

    if (NEXT_BLOCK.test(object) && (request.kind === 'move' || request.kind === 'cancel')) {
        const today = await blocksOn(env, [env.calendarDate]);
        const next = today.find(b => !isImmutableTarget(b) && !['done', 'skipped', 'cancelled'].includes(b.status)
            && minutesOf(b.start_time) >= minutesOf(env.time));
        const rest = { ...read, clause: clause.replace(object, object.replace(NEXT_BLOCK, '')) };
        const known = next ?? { title: '', date: env.calendarDate, start_time: '00:00', end_time: '00:00' };
        if (!understood([known], today, rest)) return null;
        return next ? advance(env, { ...request, block_id: next.id }, []) : say(`There's nothing left today that I can ${request.kind}.`);
    }

    const done = request.kind === 'done';
    // A block that was missed can be moved, and that one is in the past
    const back = request.kind === 'move' && /\b(?:missed|last)\b/i.test(request.text);
    const day = (done || back ? resolveTargetDay : resolveComingDay)(request.text, env.today);
    // After midnight "today" can be either date
    const dates = [...day.searchDates];
    if (dates.includes(env.today) && !dates.includes(env.calendarDate)) dates.push(env.calendarDate);
    if (request.kind === 'move' && !day.explicitDayFound) dates.push(...[1, 2, 3].map(n => shiftDate(env.today, -n)));
    const onDates = await blocksOn(env, dates);
    const names = (b: any) => toWords(b.title || b.context || '').some(w => w.length > 2 && toWords(object).includes(w));
    // What is over cannot be cancelled. A move can bring it back, if nothing of that name is still ahead.
    const ahead = onDates.filter(b => !hasEnded(b, env));
    const yesterday = /\byesterday\b/i.test(request.text);
    const all = done || yesterday || (request.kind === 'move' && !ahead.some(names)) ? onDates : ahead;
    if (env.calendarDate !== env.today && day.targetDate === env.today
        && all.some(b => b.date === env.calendarDate && (names(b) || !all.some(names)))) day.targetDate = env.calendarDate;
    // Something finished is only meant when nothing else fits
    const open = all.filter(b => !['done', 'skipped', 'cancelled'].includes(b.status));
    const text = request.kind === 'replace' ? `replace ${object}` : request.text;
    let blocks = open;
    let resolution = resolveTargetBlock(text, blocks, day);
    if (request.kind !== 'cancel' && !open.some(names) && all.some(names)) {
        blocks = all;
        resolution = resolveTargetBlock(text, blocks, day);
    }

    // With "put X at 9" the time is where it goes: what is there at 9 is not what was meant
    const inTheWay = !!orAdd && (resolution.kind === 'immutable' || resolution.kind === 'resolved')
        && !names(resolution.block) && findNamedBlocks(text, [resolution.block]).length === 0;
    if (resolution.kind === 'immutable' && !inTheWay) return say(describeImmutableBlock(resolution.block, resolution.time, request.kind));

    if (resolution.kind === 'resolved' && !inTheWay) {
        const { block, via } = resolution;
        if (via === 'time' || names(block) || findNamedBlocks(text, [block]).length > 0) {
            return understood([block], all) ? advance(env, { ...request, block_id: block.id }, []) : null;
        }
    }
    const named = resolution.kind === 'ambiguous' ? narrow(resolution.candidates.filter(names), request) : [];
    if (named.length > 0 && !understood(named, all)) return null;
    if (named.length === 1) return advance(env, { ...request, block_id: named[0].id }, []);
    if (named.length > 1) return advance(env, { ...request, candidates: named.map(b => b.id) }, []);

    if (orAdd) {
        // "put reading on Friday", with one Reading planned today: which day it is now makes no difference
        const only = orAdd.minutes ? null : await onlyOneAhead(env, orAdd.title!);
        if (only && understood([only], all)) return advance(env, { ...request, block_id: only.id }, []);
        return startRequest(env, orAdd, pending);
    }
    // It may be on the to-do list instead
    if (request.kind === 'cancel' || request.kind === 'done') {
        const todo = await findTodo(env, object);
        if (todo) {
            if (!understood([{ title: todo.title, date: env.today, start_time: '00:00', end_time: '00:00' }], all)) return null;
            return act(env, [request.kind === 'done'
                ? { type: 'update_todo', todo_id: todo.id, title: todo.title, changes: { is_completed: true } }
                : { type: 'delete_todo', todo_id: todo.id, title: todo.title }]);
        }
    }
    // "move my 2 o'clock", "reschedule my block": real, but it could be several
    const overlapping = resolution.kind === 'ambiguous' && !('scores' in resolution && resolution.scores);
    const vague = toWords(object).every(w => /^(?:my|the|a|an|this|that|next|block|blocks|session|thing|something|what|i|had|for|then|to|it|today|tomorrow|at|\d+\w*)$/.test(w));
    if (resolution.kind === 'ambiguous' && (overlapping || vague)) {
        // "move the thing": anything that is still to come today, and not the one that scored best on nothing
        const any = blocks.filter(b => b.date === day.targetDate && !isImmutableTarget(b) && !hasEnded(b, env));
        const could = overlapping || any.length < 2 ? resolution.candidates : any;
        return advance(env, { ...request, candidates: could.slice(0, 5).map(b => b.id) }, []);
    }
    return null; // a name that is not on the calendar: the model may know what it is
}

/** The block of exactly this name in the coming week. Null when there are more: then nobody can say which one is meant. */
async function onlyOneAhead(env: CoachEnv, title: string): Promise<any | null> {
    const week = await blocksOn(env, Array.from({ length: 8 }, (_, i) => shiftDate(env.calendarDate, i)));
    const same = week.filter(b => toWords(b.title || b.context || '').join(' ') === toWords(title).join(' ')
        && !hasEnded(b, env) && b.status === 'planned' && !isImmutableTarget(b));
    return same.length === 1 ? same[0] : null;
}

/** "cancel reading tonight" with one in the morning too; "I finished gym" with one still to come. */
function narrow(blocks: any[], request: CoachRequest): any[] {
    const part = request.text.match(/\b(morning|afternoon|evening|tonight)\b/i)?.[1].toLowerCase();
    if (!part || request.kind === 'move') return blocks;
    const wanted = part === 'tonight' ? 'evening' : part;
    const fits = blocks.filter(b => partOf(b.start_time) === wanted);
    return fits.length > 0 ? fits : blocks;
}

async function lastChangedBlock(env: CoachEnv): Promise<string | null> {
    const changes = await undoableChanges(env.supabase, env.userId, env.conversation.id);
    const last = changes[0]?.changes.filter(c => c.block_id && c.kind !== 'removed') || [];
    return last.length === 1 ? last[0].block_id! : null;
}

async function findTodo(env: CoachEnv, object: string): Promise<{ id: string; title: string } | null> {
    const { data, error } = await env.supabase
        .from('todos').select('id, title').eq('user_id', env.userId).eq('is_completed', false);
    if (error) console.error('[Coach] To-do query failed:', error.message);
    const said = toWords(object);
    const hits = (data || []).filter((t: any) => {
        const title = toWords(t.title);
        return title.length > 0 && title.every(w => said.includes(w));
    });
    return hits.length === 1 ? hits[0] as any : null;
}

const BLOCK_COLUMNS = 'id, title, context, date, start_time, end_time, status, block_type, goal_id, pillar';
async function blocksOn(env: CoachEnv, dates: string[]): Promise<any[]> {
    const { data, error } = await env.supabase
        .from('schedule_blocks').select(BLOCK_COLUMNS).eq('user_id', env.userId).in('date', dates).order('date').order('start_time');
    if (error) throw new Error(`Could not read the calendar: ${error.message}`);
    return data || [];
}
async function readBlocks(env: CoachEnv, ids: string[]): Promise<any[]> {
    const { data, error } = await env.supabase
        .from('schedule_blocks').select(BLOCK_COLUMNS).eq('user_id', env.userId).in('id', ids);
    if (error) throw new Error(`Could not read the calendar: ${error.message}`);
    return ids.map(id => (data || []).find((b: any) => b.id === id)).filter(Boolean);
}

// ── Working one out ─────────────────────────────────────────────────────────

/** Takes a request as far as it can go: does it, or asks the one thing that is missing. */
export async function advance(env: CoachEnv, request: CoachRequest, asked: Question[]): Promise<Outcome> {
    if (request.block_id || request.kind === 'add') {
        const block = request.block_id ? (await readBlocks(env, [request.block_id]))[0] : null;
        if (request.block_id && !block) return say("I can't find that on your calendar any more.");
        if (block && isImmutableTarget(block)) return say(describeImmutableBlock(block, undefined, request.kind));
        switch (request.kind) {
            case 'move': return moveBlock(env, request, block, asked);
            case 'add': return addBlock(env, request, asked);
            case 'replace': return replaceBlock(env, request, block, asked);
            case 'cancel': return act(env, [{ type: 'delete_block', block_id: block.id, title: block.title }]);
            case 'done': return act(env, [{ type: 'update_block', block_id: block.id, changes: { status: 'done' } }]);
        }
    }

    const candidates = await readBlocks(env, request.candidates || []);
    const next = decideNextStep({
        target: 'unclear', destination: request.destination ? 'given' : 'missing', slot: 'not_needed',
        unasked: false, destructive: request.kind === 'cancel' || request.kind === 'replace',
    }, asked);
    if (next.step === 'ask') return ask(request, asked, next.question, describeWhichBlock(candidates, env.today));
    if (next.step === 'act' && candidates[0]) return advance(env, { ...request, block_id: candidates[0].id }, asked);
    return say("I still can't tell which one you mean, so I haven't changed anything.");
}

const ask = (request: CoachRequest, asked: Question[], question: Question, content: string, options?: any[]): Outcome => ({
    content, options, mode: options?.length ? 'propose' : 'ask', pending: { request, asked: [...asked, question] },
});

const situation = (changes: Partial<Situation>): Situation =>
    ({ target: 'clear', destination: 'given', slot: 'free', unasked: false, destructive: false, ...changes });

async function moveBlock(env: CoachEnv, request: CoachRequest, block: any, asked: Question[]): Promise<Outcome> {
    const minutes = request.minutes ?? lengthOf(block.start_time, block.end_time);
    const name = block.title || block.context || 'that';
    // A time the user gave for the block itself is not a meeting
    const busy = getBusyWindows(request.text, block, env.today).filter(w => !request.destination?.times?.includes(w.start_time));
    const moveTo = (date: string, start: number) =>
        [{ type: 'move_block', block_id: block.id, title: name, new_date: date, new_start: toHHMM(start), new_end: endAt(start, minutes) }];

    const orNew = request.may_mean_new ?? mayMeanNew(request.text, name);

    let destination = request.destination;
    if (!destination && request.leftToDonna && asksForLater(request.text)) {
        destination = { date: block.date < env.calendarDate ? env.calendarDate : block.date, times: [hhmm(block.end_time)], bound: 'after' };
    }
    const place = destination
        ? await findPlace(env, destination, minutes, block, busy)
        : null;

    if (place?.kind === 'free') {
        const same = minutes === lengthOf(block.start_time, block.end_time);
        if (same && place.date === block.date && place.start === minutesOf(block.start_time)) {
            return say(`${nameIs(name)} already at ${timeAndDay(block.date, block.start_time, env.today)}.`);
        }
        return finishMove(env, block, moveTo(place.date, place.start), orNew);
    }

    if (place?.kind === 'taken') {
        const next = decideNextStep(situation({ slot: 'taken' }), asked);
        if (next.step !== 'ask') return finishMove(env, block, moveTo(place.date, place.nearest), orNew);
        return ask({ ...request, block_id: block.id, destination, may_mean_new: orNew }, asked, next.question, place.say, [
            { ...timeOption(env, place.date, place.nearest, moveTo(place.date, place.nearest)), ...(orNew ? { first: block } : {}) },
        ]);
    }

    // No usable destination: offer times
    const { opt1, opt2, opt3 } = computeRescheduleOptions(block, minutes, await env.context(), busy);
    // Full-length options first, so the best one is only shortened if they all are
    const found = [opt1, opt2, opt3].filter((o): o is NonNullable<typeof o> => !!o);
    const ranked = [...found.filter(o => !o.shrunk), ...found.filter(o => o.shrunk)];
    const options = ranked.map((o, i) => buildCoachOption(o, i + 1, block, minutes, env.today, i === 0));
    const none = place?.kind === 'full' ? `There's no room for ${name} ${place.when}.` : null;
    if (options.length === 0) return say(`${none ?? `There's no room for ${name} this week.`} You could drag it in where you want it.`);

    const free = options.find(o => !o.replaces && !o.shortened);
    if (request.leftToDonna && !none) {
        const laterThisWeek = /\blater (?:this|in the) week\b/i.test(request.text) && options.find((o, i) => ranked[i].kind === 'week' && !o.shortened);
        const best = laterThisWeek || free;
        if (best) return finishMove(env, block, best.ledger.ops);
        const costly = options[0];
        const next = decideNextStep(situation({ destination: 'chosen', unasked: true }), asked);
        return next.step === 'ask'
            ? ask({ ...request, block_id: block.id }, asked, next.question, `The only way ${name} fits is ${costOf(costly)}. Should I?`, [costly])
            : say(`${name} only fits ${costOf(costly)}, so I've left it where it is.`);
    }

    const next = decideNextStep(situation({ destination: 'missing', slot: 'not_needed' }), asked);
    if (next.step === 'ask') {
        return ask({ ...request, block_id: block.id, destination: none ? null : destination }, asked, next.question,
            none ? `${none} One of these?` : whenQuestion(request.text, block, name), options);
    }
    if (free) return finishMove(env, block, free.ledger.ops);
    return say(`${name} only fits ${costOf(options[0])}, so I've left it where it is.`);
}

const costOf = (option: any) =>
    [option.replaces && `if it replaces ${option.replaces}`, option.shortened && `at ${option.shortened}`].filter(Boolean).join(', ');

/** Names the block when it was pointed at by time, since the user has not seen which one that is. */
const whenQuestion = (text: string, block: any, name: string) =>
    findNamedBlocks(text, [block]).length > 0
        ? `Sure. When should I move ${name} to?`
        : `That's ${name}, ${hhmm(block.start_time)} to ${hhmm(block.end_time)}. When should I move it to?`;

async function finishMove(env: CoachEnv, block: any, ops: any[], orNew = false): Promise<Outcome> {
    const moved = await act(env, ops);
    if (moved.mode !== 'executed') return moved;
    const outcome = orNew ? orSecond(moved, block) : moved;
    const suggestion = await suggestImprovement(env, block, outcome.applied!.changes);
    return suggestion
        ? { ...outcome, content: `${outcome.content} ${suggestion.say}`, pending: { request: null, asked: [], suggestion: suggestion.offer } }
        : outcome;
}

/** With the button to have both, when the words left that open. */
const orSecond = (outcome: Outcome, first: FirstOne): Outcome =>
    outcome.mode === 'executed' ? { ...outcome, options: secondOne(first, outcome.applied!.changes) } : outcome;

const timeOption = (env: CoachEnv, date: string, start: number, ops: any[]) => {
    const title = whenLabel(date, toHHMM(start), env.today);
    return { id: 'opt_1', title, impact: title, recommended: true, ledger: { ops, reason: title } };
};

async function addBlock(env: CoachEnv, request: CoachRequest, asked: Question[]): Promise<Outcome> {
    const title = request.title!;
    const { destination } = request;
    const timed = destination && (destination.times || destination.part || destination.near);
    if (!timed && !request.leftToDonna) {
        return act(env, [{ type: 'create_todo', data: { title, due_date: destination?.date } }]);
    }
    const minutes = request.minutes ?? 60;
    const create = (date: string, start: number) => [{
        type: 'create_block',
        data: { block_type: 'flex', ...request.details, title, date, start_time: toHHMM(start), end_time: endAt(start, minutes) },
    }];
    const place = await findPlace(env, destination ?? {}, minutes, null, []);
    if (place.kind === 'free') return act(env, create(place.date, place.start));
    if (place.kind === 'taken') {
        // Nobody asked for exactly that time
        if (request.guessed) return act(env, create(place.date, place.nearest));
        const next = decideNextStep(situation({ slot: 'taken' }), asked);
        const ops = create(place.date, place.nearest);
        return next.step === 'ask'
            ? ask({ ...request, destination }, asked, next.question, place.say, [timeOption(env, place.date, place.nearest, ops)])
            : act(env, ops);
    }
    const next = decideNextStep(situation({ destination: 'missing', slot: 'not_needed' }), asked);
    const when = place.kind === 'full' ? ` ${place.when}` : '';
    return next.step === 'ask'
        ? ask({ ...request, destination: null }, asked, next.question, `There's no room for ${title}${when}. When else would work?`)
        : say(`There's no room for ${title}${when}, so I haven't added it.`);
}

/** "replace Reading with Gym" */
async function replaceBlock(env: CoachEnv, request: CoachRequest, out: any, asked: Question[]): Promise<Outcome> {
    const day = resolveTargetDay('', env.today);
    const others = (await blocksOn(env, [...new Set([...day.searchDates, out.date])]))
        .filter(b => b.id !== out.id && !isImmutableTarget(b) && ['planned', 'missed'].includes(b.status || 'planned'));
    const [into] = findNamedBlocks(`replace ${request.title}`, others);

    const start = minutesOf(out.start_time);
    const room = lengthOf(out.start_time, out.end_time);
    let minutes = into ? lengthOf(into.start_time, into.end_time) : room;
    const calendar = await loadCalendarDays(env.supabase, env.userId, [out.date]);
    const fits = start + minutes <= 1440 && !whatIsAt(calendar, out.date, start, start + minutes, [out.id, into?.id].filter(Boolean));
    const full = minutes;
    if (!fits) minutes = Math.min(room, minutes);

    const times = { new_date: out.date, new_start: toHHMM(start), new_end: endAt(start, minutes) };
    const ops = [
        { type: 'delete_block', block_id: out.id, title: out.title },
        into
            ? { type: 'move_block', block_id: into.id, title: into.title, ...times }
            : { type: 'create_block', data: { title: request.title, block_type: 'flex', date: out.date, start_time: times.new_start, end_time: times.new_end } },
    ];
    if (minutes === full) return act(env, ops);

    // They asked for the swap, not for a shorter block
    const cost = `${minutes} min instead of ${full}`;
    const next = decideNextStep(situation({ unasked: true, destructive: true }), asked);
    return next.step === 'ask'
        ? ask({ ...request, block_id: out.id }, asked, next.question, `${into.title} would only get ${cost} there. Still want it?`,
            [{ ...timeOption(env, out.date, start, ops), replaces: out.title, shortened: cost, description: cost }])
        : say(`${into.title} would only get ${cost} there, so I've left both as they are.`);
}

/** Does it, through the same safety checks as a tapped option. */
export async function act(env: CoachEnv, ops: any[], wording?: string, /** Set once they said yes to exactly this */ agreed?: { may_move?: string[] }): Promise<Outcome> {
    if (await env.stopped?.()) return say('Stopped.');
    const askAbout = (locked: Parameters<typeof lockedQuestion>[1]): Outcome => {
        const { say: content, option } = lockedQuestion(ops, locked, env.today, agreed?.may_move);
        return option ? { content, mode: 'propose', options: [option], pending: { request: null, asked: ['confirm'] } } : say(content);
    };
    if (!agreed && ops.some(op => /^delete(?:_block|_event)?$/.test(op.type || op.op))) {
        const locked = await lockedBy(env.userId, { operations: ops }, env.supabase);
        if (locked.removed.length > 0) return askAbout(locked);
    }
    const result = await applyCoachPatch(env.userId, { operations: ops, may_move: agreed?.may_move }, env.supabase);
    if (!result.ok && result.reason === 'locked') return askAbout({ pushed: result.locked });
    if (!result.ok) return say(result.reason === 'rejected' ? FIXED : result.reason === 'partial' ? HALF : BROKEN);
    const done = result.changes.length > 0 ? describeApplied(result.changes, env.today) : wording || 'Done.';
    // What is not on the calendar or the list has to be mentioned as well
    const others = result.changes.length > 0 && othersDone(ops, []).length > 0 ? othersDone(ops, (await env.context()).goals || []) : [];
    return {
        content: [done, others.length > 0 && `I also ${listNames(others)}.`, result.errors.length > 0 && "The rest didn't go through.", result.note].filter(Boolean).join(' '),
        mode: 'executed',
        applied: { undo_token: result.undoToken, changes: result.changes },
        pending: null,
    };
}

// ── Finding the place ───────────────────────────────────────────────────────

type Place =
    | { kind: 'free'; date: string; start: number }
    /** Not possible as asked, but this is close, and `say` asks about it */
    | { kind: 'taken'; date: string; nearest: number; say: string }
    | { kind: 'full'; when: string };

/** Turns what the user said into a date and a start, and checks that it is free. */
async function findPlace(env: CoachEnv, wanted: Destination, minutes: number, block: any | null, busy: any[]): Promise<Place> {
    const own = block?.date && block.date >= env.calendarDate ? block.date : env.calendarDate;
    let date = wanted.date ?? own;
    const load = async (d: string): Promise<CalendarDays> => {
        const calendar = await loadCalendarDays(env.supabase, env.userId, [d]);
        calendar.blocks.push(...busy.map((w, i) => ({ ...w, id: `busy-${i}`, title: 'Your meeting', block_type: 'anchor' })));
        return calendar;
    };
    let calendar = await load(date);
    const ignore = block ? [block.id] : [];
    /** With no day given, a time that has gone by means tomorrow. */
    const rollOver = async () => { date = nextDay(date); calendar = await load(date); };

    let exact: number | null = null;
    let from = 0;
    let endBy = 1440;
    let around: number;

    if (wanted.near) {
        const anchor = await findNear(env, calendar, date, wanted.near.name);
        if (!anchor) return { kind: 'full', when: `${wanted.near.side} ${wanted.near.name}` };
        if (wanted.near.side === 'after') around = from = anchor.end;
        else { endBy = anchor.start; around = endBy - minutes; }
    } else if (wanted.shift !== undefined && block) {
        date = wanted.date ?? block.date;
        around = exact = minutesOf(block.start_time) + wanted.shift;
        if (exact < 0 || exact >= 1440) { date = shiftDate(date, exact < 0 ? -1 : 1); around = exact = (exact + 1440) % 1440; }
        calendar = await load(date);
    } else if (wanted.times) {
        const readings = wanted.times.map(minutesOf);
        const choose = () => {
            const ahead = readings.filter(t => t >= notBefore(env, date));
            // A bare "6" is the evening one unless the user is up by then
            return ahead.find(t => t >= calendar.dayStart && t < calendar.dayEnd) ?? ahead[0];
        };
        let time = choose();
        if (time === undefined && !wanted.date) { await rollOver(); time = choose(); }
        around = time ?? readings[readings.length - 1];
        if (wanted.bound === 'after') from = around;
        else if (wanted.bound === 'before') { endBy = around; around -= minutes; }
        else exact = around;
    } else if (wanted.part) {
        [from, endBy] = DAY_PARTS[wanted.part];
        if (!wanted.date && notBefore(env, date) + minutes > endBy) await rollOver();
        const current = block ? minutesOf(block.start_time) : -1;
        around = current >= from && current < endBy ? current : { morning: 540, afternoon: 840, evening: 1080 }[wanted.part];
    } else {
        around = block ? minutesOf(block.start_time) : Math.max(600, notBefore(env, date));
    }

    const when = dayName(date, env.today).replace(/^(?=[A-Z])/, 'on ');
    if (exact !== null) {
        const inTheWay = whatIsAt(calendar, date, exact, exact + minutes, ignore);
        const gone = exact < notBefore(env, date);
        if (!inTheWay && !gone && exact + minutes <= 1440) return { kind: 'free', date, start: exact };
        const nearest = nearestFree(calendar, date, minutes, exact, { ignore, notBefore: notBefore(env, date) });
        if (nearest === null) return { kind: 'full', when };
        const today = when === 'today';
        const why = gone ? `${toHHMM(exact)} has already gone`
            : inTheWay ? `${nameIs(inTheWay.title || 'Something')} at ${today ? hhmm(inTheWay.start_time) : timeAndDay(date, inTheWay.start_time, env.today)}`
                : `${toHHMM(exact)} is too late for ${minutes} minutes`;
        return { kind: 'taken', date, nearest, say: `${why}. Does ${toHHMM(nearest)} work?` };
    }

    // "Move it to today" when it is already today means another time, so its own slot does not count
    const moving = block && date === block.date ? [] : ignore;
    const start = nearestFree(calendar, date, minutes, around, { ignore: moving, notBefore: Math.max(from, notBefore(env, date)), endBy });
    return start === null ? { kind: 'full', when } : { kind: 'free', date, start };
}

/** "after dinner": the block of that name that day, or the one closest to it in the user's meal times. */
async function findNear(env: CoachEnv, calendar: CalendarDays, date: string, name: string): Promise<{ start: number; end: number } | null> {
    const words = toWords(name);
    const block = calendar.blocks.find(b => b.date === date && toWords(`${b.title || ''}`).some(w => words.includes(w)));
    if (block) {
        const start = minutesOf(block.start_time);
        return { start, end: start + lengthOf(block.start_time, block.end_time) };
    }
    const [{ data: profile }, { data: prefs }] = await Promise.all([
        env.supabase.from('profiles').select('sleep_end, meal_windows, bio_data').eq('id', env.userId).maybeSingle(),
        env.supabase.from('profile_preferences').select('wake_time, meal_windows').eq('user_id', env.userId).maybeSingle(),
    ]);
    const meal = resolveDaySettings(profile, prefs).meal_windows[name as Meal];
    return meal ? { start: minutesOf(meal.start), end: minutesOf(meal.end) } : null;
}
