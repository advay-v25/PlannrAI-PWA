import { dayWatch } from '../use-new-day';

describe('a new day', () => {
    it('says nothing on the same day', () => {
        const passed = dayWatch('2026-12-25');
        expect(passed('2026-12-25')).toBeNull();
    });

    it('says once which day is over', () => {
        const passed = dayWatch('2026-12-25');
        expect(passed('2026-12-26')).toBe('2026-12-25');
        expect(passed('2026-12-26')).toBeNull();
        expect(passed('2026-12-29')).toBe('2026-12-26');
    });

    it('goes by the clock of the phone, also on the night the clock changes', () => {
        jest.useFakeTimers({ now: new Date(2027, 2, 13, 23, 59) });
        const passed = dayWatch();
        jest.setSystemTime(new Date(2027, 2, 14, 0, 1));
        expect(passed()).toBe('2027-03-13');
        jest.setSystemTime(new Date(2027, 2, 14, 3, 30));
        expect(passed()).toBeNull();
        jest.useRealTimers();
    });
});
