import { format } from 'date-fns';
import { dayInAddress, weekOf } from '../days';

describe('a day in the address (Prompt 91 §6)', () => {
    it('is that day here, not in London', () => {
        expect(format(dayInAddress('2026-12-03')!, 'yyyy-MM-dd HH:mm')).toBe('2026-12-03 00:00');
    });

    it.each([null, undefined, '', 'today', '2026-13-01', '2026-02-30', '2026-12-03T10:00', '2026-1-2'])('%s is no day', text => {
        expect(dayInAddress(text)).toBeUndefined();
    });
});

describe('the week of a day (Prompt 91 §9)', () => {
    it.each([[0, 30], [12, 0], [23, 30]])('has the same Monday and Sunday at %s:%s', (hour, minute) => {
        for (const day of [28, 29, 30]) expect(weekOf(new Date(2026, 11, day, hour, minute))).toEqual({ start: '2026-12-28', end: '2027-01-03' });
        expect(weekOf(new Date(2026, 11, 27, hour, minute))).toEqual({ start: '2026-12-21', end: '2026-12-27' });
    });
});
