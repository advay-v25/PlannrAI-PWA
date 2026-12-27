import { computeWeekStats } from '@/lib/chain/week-stats';
import { shiftDate } from '@/lib/chain/chain-service';
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/scheduling/dry-run', () => ({
    reviewPlanWeek: () => '2026-12-28',
    dryRunWeek: async () => ({ ok: false, unscheduledByGoal: {}, totalUnscheduledMins: 0, capacity: null, ms: 0 }),
}));

const MON = '2026-12-14';
const STATUSES = ['done', 'missed', 'planned', 'partial', 'skipped', 'cancelled', 'in_progress'];
const GOALS = [
    { id: 'gym', title: 'Gym', pillar: 'body', importance: 'high' },
    { id: 'old', title: 'Piano', pillar: 'mind', importance: 'low', is_paused: true },
    { id: 'gone', title: 'Garden', pillar: 'craft', importance: 'low', status: 'archived' },
];
/** Every day a different mix of statuses, goals, lengths and fixed parts. */
const blocks = Array.from({ length: 9 }, (_, day) => Array.from({ length: 6 + day }, (_, i) => {
    const goal = [...GOALS, { id: 'deleted', title: 'Deleted', pillar: 'mind' }, null][(day + i) % 5];
    return {
        id: `${day}-${i}`, user_id: 'u1', date: shiftDate(MON, day - 1), status: STATUSES[(day * 3 + i) % 7],
        start_time: `${String(8 + i).padStart(2, '0')}:00:00`, end_time: i === 5 ? '00:30:00' : `${String(8 + i).padStart(2, '0')}:${10 + day}:00`,
        block_type: i === 4 ? 'meal' : 'goal', goal_id: goal?.id ?? null, pillar: goal?.pillar ?? null, title: goal?.title ?? 'Errand',
    };
})).flat();

const statsOn = async (now: string) => {
    jest.useFakeTimers({ now: new Date(now) });
    const today = now.slice(0, 10);
    const supabase = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', bio_data: {}, sleep_start: '23:00', sleep_end: '07:00' }],
        goals: GOALS.map(g => ({ user_id: 'u1', minutes_per_day: 60, days_per_week: 5, ...g })), 
        // Days to come are not marked yet
        schedule_blocks: blocks.map(b => (b.date > today ? { ...b, status: 'planned' } : b)),
        daily_logs: [], chain_state: [],
    });
    return computeWeekStats(supabase as never, 'u1', MON, shiftDate(MON, 6));
};
const sum = <T,>(list: T[], of: (item: T) => number) => list.reduce((total, item) => total + of(item), 0);

beforeEach(() => { jest.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it.each([
    ['a week later', '2026-12-24T09:00:00+05:30', 7],
    ['on the Thursday of that week', '2026-12-17T12:00:00+05:30', 4],
    ['that Thursday at 00:30', '2026-12-17T00:30:00+05:30', 4],
])('the days add up to the week, %s', async (_, now, shown) => {
    const { by_day: days, metrics, chain, profile } = await statsOn(now);
    const past = chain.days.filter((d: { is_future: boolean }) => !d.is_future);
    expect(days.map(d => d.date)).toEqual(past.map((d: { date: string }) => d.date));
    expect(days).toHaveLength(shown);
    expect(days.map(d => [d.done, d.total])).toEqual(past.map((d: { complete: number; total: number }) => [d.complete, d.total]));
    expect(sum(days, d => d.total)).toBe(profile.data_points);
    expect(sum(days, d => d.missedMinutes)).toBe(metrics.skippedMinutes);
    expect(sum(days, d => d.doneMinutes)).toBe(metrics.completedMinutes);
    expect(sum(days, d => d.done)).toBeGreaterThan(0);
});

it('links only to days that can be opened', async () => {
    expect((await statsOn('2026-12-17T12:00:00+05:30')).by_day.map(d => d.can_open)).toEqual([true, true, true, false]);
    expect((await statsOn('2027-01-16T12:00:00+05:30')).by_day.map(d => d.can_open)).toEqual([false, false, false, true, true, true, true]);
});

it('has the priority of every goal for showing, and leaves it out of the proposals, which are saved', async () => {
    const { goal_priorities, proposed_goal_changes } = await statsOn('2026-12-24T09:00:00+05:30');
    expect(goal_priorities).toEqual({
        gym: { importance: 'high', pillar: 'body' }, old: { importance: 'low', pillar: 'mind' }, gone: { importance: 'low', pillar: 'craft' },
    });
    expect(proposed_goal_changes.length).toBeGreaterThan(0);
    for (const change of proposed_goal_changes) expect(Object.keys(change)).not.toEqual(expect.arrayContaining(['importance']));
});
