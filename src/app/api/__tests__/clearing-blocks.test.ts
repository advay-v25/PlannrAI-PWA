import { fakeSupabase } from '@/test-utils/fake-supabase';

let supabase: any;
jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => ({ ok: true, data }),
    apiError: (error: any, status = 400) => ({ ok: false, error, status }),
}));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));
jest.mock('@/lib/services/reactive-goal-service', () => ({ ReactiveGoalService: { onGoalUpdated: jest.fn() } }));

import { POST as updateSettings } from '../settings/update/route';
import { PUT as updateGoal, DELETE as deleteGoal } from '../goals/route';

const GOAL = '11111111-1111-4111-8111-111111111111';
const block = (id: string, date: string, status = 'planned', block_type = 'goal') =>
    ({ id, user_id: 'u1', goal_id: GOAL, date, status, block_type });

const remaining = () => supabase.tables.schedule_blocks.map((b: any) => b.id);
const call = (handler: any, body: any) => handler({ userId: 'u1', user: { id: 'u1' }, supabase }, body);

beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    // 01:30 on Wednesday the 16th in India, still Tuesday the 15th in UTC.
    jest.useFakeTimers({ now: new Date('2026-09-15T20:00:00Z') });
    supabase = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', bio_data: {} }],
        goals: [{ id: GOAL, user_id: 'u1', title: 'Gym', status: 'active' }],
        schedule_blocks: [
            block('last-week', '2026-09-09'),
            block('yesterday', '2026-09-15', 'missed'),
            block('today-done', '2026-09-16', 'done'),
            block('today-planned', '2026-09-16'),
            block('today-anchor', '2026-09-16', 'planned', 'anchor'),
            block('next-week', '2026-09-22'),
        ],
    });
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it('Clear Schedule keeps past days, finished work and anchors', async () => {
    expect((await call(updateSettings, { reset_schedule: true })).ok).toBe(true);
    expect(remaining()).toEqual(['last-week', 'yesterday', 'today-done', 'today-anchor']);
});

it.each([['paused'], ['archived']])('a goal set to %s keeps past days and work finished today', async status => {
    expect((await call(updateGoal, { id: GOAL, status })).ok).toBe(true);
    expect(remaining()).toEqual(['last-week', 'yesterday', 'today-done']);
});

it('deleting a goal keeps past days and work finished today', async () => {
    expect((await call(deleteGoal, { id: GOAL })).ok).toBe(true);
    expect(remaining()).toEqual(['last-week', 'yesterday', 'today-done']);
});
