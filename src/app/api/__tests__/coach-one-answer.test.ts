/** Prompt 99: one call, and one message has one answer. */
import { fakeSupabase } from '@/test-utils/fake-supabase';
import { coachAnswer, type Says } from '@/test-utils/coach-ai';

jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => data,
    apiError: (error: any) => ({ error }),
}));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { NO_AI } from '@/lib/coach/no-ai';
import { replyIdOf } from '@/lib/coach/messages';
import { POST as message } from '../coach/message/route';

const TODAY = '2026-12-24', TOMORROW = '2026-12-25';
const ID = '11111111-1111-4111-8111-111111111111';
const block = (id: string, title: string, start: string, end: string, extra: any = {}) =>
    ({ id, user_id: 'u1', title, date: TODAY, start_time: `${start}:00`, end_time: `${end}:00`, block_type: 'goal', status: 'planned', goal_id: null, ...extra });
const setup = () => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Sam Example', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0 }],
    goals: [], coach_messages: [], coach_conversations: [],
    todos: [{ id: 'milk', user_id: 'u1', title: 'Buy milk', is_completed: false }],
    schedule_blocks: [block('gym', 'Gym', '17:00', '18:00'), block('reading', 'Reading', '20:00', '21:00'), block('lunch', 'Lunch', '13:00', '13:45', { block_type: 'meal' })],
});
const send = async (db: any, line: string, message_id?: string) => {
    const res = await (await (message as any)({ supabase: db, user: { id: 'u1' } }, { message: line, message_id })).json();
    jest.setSystemTime(Date.now() + 1000);
    return res;
};
const text = (res: any) => res.response.dialogue_response;
const ai = (db: any, ...answers: Array<Says | null>) => callAI.mockImplementation(async (request: any) => {
    const next = answers.length > 1 ? answers.shift()! : answers[0];
    return next ? coachAnswer(request, next, db) : { success: false, error: 'No AI answered' };
});
const replies = (db: any) => db.tables.coach_messages.filter((m: any) => m.role === 'assistant').map((m: any) => m.content);

beforeEach(() => {
    jest.useFakeTimers({ now: new Date(`${TODAY}T06:30:00Z`), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] }); // 12:00
    callAI.mockReset();
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

// Pieces of words used to decide these, before the AI saw them
it.each([
    'my friend moved to delhi', "i didn't sleep well", 'i miss my friends', 'what did i miss yesterday', 'i go back to college on monday',
    'what should i do about my maths exam next week', "what's the weather like now", 'gym was too easy today', 'this is too much fun',
    'i feel tired but i still want to do gym',
])('"%s" goes to the AI as it is, in one call, and changes nothing', async line => {
    const db = setup();
    const before = structuredClone(db.tables.schedule_blocks);
    ai(db, { kind: 'chat', say: 'I hear you.', ops: [{ type: 'delete_block', block_id: 'gym' }] });
    expect(text(await send(db, line))).toBe('I hear you.');
    expect(callAI).toHaveBeenCalledTimes(1);
    expect(callAI.mock.calls[0][0].prompt).toBe(line);
    expect(db.tables.schedule_blocks).toEqual(before);
});

describe('one message, one answer', () => {
    it('the id of the answer follows from the id of the message', async () => {
        expect(replyIdOf(ID)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(replyIdOf(ID)).toBe(replyIdOf(ID));
        const db = setup();
        ai(db, { kind: 'chat', say: 'Hi.' });
        expect((await send(db, 'hello there you', ID)).message_id).toBe(replyIdOf(ID));
    });

    it('a second answer is refused by the database, and the first is handed over', async () => {
        const db = setup();
        callAI.mockImplementation(async (request: any) => {
            // Another server was a moment earlier
            db.tables.coach_messages.push({ id: replyIdOf(ID), user_id: 'u1', conversation_id: 'x', role: 'assistant', intent: 'chat', content: 'First.', created_at: new Date().toISOString() });
            return coachAnswer(request, { kind: 'chat', say: 'Second.' });
        });
        expect(text(await send(db, 'hello there you', ID))).toBe('First.');
        expect(replies(db)).toEqual(['First.']);
    });

    it('sent again after no AI answered: the new answer takes the place of the old', async () => {
        const db = setup();
        ai(db, null);
        expect(text(await send(db, 'some time for my essay', ID))).toBe(NO_AI);
        ai(db, { kind: 'chat', say: 'Saturday is quiet.' });
        expect(text(await send(db, 'some time for my essay', ID))).toBe('Saturday is quiet.');
        expect(db.tables.coach_messages.map((m: any) => m.content)).toEqual(['some time for my essay', 'Saturday is quiet.']);
        expect(JSON.stringify(callAI.mock.calls.at(-1)[0].messages)).not.toContain('think freely');
        // And once there is a real one, that is it
        expect(text(await send(db, 'some time for my essay', ID))).toBe('Saturday is quiet.');
        expect(callAI).toHaveBeenCalledTimes(2);
    });

    it('when nobody waits any more, nothing is changed or saved', async () => {
        const db = setup();
        callAI.mockImplementation(async (request: any) => {
            jest.setSystemTime(Date.now() + 33_000);
            return coachAnswer(request, { say: 'Done.', ops: [{ type: 'move_block', block_id: 'gym', new_date: TODAY, new_start: '18:00', new_end: '19:00' }] }, db);
        });
        expect(await send(db, 'gym feels nicer around 6', ID)).toMatchObject({ success: false, stopped: true });
        expect(db.tables.schedule_blocks[0].start_time).toBe('17:00:00');
        expect(replies(db)).toEqual([]);
    });
});

describe('what the model wants is held to the message', () => {
    it('a block that does not exist: says so, and changes nothing', async () => {
        const db = setup();
        ai(db, { say: 'Moved Yoga.', ops: [{ type: 'move_block', block_id: 'yoga', new_date: TODAY, new_start: '18:00', new_end: '19:00' }] });
        expect(text(await send(db, 'could yoga be a bit after 6 maybe'))).toMatch(/can't find that/);
    });

    it('a yes takes over what the question said', async () => {
        const db = setup();
        ai(db, { kind: 'chat', say: 'Rough night. Want me to move Gym to tomorrow at 17:00?' }, { say: 'Done.', ops: [{ type: 'move_block', block_id: 'gym', new_date: TOMORROW, new_start: '17:00', new_end: '18:00' }] });
        await send(db, 'i slept so badly');
        expect(text(await send(db, 'yes please'))).toBe('Done. I moved Gym from today 17:00 to tomorrow, 17:00.');
    });

    it('several at once that hit something fixed: one more try, which nobody sees', async () => {
        const db = setup();
        db.tables.schedule_blocks.push(block('class', 'Physics', '15:00', '16:00', { block_type: 'anchor' }));
        const tidy: Says = { say: 'Done.', ops: [{ type: 'delete_block', block_id: 'gym' }, { type: 'delete_block', block_id: 'reading' }] };
        ai(db, { say: 'Done.', ops: [{ type: 'delete_block', block_id: 'class' }, { type: 'delete_block', block_id: 'gym' }] }, tidy);
        await send(db, 'physics, gym and reading can all go today, cancel them');
        expect(callAI).toHaveBeenCalledTimes(2);
        expect(replies(db)).toHaveLength(1);
        expect(db.tables.schedule_blocks.map((b: any) => b.id)).toEqual(['lunch', 'class']);
    });
});
