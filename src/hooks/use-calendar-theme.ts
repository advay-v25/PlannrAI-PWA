'use client';

import { useTheme } from '@/components/theme-provider';
import { createSavedTheme } from '@/hooks/saved-theme';
import { useMounted } from '@/hooks/use-mounted';
import { cleanCalendarTheme, type CalendarTheme } from '@/lib/calendar-themes';

const STORAGE_KEY = 'plannrai-calendar-theme';
const calendar = createSavedTheme<CalendarTheme>({ field: 'calendar_theme', storageKey: STORAGE_KEY, name: 'calendar theme', clean: cleanCalendarTheme });

export const calendarThemeKey = calendar.keyOf;

/** Anyone's. Whose it is takes a moment longer to know. */
function hasOneHere(): boolean {
    try {
        return Object.keys(localStorage).some(key => key.startsWith(`${STORAGE_KEY}:`) && !!JSON.parse(localStorage.getItem(key) || 'null')?.theme);
    } catch {
        return false;
    }
}

/**
 * The look of the calendar. Null is the default. `ready` is false while a theme is saved in
 * this browser and it is not known yet whose it is: the default would flash.
 */
export function useCalendarTheme() {
    const mounted = useMounted();
    const { resolvedTheme: mode } = useTheme();
    const { theme, ready, choose } = calendar.useSaved();
    return { theme, mode, choose, ready: ready || (mounted && !hasOneHere()) };
}
