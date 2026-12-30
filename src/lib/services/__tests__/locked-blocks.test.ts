import { apiClient } from '@/lib/api-client';
import { PatchService } from '@/lib/services/patch-service';
import { writeWeek } from '@/lib/services/week-writer';
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }));

const DAY = '2026-12-25';
const block = (is_locked: boolean | null) => ({
    id: 'gym', user_id: 'u1', title: 'Gym', date: DAY, start_time: '09:00:00', end_time: '10:00:00',
    block_type: 'flex', goal_id: null, status: 'planned', is_locked,
});
const setup = (is_locked: boolean | null) => fakeSupabase({
    schedule_blocks: [block(is_locked)], commitments: [], goals: [], patch_runs: [],
    profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', bio_data: {} }],
});
const gymIn = (db: any) => db.tables.schedule_blocks.find((b: any) => b.id === 'gym');

/** What the calendar sends when a block is changed by hand. */
const change = async (db: any, updates: object) => {
    const post = jest.spyOn(apiClient, 'post').mockResolvedValue({});
    await apiClient.schedule.updateBlock('gym', updates);
    const { patch, source } = post.mock.calls.at(-1)![1] as any;
    return PatchService.applyPatch('u1', patch, db, source);
};

beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-24T07:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    for (const level of ['log', 'warn', 'error'] as const) jest.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

test.each([[false, true], [null, true], [true, false]])('the lock is saved: from %s to %s', async (was, to) => {
    const db = setup(was);
    expect((await change(db, { is_locked: to })).success).toBe(true);
    expect(gymIn(db)).toMatchObject({ is_locked: to, title: 'Gym', start_time: '09:00:00' });
});

test('and can be undone', async () => {
    const db = setup(false);
    const { undo_token } = await change(db, { is_locked: true });
    await PatchService.undoPatch('u1', undo_token!, db);
    expect(gymIn(db).is_locked).toBe(false);
});

test.each([true, false, null])('another change leaves the lock as it was: %s', async is_locked => {
    const db = setup(is_locked);
    await change(db, { title: 'Gym with Sam' });
    await change(db, { start_time: '11:00', end_time: '12:00' });
    expect(gymIn(db)).toMatchObject({ title: 'Gym with Sam', start_time: '11:00', is_locked });
});

test('planning leaves a locked block alone, and may replace an unlocked one', async () => {
    const plan = async (is_locked: boolean) => {
        const db = setup(!is_locked);
        await change(db, { is_locked });
        await writeWeek({ userId: 'u1', supabase: db, action: 'plan_week', clearRange: { start: DAY, end: DAY }, add: [], snapshot: false });
        return gymIn(db);
    };
    expect(await plan(true)).toBeDefined();
    expect(await plan(false)).toBeUndefined();
});

describe('on a day that is too full already', () => {
    const full = () => {
        const db = setup(false);
        db.tables.goals.push({ id: 'g', user_id: 'u1', title: 'Gym', minutes_per_day: 60, days_per_week: 7 });
        Object.assign(gymIn(db), { goal_id: 'g', block_type: 'goal' });
        db.tables.schedule_blocks.push({ ...block(false), id: 'more', title: 'More gym', start_time: '09:30:00', end_time: '10:30:00', goal_id: 'g', block_type: 'goal' });
        return db;
    };

    test('a block can still be locked and renamed', async () => {
        const db = full();
        expect((await change(db, { is_locked: true })).errors).toEqual([]);
        expect((await change(db, { title: 'Legs' })).errors).toEqual([]);
        expect(gymIn(db)).toMatchObject({ is_locked: true, title: 'Legs', start_time: '09:00:00' });
    });

    test('but not made longer, or put over another', async () => {
        const db = full();
        expect((await change(db, { end_time: '10:15' })).success).toBe(false);
        db.tables.goals = [];
        expect((await change(db, { start_time: '09:15' })).errors[0]).toMatch(/^Overlap/);
        expect(gymIn(db)).toMatchObject({ start_time: '09:00:00', end_time: '10:00:00' });
    });
});
