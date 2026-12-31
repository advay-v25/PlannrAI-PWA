import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveDaySettings } from '@/lib/calendar/day-settings';
import { AROUND_COMMITMENT, shortOf, type Beside } from '@/lib/calendar/buffer';
import { isForGoal } from '@/lib/calendar/locked';
import { resolvedAnchorRanges, toHHMM } from '@/lib/calendar/travel';
import { BIO_MAX_DRIFT_MINS, BODY_WIND_DOWN_GAP_MINS } from '@/lib/calendar/ai/plan-week';
import { importanceRank, type HasImportance } from '@/lib/goals/importance';
import { aroundBody, bodyLimitOf, mayAddBody } from '@/lib/calendar/body-limit';
import type { BlockDraft } from './week-writer';

export interface PlannedGoal extends HasImportance { id: string; title: string; minutes_per_day?: number | null; days_per_week?: number | null; pillar?: string | null }
/** What is read of a block that is on the calendar, or about to be. */
export type OnTheDay = Pick<BlockDraft, 'date' | 'start_time' | 'end_time' | 'title' | 'block_type' | 'goal_id' | 'pillar'>;

/** The planner's own numbers: after a meal, and for a light weekend. */
const AFTER_MEAL_FOR_BODY = 60;
const LIGHT_WEEKEND_ENDS = 16 * 60;

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const endOf = (b: { start_time: string; end_time: string }) => (minutesOf(b.end_time) <= minutesOf(b.start_time) ? 1440 : minutesOf(b.end_time));
const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const isWeekend = (date: string) => [0, 6].includes(weekdayOf(date));
const daysApart = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86400000;

export function isBody(b: Pick<OnTheDay, 'title' | 'block_type' | 'goal_id' | 'pillar'>, goals: PlannedGoal[]): boolean {
    const goal = goals.find(g => isForGoal(b, g));
    return goal ? goal.pillar === 'body' : b.block_type === 'goal' && b.pillar === 'body';
}

/**
 * A goal whose time was taken after the plan was made gets another free place: on the same day,
 * else as near to it as there is one. The rules are the planner's: awake and before winding down,
 * the minutes per day of a goal, the body blocks a day may have, and no weekend the plan leaves free.
 * One that keeps the buffer comes first on all the days, and then one that does not.
 * A meal stays on its day, and near its time.
 * Adds what it finds to `onTheWeek`, and gives back what has a place now.
 */
export async function findOtherPlaces<B extends BlockDraft>(
    supabase: SupabaseClient, userId: string, homeless: B[], onTheWeek: OnTheDay[],
    { goals, days, now, weekends }: { goals: PlannedGoal[]; days: string[]; now: { date: string; time: string }; weekends: boolean }
): Promise<Map<B, B>> {
    const found = new Map<B, B>();
    const [profile, prefs, commitments] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabase.from('profile_preferences').select('*').eq('user_id', userId).maybeSingle(),
        supabase.from('commitments').select('*').eq('user_id', userId).eq('is_active', true),
    ]);
    const failed = profile.error || prefs.error || commitments.error;
    if (failed) {
        console.error(`[WeekWriter] Could not look for another place: ${failed.message}`);
        return found;
    }
    const settings = resolveDaySettings(profile.data, prefs.data);
    const wake = minutesOf(settings.sleep_end);
    const windDown = (minutesOf(settings.sleep_start) - settings.wind_down_mins + 1440) % 1440;
    const evening = windDown > wake ? windDown : 1439;

    const bodyLimit = bodyLimitOf(profile.data?.bio_data);
    const bodyOn = (date: string) => onTheWeek.filter(b => b.date === date && isBody(b, goals))
        .map(b => ({ goal_id: goals.find(g => isForGoal(b, g))?.id, start: minutesOf(b.start_time), end: endOf(b) }));

    const placeOn = (date: string, block: B, goal: PlannedGoal | undefined, roomy: boolean): number | null => {
        const length = endOf(block) - minutesOf(block.start_time);
        const today = onTheWeek.filter(b => b.date === date);
        const planned = goal ? today.filter(b => isForGoal(b, goal)).reduce((sum, b) => sum + endOf(b) - minutesOf(b.start_time), 0) : 0;
        if (goal && planned + length > (goal.minutes_per_day || 60)) return null;
        const body = isBody(block, goals);
        if (body && !mayAddBody(goal?.id, bodyOn(date), bodyLimit)) return null;

        const fixed = (commitments.data || []).filter((c: any) => !c.days_of_week || c.days_of_week.map(Number).includes(weekdayOf(date)));
        const beside: Beside[] = [
            ...resolvedAnchorRanges(fixed, { wakeTime: settings.sleep_end, sleepStart: settings.sleep_start })
                .map(r => ({ start: r.start, end: r.end, type: 'anchor' })),
            ...today.map(b => ({ start: minutesOf(b.start_time), end: endOf(b), type: b.block_type })),
        ];
        const busy = [
            // Travel ends a quarter of an hour before anything else, as when a week is planned
            ...beside.map(b => (b.type === 'anchor' ? { start: b.start - AROUND_COMMITMENT, end: b.end + AROUND_COMMITMENT } : b)),
            ...(body ? today.filter(b => b.block_type === 'meal').map(b => ({ start: minutesOf(b.start_time), end: endOf(b) + AFTER_MEAL_FOR_BODY })) : []),
            ...(body ? aroundBody(bodyOn(date)) : []),
        ];
        const lightDay = isWeekend(date) && settings.weekend_intensity === 'light';
        const until = (lightDay ? Math.min(LIGHT_WEEKEND_ENDS, evening) : evening) - (body ? BODY_WIND_DOWN_GAP_MINS : 0);
        const from = date === now.date ? Math.max(wake, minutesOf(now.time) + 1) : wake;
        const wanted = minutesOf(block.start_time);
        let best: number | null = null, least = roomy ? 1 : Infinity;
        for (let start = Math.ceil(from / 15) * 15; start + length <= until; start += 15) {
            if (!goal && Math.abs(start - wanted) > BIO_MAX_DRIFT_MINS) continue;
            if (busy.some(b => b.start < start + length && b.end > start)) continue;
            const short = shortOf(beside, start, start + length, settings.default_buffer_duration);
            if (short < least || (best !== null && short === least && Math.abs(start - wanted) <= Math.abs(best - wanted))) { best = start; least = short; }
        }
        return best;
    };

    const goalOf = (b: B) => goals.find(g => g.id === b.goal_id);
    // The ones with the fewest places first, as the planner does
    const inOrder = [...homeless].sort((a, b) => Number(b.block_type === 'meal') - Number(a.block_type === 'meal') || Number(isBody(b, goals)) - Number(isBody(a, goals))
        || importanceRank(goalOf(a)) - importanceRank(goalOf(b)) || a.date.localeCompare(b.date));
    for (const block of inOrder) {
        const goal = goalOf(block);
        if (!goal && block.block_type !== 'meal') continue;
        const nearest = days
            .filter(date => (goal || date === block.date) && date >= now.date && (date === block.date || weekends || !isWeekend(date)))
            // Sport shares a day only when no other day is free
            .sort((a, b) => (isBody(block, goals) ? bodyOn(a).length - bodyOn(b).length : 0) || Math.abs(daysApart(a, block.date)) - Math.abs(daysApart(b, block.date)) || b.localeCompare(a));
        for (const [roomy, date] of [true, false].flatMap(roomy => nearest.map(date => [roomy, date] as const))) {
            const start = placeOn(date, block, goal, roomy);
            if (start === null) continue;
            const placed = { ...block, date, start_time: toHHMM(start), end_time: toHHMM(start + endOf(block) - minutesOf(block.start_time)) };
            onTheWeek.push(placed);
            found.set(block, placed);
            break;
        }
    }
    return found;
}
