import type { SupabaseClient } from '@supabase/supabase-js';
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
}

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
        options: row.options ?? null, undo_token: applied?.undo_token ?? null, choice: applied?.choice ?? null,
    };
}

/**
 * Marks the option chosen on the message that offered it, then adds Donna's
 * "Done." reply, which carries the undo token.
 */
export async function recordChoice(supabase: SupabaseClient, choice: {
    userId: string;
    message: { id: string; conversation_id: string };
    optionId: string;
    /** What the option said */
    label: string;
    undoToken: string | null;
    changes: ChangeRecord[];
    today: string;
}): Promise<SavedMessage | null> {
    const { userId, message, optionId, label, undoToken, changes, today } = choice;
    await markChosen(supabase, userId, message.id, optionId);

    const reply = await saveCoachMessage(supabase, {
        conversation_id: message.conversation_id,
        user_id: userId,
        role: 'assistant',
        content: describeApplied(changes, today),
        mode: 'executed',
        applied: { undo_token: undoToken, changes, choice: label },
    });
    await touchConversation(supabase, userId, message.conversation_id);
    return reply;
}

export async function markChosen(supabase: SupabaseClient, userId: string, messageId: string, optionId: string) {
    const { error } = await supabase
        .from('coach_messages')
        .update({ selected_option_id: optionId })
        .eq('id', messageId)
        .eq('user_id', userId);
    if (error) console.error('[Coach] Could not record the choice:', error.message);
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

/** Donna's reply to a message, if it was saved, in the shape the message route returns. */
export async function findReply(
    supabase: SupabaseClient, userId: string, message: { conversation_id: string; created_at: string }
) {
    const { data } = await supabase
        .from('coach_messages')
        .select('id, role, content, options, patch_applied')
        .eq('conversation_id', message.conversation_id)
        .eq('user_id', userId)
        .gt('created_at', message.created_at)
        .order('created_at', { ascending: true })
        .limit(1);
    const reply = data?.[0];
    if (reply?.role !== 'assistant') return null;
    return {
        message_id: reply.id as string,
        undo_token: (reply.patch_applied?.undone ? null : reply.patch_applied?.undo_token ?? null) as string | null,
        response: {
            dialogue_response: reply.content,
            execution_mode: reply.options ? 'PROPOSE_OPTIONS' : 'AUTO_EXECUTE',
            proposed_options: reply.options,
            executed_ledger: null,
        },
    };
}
