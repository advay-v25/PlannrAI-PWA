import type { SupabaseClient } from '@supabase/supabase-js';
import { isComplete, isEligible, shiftDate, type BlockLike } from '@/lib/chain/chain-service';
import { durationMinutes } from '@/lib/chain/week-stats';
import { getUserToday } from '@/lib/timezone';
import { mondayOfIso } from '@/lib/weekly-review/window';

/** Minutes done for each goal from Monday to Sunday, as the weekly review counts them. Null when the blocks cannot be read. */
export async function minutesThisWeek(supabase: SupabaseClient, userId: string): Promise<Map<string, number> | null> {
    try {
        const monday = mondayOfIso(await getUserToday(supabase, userId));
        const { data, error } = await supabase
            .from('schedule_blocks')
            .select('goal_id, pillar, status, start_time, end_time')
            .eq('user_id', userId)
            .in('status', ['done', 'partial'])
            .gte('date', monday)
            .lte('date', shiftDate(monday, 6));
        if (error) throw error;

        const minutes = new Map<string, number>();
        for (const block of data as BlockLike[]) {
            if (!isEligible(block) || !isComplete(block)) continue;
            minutes.set(block.goal_id!, (minutes.get(block.goal_id!) ?? 0) + durationMinutes(block));
        }
        return minutes;
    } catch (error) {
        console.error(`[Goals] Could not read what was done this week: ${(error as Error).message}`);
        return null;
    }
}
