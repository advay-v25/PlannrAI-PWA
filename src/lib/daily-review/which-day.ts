import type { SupabaseClient } from '@supabase/supabase-js';
import { shiftDate } from '@/lib/chain/chain-service';
import { getCoachDay } from '@/lib/coach/day-conversation';

/** How many days back can still be looked at. */
export const DAYS_BACK = 30;

export interface ReviewDays {
    /** The user's current day. Until 06:00 that is still the day before, unless they have ended it. */
    today: string;
    /** The day whose review is due: the only one with something to choose. */
    yesterday: string;
    oldest: string;
}

/** Which days can be reviewed now. The server decides, never the browser's clock. */
export async function reviewDays(supabase: SupabaseClient, userId: string, now = new Date()): Promise<ReviewDays> {
    const { day } = await getCoachDay(supabase, userId, null, now);
    return { today: day, yesterday: shiftDate(day, -1), oldest: shiftDate(day, -DAYS_BACK) };
}

export const canBeReviewed = (date: string, days: ReviewDays) => date >= days.oldest && date <= days.yesterday;

/** The day an address asks for, or yesterday when that one cannot be opened. */
export function dayToShow(asked: string | null | undefined, days: ReviewDays): string {
    const isDate = !!asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && shiftDate(asked, 0) === asked;
    return isDate && canBeReviewed(asked, days) ? asked : days.yesterday;
}
