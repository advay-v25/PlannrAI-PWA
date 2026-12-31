import { fakeSupabase } from '@/test-utils/fake-supabase';
import { writeWeek } from '../week-writer';

beforeEach(() => { jest.useFakeTimers({ now: new Date('2026-08-31T06:00:00+05:30') }); for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {}); });
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

const goal = (title: string, start_time: string, end_time: string) =>
    ({ date: '2026-09-02', title, start_time, end_time, block_type: 'goal', goal_id: title });

it('D2: a block inside the travel to a commitment is skipped, one outside is written', async () => {
    const supabase = fakeSupabase({
        profiles: [{ id: 'u1', sleep_start: '23:00', sleep_end: '07:00' }],
        commitments: [{
            id: 'c1', user_id: 'u1', is_active: true, title: 'Class', start_time: '10:00', end_time: '12:00',
            days_of_week: [3], travel_time_before: 30, travel_time_after: 30,
        }],
    });
    const result = await writeWeek({
        userId: 'u1', supabase, action: 'plan_week',
        clearRange: { start: '2026-08-31', end: '2026-09-06' }, markCutoffDate: '2026-08-31',
        filterCommitmentOverlaps: true, enforceGoalDailyLimits: false, snapshot: false,
        add: [goal('Reading', '09:00', '09:45'), goal('Gym', '12:30', '13:30')],
    } as any);
    expect(result.skipped.map((s: any) => s.reason)).toEqual([expect.stringContaining('plus travel')]);
    expect(supabase.tables.schedule_blocks.map((b: any) => b.title)).toEqual(['Gym']);
});
