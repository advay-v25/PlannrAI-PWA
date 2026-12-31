import type { SupabaseClient } from '@supabase/supabase-js';
import type { Outcome } from './act';
import { isImmutableTarget } from './block-resolver';
import type { State } from './casual';
import type { Range } from './core-rules';
import type { DayConversation } from './day-conversation';
import { saveMetadata, type Pending } from './pending';
import { dayName, hhmm, minutesOf, timeAndDay, type ChangeRecord } from './wording';
import { inFull, namedIn, pointsAt, sameTitle, type Clock } from './which';

/**
 * What the chat is about. Kept with the day's chat, so it is still there after a reload and ends with
 * the day. A message that names nothing is about this, whatever the AI makes of it.
 */
export interface Topic {
    kind: 'move' | 'cancel' | 'add' | 'done' | 'question';
    /** The blocks, by id. One offer can be about several. */
    blocks: string[];
    /** What is being added, before it has a block */
    title?: string;
    /** What was said last: an offer, a question, or that it is done */
    state: Exclude<State, 'nothing'>;
    /** Where each was offered or put last */
    last: Array<{ id: string; date: string; start: number; end: number }>;
    /** Days and times they ruled out in words. What was offered is in the messages (elsewhere.ts). */
    not: Array<Range & { id: string }>;
    /** Which of them it can be, when she asked */
    candidates?: string[];
    /** The message with the offer or the change, also when there was talk after it */
    message_id?: string | null;
}

export const topicOf = (conversation: DayConversation): Topic | null => conversation.metadata?.topic ?? null;

const typeOf = (op: any): string => String(op.type || op.op || '').replace(/_event$/, '_block');
const idOf = (op: any): string | undefined => op.block_id || op.event_id;
const ASKS_WHEN = /\b(?:which day|what day|what time|which time|when)\b[^?]*\?\s*$/i;

const place = (id: string, date: string, start: string, end: string) => ({ id, date, start: minutesOf(start), end: minutesOf(end) > minutesOf(start) ? minutesOf(end) : 1440 });

/** What this answer is about. `undefined`: about no block, so what they were talking about stays. */
function read({ content, options, applied, pending }: Pick<Outcome, 'content' | 'options' | 'applied' | 'pending'>): Omit<Topic, 'not'> | null | undefined {
    const request = pending?.request ?? null;
    if (pending?.suggestion && !applied) return undefined;
    // Which one: that is asked before anything else
    if (request?.candidates && !request.block_id) return { kind: request.kind === 'cancel' || request.kind === 'done' ? request.kind : 'move', blocks: [], candidates: request.candidates, state: 'asked which one', last: [] };

    const offers = (options || []).filter(o => o.ledger?.ops?.length && !o.second);
    if (offers.length > 0) {
        const ops: any[] = offers[0].ledger.ops, moves = ops.filter(op => ['move_block', 'update_block'].includes(typeOf(op)) && idOf(op) && (op.new_start || op.to_start));
        const off = ops.filter(op => typeOf(op) === 'delete_block' && idOf(op)), made = ops.find(op => typeOf(op) === 'create_block');
        const last = moves.map(op => place(idOf(op)!, op.new_date || op.date, op.new_start || op.to_start, op.new_end || op.to_end));
        const state: Topic['state'] = off.length > 0 ? 'asked yes or no' : 'offered';
        if (moves.length > 0) return { kind: 'move', blocks: moves.map(op => idOf(op)!), state, last };
        if (off.length > 0) return { kind: 'cancel', blocks: off.map(op => idOf(op)!), state, last: [] };
        if (made) return { kind: 'add', blocks: [], title: made.data?.title ?? made.title, state, last: [] };
        const others = ops.flatMap(op => idOf(op) ?? []);
        return others.length > 0 ? { kind: 'done', blocks: others, state: 'asked yes or no', last: [] } : null;
    }
    // Nothing was done, because it is there already
    const there = applied ? null : (options || []).find(o => o.another)?.another;
    if (there?.request?.block_id) {
        // "I've left Gym where it is." [Move it]
        if (options!.some(o => o.move)) return { kind: 'move', blocks: [there.request.block_id], state: 'question', last: [] };
        const { spot } = there;
        return { kind: 'move', blocks: [there.request.block_id], state: 'moved', last: [{ id: there.request.block_id, date: spot.date, start: spot.start, end: Math.min(spot.start + (there.request.minutes ?? 60), 1440) }] };
    }
    const waits: Topic['state'] = ASKS_WHEN.test(content) ? 'asked which day' : 'question';
    if (request?.block_id) return { kind: request.kind === 'cancel' ? 'cancel' : 'move', blocks: [request.block_id], state: waits, last: [] };
    if (request?.kind === 'add') return { kind: 'add', blocks: [], title: request.title, state: waits, last: [] };

    if (applied) {
        const own = (applied.changes || []).filter((c): c is ChangeRecord & { block_id: string } => !!c.block_id);
        // A goal or a task: that is another matter
        if (own.length === 0) return null;
        const there = own.filter(c => c.kind !== 'removed');
        if (there.length === 0) return { kind: 'cancel', blocks: own.map(c => c.block_id), state: 'question', last: [] };
        return {
            kind: there.every(c => c.kind === 'finished') ? 'done' : 'move', blocks: there.map(c => c.block_id), state: 'moved',
            last: there.flatMap(c => (c.to ? [place(c.block_id, c.to.date, c.to.start, c.to.end)] : [])),
        };
    }
    return undefined;
}

/** What the chat is about after an answer. `outcome.topic` says it outright, and so does `asked`. */
export function topicAfter(before: Topic | null, outcome: Pick<Outcome, 'content' | 'options' | 'applied' | 'pending' | 'topic' | 'mode'>, messageId: string | null): Topic | null {
    if (outcome.topic !== undefined) return outcome.topic;
    const now = read(outcome);
    if (now === null) return null;
    if (now === undefined) {
        // The AI's own question, with the block known all the same
        return before && before.blocks.length > 0 && outcome.mode === 'ask' && ASKS_WHEN.test(outcome.content) ? { ...before, state: 'asked which day', message_id: messageId } : before;
    }
    const same = (id: string) => now.blocks.includes(id) || !!now.candidates?.includes(id);
    return { ...now, last: now.last.length > 0 ? now.last : (before?.last ?? []).filter(l => same(l.id)), not: (before?.not ?? []).filter(r => same(r.id)), message_id: messageId };
}

/** Ruled out in words: "not today", "another day". Counted from now on, and saved with the answer. */
export function ruleOut(conversation: DayConversation, ids: string[], ranges: Range[]) {
    const topic = topicOf(conversation);
    if (!topic || ranges.length === 0) return;
    const add = ids.flatMap(id => ranges.map(r => ({ id, ...r })));
    conversation.metadata = { ...conversation.metadata, topic: { ...topic, not: [...topic.not.filter(r => !add.some(a => a.id === r.id && a.date === r.date && a.start === r.start && a.end === r.end)), ...add] } };
}
export const ruledOut = (conversation: DayConversation, id: string): Range[] =>
    (topicOf(conversation)?.not ?? []).filter(r => r.id === id).map(({ date, start, end }) => ({ date, start, end }));

/**
 * They asked about a block, or named one while talking: from now on it is about that one.
 * With several of that name the time in her answer says which. Null: another matter, and not clear which block.
 */
export function topicNamed(before: Topic | null, message: string, reply: string, blocks: any[], clock: Clock, goals: Array<{ title: string }> = []): Topic | null {
    const text = inFull(message), movable = blocks.filter(b => !isImmutableTarget(b));
    // "What do I have after gym?" is about what comes after it, and Gym only says where to look
    const beside = [...text.matchAll(/\b(?:after|before|between)\s+(?:my\s+|the\s+)?([^,.!?]+)/gi)].map(m => m[1]).join(', ');
    const markers = beside ? namedIn(beside, movable) : [];
    const isMarker = (b: any) => markers.some(m => sameTitle(m, b));
    const asked = namedIn(text, movable).filter(b => !isMarker(b)), told = asked.length > 0 ? [] : namedIn(reply, movable).filter(b => !isMarker(b));
    if (markers.length > 0 && asked.length === 0 && !(told.length > 0 && told.every(b => sameTitle(b, told[0])))) return null;
    const named = asked.length > 0 ? asked : told;
    // A goal that has no block: "put it on tomorrow" is about that
    const goal = named.length > 0 ? [] : namedIn(text, goals);
    if (goal.length === 1) return { kind: 'question', blocks: [], title: goal[0].title, state: 'question', last: [], not: [], message_id: null };
    if (named.length === 0 || (asked.length === 0 && !named.every(b => sameTitle(b, named[0])))) return before;
    const about = (b: any) => (before?.blocks.includes(b.id) ? before : { kind: 'question' as const, blocks: [b.id], state: 'question' as const, last: [], not: [], message_id: null });
    if (!named.every(b => sameTitle(b, named[0]))) return before?.blocks.some(id => named.some(b => b.id === id)) ? before : null;
    const { fits, elsewhere } = pointsAt(asked.length > 0 ? text : reply, {}, { blocks, clock, kind: 'move', topic: before?.blocks });
    // They said which day: that one, also when another of the same name was talked about before
    if (asked.length > 0 && fits.length === 1 && !elsewhere) return about(fits[0]);
    if (before?.blocks.some(id => named.some(b => b.id === id))) return before;
    const at = (fits.length > 0 ? fits : named).filter(b => reply.includes(hhmm(b.start_time)));
    const one = at.length === 1 ? at[0] : fits.length === 1 ? fits[0] : null;
    return one ? about(one) : asked.length > 0 ? null : before;
}

export async function saveTopic(supabase: SupabaseClient, userId: string, conversation: DayConversation, outcome: Parameters<typeof topicAfter>[1], messageId: string | null, more: { pending?: Pending | null } = {}) {
    const before = topicOf(conversation), topic = topicAfter(before, outcome, messageId);
    if (!topic && !before && !('pending' in more)) return;
    await saveMetadata(supabase, userId, conversation, { ...more, topic });
}

/** For a route that has only the message: what was tapped, or undone. */
export async function topicFrom(supabase: SupabaseClient, userId: string, conversationId: string, outcome: Parameters<typeof topicAfter>[1], messageId: string | null) {
    const { data } = await supabase.from('coach_conversations').select('id, metadata').eq('id', conversationId).eq('user_id', userId).maybeSingle();
    if (data) await saveTopic(supabase, userId, { ...data, metadata: data.metadata ?? {} } as DayConversation, outcome, messageId);
}

/** Undone with the button: it is about those now, and there is nothing to say yes to. */
export async function topicUndone(supabase: SupabaseClient, userId: string, conversationId: string, blocks: string[]) {
    await topicFrom(supabase, userId, conversationId, { content: '', mode: 'acknowledge', pending: null, topic: undone(blocks) }, null);
}
export const undone = (blocks: string[]): Topic => ({ kind: 'move', blocks, state: 'question', last: [], not: [] });

/** For the AI: "You are talking about b1 Studying (missed yesterday). You offered today 16:15." */
export function topicLines(topic: Topic, blocks: any[], short: (id: string) => string | undefined, today: string): string[] {
    const known = (ids: string[]) => ids.flatMap(id => blocks.find(b => b.id === id) ?? []);
    const call = (b: any) => `${short(b.id) ?? ''} ${(b.title || b.context || '').trim()} (${b.status === 'missed' ? 'missed ' : ''}${timeAndDay(b.date, b.start_time, today)})`.trim();
    const them = known(topic.blocks);
    if (topic.state === 'asked which one') {
        const could = known(topic.candidates ?? []);
        return could.length > 0 ? [`You asked which one they mean: ${could.map(call).join(', ')}.`] : [];
    }
    if (them.length === 0) return topic.title ? [`You are talking about adding ${topic.title}.`] : [];
    const where = topic.last.map(l => timeAndDay(l.date, `${String(Math.floor(l.start / 60)).padStart(2, '0')}:${String(l.start % 60).padStart(2, '0')}`, today)).join(' and ');
    const days = [...new Set(topic.not.filter(r => r.end - r.start >= 1440).map(r => dayName(r.date, today)))];
    const said = {
        offered: where && `You offered ${where} and wait for their answer.`,
        'asked yes or no': topic.kind === 'cancel' ? 'You asked if it should come off.' : where && `You asked if it should go to ${where}, in place of something else.`,
        'asked which day': `${where ? `You offered ${where}, they said no. ` : ''}You asked: which day?`,
        moved: where && `You put it at ${where}.`, question: '',
    }[topic.state];
    return [`You are talking about ${them.map(call).join(' and ')}.${said ? ` ${said}` : ''}${days.length > 0 ? ` Not ${days.join(' or ')}.` : ''} Without another name, their message is about ${them.length > 1 ? 'these' : 'this one'}.`];
}
