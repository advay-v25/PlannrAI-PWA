import { markAfterMove } from '../moved-block';
import { PatchService } from '@/lib/services/patch-service';
import { writeWeek } from '@/lib/services/week-writer';
import { applyCoachPatch } from '@/lib/coach/apply-patch';
import { fakeSupabase } from '@/test-utils/fake-supabase';

// Thursday 24 December 2026, 12:30 in Kolkata
const NOW = new Date('2026-12-24T07:00:00Z');
const [YESTERDAY, TODAY, TOMORROW] = ['2026-12-23', '2026-12-24', '2026-12-25'];
const now = { date: TODAY, time: '12:30' };

const block = (status: string, extra: any = {}) => ({
    id: 'gym', user_id: 'u1', title: 'Gym', date: YESTERDAY, start_time: '09:00:00', end_time: '10:00:00',
    block_type: 'goal', goal_id: null, status, actual_start_time: '09:05', actual_end_time: null, ...extra,
});
const PLANNED = { status: 'planned', actual_start_time: null, actual_end_time: null };

beforeEach(() => {
    jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    for (const level of ['log', 'warn', 'error'] as const) jest.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

const setup = (gym: any, others: any[] = [], timezone = 'Asia/Kolkata') => fakeSupabase({
    schedule_blocks: [gym, ...others], commitments: [], goals: [], patch_runs: [],
    profiles: [{ id: 'u1', timezone, bio_data: {} }],
});
const gymIn = (db: any) => db.tables.schedule_blocks.find((b: any) => b.id === 'gym');
const move = (date: string, to_start: string, to_end: string) =>
    ({ ops: [{ op: 'move_event' as const, event_id: 'gym', date, to_start, to_end }], undoable: true });

describe('the rule', () => {
    const at = (date: string, start_time: string, end_time: string) => ({ date, start_time, end_time });

    it.each(['missed', 'skipped', 'in_progress'])('%s, moved ahead, is planned again', status => {
        expect(markAfterMove(block(status), at(TOMORROW, '09:00', '10:00'), now)).toEqual(PLANNED);
    });
    it.each(['done', 'partial', 'planned', 'cancelled'])('%s stays', status => {
        expect(markAfterMove(block(status), at(TOMORROW, '09:00', '10:00'), now)).toEqual({});
    });
    it.each([
        ['another time yesterday', at(YESTERDAY, '20:00', '21:00'), false],
        ['earlier today', at(TODAY, '11:00', '12:00'), false],
        ['ending this minute', at(TODAY, '11:30', '12:30'), false],
        ['around now', at(TODAY, '12:00', '13:00'), true],
        ['tonight, past midnight', at(TODAY, '23:00', '00:30'), true],
        ['last night, past midnight', at(YESTERDAY, '23:00', '00:30'), false],
        ['where it was', at(YESTERDAY, '09:00', '10:00'), false],
    ])('missed, moved to %s', (_name, to, wiped) => {
        expect(markAfterMove(block('missed'), to, now)).toEqual(wiped ? PLANNED : {});
    });
    it('a running block that gets more time keeps running', () => {
        const running = block('in_progress', { date: TODAY, start_time: '12:00', end_time: '13:00' });
        expect(markAfterMove(running, at(TODAY, '12:00', '14:00'), now)).toEqual({});
        expect(markAfterMove(running, at(TODAY, '15:00', '16:00'), now)).toEqual(PLANNED);
    });
});

describe('every way of moving uses it', () => {
    const updates = { date: TOMORROW, start_time: '09:00', end_time: '10:00' };
    const ways: [string, (db: any) => Promise<any>][] = [
        ['a drag', db => PatchService.applyPatch('u1', move(TOMORROW, '09:00', '10:00'), db, 'manual_move')],
        ["the block's own panel", db => PatchService.applyPatch('u1',
            { ops: [{ op: 'update_event', event_id: 'gym', fields: { ...updates, is_locked: true } }] }, db, 'manual')],
        ['the coach', db => applyCoachPatch('u1', { operations: [{ type: 'move_block', block_id: 'gym', new_date: TOMORROW, new_start: '09:00', new_end: '10:00' }] }, db)],
        ['the coach, together with something else', db => applyCoachPatch('u1', { operations: [
            { type: 'move_block', block_id: 'gym', new_date: TOMORROW, new_start: '09:00', new_end: '10:00' },
            { type: 'create_todo', data: { title: 'Pack a bag' } }] }, db)],
        ['an optimised day', db => writeWeek({ userId: 'u1', supabase: db, action: 'optimize_day', update: [{ id: 'gym', changes: updates }], snapshot: false })],
    ];
    it.each(ways)('%s', async (_name, run) => {
        for (const status of ['missed', 'skipped', 'in_progress']) {
            const db = setup(block(status));
            await run(db);
            expect(gymIn(db)).toMatchObject({ date: TOMORROW, ...PLANNED });
        }
        const done = setup(block('done'));
        await run(done);
        expect(gymIn(done)).toMatchObject({ date: TOMORROW, status: 'done', actual_start_time: '09:05' });
    });

    it("the user's timezone decides, not the server's", async () => {
        // 07:00 UTC is 02:00 in New York: 01:00 to 01:30 has gone by there, 02:00 to 03:00 has not
        const db = setup(block('missed'), [], 'America/New_York');
        await PatchService.applyPatch('u1', move(TODAY, '01:00', '01:30'), db, 'manual_move');
        expect(gymIn(db).status).toBe('missed');
        await PatchService.applyPatch('u1', move(TODAY, '02:15', '03:00'), db, 'manual_move');
        expect(gymIn(db).status).toBe('planned');
    });

    it('a status in the same change wins', async () => {
        for (const extra of [[], [{ op: 'create_todo' as const, payload: { title: 'x' } }]]) {
            const db = setup(block('missed'));
            await PatchService.applyPatch('u1', { ops: [
                { op: 'update_event', event_id: 'gym', fields: { ...updates, status: 'skipped' } }, ...extra] }, db, 'coach');
            expect(gymIn(db)).toMatchObject({ date: TOMORROW, status: 'skipped', actual_start_time: '09:05' });
        }
    });

    it('moved ahead it holds its time again, so it cannot land on something else', async () => {
        const db = setup(block('missed'), [{ ...block('planned'), id: 'read', title: 'Reading', date: TOMORROW }]);
        const res = await PatchService.applyPatch('u1', move(TOMORROW, '09:30', '10:30'), db, 'manual_move');
        expect(res.success).toBe(false);
        expect(gymIn(db)).toMatchObject({ date: YESTERDAY, status: 'missed' });
    });
});

describe('undo puts back exactly what was there', () => {
    it.each(['missed', 'skipped', 'in_progress', 'done', 'planned'])('%s', async status => {
        for (const ops of [
            move(TOMORROW, '09:00', '10:00').ops,
            [{ op: 'update_event' as const, event_id: 'gym', fields: { date: TOMORROW, start_time: '11:00', end_time: '12:00' } }],
        ]) for (const source of ['manual', 'coach']) {
            const db = setup(block(status));
            const before = structuredClone(db.tables.schedule_blocks);
            const { undo_token } = await PatchService.applyPatch('u1', { ops: structuredClone(ops), undoable: true }, db, source);
            expect(gymIn(db).date).toBe(TOMORROW);
            expect((await PatchService.undoPatch('u1', undo_token!, db, { keepNewer: true })).success).toBe(true);
            expect(db.tables.schedule_blocks).toEqual(before);
        }
    });
    it('also for a running block the coach pushed along', async () => {
        const running = { ...block('in_progress'), id: 'read', title: 'Reading', date: TODAY, start_time: '13:00:00', end_time: '14:00:00' };
        const db = setup(block('missed'), [running]);
        const before = structuredClone(db.tables.schedule_blocks);
        const { undo_token } = await PatchService.applyPatch('u1', move(TODAY, '13:00', '14:00'), db, 'coach');
        expect(db.tables.schedule_blocks[1]).toMatchObject({ start_time: '14:00:00', ...PLANNED });
        await PatchService.undoPatch('u1', undo_token!, db);
        expect(db.tables.schedule_blocks).toEqual(before);
    });
});
