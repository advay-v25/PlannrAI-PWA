import type { SupabaseClient } from '@supabase/supabase-js';
import { updateBioData } from '@/lib/bio-data';

/** The last day whose review was opened while it was due, kept in `profiles.bio_data`. */
export function lastOpened(bioData: unknown): string {
    const date = (bioData as { daily_review_opened?: unknown } | null | undefined)?.daily_review_opened;
    return typeof date === 'string' ? date : '';
}

/** Remembers it, and never goes back to an earlier day. */
export const markOpened = (supabase: SupabaseClient, userId: string, date: string) =>
    updateBioData(supabase, userId, current => (lastOpened(current) >= date ? null : { daily_review_opened: date }));
