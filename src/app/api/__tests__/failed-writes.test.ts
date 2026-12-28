/** The database returns errors instead of throwing them. Nobody may be told it worked when it did not. */
import { fakeSupabase } from '@/test-utils/fake-supabase';
import { PatchService } from '@/lib/services/patch-service';
import { orLog } from '@/lib/or-log';

let supabase: any;
jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => async (...args: any[]) => {
        try { return await handler(...args); } catch (e: any) { return { ok: false, error: e.message, status: 500 }; }
    },
    apiSuccess: (data: any) => ({ ok: true, data }),
    apiError: (error: any, status = 400) => ({ ok: false, error, status }),
}));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));
jest.mock('@/lib/ai/unified-client', () => ({ callAI: async () => ({ success: true, data: { checklist: [{ text: 'Warm up' }] } }) }));

import { POST as blockStatus } from '../calendar/block-status/route';
import { POST as checklist } from '../calendar/generate-checklist/route';
import { POST as onboard } from '../onboarding/complete/route';
import { POST as todos } from '../todos/route';

const ID = '11111111-1111-4111-8111-111111111111';
const BLOCK = '22222222-2222-4222-8222-222222222222';
let broken: string[] = [];
const call = (handler: any, body: any) => handler({ userId: 'u1', user: { id: 'u1' }, supabase }, body);

beforeEach(() => {
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
    broken = [];
    const db = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', bio_data: { coach_name: 'Max' } }], profile_preferences: [],
        commitments: [], goals: [{ id: 'theirs', user_id: 'u2', title: 'Theirs', total_completed_minutes: 0 }], patch_runs: [],
        todos: [{ id: ID, user_id: 'u1', title: 'Milk', is_completed: false, assigned_block_id: BLOCK }],
        schedule_blocks: [{ id: BLOCK, user_id: 'u1', title: 'Shop', date: '2026-09-16', start_time: '09:00', end_time: '10:00', status: 'planned', block_type: 'flex', goal_id: 'theirs' }],
    });
    /** `broken` holds "table.kind" */
    supabase = { tables: db.tables, from: (table: string) => {
        const query = db.from(table);
        for (const kind of ['insert', 'update', 'upsert']) {
            if (!broken.includes(`${table}.${kind}`)) continue;
            const real = query[kind];
            query[kind] = (value: any) => Object.assign(real(value), {
                then: (ok: any) => Promise.resolve({ data: null, error: { message: 'down' } }).then(ok),
            });
        }
        return query;
    } };
});
afterEach(() => jest.restoreAllMocks());

describe('onboarding', () => {
    const answers = {
        full_name: 'Sam', timezone: 'Asia/Kolkata', sleep_start: '23:00', sleep_end: '07:00',
        commitments: [{ title: 'Work', start_time: '09:00', end_time: '17:00', days_of_week: [1, 2, 3, 4, 5] }],
        goals: [{ title: 'Read', pillar: 'mind', target_minutes_per_day: 30 }],
    };
    const mine = (table: string) => supabase.tables[table].filter((r: any) => r.user_id === 'u1');
    it.each(['profile_preferences.upsert', 'commitments.insert', 'goals.insert', 'profiles.update'])(
        'is not complete when %s fails, and trying again adds nothing twice', async write => {
            broken = [write];
            expect(await call(onboard, answers)).toMatchObject({ ok: false, status: 500 });
            expect(supabase.tables.profiles[0].onboarding_complete).toBeFalsy();
            expect([...mine('commitments'), ...mine('goals')]).toEqual([]);

            broken = [];
            expect((await call(onboard, answers)).ok).toBe(true);
            expect(supabase.tables.profiles[0]).toMatchObject({ onboarding_complete: true, bio_data: { coach_name: 'Max' } });
            expect([mine('commitments').length, mine('goals').length]).toEqual([1, 1]);
            expect(supabase.tables.schedule_blocks.filter((b: any) => b.block_type === 'anchor').length).toBeGreaterThan(10);
        });
});

describe('to-dos', () => {
    it('says so when the new order is not saved', async () => {
        const body = { action: 'reorder_todos', updates: [{ id: ID, order_index: 3 }] };
        broken = ['todos.update'];
        expect((await call(todos, body)).ok).toBe(false);
        broken = [];
        expect((await call(todos, body)).ok).toBe(true);
    });
    it('does not claim the calendar was updated when it was not', async () => {
        broken = ['schedule_blocks.update'];
        expect((await call(todos, { action: 'toggle_todo', todoId: ID, isCompleted: true })).data).toMatchObject({ is_completed: true, calendar_synced: false });
    });
});

it('a checklist that was not saved is an error', async () => {
    const body = { block_id: BLOCK, title: 'Shop', block_type: 'flex', duration_minutes: 60 };
    broken = ['schedule_blocks.update'];
    expect((await call(checklist, body)).ok).toBe(false);
    broken = [];
    expect((await call(checklist, body)).ok).toBe(true);
    expect(supabase.tables.schedule_blocks[0].checklist).toHaveLength(1);
});

it("marking a block done never adds minutes to someone else's goal", async () => {
    expect((await call(blockStatus, { block_id: BLOCK, status: 'done' })).ok).toBe(true);
    expect(supabase.tables.goals[0].total_completed_minutes).toBe(0);
});

it.each<[string, any]>([
    ['a block that does not exist', { op: 'delete_event', event_id: 'nope' }],
    ['a move of one that does not exist', { op: 'move_event', event_id: 'nope', to_start: '09:00', to_end: '10:00' }],
    ['a delete that gives a date', { op: 'delete_event', event_id: 'nope', date: '2026-09-16' }],
    ['a new block without a day', { op: 'create_event', payload: { title: 'Walk', start_time: '09:00', end_time: '10:00' } }],
])('a patch with %s is not a success', async (_name, op) => {
    expect(await PatchService.applyPatch('u1', { ops: [op] } as any, supabase, 'coach')).toMatchObject({ success: false, changes: 0 });
    expect(supabase.tables.schedule_blocks).toHaveLength(1);
});

it('bookkeeping logs its failure and carries on', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await orLog(Promise.resolve({ error: { message: 'down' } }), 'the streak')).toBe(false);
    expect(await orLog(Promise.reject(new Error('offline')), 'the streak')).toBe(false);
    expect(log.mock.calls.flat().join(' ')).toMatch(/the streak: down.*the streak: offline/);
    expect(await orLog(Promise.resolve({ error: null }), 'the streak')).toBe(true);
});
