import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveDaySettings } from '@/lib/calendar/context-builder';
import { getCommitmentTravel, occupiedRanges } from '@/lib/calendar/travel';
import { bodyLimitOf, type BodyLimit } from '@/lib/calendar/body-limit';
import { minutesOf } from './wording';

/** Blocks that no longer hold their time. */
const RELEASED = new Set(['missed', 'skipped', 'cancelled']);

export interface CalendarDays {
    blocks: any[];
    /** First minute of the day anything may start, after the morning routine. */
    dayStart: number;
    dayEnd: number;
    windDownStart: number;
    wakeTime: string;
    sleepStart: string;
    /** Sport blocks a day may have. One when it does not say. */
    bodyLimit?: BodyLimit;
}

/** The blocks on these dates, with commitments projected onto them, plus the user's own hours. */
export async function loadCalendarDays(supabase: SupabaseClient, userId: string, dates: string[]): Promise<CalendarDays> {
    const [blocks, commitments, profile, prefs] = await Promise.all([
        supabase.from('schedule_blocks').select('*').eq('user_id', userId).in('date', dates),
        supabase.from('commitments').select('*').eq('user_id', userId).eq('is_active', true),
        supabase.from('profiles').select('sleep_start, sleep_end, morning_routine_mins, wind_down_mins, bio_data').eq('id', userId).maybeSingle(),
        supabase.from('profile_preferences').select('wake_time, sleep_start, morning_routine_min, wind_down_min').eq('user_id', userId).maybeSingle(),
    ]);
    if (blocks.error) throw new Error(`Could not read the calendar: ${blocks.error.message}`);
    // With made-up hours a block could end up in the night, or be said to fit nowhere
    const settings = profile.error || prefs.error;
    if (settings) throw new Error(`Could not read the user's hours: ${settings.message}`);
    if (commitments.error) throw new Error(`Could not read commitments: ${commitments.error.message}`);

    const projected = dates.flatMap(date => {
        const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
        return (commitments.data || [])
            .filter((c: any) => (c.days_of_week || []).map(Number).includes(weekday))
            .filter((c: any) => !(blocks.data || []).some((b: any) => b.commitment_id === c.id && b.date === date))
            .map((c: any) => {
                const { before, after } = getCommitmentTravel(c);
                return {
                    id: `virt-cmt-${c.id}-${date}`, date, title: c.title, block_type: 'anchor', status: 'planned',
                    start_time: c.start_time, end_time: c.end_time, commitment_id: c.id,
                    meta: { travel_before: before, travel_after: after },
                };
            });
    });

    return {
        blocks: [...(blocks.data || []), ...projected],
        bodyLimit: bodyLimitOf(profile.data?.bio_data),
        ...dayHours(resolveDaySettings(profile.data || {}, prefs.data || {})),
    };
}

/** The part of the day things can be put in. A bedtime after midnight ends it at midnight. */
export function dayHours(settings: { sleep_start?: string; sleep_end?: string; morning_routine_mins?: number; wind_down_mins?: number }) {
    const wakeTime = settings.sleep_end || '07:00';
    const sleepStart = settings.sleep_start || '23:00';
    const bed = minutesOf(sleepStart);
    const dayBed = bed <= minutesOf(wakeTime) ? bed + 1440 : bed;
    return {
        wakeTime, sleepStart,
        dayStart: minutesOf(wakeTime) + (settings.morning_routine_mins || 0),
        dayEnd: Math.min(dayBed, 1440),
        windDownStart: Math.min(dayBed - (settings.wind_down_mins || 0), 1440),
    };
}

function busyOn(calendar: CalendarDays, date: string, ignore: string[]) {
    const day = calendar.blocks.filter(b => b.date === date && !RELEASED.has(b.status) && !ignore.includes(b.id));
    const ranges = occupiedRanges(day, { wakeTime: calendar.wakeTime, sleepStart: calendar.sleepStart });
    return day.map((block, i) => {
        const { start, end } = ranges[i];
        return { block, start, end: end <= start ? 1440 : end };
    });
}

/** What is already at this time, travel included. */
export function whatIsAt(calendar: CalendarDays, date: string, start: number, end: number, ignore: string[] = []): any | null {
    return busyOn(calendar, date, ignore).find(b => b.start < end && b.end > start)?.block ?? null;
}

/** The free start closest to `around` that day, on a quarter hour, between the morning routine and the wind-down. The later one wins a tie. */
export function nearestFree(
    calendar: CalendarDays, date: string, minutes: number, around: number,
    { ignore = [], notBefore = 0, endBy = 1440, keepOff = [] }: { ignore?: string[]; notBefore?: number; endBy?: number; keepOff?: Array<{ start: number; end: number }> } = {}
): number | null {
    const busy = [...busyOn(calendar, date, ignore), ...keepOff];
    const earliest = Math.ceil(Math.max(calendar.dayStart, notBefore) / 15) * 15;
    let best: number | null = null;
    for (let start = earliest; start + minutes <= Math.min(calendar.windDownStart, endBy); start += 15) {
        if (busy.some(b => b.start < start + minutes && b.end > start)) continue;
        if (best === null || Math.abs(start - around) <= Math.abs(best - around)) best = start;
    }
    return best;
}
