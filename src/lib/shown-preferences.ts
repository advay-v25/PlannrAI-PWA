import { DEFAULT_PREFERENCES, type ProfilePreferences } from '@/lib/types/settings';

const { sleep_start, wake_time, wind_down_min, meals_per_day, buffer_min, weekend_intensity, ...others } = DEFAULT_PREFERENCES;
/** These have an answer of their own for "nothing chosen". */
const LEFT_OUT = ['two_meals_selection', 'meal_windows', 'preferred_windows'] as const;

/**
 * The settings as they are shown: where nothing is saved, what the planner uses instead.
 * It looks in the profile first (`resolveDaySettings` and `default_buffer_duration` in
 * `calendar/context-builder.ts`). Only for showing: never save the result.
 */
export function shownPreferences(saved: ProfilePreferences, profile: any): ProfilePreferences {
    const shown: Record<string, unknown> = {
        ...others,
        sleep_start: profile?.sleep_start || sleep_start,
        wake_time: profile?.sleep_end || wake_time,
        wind_down_min: profile?.wind_down_mins || profile?.wind_down_minutes || wind_down_min,
        morning_routine_min: profile?.morning_routine_mins || 0,
        meals_per_day: profile?.meals_per_day || meals_per_day,
        buffer_min: profile?.bio_data?.default_buffer_duration || buffer_min,
        weekend_intensity: profile?.weekend_intensity || weekend_intensity,
    };
    for (const key of LEFT_OUT) delete shown[key];
    for (const [key, value] of Object.entries(saved)) {
        if (value !== null && value !== undefined && value !== '') shown[key] = value;
    }
    return shown as unknown as ProfilePreferences;
}

/** The choices for a number, with the one that is set among them even when it is not on the list. */
export function withCurrent(choices: [number, string][], current: number, unit: string): [number, string][] {
    if (choices.some(([n]) => n === current)) return choices;
    return [...choices, [current, `${current} ${unit}`] as [number, string]].sort(([a], [b]) => a - b);
}
