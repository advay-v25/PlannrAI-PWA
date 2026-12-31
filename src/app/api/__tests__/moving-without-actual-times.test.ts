import { askedFor } from '@/test-utils/asked';
import { fakeSupabase } from '@/test-utils/fake-supabase';
import { columnsByTable } from '@/test-utils/schema';

jest.mock('uuid', () => ({ v4: () => 'uuid' }));
jest.mock('@/lib/security/api-protection', () => ({ ...jest.requireActual('@/lib/api/envelope'), secureApiRoute: (h: any) => h }));
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));

import { POST as quickAction } from '../coach/quick-action/route';
import { POST as apply } from '../coach/apply/route';
import { CalendarEngine } from '@/lib/calendar/calendar-engine';
import { applyCoachPatch } from '@/lib/coach/apply-patch';
import { undoCoachChange } from '@/lib/coach/undo';
import { PatchService } from '@/lib/services/patch-service';
import { writeWeek } from '@/lib/services/week-writer';

/** Prompt 74: the database may not have the actual times. Moving has to work either way. */

const [WED, THU, FRI, SUN] = ['23', '24', '25', '27'].map(d => `2026-12-${d}`);
const TIMES = ['actual_start_time', 'actual_end_time'];
const id = '00000000-0000-4000-8000-000000000001';

beforeEach(() => {
    jest.useFakeTimers({ now: new Date(`${THU}T12:00:00+05:30`), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe.each([['without', false], ['with', true]])('a database %s the actual times', (_name, has) => {
    const setup = (extra: any = {}) => {
        const columns = columnsByTable();
        expect(columns.schedule_blocks).toEqual(expect.arrayContaining(TIMES));
        if (!has) columns.schedule_blocks = columns.schedule_blocks.filter(c => !TIMES.includes(c));
        return fakeSupabase({
            profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', bio_data: {} }], profile_preferences: [], commitments: [], patch_runs: [],
            schedule_versions: [], daily_logs: [], coach_conversations: [], coach_messages: [],
            goals: [{ id: 'gym', user_id: 'u1', title: 'Gym', pillar: 'body', importance: 'medium', status: 'active' }],
            schedule_blocks: [{
                id, user_id: 'u1', title: 'Gym', date: WED, start_time: '09:00', end_time: '10:00', status: 'missed', block_type: 'goal', goal_id: 'gym', pillar: null,
                checklist: null, is_locked: false, meta: null, ...(has ? { actual_start_time: '09:05', actual_end_time: null } : {}), ...extra,
            }],
        }, columns);
    };
    const row = (db: any) => db.tables.schedule_blocks[0];
    const wiped = { status: 'planned', ...(has ? { actual_start_time: null, actual_end_time: null } : {}) };
    /** Moved to Friday, without its mark, and nothing written that the database does not have. */
    const expectMoved = (db: any, start = '15:00') => {
        expect(row(db)).toMatchObject({ date: FRI, start_time: start, ...wiped });
        expect(TIMES.some(t => t in row(db))).toBe(has);
    };

    it.each([
        ['dragging', { op: 'move_event', event_id: id, date: FRI, to_start: '15:00', to_end: '16:00' }],
        ['editing in the panel', { op: 'update_event', event_id: id, fields: { date: FRI, start_time: '15:00', end_time: '16:00' } }],
    ])('%s, and Undo', async (_what, op) => {
        // Next to an op of another kind, a move takes the other way through PatchService
        for (const others of [[], [{ op: 'create_todo', payload: { title: 'Pack bag' } }]]) {
            const db = setup();
            const before = structuredClone(row(db));
            const res = await PatchService.applyPatch('u1', { ops: [op, ...others] } as any, db, 'manual');
            expect(res).toMatchObject({ success: true, errors: [] });
            expectMoved(db);
            expect(await PatchService.undoPatch('u1', res.undo_token!, db)).toMatchObject({ success: true });
            expect(row(db)).toEqual(before);
        }
    });
    it('the calendar engine', async () => {
        const db = setup();
        await CalendarEngine.updateBlock('u1', id, { date: FRI, start_time: '15:00', end_time: '16:00' }, db);
        expectMoved(db);
    });
    it('Donna moves it, and Undo', async () => {
        const db = setup();
        const before = structuredClone(row(db));
        const move = { type: 'move_block', block_id: id, new_date: FRI, new_start: '15:00', new_end: '16:00' };
        const res: any = await applyCoachPatch('u1', { operations: [move], asked: askedFor(move) }, db);
        expect(res).toMatchObject({ ok: true, errors: [] });
        expectMoved(db);
        await undoCoachChange(db, 'u1', res.undoToken, THU);
        expect(row(db)).toEqual(before);
    });
    it('"Do it" on a reschedule plan, and Undo', async () => {
        const db = setup();
        const before = structuredClone(row(db));
        const context = { user: { id: 'u1' }, supabase: db };
        const { messages } = await (await (quickAction as any)(context, { action: 'reschedule_missed', block_ids: [id] })).json();
        const res = await (await (apply as any)(context, { message_id: messages[1].id, option_id: messages[1].options[0].id })).json();
        expect(res).toMatchObject({ success: true, errors: [] });
        expect(row(db)).toMatchObject({ date: THU, ...wiped, meta: { rescheduled_from: WED } });
        await undoCoachChange(db, 'u1', res.undo_token, THU);
        expect(row(db)).toEqual(before);
    });
    it('planning a week around a rescheduled block', async () => {
        const db = setup({ date: FRI, start_time: '15:00', end_time: '16:00', meta: { rescheduled_from: WED } });
        const res = await writeWeek({
            userId: 'u1', supabase: db, action: 'plan_week', clearRange: { start: THU, end: SUN }, markCutoffDate: THU,
            add: [{ title: 'Work', date: FRI, start_time: '15:00', end_time: '17:00', block_type: 'flex' }],
        });
        expect(res).toMatchObject({ added: 1, updated: 1, skipped: [], failed: [] });
        expectMoved(db, '13:45');
    });
    it('a plan that moves it by itself', async () => {
        const db = setup();
        const res = await writeWeek({ userId: 'u1', supabase: db, action: 'manual', update: [{ id, changes: { date: FRI, start_time: '15:00', end_time: '16:00' } }] });
        expect(res).toMatchObject({ updated: 1, failed: [] });
        expectMoved(db);
    });
});
