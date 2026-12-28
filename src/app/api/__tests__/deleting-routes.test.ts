/**
 * Every route that deletes or replaces blocks: only the signed-in user's rows, only the
 * days meant, nothing past or finished, and a failed write is reported as a failure.
 *
 * The fake has no row-level security, so a delete without `user_id` shows up as someone
 * else's missing row.
 */
import { fakeSupabase } from '@/test-utils/fake-supabase';
import { columnsByTable } from '@/test-utils/schema';

let supabase: any;
jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => async (...args: any[]) => {
        // The real wrapper turns anything thrown into a 500
        try { return await handler(...args); } catch (e: any) { return { ok: false, error: e.message, status: 500 }; }
    },
    apiSuccess: (data: any) => ({ ok: true, data }),
    apiError: (error: any, status = 400) => ({ ok: false, error, status }),
    validateRequiredFields: () => ({ valid: true, missing: [] }),
}));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));
jest.mock('@/lib/services/reactive-goal-service', () => ({ ReactiveGoalService: { onGoalUpdated: jest.fn() } }));
jest.mock('@/lib/ai/thinking-service', () => ({ ThinkingService: { evaluateContextAndPropose: async () => {} } }));

import { DELETE as deleteAnchor, POST as addAnchor } from '../anchors/route';
import { POST as applySchedule } from '../calendar/apply-schedule/route';
import { POST as calendarUndo } from '../calendar/undo/route';
import { POST as applyOption } from '../coach/apply/route';
import { POST as coachUndo } from '../coach/undo/route';
import { DELETE as deleteGoal, PUT as updateGoal } from '../goals/route';
import { PUT as updateHabit } from '../habit-stacks/route';
import { POST as syncDay } from '../schedule/sync/route';
import { POST as scheduleUndo } from '../schedule/undo/route';
import { POST as updateSettings } from '../settings/update/route';
import { POST as todos } from '../todos/route';

const ID = '11111111-1111-4111-8111-111111111111';
const VERSION = '22222222-2222-4222-8222-222222222222';
const MONDAY = '2026-09-14', YESTERDAY = '2026-09-15', TODAY = '2026-09-16', TOMORROW = '2026-09-17';
const NEXT_WEEK = '2026-09-22';
const columns = columnsByTable();

const block = (id: string, date: string, over: any = {}) => ({
    id, user_id: 'u1', title: id, date, start_time: '09:00', end_time: '10:00', block_type: 'goal', status: 'planned',
    goal_id: ID, commitment_id: null, is_locked: false, checklist: null, ...over,
});
const theirs = (id: string, over: any = {}) => block(id, TODAY, { user_id: 'u2', commitment_id: ID, ...over });
const calendar = () => [
    block('monday', MONDAY), block('yesterday', YESTERDAY, { status: 'done' }),
    block('today', TODAY), block('today-done', TODAY, { status: 'done', start_time: '07:00', end_time: '08:00' }),
    block('tomorrow', TOMORROW), block('next-week', NEXT_WEEK),
    theirs('theirs'), theirs('theirs-tomorrow', { date: TOMORROW }),
];

type Kind = 'insert' | 'update' | 'delete' | 'upsert';
let broken: Array<[string, Kind]> = [];
/** From now on, this kind of write to this table is refused. */
const breaks = (table: string, kind: Kind) => { broken.push([table, kind]); };

const call = (handler: any, body: any = {}, url = 'http://x/') =>
    handler({ userId: 'u1', user: { id: 'u1' }, supabase, request: { url } }, body);
const ids = (user = 'u1') => supabase.tables.schedule_blocks.filter((b: any) => b.user_id === user).map((b: any) => b.id).sort();
const get = (id: string) => supabase.tables.schedule_blocks.find((b: any) => b.id === id);
const ALL = ['monday', 'next-week', 'today', 'today-done', 'tomorrow', 'yesterday'];

beforeEach(() => {
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
    jest.useFakeTimers({ now: new Date('2026-09-15T20:00:00Z'), doNotFake: ['nextTick', 'setImmediate'] }); // 01:30 on the 16th in India
    broken = [];
    const db = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', bio_data: { coach_name: 'Max' } }],
        profile_preferences: [{ user_id: 'u1', wake_time: '07:00', sleep_start: '23:00' }],
        goals: [{ id: ID, user_id: 'u1', title: 'Gym', status: 'active', minutes_per_day: 600 }],
        commitments: [], todos: [], habit_stacks: [], habit_instances: [], daily_logs: [{ user_id: 'u1', created_at: '2026-09-15T19:00:00Z' }],
        patch_runs: [], schedule_versions: [], coach_messages: [], coach_conversations: [],
        schedule_blocks: calendar(),
    }, columns);
    supabase = { tables: db.tables, from: (table: string) => {
        const query = db.from(table);
        for (const [name, kind] of broken) {
            if (name !== table) continue;
            const real = query[kind];
            query[kind] = (...args: any[]) => Object.assign(real(...args), {
                then: (ok: any) => Promise.resolve({ data: null, error: { message: 'down' }, count: null }).then(ok),
            });
        }
        return query;
    } };
});
afterEach(() => {
    // Whatever a test did, it did not touch the other user
    expect(ids('u2')).toEqual(['theirs', 'theirs-tomorrow']);
    jest.useRealTimers(); jest.restoreAllMocks();
});

describe('goals', () => {
    it.each<[string, any, any]>([['deleting', deleteGoal, { id: ID }], ['pausing', updateGoal, { id: ID, status: 'paused' }]])(
        '%s clears only what is ahead and unfinished', async (_name, handler, body) => {
            expect((await call(handler, body)).ok).toBe(true);
            expect(ids()).toEqual(['monday', 'today-done', 'yesterday']);
        });
    it.each<[string, any, any]>([['deleting', deleteGoal, { id: ID }], ['pausing', updateGoal, { id: ID, status: 'paused' }]])(
        '%s reports blocks it could not clear', async (_name, handler, body) => {
            breaks('schedule_blocks', 'delete');
            expect(await call(handler, body)).toMatchObject({ ok: false, status: 500 });
            expect(supabase.tables.goals).toHaveLength(1);
        });
    it("cannot delete someone else's goal", async () => {
        supabase.tables.goals[0].user_id = 'u2';
        await call(deleteGoal, { id: ID });
        expect(supabase.tables.goals).toHaveLength(1);
    });
});

describe('anchors', () => {
    const url = `http://x/?id=${ID}`;
    const work = { id: ID, user_id: 'u1', title: 'Work', start_time: '09:00', end_time: '10:00', days_of_week: [3, 4], is_active: true };
    beforeEach(() => {
        supabase.tables.commitments.push(work);
        for (const b of supabase.tables.schedule_blocks) b.commitment_id = b.id === 'next-week' ? null : ID;
    });
    it('deleting one clears its own blocks from today on', async () => {
        expect((await call(deleteAnchor, {}, url)).ok).toBe(true);
        expect(ids()).toEqual(['monday', 'next-week', 'today-done', 'yesterday']);
        expect(supabase.tables.commitments).toEqual([]);
    });
    it('changes nothing when the blocks cannot be cleared', async () => {
        breaks('schedule_blocks', 'delete');
        expect(await call(deleteAnchor, {}, url)).toMatchObject({ ok: false, status: 500 });
        expect(supabase.tables.commitments).toHaveLength(1);
    });
    it('says so when the commitment itself stays', async () => {
        breaks('commitments', 'delete');
        expect((await call(deleteAnchor, {}, url)).ok).toBe(false);
    });
    it('adding one only adds, from today', async () => {
        const { id, ...body } = work;
        const res = await call(addAnchor, body);
        expect(res.data.warning).toBeUndefined();
        expect(ids()).toEqual(expect.arrayContaining(ALL));
        const added = supabase.tables.schedule_blocks.filter((b: any) => b.source === 'anchor');
        expect(added.length).toBeGreaterThan(4);
        expect(added.every((b: any) => b.user_id === 'u1' && b.date >= TODAY)).toBe(true);
    });
    it('says so when its blocks could not be added', async () => {
        const { id, ...body } = work;
        breaks('schedule_blocks', 'insert');
        expect((await call(addAnchor, body)).data.warning).toBeTruthy();
    });
});

describe('settings/update: clear schedule', () => {
    it('clears only what is ahead, and keeps the rest of the profile', async () => {
        expect((await call(updateSettings, { reset_schedule: true })).ok).toBe(true);
        expect(ids()).toEqual(['monday', 'today-done', 'yesterday']);
        expect(supabase.tables.profiles[0].bio_data).toMatchObject({ coach_name: 'Max', needs_rescheduling: true });
    });
    it('reports a failed clear', async () => {
        breaks('schedule_blocks', 'delete');
        expect(await call(updateSettings, { reset_schedule: true })).toMatchObject({ ok: false, status: 500 });
        expect(ids()).toEqual(ALL);
    });
});

describe('calendar/apply-schedule', () => {
    const draft = (date: string) => ({ date, start_time: '12:00', end_time: '13:00', title: 'New', block_type: 'goal' });
    const week = { action: 'plan_week', clear_week: true, week_start: MONDAY, patch: { add: [draft(TOMORROW)] } };
    it('replaces that week only, and keeps finished past days', async () => {
        const res = await call(applySchedule, week);
        expect(res.data).toMatchObject({ added: 1, failed: [] });
        expect(ids()).toEqual(expect.arrayContaining(['next-week', 'yesterday']));
        expect(ids()).not.toContain('tomorrow');
    });
    it('replaces one day only', async () => {
        await call(applySchedule, { action: 'optimize_day', clear_date: TOMORROW, patch: { add: [draft(TOMORROW)] } });
        expect(ids()).toEqual(expect.arrayContaining(ALL.filter(id => id !== 'tomorrow')));
        expect(ids()).not.toContain('tomorrow');
    });
    it("cannot remove or change someone else's block", async () => {
        await call(applySchedule, { action: 'manual', patch: { remove: ['theirs'], update: [{ id: 'theirs-tomorrow', changes: { title: 'Mine' } }] } });
        expect(get('theirs-tomorrow').title).toBe('theirs-tomorrow');
    });
    it('fails when the week cannot be cleared', async () => {
        breaks('schedule_blocks', 'delete');
        expect(await call(applySchedule, week)).toMatchObject({ ok: false, status: 500 });
        expect(ids()).toEqual(ALL);
    });
    it('puts the old week back when not one new block can be saved', async () => {
        const real = supabase.from;
        supabase.from = (table: string) => {
            const query = real(table);
            const insert = query.insert;
            query.insert = (rows: any) => ([rows].flat().some((r: any) => r.title === 'New')
                ? Object.assign(insert([]), { then: (ok: any) => Promise.resolve({ data: null, error: { message: 'down' } }).then(ok) })
                : insert(rows));
            return query;
        };
        expect(await call(applySchedule, week)).toMatchObject({ ok: false, status: 500 });
        expect(ids()).toEqual(ALL);
    });
    it('fails when a removal fails', async () => {
        breaks('schedule_blocks', 'delete');
        expect((await call(applySchedule, { action: 'manual', patch: { remove: ['today'] } })).ok).toBe(false);
    });
});

describe('calendar/undo', () => {
    beforeEach(() => supabase.tables.schedule_versions.push({
        id: VERSION, user_id: 'u1', week_start: TODAY, created_at: '2026-09-15T19:00:00Z', patch_json: { range: { start: TODAY, end: TOMORROW } },
        snapshot_before: [block('today', TODAY, { start_time: '15:00', end_time: '16:00' }), block('today-done', TODAY), block('gone', TODAY)],
    }));
    it('restores those days only, and keeps what was finished', async () => {
        expect((await call(calendarUndo, { version_id: VERSION })).ok).toBe(true);
        expect(ids()).toEqual(['gone', 'monday', 'next-week', 'today', 'today-done', 'yesterday']);
        expect(get('today').start_time).toBe('15:00');
        expect(get('today-done').status).toBe('done');
    });
    it.each<[Kind]>([['upsert'], ['delete']])('reports a failed %s, with nothing lost', async kind => {
        breaks('schedule_blocks', kind);
        expect(await call(calendarUndo, { version_id: VERSION })).toMatchObject({ ok: false, status: 500 });
        expect(ids()).toEqual(expect.arrayContaining(ALL));
    });
    it("cannot restore someone else's version", async () => {
        supabase.tables.schedule_versions[0].user_id = 'u2';
        expect((await call(calendarUndo, { version_id: VERSION })).ok).toBe(false);
        expect(ids()).toEqual(ALL);
    });
});

describe('schedule/undo', () => {
    beforeEach(() => supabase.tables.schedule_versions.push({
        id: VERSION, user_id: 'u1', week_start: MONDAY, created_at: '2026-09-15T19:00:00Z',
        snapshot: [block('old-monday', MONDAY, { title: 'Old' }), block('old-tomorrow', TOMORROW, { title: 'Old' })],
    }));
    it('replaces from today to the end of the week', async () => {
        expect((await call(scheduleUndo)).data.restored).toBe(1);
        expect(ids()).toEqual(expect.arrayContaining(['monday', 'next-week', 'today-done', 'yesterday']));
        expect(ids()).toHaveLength(5);
    });
    it.each<[Kind]>([['insert'], ['delete']])('reports a failed %s, with nothing lost', async kind => {
        breaks('schedule_blocks', kind);
        expect((await call(scheduleUndo)).ok).toBe(false);
        expect(ids()).toEqual(expect.arrayContaining(ALL));
    });
});

describe('schedule/sync', () => {
    const body = { date: TODAY, blocks: [{ title: 'New', start_time: '12:00', end_time: '13:00' }] };
    it('replaces the unfinished blocks of that day', async () => {
        expect((await call(syncDay, body)).ok).toBe(true);
        expect(ids()).toEqual(expect.arrayContaining(ALL.filter(id => id !== 'today')));
        expect(ids()).not.toContain('today');
    });
    it('refuses a day that has passed', async () => {
        expect(await call(syncDay, { ...body, date: MONDAY })).toMatchObject({ ok: false, status: 400 });
        expect(ids()).toEqual(ALL);
    });
    it.each<[Kind]>([['insert'], ['delete']])('reports a failed %s, with nothing lost', async kind => {
        breaks('schedule_blocks', kind);
        expect((await call(syncDay, body)).ok).toBe(false);
        expect(ids()).toEqual(expect.arrayContaining(ALL));
    });
});

describe('todos', () => {
    const mine = { id: ID, user_id: 'u1', title: 'Milk', is_completed: false };
    it("deletes the user's own, and no other", async () => {
        supabase.tables.todos.push({ ...mine }, { ...mine, id: VERSION, user_id: 'u2' });
        await call(todos, { action: 'delete_todo', todoId: VERSION });
        expect(supabase.tables.todos).toHaveLength(2);
        expect((await call(todos, { action: 'delete_todo', todoId: ID })).ok).toBe(true);
        expect(supabase.tables.todos.map((t: any) => t.user_id)).toEqual(['u2']);
        expect(ids()).toEqual(ALL);
    });
    it('reports a failed delete', async () => {
        breaks('todos', 'delete');
        expect((await call(todos, { action: 'delete_todo', todoId: ID })).ok).toBe(false);
    });
});

describe('habit-stacks (it has no delete)', () => {
    const stack = { id: ID, user_id: 'u1', trigger_habit: 'Coffee', action_habit: 'Read', current_streak: 1, longest_streak: 1, last_completed: YESTERDAY };
    it("completing one touches only the user's own rows", async () => {
        supabase.tables.habit_stacks.push({ ...stack });
        supabase.tables.habit_instances.push(
            { id: 'h1', user_id: 'u1', habit_stack_id: ID, date: TODAY, schedule_block_id: 'today', status: 'planned' },
            { id: 'h2', user_id: 'u2', habit_stack_id: ID, date: TODAY, schedule_block_id: 'theirs', status: 'planned' });
        expect((await call(updateHabit, { id: ID, mark_complete: true })).ok).toBe(true);
        expect(supabase.tables.habit_instances.map((h: any) => h.status)).toEqual(['done', 'planned']);
        expect([get('today').status, get('theirs').status]).toEqual(['done', 'planned']);
        expect(ids()).toEqual(ALL);
    });
    it("cannot change someone else's, and reports a failed write", async () => {
        supabase.tables.habit_stacks.push({ ...stack, user_id: 'u2' });
        expect((await call(updateHabit, { id: ID, mark_complete: true })).ok).toBe(false);
        supabase.tables.habit_stacks[0].user_id = 'u1';
        breaks('habit_stacks', 'update');
        expect((await call(updateHabit, { id: ID, mark_complete: true })).ok).toBe(false);
    });
});

describe('coach/apply and coach/undo', () => {
    const offer = (...ops: any[]) => supabase.tables.coach_messages.push({
        id: 'm1', user_id: 'u1', conversation_id: 'c1', role: 'assistant', content: 'Which?', mode: 'propose', selected_option_id: null,
        created_at: new Date().toISOString(), options: [{ id: 'opt_1', title: 'Do it', ledger: { ops } }],
    });
    const tap = async () => (await call(applyOption, { message_id: 'm1', option_id: 'opt_1' })).json();
    it('removes only the block that was offered, and undo brings it back', async () => {
        offer({ type: 'delete_block', block_id: 'tomorrow' });
        const res = await tap();
        expect(res.success).toBe(true);
        expect(ids()).toEqual(ALL.filter(id => id !== 'tomorrow'));
        const undone = await call(coachUndo, { undo_token: res.undo_token });
        expect(undone.ok ?? (await undone.json()).success).toBe(true);
        expect(ids()).toEqual(ALL);
    });
    it("cannot reach someone else's block or offer", async () => {
        offer({ type: 'delete_block', block_id: 'theirs', title: 'theirs' });
        expect((await tap()).success).toBe(false);
        supabase.tables.coach_messages[0].user_id = 'u2';
        expect((await tap()).success).toBe(false);
        expect(ids()).toEqual(ALL);
    });
    it('reports a failed write', async () => {
        offer({ type: 'delete_block', block_id: 'tomorrow' });
        breaks('schedule_blocks', 'delete');
        expect((await tap()).success).toBe(false);
    });
    it('reports a failed undo, which can be tried again', async () => {
        offer({ type: 'delete_block', block_id: 'tomorrow' });
        const { undo_token } = await tap();
        breaks('schedule_blocks', 'insert');
        const failed = await call(coachUndo, { undo_token });
        expect(failed.ok === false || (await failed.json()).success === false).toBe(true);
        broken = [];
        await call(coachUndo, { undo_token });
        expect(ids()).toEqual(ALL);
    });
});
