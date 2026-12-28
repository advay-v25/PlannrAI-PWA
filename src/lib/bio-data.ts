import type { SupabaseClient } from '@supabase/supabase-js';

interface Current {
    bio_data: Record<string, unknown>;
    body_preferences: Record<string, unknown>;
}

const TRIES = 5;

/**
 * Changes the user's profile from its current values. JSON columns are saved whole, so
 * two things can go wrong: writing after a failed read would wipe them, and of two writes
 * at the same moment the second would undo the first. So nothing is written when the read
 * fails, and the write only counts if the row is still the one that was read. If it is
 * not, it starts again from the new one. The last try writes regardless: losing one of
 * two changes is better than refusing every one.
 *
 * `change` can run more than once. It returns the columns to write, or null for none.
 */
export async function updateProfileRow(
    supabase: SupabaseClient,
    userId: string,
    change: (current: Current) => Record<string, unknown> | null,
): Promise<{ error: string | null }> {
    for (let i = 1; ; i++) {
        const { data, error } = await supabase
            .from('profiles').select('bio_data, body_preferences, updated_at').eq('id', userId).single();
        if (error) {
            console.error('[profile] Read failed, nothing changed:', error.message);
            return { error: error.message };
        }
        const columns = change({
            bio_data: (data?.bio_data as Record<string, unknown>) || {},
            body_preferences: (data?.body_preferences as Record<string, unknown>) || {},
        });
        if (!columns) return { error: null };

        const readAt = data?.updated_at ?? null;
        const isLast = i === TRIES;
        const write = supabase.from('profiles').update({ ...columns, updated_at: new Date().toISOString() }).eq('id', userId);
        const { data: written, error: writeError } = await (
            isLast ? write : readAt === null ? write.is('updated_at', null) : write.eq('updated_at', readAt)
        ).select('id');
        if (writeError) {
            console.error('[profile] Write failed:', writeError.message);
            return { error: writeError.message };
        }
        if (written?.length || isLast) return { error: null };
    }
}

/** Changes some keys of `profiles.bio_data` and keeps the rest. Return null to leave it. */
export const updateBioData = (
    supabase: SupabaseClient,
    userId: string,
    change: (current: Record<string, unknown>) => Record<string, unknown> | null,
) => updateProfileRow(supabase, userId, ({ bio_data }) => {
    const changes = change(bio_data);
    return changes && { bio_data: { ...bio_data, ...changes } };
});

/** The schedule was just worked on, so stop suggesting it needs to be. */
export const clearNeedsRescheduling = (supabase: SupabaseClient, userId: string) =>
    updateBioData(supabase, userId, current => current.needs_rescheduling ? { needs_rescheduling: false } : null);
