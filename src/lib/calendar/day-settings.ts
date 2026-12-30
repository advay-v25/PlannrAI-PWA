/**
 * What a day is built from. The one place that says which value counts:
 * what is saved in Settings (`profile_preferences`), then the profile from the
 * first setup, then the default. No server code in here, so Settings can show
 * exactly what the planner uses.
 */
export const MEALS = ['breakfast', 'lunch', 'dinner'] as const;
export type Meal = typeof MEALS[number];
export type MealWindow = { start: string; end: string };
export type MealWindows = Record<Meal, MealWindow>;

/** How long the planner makes each one. */
export const MEAL_DURATIONS: Record<Meal, number> = { breakfast: 30, lunch: 45, dinner: 45 };
const PAIRS = ['breakfast_lunch', 'lunch_dinner', 'breakfast_dinner'];

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clock = (minutes: number) => {
    const m = ((minutes % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** "8:00" and "08:00:00" as "08:00". Null for what is not a time. */
function readTime(value: unknown): string | null {
    const match = typeof value === 'string' && value.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/);
    return match ? `${match[1].padStart(2, '0')}:${match[2]}` : null;
}

/** The meals that have a time in `saved`, as `{"breakfast": "08:00"}` or `{"breakfast": {"start": …, "end": …}}`. */
export function readMealWindows(saved: any): Partial<MealWindows> {
    const read: Partial<MealWindows> = {};
    for (const meal of MEALS) {
        const value = saved?.[meal];
        const start = readTime(typeof value === 'string' ? value : value?.start);
        if (start) read[meal] = { start, end: readTime(value?.end) ?? clock(minutesOf(start) + MEAL_DURATIONS[meal]) };
    }
    return read;
}

/** Without any saved time, the meals follow waking up. */
function deriveMealWindows(mealTiming: string | undefined, wakeTime: string): MealWindows {
    const offsets: Record<string, number[]> = { early: [30, 240, 540], normal: [60, 300, 660], late: [120, 360, 720] };
    const wake = minutesOf(readTime(wakeTime) ?? '07:00');
    const [breakfast, lunch, dinner] = (offsets[mealTiming ?? ''] ?? offsets.normal)
        .map(offset => ({ start: clock(wake + offset), end: clock(wake + offset + 90) }));
    return { breakfast, lunch, dinner };
}

/** Which meals a day has. With two of them and nothing chosen: breakfast and dinner. */
export function mealsOf(settings: { meals_per_day?: number | null; two_meals_selection?: string | null }): Meal[] {
    const count = Math.max(0, Math.min(3, Math.round(settings.meals_per_day ?? 3)));
    if (count !== 2) return MEALS.slice(0, count);
    const pair = PAIRS.includes(settings.two_meals_selection ?? '') ? settings.two_meals_selection! : 'breakfast_dinner';
    return MEALS.filter(meal => pair.includes(meal));
}

/** When the user is awake, from what `/api/profile/me` answers. `windDownTime` is when they go to sleep. */
export function wakingHours({ profile, preferences }: { profile?: any; preferences?: any }) {
    const { sleep_end, sleep_start } = resolveDaySettings(profile, preferences);
    return { wakeTime: sleep_end.slice(0, 5), windDownTime: sleep_start.slice(0, 5) };
}

export function resolveDaySettings(profileRaw: any, prefsRaw: any) {
    const profile = profileRaw || {};
    const prefs = prefsRaw || {};
    const sleep_end: string = prefs.wake_time || profile.sleep_end || '07:00';
    return {
        sleep_start: (prefs.sleep_start || profile.sleep_start || '23:00') as string,
        sleep_end,
        // 0 is a choice too ("None"), so only what is missing goes on to the next place
        wind_down_mins: (prefs.wind_down_min ?? profile.wind_down_mins ?? profile.wind_down_minutes ?? 30) as number,
        morning_routine_mins: (prefs.morning_routine_min ?? profile.morning_routine_mins ?? 0) as number,
        meals_per_day: (prefs.meals_per_day ?? profile.meals_per_day ?? 3) as number,
        two_meals_selection: (prefs.two_meals_selection ?? null) as string | null,
        meal_windows: {
            ...deriveMealWindows(profile.bio_data?.meal_timing, sleep_end),
            ...readMealWindows(profile.meal_windows),
            ...readMealWindows(prefs.meal_windows),
        } as MealWindows,
        default_buffer_duration: (prefs.buffer_min || profile.bio_data?.default_buffer_duration || 10) as number,
        weekend_intensity: (prefs.weekend_intensity || profile.weekend_intensity || 'light') as string,
    };
}

/**
 * The meals of a day at their times. Breakfast waits for the morning routine, and
 * dinner is over before winding down. Lengths are the planner's, not the window's.
 */
export function plannedMeals(
    settings: { meals_per_day?: number | null; two_meals_selection?: string | null; meal_windows?: any },
    { dayStart, windDown }: { dayStart: number; windDown: number },
): Array<{ meal: Meal; title: string; start: string; end: string }> {
    const windows = readMealWindows(settings.meal_windows);
    const fallback = { breakfast: dayStart, lunch: 750, dinner: 1170 };
    return mealsOf(settings).map(meal => {
        const minutes = MEAL_DURATIONS[meal];
        let start = windows[meal] ? minutesOf(windows[meal].start) : fallback[meal];
        if (meal === 'breakfast') start = Math.max(start, dayStart);
        // Never past midnight
        let end = Math.min(start + minutes, 1439);
        if (meal === 'dinner' && windDown > 720 && end > windDown) {
            if (windDown - start < 30) start = windDown - minutes;
            end = windDown;
        }
        return { meal, title: meal[0].toUpperCase() + meal.slice(1), start: clock(start), end: clock(end) };
    });
}
