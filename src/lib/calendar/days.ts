import { addDays, format, isValid, parseISO, startOfWeek } from 'date-fns';

/** The day in an address, 2026-12-25, as that day here. Undefined for anything else. */
export function dayInAddress(text: string | null | undefined): Date | undefined {
    if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return undefined;
    const day = parseISO(text);
    return isValid(day) ? day : undefined;
}

/** Monday and Sunday of the week a day is in, by the calendar here and not in London. */
export function weekOf(day: Date): { start: string; end: string } {
    const monday = startOfWeek(day, { weekStartsOn: 1 });
    return { start: format(monday, 'yyyy-MM-dd'), end: format(addDays(monday, 6), 'yyyy-MM-dd') };
}
