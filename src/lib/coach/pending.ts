import type { SupabaseClient } from '@supabase/supabase-js';
import type { DayConversation } from './day-conversation';
import type { DayPart, Destination } from './destination';
import type { Question } from './next-step';

/** One thing the user wants, as far as it has been worked out. */
export interface CoachRequest {
    kind: 'move' | 'cancel' | 'done' | 'add' | 'replace' | 'swap';
    /** What they wrote. Later answers do not change it. */
    text: string;
    /** The block it is about, once known. */
    block_id?: string;
    /** The blocks it could be about, when Donna had to ask. */
    candidates?: string[];
    /** The other one, for a swap or when one takes the place of another. */
    with_id?: string;
    /** Where it must not go: what was offered before, for "another time". */
    not?: Array<{ date: string; start: number; end: number }>;
    /** What to add, or what to put in place of the block being replaced. */
    title?: string;
    destination?: Destination | null;
    /** "you pick" */
    leftToDonna?: boolean;
    minutes?: number;
    /** What is added was not there: "your calendar", or "your calendar today". She says so. */
    absent?: string;
    /** The words that asked for a move could also mean a new block. Only set when `text` does not have them. */
    may_mean_new?: boolean;
    /** Anything else a new block should carry (goal, checklist). */
    details?: Record<string, unknown>;
}

/** What Donna is waiting to hear. Kept with the day's chat, so it survives a reload and ends with the day. */
export interface Pending {
    /** Null when only the model knows what it was asking, or only options were offered. */
    request: CoachRequest | null;
    /** Questions put to the user about this request, in order. */
    asked: Question[];
    /** The message carrying the options, if it had any. */
    message_id?: string | null;
    suggestion?: { goal_id: string; title: string; part: DayPart };
}

export const pendingOf = (conversation: DayConversation): Pending | null => conversation.metadata.pending ?? null;

/** Merges into the chat's metadata. `pending: null` clears it. */
export async function saveMetadata(
    supabase: SupabaseClient, userId: string, conversation: DayConversation, changes: Record<string, unknown>
) {
    conversation.metadata = { ...conversation.metadata, ...changes };
    const { error } = await supabase
        .from('coach_conversations')
        .update({ metadata: conversation.metadata })
        .eq('id', conversation.id)
        .eq('user_id', userId);
    if (error) console.error('[Coach] Could not save what Donna is waiting for:', error.message);
}

/** The time was taken when it was tapped, so Donna asked something new: "yes" is about that, and not about the old options. */
export async function askedAgain(supabase: SupabaseClient, userId: string, message: { id: string; conversation_id: string }, newId: string | null, asked: Question = 'taken') {
    const { data } = await supabase
        .from('coach_conversations').select('id, metadata').eq('id', message.conversation_id).eq('user_id', userId).maybeSingle();
    if (!data || (!newId && data.metadata?.pending?.message_id !== message.id)) return;
    await saveMetadata(supabase, userId, { ...data, metadata: data.metadata ?? {} } as DayConversation, {
        pending: newId && { request: data.metadata?.pending?.message_id === message.id ? data.metadata.pending.request ?? null : null, asked: [asked], message_id: newId },
    });
}

/** Forgets the question if it was the one this message asked: it was answered with a tap. */
export async function answeredByTap(supabase: SupabaseClient, userId: string, message: { id: string; conversation_id: string }) {
    const { data } = await supabase
        .from('coach_conversations').select('id, metadata').eq('id', message.conversation_id).eq('user_id', userId).maybeSingle();
    if (data?.metadata?.pending?.message_id === message.id) {
        await saveMetadata(supabase, userId, data as DayConversation, { pending: null });
    }
}
