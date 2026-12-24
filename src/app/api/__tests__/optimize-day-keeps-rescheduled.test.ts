import { fakeSupabase } from '@/test-utils/fake-supabase';

let supabase: any;
const answer = jest.fn();
jest.mock('uuid', () => ({ v4: () => 'uuid' }));
jest.mock('@/lib/security/api-protection', () => ({ ...jest.requireActual('@/lib/api/envelope'), secureApiRoute: (h: any) => h }));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));
jest.mock('@/lib/ai/groq-client', () => ({ groqChat: (...args: any[]) => answer(...args) }));
jest.mock('@/lib/intelligence/context-engine', () => ({
    ContextEngine: { build: async () => ({ goals: [], weeklyGoalCounts: {}, energyCapacity: 100, computedMode: 'balanced', profile: {} }) },
}));

import { POST } from '../ai/optimize-day/route';

const DAY = '2026-12-24';
const block = (id: string, title: string, start_time: string, end_time: string, extra = {}) => ({
    id, user_id: 'u1', title, date: DAY, start_time, end_time, status: 'planned', block_type: 'goal', goal_id: null,
    is_fixed: false, commitment_id: null, meta: null, ...extra,
});

it("Home's re-optimize keeps what was rescheduled, and puts nothing on top", async () => {
    jest.useFakeTimers({ now: new Date(`${DAY}T06:00:00+05:30`), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
    const gym = block('gym', 'Gym', '10:00:00', '11:00:00', { meta: { rescheduled_from: '2026-12-23' } });
    supabase = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata' }], user_states: [], commitments: [], goals: [], patch_runs: [],
        schedule_blocks: [gym, block('old', 'Old', '15:00:00', '16:00:00')],
    });
    // Not something the made-up backend knows
    const from = supabase.from;
    supabase.from = (table: string) => { const q = from(table); q.contains = () => q; return q; };
    answer.mockResolvedValue(JSON.stringify({ optimizedBlocks: [
        { title: 'On top', start_time: '10:30', end_time: '11:30', type: 'goal' }, { title: 'New', start_time: '14:00', end_time: '15:00', type: 'goal' },
    ] }));

    const res = await (POST as any)({ userId: 'u1', user: { id: 'u1' } }, { date: DAY, blocks: [], energyLevel: 3 });
    expect(res.status).toBe(200);
    expect(supabase.tables.schedule_blocks.map((b: any) => b.title).sort()).toEqual(['Gym', 'New']);
    expect(supabase.tables.schedule_blocks.find((b: any) => b.id === 'gym')).toEqual(gym);
    expect(answer.mock.calls[0][0].messages[1].content).toContain('Gym: 10:00-11:00');
});
