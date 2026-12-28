/** Donna now acts without asking, so whatever she changes has to be undoable. */
import { fakeSupabase } from '@/test-utils/fake-supabase';
import { PatchService } from '@/lib/services/patch-service';
import { applyCoachPatch, normalizePatchForService } from '../apply-patch';

beforeEach(() => { for (const l of ['log', 'warn'] as const) jest.spyOn(console, l).mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); });

const setup = () => fakeSupabase({
    profiles: [{ id: 'u1' }], schedule_blocks: [],
    profile_preferences: [{ user_id: 'u1', wake_time: '07:00', sleep_start: '23:00' }],
    commitments: [{ id: 'c1', user_id: 'u1', title: 'College', start_time: '09:00', end_time: '15:00', days_of_week: [1, 3], is_active: true, travel_time_before: 30 }],
    todos: [{ id: 't1', user_id: 'u1', title: 'Milk', is_completed: false, priority: 'high', due_date: null }],
    memory_facts: [{ user_id: 'u1', key: 'commute', value: 30, kind: 'fact' }],
});
const facts = (db: any) => db.tables.memory_facts.map(({ key, value, kind }: any) => ({ key, value, kind }));

it.each<[string, any]>([
    ['a setting', { type: 'update_settings', data: { wake_time: '06:00' } }],
    ['a removed commitment', { type: 'delete_anchor', anchor_id: 'c1' }],
    ['a new commitment', { type: 'create_anchor', data: { title: 'Work', start_time: '09:00', end_time: '17:00', days_of_week: [2] } }],
    ['a finished task', { type: 'update_todo', todo_id: 't1', changes: { is_completed: true } }],
    ['a removed task', { type: 'delete_todo', todo_id: 't1' }],
    ['a new memory', { type: 'update_memory', key: 'gym', value: 'evenings', kind: 'preference' }],
    ['a changed memory', { type: 'update_memory', key: 'commute', value: 45, kind: 'fact' }],
])('undoes %s', async (_name, op) => {
    const db = setup();
    const state = () => structuredClone([db.tables.profile_preferences, db.tables.commitments, db.tables.todos, facts(db)]);
    const before = state();
    const result = await applyCoachPatch('u1', { operations: [op] }, db);
    expect(state()).not.toEqual(before);
    expect((await PatchService.undoPatch('u1', (result as any).undoToken, db, { keepNewer: true })).success).toBe(true);
    expect(state()).toEqual(before);
});

// Asked for replans run without a second question, so the day needs a snapshot to go back to
it('takes a snapshot before replanning a day, whatever date the model gave', () => {
    expect(normalizePatchForService({ operations: [{ type: 'replan_day', date: '2026-12-30' }] }).snapshot_requested).toBe(true);
    const dates = (PatchService as any).snapshotDates([{ op: 'replan_day', date: '2026-12-30' }], new Date('2026-12-24T10:00:00Z'));
    expect(dates).toContain('2026-12-24');
});
