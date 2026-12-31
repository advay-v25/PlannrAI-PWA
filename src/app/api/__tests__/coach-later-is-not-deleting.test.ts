/** Prompt 110: later is not deleting, the AI's own question shows that it read a change, and talk stays talk. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler, apiSuccess: (d: any) => d, apiError: (error: any) => ({ error }) }));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { POST as apply } from '../coach/apply/route';
import { POST as message } from '../coach/message/route';
import { POST as undo } from '../coach/undo/route';

const THU = '2026-12-31', FRI = '2027-01-01', SAT = '2027-01-02';
const SITE = '11111111-1111-4111-8111-111111111111';
const block = (id: string, title: string, date: string, at: string, extra: any = {}) => ({
    id, user_id: 'u1', title, context: title, date, start_time: `${at.slice(0, 5)}:00`, end_time: `${at.slice(6)}:00`,
    block_type: 'goal', status: 'planned', goal_id: title.toLowerCase(), checklist: null, is_locked: false, ...extra,
});
const user = { id: 'u1' };
const setup = () => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Sam Example', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0 }],
    goals: ['Gym', 'Maths', 'SiteSmith'].map(title => ({ id: title.toLowerCase(), user_id: 'u1', status: 'active', title, importance: 'medium', category: 'craft', minutes_per_day: 45 })),
    schedule_blocks: [
        block('22222222-2222-4222-8222-222222222222', 'Gym', THU, '17:30-18:30'), block('33333333-3333-4333-8333-333333333333', 'Maths', FRI, '09:00-10:00'),
        block('dinner', 'Dinner', THU, '19:00-19:30', { block_type: 'meal', goal_id: null }), block(SITE, 'SiteSmith', THU, '22:00-22:45'),
    ],
    coach_messages: [], coach_conversations: [], todos: [], commitments: [],
});
async function say(db: any, text: string) {
    const res = await (await (message as any)({ supabase: db, user }, { message: text })).json();
    jest.setSystemTime(Date.now() + 5000);
    return { id: res.message_id as string, text: res.response.dialogue_response as string, options: (res.response.proposed_options || []) as any[], undo: res.undo_token as string | null };
}
const list = (db: any) => db.tables.schedule_blocks.map((b: any) => `${b.title} ${b.date} ${b.start_time.slice(0, 5)} ${b.status}`).sort();
const site = (db: any) => db.tables.schedule_blocks.filter((b: any) => b.title === 'SiteSmith').map((b: any) => `${b.date} ${b.start_time.slice(0, 5)}`);
const others = (db: any) => list(db).filter((l: string) => !l.startsWith('SiteSmith'));

type Turn = (short: string | null) => any;
const asks = (question: string): Turn => () => ({ kind: 'unclear', wants: [], say: question });
const change = (want: (id: string | null) => any): Turn => id => ({ kind: 'change', wants: [want(id)], say: '' });
const ASKS_WHEN = asks('When would you like to do SiteSmith?');
const ASKS_ELSE = asks('What would you like to change about it?');
const MOVES = change(id => ({ do: 'move', id, to: null }));
const MOVES_RIGHT = change(id => ({ do: 'move', id, to: { day: FRI } }));
const REMOVES = change(id => ({ do: 'remove', id }));
const TALKS: Turn = () => ({ kind: 'chat', wants: [], say: 'Nice, sounds good!' });
const use = (turn: Turn | null) => callAI.mockImplementation(async (r: any) => (turn && r.purpose === 'read' ? { success: true, data: turn(r.systemPrompt.match(/^(b\d+) 22:00-22:45 SiteSmith/m)?.[1] ?? null) } : { success: false }));

beforeEach(() => {
    jest.useFakeTimers({ now: new Date(`${THU}T15:37:00Z`), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] }); // 21:07 in Kolkata
    callAI.mockReset().mockResolvedValue({ success: false });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

const LATER = ['skipping sitesmith tonight, put it some other time', 'skip sitesmith tonight and do it whenever', 'cancel sitesmith today and do it another day', 'skip sitesmith today, some other time pls'];
const EVERY: Array<[string, Turn | null]> = [['asks when', ASKS_WHEN], ['asks something else', ASKS_ELSE], ['moves it', MOVES], ['moves it to the right day', MOVES_RIGHT], ['takes it off', REMOVES], ['talks', TALKS], ['is not there', null]];
describe.each(EVERY)('1. later is not deleting, with an AI that %s', (_, turn) => {
    it.each(LATER)('"%s"', async text => {
        const db = setup(), rest = others(db);
        use(turn);
        const reply = await say(db, text);
        expect([reply.text, site(db)]).toEqual([reply.text, [expect.stringMatching(/^2027-01-0[1-3] /)]]);
        expect(reply.undo).toBeTruthy();
        expect(others(db)).toEqual(rest);
    });
    it.each(['put it some other time', 'do it tomorrow instead', 'actually do it another day'])('"skip sitesmith tonight", then "%s"', async next => {
        const db = setup(), before = list(db);
        use(REMOVES);
        const first = await say(db, 'skip sitesmith tonight');
        expect([first.text, site(db)]).toEqual([first.text, []]);
        use(turn);
        const reply = await say(db, next);
        expect([reply.text, site(db)]).toEqual([reply.text, [expect.stringMatching(/^2027-01-0[1-3] /)]]);
        await (undo as any)({ supabase: db, user }, { undo_token: reply.undo });
        expect(before.filter((l: string) => !l.startsWith('SiteSmith'))).toEqual(others(db));
    });
});

const CHANGES = [
    'sitesmith got messed up today', 'gotta bail on sitesmith tonight', 'sitesmith didnt happen', 'sitesmith clashes with a call tonight', 'can sitesmith go somewhere else',
    'get sitesmith off tonight and put it whenever', 'ugh sitesmith later pls', 'sitesmith kal kar lunga', 'fit sitesmith in tomorrow',
];
describe.each([['asks when', ASKS_WHEN], ['moves it', MOVES]] as const)('2. a change is made, with an AI that %s', (_, turn) => {
    it.each(CHANGES)('"%s"', async text => {
        const db = setup(), rest = others(db);
        use(turn);
        const reply = await say(db, text);
        expect([reply.text, site(db)]).toEqual([reply.text, [expect.not.stringMatching(`${THU} 22:00`)]]);
        if (/tonight|today/.test(text)) expect(site(db)[0]).not.toContain(THU);
        if (/tomorrow|kal/.test(text)) expect(site(db)[0]).toContain(FRI);
        expect(others(db)).toEqual(rest);
        expect(reply.options.map(o => o.title)).toContain('Another time');
    });
});

const TALK = [
    'sitesmith got a new client today lol', 'sitesmith has a new logo', 'sitesmith needs a better name', 'sitesmith should go viral', 'got the day off from sitesmith',
    'move on from sitesmith', 'put sitesmith on my resume later',
];
describe.each([['asks when', ASKS_WHEN], ['asks something else', ASKS_ELSE], ['moves it', MOVES], ['talks', TALKS], ['is not there', null]] as const)('3. talk changes nothing, with an AI that %s', (_, turn) => {
    it.each(TALK)('"%s"', async text => {
        const db = setup(), before = list(db);
        use(turn);
        const reply = await say(db, text);
        expect([reply.text, list(db)]).toEqual([reply.text, before]);
    });
});
it.each([['asks when', ASKS_WHEN], ['moves it', MOVES]] as const)('"I did sitesmith" is done, with an AI that %s', async (_, turn) => {
    const db = setup();
    use(turn);
    await say(db, 'I did sitesmith');
    expect(list(db)).toContain(`SiteSmith ${THU} 22:00 done`);
});

describe('"Move it"', () => {
    it.each([['sitesmith hmm', "I've left SiteSmith where it is."], ['sitesmith has a new logo', 'Noted. Your calendar stays as it is.']])('under the answer to "%s"', async (text, answer) => {
        const db = setup(), before = list(db);
        use(text === 'sitesmith hmm' ? ASKS_ELSE : MOVES);
        const reply = await say(db, text);
        expect([reply.text, reply.options.map(o => o.title), list(db)]).toEqual([answer, ['Move it'], before]);
        const res = await (await (apply as any)({ supabase: db, user }, { message_id: reply.id, option_id: reply.options[0].id })).json();
        expect(site(db)).toEqual([expect.not.stringMatching(`${THU} 22:00`)]);
        expect(res.reply.content).toMatch(/^Moved SiteSmith to /);
        expect(res.reply.options.map((o: any) => o.title)).toContain('Another time');
        const token = res.undo_token;
        await (undo as any)({ supabase: db, user }, { undo_token: token });
        expect(list(db)).toEqual(before);
    });
});
it('"ill miss sitesmith today", without an AI', async () => {
    const db = setup();
    await say(db, 'ill miss sitesmith today');
    expect(site(db)).toEqual([expect.stringMatching(/^2027-/)]);
});
