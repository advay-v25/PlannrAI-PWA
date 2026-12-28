import { fakeSupabase } from '@/test-utils/fake-supabase';
import { columnsByTable } from '@/test-utils/schema';

let supabase: any;
jest.mock('uuid', () => ({ v4: () => 'uuid' }));
jest.mock('@/lib/security/api-protection', () => ({ ...jest.requireActual('@/lib/api/envelope'), secureApiRoute: (h: any) => h }));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));

import { GET } from '../goals/route';
import { computeMetrics } from '@/lib/chain/week-stats';
import { weekPercent } from '@/lib/goals/week-percent';

/** Prompt 84: the bar on a goal is about this week, Monday 21 to Sunday 27 December. */

const block = (date: string, start: string, end: string, extra: any = {}) => ({
    user_id: 'u1', goal_id: 'read', pillar: 'mind', status: 'done', block_type: 'goal', date, start_time: `${start}:00`, end_time: `${end}:00`, ...extra,
});
const BLOCKS = [
    block('2026-12-21', '09:00', '10:00'),
    block('2026-12-23', '09:00', '09:30', { status: 'partial' }),
    block('2026-12-27', '23:30', '00:30'),
    block('2026-12-24', '09:00', '10:00', { status: 'planned' }),
    block('2026-12-24', '11:00', '12:00', { status: 'missed' }),
    block('2026-12-24', '13:00', '14:00', { status: 'skipped' }),
    block('2026-12-24', '15:00', '16:00', { goal_id: 'gym', pillar: 'body' }),
    block('2026-12-24', '17:00', '18:00', { user_id: 'u2' }),
    block('2026-12-24', '18:00', '19:00', { goal_id: null, pillar: null, block_type: 'meal' }),
    block('2026-12-24', '19:00', '20:00', { pillar: null }),
    block('2026-12-20', '09:00', '14:00'),
    block('2026-12-28', '09:00', '11:00'),
];
const setup = (now: string, timezone = 'Asia/Kolkata', columns = columnsByTable()) => {
    jest.setSystemTime(new Date(now));
    const goal = (id: string, extra: any = {}) => ({ id, user_id: 'u1', title: id, minutes_per_day: 60, days_per_week: 5, weekly_target_minutes: 300, total_completed_minutes: 9999, sort_order: 0, ...extra });
    supabase = fakeSupabase({
        profiles: [{ id: 'u1', timezone }], profile_preferences: [], commitments: [], schedule_blocks: structuredClone(BLOCKS),
        goals: [goal('read'), goal('gym'), goal('new', { total_completed_minutes: 0 })],
    }, columns);
};
const goals = async () => {
    const res = await (GET as any)({ userId: 'u1', request: { url: 'http://localhost/api/goals' } });
    const { data, goals: plain } = await res.json();
    return (data?.goals ?? plain) as any[];
};
const minutes = async () => Object.fromEntries((await goals()).map(g => [g.id, g.minutes_this_week]));

beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it('counts what is done from Monday to Sunday, for this goal and this user', async () => {
    setup('2026-12-24T12:00:00+05:30');
    expect(await minutes()).toEqual({ read: 150, gym: 60, new: 0 });
    expect((await goals()).map(weekPercent)).toEqual([50, 20, 0]);
});

it('says the same as the weekly review', async () => {
    setup('2026-12-27T23:00:00+05:30');
    const week = BLOCKS.filter(b => b.user_id === 'u1' && b.date >= '2026-12-21' && b.date <= '2026-12-27');
    const { goalStats } = computeMetrics(week, await goals(), '2026-12-27');
    expect(await minutes()).toEqual(Object.fromEntries(Object.entries(goalStats).map(([id, g]) => [id, g.completed])));
});

it.each([
    ['Sunday evening in Honolulu, Monday in UTC', '2026-12-28T06:00:00Z', 'Pacific/Honolulu', 150],
    ['Monday morning in Auckland, Sunday in UTC', '2026-12-27T18:00:00Z', 'Pacific/Auckland', 120],
    ['Monday morning in Honolulu', '2026-12-28T18:00:00Z', 'Pacific/Honolulu', 120],
])('goes by the week of the user: %s', async (_name, now, timezone, read) => {
    setup(now, timezone);
    expect((await minutes()).read).toBe(read);
});

it('still gives the goals when the blocks cannot be read, and no 0%', async () => {
    const columns = columnsByTable();
    columns.schedule_blocks = ['id'];
    setup('2026-12-24T12:00:00+05:30', 'Asia/Kolkata', columns);
    const all = await goals();
    expect(all).toHaveLength(3);
    for (const goal of all) {
        expect(goal).not.toHaveProperty('minutes_this_week');
        expect(weekPercent(goal)).toBeNull();
    }
});

it('saves nothing', async () => {
    setup('2026-12-24T12:00:00+05:30');
    const before = structuredClone(supabase.tables);
    await goals();
    expect(supabase.tables).toEqual(before);
});
