/** Prompt 109: Donna finds the time herself. She never asks when, which day, which time, or how long. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler, apiSuccess: (d: any) => d, apiError: (error: any) => ({ error }) }));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { asksWhen } from '@/lib/coach/asks-when';
import { POST as message } from '../coach/message/route';
import { POST as undo } from '../coach/undo/route';

const THU = '2026-12-31', FRI = '2027-01-01', SAT = '2027-01-02';
const TODAY = '11111111-1111-4111-8111-111111111111', NEXT = '22222222-2222-4222-8222-222222222222', GYM = '33333333-3333-4333-8333-333333333333', MATHS = '44444444-4444-4444-8444-444444444444';
const block = (id: string, title: string, date: string, at: string, extra: any = {}) => ({
    id, user_id: 'u1', title, context: title, date, start_time: `${at.slice(0, 5)}:00`, end_time: `${at.slice(6)}:00`,
    block_type: 'goal', status: 'planned', goal_id: title.toLowerCase(), checklist: null, is_locked: false, ...extra,
});
const REST = () => [
    block(GYM, 'Gym', THU, '17:30-18:30'), block(MATHS, 'Maths', FRI, '09:00-10:00'),
    block('dinner', 'Dinner', THU, '19:00-19:30', { block_type: 'meal', goal_id: null }), block('dinner2', 'Dinner', FRI, '19:00-19:30', { block_type: 'meal', goal_id: null }),
];
/** Where SiteSmith is when he writes */
const PLANS: Record<string, () => any[]> = {
    'later today': () => [block(TODAY, 'SiteSmith', THU, '22:00-22:45')],
    'over today': () => [block(TODAY, 'SiteSmith', THU, '10:00-11:00')],
    'today and tomorrow': () => [block(TODAY, 'SiteSmith', THU, '21:45-22:30'), block(NEXT, 'SiteSmith', FRI, '15:00-16:00')],
    'only a goal': () => [],
};
const setup = (own: any[], { goal = true, todos = [] as any[] } = {}) => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Sam Example', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0 }],
    goals: ['Gym', 'Maths', ...(goal ? ['SiteSmith'] : [])].map(title => ({ id: title.toLowerCase(), user_id: 'u1', status: 'active', title, importance: 'medium', category: 'craft', minutes_per_day: 45 })),
    schedule_blocks: [...REST(), ...own], coach_messages: [], coach_conversations: [], todos, commitments: [],
});
const user = { id: 'u1' };
async function say(db: any, text: string) {
    const res = await (await (message as any)({ supabase: db, user }, { message: text })).json();
    jest.setSystemTime(Date.now() + 5000);
    const reply = { text: res.response.dialogue_response as string, options: (res.response.proposed_options || []) as any[], undo: res.undo_token as string | null };
    // The rule, for every answer in this file
    expect([text, reply.text, asksWhen(reply.text)]).toEqual([text, reply.text, false]);
    return reply;
}
const list = (db: any) => db.tables.schedule_blocks.map((b: any) => `${b.title} ${b.date} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`).sort();
const site = (db: any) => db.tables.schedule_blocks.filter((b: any) => b.title === 'SiteSmith').map((b: any) => `${b.date} ${b.start_time.slice(0, 5)}`).sort();
const at = (db: any, id: string) => { const b = db.tables.schedule_blocks.find((x: any) => x.id === id); return b && `${b.date} ${b.start_time.slice(0, 5)}`; };
const others = (db: any) => REST().forEach(b => expect([b.title, at(db, b.id)]).toEqual([b.title, `${b.date} ${b.start_time.slice(0, 5)}`]));
const back = (db: any, token: string) => (undo as any)({ supabase: db, user }, { undo_token: token });

const short = (request: any, title: string, date?: string) => {
    let day = '';
    for (const line of request.systemPrompt.split('\n')) {
        day = line.match(/^(?:Today, |Tomorrow, )?\w+day (2\d{3}-\d\d-\d\d)$/)?.[1] ?? day;
        const hit = (!date || day === date) && line.match(/^(b\d+) \d\d:\d\d-\d\d:\d\d (\w+)/);
        if (hit && hit[2] === title) return hit[1];
    }
    return null;
};
type Turn = (request: any) => any;
const asks = (kind: string, say = 'When would you like to fit SiteSmith in today?'): Turn => () => ({ kind, wants: [], say, answers: false });
const AIS: Array<[string, Turn | null]> = [
    ['no AI', null],
    ['asks back as unclear', asks('unclear')], ['asks back as question', asks('question')], ['asks back as change', asks('change')], ['asks back as chat', asks('chat')],
    ['asks for a day', asks('unclear', 'Which day works best for SiteSmith, and how long do you need?')], ['offers two times', asks('unclear', 'Do you want it at 20:00 or tomorrow morning?')],
    ['gives no block', () => ({ kind: 'change', wants: [{ do: 'move', id: null, to: null }], say: '' })],
    ['gives only the name', () => ({ kind: 'change', wants: [{ do: 'move', id: null, name: 'sitesmith', to: null }], say: '' })],
    ["takes tomorrow's block", r => ({ kind: 'change', wants: [{ do: 'move', id: short(r, 'SiteSmith', FRI) ?? short(r, 'Maths', FRI), to: { day: THU } }], say: '' })],
    ['takes the right one', r => ({ kind: 'change', wants: [{ do: 'move', id: short(r, 'SiteSmith', THU) ?? 'g3', to: null }], say: '' })],
    ['takes it off', r => ({ kind: 'change', wants: [{ do: 'remove', id: short(r, 'SiteSmith', THU) ?? 'g3' }], say: '' })],
    ['adds one', () => ({ kind: 'change', wants: [{ do: 'add', title: 'SiteSmith', goal: 'g3', to: { day: THU } }], say: '' })],
];
const use = (turn: Turn | null) => callAI.mockImplementation(async (r: any) => (turn ? { success: true, data: turn(r) } : { success: false }));

const clock = (time: string) => jest.useFakeTimers({ now: new Date(`${THU}T${time}:00Z`), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
beforeEach(() => {
    clock('06:32'); // 12:02 on Thursday in Kolkata
    callAI.mockReset().mockResolvedValue({ success: false });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe.each(AIS)('his chat, with an AI that %s', (_, turn) => {
    it.each(Object.keys(PLANS))('SiteSmith %s', async where => {
        const db = setup(PLANS[where]()), before = site(db), all = list(db);
        use(turn);
        const first = await say(db, 'missing sitesmith today');
        expect(first.undo).toBeTruthy();
        expect(first.options.map(o => o.title)).toEqual(['Another time']);
        const then = site(db);
        expect(then).toHaveLength(where === 'only a goal' ? 1 : before.length);
        if (where === 'only a goal') expect(first.text).toMatch(/^SiteSmith wasn't on your calendar, so I put it in at \d\d:\d\d today\.$/);
        else {
            expect(first.text).toMatch(/^Moved SiteSmith to \d\d:\d\d (?:tomorrow|on Saturday)\./);
            // Not on that day, and tomorrow's own one stays
            expect(then.some((p: string) => p.startsWith(THU))).toBe(false);
            if (where === 'today and tomorrow') expect(at(db, NEXT)).toBe(`${FRI} 15:00`);
        }
        const second = await say(db, 'move it to tomorrow');
        expect(second.text).toMatch(/SiteSmith/);
        expect(second.text).not.toMatch(/\?/);
        expect(site(db)).toHaveLength(then.length);
        expect(site(db).some((p: string) => p.startsWith(THU))).toBe(false);
        expect(site(db).filter((p: string) => p.startsWith(FRI))).toHaveLength(then.length);
        others(db);
        await back(db, second.undo ?? first.undo!);
        expect(list(db)).toEqual(second.undo && where === 'only a goal' ? [...all, `SiteSmith ${then[0]}-${list(db).find((l: string) => l.startsWith('SiteSmith'))!.slice(-5)}`].sort() : all);
    });
});
it('in the evening, with no room left today, the goal goes to tomorrow', async () => {
    clock('16:45'); // 22:15
    const db = setup([]);
    use(asks('unclear'));
    expect((await say(db, 'missing sitesmith today')).text).toMatch(/^SiteSmith wasn't on your calendar, so I put it in at \d\d:\d\d tomorrow\.$/);
    expect(db.tables.schedule_blocks.find((b: any) => b.title === 'SiteSmith')).toMatchObject({ goal_id: 'sitesmith', date: FRI });
    const { start_time, end_time } = db.tables.schedule_blocks.find((b: any) => b.title === 'SiteSmith');
    // As long as the goal says
    expect((+end_time.slice(0, 2) - +start_time.slice(0, 2)) * 60 + +end_time.slice(3, 5) - +start_time.slice(3, 5)).toBe(45);
});
it('nowhere: only then she asks what it is called', async () => {
    const db = setup([], { goal: false }), before = list(db);
    use(() => ({ kind: 'change', wants: [{ do: 'move', id: null, name: 'sitesmith', to: null }], say: '' }));
    expect((await say(db, 'missing sitesmith today')).text).toBe("I can't find sitesmith on your calendar, so I haven't changed anything. What is it called?");
    use(asks('unclear'));
    expect((await say(db, 'missing sitesmith today')).text).toBe('Which block do you mean?');
    expect(list(db)).toEqual(before);
});
it('without an AI at first: "it" is the one she named', async () => {
    const db = setup(PLANS['today and tomorrow']());
    await say(db, 'sitesmith lol');
    await say(db, 'sitesmith today is so annoying');
    await say(db, 'move it to tomorrow');
    expect([at(db, TODAY)?.slice(0, 10), at(db, NEXT)]).toEqual([FRI, `${FRI} 15:00`]);
});

type Expect = 'not today' | 'moves' | 'today' | 'off' | 'nothing';
const MEANS: Array<[string, Expect]> = [
    // The table of section 3
    ['missing sitesmith today', 'not today'], ["i'll miss sitesmith today", 'not today'], ['sitesmith aint happening tonight', 'not today'], ['no time for sitesmith today', 'not today'],
    ['not doing sitesmith today', 'not today'], ['find time for sitesmith', 'moves'], ['sitesmith needs to go somewhere else', 'moves'],
    ['aaj sitesmith nahi hoga', 'not today'], ['aaj sitesmith nahi ho payega', 'not today'],
    // Others like them
    ['cant do sitesmith today', 'not today'], ['wont get to sitesmith today', 'not today'], ["can't make sitesmith tonight", 'not today'], ['gonna miss sitesmith tonight sry', 'not today'], ['im missing sitesmith today', 'not today'],
    ['sitesmith isnt happening today', 'not today'], ["sitesmith won't happen today", 'not today'], ['not gonna do sitesmith today', 'not today'], ['not gonna make sitesmith today', 'not today'], ["i don't have time for sitesmith today", 'not today'],
    ['no energy for sitesmith tonight', 'not today'], ['too busy for sitesmith today', 'not today'], ['cant do sitesmith today cuz of a wedding', 'not today'], ['sitesmith today not possible', 'not today'],
    ['yaar aaj sitesmith nahi kar paunga', 'not today'], ['sitesmith aaj nhi ho paega', 'not today'], ['aaj sitesmith miss ho jayega', 'not today'], ['aaj sitesmith reh jayega', 'not today'], ['sitesmith aaj nahi kar sakta', 'not today'],
    ['cant do sitesmith today, tomorrow instead', 'not today'], ['cant do sitesmith today move it to sat', 'not today'], ['missing sitesmith today put it somewhere tmrw', 'not today'],
    ['need to find some time for sitesmith', 'moves'], ['can you find a slot for sitesmith', 'moves'], ['fit sitesmith in somewhere', 'moves'], ['squeeze in sitesmith tmrw', 'not today'], ['sitesmith needs a new time', 'moves'],
    ['sitesmith has to move', 'moves'], ['resched sitesmith pls', 'moves'], ['push sitesmith to tmrw', 'not today'], ['shift sitesmith to sat', 'not today'], ['do sitesmith tmrw instead', 'not today'], ['sitesmith tmrw instead', 'not today'],
    ['sitesmith ko kal shift kar do', 'not today'], ['give me another time for sitesmith', 'moves'], ['make room for sitesmith on sat', 'not today'], ['can we do sitesmith on saturday', 'not today'],
    // Talk: nothing changes
    ['should i skip sitesmith?', 'nothing'], ['might skip sitesmith', 'nothing'], ['idk if i can do sitesmith', 'nothing'], ['sitesmith was tough', 'nothing'], ['i miss sitesmith lol', 'nothing'], ['sitesmith is so fun', 'nothing'],
    ['maybe i cant do sitesmith today', 'nothing'], ['my friend cant make it to sitesmith today', 'nothing'], ["don't move sitesmith", 'nothing'], ["can't wait for sitesmith today", 'nothing'], ["can't believe sitesmith went that well", 'nothing'],
    ['when is sitesmith today?', 'nothing'], ['is sitesmith happening today?', 'nothing'], ['do i have time for sitesmith today?', 'nothing'], ['what if i cant do sitesmith today', 'nothing'], ['wish i could move sitesmith', 'nothing'],
    ['sitesmith shayad nahi hoga', 'nothing'], ["can't miss sitesmith today", 'nothing'], ['sitesmith is killing me', 'nothing'], ['thinking of skipping sitesmith', 'nothing'],
];
const ASKING = AIS.filter(([name]) => /asks|offers|no AI|no block|only the name/.test(name));
describe.each(ASKING)('what the words mean, with an AI that %s', (name, turn) => {
    it.each(MEANS)('"%s": %s', async (text, expected) => {
        // Talk is never read as an order by an AI that asks
        if (expected === 'nothing' && /gives/.test(name)) return;
        const db = setup(PLANS['today and tomorrow']()), before = list(db);
        use(turn);
        const reply = await say(db, text);
        others(db);
        if (expected === 'nothing') return expect([reply.text, list(db)]).toEqual([reply.text, before]);
        // Words the code alone is not sure of may be left to the AI, but never done wrong
        if (name === 'no AI' && list(db).join() === before.join()) return expect([text, reply.text]).toEqual([UNREAD, expect.stringContaining("I can't reach the AI")]);
        const now = at(db, TODAY)!;
        expect([text, reply.text, now === `${THU} 21:45`]).toEqual([text, reply.text, false]);
        if (expected === 'not today') expect([text, reply.text, now.slice(0, 10) > THU]).toEqual([text, reply.text, true]);
        if (/\b(?:sat|saturday)\b/.test(text)) expect(now.slice(0, 10)).toBe(SAT);
        if (/\b(?:tmrw|tomorrow|kal)\b/.test(text)) expect(now.slice(0, 10)).toBe(FRI);
        expect(at(db, NEXT)).toBe(`${FRI} 15:00`);
        expect(reply.undo).toBeTruthy();
        await back(db, reply.undo!);
        expect(list(db)).toEqual(before);
    });
});
const UNREAD = expect.stringMatching(/^$/);
it('missed, and it is over: open space the same day first', async () => {
    for (const [, turn] of ASKING) {
        const db = setup(PLANS['over today']());
        use(turn);
        await say(db, 'missed sitesmith');
        expect(at(db, TODAY)).toMatch(new RegExp(`^${THU} 1[2-9]`));
    }
});


it.each(['sitesmith was tough', 'might skip sitesmith'])('"%s", and the AI makes a swap of it: nothing changes', async text => {
    const db = setup(PLANS['later today']()), before = list(db);
    use(r => ({ kind: 'change', wants: [{ do: 'swap', id: short(r, 'SiteSmith'), with: short(r, 'Gym') }], say: '' }));
    await say(db, text);
    expect(list(db)).toEqual(before);
});
it('the AI wants to take off something else than they name: she does what they wrote', async () => {
    const db = setup(PLANS['later today'](), { todos: [{ id: '55555555-5555-4555-8555-555555555555', user_id: 'u1', title: 'Call the dentist', status: 'pending', due_date: THU }] });
    use(() => ({ kind: 'change', wants: [{ do: 'remove', id: 't1' }], say: '' }));
    expect((await say(db, 'missing sitesmith today')).text).toMatch(/^Moved SiteSmith to \d\d:\d\d tomorrow/);
});
