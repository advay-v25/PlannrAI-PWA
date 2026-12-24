/** Prompt 61 §3: "thanks" is answered at once, and "my next block" is the next one. */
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
const NOON = '2026-12-24T06:30:00Z'; // 12:00 in Kolkata

const block = (title: string, start: string, end: string, extra: any = {}) => ({
    id: title, user_id: 'u1', title, date: TODAY, start_time: `${start}:00`, end_time: `${end}:00`,
    block_type: 'goal', status: 'planned', goal_id: title.toLowerCase(), checklist: null, ...extra,
});
const gymAndReading = () => [block('Gym', '14:00', '15:00'), block('Reading', '20:00', '21:00')];
const dinner = () => block('Dinner', '19:00', '20:00', { block_type: 'meal', goal_id: null });
const setup = (blocks = gymAndReading(), extra: any = {}) => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Aarav Aher', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0 }],
    goals: ['Gym', 'Reading'].map(title => ({ id: title.toLowerCase(), user_id: 'u1', status: 'active', title, pillar: 'body', minutes_per_day: 60, preferred_windows: null })),
    schedule_blocks: blocks, coach_messages: [], coach_conversations: [], todos: [], ...extra,
});

/** Sends each message through the real route, one conversation, and returns Donna's last reply. */
async function talk(db: any, ...lines: string[]) {
    let res: any;
    for (const line of lines) {
        res = await (await (message as any)({ supabase: db, user: { id: 'u1' } }, { message: line })).json();
        jest.setSystemTime(Date.now() + 1000);
    }
    return res;
}
const where = (db: any, title: string) => {
    const b = db.tables.schedule_blocks.find((x: any) => x.title === title);
    return b && `${b.date} ${b.start_time.slice(0, 5)}`;
};
const questions = (db: any) => db.tables.coach_messages.filter((m: any) => ['ask', 'propose'].includes(m.mode)).length;
const text = (res: any) => res.response.dialogue_response;
const pending = (db: any) => db.tables.coach_conversations[0].metadata.pending;

/** The model's reply to the schedule prompt, and its reading of the message. */
const model = (intent: string, ...replies: any[]) => callAI.mockImplementation(async ({ systemPrompt }: any) => (
    /intent classifier/.test(systemPrompt)
        ? { success: true, data: { primary_intent: intent, confidence: 1, entities: {}, requires_clarification: false } }
        : { success: true, data: replies.length > 1 ? replies.shift() : replies[0] }));

beforeEach(() => {
    jest.useFakeTimers({ now: new Date(NOON), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
    callAI.mockReset().mockResolvedValue({ success: false });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });


describe('a thank you', () => {
    it.each(['thanks', 'ok thanks', 'great', 'cool', 'perfect', 'Thank you so much!', 'perfect, thanks', 'great 👍', 'thanks Donna'])('"%s" is answered at once', async line => {
        const db = setup();
        const res = await talk(db, 'move gym to 19:00', line);
        expect(text(res)).toBe('Any time.');
        expect(res.changed).toBe(false);
        expect(where(db, 'Gym')).toBe(`${TODAY} 19:00`);
        expect(callAI).not.toHaveBeenCalled();
        // The change before it can still be taken back
        expect(text(await talk(db, 'undo that'))).toBe("Undone. Gym's back at 14:00.");
    });

    it('is not a choice while a question is open', async () => {
        const db = setup();
        model('general_chat', { response: 'Take your pick.' });
        const res = await talk(db, 'move gym', 'ok thanks');
        expect(text(res)).not.toBe('Any time.');
        expect(callAI).toHaveBeenCalled();
        expect(where(db, 'Gym')).toBe(`${TODAY} 14:00`);
    });

    it('is left to the model after a question that was only put in words', async () => {
        const db = setup();
        await talk(db, 'move gym to 19:00');
        Object.assign(db.tables.coach_messages.at(-1), { content: 'Want me to look at tomorrow too?' });
        await talk(db, 'great');
        expect(callAI).toHaveBeenCalled();
    });

    it.each(['great, now cancel gym', 'cool idea about reading', 'thanks but gym was fine where it was'])('"%s" says more than thanks', async line => {
        const res = await talk(setup(), 'move gym to 19:00', line);
        expect(text(res)).not.toBe('Any time.');
    });
});

describe('the next block', () => {
    // Running now, fixed, or done: none of them is next
    const day = () => [
        block('Physics', '11:30', '12:30'), block('Lunch', '12:30', '13:00', { block_type: 'meal' }),
        block('Chess', '13:00', '13:30', { status: 'done' }), ...gymAndReading(),
    ];

    it.each([
        ['move my next block to 17:00', `${TODAY} 17:00`],
        ['push the next one back an hour', `${TODAY} 15:00`],
        ["move what's next to tomorrow at 9am", `${TOMORROW} 09:00`],
        ['can you move my next session to 5pm please', `${TODAY} 17:00`],
        ['move my next block to next Friday at 10am', `${TOMORROW} 10:00`],
        ["I'm tired, move the next one to 17:00", `${TODAY} 17:00`],
    ])('%s', async (line, expected) => {
        const db = setup(day());
        await talk(db, line);
        expect(where(db, 'Gym')).toBe(expected);
        expect(where(db, 'Physics')).toBe(`${TODAY} 11:30`);
        expect(where(db, 'Reading')).toBe(`${TODAY} 20:00`);
        expect(questions(db)).toBe(0);
        expect(callAI).not.toHaveBeenCalled();
    });

    it('"move my next block" only asks when', async () => {
        const db = setup(day());
        expect(text(await talk(db, 'move my next block'))).toBe("That's Gym, 14:00 to 15:00. When should I move it to?");
        await talk(db, '17:00');
        expect(where(db, 'Gym')).toBe(`${TODAY} 17:00`);
        expect(callAI).not.toHaveBeenCalled();
    });

    it.each(['cancel the next one', 'cancel my next block', "skip what's next", 'cancel the next one today'])('%s', async line => {
        const db = setup(day());
        expect(text(await talk(db, line))).toBe("Done. Gym's off your calendar.");
        expect(db.tables.schedule_blocks.map((b: any) => b.title)).toEqual(['Physics', 'Lunch', 'Chess', 'Reading']);
        expect(callAI).not.toHaveBeenCalled();
    });

    it.each([['cancel the next one', 'cancel'], ['move my next block to 5pm', 'move']])('nothing left today: %s', async (line, verb) => {
        const db = setup([...day().slice(0, 3), block('Gym', '08:00', '09:00', { date: TOMORROW })]);
        expect(text(await talk(db, line))).toBe(`There's nothing left today that I can ${verb}.`);
        expect(where(db, 'Gym')).toBe(`${TOMORROW} 08:00`);
        expect(callAI).not.toHaveBeenCalled();
    });

    it.each(['cancel the next one tomorrow', 'cancel next Friday', 'cancel next week', 'cancel the next two blocks', 'cancel the next one after gym',
        "I'm behind on reading, cancel the next one"])('"%s" is about something else', async line => {
        const db = setup(day());
        await talk(db, line);
        expect(db.tables.schedule_blocks).toHaveLength(5);
        expect(callAI).toHaveBeenCalled();
    });

    it('"move gym to next Friday" is still about gym', async () => {
        const db = setup([block('Reading', '13:00', '14:00'), block('Gym', '16:00', '17:00')]);
        await talk(db, 'move gym to next Friday');
        expect(where(db, 'Gym')).toBe(`${TOMORROW} 16:00`);
        expect(where(db, 'Reading')).toBe(`${TODAY} 13:00`);
    });
});
