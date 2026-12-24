import { fakeSupabase } from '@/test-utils/fake-supabase';
import { dayToShow, reviewDays } from '../which-day';

const USER = 'u1';
const daysAt = (iso: string, timezone = 'Asia/Kolkata', logs: Record<string, unknown>[] = []) =>
    reviewDays(fakeSupabase({ profiles: [{ id: USER, timezone, bio_data: {} }], daily_logs: logs }) as never, USER, new Date(iso));

describe('the day whose review is due', () => {
    // 24 Dec 2026 is a Thursday. The offset is the user's own.
    it.each([
        ['23:50 the evening before', '2026-12-23T23:50:00+05:30', 'Asia/Kolkata', '2026-12-22'],
        ['00:30', '2026-12-24T00:30:00+05:30', 'Asia/Kolkata', '2026-12-22'],
        ['05:59', '2026-12-24T05:59:00+05:30', 'Asia/Kolkata', '2026-12-22'],
        ['06:00', '2026-12-24T06:00:00+05:30', 'Asia/Kolkata', '2026-12-23'],
        ['14:00', '2026-12-24T14:00:00+05:30', 'Asia/Kolkata', '2026-12-23'],
        ['05:59 in New York', '2026-12-24T05:59:00-05:00', 'America/New_York', '2026-12-22'],
        ['06:00 in New York', '2026-12-24T06:00:00-05:00', 'America/New_York', '2026-12-23'],
        ['23:50 in New York', '2026-12-24T23:50:00-05:00', 'America/New_York', '2026-12-23'],
        ['05:59 in Auckland', '2026-12-24T05:59:00+13:00', 'Pacific/Auckland', '2026-12-22'],
        ['06:00 in Auckland', '2026-12-24T06:00:00+13:00', 'Pacific/Auckland', '2026-12-23'],
        // Clocks forward on 8 March and back on 1 November in New York, back on 5 April in Auckland
        ['05:59 when the clocks go forward', '2026-03-08T05:59:00-04:00', 'America/New_York', '2026-03-06'],
        ['06:00 when the clocks go forward', '2026-03-08T06:00:00-04:00', 'America/New_York', '2026-03-07'],
        ['the second 01:30 when they go back', '2026-11-01T01:30:00-05:00', 'America/New_York', '2026-10-30'],
        ['06:00 when they go back', '2026-11-01T06:00:00-05:00', 'America/New_York', '2026-10-31'],
        ['06:00 when they go back in Auckland', '2026-04-05T06:00:00+12:00', 'Pacific/Auckland', '2026-04-04'],
    ])('%s', async (_, instant, timezone, yesterday) => {
        expect((await daysAt(instant, timezone)).yesterday).toBe(yesterday);
    });

    it('is there before 06:00 once the user has ended the day', async () => {
        const ended = [{ id: 'l1', user_id: USER, created_at: '2026-12-23T18:45:00.000Z' }]; // 00:15
        expect((await daysAt('2026-12-24T00:30:00+05:30', 'Asia/Kolkata', ended)).yesterday).toBe('2026-12-23');
    });
});

describe('the day an address opens', () => {
    const days = { today: '2026-12-24', yesterday: '2026-12-23', oldest: '2026-11-24' };
    it.each([
        ['nothing', null, '2026-12-23'],
        ['yesterday', '2026-12-23', '2026-12-23'],
        ['an older day', '2026-12-10', '2026-12-10'],
        ['30 days back', '2026-11-24', '2026-11-24'],
        ['31 days back', '2026-11-23', '2026-12-23'],
        ['today', '2026-12-24', '2026-12-23'],
        ['a day to come', '2027-01-01', '2026-12-23'],
        ['no real date', '2026-12-32', '2026-12-23'],
        ['nonsense', 'x', '2026-12-23'],
    ])('%s', (_, asked, shown) => expect(dayToShow(asked, days)).toBe(shown));
});
