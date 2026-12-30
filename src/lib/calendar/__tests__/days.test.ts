import { format } from 'date-fns';
import { wakingHours } from '../day-settings';
import { calendarOpensWith, dayInAddress, weekOf } from '../days';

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

describe('what the calendar opens with', () => {
    beforeAll(() => { jest.useFakeTimers({ now: new Date('2026-12-25T14:55:00') }); });
    afterAll(() => { jest.useRealTimers(); });
    const opens = (address?: string) => {
        const { date, view } = calendarOpensWith(address === undefined ? undefined : new URLSearchParams(address));
        return `${format(date, 'yyyy-MM-dd')} ${view}`;
    };
    // The page and its preview in the menu both ask this, so they cannot differ
    it.each([
        [undefined, '2026-12-25 day'],
        ['', '2026-12-25 day'],
        ['action=optimize_day', '2026-12-25 day'],
        ['panel=theme', '2026-12-25 day'],
        ['view=week', '2026-12-25 day'],
        ['date=2026-11-03', '2026-11-03 day'],
        ['date=nonsense', '2026-12-25 day'],
        ['setup=complete', '2026-12-25 week'],
    ])('%s', (address, expected) => expect(opens(address)).toBe(expected));
});

describe('when the user is awake, for the calendar', () => {
    it('is what is saved in Settings, then the profile, then 7 to 11', () => {
        // As /api/profile/me answers. The calendar once read these from the top, and always had 7:00
        expect(wakingHours({ profile: { sleep_end: '08:00:00', sleep_start: '22:00:00' }, preferences: { wake_time: '06:30:00', sleep_start: '21:45' } })).toEqual({ wakeTime: '06:30', windDownTime: '21:45' });
        expect(wakingHours({ profile: { sleep_end: '08:00:00' }, preferences: {} })).toEqual({ wakeTime: '08:00', windDownTime: '23:00' });
        expect(wakingHours({})).toEqual({ wakeTime: '07:00', windDownTime: '23:00' });
    });
});
