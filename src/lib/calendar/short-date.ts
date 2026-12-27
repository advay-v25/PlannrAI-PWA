import { addDays, format, isSameMonth, startOfWeek } from 'date-fns';

/** "27 Dec", or for a week "21 to 27 Dec" and "28 Dec to 3 Jan". */
export function shortDate(date: Date, view: 'day' | 'week'): string {
    if (view === 'day') return format(date, 'd MMM');
    const from = startOfWeek(date, { weekStartsOn: 1 });
    const to = addDays(from, 6);
    return `${format(from, isSameMonth(from, to) ? 'd' : 'd MMM')} to ${format(to, 'd MMM')}`;
}
