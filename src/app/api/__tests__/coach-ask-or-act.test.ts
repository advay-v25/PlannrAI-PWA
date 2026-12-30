/** Prompt 57 §8: do it when it is clear, ask once when it is not, remember what was asked. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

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

describe('8a: the destination is used', () => {
    it.each([
        ['move gym to 19:00 today', `${TODAY} 19:00`, "Done. I moved Gym from 14:00 to 19:00 today."],
        ['move gym to tomorrow at 9am', `${TOMORROW} 09:00`, "Done. I moved Gym from today 14:00 to tomorrow, 09:00."],
        ['move gym to 19:00', `${TODAY} 19:00`, "Done. I moved Gym from 14:00 to 19:00 today."],
        ['move gym to 6', `${TODAY} 18:00`, "Done. I moved Gym from 14:00 to 18:00 today."],
        ['reschedule my gym to 10am', `${TOMORROW} 10:00`, "Done. I moved Gym from today 14:00 to tomorrow, 10:00."], // 10:00 has passed
        ['move gym to tomorrow', `${TOMORROW} 14:00`, "Done. I moved Gym from today 14:00 to tomorrow, 14:00."],
        ['can you push gym to Saturday evening please', '2026-12-26 18:00', "Done. I moved Gym from today 14:00 to Saturday, 18:00."],
        ['push gym back an hour', `${TODAY} 15:00`, "Done. I moved Gym from 14:00 to 15:00 today."],
        ['move gym after reading', `${TODAY} 21:00`, "Done. I moved Gym from 14:00 to 21:00 today."],
        ['move my 2pm to 5pm', `${TODAY} 17:00`, "Done. I moved Gym from 14:00 to 17:00 today."],
        ['put gym at 5pm', `${TODAY} 17:00`, "Done. I moved Gym from 14:00 to 17:00 today."],
    ])('%s', async (line, expected, said) => {
        const db = setup();
        const res = await talk(db, line);
        expect(text(res)).toBe(said);
        expect(where(db, 'Gym')).toBe(expected);
        expect(res.undo_token).toBeTruthy();
        expect(questions(db)).toBe(0);
        expect(callAI).not.toHaveBeenCalled();
    });

    it('a taken slot gets one question, with the nearest free time', async () => {
        const db = setup([...gymAndReading().slice(0, 1), dinner()]);
        expect(text(await talk(db, 'move gym to 19:00'))).toBe("Dinner's at 19:00. Does 20:00 work?");
        expect(where(db, 'Gym')).toBe(`${TODAY} 14:00`);
        expect(text(await talk(db, 'yes'))).toBe("Done. I moved Gym from 14:00 to 20:00 today.");
        expect(questions(db)).toBe(1);
    });
});

describe('8b: the question is remembered', () => {
    it.each([
        ['today at 19:00', `${TODAY} 19:00`],
        ['tomorrow', `${TOMORROW} 07:00`], // the time she offered for tomorrow
        ['tomorrow at 14:00', `${TOMORROW} 14:00`],
        ['after reading', `${TODAY} 21:00`],
        ['4', `${TODAY} 16:00`],
        ['how about 5pm?', `${TODAY} 17:00`],
    ])('"move gym", then "%s"', async (answer, expected) => {
        const db = setup();
        expect(text(await talk(db, 'move gym'))).toBe('Sure. When should I move Gym to?');
        await talk(db, answer);
        expect(where(db, 'Gym')).toBe(expected);
        expect(questions(db)).toBe(1);
        expect(pending(db)).toBeNull();
    });

    it.each(['you pick', 'yes do it', "anything's fine", 'the first one'])('"%s" takes the best option', async answer => {
        const db = setup();
        const { response } = await talk(db, 'move gym');
        const { new_date, new_start } = response.proposed_options[0].ledger.ops.at(-1);
        await talk(db, answer);
        expect(where(db, 'Gym')).toBe(`${new_date} ${new_start}`);
        expect(where(db, 'Reading')).toBe(`${TODAY} 20:00`);
        expect(questions(db)).toBe(1);
    });

    it('"the second one" takes the second, and marks it on the message', async () => {
        const db = setup();
        const { response, message_id } = await talk(db, 'move gym');
        const { new_date, new_start } = response.proposed_options[1].ledger.ops.at(-1);
        await talk(db, 'the second one');
        expect(where(db, 'Gym')).toBe(`${new_date} ${new_start}`);
        expect(db.tables.coach_messages.find((m: any) => m.id === message_id).selected_option_id).toBe('opt_2');
    });

    it('"gym" answers "which one?", and the destination is kept', async () => {
        const db = setup([block('Gym', '14:00', '15:00'), block('Reading', '14:30', '15:30')]);
        expect(text(await talk(db, 'move my 2:45pm to 19:00'))).toBe('Which one, Gym at 14:00 or Reading at 14:30?');
        await talk(db, 'gym');
        expect(where(db, 'Gym')).toBe(`${TODAY} 19:00`);
        expect(questions(db)).toBe(1);
    });

    it.each(['no', 'never mind', 'cancel that'])('"%s" drops it', async answer => {
        const db = setup();
        expect(text(await talk(db, 'move gym', answer))).toBe('OK, leaving it.');
        expect(where(db, 'Gym')).toBe(`${TODAY} 14:00`);
        expect(pending(db)).toBeNull();
    });

    it('something new is not captured by the old question', async () => {
        const db = setup();
        await talk(db, 'move gym', 'move reading to 17:00');
        expect([where(db, 'Gym'), where(db, 'Reading')]).toEqual([`${TODAY} 14:00`, `${TODAY} 17:00`]);
        expect(pending(db)).toBeNull();

        model('general_chat', { response: 'Nice one.' });
        await talk(db, 'move gym', 'my sister got the job at 7 today');
        expect(where(db, 'Gym')).toBe(`${TODAY} 14:00`);
        expect(pending(db)).toBeNull();
    });

    it('a tapped option answers the question', async () => {
        const db = setup();
        const { message_id } = await talk(db, 'move gym');
        await (apply as any)({ supabase: db, user: { id: 'u1' } }, { message_id, option_id: 'opt_1' });
        expect(pending(db)).toBeNull();
    });

    it('"yes" accepts a quick action', async () => {
        const db = setup([block('Gym', '08:00', '09:00')]);
        await (quickAction as any)({ supabase: db, user: { id: 'u1' } }, { action: 'fix_today_schedule', clientDate: TODAY, clientTime: '12:00' });
        await talk(db, 'yes');
        expect(where(db, 'Gym')).toBe(`${TODAY} 12:00`);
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
        ['replace reading with gym', "Done. I moved Gym from 14:00 to 20:00 today, and Reading is off."],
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
        expect(text(await talk(db, 'cancel gym'))).toBe('Which one, Gym at 14:00 or Gym at 18:00?');
        expect(text(await talk(db, 'gym'))).toMatch(/can't tell which one/);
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
    const does = (...ops: any[]) => ({ dialogue_response: 'Done.', execution_mode: 'AUTO_EXECUTE', executed_ledger: { ops } });

    it('acts when it was asked for exactly that', async () => {
        const db = setup();
        model('move_block', does(move('Gym', '17:00', '18:00')));
        expect(text(await talk(db, 'I think gym would be nicer around 5'))).toBe("Done. I moved Gym from 14:00 to 17:00 today.");
    });

    it('has to ask before touching something nobody mentioned', async () => {
        const db = setup();
        model('reschedule_day', does({ type: 'delete_block', block_id: 'Reading' }));
        const res = await talk(db, 'I need some room for a friend');
        expect(text(res)).toBe("I'd take Reading off your calendar. Should I?");
        expect(where(db, 'Reading')).toBeTruthy();
        await talk(db, 'yes');
        expect(where(db, 'Reading')).toBeUndefined();
    });

    it('cannot put a block on top of another', async () => {
        const db = setup();
        model('move_block', does(move('Gym', '20:00', '21:00')));
        expect(text(await talk(db, 'gym feels better around 8'))).toBe("Reading's at 20:00. Does 21:00 work?");
        expect(where(db, 'Reading')).toBe(`${TODAY} 20:00`);
    });

    it('asks twice at most, then acts or says what is missing', async () => {
        const db = setup();
        const question = (q: string) => ({ dialogue_response: q, execution_mode: 'AUTO_EXECUTE', executed_ledger: null });
        model('create_goal', question('How long each day?'), question('How many days?'), question('Mornings or evenings?'),
            does({ type: 'create_todo', data: { title: 'Start Spanish' } }));
        expect(text(await talk(db, 'I would like to learn Spanish', '30 minutes'))).toBe('How many days?');
        const res = await talk(db, 'five');
        expect(questions(db)).toBe(2);
        expect(text(res)).toBe('Added Start Spanish to your list.');
        const last = callAI.mock.calls.at(-1)[0].systemPrompt;
        expect(last).toContain('Do NOT ask anything');
    });

    it('may not claim a change it did not make', async () => {
        const db = setup();
        model('move_block', { dialogue_response: "Done. I've moved Gym to 18:00.", execution_mode: 'AUTO_EXECUTE', executed_ledger: null });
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

    it('"i\'m behind on assignments, sort it out": one question at most', async () => {
        const db = setup();
        model('reschedule_day', {
            dialogue_response: 'Which works?', execution_mode: 'PROPOSE_OPTIONS',
            proposed_options: [
                { id: 'a', title: 'Reading later', ledger: { ops: [{ type: 'move_block', block_id: 'Reading', new_date: TOMORROW, new_start: '20:00', new_end: '21:00' }] } },
                { id: 'b', title: 'Assignments at 16:00', ledger: { ops: [{ type: 'create_block', data: { title: 'Assignments', date: TODAY, start_time: '16:00', end_time: '18:00' } }] } },
            ],
        });
        await talk(db, "i'm behind on assignments, sort it out", 'you pick');
        expect(questions(db)).toBe(1);
        expect(db.tables.coach_messages.at(-1).mode).toBe('executed');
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
    const IDEA = "Done. I moved Gym from 08:00 to 18:00 tomorrow. That's the third morning Gym you've moved. Want it in the evenings from now on?";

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
        expect(await said(setup(morning(), history(['2026-12-22'])))).toBe("Done. I moved Gym from 08:00 to 18:00 tomorrow.");
        expect(await said(setup(morning(), history(['2026-12-21', '2026-12-22'], 'gym')))).toBe("Done. I moved Gym from 08:00 to 18:00 tomorrow.");
        const db = setup(morning(), history(['2026-12-21', '2026-12-22']));
        await talk(db, 'move gym to tomorrow at 18:00', 'no', 'undo that');
        expect(await said(db)).toBe("Done. I moved Gym from 08:00 to 18:00 tomorrow.");
    });
});
