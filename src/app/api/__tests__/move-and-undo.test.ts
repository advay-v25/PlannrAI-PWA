import { fakeSupabase } from '@/test-utils/fake-supabase';
import { columnsByTable } from '@/test-utils/schema';

let supabase: any;
jest.mock('uuid', () => ({ v4: () => 'uuid' }));
jest.mock('@/lib/security/api-protection', () => ({ ...jest.requireActual('@/lib/api/envelope'), secureApiRoute: (h: any) => h }));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));

import { GET as goals } from '../goals/route';
import { POST as move } from '../calendar/move-block/route';
import { POST as undo } from '../calendar/undo/route';

/** Prompt 91 §10: a block that was moved by hand can be put back, and what is switched off is not counted. */
const ID = '00000000-0000-4000-8000-000000000001', OTHER = '00000000-0000-4000-8000-000000000002';
const call = async (route: any, body: any) => {
    const res = await route({ userId: 'u1', supabase, request: { url: 'http://app.test/api' } }, body);
    const answer = await res.json();
    return { status: res.status, ...(answer.data ?? answer) };
};
const block = (id: string, start: string, end: string, extra: any = {}) => ({
    id, user_id: 'u1', title: id === ID ? 'Gym' : 'Read', date: '2026-12-24', start_time: start, end_time: end, status: 'planned', block_type: 'goal',
    goal_id: null, pillar: null, checklist: null, is_locked: false, meta: null, ...extra,
});
const at = (id = ID) => { const b = supabase.tables.schedule_blocks.find((x: any) => x.id === id); return `${b.date} ${b.start_time}-${b.end_time} ${b.status}`; };
const to = (start: string, end: string, date = '2026-12-25', block_id = ID) => call(move, { block_id, new_start_time: start, new_end_time: end, new_date: date });

beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-24T12:00:00+05:30'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
    supabase = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', bio_data: {} }], profile_preferences: [], commitments: [], patch_runs: [], schedule_versions: [], goals: [],
        schedule_blocks: [block(ID, '09:00', '10:00', { status: 'missed' }), block(OTHER, '16:00', '17:00')],
    }, columnsByTable());
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it('Undo puts it back, with the mark it had', async () => {
    const { undo_token } = await to('15:00', '16:00');
    expect(at()).toBe('2026-12-25 15:00-16:00 planned');
    expect((await call(undo, { token: undo_token, keep_newer: true })).status).toBe(200);
    expect(at()).toBe('2026-12-24 09:00-10:00 missed');
});

it('Undo of an earlier move leaves a later one alone, and says why', async () => {
    const first = await to('15:00', '16:00');
    jest.advanceTimersByTime(1000);
    await to('18:00', '19:00');
    const answer = await call(undo, { token: first.undo_token, keep_newer: true });
    expect(answer.status).toBe(409);
    expect(JSON.stringify(answer)).toContain('has moved again since then');
    expect(at()).toBe('2026-12-25 18:00-19:00 planned');
});

it('the load on Goals does not count a commitment that is switched off', async () => {
    const load = async (is_active: boolean) => {
        supabase.tables.commitments = [{ id: 'c', user_id: 'u1', title: 'College', start_time: '09:00', end_time: '17:00', days_of_week: [0, 1, 2, 3, 4, 5, 6], is_active, travel_time_before: 0, travel_time_after: 0 }];
        const { capacity } = await call(goals, undefined);
        return JSON.stringify(capacity);
    };
    const [on, off] = [await load(true), await load(false)];
    supabase.tables.commitments = [];
    const none = JSON.stringify((await call(goals, undefined)).capacity);
    expect(off).toBe(none);
    expect(on).not.toBe(none);
});
