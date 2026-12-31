import { say, type CoachEnv, type Outcome } from './act';
import { hasEnded, isImmutableTarget } from './block-resolver';
import { advance, anotherTime, carryOut } from './carry-out';
import { daysRefused, inPlainWords, readShort, wantsAnother, type Short } from './casual';
import type { Range } from './core-rules';
import { DAY_PARTS, parseDestination, partOf, type Destination } from './destination';
import { readElsewhere } from './elsewhere';
import { pendingOf, type CoachRequest, type Pending } from './pending';
import { chooseOption, lastReply, placeNow, readBlocks, replyById, takeAnother, toElsewhere, type LastReply } from './requests';
import { ruleOut, topicOf, type Topic } from './topic';
import { undoCoachChange } from './undo';
import { toHHMM } from '@/lib/calendar/travel';
import { minutesOf, timeAndDay } from './wording';
import { daysSaid, namedIn, partsSaid } from './which';
import { blocksIn } from './facts';

/**
 * An answer that names nothing is about the topic. The code reads the short ones by itself
 * (casual.ts), and for the longer ones the AI says which of the same few things was meant.
 * She does it at once, because there is Undo. Only taking something off is asked first.
 */

const WHOLE_DAY = (date: string): Range => ({ date, start: 0, end: 1440 });
const removes = (option: any) => option.ledger.ops.some((op: any) => /^delete_/.test(op.type || op.op));
export const ENDS = /\b(?:forget|never ?mind|drop it)\b/;

/** The whole message is one of the short answers, and it is clear what they are about. */
export async function readAboutTopic(env: CoachEnv, message: string): Promise<Short | null> {
    const topic = topicOf(env.conversation);
    if (!topic || pendingOf(env.conversation)?.suggestion) return null;
    const short = readShort(message, topic.state, env.today);
    if (!short) return null;
    // There was talk after it, and she asked something else there: "yes" is about that
    const last = await lastReply(env);
    if (last && last.id !== topic.message_id && last.content.trim().endsWith('?') && ['yes', 'no', 'thanks', 'pick'].includes(short.means)) return null;
    return short;
}

/** "Moved Gym to 17:00." After a few short messages nobody knows any more which day that was. */
const withDay = <O extends Outcome | null>(env: CoachEnv, outcome: O): O => {
    const [change, more] = outcome?.applied?.changes ?? [];
    if (!outcome || !change?.to || more) return outcome;
    const [, ...day] = timeAndDay(change.to.date, change.to.start, env.today).split(' ');
    return { ...outcome, content: outcome.content.replace(/( (?:to|at) \d\d:\d\d)(?=[.,])/, `$1 ${day.join(' ') || 'today'}`) };
};

/** Null when it is not about the topic after all, or when the rest of the code answers it just as well. */
export async function answerTopic(env: CoachEnv, short: Short, typed: string): Promise<Outcome | null> {
    return withDay(env, await answer(env, short, typed));
}
async function answer(env: CoachEnv, short: Short, typed: string): Promise<Outcome | null> {
    const topic = topicOf(env.conversation);
    if (!topic) return null;
    const pending = pendingOf(env.conversation);
    const reply = topic.message_id ? await replyById(env, topic.message_id) : undefined;
    const open = reply && !reply.selected_option_id && !reply.patch_applied?.undone ? reply : undefined;
    const offers = topic.state === 'moved' ? [] : (open?.options || []).filter(o => o.ledger?.ops?.length && !o.second);
    const offer = offers.length === 1 ? offers[0] : null;
    const choose = () => chooseOption(env, open, offers[0], pending ?? { request: null, asked: [] });

    if (short.means === 'yes') return offers.length > 0 ? choose() : null;
    if (short.means === 'no') {
        // "Leave it", "i'm good": it stays where she put it. A plain no is for another place
        if (topic.state === 'moved') return /\b(?:leave|good|fine|later|pass|need|bother|worry)\b/.test(inPlainWords(typed)) ? say('OK, it stays there.') : null;
        return { ...say(topic.kind === 'move' && topic.state === 'asked which day' ? 'OK, leaving it where it is.' : 'OK, leaving it.'), topic: ENDS.test(inPlainWords(typed)) ? null : { ...topic, state: 'question' } };
    }
    if (short.means === 'thanks') return topic.state === 'moved' ? say(short.text === 'ok' ? 'Great.' : 'Any time.') : null;
    if (short.means === 'undo') return null;

    const rows = await readBlocks(env, topic.blocks);
    if (rows.length === 0 || rows.length !== topic.blocks.length || rows.some(isImmutableTarget)) return null;
    if (short.means === 'pick') {
        if (topic.state === 'moved' || topic.kind === 'cancel') return null;
        if (!offer) return onward(env, topic, rows, pending);
        // Something would come off for it: that stays a question
        return removes(offer) ? { content: open!.content, mode: 'propose', options: open!.options, pending: pending && { request: pending.request, asked: pending.asked } } : choose();
    }
    return rows.length === 1 ? one(env, topic, rows[0], short, { pending, open, offer, choose }) : several(env, topic, rows, short, { pending, offer, choose });
}

interface Offered { pending: Pending | null; open?: LastReply; offer: any; choose: () => Promise<Outcome> }

/** The block that would come off for the one she offered to put there. */
export async function givesWay(env: CoachEnv): Promise<string | null> {
    const topic = topicOf(env.conversation), reply = topic?.message_id ? await replyById(env, topic.message_id) : undefined;
    const ops: any[] = reply?.options?.find(o => o.ledger?.ops?.length)?.ledger.ops ?? [];
    return ops.find(op => /^delete_/.test(op.type || op.op))?.block_id ?? null;
}

/** "Which one, Maths at 10:00 or Maths homework at 17:00?" "Dusra wala", "both" */
export async function answerWhich(env: CoachEnv, which: number | 'both'): Promise<Outcome | null> {
    const request = pendingOf(env.conversation)?.request, all = request?.candidates;
    if (!request || request.block_id || !all || all.length < 2) return null;
    const { candidates: _, ...rest } = request;
    if (which === 'both') return carryOut(env, all.map(block_id => ({ ...rest, block_id })), []);
    return all[which] ? advance(env, { ...rest, block_id: all[which] }, []) : null;
}

/**
 * What the AI read about where it goes, for the topic. What was done before is taken back first, so
 * there is one Undo. Null when there is no topic, or its blocks are gone.
 */
export async function moveTopic(env: CoachEnv, message: string, to: Destination | null, minutes: number | undefined): Promise<Outcome | null> {
    return withDay(env, await place(env, message, to, minutes));
}
async function place(env: CoachEnv, message: string, to: Destination | null, minutes: number | undefined): Promise<Outcome | null> {
    const topic = topicOf(env.conversation);
    const rows = topic ? await readBlocks(env, topic.blocks) : [];
    if (!topic || rows.length === 0 || rows.length !== topic.blocks.length || rows.some(isImmutableTarget)) return null;
    const { days, other } = daysRefused(message);
    if (to && (days.length > 0 || other)) {
        const out = [...refused(env, { means: 'not then', text: `not ${days.join(' or ')}` }, ''), ...(other ? [env.calendarDate, ...topic.last.map(l => l.date)] : [])];
        if (to.date && out.includes(to.date)) to = { ...to, date: undefined };
    }
    // "After everything is better": that is no place
    if (to?.near && !to.near.id && !['breakfast', 'lunch', 'dinner'].includes(to.near.name) && namedIn(to.near.name, blocksIn(await env.context())).length === 0) {
        const text = inPlainWords(message), day = daysSaid(text, env).flatMap(d => d.dates.find(x => x >= env.today) ?? []).find(d => !days.length || d !== env.calendarDate);
        to = { ...to, near: undefined, part: to.part ?? partsSaid(text)[0], date: to.date ?? day };
    }
    if (to && Object.values(to).every(v => v === undefined)) to = null;
    if (!to && !minutes) {
        if (other) return answerTopic(env, { means: 'another day', text: 'another day' }, message);
        if (days.length > 0) return answerTopic(env, { means: 'not then', text: `not ${days.join(' or ')}` }, message);
        if (/\blater\b/i.test(message)) return answerTopic(env, { means: 'later', text: 'no, later' }, message);
        if (/\b(?:earlier|sooner)\b/i.test(message)) return answerTopic(env, { means: 'earlier', text: 'no, earlier' }, message);
        if (topic.state === 'offered' && !wantsAnother(message)) return answerTopic(env, { means: 'pick', text: 'you pick' }, message);
        return answerTopic(env, { means: topic.state === 'question' || topic.state === 'asked which day' ? 'pick' : 'another time', text: 'no, another time' }, message);
    }
    const pending = pendingOf(env.conversation);
    const reply = topic.message_id ? await replyById(env, topic.message_id) : undefined;
    const place = rows.length === 1 && topic.state === 'moved' && reply && !reply.patch_applied?.undone ? await placeNow(env, null, reply, rows[0].id) : null;
    const undone = place?.token ? await undoCoachChange(env.supabase, env.userId, place.token, env.today, false) : null;
    const where = (row: any) => {
        const last = topic.last.find(l => l.id === row.id);
        return !to || to.date || to.shift !== undefined || !last || last.date < env.calendarDate || topic.state === 'asked which day' ? to : { ...to, date: last.date };
    };
    const ruled = days.map(WHOLE_DAY);
    const outcome = await onward(env, topic, rows, minutes ? { request: { kind: 'move', text: '', minutes }, asked: [] } : pending, where, () => ruled);
    return undone?.ok ? { ...outcome, undoneToken: place!.token!, content: outcome.mode === 'executed' ? outcome.content : `${undone.say.replace(/^Undone\. /, '')} ${outcome.content}` } : outcome;
}

/** The same request once more, for each of them, without a place or with the one they said. */
function onward(env: CoachEnv, topic: Topic, rows: any[], pending: Pending | null, destination: ((row: any) => Destination | null) | null = null, not: (row: any) => Range[] = () => []): Promise<Outcome> {
    const requests = rows.map((row): CoachRequest => ({
        kind: 'move', text: '', block_id: row.id, destination: destination?.(row) ?? null, may_mean_new: false, not: not(row),
        ...(pending?.request?.minutes && rows.length === 1 ? { minutes: pending.request.minutes } : {}),
    }));
    return requests.length === 1 ? advance(env, requests[0], []) : carryOut(env, requests, []);
}

/** Where it goes, on the day they were talking about when they name none. */
function whereTo(env: CoachEnv, text: string, last: Topic['last'][number] | undefined): Destination | null {
    const said = parseDestination(text.replace(/^no, /, ''), env, true);
    if (!said || said.date || !last) return said;
    const over = said.part && last.date === env.calendarDate && DAY_PARTS[said.part][1] <= minutesOf(env.time);
    return over || last.date < env.calendarDate ? said : { ...said, date: last.date };
}

/** They named the place she offered. */
const isOffered = (to: Destination, last: Topic['last'][number] | undefined) => !!last && !to.near && to.shift === undefined && to.date === last.date
    && (!to.times || ((to.bound ?? 'at') === 'at' && to.times.includes(toHHMM(last.start)))) && (!to.part || partOf(toHHMM(last.start)) === to.part);

const refused = (env: CoachEnv, short: Short, date: string) => (short.means === 'another day' ? [date]
    : daysSaid(short.text.replace(/\bnot /, ''), env).flatMap(d => d.dates.find(x => x >= env.today) ?? []).map(d => (d === env.today ? env.calendarDate : d)));

async function one(env: CoachEnv, topic: Topic, row: any, short: Short, { pending, open, offer, choose }: Offered): Promise<Outcome | null> {
    const last = topic.last.find(l => l.id === row.id);
    const place = open ? await placeNow(env, pending, open, row.id) : null;
    const spot = place?.state.spot ?? (last && { date: last.date, start: last.start }) ?? { date: row.date, start: minutesOf(row.start_time) };
    const state = place?.state ?? { request: { kind: 'move' as const, text: '', block_id: row.id, may_mean_new: false }, not: [], spot };
    const token = place?.token ?? null;

    switch (short.means) {
        case 'another time': {
            const button = open?.options?.find(o => o.another);
            if (button) return takeAnother(env, open!, button, short.text);
            return topic.state === 'asked which day' && !last ? onward(env, topic, [row], pending) : anotherTime(env, state, short.text, token);
        }
        case 'another day': case 'not then': {
            const days = refused(env, short, spot.date);
            if (days.length === 0) return null;
            ruleOut(env.conversation, [row.id], days.map(WHOLE_DAY));
            if (days.includes(spot.date) && place) return anotherTime(env, state, short.text, token, { notOn: days });
            // "Saturday at 9?" "Not today": Saturday it is
            if (offer && !removes(offer) && !days.includes(spot.date)) return choose();
            return topic.state === 'moved' ? null : onward(env, topic, [row], pending, null, () => days.map(WHOLE_DAY));
        }
        case 'later': case 'earlier': {
            const how = readElsewhere(short.text, '', env);
            if (!how) return null;
            // One that was missed has no place to count from yet
            return !place && !last && hasEnded(row, env) ? onward(env, topic, [row], pending) : anotherTime(env, state, short.text, token, how);
        }
        case 'place': {
            if (topic.state === 'moved') {
                const there = open && (await toElsewhere(env, short.text, null, open, row.id) ?? await toElsewhere(env, `no, ${short.text}`, null, open, row.id));
                if (there) return there;
            }
            const to = whereTo(env, short.text, topic.state === 'asked which day' ? undefined : last);
            if (!to) return null;
            if (offer && !removes(offer) && isOffered(to, last)) return choose();
            return onward(env, topic, [row], pending, () => to);
        }
        default: return null;
    }
}

/** One offer about several blocks: "saturday" is for all of them. */
async function several(env: CoachEnv, topic: Topic, rows: any[], short: Short, { pending, offer, choose }: Pick<Offered, 'pending' | 'offer' | 'choose'>): Promise<Outcome | null> {
    // Done already: which of them goes on is more than a word can say
    if (topic.state === 'moved' && ['another time', 'later', 'earlier'].includes(short.means)) return null;
    const lastOf = (row: any) => topic.last.find(l => l.id === row.id);
    const dayOf = (row: any) => lastOf(row)?.date ?? row.date;
    switch (short.means) {
        case 'another time': return onward(env, topic, rows, pending);
        case 'another day': case 'not then': {
            const days = short.means === 'another day' ? [...new Set(rows.map(dayOf))] : refused(env, short, '');
            if (days.length === 0) return null;
            if (offer && !rows.some(r => days.includes(dayOf(r)))) return choose();
            ruleOut(env.conversation, rows.map(r => r.id), days.map(WHOLE_DAY));
            return onward(env, topic, rows, pending, null, () => days.map(WHOLE_DAY));
        }
        case 'later': case 'earlier': {
            const how = readElsewhere(short.text, '', env);
            if (!how) return null;
            const at = (row: any) => ({ date: how.date ?? dayOf(row), time: toHHMM(lastOf(row)?.start ?? minutesOf(row.start_time)) });
            return onward(env, topic, rows, pending, row => ({ date: at(row).date, times: [at(row).time], bound: how.way === 'later' ? 'after' : 'before' }));
        }
        case 'place': {
            const all = rows.map(row => whereTo(env, short.text, topic.state === 'asked which day' ? undefined : lastOf(row)));
            if (all.some(to => !to)) return null;
            if (offer && !removes(offer) && rows.every((row, i) => isOffered(all[i]!, lastOf(row)))) return choose();
            return onward(env, topic, rows, pending, row => all[rows.indexOf(row)]);
        }
        default: return null;
    }
}
