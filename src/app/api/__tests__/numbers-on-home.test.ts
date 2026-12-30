import { fakeSupabase } from '@/test-utils/fake-supabase';
import { columnsByTable } from '@/test-utils/schema';

let supabase: any;
jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => ({ ok: true, data }),
    apiError: (error: any, status = 400) => ({ ok: false, error, status }),
    validateRequiredFields: () => ({ valid: true, missing: [] }),
}));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));

import { GET as summary } from '../home/summary/route';
import { GET as state } from '../home/state/route';
import { PUT as changeAnchor } from '../anchors/route';
import { PUT as changeGoal } from '../goals/route';
import { POST as mark } from '../calendar/block-status/route';
import { recomputeChain } from '@/lib/chain/chain-service';

/** Prompt 96: a number on one page has to be the same as on another. */
const uuid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const GOAL = uuid(50), WORK = uuid(60);
let n = 0;
const block = (title: string, start: string, end: string, over = {}) => ({
    id: uuid(++n), user_id: 'u1', title, date: '2026-09-16', start_time: start, end_time: end, status: 'planned', block_type: 'flex', meta: {}, ...over,
});
const goal = (title: string, start: string, end: string, status: string, over = {}) => block(title, start, end, { status, block_type: 'goal', goal_id: GOAL, pillar: 'mind', ...over });
const call = async (handler: any, body?: any) => (await handler({ userId: 'u1', user: { id: 'u1' }, supabase, request: { url: 'http://x/?date=2026-09-16' } }, body)).data;
const put = (...blocks: any[]) => supabase.tables.schedule_blocks.push(...blocks);

beforeEach(() => {
    n = 0;
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
    jest.useFakeTimers({ now: new Date('2026-09-16T16:30:00Z') }); // 22:00, a Wednesday
    supabase = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', created_at: '2026-01-01', bio_data: {} }], profile_preferences: [], user_states: [], habit_stacks: [], task_items: [], milestones: [],
        commitments: [{ id: WORK, user_id: 'u1', title: 'Work', start_time: '09:00', end_time: '17:00', days_of_week: [0, 1, 2, 3, 4, 5, 6], is_active: true }],
        goals: [{ id: GOAL, user_id: 'u1', title: 'Read', status: 'active', is_paused: false, weekly_target_minutes: 120, minutes_per_day: 60, days_per_week: 2 }],
        schedule_blocks: [], chain_state: [], patch_runs: [], daily_logs: [],
    }, columnsByTable());
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it('late is what still waits for an answer, and partly done is done', async () => {
    put(block('Sleep', '00:00', '07:00', { block_type: 'sleep' }), goal('Read', '10:00', '11:00', 'partial'), goal('Read', '12:00', '13:00', 'skipped'), block('Call', '14:00', '14:30'));
    const { metrics, insight, goals } = await call(summary);
    expect(metrics).toMatchObject({ overdue_count: 1, completed_items: 1, completed_min: 60 });
    expect(insight.text).not.toMatch('Heavy');
    expect(goals).toMatchObject([{ title: 'Read', progress: 50 }]);
});

it('goals that have nothing today are still there', async () => {
    expect(await call(summary)).toMatchObject({ goals: [], has_goals: true });
});

it('after the last block nothing is going on, and a cancelled one never is', async () => {
    supabase.tables.commitments = [];
    put(block('Dinner', '20:00', '21:00'), block('Film', '21:30', '23:00', { status: 'cancelled' }));
    expect((await call(state)).active_block).toBeNull();
});

it('a commitment that is moved or taken away changes on the calendar too', async () => {
    const work = () => supabase.tables.schedule_blocks.filter((b: any) => b.commitment_id === WORK);
    put(block('Work', '09:00', '17:00', { commitment_id: WORK, block_type: 'anchor' }), block('Work', '09:00', '17:00', { commitment_id: WORK, block_type: 'anchor', date: '2026-09-15' }));
    await call(changeAnchor, { id: WORK, start_time: '10:00', end_time: '18:00' });
    expect(work().filter((b: any) => b.date === '2026-09-16').map((b: any) => b.start_time)).toEqual(['10:00']);
    expect(await changeAnchor({ userId: 'u1', supabase } as any, { id: WORK, end_time: '08:00' } as any)).toMatchObject({ ok: false, status: 400 });
    await call(changeAnchor, { id: WORK, is_active: false });
    expect(work().map((b: any) => b.date)).toEqual(['2026-09-15']);
});

it('pausing a goal keeps what was answered today', async () => {
    put(goal('Read', '10:00', '11:00', 'partial'), goal('Read', '23:00', '23:30', 'planned'));
    await call(changeGoal, { id: GOAL, is_paused: true });
    expect(supabase.tables.schedule_blocks.map((b: any) => b.status)).toEqual(['partial']);
});

it('partly done counts for the total of a goal, and done after that does not count twice', async () => {
    put(goal('Read', '10:00', '11:00', 'planned'));
    const total = () => supabase.tables.goals[0].total_completed_minutes;
    await call(mark, { block_id: uuid(1), status: 'partial' });
    expect(total()).toBe(60);
    await call(mark, { block_id: uuid(1), status: 'done' });
    expect(total()).toBe(60);
    await call(mark, { block_id: uuid(1), status: 'missed' });
    expect(total()).toBe(0);
});

it('a day that is not over does not end the run, a missed block does', async () => {
    put(goal('Read', '10:00', '11:00', 'done', { date: '2026-09-14' }), goal('Read', '10:00', '11:00', 'done', { date: '2026-09-15' }), goal('Read', '10:00', '11:00', 'planned'));
    expect(await recomputeChain(supabase, 'u1', '2026-09-16')).toMatchObject({ current_streak: 2, state: 'RUNNING' });
    supabase.tables.schedule_blocks[2].status = 'missed';
    expect(await recomputeChain(supabase, 'u1', '2026-09-16')).toMatchObject({ current_streak: 0, state: 'ENDED' });
});
