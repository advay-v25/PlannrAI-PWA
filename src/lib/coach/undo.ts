import type { SupabaseClient } from '@supabase/supabase-js';
import { PatchService } from '@/lib/services/patch-service';
import { saveCoachMessage, type AppliedRecord, type SavedMessage } from './messages';
import { describeUndone } from './wording';

export type UndoResult =
    | { ok: true; say: string; reply: SavedMessage | null; messageId: string | null; conversationId?: string; /** The blocks it was about */ about: string[] }
    | { ok: false; say: string; conflict: boolean };

/** Undoes one coach change and marks the message that made it, so its Undo does not come back. */
export async function undoCoachChange(
    supabase: SupabaseClient, userId: string, undoToken: string, today: string,
    /** False when the caller saves Donna's reply itself. */
    saveReply = true
): Promise<UndoResult> {
    const result = await PatchService.undoPatch(userId, undoToken, supabase, { keepNewer: true });
    if (!result.success) {
        return {
            ok: false, conflict: !!result.conflict,
            say: result.conflict || "I couldn't undo that. It may have been undone already.",
        };
    }

    const { data: message } = await supabase
        .from('coach_messages')
        .select('id, conversation_id, patch_applied')
        .eq('user_id', userId)
        .eq('patch_applied->>undo_token', undoToken)
        .limit(1)
        .maybeSingle();
    const applied = message?.patch_applied as AppliedRecord | undefined;
    const say = result.partial
        ? "I could only undo part of that. Have a look at your calendar."
        : describeUndone(applied?.changes || [], today);
    if (!message) return { ok: true, say, reply: null, messageId: null, about: [] };

    const { error } = await supabase
        .from('coach_messages')
        .update({ patch_applied: { ...applied, undone: true } })
        .eq('id', message.id)
        .eq('user_id', userId);
    if (error) console.error('[Coach Undo] Could not mark message as undone:', error.message);

    const reply = saveReply
        ? await saveCoachMessage(supabase, {
            conversation_id: message.conversation_id, user_id: userId, role: 'assistant', content: say, mode: 'acknowledge',
        })
        : null;
    return { ok: true, say, reply, messageId: message.id, conversationId: message.conversation_id, about: (applied?.changes || []).flatMap(c => (c.block_id && c.kind !== 'added' ? [c.block_id] : [])) };
}

/** The undo tokens of today's chat, newest change first, leaving out what was undone already. */
export async function undoableChanges(supabase: SupabaseClient, userId: string, conversationId: string): Promise<AppliedRecord[]> {
    const { data, error } = await supabase
        .from('coach_messages')
        .select('patch_applied')
        .eq('conversation_id', conversationId)
        .eq('user_id', userId)
        .eq('mode', 'executed')
        .order('created_at', { ascending: false });
    if (error) throw new Error(`Could not read today's changes: ${error.message}`);
    return (data || []).map(m => m.patch_applied as AppliedRecord | null)
        .filter((a): a is AppliedRecord => !!a?.undo_token && !a.undone);
}
