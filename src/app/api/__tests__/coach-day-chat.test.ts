/**
 * Prompt 57 §9: one chat per day, everything saved in it, and several requests
 * living side by side.
 */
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
import { POST as undo } from '../coach/undo/route';
import { GET as history } from '../coach/history/route';
import { DELETE as takeBack } from '../coach/messages/route';

const TODAY = '2026-12-24'; // Thursday
const NOON = '2026-12-24T06:30:00Z'; // 12:00 in Kolkata
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const block = (id: string, start: string, end: string, extra: any = {}) => ({
    id, user_id: 'u1', title: id, date: TODAY, start_time: `${start}:00`, end_time: `${end}:00`,
    block_type: 'goal', status: 'planned', goal_id: id.toLowerCase(), checklist: null, ...extra,
});
const setup = (blocks = [block('Gym', '14:00', '15:00'), block('Reading', '20:00', '21:00')], extra: any = {}) => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Aarav Aher', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0 }],
    goals: [{ id: 'gym', user_id: 'u1', status: 'active', title: 'Gym', pillar: 'body', importance: 'high' },
        { id: 'reading', user_id: 'u1', status: 'active', title: 'Reading', pillar: 'mind', importance: 'low' }],
    schedule_blocks: blocks, coach_messages: [], coach_conversations: [], ...extra,
});

const user = { id: 'u1' };
const call = async (route: any, supabase: any, body: any) => (await route({ supabase, user }, body)).json();
const say = (supabase: any, text: string, extra: any = {}) => call(message, supabase, { message: text, ...extra });
const pick = (supabase: any, message_id: string, option_id: string) => call(apply, supabase, { message_id, option_id });
const load = (supabase: any, query = '') => (history as any)({ supabase, user, request: { nextUrl: new URL(`http://x/?${query}`) } });
const gym = (supabase: any) => supabase.tables.schedule_blocks.find((b: any) => b.id === 'Gym');
const at = (b: any) => `${b.date} ${b.start_time.slice(0, 5)}`;

/** The model's reply to anything that is not a plain move. */
const modelSays = (dialogue: any) => callAI.mockImplementation(async (request: any) => coachAnswer(request, { kind: 'chat', say: dialogue }));

beforeEach(() => {
    jest.useFakeTimers({ now: new Date(NOON), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
    callAI.mockReset().mockResolvedValue({ success: false });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('9a: replies are saved', () => {
    it.each([['Nice work today.', 'acknowledge'], ['What happened?', 'ask']])('%s', async (reply, mode) => {
        const supabase = setup();
        modelSays(reply);
        const res = await say(supabase, 'this week has been a lot of fun');
        const saved = supabase.tables.coach_messages;
        expect(saved.map((m: any) => [m.role, m.content])).toEqual([['user', 'this week has been a lot of fun'], ['assistant', reply]]);
        expect(saved[1]).toMatchObject({ mode, id: res.message_id });
        expect(console.error).not.toHaveBeenCalled();
    });

    it('logs a rejected insert, and the user still gets the reply', async () => {
        const supabase = setup();
        const from = supabase.from;
        supabase.from = (table: string) => {
            const query = from(table);
            if (table === 'coach_messages') {
                const insert = query.insert;
                query.insert = (row: any) => insert(row.role === 'assistant' ? { ...row, mode: 'normal' } : row);
            }
            return query;
        };
        modelSays('Nice.');
        expect((await say(supabase, 'good evening')).response.dialogue_response).toBe('Nice.');
        expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Could not save'), expect.stringContaining('check constraint'));
    });
});

describe('9b: the server decides which chat is today\'s', () => {
    it('puts typing and quick actions in one chat, whatever id the browser sends', async () => {
        const supabase = setup();
        modelSays('Hey.');
        await say(supabase, 'good morning', { conversation_id: uuid(9) });
        await call(quickAction, supabase, { action: 'reduce_today_load', clientDate: TODAY, clientTime: '12:00' });
        await say(supabase, 'thanks');
        expect(supabase.tables.coach_conversations).toEqual([expect.objectContaining({ metadata: expect.objectContaining({ day: TODAY }) })]);
        const { messages, conversation_id } = await load(supabase);
        expect(messages.map((m: any) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
        expect(conversation_id).toBe(supabase.tables.coach_conversations[0].id);
    });

    it('opening the page creates nothing', async () => {
        const supabase = setup();
        expect(await load(supabase)).toMatchObject({ conversation_id: null, day: TODAY, messages: [] });
        expect(supabase.tables.coach_conversations).toEqual([]);
    });

    it('the earliest of two wins', async () => {
        const chat = (id: string, created_at: string) => ({ id, user_id: 'u1', created_at, metadata: { day: TODAY } });
        const supabase = setup(undefined, { coach_conversations: [chat('second', '2026-12-24T06:00:02Z'), chat('first', '2026-12-24T06:00:01Z')] });
        modelSays('Hey.');
        expect((await say(supabase, 'good morning')).conversation_id).toBe('first');
    });

    it.each([
        ['Asia/Kolkata', '2026-12-24T19:00:00Z'],
        ['America/New_York', '2026-12-25T05:30:00Z'],
    ])('00:30 in %s stays on the day before until it is ended', async (timezone, instant) => {
        jest.setSystemTime(new Date(instant));
        const supabase = setup();
        supabase.tables.profiles[0].timezone = timezone;
        modelSays('Go to sleep.');
        expect((await say(supabase, 'still up')).day).toBe(TODAY);
        expect((await load(supabase)).day).toBe(TODAY);

        supabase.tables.daily_logs = [{ id: 'l', user_id: 'u1', created_at: new Date().toISOString() }];
        expect(await load(supabase)).toMatchObject({ day: '2026-12-25', messages: [] });
        expect((await say(supabase, 'morning')).day).toBe('2026-12-25');
        expect(supabase.tables.coach_conversations).toHaveLength(2);
    });

    it('a chat from before this change still opens, and is not today\'s', async () => {
        const supabase = setup(undefined, {
            coach_conversations: [{ id: uuid(1), user_id: 'u1', metadata: {}, created_at: NOON }],
            coach_messages: [{ id: 'm', conversation_id: uuid(1), user_id: 'u1', role: 'user', content: 'old', created_at: NOON }],
        });
        expect((await load(supabase)).messages).toEqual([]);
        expect(await load(supabase, `id=${uuid(1)}`)).toMatchObject({ day: null, today: TODAY, messages: [{ content: 'old' }] });
    });
});

describe('Stop and Try again', () => {
    it('Stop takes back the message; nothing is saved or changed after it', async () => {
        const supabase = setup();
        callAI.mockImplementation(async (request: any) => {
            await (takeBack as any)({ supabase, user, request: { nextUrl: new URL(`http://x/?id=${uuid(1)}`) } });
            return coachAnswer(request, { kind: 'chat', say: 'Too late.' });
        });
        expect(await say(supabase, 'hello there', { message_id: uuid(1) })).toMatchObject({ success: false, stopped: true });
        expect(supabase.tables.coach_messages).toEqual([]);
    });

    it('trying again returns the first reply when there was one', async () => {
        const supabase = setup();
        modelSays('First.');
        await say(supabase, 'hello there', { message_id: uuid(1) });
        modelSays('Second.');
        expect((await say(supabase, 'hello there', { message_id: uuid(1) })).response.dialogue_response).toBe('First.');
        expect(supabase.tables.coach_messages).toHaveLength(2);
    });
});

describe('9d: several requests in one chat', () => {
    it('chooses from the older of two sets, and marks that message', async () => {
        const supabase = setup();
        const first = await say(supabase, 'move gym to 20:00');
        const second = await say(supabase, 'move reading to 14:00');
        const [option] = first.response.proposed_options;
        const target = option.ledger.ops.find((o: any) => o.type === 'move_block');

        const res = await pick(supabase, first.message_id, option.id);
        expect(res).toMatchObject({ success: true, reply: { undo_token: res.undo_token } });
        expect(at(gym(supabase))).toBe(`${target.new_date} ${target.new_start}`);
        const chosen = Object.fromEntries(supabase.tables.coach_messages.map((m: any) => [m.id, m.selected_option_id]));
        expect([chosen[first.message_id], chosen[second.message_id]]).toEqual([option.id, undefined]);

        expect((await pick(supabase, first.message_id, option.id)).error).toMatch(/already picked/);
    });

    it('options expire an hour after their own message', async () => {
        const supabase = setup();
        const { message_id, response } = await say(supabase, 'move gym to 20:00');
        jest.setSystemTime(Date.now() + 61 * 60000);
        expect(await pick(supabase, message_id, response.proposed_options[0].id)).toMatchObject({ success: false, reason: 'expired' });
        expect(at(gym(supabase))).toBe(`${TODAY} 14:00`);
    });

    it('options are void once their block has moved', async () => {
        const supabase = setup();
        const { message_id, response } = await say(supabase, 'move gym to 20:00');
        gym(supabase).start_time = '09:00:00';
        expect((await pick(supabase, message_id, response.proposed_options[0].id)).error).toMatch(/Gym has moved/);
    });

    it('offers the nearest time when the slot has gone', async () => {
        const supabase = setup();
        const { message_id, response } = await say(supabase, 'move gym to 20:00');
        const option = response.proposed_options[0];
        const { new_date, new_start } = option.ledger.ops[0];
        supabase.tables.schedule_blocks.push(block('Dentist', new_start, '23:00', { date: new_date, end_time: `${String(+new_start.slice(0, 2) + 1).padStart(2, '0')}${new_start.slice(2)}:00` }));

        const res = await pick(supabase, message_id, option.id);
        expect(res).toMatchObject({ success: false, reason: 'taken' });
        expect(res.reply.content).toMatch(/^Dentist is at .* now\. \d\d:\d\d is free, want that\?$/);
        expect(at(gym(supabase))).toBe(`${TODAY} 14:00`);

        expect((await pick(supabase, res.reply.id, 'opt_1')).success).toBe(true);
        expect(at(gym(supabase))).not.toBe(`${TODAY} 14:00`);
    });

    const threeChanges = async () => {
        const supabase = setup([block('Gym', '14:00', '15:00'), block('Reading', '20:00', '21:00'), block('Writing', '16:00', '17:00')]);
        const tokens: string[] = [];
        for (const name of ['gym', 'reading', 'writing']) {
            tokens.push((await say(supabase, `reschedule my ${name}`)).undo_token);
            jest.setSystemTime(Date.now() + 1000);
        }
        return { supabase, tokens };
    };

    it('undoing the first of three changes leaves the others', async () => {
        const { supabase, tokens } = await threeChanges();
        const others = () => supabase.tables.schedule_blocks.filter((b: any) => b.id !== 'Gym').map(at);
        const before = others();
        const res = await call(undo, supabase, { undo_token: tokens[0] });
        expect(res.reply.content).toBe("Undone. Gym's back at 14:00.");
        expect(at(gym(supabase))).toBe(`${TODAY} 14:00`);
        expect(others()).toEqual(before);
    });

    it('will not undo over a newer change to the same block', async () => {
        const supabase = setup();
        const tokens: string[] = [];
        for (let i = 0; i < 2; i++) {
            tokens.push((await say(supabase, 'reschedule my gym')).undo_token);
            jest.setSystemTime(Date.now() + 1000);
        }
        const now = at(gym(supabase));
        expect((await call(undo, supabase, { undo_token: tokens[0] })).error).toMatch(/Gym has moved again/);
        expect(at(gym(supabase))).toBe(now);
        expect((await call(undo, supabase, { undo_token: tokens[1] })).success).toBe(true);
        expect((await call(undo, supabase, { undo_token: tokens[0] })).success).toBe(true);
        expect(at(gym(supabase))).toBe(`${TODAY} 14:00`);
    });

    it('sends the model the last 6 messages, once and as turns, today\'s changes, and the new message last and alone', async () => {
        const supabase = setup();
        await say(supabase, 'reschedule my gym');
        modelSays('Ok.');
        for (let i = 0; i < 6; i++) await say(supabase, `good evening ${i}`);
        const { prompt, messages, systemPrompt } = callAI.mock.calls.at(-1)[0];
        expect(prompt).toBe('good evening 5');
        expect(messages.map((m: any) => m.content)).toEqual([2, 3, 4].flatMap(i => [`good evening ${i}`, 'Ok.']));
        expect(systemPrompt).not.toContain('good evening');
        expect(systemPrompt).toContain(`\nGym: moved from ${TODAY} 14:00, now ${at(gym(supabase))}`);
    });
});

it('options in the model\'s own format are applied, not dropped', async () => {
    const supabase = setup();
    supabase.tables.coach_conversations.push({ id: 'c', user_id: 'u1' });
    supabase.tables.coach_messages.push({
        id: 'm', user_id: 'u1', conversation_id: 'c', role: 'assistant', created_at: new Date().toISOString(),
        options: [{ id: 'opt_1', ledger: { asked: { blocks: ['Gym'], time: true }, ops: [
            { op: 'move_event', event_id: 'Gym', to_start: '17:00', to_end: '18:00', date: TODAY },
            { op: 'create_event', payload: { title: 'Groceries', date: TODAY, start_time: '18:00', end_time: '19:00' } },
        ] } }],
    });
    expect((await pick(supabase, 'm', 'opt_1')).reply.content).toBe('Done. I moved Gym to 17:00 and added Groceries.');
    expect(at(gym(supabase))).toBe(`${TODAY} 17:00`);
});

describe('"Another time"', () => {
    const last = (supabase: any) => supabase.tables.coach_messages.filter((m: any) => m.role === 'assistant').at(-1);
    it('tapped three times: another place each time, never twice the same, and one Undo back to where it all began', async () => {
        const supabase = setup();
        const { message_id } = await say(supabase, 'move gym');
        const places = [at(gym(supabase))];
        let id = message_id;
        for (let i = 0; i < 3; i++) {
            jest.setSystemTime(Date.now() + 1000);
            const before = last(supabase).patch_applied.undo_token;
            const res = await pick(supabase, id, 'another');
            expect(res).toMatchObject({ success: true, undone_token: before });
            expect(res.reply.options.map((o: any) => o.title)).toEqual(['Another time']);
            places.push(at(gym(supabase)));
            id = res.reply.id;
        }
        expect(new Set([...places, `${TODAY} 14:00`]).size).toBe(5);
        jest.setSystemTime(Date.now() + 1000);
        await call(undo, supabase, { undo_token: last(supabase).patch_applied.undo_token });
        expect(at(gym(supabase))).toBe(`${TODAY} 14:00`);
        expect((await pick(supabase, message_id, 'another')).error).toMatch(/already picked/);
    });
    it.each(['another time', 'no, later', 'nah, something else please'])('written: "%s"', async line => {
        const supabase = setup();
        await say(supabase, 'move gym');
        const first = at(gym(supabase));
        jest.setSystemTime(Date.now() + 1000);
        const res = await say(supabase, line);
        expect(at(gym(supabase))).not.toBe(first);
        expect(at(gym(supabase))).not.toBe(`${TODAY} 14:00`);
        if (/later/.test(line)) expect(at(gym(supabase)) > first).toBe(true);
        expect(res.undone_token).toBeTruthy();
        expect(callAI).toHaveBeenCalledTimes(1);
    });
});
