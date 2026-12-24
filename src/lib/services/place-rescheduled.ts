import type { SupabaseClient } from '@supabase/supabase-js';
import { markAfterMove } from '@/lib/calendar/moved-block';
import { NO_ROOM } from '@/lib/calendar/rescheduled';
import { loadCalendarDays } from '@/lib/coach/free-time';
import { mostImportantFirst, planMoves, type MissedBlock } from '@/lib/coach/reschedule-missed';
import { addDaysIso, type WeekWriteResult } from './week-writer';

/**
 * Finds the rescheduled blocks a place around the plan that was just written, in the
 * days it covers. If that goes wrong they stay where they are: better an overlap the
 * user can see than a block that is gone.
 */
export async function placeRescheduled(
    supabase: SupabaseClient, userId: string, aside: MissedBlock[], range: { start: string; end: string },
    now: { date: string; time: string }, result: WeekWriteResult
): Promise<void> {
    try {
        const days: string[] = [];
        for (let day = range.start > now.date ? range.start : now.date; day <= range.end; day = addDaysIso(day, 1)) days.push(day);
        if (days.length === 0) return;

        const [goals, calendar] = await Promise.all([
            supabase.from('goals').select('id, pillar, importance, priority').eq('user_id', userId),
            loadCalendarDays(supabase, userId, days),
        ]);
        if (goals.error) throw new Error(`Could not read the goals: ${goals.error.message}`);
        const { moves, left } = planMoves(
            mostImportantFirst(aside, goals.data || []), calendar, goals.data || [], now, days, { keepPlace: true });

        for (const { block, date, start, end } of moves) {
            const stays = date === block.date && start === block.start_time.slice(0, 5) && end === block.end_time.slice(0, 5);
            const changes = stays
                // Its time is still to come, so it cannot have been missed there
                ? (block.status === 'missed' ? { status: 'planned', actual_start_time: null, actual_end_time: null } : null)
                : { ...markAfterMove(block, { date, start_time: start, end_time: end }, now), date, start_time: start, end_time: end };
            if (!changes) continue;
            const { error } = await supabase.from('schedule_blocks').update(changes).eq('id', block.id).eq('user_id', userId);
            if (error) console.error(`[WeekWriter] "${block.title}" stays where it is: ${error.message}`);
            else result.updated++;
        }

        if (left.length > 0) {
            const { error } = await supabase.from('schedule_blocks').delete().eq('user_id', userId).in('id', left.map(b => b.id));
            if (error) throw new Error(`Could not remove what no longer fits: ${error.message}`);
            result.removed += left.length;
            for (const b of left) {
                result.skipped.push({ title: b.title || b.context || 'a block', date: b.date, start_time: b.start_time, reason: NO_ROOM });
            }
        }
    } catch (e) {
        console.error(`[WeekWriter] Rescheduled blocks stay where they are: ${e instanceof Error ? e.message : e}`);
    }
}
