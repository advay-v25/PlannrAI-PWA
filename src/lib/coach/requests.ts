import { answerTopic, answerWhich, ENDS, readAboutTopic } from './about-topic';
import { act, HALF, say, type CoachEnv, type Outcome } from './act';
import { findNamedBlocks, hasEnded, isImmutableTarget, resolveComingDay, resolveTargetBlock, resolveTargetDay, shiftDate, toWords } from './block-resolver';
import { inPlainWords, readWhich } from './casual';
import { advance, alreadyThere, ANOTHER_TIME, anotherTime, carryOut, type Another } from './carry-out';
import { held } from './held';
import { putsItLater, wantsLater } from './not-then';
import { splitClauses } from './clauses';
import { loadWeek, minutesIn } from './core-rules';
import { DAY_PARTS, findTimes, partOf } from './destination';
import { readElsewhere } from './elsewhere';
import { whatIsAt } from './free-time';
import { changedBlocks, claimOption, releaseOption, type AppliedRecord } from './messages';
import { checkOffer, targetsOf } from './offers';
import { pendingOf, type CoachRequest, type Pending } from './pending';
import { secondOne, type FirstOne } from './second-one';
import { describeImmutableBlock } from './response-generator';
import { takeSuggestion } from './suggestions';
import { topicOf, undone as backTo } from './topic';
import { undoableChanges, undoCoachChange } from './undo';
import { asksAdvice, goodbye, isThanks, lengthSaid, mergeDestination, NEXT_BLOCK, readAnswer, readRequest, readTakeBack, unread, withoutName, type ReadRequest } from './understand';
import { toHHMM } from '@/lib/calendar/travel';
import { type ChangeRecord, hhmm, minutesOf, nameIs, timeAndDay } from './wording';
import { BESIDE, daysSaid, inFull, namedIn, pointsAt, sameTitle, unknownWords, type Look } from './which';

const clockOf = (env: CoachEnv) => ({ today: env.today, calendarDate: env.calendarDate });
/** The button under a move, in words. */
const SECOND_ONE = /^(?:no[,.]?\s+|i meant\s+|please\s+)*(?:add|make|put in|i want(?:ed)?)?\s*(?:a|the) second one(?: (?:instead|too|as well|please))*[.!\s]*$/i;

// ── Entry points ────────────────────────────────────────────────────────────

/** What comes before the AI: an answer to what she asked last, undo, thanks and good night. Null when it is none of these. */
export async function handleAnswers(env: CoachEnv, typed: string, /** "Should I skip gym?" was the question */ agreed = false): Promise<Outcome | null> {
    let message = await unaddressed(env, typed);
    const pending = pendingOf(env.conversation);
    const later = agreed ? null : await laterAfterAll(env, inFull(message));
    if (later) return later;
    // "Which Gym should come off?" "Do it tomorrow instead": then none of them does
    if (pending?.request?.kind === 'cancel' && !agreed && wantsLater(inFull(message))) {
        const rows = await readBlocks(env, pending.request.block_id ? [pending.request.block_id] : pending.request.candidates ?? []);
        const said = daysSaid(inFull(message), env).flatMap(d => d.dates), there = rows.find(b => said.includes(b.date));
        if (rows.length === 1 && !there) return carryOut(env, [{ kind: 'move', text: inFull(message), block_id: rows[0].id, destination: held(null, rows[0], inFull(message), env).destination, may_mean_new: false, not: [{ date: rows[0].date, start: 0, end: 1440 }] }]);
        if (rows.length > 0) return say(there ? `${nameIs((there.title || there.context).trim())} at ${timeAndDay(there.date, there.start_time, env.today)} already, so nothing changes.` : 'OK, nothing comes off your calendar.');
    }

    // "sat works", "nah another day": about what they were talking about
    const short = agreed ? null : await readAboutTopic(env, message);
    if (short) {
        const outcome = await answerTopic(env, short, message);
        if (outcome) return outcome;
        // "Never mind" right after a change is about the whole of it
        const never = short.means === 'no' && topicOf(env.conversation)?.state === 'moved' && ENDS.test(inPlainWords(message));
        if (['yes', 'no', 'thanks', 'undo'].includes(short.means)) message = never ? 'undo' : short.text;
    }

    const could = pending?.request?.candidates && !pending.request.block_id ? await readBlocks(env, pending.request.candidates) : [];
    const which = could.length > 1 && could.length === pending!.request!.candidates!.length ? readWhich(message, could.map(b => b.start_time)) : null;
    const chosen = which !== null && await answerWhich(env, which);
    if (chosen) return chosen;

    if (ANOTHER_TIME.test(message.trim())) {
        const last = await lastReply(env);
        const button = last && !last.selected_option_id && !last.patch_applied?.undone && last.options?.find(o => o.another);
        if (button) return takeAnother(env, last, button, message);
    }

    const elsewhere = await toElsewhere(env, message, pending);
    if (elsewhere) return elsewhere;

    const again = pending ? null : await sameOneAgain(env, message);
    if (again) return again;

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

    const stays = await staysPut(env, message);
    if (stays) return stays;

    // Whatever she asked last is dropped with it
    const bye = goodbye(message);
    if (bye) return say(bye);

    if (pending) {
        const outcome = await handleAnswer(env, pending, message);
        if (outcome) return outcome;
    } else if (isThanks(message) && !(await lastReply(env))?.content?.trim().endsWith('?')) {
        return say('Any time.');
    } else if ((PLAIN_ANSWER.test(message) || ANOTHER_TIME.test(message.trim())) && !agreed && !(await lastReply(env))?.content?.trim().endsWith('?')) {
        const last = await lastReply(env);
        // She does it without asking, and they say yes to it
        if (last?.patch_applied?.changes?.length && !last.patch_applied.undone && !/\bn(?:o|ah|ope)\b/i.test(message) && !ANOTHER_TIME.test(message.trim())) return say("It's done already.");
        return say("Nothing's open right now. What should I change?");
    }
    return null;
}

interface Place { state: Another; token: string | null; title: string; change: ChangeRecord | null; option: any | null }
/** Where she just put a block, or offered to. Null when her last message was about something else. */
export async function placeNow(env: CoachEnv, pending: Pending | null, /** Her message, and the block it is about. Without them the last one */ of?: LastReply, about?: string): Promise<Place | null> {
    const last = of ?? await lastReply(env);
    if (!last || last.selected_option_id || last.patch_applied?.undone) return null;
    const option = last.options?.find(o => o.another) ?? null;
    const [only, more] = last.patch_applied?.changes ?? [];
    const change = only && !more && only.kind === 'moved' && only.block_id && only.from && only.to ? only : null;
    const id = option?.another.request.block_id ?? change?.block_id ?? (pending?.request?.kind === 'move' ? pending.request.block_id : undefined) ?? about;
    if (!id || (about && about !== id)) return null;
    const [block] = await readBlocks(env, [id]);
    if (!block) return null;
    const title = (block.title || block.context || '').trim();
    const token = tokenOf(last, option);
    const own = { date: block.date, start: minutesOf(block.start_time) };
    if (change) {
        const { from, to } = change as Required<ChangeRecord>;
        const length = (t: { start: string; end: string }) => minutesIn({ start_time: t.start, end_time: t.end });
        const request: CoachRequest = option?.another.request ?? { kind: 'move', text: '', block_id: id, ...(length(from) !== length(to) ? { minutes: length(to) } : {}) };
        // Moved by hand since then: that is where it is now, and that stays theirs to undo
        const byHand = own.date !== to.date || own.start !== minutesOf(to.start);
        const was = option?.another.was ?? { date: from.date, start_time: from.start, end_time: from.end, status: 'planned' };
        return { state: { request, not: option?.another.not ?? [], spot: own, ...(byHand ? {} : { was }) }, token: byHand ? null : token, title, change: byHand ? null : change, option };
    }
    if (option) return { state: option.another, token, title, change: null, option };
    const offers = (last.options || []).filter(o => o.ledger?.ops?.length);
    const [target] = offers.length === 1 ? targetsOf(offers[0]).filter(t => t.id === id) : [];
    const request: CoachRequest = pending?.request && pending.request.block_id === id ? pending.request : { kind: 'move', text: '', block_id: id, may_mean_new: false };
    return target ? { state: { request, not: request.not ?? [], spot: { date: target.date, start: minutesOf(target.start) } }, token: null, title, change: null, option } : null;
}

/** "Moved Gym to 15:00 on Saturday." "17:00", "no, later on Saturday", "not Saturday", "no, after dinner": the same block, to there. */
export async function toElsewhere(env: CoachEnv, message: string, pending: Pending | null, of?: LastReply, about?: string): Promise<Outcome | null> {
    const place = await placeNow(env, pending, of, about);
    if (!place) return null;
    const { state, token, title, change, option } = place;
    const { spot, request } = state;
    const how = readElsewhere(message, title, env);
    if (how?.shift !== undefined) {
        const start = spot.start + how.shift, day = how.date ?? spot.date;
        const date = start < 0 || start >= 1440 ? shiftDate(day, start < 0 ? -1 : 1) : day, time = toHHMM((start + 1440) % 1440);
        return change ? putAt(env, { undo_token: token }, change, [time], date)
            : advance(env, { ...request, text: message, destination: { times: [time], bound: 'at', date }, may_mean_new: false }, []);
    }
    if (how) return anotherTime(env, state, message, token, how);
    if (pending) return null;

    // "No, the one tomorrow" is another block, not another place. Where they said the time themselves, only a correction is about it
    const corrects = CORRECTS.test(message);
    const answer = (option?.another.was || (change && corrects)) && !/\bones?\b/i.test(message) ? readAnswer(message, clockOf(env), { options: [] }) : null;
    if (answer?.type === 'destination') {
        const wanted = { ...answer.destination }, bare = !wanted.near && wanted.shift === undefined;
        if (change && wanted.times && (wanted.bound ?? 'at') === 'at' && !lengthSaid(message)) return putAt(env, { undo_token: token }, change, wanted.times, wanted.date);
        // The day they talk about stays the day, unless that part of it is over
        const over = wanted.part && spot.date === env.calendarDate && DAY_PARTS[wanted.part][1] <= minutesOf(env.time);
        if (!over) wanted.date ??= spot.date;
        if (!corrects && bare && !wanted.times && wanted.date === spot.date && (!wanted.part || partOf(toHHMM(spot.start)) === wanted.part)) {
            return alreadyThere(env, request.block_id!, option, token);
        }
        // From where it was before that, so one Undo goes all the way back
        const undone = token ? await undoCoachChange(env.supabase, env.userId, token, env.today, false) : null;
        const outcome = await advance(env, { kind: 'move', text: message, block_id: request.block_id, minutes: request.minutes, destination: wanted, may_mean_new: false }, []);
        if (!undone?.ok) return outcome;
        return { ...outcome, undoneToken: token!, content: outcome.mode === 'executed' ? outcome.content : `${undone.say.replace(/^Undone\. /, '')} ${outcome.content}` };
    }
    if (option?.another.was && /^\W*(?:no|nah|nope|never ?mind)\W*$/i.test(message)) {
        // A plain no: not there. She looks on, and does not ask what then
        if (/never ?mind/i.test(message)) return undoLatest(env, 'undo');
        return takeAnother(env, of ?? (await lastReply(env))!, option, 'no, another time');
    }
    return null;
}

/** "No, leave guitar where it is": nothing changes, and what she asked is dropped with it. */
const LEAVE = /^[\s,.!]*(?:(?:no|nah|nope|ok|okay|actually|please|just|wait)[\s,.!]+)*(?:leave|keep)\b(.+?)\b(?:(?:where|as|how) (?:it|they)(?:['’]s| is| are)(?: now)?|there|alone|as is)(?:[\s,]+(?:please|pls|then|though|tho))*[\s.!]*$/i;
async function staysPut(env: CoachEnv, typed: string): Promise<Outcome | null> {
    const about = inFull(typed).match(LEAVE)?.[1];
    if (!about) return null;
    const blocks = await blocksOn(env, Array.from({ length: 11 }, (_, i) => shiftDate(env.today, i - 3)));
    const named = namedIn(about, blocks);
    if (named.length === 0 || !named.every(b => sameTitle(b, named[0])) || unknownWords(about, blocks).length > 0) return null;
    return say(`OK, ${(named[0].title || named[0].context).trim()} stays where it is.`);
}
const PLAIN_ANSWER = /^\W*(?:yes|yeah|yep|yup|no|nah|nope|do it)(?: (?:please|pls|thanks|thank you))?\W*$/i;

/**
 * "Moved Studying to 16:00 tomorrow." "No, studying at 8": it is about the one she just moved, and
 * 8 is where it goes. One of the same name on another day is only meant when they say that day.
 */
async function sameOneAgain(env: CoachEnv, typed: string): Promise<Outcome | null> {
    const message = inFull(typed);
    if (!CORRECTS.test(message)) return null;
    const last = await justChanged(env);
    const [change, more] = last?.changes ?? [];
    if (!last || !change || more || change.kind !== 'moved' || !change.block_id || !change.from) return null;
    const said = message.replace(CORRECTS, '');
    const times = findTimes(said);
    if (times.length !== 1 || kindOf(said) === 'cancel') return null;
    const blocks = await blocksOn(env, Array.from({ length: 13 }, (_, i) => shiftDate(env.today, i - 3)));
    const named = namedIn(said, blocks);
    if (named.length === 0 || !named.every(b => sameTitle(b, change)) || unknownWords(said, blocks).length > 0) return null;
    const days = daysSaid(said, env);
    if (days.some(d => named.some(b => b.id !== change.block_id && d.dates.includes(b.date)))) return null;
    const dates = days[0]?.dates ?? [];
    const side = said.slice(0, times[0].index).match(/\b(after|before|by)\s+(?:about\s+|around\s+)?$/i)?.[1].toLowerCase();
    return putAt(env, last, change, times[0].readings, dates.includes(change.from.date) ? change.from.date : dates.find(d => d >= env.calendarDate),
        side === 'after' ? 'after' : side ? 'before' : 'at');
}

/** The block she just moved, to a time they say now. What she did is taken back first, so one Undo goes all the way. */
async function putAt(env: CoachEnv, last: { undo_token: string | null }, change: ChangeRecord, readings: string[], date?: string, bound: 'at' | 'after' | 'before' = 'at'): Promise<Outcome> {
    const { from, to, block_id } = change, title = change.title.trim();
    // The answer is never the same as the one before
    if (to && bound === 'at' && (date ?? to.date) === to.date && readings.includes(hhmm(to.start))) {
        return alreadyThere(env, block_id!);
    }
    const token = last.undo_token;
    const undone = token ? await undoCoachChange(env.supabase, env.userId, token, env.today, false) : null;
    if (token && !undone?.ok) return say(undone!.say);
    const undoneToken = token ?? undefined;
    const back = undone ? `${nameIs(title)} back at ${timeAndDay(from!.date, from!.start, env.today)}.` : '';
    // One that was missed cannot go back to when it was
    const over = hasEnded({ date: from!.date, start_time: from!.start, end_time: from!.end }, env);
    if (back && bound === 'at' && !over && readings.includes(hhmm(from!.start)) && (!date || date === from!.date)) return { ...say(`OK, ${back}`), undoneToken };

    // A bare 8 is 08:00 or 20:00: the one that is free
    const on = date ?? to?.date ?? from!.date;
    const week = await loadWeek(env.supabase, env.userId, [on], { date: env.calendarDate, time: env.time });
    const own = minutesIn({ start_time: from!.start, end_time: from!.end });
    const minutes = to ? minutesIn({ start_time: to.start, end_time: to.end }) : own;
    const free = readings.filter(r => (on > env.calendarDate || r > env.time) && minutesOf(r) + minutes <= 1440
        && !whatIsAt(week.calendar, on, minutesOf(r), minutesOf(r) + minutes, [block_id!]));
    const outcome = await advance(env, { kind: 'move', text: '', block_id, ...(minutes !== own ? { minutes } : {}), destination: { times: free.length === 1 && bound === 'at' ? free : readings, bound, date: on }, may_mean_new: false }, []);
    return { ...outcome, undoneToken, content: outcome.mode === 'executed' || over ? outcome.content : `${back} ${outcome.content}`.trim() };
}

async function changedSince(env: CoachEnv, at: string, blockId: string): Promise<boolean> {
    const { data, error } = await env.supabase.from('coach_messages').select('patch_applied')
        .eq('conversation_id', env.conversation.id).eq('user_id', env.userId).eq('role', 'assistant').gt('created_at', at);
    if (error) throw new Error(`Could not read the newer answers: ${error.message}`);
    return (data || []).some(m => changedBlocks(m.patch_applied).includes(blockId));
}

/** What to undo before it goes somewhere else. One that was just put in stays: only its place is another one. */
const tokenOf = (message: LastReply, option?: any): string | null => {
    const id = option?.another?.request.block_id, { patch_applied: done } = message;
    if (done?.undone || done?.changes?.some(c => c.kind === 'added' && c.block_id === id)) return null;
    return done?.undo_token ?? option?.another?.token ?? null;
};

/** The button "Another time", tapped or written. */
export async function takeAnother(env: CoachEnv, message: LastReply, option: any, words = ''): Promise<Outcome> {
    const check = await checkOffer(env.supabase, env.userId, message, option, { today: env.today, date: env.calendarDate, time: env.time });
    if (!check.ok) return say(check.say);
    // The button of an older answer, in another window
    if (message.patch_applied?.undone || await changedSince(env, message.created_at, option.another.request.block_id)) {
        const id: string = option.another.request.block_id, [now] = await readBlocks(env, [id]);
        if (!now) return say("I can't find that on your calendar any more.");
        if (!(await claimOption(env.supabase, env.userId, message.id, option.id))) return say("You've already picked one of those.");
        // On from where it is now, whoever put it there
        return anotherTime(env, {
            request: { kind: 'move', text: '', block_id: id, may_mean_new: false },
            not: [{ date: now.date, start: minutesOf(now.start_time), end: minutesOf(now.start_time) + minutesIn(now) }], spot: { date: now.date, start: minutesOf(now.start_time) },
        }, words, null);
    }
    if (!(await claimOption(env.supabase, env.userId, message.id, option.id))) return say("You've already picked one of those.");
    try {
        return await anotherTime(env, option.another, words, tokenOf(message, option));
    } catch (error) {
        await releaseOption(env.supabase, env.userId, message.id, option.id);
        throw error;
    }
}

// ── When no AI answers ──────────────────────────────────────────────────────

/** What the code can read by itself, held to the same checks. Null when it does not understand. `reserve.ts` tries once more after it. */
export async function readByRules(env: CoachEnv, typed: string, history: Array<{ role: string; content: string }>): Promise<Outcome | null> {
    const message = inFull(await unaddressed(env, typed));
    const pending = pendingOf(env.conversation);
    return await pointedOut(env, message, history) ?? await readAndStart(env, message, pending);
}
async function readAndStart(env: CoachEnv, message: string, pending: Pending | null) {
    const request = readRequest(message, clockOf(env));
    // "What I have right after gym": that is not gym
    if (request && BESIDE.test(message)) {
        const blocks = await blocksOn(env, Array.from({ length: 8 }, (_, i) => shiftDate(env.today, i)));
        const { fits, how } = pointsAt(message, { date: request.destination?.date }, { blocks, clock: env, kind: request.kind as Look['kind'], topic: topicOf(env.conversation)?.blocks });
        if (how === 'place') {
            const { object: _, refersBack: __, orAdd: ___, clause: ____, reasons: _____, ...rest } = request;
            return fits.length === 1 ? advance(env, { ...rest, text: message, block_id: fits[0].id }, []) : null;
        }
    }
    return request && startRequest(env, request, pending);
}

const CORRECTS = /^\W*(?:(?:actually|oh|oops|wait|sorry)\W+)*(?:no|nope|not that(?: one)?|wrong one|i mean[t]?)\b[\s,.:]*/i;

/** "I'll miss studying tomorrow, reschedule it", and "no, studying at 8" after the wrong one was taken. */
async function pointedOut(env: CoachEnv, message: string, history: Array<{ role: string; content: string }>): Promise<Outcome | null> {
    if (asksAdvice(message)) return null;
    const parts = splitClauses(message).map(c => c.text);
    const asks = parts.map(part => readRequest(part, clockOf(env)));
    const it = asks.findIndex(r => r?.refersBack && ['move', 'cancel'].includes(r.kind));
    const last = history.filter(m => m.role === 'user').at(-1)?.content;
    const corrected = it < 0 && CORRECTS.test(message) ? message.replace(CORRECTS, '') : null;
    // "no, keep guitar" asks for nothing to move
    if (corrected && /\b(?:leave|keep|don['’]?t|do not|not)\b/i.test(corrected)) return null;
    // "no, move gym to 6" is a request of its own
    if (it < 0 && (!corrected || asks.some(Boolean) || !last)) return null;

    const blocks = await blocksOn(env, Array.from({ length: 11 }, (_, i) => shiftDate(env.today, i - 3)));
    if (corrected !== null) {
        const before = kindOf(last!);
        if (!before || namedIn(corrected, blocks).length === 0 || unknownWords(corrected, blocks).length > 0) return null;
        const look: Look = { blocks, clock: env, kind: before, before: inFull(last!), topic: topicOf(env.conversation)?.blocks };
        const { fits, elsewhere } = pointsAt(corrected, {}, look);
        if (elsewhere || fits.length === 0) return null;
        const undone = await putBackWrongOne(env, fits.map(b => b.id));
        const request: CoachRequest = { kind: before, text: corrected, ...(fits.length === 1 ? { block_id: fits[0].id } : { candidates: fits.slice(0, 5).map(b => b.id) }) };
        return undone(await advance(env, request, []));
    }
    const read = asks[it]!;
    // Something else is asked for as well: that is more than the code can read
    if (asks.some((r, i) => i !== it && r && r.kind !== 'move')) return null;
    const rest = parts.filter((_, i) => i !== it).join(', ');
    const about = history.slice(-2).map(m => m.content).join('\n');
    const look: Look = { blocks, clock: env, kind: read.kind as Look['kind'], about, topic: topicOf(env.conversation)?.blocks };
    const { fits, how } = pointsAt(rest, {}, look);
    if (how === 'nothing' || fits.length === 0 || (how === 'context' && rest)) return null;
    const { object: _, refersBack: __, orAdd: ___, clause: ____, reasons: _____, ...request } = read;
    return advance(env, { ...request, text: message, ...(fits.length === 1 ? { block_id: fits[0].id } : { candidates: fits.slice(0, 5).map(b => b.id) }) }, []);
}

/** What was asked for before: moving it, or taking it off. */
export const kindOf = (text: string): 'move' | 'cancel' | null =>
    /\b(?:re-?schedul\w*|mov(?:e|ed|ing)|shift\w*|postpon\w*|delay\w*|push\w*|miss(?:ed)?|bring|can['’]?t (?:do|make))\b/i.test(text) ? 'move'
        : /\b(?:cancel\w*|delete|remove|skip\w*|drop)\b/i.test(text) ? 'cancel' : null;

/** She changed another block than the one they meant: that goes back first. Gives what to do with the answer. */
export async function putBackWrongOne(env: CoachEnv, meant: string[]): Promise<(outcome: Outcome) => Outcome> {
    const last = await justChanged(env);
    const wrong = last?.changes?.find(c => c.block_id && !meant.includes(c.block_id));
    if (!last?.undo_token || !wrong || last.changes!.some(c => meant.includes(c.block_id!))) return outcome => outcome;
    const undone = await undoCoachChange(env.supabase, env.userId, last.undo_token, env.today, false);
    if (!undone.ok) return outcome => outcome;
    return outcome => ({ ...outcome, content: `${undone.say.replace(/^Undone\. /, '')} ${outcome.content}`, undoneToken: last.undo_token! });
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

export interface LastReply {
    id: string; created_at: string; content: string; patch_applied: AppliedRecord | null; options: any[] | null; selected_option_id: string | null;
}
export async function lastReply(env: CoachEnv): Promise<LastReply | undefined> {
    const { data, error } = await env.supabase
        .from('coach_messages').select('id, created_at, content, patch_applied, options, selected_option_id')
        .eq('conversation_id', env.conversation.id).eq('user_id', env.userId).eq('role', 'assistant')
        .order('created_at', { ascending: false }).limit(1);
    if (error) throw new Error(`Could not read the last message: ${error.message}`);
    return data?.[0];
}

export async function replyById(env: CoachEnv, id: string): Promise<LastReply | undefined> {
    const { data, error } = await env.supabase
        .from('coach_messages').select('id, created_at, content, patch_applied, options, selected_option_id')
        .eq('id', id).eq('user_id', env.userId).maybeSingle();
    if (error) throw new Error(`Could not read the message: ${error.message}`);
    return (data as LastReply | null) ?? undefined;
}

/** Was Donna's last message a change that still stands? Only then does "cancel that" mean it. */
/** "Skip gym tonight." "Put it some other time": it was only not then, so it comes back and goes to another day. */
async function laterAfterAll(env: CoachEnv, message: string): Promise<Outcome | null> {
    if (asksAdvice(message)) return null;
    const last = await justChanged(env), off = last?.changes ?? [];
    if (!last || off.length === 0 || !off.every(c => c.kind === 'removed' && c.block_id)) return null;
    // "Fit gym in tomorrow" is about it as well, "put reading tomorrow" is not
    const own = off.flatMap(c => toWords(c.title ?? '')), plain = message.split(/\s+/).map(w => (own.includes(w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')) ? 'it' : w)).join(' ');
    if (!putsItLater(plain)) return null;
    const blocks = await blocksOn(env, Array.from({ length: 8 }, (_, i) => shiftDate(env.today, i)));
    if (namedIn(plain, blocks).length > 0) return null;
    const undone = await undoCoachChange(env.supabase, env.userId, last.undo_token!, env.today, false);
    if (!undone.ok) return null;
    const rows = await readBlocks(env, off.map(c => c.block_id!));
    const outcome = await carryOut(env, rows.map((b): CoachRequest => {
        const { destination, minutes } = held(null, b, message, env);
        const sameDay = !!destination?.times || !!destination?.part || !!destination?.date;
        return { kind: 'move', text: message, block_id: b.id, destination, minutes, may_mean_new: false, ...(sameDay ? {} : { not: [{ date: b.date, start: 0, end: 1440 }] }) };
    }));
    return { ...outcome, undoneToken: last.undo_token! };
}

async function justChanged(env: CoachEnv): Promise<{ changes?: ChangeRecord[]; undo_token: string | null } | null> {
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
    return { ...say(result.say), ...(result.ok ? { undoneToken: change.undo_token!, ...(result.about.length > 0 ? { topic: backTo(result.about) } : {}) } : {}) };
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
            return { id: o.id, date: targets[0]?.date, start: targets[0]?.start, costs: !!(o.replaces || o.shortened || o.plan) };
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
            // "Before that would be better" has no name after "before" that anybody knows
            if (answer.destination.near && !['breakfast', 'lunch', 'dinner'].includes(answer.destination.near.name)
                && namedIn(answer.destination.near.name, await blocksOn(env, Array.from({ length: 8 }, (_, i) => shiftDate(env.today, i)))).length === 0) return null;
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
            const best = usable.find(o => !o.replaces && !o.shortened);
            if (best) return chooseOption(env, offer, best, pending);
            if (request) return advance(env, { ...request, destination: null, leftToDonna: true }, asked);
            return usable[0] ? chooseOption(env, offer, usable[0], pending) : null;
        }
        default:
            return null;
    }
}

/** An option picked in words. The same checks as a tap. */
export async function chooseOption(env: CoachEnv, offer: any, option: any, pending: Pending): Promise<Outcome> {
    const { id } = option;
    const check = await checkOffer(env.supabase, env.userId, offer, option, { today: env.today, date: env.calendarDate, time: env.time });
    const soPut = !check.ok && check.reason === 'taken' ? check.soPut : undefined;
    if (!check.ok && check.reason === 'taken' && soPut) option = check.option;
    if (check.ok || soPut) {
        // Claimed first: a tap at the same moment would do it twice
        if (!(await claimOption(env.supabase, env.userId, offer.id, id))) return say("You've already picked one of those.");
        const done = await act(env, option.ledger.ops, { asked: option.ledger.asked, agreed: true });
        const outcome = soPut && done.mode === 'executed' ? { ...done, content: soPut } : done;
        if (outcome.mode !== 'executed' && outcome.content !== HALF) await releaseOption(env.supabase, env.userId, offer.id, id);
        return option.first ? orSecond(outcome, option.first) : outcome;
    }
    if (check.reason !== 'taken' || !check.option) return say(check.say);
    return { content: check.say, mode: 'propose', options: [check.option], pending: { ...pending, asked: [...pending.asked, 'taken'] } };
}

/** With the button to have both, when the words left that open. */
const orSecond = (outcome: Outcome, first: FirstOne): Outcome =>
    outcome.mode === 'executed' ? { ...outcome, options: secondOne(first, outcome.applied!.changes) } : outcome;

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
        // Nothing is named here: `pointedOut` looked for that
        const about = topicOf(env.conversation)?.blocks ?? [];
        const id = pending?.request?.block_id ?? (about.length === 1 ? about[0] : await lastChangedBlock(env));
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
export async function readBlocks(env: CoachEnv, ids: string[]): Promise<any[]> {
    const { data, error } = await env.supabase
        .from('schedule_blocks').select(BLOCK_COLUMNS).eq('user_id', env.userId).in('id', ids);
    if (error) throw new Error(`Could not read the calendar: ${error.message}`);
    return ids.map(id => (data || []).find((b: any) => b.id === id)).filter(Boolean);
}
