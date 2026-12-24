import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Changes some keys of `profiles.bio_data` and keeps the rest. The column is
 * saved whole, so writing after a failed read would wipe the AI profile, the
 * coach's name and everything else in it. Nothing is written in that case.
 *
 * `change` gets the current value and returns the new keys, or null to leave it.
 */
export async function updateBioData(
    supabase: SupabaseClient,
    userId: string,
    change: (current: Record<string, any>) => Record<string, any> | null,
): Promise<{ error: string | null }> {
    const { data, error } = await supabase.from('profiles').select('bio_data').eq('id', userId).single();
    if (error) {
        console.error('[bio_data] Read failed, nothing changed:', error.message);
        return { error: error.message };
    }
    const current = (data?.bio_data as Record<string, any>) || {};
    const changes = change(current);
    if (!changes) return { error: null };
    const { error: writeError } = await supabase.from('profiles').update({ bio_data: { ...current, ...changes } }).eq('id', userId);
    if (writeError) console.error('[bio_data] Write failed:', writeError.message);
    return { error: writeError?.message ?? null };
}

/** The schedule was just worked on, so stop suggesting it needs to be. */
export const clearNeedsRescheduling = (supabase: SupabaseClient, userId: string) =>
    updateBioData(supabase, userId, current => current.needs_rescheduling ? { needs_rescheduling: false } : null);
