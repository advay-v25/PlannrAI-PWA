/** Prompt 57 §8: do it when it is clear, ask once when it is not, remember what was asked. */
import { fakeSupabase } from '@/test-utils/fake-supabase';
import { coachAnswer, type Says } from '@/test-utils/coach-ai';

jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => data,
    apiError: (error: any) => ({ error }),
}));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { POST as message } from '../coach/message/route';
import { POST as quickAction } from '../coach/quick-action/route';
import { POST as apply } from '../coach/apply/route';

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

/** What the model answers, one after the other; the last one stays. */
const model = (db: any, ...replies: Says[]) => callAI.mockImplementation(async (request: any) =>
    coachAnswer(request, replies.length > 1 ? replies.shift()! : replies[0], db));

beforeEach(() => {
    jest.useFakeTimers({ now: new Date(NOON), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
    callAI.mockReset().mockResolvedValue({ success: false });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('8a: the destination is used', () => {
    it.each([
        ['move gym to 19:00 today', `${TODAY} 19:00`, "Moved Gym to 19:00."],
        ['move gym to tomorrow at 9am', `${TOMORROW} 09:00`, "Moved Gym to 09:00 tomorrow."],
        ['move gym to 19:00', `${TODAY} 19:00`, "Moved Gym to 19:00."],
        ['move gym to 6', `${TODAY} 18:00`, "Moved Gym to 18:00."],
        ['reschedule my gym to 10am', `${TOMORROW} 10:00`, "Moved Gym to 10:00 tomorrow."], // 10:00 has passed
        ['move gym to tomorrow', `${TOMORROW} 14:00`, "Moved Gym to 14:00 tomorrow."],
        ['can you push gym to Saturday evening please', '2026-12-26 18:00', "Moved Gym to 18:00 on Saturday."],
        ['push gym back an hour', `${TODAY} 15:00`, "Moved Gym to 15:00."],
        ['move gym after reading', `${TODAY} 21:15`, "Moved Gym to 21:15."],
        ['move gym right after reading', `${TODAY} 21:00`, "Moved Gym to 21:00."],
        ['move my 2pm to 5pm', `${TODAY} 17:00`, "Moved Gym to 17:00."],
        ['put gym at 5pm', `${TODAY} 17:00`, "Moved Gym to 17:00."],
    ])('%s', async (line, expected, said) => {
        const db = setup();
        const res = await talk(db, line);
        expect(text(res)).toBe(said);
        expect(where(db, 'Gym')).toBe(expected);
        expect(res.undo_token).toBeTruthy();
        expect(questions(db)).toBe(0);
    });

    it('a taken slot gets one question, with the nearest free time', async () => {
        const db = setup([...gymAndReading().slice(0, 1), dinner()]);
        expect(text(await talk(db, 'move gym to 19:00'))).toBe("Dinner's at 19:00. 20:15 is free, want that?");
        expect(where(db, 'Gym')).toBe(`${TODAY} 14:00`);
        expect(text(await talk(db, 'yes'))).toBe("Moved Gym to 20:15 today.");
        expect(questions(db)).toBe(1);
    });
});

describe('8b: what they say right after it', () => {
    it.each([
        ['today at 19:00', `${TODAY} 19:00`],
        ['tomorrow', `${TOMORROW} 14:00`],
        ['tomorrow at 14:00', `${TOMORROW} 14:00`],
        ['after reading', `${TODAY} 21:15`],
        ['right after reading', `${TODAY} 21:00`],
        ['4', `${TODAY} 16:00`],
        ['how about 5pm?', `${TODAY} 17:00`],
    ])('"move gym" is done at once, and then "%s"', async (answer, expected) => {
        const db = setup();
        expect(text(await talk(db, 'move gym'))).toBe('Moved Gym to 15:00.');
        await talk(db, answer);
        expect(where(db, 'Gym')).toBe(expected);
        expect(questions(db)).toBe(0);
        // One Undo goes all the way back
        await talk(db, 'undo');
        expect(where(db, 'Gym')).toBe(`${TODAY} 14:00`);
    });

    it.each(['yes', 'yes do it', 'sure'])('"%s" takes what she offered', async answer => {
        const db = setup();
        await talk(db, 'move gym to 20:00', answer);
        expect(where(db, 'Gym')).toBe(`${TODAY} 21:15`);
        expect(where(db, 'Reading')).toBe(`${TODAY} 20:00`);
        expect(questions(db)).toBe(1);
    });

    it('"gym" answers "which one?", and the destination is kept', async () => {
        const db = setup([block('Gym', '14:00', '15:00'), block('Reading', '14:30', '15:30')]);
        expect(text(await talk(db, 'move my 2:45pm to 19:00'))).toBe('Which one, Gym at 14:00 or Reading at 14:30?');
        await talk(db, 'gym');
        expect(where(db, 'Gym')).toBe(`${TODAY} 19:00`);
        expect(questions(db)).toBe(1);
    });

    it.each(['no', 'never mind', 'cancel that'])('"%s" drops an offer', async answer => {
        const db = setup();
        expect(text(await talk(db, 'move gym to 20:00', answer))).toBe('OK, leaving it.');
        expect(where(db, 'Gym')).toBe(`${TODAY} 14:00`);
        expect(pending(db)).toBeNull();
    });

    it('"no" after a move asks what then, and both answers work', async () => {
        const db = setup();
        expect(text(await talk(db, 'move gym', 'no'))).toBe('Another time, or should I put it back?');
        expect(where(db, 'Gym')).toBe(`${TODAY} 15:00`);
        await talk(db, 'another time');
        expect(where(db, 'Gym')).toBe(`${TODAY} 13:00`);
        await talk(db, 'no', 'put it back');
        expect(where(db, 'Gym')).toBe(`${TODAY} 14:00`);
    });

    it('something new is not captured by the old question', async () => {
        const db = setup();
        await talk(db, 'move gym to 20:00', 'move reading to 17:00');
        expect([where(db, 'Gym'), where(db, 'Reading')]).toEqual([`${TODAY} 14:00`, `${TODAY} 17:00`]);
        expect(pending(db)).toBeNull();
        await talk(db, 'move gym to 17:00');
        model(db, { kind: 'chat', say: 'Nice one.' });
        await talk(db, 'my sister got the job at 7 today');
        expect(where(db, 'Gym')).toBe(`${TODAY} 14:00`);
        expect(pending(db)).toBeNull();
    });

    it('a tapped option answers the question', async () => {
        const db = setup();
        const { message_id } = await talk(db, 'move gym to 20:00');
        await (apply as any)({ supabase: db, user: { id: 'u1' } }, { message_id, option_id: 'opt_1' });
        expect(where(db, 'Gym')).toBe(`${TODAY} 21:15`);
        expect(pending(db)).toBeNull();
    });

    it('"yes" accepts a quick action', async () => {
        const db = setup([block('Gym', '08:00', '09:00')]);
        await (quickAction as any)({ supabase: db, user: { id: 'u1' } }, { action: 'fix_today_schedule' });
        await talk(db, 'yes');
        expect(where(db, 'Gym')).toBe(`${TODAY} 12:15`);
    });
});

describe('8c, 8d: act or ask', () => {
    it.each([
        ['cancel reading tonight', "Done. Reading's off your calendar."],
        ['add groceries at 6', 'Added Groceries, 18:00 to 19:00.'],
        ['add milk and eggs from 4 to 4:30', 'Added Milk and eggs, 16:00 to 16:30.'],
        ['add buy milk to my list', 'Added Buy milk to your list.'],
        ['remind me to call mom', 'Added Call mom to your list.'],
        ['mark gym as done', "Nice. Gym's done."],
        ['I finished gym', "Nice. Gym's done."],
        ['replace reading with gym', "Moved Gym to 20:00, and Reading is off."],
    ])('%s', async (line, said) => {
        const db = setup();
        const before = structuredClone(db.tables.schedule_blocks);
        const res = await talk(db, line);
        expect(text(res)).toBe(said);
        expect(questions(db)).toBe(0);
        // Every one of them can be taken back
        expect(text(await talk(db, 'undo that'))).toMatch(/^Undone\./);
        const now = (rows: any[]) => rows.map(b => [b.title, b.date, b.start_time, b.status]).sort();
        expect(now(db.tables.schedule_blocks)).toEqual(now(before));
        expect(db.tables.todos).toEqual([]);
    });

    it('marking done is really saved', async () => {
        const db = setup();
        await talk(db, 'mark gym as done');
        expect(db.tables.schedule_blocks.find((b: any) => b.title === 'Gym').status).toBe('done');
    });

    it('will not cancel on a guess', async () => {
        const db = setup([block('Gym', '14:00', '15:00'), block('Gym', '18:00', '19:00', { id: 'Gym 2' })]);
        expect(text(await talk(db, 'cancel gym'))).toBe('Which Gym, the one at 14:00 or 18:00?');
        // One question is enough, and taking off is never done on a guess
        expect(text(await talk(db, 'gym'))).toBe('Take Gym at 14:00 today off?');
        expect(db.tables.schedule_blocks).toHaveLength(2);
        await talk(db, 'cancel gym', 'the 18:00 one');
        expect(db.tables.schedule_blocks.map((b: any) => b.id)).toEqual(['Gym']);
    });

    it('a fixed commitment is refused, not moved', async () => {
        const db = setup([block('College', '14:00', '15:00', { block_type: 'anchor' })]);
        expect(text(await talk(db, 'move college to 19:00'))).toMatch(/fixed commitment/);
        expect(where(db, 'College')).toBe(`${TODAY} 14:00`);
    });
});

describe('the model is held to the same rules', () => {
    const move = (id: string, start: string, end: string) => ({ type: 'move_block', block_id: id, new_date: TODAY, new_start: start, new_end: end });
    const does = (...ops: any[]) => ({ ops });

    it('acts when it was asked for exactly that', async () => {
        const db = setup();
        model(db, does(move('Gym', '17:00', '18:00')));
        expect(text(await talk(db, 'I think gym would be nicer around 5'))).toBe("Moved Gym to 17:00.");
    });

    it('does not touch something nobody mentioned', async () => {
        const db = setup();
        model(db, does({ type: 'delete_block', block_id: 'Reading' }));
        const res = await talk(db, 'I need some room for a friend');
        expect(text(res)).toBe('Do you want me to change something, or were you just telling me?');
        expect(where(db, 'Reading')).toBeTruthy();
    });

    it('cannot put a block on top of another', async () => {
        const db = setup();
        model(db, does(move('Gym', '20:00', '21:00')));
        expect(text(await talk(db, 'gym feels better around 8'))).toBe("Reading's at 20:00. 21:15 is free, want that?");
        expect(where(db, 'Reading')).toBe(`${TODAY} 20:00`);
    });

    it('asks twice at most, then says it leaves things as they are', async () => {
        const db = setup();
        const question = (q: string) => ({ say: q });
        model(db, question('How long each day?'), question('How many days?'), question('Mornings or evenings?'));
        expect(text(await talk(db, 'I would like to learn Spanish', '30 minutes'))).toBe('How many days?');
        const res = await talk(db, 'five');
        expect(questions(db)).toBe(2);
        expect(text(res)).toBe("I can't tell what you want changed, so I've left everything as it is.");
    });

    it('may not claim a change it did not make', async () => {
        const db = setup();
        model(db, { say: "Done. I've moved Gym to 18:00." });
        expect(text(await talk(db, 'gym later would be nicer'))).toMatch(/haven't changed anything yet/);
    });
});

describe('conversations', () => {
    it('"move gym to 19:00", then "actually undo that": no questions', async () => {
        const db = setup();
        const res = await talk(db, 'move gym to 19:00', 'actually undo that');
        expect(text(res)).toBe("Undone. Gym's back at 14:00.");
        expect(res.undone_token).toBeTruthy();
        expect(where(db, 'Gym')).toBe(`${TODAY} 14:00`);
        expect(questions(db)).toBe(0);
    });

    it('saying it again undoes the one before', async () => {
        const db = setup();
        expect(text(await talk(db, 'move gym to 19:00', 'move reading to 17:00', 'undo', 'undo that'))).toBe("Undone. Gym's back at 14:00.");
        expect(where(db, 'Reading')).toBe(`${TODAY} 20:00`);
        expect(text(await talk(db, 'undo'))).toBe("There's nothing to undo from today.");
    });
});

describe('8f: one suggestion, after the task, when there is a pattern', () => {
    /** Mornings moved to the evening on earlier days */
    const history = (days: string[], suggested?: string) => ({
        coach_conversations: days.map(day => ({
            id: day, user_id: 'u1', created_at: `${day}T06:00:00Z`, metadata: { day, ...(suggested ? { suggested } : {}) },
        })),
        coach_messages: days.map(day => ({
            id: `m-${day}`, conversation_id: day, user_id: 'u1', role: 'assistant', mode: 'executed', content: 'Done.', created_at: `${day}T06:00:00Z`,
            patch_applied: { undo_token: 't', changes: [{ kind: 'moved', title: 'Gym', from: { date: day, start: '08:00', end: '09:00' }, to: { date: day, start: '18:00', end: '19:00' } }] },
        })),
    });
    const morning = () => [block('Gym', '08:00', '09:00', { date: TOMORROW }), block('Reading', '09:00', '10:00', { date: TOMORROW })];
    const IDEA = "Moved Gym to 18:00 tomorrow. That's the third morning Gym you've moved. Want it in the evenings from now on?";

    it('is made, and accepted', async () => {
        const db = setup(morning(), history(['2026-12-21', '2026-12-22']));
        expect(text(await talk(db, 'move gym to tomorrow at 18:00'))).toBe(IDEA);
        expect(text(await talk(db, 'yes'))).toBe("Done. I'll put Gym in the evenings when I next plan your week.");
        expect(db.tables.goals[0].preferred_windows).toEqual({ time_of_day: 'evening' });
        await talk(db, 'undo that');
        expect(db.tables.goals[0].preferred_windows).toBeNull();
    });

    it('is not made on two, nor again within a week, nor twice a day', async () => {
        const said = async (db: any) => text(await talk(db, 'move gym to tomorrow at 18:00'));
        expect(await said(setup(morning(), history(['2026-12-22'])))).toBe("Moved Gym to 18:00 tomorrow.");
        expect(await said(setup(morning(), history(['2026-12-21', '2026-12-22'], 'gym')))).toBe("Moved Gym to 18:00 tomorrow.");
        const db = setup(morning(), history(['2026-12-21', '2026-12-22']));
        await talk(db, 'move gym to tomorrow at 18:00', 'no', 'undo that');
        expect(await said(db)).toBe("Moved Gym to 18:00 tomorrow.");
    });
});
