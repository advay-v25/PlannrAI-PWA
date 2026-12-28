import type { SupabaseClient } from '@supabase/supabase-js';
import { groupByDate, LOOKBACK_DAYS, shiftDate, streakThrough } from '@/lib/chain/chain-service';
import { DAY_BLOCK_FIELDS, reviewDay, type DayBlock, type DayReview } from './day';

/** Reads one day and reviews it. Throws when something could not be read: that is no day of zeros. */
export async function loadDayReview(supabase: SupabaseClient, userId: string, date: string, today: string): Promise<DayReview> {
    const windowStart = shiftDate(date, -LOOKBACK_DAYS);
    const [blocks, goals, earlier] = await Promise.all([
        supabase.from('schedule_blocks').select(DAY_BLOCK_FIELDS).eq('user_id', userId).eq('date', date),
        supabase.from('goals').select('id, title, pillar, category, importance, priority').eq('user_id', userId),
        // For the streak, which only looks at goal blocks. Newest first: a long history is cut off at its far end.
        supabase.from('schedule_blocks').select('date, status, goal_id, pillar').eq('user_id', userId)
            .not('goal_id', 'is', null).gte('date', windowStart).lte('date', date).order('date', { ascending: false }),
    ]);
    const error = blocks.error || goals.error || earlier.error;
    if (error) throw new Error(`Could not read ${date}: ${error.message}`);

    const streak = streakThrough(groupByDate(earlier.data || []), date, windowStart);
    return reviewDay(date, (blocks.data || []) as DayBlock[], goals.data || [], today, streak);
}
