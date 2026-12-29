import { isValid, parseISO } from 'date-fns';

/** The day in an address, 2026-12-25, as that day here. Undefined for anything else. */
export function dayInAddress(text: string | null | undefined): Date | undefined {
    if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return undefined;
    const day = parseISO(text);
    return isValid(day) ? day : undefined;
}
