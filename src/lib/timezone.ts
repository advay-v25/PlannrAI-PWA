/** Only for a profile without a time zone. Everybody else has their own: see `getUserNow`. */
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

/** Resolves a profile's stored timezone, falling back to the app default. */
export function getUserTimezone(profileTimezone?: string | null): string {
    return profileTimezone || DEFAULT_TIMEZONE;
}

/**
 * Today's date for a user, in the timezone on their profile. Anything that
 * deletes "from today onward" must use this: the UTC date is still yesterday in
 * India until 05:30.
 */
export async function getUserToday(supabase: any, userId: string): Promise<string> {
    return (await getUserNow(supabase, userId)).date;
}

/** Date, time and weekday where this user lives. */
export async function getUserNow(supabase: any, userId: string) {
    const { data, error } = await supabase.from('profiles').select('timezone').eq('id', userId).single();
    if (error) console.error(`[Timezone] Could not read timezone, using ${DEFAULT_TIMEZONE}: ${error.message}`);
    const timezone = getUserTimezone(data?.timezone);
    try {
        return { timezone, ...nowInTimezone(timezone) };
    } catch {
        console.error(`[Timezone] There is no timezone "${timezone}", using ${DEFAULT_TIMEZONE}`);
        return { timezone: DEFAULT_TIMEZONE, ...nowInTimezone(DEFAULT_TIMEZONE) };
    }
}

/**
 * Returns "now" as wall-clock date/time components in the given IANA timezone,
 * using native Intl (no date-fns-tz dependency needed).
 *
 * `instant` defaults to the real current time. It exists so callers that must
 * be *testable* against a fixed moment — the weekly-review window in
 * `@/lib/weekly-review/window`, whose every gate turns on which weekday it is
 * locally — can pass one in rather than reaching for a second date system.
 */
export function nowInTimezone(timezone: string = DEFAULT_TIMEZONE, instant?: Date): {
    date: string;      // yyyy-MM-dd
    time: string;       // HH:mm
    dayOfWeek: number;  // 0 (Sun) - 6 (Sat), matches Date#getDay()
} {
    const now = instant ?? new Date();
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        weekday: 'short',
    }).formatToParts(now);

    const map: Record<string, string> = {};
    for (const part of parts) map[part.type] = part.value;

    const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    // hour12: false can format midnight as "24" in some engines — normalize to "00".
    const hour = map.hour === '24' ? '00' : map.hour;

    return {
        date: `${map.year}-${map.month}-${map.day}`,
        time: `${hour}:${map.minute}`,
        dayOfWeek: weekdayMap[map.weekday] ?? now.getDay(),
    };
}
