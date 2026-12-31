/** Prompt 91 §9: at 00:30 and 23:30 the day is the user's, wherever the server's clock is. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

let supabase: any;
jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => ({ ok: true, data }),
    apiError: (error: any, status = 400) => ({ ok: false, error, status }),
}));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));

import { GET as homeState } from '../home/state/route';
import { GET as homeSummary } from '../home/summary/route';
import { GET as reviewSummary } from '../weekly-review/summary/route';
import { todayFor } from '@/lib/chain/week-stats';

const get = (handler: any, search = '') => {
    const url = new URL(`http://app.test/api${search}`);
    return handler({ userId: 'u1', supabase, request: { url: url.href, nextUrl: url } });
};
const goalBlock = (date: string) => ({ id: date, user_id: 'u1', date, status: 'done', meta: {}, start_time: '09:00', end_time: '10:00', block_type: 'goal' });

/** Sunday the 27th there. In UTC: Saturday, Sunday, Sunday and Monday. */
const SUNDAYS = [
    { zone: 'Asia/Kolkata', clock: '00:30', now: '2026-12-26T19:00:00Z' },
    { zone: 'Asia/Kolkata', clock: '23:30', now: '2026-12-27T18:00:00Z' },
    { zone: 'America/Los_Angeles', clock: '00:30', now: '2026-12-27T08:30:00Z' },
    { zone: 'America/Los_Angeles', clock: '23:30', now: '2026-12-28T07:30:00Z' },
];

describe.each(SUNDAYS)('$clock in $zone', ({ zone, now }) => {
    beforeEach(() => {
        for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
        jest.useFakeTimers({ now: new Date(now) });
        supabase = fakeSupabase({
            profiles: [{ id: 'u1', timezone: zone }], profile_preferences: [], user_states: [], goals: [], daily_logs: [], schedule_versions: [],
            commitments: [
                { id: 'sunday', user_id: 'u1', title: 'Church', start_time: '23:00', end_time: '23:59', days_of_week: [0], is_active: true },
                { id: 'monday', user_id: 'u1', title: 'College', start_time: '23:00', end_time: '23:59', days_of_week: [1], is_active: true },
            ],
            schedule_blocks: [],
        });
    });
    afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

    it('next week begins tomorrow, on Monday the 28th', async () => {
        supabase.tables.commitments = [];
        const needsPlanning = async () => JSON.stringify((await get(homeState)).data).includes('PLANNING_NEEDED');
        expect(await needsPlanning()).toBe(true);
        // One block there is no plan yet. A plan has the nights as well.
        supabase.tables.schedule_blocks.push(goalBlock('2026-12-28'));
        expect(await needsPlanning()).toBe(true);
        supabase.tables.schedule_blocks.push({ ...goalBlock('2026-12-28'), id: 'night', title: 'Sleep', block_type: 'sleep', goal_id: null });
        expect(await needsPlanning()).toBe(false);
    });

    it('it is the day of the Sunday commitment', async () => {
        const text = JSON.stringify((await get(homeState)).data);
        expect(text).toContain('Church');
        expect(text).not.toContain('College');
    });

    it('the seven days before today are the 20th to the 26th', async () => {
        for (const day of ['2026-12-19', '2026-12-20', '2026-12-26', '2026-12-27']) supabase.tables.schedule_blocks.push(goalBlock(day));
        const { data } = await get(reviewSummary);
        expect(data.range).toEqual({ start: '2026-12-20', end: '2026-12-26' });
        expect(data.blocks.map((b: any) => b.day)).toEqual(['2026-12-20', '2026-12-26']);
    });

    it('today is that Sunday', () => expect(todayFor(zone)).toBe('2026-12-27'));

    it('the summary of a Monday is of the week that begins with it', async () => {
        for (const day of ['2026-12-27', '2026-12-28', '2027-01-03']) supabase.tables.schedule_blocks.push(goalBlock(day));
        const { data } = await get(homeSummary, '?date=2026-12-28');
        expect(data.schedule_blocks.map((b: any) => b.date)).toEqual(['2026-12-28']);
        expect(data.weekly_metrics.planned_items).toBe(2);
    });
});

it('a timezone that does not exist counts as India', () => {
    jest.useFakeTimers({ now: new Date('2026-12-26T19:00:00Z') });
    expect(todayFor('Mars/Olympus')).toBe('2026-12-27');
    jest.useRealTimers();
});
