import type { Goal } from '@/types/database';

/** `minutes_this_week` is calculated when goals are read and never saved. Missing when it could not be. */
export type GoalThisWeek = Goal & { minutes_this_week?: number };

/** How full the bar for the week is, 0 to 100. Null when there is no target or what was done is not known. */
export function weekPercent({ minutes_this_week, weekly_target_minutes }: GoalThisWeek): number | null {
    if (!weekly_target_minutes || minutes_this_week === undefined) return null;
    return Math.min(100, Math.round((minutes_this_week / weekly_target_minutes) * 100));
}
