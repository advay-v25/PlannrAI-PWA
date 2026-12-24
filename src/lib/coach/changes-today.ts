import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppliedRecord } from './messages';
import { hhmm, type ChangeRecord } from './wording';

const at = (t?: { date: string; start: string }) => (t ? `${t.date} ${hhmm(t.start)}` : 'nowhere');

/**
 * What Donna has changed in today's chat and where those blocks are now, so
 * "move it back" and "same for reading" have something to refer to.
 */
export async function getChangesToday(supabase: SupabaseClient, userId: string, conversationId: string): Promise<string[]> {
    const { data, error } = await supabase
        .from('coach_messages')
        .select('patch_applied')
        .eq('conversation_id', conversationId)
        .eq('user_id', userId)
        .eq('mode', 'executed')
        .order('created_at', { ascending: true });
    if (error) {
        console.error('[Coach] Could not read today\'s changes:', error.message);
        return [];
    }
    const changes: ChangeRecord[] = (data || [])
        .map(m => m.patch_applied as AppliedRecord | null)
        .filter((a): a is AppliedRecord => !!a && !a.undone)
        .flatMap(a => a.changes || []);
    const ids = [...new Set(changes.map(c => c.block_id).filter(Boolean))] as string[];
    if (ids.length === 0) return [];

    const { data: blocks } = await supabase
        .from('schedule_blocks').select('id, date, start_time, end_time').eq('user_id', userId).in('id', ids);
    const now = new Map((blocks || []).map((b: any) => [b.id, `${b.date} ${hhmm(b.start_time)}-${hhmm(b.end_time)}`]));
    return changes.map(c =>
        `${c.title}: ${c.kind}${c.from ? ` from ${at(c.from)}` : ''}, now ${now.get(c.block_id!) ?? 'not on the calendar'}`);
}
