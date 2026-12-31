import { createHash } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NO_AI_INTENT } from './no-ai';
import { describeApplied, type ChangeRecord } from './wording';

/** The modes Donna writes. The column has a CHECK constraint; any other value loses the message. */
export type ReplyMode = 'propose' | 'ask' | 'executed' | 'acknowledge';

/** What a message changed. Kept in `patch_applied`; `patch_version_id` references another table. */
export interface AppliedRecord {
    undo_token: string | null;
    changes: ChangeRecord[];
    undone?: boolean;
    /** The option that was tapped, as the user's own words: "Today at 18:30". Not set when they typed it. */
    choice?: string;
}

export interface SavedMessage {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    created_at: string;
    options?: any[] | null;
    undo_token?: string | null;
    /** See AppliedRecord.choice */
    choice?: string | null;
    /** The blocks it changed, so that the buttons of older answers about them can go */
    changed?: string[];
}
export const changedBlocks = (applied?: AppliedRecord | null): string[] => [...new Set((applied?.changes || []).flatMap(c => c.block_id ?? []))];

let lastSavedAt = 0;
/** Two messages saved in the same millisecond would have no order. */
function nextTimestamp(): string {
    const now = Date.now();
    // Only nudged past a near neighbour: a clock that was set back must not stick
    lastSavedAt = lastSavedAt >= now && lastSavedAt - now < 1000 ? lastSavedAt + 1 : now;
    return new Date(lastSavedAt).toISOString();
}

/** Saves one message. A failure is logged and returned as null: the user still gets the reply. */
export async function saveCoachMessage(supabase: SupabaseClient, row: {
    id?: string;
    conversation_id: string;
    user_id: string;
    role: 'user' | 'assistant';
    content: string;
    mode?: ReplyMode;
    intent?: string;
    options?: any[] | null;
    applied?: AppliedRecord | null;
}): Promise<SavedMessage | null> {
    const { applied, ...rest } = row;
    const created_at = nextTimestamp();
    const { data, error } = await supabase
        .from('coach_messages')
        .insert({
            ...rest,
            created_at,
            ...(applied ? { patch_applied: applied, patch_applied_at: created_at } : {}),
        })
        .select('id')
        .single();
    if (error || !data) {
        console.error(`[Coach] Could not save ${row.role} message (mode=${row.mode ?? 'none'}):`, error?.message);
        return null;
    }
    return {
        id: data.id, role: row.role, content: row.content, created_at,
        options: row.options ?? null, undo_token: applied?.undo_token ?? null, choice: applied?.choice ?? null, changed: changedBlocks(applied),
    };
}

/** Adds Donna's "Done." reply, which carries the undo token. The option itself was claimed before it was applied. */
export async function recordChoice(supabase: SupabaseClient, choice: {
    userId: string;
    message: { id: string; conversation_id: string };
    optionId: string;
    /** What the option said */
    label: string;
    undoToken: string | null;
    changes: ChangeRecord[];
    today: string;
    /** Said after it */
    note?: string | null;
    /** Instead of the plain description of what changed */
    content?: string;
    /** What can still be had instead */
    options?: any[] | null;
}): Promise<SavedMessage | null> {
    const { userId, message, optionId, label, undoToken, changes, today, note, options, content } = choice;

    const reply = await saveCoachMessage(supabase, {
        conversation_id: message.conversation_id,
        user_id: userId,
        role: 'assistant',
        content: [content ?? describeApplied(changes, today), note].filter(Boolean).join(' '),
        mode: 'executed',
        options,
        applied: { undo_token: undoToken, changes, choice: label },
    });
    await touchConversation(supabase, userId, message.conversation_id);
    return reply;
}

/** Marks an option as chosen, before it is applied. False when one of them was chosen already. */
export async function claimOption(supabase: SupabaseClient, userId: string, messageId: string, optionId: string): Promise<boolean> {
    const { data, error } = await supabase
        .from('coach_messages')
        .update({ selected_option_id: optionId })
        .eq('id', messageId)
        .eq('user_id', userId)
        .is('selected_option_id', null)
        .select('id');
    if (error) throw new Error(`Could not record the choice: ${error.message}`);
    return (data || []).length > 0;
}

/** It did not go through, so it can be picked again. */
export async function releaseOption(supabase: SupabaseClient, userId: string, messageId: string, optionId: string) {
    const { error } = await supabase
        .from('coach_messages')
        .update({ selected_option_id: null })
        .eq('id', messageId)
        .eq('user_id', userId)
        .eq('selected_option_id', optionId);
    if (error) console.error('[Coach] Could not reopen the option:', error.message);
}

export async function touchConversation(supabase: SupabaseClient, userId: string, conversationId: string) {
    const { error } = await supabase
        .from('coach_conversations')
        .update({ last_message_at: new Date().toISOString() })
        .eq('id', conversationId)
        .eq('user_id', userId);
    if (error) console.error('[Coach] Could not update the conversation:', error.message);
}

export async function stillExists(supabase: SupabaseClient, messageId: string): Promise<boolean> {
    const { data, error } = await supabase.from('coach_messages').select('id').eq('id', messageId).maybeSingle();
    return !!error || !!data; // on a failed read, carry on rather than drop the reply
}

/** Fixed, and only for this: the same message always gives the same id. */
const REPLIES = Buffer.from('6f1d3c52a7e84b0f9c2e5a1b7d40e863', 'hex');
/** The id of the answer to a message (a uuid v5), so that the database itself refuses a second answer. */
export function replyIdOf(messageId: string): string {
    const hash = createHash('sha1').update(REPLIES).update(messageId.toLowerCase()).digest().subarray(0, 16);
    hash[6] = (hash[6] & 0x0f) | 0x50;
    hash[8] = (hash[8] & 0x3f) | 0x80;
    return hash.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/** Removes the answer that no AI gave, right before the real one is saved under the same id. */
export async function takeBackReply(supabase: SupabaseClient, userId: string, replyId: string) {
    const { error } = await supabase.from('coach_messages').delete().eq('id', replyId).eq('user_id', userId).eq('intent', NO_AI_INTENT);
    if (error) console.error('[Coach] Could not replace the answer:', error.message);
}

/** Donna's reply to a message, if it was saved, in the shape the message route returns. */
export async function findReply(supabase: SupabaseClient, userId: string, messageId: string) {
    const { data: reply } = await supabase
        .from('coach_messages')
        .select('id, content, options, patch_applied, intent')
        .eq('id', replyIdOf(messageId))
        .eq('user_id', userId)
        .maybeSingle();
    if (!reply) return null;
    return {
        message_id: reply.id as string,
        unreachable: reply.intent === NO_AI_INTENT,
        undo_token: (reply.patch_applied?.undone ? null : reply.patch_applied?.undo_token ?? null) as string | null,
        changed_blocks: changedBlocks(reply.patch_applied),
        response: {
            dialogue_response: reply.content,
            execution_mode: reply.options ? 'PROPOSE_OPTIONS' : 'AUTO_EXECUTE',
            proposed_options: reply.options,
            executed_ledger: null,
        },
    };
}
