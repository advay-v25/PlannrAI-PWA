import { resolveDaySettings } from '@/lib/calendar/day-settings';
import { DEFAULT_PREFERENCES, type ProfilePreferences } from '@/lib/types/settings';

/** These have an answer of their own for "nothing chosen". */
const LEFT_OUT = ['two_meals_selection', 'preferred_windows'] as const;

/**
 * The settings as they are shown: exactly what the planner uses, also where nothing is
 * saved. Only for showing: never save the result.
 */
export function shownPreferences(saved: ProfilePreferences, profile: any): ProfilePreferences {
    const planner = resolveDaySettings(profile, saved);
    const shown: Record<string, unknown> = { ...DEFAULT_PREFERENCES };
    for (const key of LEFT_OUT) delete shown[key];
    for (const [key, value] of Object.entries(saved)) {
        if (value !== null && value !== undefined && value !== '') shown[key] = value;
    }
    return {
        ...shown,
        sleep_start: planner.sleep_start,
        wake_time: planner.sleep_end,
        wind_down_min: planner.wind_down_mins,
        morning_routine_min: planner.morning_routine_mins,
        meals_per_day: planner.meals_per_day,
        meal_windows: planner.meal_windows,
        buffer_min: planner.default_buffer_duration,
        weekend_intensity: planner.weekend_intensity,
    } as unknown as ProfilePreferences;
}

/** The choices for a number, with the one that is set among them even when it is not on the list. */
export function withCurrent(choices: [number, string][], current: number, unit: string): [number, string][] {
    if (choices.some(([n]) => n === current)) return choices;
    return [...choices, [current, `${current} ${unit}`] as [number, string]].sort(([a], [b]) => a - b);
}
