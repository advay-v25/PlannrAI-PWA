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
    callAI.mockReset().mockResolvedValue({ success: false, error: 'No AI answered' });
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
        expect(JSON.stringify(callAI.mock.calls.at(-1)[0].messages)).not.toContain('reach the AI');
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
        expect(text(await send(db, 'yes please'))).toBe('Moved Gym to 17:00 tomorrow.');
    });

    it('several at once, one of them fixed: does the others and says which one is left', async () => {
        const db = setup();
        db.tables.schedule_blocks.push(block('class', 'Physics', '15:00', '16:00', { block_type: 'anchor' }));
        ai(db, { ops: ['class', 'gym', 'reading'].map(block_id => ({ type: 'delete_block', block_id })) });
        await send(db, 'physics, gym and reading can all go today, cancel them');
        expect(callAI).toHaveBeenCalledTimes(1);
        expect(replies(db)).toEqual([expect.stringMatching(/Gym and Reading off your calendar.*Physics.*is a fixed commitment/)]);
        expect(db.tables.schedule_blocks.map((b: any) => b.id)).toEqual(['lunch', 'class']);
    });
});

/** What the exam with the real AI showed (Prompt 99 section 4). The cause is fixed, not the sentence. */
describe('what the user wrote counts for more than what the model made of it', () => {
    const at = (db: any, title: string) => db.tables.schedule_blocks.filter((b: any) => b.title === title).map((b: any) => `${b.date} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`);
    const move = (id: string, new_date: string, new_start: string, new_end: string) => ({ type: 'move_block', block_id: id, new_date, new_start, new_end });
    const add = (title: string, date: string, start_time: string, end_time: string) => ({ type: 'create_block', data: { title, date, start_time, end_time } });

    it.each<[string, any, string, string]>([
        ['only another day: the time stays', move('gym', TOMORROW, '13:45', '14:45'), 'can u do gym tmrw insted', `${TOMORROW} 17:00-18:00`],
        ['a block keeps its length', move('gym', TODAY, '18:15', '18:45'), 'gym feels nicer around 18:15', `${TODAY} 18:15-19:15`],
        ['the day that was named', move('gym', '2026-12-27', '17:00', '18:00'), 'gym is on friday now', `${TOMORROW} 17:00-18:00`],
        ['the time that was named', move('gym', TODAY, '15:30', '16:30'), 'gym should go to 6 instead', `${TODAY} 18:00-19:00`],
        ['a bit earlier is half an hour', move('gym', TODAY, '14:00', '15:00'), 'can gym be a bit earlier', `${TODAY} 16:30-17:30`],
    ])('%s', async (_, op, line, place) => {
        const db = setup();
        ai(db, { ops: [op] });
        await send(db, line);
        expect(at(db, 'Gym')).toEqual([place]);
    });

    it('naming it with a day and a time is asking for it', async () => {
        const db = setup();
        ai(db, { ops: [add('Cricket', TOMORROW, '14:00', '16:00')] });
        await send(db, 'cricket on friday 2 to 4 pls');
        expect(at(db, 'Cricket')).toEqual([`${TOMORROW} 14:00-16:00`]);
    });

    it('a time that was her own idea gives way when it is taken; one that was asked for does not', async () => {
        const db = setup();
        ai(db, { ops: [add('Chemistry', TODAY, '17:15', '18:15')] });
        // Nobody said when, so it is an offer
        expect(text(await send(db, 'i need to study chemistry'))).toMatch(/^I'd add Chemistry at \d\d:\d\d today\. Should I\?$/);
        await send(db, 'yes');
        expect(at(db, 'Chemistry')).toHaveLength(1);
        ai(db, { ops: [add('History', TODAY, '17:15', '18:15')] });
        expect(text(await send(db, 'i need to study history, 17:15 maybe'))).toMatch(/^Gym's at 17:00, so I put History at 18:15\./);
        expect(at(db, 'History')).toEqual([`${TODAY} 18:15-19:15`]);
    });

    it('"i meant friday" about what was just added, when the model moves it by itself', async () => {
        const db = setup();
        await send(db, 'add study group today at 2pm');
        const { id } = db.tables.schedule_blocks.at(-1);
        ai(db, { ops: [move(id, TOMORROW, '14:00', '15:00')] });
        await send(db, 'no wait i meant friday');
        expect(at(db, 'Study group')).toEqual([`${TOMORROW} 14:00-15:00`]);
    });

    it.each(['ok good night', 'okay bye', 'ok gn'])('"%s" is not a yes to "Should I?"', async goodbye => {
        const db = setup();
        await send(db, 'add study group today at 2pm');
        const { id } = db.tables.schedule_blocks.at(-1);
        ai(db, { say: 'Want it later?', ops: [move(id, TODAY, '19:00', '20:00')] });
        await send(db, 'my friend is coming over');
        const reply = await send(db, goodbye);
        expect(JSON.stringify(reply)).toMatch(/Good night\. Sleep well\.|See you later\./);
        expect(at(db, 'Study group')).toEqual([`${TODAY} 14:00-15:00`]);
    });

    it('what is left today comes from the calendar, and no AI is asked', async () => {
        const db = setup();
        await send(db, 'add study group today at 2pm');
        callAI.mockClear();
        expect(JSON.stringify(await send(db, 'what do i have left today'))).toMatch(/Study group/i);
        expect(callAI).not.toHaveBeenCalled();
    });

    it.each(['gonna skip study group today', "i'm gonna skip study group today", "i'll skip study group today"])('"%s" takes it off without the model', async said => {
        const db = setup();
        await send(db, 'add study group today at 2pm');
        await send(db, said);
        expect(at(db, 'Study group')).toEqual([]);
    });

    it('"might skip" is not decided', async () => {
        const db = setup();
        await send(db, 'add study group today at 2pm');
        ai(db, { kind: 'chat', say: 'Your call.', ops: [] });
        await send(db, 'i might skip study group today');
        expect(at(db, 'Study group')).toEqual([`${TODAY} 14:00-15:00`]);
    });

    it('"yes cancel it" is a yes to taking it off', async () => {
        const db = setup();
        await send(db, 'add study group today at 2pm');
        const { id } = db.tables.schedule_blocks.at(-1);
        ai(db, { say: 'Fine.', ops: [{ type: 'delete_block', block_id: id }] });
        expect(JSON.stringify(await send(db, 'im too tired for it'))).toContain('Should I?');
        await send(db, 'yes cancel it');
        expect(at(db, 'Study group')).toEqual([]);
    });

    describe('a yes to her advice', () => {
        const talk = async (reply: string, { question = 'should i skip study group then?', yes = 'yes', change = (_: any) => {} } = {}) => {
            const db = setup();
            await send(db, 'add study group today at 2pm');
            const block = db.tables.schedule_blocks.at(-1);
            change(block);
            ai(db, { kind: 'chat', say: reply, ops: [] });
            await send(db, question);
            ai(db, { say: 'Done.', ops: [{ type: 'delete_block', block_id: block.id }] });
            return { db, answer: JSON.stringify(await send(db, yes)) };
        };

        it.each(["If you're drained, it's better to rest. You can always catch up on it tomorrow.", 'Yes, skip it today.'])('"%s": it is done, with Undo', async reply => {
            const { db, answer } = await talk(reply);
            expect(at(db, 'Study group')).toEqual([]);
            expect(answer).toContain('off your calendar');
            expect(answer).not.toContain('Should I?');
        });

        it.each<[string, string, any]>([
            ['she did not agree', "No, go. You'll feel better.", {}],
            ['she agreed to half of it', 'Skip it, or at least do half an hour.', {}],
            ['the block is locked', 'Yes, skip it today.', { change: (b: any) => { b.is_locked = true; } }],
            ['it was only heard', 'Yes, skip it today.', { yes: 'ok' }],
            ['nothing was asked', 'Yes, rest. Skip what you can.', { question: 'im so tired today' }],
            ['another day was meant', 'Yes, skip it.', { question: 'should i skip study group tomorrow?' }],
        ])('nothing changes when %s', async (_, reply, options) => {
            expect(at((await talk(reply, options)).db, 'Study group')).toEqual([`${TODAY} 14:00-15:00`]);
        });
    });

    it.each([['tomorrow, in the evening', 1], ['and tomorrow too', 2]])('"%s" after an addition leaves %i of them', async (said, n) => {
        const db = setup();
        await send(db, 'add study group today at 2pm');
        ai(db, { ops: [add('Study group', TOMORROW, '20:00', '21:00')] });
        await send(db, said);
        expect(at(db, 'Study group')).toHaveLength(n);
    });

    it('a time alone does not offer to remove what is not there at that time', async () => {
        const db = setup();
        await send(db, 'add study group today at 2pm');
        const { id } = db.tables.schedule_blocks.at(-1);
        ai(db, { ops: [{ type: 'delete_block', block_id: id }], say: 'Done.' });
        expect(JSON.stringify(await send(db, 'my friend comes around 8'))).toContain('Your calendar stays as it is.');
        expect(at(db, 'Study group')).toEqual([`${TODAY} 14:00-15:00`]);
    });

    it('"actually no, tomorrow" is the same', async () => {
        const db = setup();
        await send(db, 'add study group today at 2pm');
        const { id } = db.tables.schedule_blocks.at(-1);
        ai(db, { ops: [move(id, TOMORROW, '14:00', '15:00')] });
        await send(db, 'actually no, tomorrow');
        expect(at(db, 'Study group')).toEqual([`${TOMORROW} 14:00-15:00`]);
    });

    it('"i meant friday" moves what was just added', async () => {
        const db = setup();
        await send(db, 'add study group today at 2pm');
        ai(db, { ops: [add('Study group', TOMORROW, '14:00', '15:00')] });
        await send(db, 'no wait i meant friday');
        expect(at(db, 'Study group')).toEqual([`${TOMORROW} 14:00-15:00`]);
    });

    it('taking it off and adding it elsewhere is one move', async () => {
        const db = setup();
        ai(db, { ops: [{ type: 'delete_block', block_id: 'gym' }, add('Gym', TOMORROW, '17:00', '18:00')] });
        expect(text(await send(db, 'i cant make it to gym today, do it tomorrow'))).toMatch(/^Moved Gym/);
        expect(db.tables.schedule_blocks.find((b: any) => b.title === 'Gym').id).toBe('gym');
    });

    it('what is there already is not added twice', async () => {
        const db = setup();
        ai(db, { ops: [add('Gym', TODAY, '17:00', '18:00')] });
        expect(text(await send(db, 'one hour is enough for gym'))).toBe("Gym's already at 17:00 today.");
        expect(at(db, 'Gym')).toHaveLength(1);
    });

    it('"and tomorrow" goes on with the message before', async () => {
        const db = setup();
        db.tables.schedule_blocks.push(block('r2', 'Reading', '20:00', '21:00', { date: TOMORROW }));
        await send(db, 'remove reading today');
        ai(db, { ops: [{ type: 'delete_block', block_id: 'r2' }] });
        await send(db, 'and tomorrow');
        expect(at(db, 'Reading')).toEqual([]);
    });

    it('"yes cancel it" after talking about it is for the AI, and "yes put it back" undoes', async () => {
        const db = setup();
        ai(db, { kind: 'chat', say: 'Skip it and rest.' }, { ops: [{ type: 'delete_block', block_id: 'gym' }] });
        await send(db, 'maybe skip gym then?');
        await send(db, 'yes cancel it');
        expect(at(db, 'Gym')).toEqual([]);
        await send(db, 'yes put it back');
        expect(at(db, 'Gym')).toEqual([`${TODAY} 17:00-18:00`]);
    });

    it('"there" is a place in the chat, and not part of a name', async () => {
        const db = setup();
        ai(db, { ops: [add('Movie', TOMORROW, '18:00', '19:00')] });
        await send(db, 'ok put a movie there at 6');
        expect(callAI).toHaveBeenCalledTimes(1);
        expect(at(db, 'Movie there')).toEqual([]);
    });

    it('a day that has to be fixed is not emptied', async () => {
        const db = setup();
        ai(db, { ops: [{ type: 'delete_block', block_id: 'gym' }, { type: 'delete_block', block_id: 'reading' }] });
        expect(text(await send(db, 'my whole day got messed up can you fix it'))).toBe("I'd redo the rest of today. Should I?");
        expect(db.tables.schedule_blocks).toHaveLength(3);
    });

    it('"maybe skip gym then?" is a question, and "yes cancel it" after a removal agrees with it', async () => {
        const db = setup();
        ai(db, { ops: [{ type: 'delete_block', block_id: 'gym' }] });
        expect(text(await send(db, 'maybe skip gym then?'))).toBe("I'd take Gym off your calendar. Should I?");
        await send(db, 'yes');
        expect(at(db, 'Gym')).toEqual([]);
        expect(text(await send(db, 'yes cancel it'))).toBe("Gym's off already.");
        expect(at(db, 'Gym')).toEqual([]);
    });

    it('a short answer to a question in talk belongs to what they said before', async () => {
        const db = setup();
        ai(db, { kind: 'chat', say: 'How long, and today or tomorrow?' }, { ops: [add('Chemistry', TODAY, '18:00', '19:00')] });
        await send(db, 'i need to study chemistry');
        await send(db, 'today, after gym');
        expect(at(db, 'Chemistry')).toEqual([`${TODAY} 18:15-19:15`]);
    });

    it('"nah leave it where it was" puts it back', async () => {
        const db = setup();
        await send(db, 'move gym to 18:00');
        expect(at(db, 'Gym')).toEqual([`${TODAY} 18:00-19:00`]);
        expect(text(await send(db, 'nah leave it where it was'))).toMatch(/^Undone/);
        expect(at(db, 'Gym')).toEqual([`${TODAY} 17:00-18:00`]);
    });

    it('what they did is ticked off, and what they no longer need is taken off', async () => {
        let db = setup();
        ai(db, { ops: [{ type: 'delete_todo', todo_id: 'milk' }] });
        await send(db, 'i bought the milk');
        expect(db.tables.todos).toMatchObject([{ id: 'milk', is_completed: true }]);
        db = setup();
        ai(db, { ops: [{ type: 'delete_todo', todo_id: 'milk' }] });
        await send(db, 'i dont need the milk thing on my list anymore');
        expect(db.tables.todos).toEqual([]);
    });

    it('a commitment with hours nobody named is not made up', async () => {
        const db = setup();
        ai(db, { say: 'Got it.', ops: [{ op: 'create_anchor', title: 'College', payload: { title: 'College', start_time: '09:00', end_time: '15:00', days_of_week: [1] } }] });
        expect(text(await send(db, 'i go back to college on monday'))).toMatch(/^From when to when is College/);
    });

    it('"the thing" asks between everything that is still to come', async () => {
        expect(text(await send(setup(), 'move the thing'))).toBe('Which one, Gym at 17:00 or Reading at 20:00?');
    });

    it('the length is not lost, nor a part of the name', async () => {
        const db = setup();
        await send(db, 'add an hour of maths tomorrow at 5pm for it');
        expect(at(db, 'Maths')).toEqual([`${TOMORROW} 17:00-18:00`]);
    });
});
