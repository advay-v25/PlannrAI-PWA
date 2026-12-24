/** Prompt 62: she answers to the name the user chose. */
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
const setup = (name: string | null, blocks = gymAndReading(), extra: any = {}) => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Aarav Aher', bio_data: name ? { coach_name: name } : {}, timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0 }],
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



const titles = (db: any) => db.tables.schedule_blocks.map((b: any) => b.title).sort();
const saved = (db: any) => db.tables.coach_messages.filter((m: any) => m.role === 'user').map((m: any) => m.content);

describe.each(['Max', 'J.A.R.V.I.S.', 'प्रिया', "D'Arcy", 'Mary Ann', 'Donna'])('a coach called %s', name => {
    it.each([
        ['NAME, move reading to 5pm', `${TODAY} 17:00`],
        ['NAME move reading to 5pm', `${TODAY} 17:00`],
        ['hey NAME, can you move reading to 5pm', `${TODAY} 17:00`],
        ['ok NAME move reading to 5pm', `${TODAY} 17:00`],
        ['move reading to 5pm, NAME', `${TODAY} 17:00`],
        ['move reading to 5pm, NAME!', `${TODAY} 17:00`],
        ['move reading to 5pm, thanks NAME', `${TODAY} 17:00`],
    ])('%s', async (line, expected) => {
        const db = setup(name);
        await talk(db, line.replace('NAME', name));
        expect(where(db, 'Reading')).toBe(expected);
        expect(callAI).not.toHaveBeenCalled();
        // Saved as it was typed
        expect(saved(db)).toEqual([line.replace('NAME', name)]);
    });

    it('cancel, then thanks', async () => {
        const db = setup(name);
        await talk(db, `hey ${name} cancel gym today`);
        expect(titles(db)).toEqual(['Reading']);
        expect(text(await talk(db, `thanks ${name}`))).toBe('Any time.');
        expect(text(await talk(db, `Thank you so much ${name}!`))).toBe('Any time.');
        expect(callAI).not.toHaveBeenCalled();
    });

    it('an answer', async () => {
        const db = setup(name);
        await talk(db, 'move gym', `17:00, ${name}`);
        expect(where(db, 'Gym')).toBe(`${TODAY} 17:00`);
        await talk(db, `undo that, ${name}`);
        expect(where(db, 'Gym')).toBe(`${TODAY} 14:00`);
        expect(callAI).not.toHaveBeenCalled();
    });

    it('someone of the same name is kept', async () => {
        const db = setup(name);
        await talk(db, `add call with ${name} at 5pm`);
        expect(titles(db)).toContain(`Call with ${name}`);
        await talk(db, `add lunch with ${name}`, `remind me to say thanks ${name}`);
        expect(db.tables.todos.map((t: any) => t.title)).toEqual([`Lunch with ${name}`, `Say thanks ${name}`].map(t => t.replace(/\.$/, '')));
    });
});

describe('the name', () => {
    it('is matched in any case, and without its last full stop', async () => {
        for (const [name, said] of [['Max', 'max'], ['Max', 'MAX'], ['J.A.R.V.I.S.', 'j.a.r.v.i.s']]) {
            const db = setup(name);
            await talk(db, `${said}, move reading to 5pm`);
            expect(where(db, 'Reading')).toBe(`${TODAY} 17:00`);
        }
        expect(callAI).not.toHaveBeenCalled();
    });

    it('Donna still works after a rename', async () => {
        const db = setup('Max');
        await talk(db, 'Donna, move reading to 5pm', 'thanks Donna');
        expect(where(db, 'Reading')).toBe(`${TODAY} 17:00`);
        expect(callAI).not.toHaveBeenCalled();
    });

    it('is given to the model as it was typed', async () => {
        await talk(setup('Max'), 'Max, how is my week looking');
        expect(JSON.stringify(callAI.mock.calls)).toContain('Max, how is my week looking');
    });

    it.each(['Maxine, cancel gym today', "Max's cancel gym today", 'Max is ill, cancel gym today', 'max-effort cancel gym'])('"%s" does not address Max', async line => {
        const db = setup('Max');
        await talk(db, line);
        expect(titles(db)).toEqual(['Gym', 'Reading']);
        expect(callAI).toHaveBeenCalled();
    });

    it('is left alone when a block or to-do starts with it', async () => {
        const both = [block('Gym', '14:00', '15:00'), block('Reading', '14:30', '15:30')];
        const db = setup('Gym', both);
        expect(text(await talk(db, 'move my 2:45pm to 19:00'))).toBe('Which one, Gym at 14:00 or Reading at 14:30?');
        await talk(db, 'gym');
        expect(where(db, 'Gym')).toBe(`${TODAY} 19:00`);
        await talk(db, 'cancel gym today');
        expect(titles(db)).toEqual(['Reading']);
        expect(callAI).not.toHaveBeenCalled();

        const other = setup('Max', gymAndReading(), { todos: [{ id: 't', user_id: 'u1', title: 'Max birthday present', is_completed: false }] });
        await talk(other, 'Max, cancel gym today');
        expect(titles(other)).toEqual(['Gym', 'Reading']);
    });

    it.each([['Mark', 'mark gym as done', 'done'], ['Will', 'will you move gym to 17:00', '17:00']])('%s: "%s" is a request', async (name, line, expected) => {
        const db = setup(name);
        await talk(db, line);
        const gym = db.tables.schedule_blocks.find((b: any) => b.title === 'Gym');
        expect([gym.status, gym.start_time.slice(0, 5)]).toContain(expected);
        expect(callAI).not.toHaveBeenCalled();
    });
});
