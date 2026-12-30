/** What a second pair of eyes found in the coach after Prompts 56, 57 and 60. One group per finding. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => data,
    apiError: (error: any) => ({ error }),
}));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { POST as message } from '../coach/message/route';
import { POST as apply } from '../coach/apply/route';
import { applyCoachPatch } from '@/lib/coach/apply-patch';
import { claimOption } from '@/lib/coach/messages';
import { checkOffer } from '@/lib/coach/offers';
import { computeRescheduleOptions } from '@/lib/coach/response-generator';
import { buildCoachContext } from '@/lib/coach/context-builder';
import { readAnswer } from '@/lib/coach/understand';
import { PatchService } from '@/lib/services/patch-service';

const TODAY = '2026-12-24'; // Thursday
const TOMORROW = '2026-12-25';

const block = (title: string, start: string, end: string, extra: any = {}) => ({
    id: title, user_id: 'u1', title, date: TODAY, start_time: `${start}:00`, end_time: `${end}:00`,
    block_type: 'goal', status: 'planned', goal_id: title.toLowerCase(), checklist: null, ...extra,
});
const both = () => [block('Gym', '14:00', '15:00'), block('Reading', '20:00', '21:00')];
const setup = (blocks = both()) => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Aarav Aher', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0 }],
    goals: ['Gym', 'Reading'].map(title => ({ id: title.toLowerCase(), user_id: 'u1', status: 'active', title, pillar: 'body', minutes_per_day: 60, preferred_windows: null })),
    schedule_blocks: blocks, coach_messages: [], coach_conversations: [], todos: [],
});
async function talk(db: any, ...lines: string[]) {
    let res: any;
    for (const line of lines) {
        res = await (await (message as any)({ supabase: db, user: { id: 'u1' } }, { message: line })).json();
        jest.setSystemTime(Date.now() + 1000);
    }
    return res;
}
const text = (res: any) => res.response.dialogue_response;
const at = (db: any, title: string) => {
    const b = db.tables.schedule_blocks.find((x: any) => x.title === title);
    return b && `${b.date} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`;
};

/** The model answers with `reply`; `before` is what the calendar held when it was asked. */
function model(db: any, reply: any = { dialogue_response: 'Hm.', execution_mode: 'AUTO_EXECUTE', executed_ledger: null }, intent = 'move_block') {
    const seen: any[] = [];
    callAI.mockImplementation(async ({ systemPrompt }: any) => {
        seen.push(structuredClone([db.tables.schedule_blocks, db.tables.todos]));
        return /intent classifier/.test(systemPrompt)
            ? { success: true, data: { primary_intent: intent, confidence: 1, entities: {}, requires_clarification: false } }
            : { success: true, data: reply };
    });
    return seen;
}
const does = (...ops: any[]) => ({ dialogue_response: 'Done.', execution_mode: 'AUTO_EXECUTE', executed_ledger: { ops } });

beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-24T06:30:00Z'), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] }); // 12:00 in Kolkata
    callAI.mockReset().mockResolvedValue({ success: false });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

const YESTERDAY = '2026-12-23';
const clock = { today: TODAY, calendarDate: TODAY };
const run = (db: any, ...operations: any[]) => applyCoachPatch('u1', { operations }, db) as Promise<any>;
const undoRun = (db: any, token: string) => PatchService.undoPatch('u1', token, db, { keepNewer: true });
const row = (db: any, id: string) => db.tables.schedule_blocks.find((b: any) => b.id === id);
/** Makes writes of one kind to one table fail, from the `after`-th on. */
function failing(db: any, table: string, kind: 'insert' | 'update' | 'delete', after = 0) {
    let n = 0;
    return { ...db, from: (name: string) => {
        const query = db.from(name);
        if (name !== table) return query;
        const real = query[kind];
        query[kind] = (...args: any[]) => (n++ >= after
            ? Object.assign(real(...args), { then: (ok: any) => Promise.resolve({ data: null, error: { message: 'down' } }).then(ok) })
            : real(...args));
        return query;
    } };
}

describe('1: no means no', () => {
    const plan = () => does({ type: 'delete_goal', goal_id: 'reading' });
    it.each(['maybe later', 'not now', 'ask me later', 'whatever, forget it', "no that's ok", "no, it's okay", 'whatever'])('"%s" to "Should I?"', async line => {
        const db = setup();
        model(db, plan(), 'update_goal');
        expect(text(await talk(db, 'I am tired of reading'))).toBe("I'd delete your Reading goal. Should I?");
        expect(text(await talk(db, line))).toMatch(/leav/i);
        expect(db.tables.goals).toHaveLength(2);
    });
    it('"you pick" still works, and so does a no with an answer in it', () => {
        const options = [{ id: 'a', date: TODAY, start: '17:00' }, { id: 'b', date: TOMORROW, start: '07:00' }];
        expect(readAnswer('you pick', clock, { options })).toEqual({ type: 'chosen' });
        expect(readAnswer("I'll leave it to you", clock, { options }).type).not.toBe('drop');
        expect(readAnswer('no, the second one', clock, { options })).toEqual({ type: 'option', id: 'b' });
        expect(readAnswer('later', clock, { options }).type).not.toBe('option');
    });
});

describe('2: cancelling never reaches into the past', () => {
    const past = () => [block('Old', '14:00', '15:00', { title: 'Gym', date: '2026-12-21' }), block('Early', '08:00', '09:00', { title: 'Gym' })];
    it.each(['cancel gym', 'cancel gym on Monday', 'cancel gym next Monday'])('"%s"', async line => {
        const db = setup(past());
        await talk(db, line);
        expect(db.tables.schedule_blocks).toHaveLength(2);
    });
    it('finds the coming Monday', async () => {
        const db = setup([...past(), block('Next', '14:00', '15:00', { title: 'Gym', date: '2026-12-28' })]);
        await talk(db, 'cancel gym on Monday');
        expect(db.tables.schedule_blocks.map((b: any) => b.id)).toEqual(['Old', 'Early']);
    });
    it('asks when the model wants to delete one that is over', async () => {
        const db = setup(past());
        model(db, does({ type: 'delete_block', block_id: 'Early' }), 'delete_block');
        expect(text(await talk(db, 'please cancel gym'))).toMatch(/Should I\?$/);
        expect(db.tables.schedule_blocks).toHaveLength(2);
    });
});

describe('3: naming something is not asking for it', () => {
    it.each<[string, any, string]>([
        ['gym was tough today', { type: 'delete_block', block_id: 'Gym' }, "I'd take Gym off your calendar. Should I?"],
        ['gym was tough today', { type: 'move_block', block_id: 'Gym', new_date: TODAY, new_start: '17:00', new_end: '18:00' }, "I'd move Gym to 17:00 today. Should I?"],
        ['cancel reading', { type: 'delete_goal', goal_id: 'reading' }, "I'd delete your Reading goal. Should I?"],
        ['what a week', { type: 'update_settings', data: { wake_time: '05:00' } }, "I'd change your settings. Should I?"],
        ['I am done for now', { type: 'update_block', block_id: 'Gym', changes: { status: 'done' } }, "I'd mark Gym as done. Should I?"],
    ])('"%s"', async (line, op, said) => {
        const db = setup([block('Gym', '14:00', '15:00')]);
        const before = structuredClone(db.tables.schedule_blocks);
        model(db, does(op));
        expect(text(await talk(db, line))).toBe(said);
        expect(db.tables.schedule_blocks).toEqual(before);
    });
    it('a time the model made up is not an answer to "when?"', async () => {
        const db = setup();
        model(db, does({ type: 'move_block', block_id: 'Gym', new_date: TODAY, new_start: '17:00', new_end: '18:00' }));
        expect(text(await talk(db, 'gym should really be moved I think'))).toMatch(/When should I move/);
        expect(at(db, 'Gym')).toBe(`${TODAY} 14:00-15:00`);
    });
});

describe('4: an id the model made up', () => {
    const lost = { type: 'delete_block', block_id: 'nope', title: 'Gym' };
    it('never lands on a finished or past block, nor on one of two', async () => {
        for (const blocks of [
            [block('a', '14:00', '15:00', { title: 'Gym', date: '2026-11-03' })],
            [block('a', '14:00', '15:00', { title: 'Gym', status: 'done' })],
            [block('a', '14:00', '15:00', { title: 'Gym' }), block('b', '14:00', '15:00', { title: 'Gym', date: TOMORROW })],
            [block('a', '14:00', '15:00', { title: 'Gym with Sam' })],
        ]) {
            const db = setup(blocks);
            expect(await run(db, lost)).toMatchObject({ ok: false, reason: 'failed' });
            expect(db.tables.schedule_blocks).toHaveLength(blocks.length);
        }
    });
    it('finds the only one it can be', async () => {
        const db = setup();
        expect((await run(db, lost)).ok).toBe(true);
        expect(row(db, 'Gym')).toBeUndefined();
    });
});

describe('5: undo does not overwrite what came after', () => {
    it('a block made longer since', async () => {
        const db = setup();
        const { undoToken } = await run(db, { type: 'move_block', block_id: 'Gym', new_date: TODAY, new_start: '16:00', new_end: '17:00' });
        row(db, 'Gym').end_time = '17:30:00';
        expect((await undoRun(db, undoToken)).conflict).toMatch(/different length/);
    });
    it('an added block that is done, or has moved', async () => {
        for (const [change, why] of [[{ status: 'done' }, /already done/], [{ start_time: '11:00:00' }, /moved again/]] as const) {
            const db = setup();
            const { undoToken } = await run(db, { type: 'create_block', data: { title: 'Walk', date: TODAY, start_time: '16:00', end_time: '17:00' } });
            Object.assign(db.tables.schedule_blocks.find((b: any) => b.title === 'Walk'), change);
            expect((await undoRun(db, undoToken)).conflict).toMatch(why);
            expect(db.tables.schedule_blocks).toHaveLength(3);
        }
    });
});

describe('6: only times that are still ahead', () => {
    const context = (current: any): any => ({
        user: { sleep_end: '07:00', sleep_start: '23:00' }, goals: [], schedule: { today: [], this_week: [] },
        current: { date: TODAY, calendar_date: TODAY, time: '12:00', day_of_week: 'Thursday', ...current },
    });
    it('for a block from yesterday, and just after midnight', () => {
        const missed = block('Gym', '08:00', '09:00', { date: YESTERDAY, status: 'missed' });
        const { opt1, opt2 } = computeRescheduleOptions(missed, 60, context({}));
        expect(`${opt1!.date} ${opt1!.start}` >= `${TODAY} 12:00`).toBe(true);
        expect(opt2!.date > TODAY).toBe(true);
        const night = computeRescheduleOptions(missed, 60, context({ date: YESTERDAY, day_of_week: 'Wednesday', time: '01:00' }));
        expect(night.opt1!.date).toBe(TODAY);
    });
    it('and an old offer for a time that has gone is refused', async () => {
        const db = setup();
        const option = { offered: { blocks: [], free: true }, ledger: { ops: [{ type: 'move_block', block_id: 'Gym', new_date: TODAY, new_start: '11:30', new_end: '12:30' }] } };
        expect(await checkOffer(db, 'u1', { created_at: new Date().toISOString() }, option, { today: TODAY, date: TODAY, time: '12:00' }))
            .toMatchObject({ ok: false, say: "11:30 has already gone. Ask me again and I'll check." });
    });
});

describe('7, 8, 9: which option an answer means', () => {
    const options = [{ id: 'a', date: TODAY, start: '17:00' }, { id: 'b', date: TOMORROW, start: '07:00' }, { id: 'c', date: TODAY, start: '20:00', costs: true }];
    it('"tomorrow evening" is not tomorrow at 07:00', () => {
        expect(readAnswer('tomorrow evening', clock, { options })).toMatchObject({ type: 'destination', destination: { date: TOMORROW, part: 'evening' } });
        expect(readAnswer('tomorrow', clock, { options })).toEqual({ type: 'option', id: 'b' });
    });
    it('a time does not pick an option that replaces something', () => {
        expect(readAnswer('today at 20:00', clock, { options }).type).toBe('destination');
        expect(readAnswer('the third one', clock, { options })).toEqual({ type: 'option', id: 'c' });
    });
    it('"the later one" and "the earlier one"', () => {
        const candidates = [block('b', '20:00', '21:00', { title: 'Gym' }), block('a', '08:00', '09:00', { title: 'Gym' })];
        expect(readAnswer('the later one', clock, { candidates })).toMatchObject({ type: 'which', ids: ['b'] });
        expect(readAnswer('the earlier one', clock, { candidates })).toMatchObject({ type: 'which', ids: ['a'] });
        expect(readAnswer('the later one', clock, { options: options.slice(0, 2) })).toEqual({ type: 'option', id: 'b' });
    });
});

describe('10: undo in words', () => {
    it('says so when what it names was not changed', async () => {
        const db = setup();
        expect(text(await talk(db, 'move gym to 17:00', 'undo the reading one'))).toMatch(/can't find that/);
        expect(at(db, 'Gym')).toBe(`${TODAY} 17:00-18:00`);
    });
    it('"cancel it" only undoes the change it follows', async () => {
        const db = setup();
        model(db);
        await talk(db, 'move gym to 17:00', 'how are you', 'cancel it');
        expect(at(db, 'Gym')).toBe(`${TODAY} 17:00-18:00`);
        const other = setup();
        await talk(other, 'move gym to 17:00', 'cancel that');
        expect(at(other, 'Gym')).toBe(`${TODAY} 14:00-15:00`);
    });
});

describe('12, 20: the clock Donna goes by', () => {
    const log = (at: string) => [{ user_id: 'u1', created_at: at }];
    it("uses the browser's timezone when the profile has none", async () => {
        const db = setup();
        db.tables.profiles[0].timezone = null;
        let prompt = '';
        callAI.mockImplementation(async ({ systemPrompt }: any) => {
            if (!/intent classifier/.test(systemPrompt)) prompt = systemPrompt;
            return { success: true, data: /intent classifier/.test(systemPrompt)
                ? { primary_intent: 'general_chat', confidence: 1, entities: {} } : { dialogue_response: 'Hi.', execution_mode: 'AUTO_EXECUTE' } };
        });
        await (message as any)({ supabase: db, user: { id: 'u1' } }, { message: 'how are things', clientTimezone: 'America/New_York' });
        const ctx = await buildCoachContext('u1', db, undefined, 'America/New_York');
        expect(ctx.current.time).toBe('01:30');
        expect(prompt).toContain('01:30');
    });
    it('goes back one date when the clocks change, not 24 hours', async () => {
        jest.setSystemTime(new Date('2026-11-02T04:30:00Z')); // 23:30 on 1 Nov, a 25-hour day
        const db = setup();
        db.tables.profiles[0].timezone = 'America/New_York';
        db.tables.daily_logs = log('2020-01-01T00:00:00Z');
        expect((await buildCoachContext('u1', db)).current).toMatchObject({ date: '2026-11-01', day_of_week: 'Sunday' });
        expect((await buildCoachContext('u1', db, '2026-11-02T05:30:00Z')).current).toMatchObject({ date: '2026-11-01', calendar_date: '2026-11-02' });
        // 00:30 on 9 March: 24 hours earlier is 23:30 on the 7th, because the 8th had 23
        expect((await buildCoachContext('u1', db, '2026-03-09T04:30:00Z')).current).toMatchObject({ date: '2026-03-08', day_of_week: 'Sunday' });
    });
});

describe('13: "today" just after midnight', () => {
    it('is whichever date still has it ahead', async () => {
        jest.setSystemTime(new Date('2026-12-23T19:30:00Z')); // 01:00 on the 24th in Kolkata
        const db = setup([block('a', '14:00', '15:00', { title: 'Gym', date: YESTERDAY }), block('b', '14:00', '15:00', { title: 'Gym' })]);
        await talk(db, 'cancel gym today');
        expect(db.tables.schedule_blocks.map((b: any) => b.id)).toEqual(['a']);
    });
});

describe('14: making something longer', () => {
    it('says what it would push', async () => {
        const db = setup([block('Gym', '14:00', '15:00'), block('Reading', '15:00', '16:00')]);
        model(db, does({ type: 'update_block', block_id: 'Gym', changes: { end_time: '15:30' } }));
        expect(text(await talk(db, 'make gym 90 minutes'))).toBe("I'd change Gym. That pushes Reading later. Should I?");
        expect(at(db, 'Reading')).toBe(`${TODAY} 15:00-16:00`);
    });
});

describe('15: the same option twice', () => {
    it('can be claimed once, and again only if it did not go through', async () => {
        const db = setup();
        const { message_id } = await talk(db, 'move gym');
        const both = await Promise.all(['opt_1', 'opt_1'].map(o => claimOption(db, 'u1', message_id, o)));
        expect(both.sort()).toEqual([false, true]);
    });
    it('two taps at once make one change, and a failed one stays open', async () => {
        const db = setup();
        const { message_id } = await talk(db, 'move gym');
        const tap = (to: any) => (apply as any)({ supabase: to, user: { id: 'u1' } }, { message_id, option_id: 'opt_1' }).then((r: any) => r.json());
        expect((await tap(failing(db, 'schedule_blocks', 'update'))).success).toBe(false);
        expect(db.tables.coach_messages.find((m: any) => m.id === message_id).selected_option_id).toBeNull();
        const results = await Promise.all([tap(db), tap(db)]);
        expect(results.filter(r => r.success)).toHaveLength(1);
        expect(db.tables.patch_runs).toHaveLength(1);
    });
});

describe('16, 17, 19: undo and failures put back what was there', () => {
    it('a cancelled block comes back with every column', async () => {
        const db = setup([block('Gym', '14:00', '15:00', { context: 'Leg day', commitment_id: 'c9', priority: 4, is_locked: false, status: 'missed' })]);
        const before = structuredClone(db.tables.schedule_blocks);
        const { undoToken } = await run(db, { type: 'delete_block', block_id: 'Gym' });
        expect(db.tables.schedule_blocks).toEqual([]);
        expect((await undoRun(db, undoToken)).success).toBe(true);
        expect(db.tables.schedule_blocks).toEqual(before);
    });
    it('undoing a redone week keeps what was ticked off since', async () => {
        const db = setup([block('Gym', '14:00', '15:00', { status: 'done' }), block('New', '20:30', '21:30', { status: 'done' })]);
        db.tables.schedule_versions = [{ id: 'v1', user_id: 'u1', created_at: new Date().toISOString(), snapshot: both() }];
        db.tables.patch_runs = [{ id: 'r1', user_id: 'u1', applied: true, created_at: new Date().toISOString(), schedule_version_id: 'v1',
            patch: { ops: [{ op: 'replan_week' }] }, inverse_patch: { ops: [] } }];
        expect((await undoRun(db, 'r1')).success).toBe(true);
        expect(db.tables.schedule_blocks.map((b: any) => [b.id, b.status])).toEqual([['Gym', 'done'], ['New', 'done']]);
    });
    it('a week covers more than the one day a change names', () => {
        const dates = (PatchService as any).snapshotDates([{ op: 'replan_week' }, { op: 'create_event', payload: { date: TODAY } }], new Date());
        expect(dates.length).toBeGreaterThan(7);
    });
    it('a swap that fails halfway changes nothing', async () => {
        const db = setup();
        const before = structuredClone(db.tables.schedule_blocks);
        const result = await run(failing(db, 'schedule_blocks', 'update'), { type: 'delete_block', block_id: 'Gym' },
            { type: 'move_block', block_id: 'Reading', new_date: TODAY, new_start: '14:00', new_end: '15:00' });
        expect(result).toMatchObject({ ok: false, reason: 'failed' });
        expect(db.tables.schedule_blocks).toEqual(expect.arrayContaining(before));
    });
    it('an undo that failed can be tried again', async () => {
        const db = setup();
        const { undoToken } = await run(db, { type: 'delete_block', block_id: 'Gym' });
        expect((await undoRun(failing(db, 'schedule_blocks', 'insert'), undoToken)).success).toBe(false);
        expect((await undoRun(db, undoToken)).success).toBe(true);
        expect(row(db, 'Gym')).toBeTruthy();
    });
});

describe('18: trying again', () => {
    it('an undo in between is not the answer', async () => {
        const db = setup();
        const id = '11111111-1111-4111-8111-111111111111';
        const send = () => (message as any)({ supabase: db, user: { id: 'u1' } }, { message: 'move gym to 17:00', message_id: id }).then((r: any) => r.json());
        const first = await send();
        const mine = db.tables.coach_messages.find((m: any) => m.id === id);
        db.tables.coach_messages.push({ id: 'undo-line', user_id: 'u1', conversation_id: mine.conversation_id, role: 'assistant',
            content: 'Undone.', created_at: new Date(Date.parse(mine.created_at) + 1).toISOString() });
        const later = new Date(Date.parse(mine.created_at) + 10).toISOString();
        db.tables.coach_messages.find((m: any) => m.role === 'assistant' && m.intent).created_at = later;
        expect((await send()).response.dialogue_response).toBe(text(first));
    });
});

describe('Prompt 96: found by a second pair of eyes', () => {
    const send = (db: any, line: string, id: string) =>
        (message as any)({ supabase: db, user: { id: 'u1' } }, { message: line, message_id: id }).then((r: any) => r.json());
    const ID = '11111111-1111-4111-8111-111111111111';

    it('"yes" after a time that was taken is about the new time', async () => {
        const db = setup();
        const res = await talk(db, 'move gym');
        const saved = db.tables.coach_messages.find((m: any) => m.id === res.message_id);
        const option = saved.options.find((o: any) => /tomorrow/i.test(o.title));
        const [start] = JSON.stringify(option.ledger).match(/\d\d:\d\d/)!;
        const end = `${String(+start.slice(0, 2) + 1).padStart(2, '0')}:00`;
        db.tables.schedule_blocks.push(block('Dentist', start, end, { date: TOMORROW, goal_id: null }));
        const tapped = await (await (apply as any)({ supabase: db, user: { id: 'u1' } }, { message_id: saved.id, option_id: option.id })).json();
        expect(tapped).toMatchObject({ success: false, reason: 'taken' });
        jest.setSystemTime(Date.now() + 1000);
        await talk(db, 'yes');
        expect(row(db, 'Gym')).toMatchObject({ date: TOMORROW });
        expect(row(db, 'Gym').start_time.slice(0, 5)).not.toBe(start);
    });

    it('Stop while she is reading the calendar changes nothing', async () => {
        const db = setup();
        const from = db.from;
        let reads = 0;
        // The message is taken back the second time the calendar is looked at, after the first check
        db.from = (table: string) => {
            if (table === 'schedule_blocks' && ++reads === 2) db.tables.coach_messages.splice(0);
            return from(table);
        };
        expect(await send(db, 'move gym to 17:00', ID)).toMatchObject({ stopped: true });
        expect(at(db, 'Gym')).toBe(`${TODAY} 14:00-15:00`);
        expect(db.tables.coach_messages).toEqual([]);
    });

    it('"Try again" while the first try is still at work does it once', async () => {
        const db = setup();
        model(db, does({ type: 'create_todo', data: { title: 'Buy strings' } }), 'add_block');
        const answers = callAI.getMockImplementation()!;
        callAI.mockImplementation(async (a: any) => { await new Promise(r => setTimeout(r, 30)); return answers(a); });
        const first = send(db, 'I keep forgetting strings, note that down', ID);
        await new Promise(r => setTimeout(r, 20));
        const [one, two] = await Promise.all([first, send(db, 'I keep forgetting strings, note that down', ID)]);
        expect(two).toEqual(one);
        expect(db.tables.todos).toHaveLength(1);
        expect(db.tables.coach_messages).toHaveLength(2);
    });

    it.each([
        ['add movie from 21:00 to 00:00'], ['add movie from 9pm to midnight'], ['add movie from 9pm to 1am'],
    ])('%s lasts until midnight', async line => {
        const db = setup([]);
        await talk(db, line);
        expect(at(db, 'Movie')).toBe(`${TODAY} 21:00-23:59`);
    });

    it('a second time in the middle of the day is not midnight', async () => {
        const db = setup([]);
        await talk(db, 'add lunch from 13:00 to 2');
        expect(at(db, 'Lunch')).toBe(`${TODAY} 13:00-14:00`);
    });

    it('a goal that changes along is mentioned', async () => {
        const db = setup();
        model(db, does(
            { type: 'update_goal', goal_id: 'gym', changes: { days_per_week: 2 } },
            { type: 'move_block', block_id: 'Gym', new_date: TOMORROW, new_start: '16:00', new_end: '17:00' }));
        const said = text(await talk(db, 'make my gym goal lighter and move gym to tomorrow 16:00, yes really'));
        expect(said).toMatch(/gym goal/i);
    });

    it('finishing something on top of another block pushes nothing', async () => {
        const db = setup([block('Gym', '10:00', '11:30'), block('Reading', '11:00', '12:00'), block('College', '11:15', '12:00', { block_type: 'anchor', goal_id: null })]);
        expect((await run(db, { type: 'update_block', block_id: 'Gym', changes: { status: 'done' } })).ok).toBe(true);
        expect(row(db, 'Gym').status).toBe('done');
        expect(at(db, 'Reading')).toBe(`${TODAY} 11:00-12:00`);
    });

    it('Undo leaves a block that was pushed along and has moved since', async () => {
        const db = setup([block('Gym', '14:00', '15:00'), block('Reading', '16:00', '17:00')]);
        const { undoToken } = await run(db, { type: 'move_block', block_id: 'Gym', new_date: TODAY, new_start: '16:00', new_end: '17:00' });
        expect(at(db, 'Reading')).toBe(`${TODAY} 17:00-18:00`);
        Object.assign(row(db, 'Reading'), { date: '2026-12-26', start_time: '10:00:00', end_time: '11:00:00' });
        expect((await undoRun(db, undoToken)).conflict).toMatch('Reading has moved again');
        expect(at(db, 'Reading')).toBe('2026-12-26 10:00-11:00');
    });
});
