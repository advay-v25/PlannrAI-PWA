/** Prompt 93 §1: a move is called a move, and "put" can still become a second one. */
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

const TODAY = '2026-12-30'; // Wednesday
const FRIDAY = '2027-01-01';
const block = (title: string, start: string, end: string, extra: any = {}) => ({
    id: title, user_id: 'u1', title, date: TODAY, start_time: `${start}:00`, end_time: `${end}:00`,
    block_type: 'goal', status: 'planned', goal_id: title.toLowerCase(), pillar: 'mind', checklist: null, ...extra,
});
const setup = (blocks = [block('Reading', '17:00', '17:45')]) => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Aarav Aher', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0 }],
    goals: [{ id: 'reading', user_id: 'u1', status: 'active', title: 'Reading', pillar: 'mind', minutes_per_day: 45, preferred_windows: null }],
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
const tap = async (db: any, message_id: string, option_id = 'second') => {
    const res = await (await (apply as any)({ supabase: db, user: { id: 'u1' } }, { message_id, option_id })).json();
    jest.setSystemTime(Date.now() + 1000);
    return res;
};
const text = (res: any) => res.response.dialogue_response;
const offered = (res: any) => (res.response.proposed_options || []).map((o: any) => o.title);
const places = (db: any, title = 'Reading') => db.tables.schedule_blocks.filter((b: any) => b.title === title)
    .map((b: any) => `${b.date} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`).sort();
const SECOND = 'Add a second one instead';
const MOVED = 'Done. I moved Reading from today 17:00 to Friday, 09:00.';

beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-30T06:30:00Z'), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
    callAI.mockReset().mockResolvedValue({ success: false });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it.each(['put reading on Friday at 9am', 'put reading on Friday morning'])('"%s" says that it moved, and offers a second one', async line => {
    const db = setup();
    const res = await talk(db, line);
    expect(text(res)).toBe(MOVED);
    expect(offered(res)).toEqual([SECOND]);
    expect(places(db)).toEqual([`${FRIDAY} 09:00-09:45`]);
});

it('"put" adds when there are several, a finished one, or only something that sounds like it', async () => {
    const several = [block('Reading', '17:00', '17:45'), block('Reading', '17:00', '17:45', { id: 'r2', date: '2026-12-31' })];
    for (const blocks of [several, [block('Reading', '08:00', '08:45', { status: 'done' })], [block('Reading group', '17:00', '18:00')]]) {
        const db = setup(blocks);
        const before = blocks.length;
        const res = await talk(db, 'put reading on Friday at 9am');
        expect(text(res)).toBe('Added Reading, 09:00 to 10:00 on Friday.');
        expect(offered(res)).toEqual([]);
        expect(db.tables.schedule_blocks).toHaveLength(before + 1);
    }
});

it.each(['move reading to Friday at 9am', 'shift reading to Friday at 9am', 'reschedule reading to Friday at 9am'])('"%s" moves without the button', async line => {
    const db = setup();
    const res = await talk(db, line);
    expect(text(res)).toBe(MOVED);
    expect(offered(res)).toEqual([]);
});

it.each(['add reading on Friday at 9am', 'schedule reading on Friday at 9am', 'add another reading on Friday at 9am', 'put another reading on Friday at 9am'])('"%s" adds, and moves nothing', async line => {
    const db = setup();
    const res = await talk(db, line);
    expect(places(db)).toEqual([`${TODAY} 17:00-17:45`, expect.stringContaining(`${FRIDAY} 09:00`)]);
    expect(offered(res)).toEqual([]);
});

it.each(['add reading Friday 9 please, I feel like it', 'I want another reading on Friday, 9 or so', 'add reading later this week, Friday 9 if you can'])('"%s" adds, also when the model moves', async line => {
    const db = setup();
    callAI.mockImplementation(async ({ systemPrompt }: any) => ({
        success: true, data: /intent classifier/.test(systemPrompt)
            ? { primary_intent: 'move_block', confidence: 1, entities: {}, requires_clarification: false }
            : { dialogue_response: 'Done.', execution_mode: 'AUTO_EXECUTE', executed_ledger: { ops: [{ type: 'move_block', block_id: 'Reading', new_date: FRIDAY, new_start: '09:00', new_end: '09:45' }] } },
    }));
    await talk(db, line);
    expect(places(db)).toContain(`${TODAY} 17:00-17:45`);
});

it('Prompt 94: a block nobody mentioned is not copied, and moving it is asked', async () => {
    const db = setup([block('Dinner', '18:30', '19:15', { date: FRIDAY, block_type: 'flex', goal_id: null })]);
    callAI.mockImplementation(async ({ systemPrompt }: any) => ({
        success: true, data: /intent classifier/.test(systemPrompt)
            ? { primary_intent: 'add_block', confidence: 1, entities: {}, requires_clarification: false }
            : { dialogue_response: 'Done.', execution_mode: 'AUTO_EXECUTE', executed_ledger: { ops: [
                { type: 'move_block', block_id: 'Dinner', new_date: FRIDAY, new_start: '19:30', new_end: '20:15' },
                { type: 'create_block', data: { title: 'Gym', date: FRIDAY, start_time: '17:00', end_time: '18:00' } },
            ] } },
    }));
    expect(text(await talk(db, 'I want another gym on Friday, 6 or so'))).toMatch(/move Dinner.*Should I\?$/);
    expect(places(db, 'Dinner')).toEqual([`${FRIDAY} 18:30-19:15`]);
    await talk(db, 'yes');
    expect(places(db, 'Dinner')).toEqual([`${FRIDAY} 19:30-20:15`]);
});

it('Prompt 94: half a time does not end up in the name', async () => {
    const db = setup([]);
    await talk(db, 'add another gym on Friday, maybe 5 or so, whatever fits with my evening');
    expect(callAI).toHaveBeenCalled();
    expect(db.tables.schedule_blocks).toEqual([]);
});

describe('the button', () => {
    it('puts the first back and adds one, with one Undo for both', async () => {
        const db = setup();
        const { message_id } = await talk(db, 'put reading on Friday at 9am');
        const { success, reply } = await tap(db, message_id);
        expect(success).toBe(true);
        expect(places(db)).toEqual([`${TODAY} 17:00-17:45`, `${FRIDAY} 09:00-09:45`]);
        expect(reply.content).toBe("Done. Reading's at 17:00 today, and there's a second one at 09:00 on Friday.");
        const second = db.tables.schedule_blocks.find((b: any) => b.date === FRIDAY);
        expect(second).toMatchObject({ goal_id: 'reading', block_type: 'goal' });

        expect(text(await talk(db, 'undo that'))).toMatch(/^Undone\. .*the second one is off your calendar\.$/);
        expect(places(db)).toEqual([`${FRIDAY} 09:00-09:45`]);
    });

    it('works once', async () => {
        const db = setup();
        const { message_id } = await talk(db, 'put reading on Friday at 9am');
        await tap(db, message_id);
        expect((await tap(db, message_id)).success).toBe(false);
        expect(places(db)).toHaveLength(2);
    });

    it('works in words', async () => {
        const db = setup();
        await talk(db, 'put reading on Friday at 9am', 'add a second one instead');
        expect(places(db)).toEqual([`${TODAY} 17:00-17:45`, `${FRIDAY} 09:00-09:45`]);
    });

    it('gives a missed one its mark back', async () => {
        const db = setup([block('Reading', '08:00', '08:45', { status: 'missed' })]);
        const { message_id } = await talk(db, 'put reading at 7pm');
        expect(places(db)).toEqual([`${TODAY} 19:00-19:45`]);
        await tap(db, message_id);
        expect(db.tables.schedule_blocks.find((b: any) => b.start_time.startsWith('08')).status).toBe('missed');
    });

    it('does nothing when the old place was taken since, or the move was undone', async () => {
        const db = setup();
        const { message_id } = await talk(db, 'put reading on Friday at 9am');
        db.tables.schedule_blocks.push(block('Gym', '17:00', '18:00'));
        expect(await tap(db, message_id)).toMatchObject({ success: false, error: expect.stringContaining("Gym is at 17:00 now") });
        expect(places(db)).toEqual([`${FRIDAY} 09:00-09:45`]);

        const other = setup();
        const moved = await talk(other, 'put reading on Friday at 9am');
        await talk(other, 'undo that');
        expect((await tap(other, moved.message_id)).success).toBe(false);
        expect(places(other)).toEqual([`${TODAY} 17:00-17:45`]);
    });

    it('a meal at that time is in the way, and is not what was meant', async () => {
        const db = setup([block('Reading', '17:00', '17:45'), block('Lunch', '13:00', '14:00', { block_type: 'meal', goal_id: null })]);
        expect(text(await talk(db, 'put reading at 1pm'))).toBe("Lunch's at 13:00. Does 12:15 work?");
    });

    it('is also there after the question about a taken time', async () => {
        const db = setup([block('Reading', '17:00', '17:45'), block('Dentist', '09:00', '10:00', { date: FRIDAY, goal_id: null })]);
        const { message_id, response } = await talk(db, 'put reading on Friday at 9am');
        expect(text({ response })).toBe("Dentist's at 09:00 on Friday. Does 08:15 work?");
        expect(places(db)).toEqual([`${TODAY} 17:00-17:45`]);
        const { reply } = await tap(db, message_id, response.proposed_options[0].id);
        expect(reply.content).toMatch(/^Done\. I moved Reading from today 17:00 to Friday/);
        expect(reply.options.map((o: any) => o.title)).toEqual([SECOND]);
        await tap(db, reply.id);
        expect(places(db)).toHaveLength(2);
    });
});
