/** Prompt 60: a message is either understood completely, or it goes to the model. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => data,
    apiError: (error: any) => ({ error }),
}));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { POST as message } from '../coach/message/route';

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

const withTomorrow = () => [...both(), block('Gym', '14:00', '15:00', { id: 'Gym 2', date: TOMORROW })];

describe('not all of it understood: nothing changes, and the model gets the whole message', () => {
    it.each([
        // the table
        'remove the last 30 minutes of gym', 'drop reading to 30 minutes', 'skip the first half of reading',
        'skip gym tomorrow not today', 'could I cancel gym today and do it tomorrow instead', 'cancel gym today? or should I keep it',
        'cancel gym and reading today', 'I finished gym today and reading', 'move gym today to 5pm and reading to 6pm',
        'move gym today to 17:30 and shorten it to 30 min', 'I finished half of reading', 'I did 30 minutes of gym today',
        'schedule is too full', 'Schedule looks packed today',
        // the same idea in other words
        'cancel most of gym', 'cancel gym from 14:30', 'cancel gym until 14:30', 'cancel gym at 6pm', 'cancel gym tonight',
        'cancel gym instead of reading', 'cancel gym, reading is enough', "I'm behind on reading, cancel gym", 'cancel gym but keep the shower',
        'move gym to 5pm for 30 min', 'move gym to 5pm or 6pm', 'move gym to 5pm with Sam', 'move gym earlier', 'move gym to 31/2',
        "schedule's a mess", 'the schedule feels heavy, schedule seems wrong',
    ])('%s', async line => {
        const db = setup(withTomorrow());
        const before = structuredClone([db.tables.schedule_blocks, db.tables.todos]);
        const seen = model(db);
        await talk(db, line);
        expect(seen.length).toBeGreaterThan(0);
        for (const state of seen) expect(state).toEqual(before);
        expect([db.tables.schedule_blocks, db.tables.todos]).toEqual(before);
    });
});

describe('understood completely: no model', () => {
    it.each([
        ['delay gym today by 15', 'Gym', `${TODAY} 14:15-15:15`],
        ['delay gym by 15 min', 'Gym', `${TODAY} 14:15-15:15`],
        ['push gym an hour', 'Gym', `${TODAY} 15:00-16:00`],
        ['postpone gym half an hour please', 'Gym', `${TODAY} 14:30-15:30`],
        ['bring gym forward by 30 minutes', 'Gym', `${TODAY} 13:30-14:30`],
        ['move reading to 25 Dec', 'Reading', `${TOMORROW} 20:00-21:00`],
        ['move reading to Dec 25 at 5pm', 'Reading', `${TOMORROW} 17:00-18:00`],
        ['move reading to 25th December', 'Reading', `${TOMORROW} 20:00-21:00`],
        ['move reading to the 26th', 'Reading', '2026-12-26 20:00-21:00'],
        ['move reading to the 3rd', 'Reading', '2027-01-03 20:00-21:00'],
        ['move reading to 28/12', 'Reading', '2026-12-28 20:00-21:00'],
        ['move reading to 3/1 at 18:00', 'Reading', '2027-01-03 18:00-19:00'],
        ['skip gym today because I was sick', 'Gym', undefined],
        ["I'm exhausted, cancel gym please", 'Gym', undefined],
        ['remove gym from my calendar', 'Gym', undefined],
        ['cancel my 2pm gym session today', 'Gym', undefined],
        ['can I skip reading tonight?', 'Reading', undefined],
        ['I have a call at 2pm so move gym to 17:00', 'Gym', `${TODAY} 17:00-18:00`],
        ['replace gym with a walk today', 'Walk', `${TODAY} 14:00-15:00`],
        ['book me a haircut on saturday', 'Haircut', expect.stringMatching(/^2026-12-26 /)],
    ])('%s', async (line, title, expected) => {
        const db = setup();
        await talk(db, line);
        expect(callAI).not.toHaveBeenCalled();
        expect(at(db, title as string)).toEqual(expected);
        expect(db.tables.schedule_blocks).toHaveLength(expected === undefined ? 1 : title === 'Haircut' ? 3 : 2);
    });

    it('a shift past midnight changes the day, both ways', async () => {
        const db = setup([block('Study', '00:30', '01:00', { date: '2026-12-26' })]);
        await talk(db, 'bring study forward by an hour');
        expect(at(db, 'Study')).toBe(`${TOMORROW} 23:30-23:59`);
    });
});

describe('a time in the reason is when the user is busy', () => {
    const times = (res: any) => (res.response.proposed_options || []).map((o: any) => o.ledger.ops.at(-1));
    it.each([
        ['I have a call at 3, move gym today', '15:00', '16:00'],
        ['move gym today, I have a meeting from 5 to 6', '17:00', '18:00'],
        ["I've got class till 4, move gym today", '00:00', '16:00'],
        ['move gym today, I have a meeting from 2 to 4', '14:00', '16:00'],
    ])('%s', async (line, from, to) => {
        const db = setup();
        const res = await talk(db, line);
        expect(callAI).not.toHaveBeenCalled();
        const moves = [...times(res), ...db.tables.schedule_blocks.filter((b: any) => b.title === 'Gym' && b.start_time !== '14:00:00')
            .map((b: any) => ({ new_date: b.date, new_start: b.start_time.slice(0, 5), new_end: b.end_time.slice(0, 5) }))];
        expect(moves.length).toBeGreaterThan(0);
        for (const m of moves.filter(m => m.new_date === TODAY)) expect(m.new_end <= from || m.new_start >= to).toBe(true);
    });
});

describe('questions and undo', () => {
    it.each(['is tomorrow better?', 'is 9 free?', 'would Friday work?'])('"%s" is not a choice', async line => {
        const db = setup();
        await talk(db, 'move reading');
        const seen = model(db, { dialogue_response: 'Tomorrow is fine too.', execution_mode: 'AUTO_EXECUTE', executed_ledger: null });
        await talk(db, line);
        expect(seen.length).toBeGreaterThan(0);
        expect(at(db, 'Reading')).toBe(`${TODAY} 20:00-21:00`);
        // The options are still open
        await talk(db, 'the first one');
        expect(at(db, 'Reading')).not.toBe(`${TODAY} 20:00-21:00`);
    });

    it.each([['how about 5pm?', `${TODAY} 17:00-18:00`], ['what about Friday at 5pm?', `${TOMORROW} 17:00-18:00`]])('"%s" still is', async (line, expected) => {
        const db = setup();
        await talk(db, 'move reading', line);
        expect(at(db, 'Reading')).toBe(expected);
    });

    it('"reverse the order" does not undo', async () => {
        const db = setup();
        await talk(db, 'move reading to 5pm');
        const seen = model(db);
        await talk(db, 'reverse the order of gym and reading');
        expect(seen.length).toBeGreaterThan(0);
        expect(at(db, 'Reading')).toBe(`${TODAY} 17:00-18:00`);
        await talk(db, 'reverse that');
        expect(at(db, 'Reading')).toBe(`${TODAY} 20:00-21:00`);
    });
});

describe('with the model', () => {
    it('shortens', async () => {
        for (const op of [
            { type: 'update_block', block_id: 'Gym', changes: { end_time: '14:30' } },
            { type: 'move_block', block_id: 'Gym', new_date: TODAY, new_start: '14:00', new_end: '14:30' },
        ]) {
            const db = setup();
            model(db, does(op));
            await talk(db, 'remove the last 30 minutes of gym');
            expect(at(db, 'Gym')).toBe(`${TODAY} 14:00-14:30`);
        }
    });

    it('removes both', async () => {
        const db = setup();
        model(db, does({ type: 'delete_block', block_id: 'Gym' }, { type: 'delete_block', block_id: 'Reading' }), 'delete_block');
        await talk(db, 'cancel gym and reading today');
        expect(db.tables.schedule_blocks).toEqual([]);
    });

    it('moves it to tomorrow', async () => {
        const db = setup();
        model(db, does({ type: 'move_block', block_id: 'Gym', new_date: TOMORROW, new_start: '14:00', new_end: '15:00' }));
        await talk(db, 'could I cancel gym today and do it tomorrow instead');
        expect(at(db, 'Gym')).toBe(`${TOMORROW} 14:00-15:00`);
    });

    it.each([
        ['remove the last 30 minutes of gym', { type: 'delete_block', block_id: 'Gym' }, "I'd take Gym off your calendar. Should I?"],
        ['skip gym tomorrow not today', { type: 'delete_block', block_id: 'Gym' }, "I'd take Gym off your calendar. Should I?"],
        ['I did 30 minutes of gym today', { type: 'update_block', block_id: 'Gym', changes: { status: 'done' } }, "I'd mark Gym as done. Should I?"],
    ])('"%s": checks before doing more than was said', async (line, op, said) => {
        const db = setup(withTomorrow());
        const before = structuredClone(db.tables.schedule_blocks);
        model(db, does(op));
        expect(text(await talk(db, line))).toBe(said);
        expect(db.tables.schedule_blocks).toEqual(before);
    });
});
