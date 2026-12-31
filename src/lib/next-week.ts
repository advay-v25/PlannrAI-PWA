import type { SupabaseClient } from '@supabase/supabase-js';
import { shiftDate } from '@/lib/chain/chain-service';

const dayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const isWeekend = (date: string) => [0, 6].includes(dayOf(date));

/**
 * Whether a plan was made for the week after this day. Every way of planning a week writes the nights as well, and nothing
 * else does: a commitment, a new block or one that was moved there is no plan. Null when it could not be read.
 */
export async function isNextWeekPlanned(supabase: SupabaseClient<any>, userId: string, today: string): Promise<boolean | null> {
    const monday = shiftDate(today, (8 - dayOf(today)) % 7 || 7);
    try {
        const { data, error } = await supabase.from('schedule_blocks').select('id').eq('user_id', userId)
            .gte('date', monday).lte('date', shiftDate(monday, 6)).eq('block_type', 'sleep').limit(1);
        if (error || !data) throw new Error(error?.message ?? 'no answer');
        return data.length > 0;
    } catch (e) {
        console.warn('[NextWeek] Could not be read:', e instanceof Error ? e.message : e);
        return null;
    }
}
