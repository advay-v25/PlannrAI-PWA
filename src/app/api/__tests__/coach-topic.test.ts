/** Prompt 107: what the chat is about. An answer without a name is about that, whatever the AI says. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler, apiSuccess: (d: any) => d, apiError: (error: any) => ({ error }) }));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { POST as message } from '../coach/message/route';
import { POST as apply } from '../coach/apply/route';
import { POST as undo } from '../coach/undo/route';
import { POST as quick } from '../coach/quick-action/route';

const WED = '2026-12-30', THU = '2026-12-31', FRI = '2027-01-01', SAT = '2027-01-02', SUN = '2027-01-03';
const MISSED = '11111111-1111-4111-8111-111111111111', GYM = '22222222-2222-4222-8222-222222222222', MATHS = '33333333-3333-4333-8333-333333333333';
const block = (id: string, title: string, date: string, at: string, extra: any = {}) => ({
    id, user_id: 'u1', title, context: title, date, start_time: `${at.slice(0, 5)}:00`, end_time: `${at.slice(6)}:00`,
    block_type: 'goal', status: 'planned', goal_id: title.trim().toLowerCase(), checklist: null, is_locked: false, ...extra,
});
/** Yesterday's Studying was missed, and there is one tomorrow and one on Sunday as well. */
const WEEK = () => [
    block(MISSED, 'Studying', WED, '16:00-17:00', { status: 'missed' }), block('fri', 'Studying', FRI, '10:00-11:00'), block('sun', 'Studying', SUN, '10:00-11:00'),
    block(GYM, 'Gym', THU, '20:00-21:00'), block('dinner', 'Dinner', THU, '19:00-19:30', { block_type: 'meal', goal_id: null }),
];
const setup = (blocks: any[] = WEEK()) => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Sam Example', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0 }],
    goals: ['Studying', 'Gym', 'Maths'].map(title => ({ id: title.toLowerCase(), user_id: 'u1', status: 'active', title, importance: 'medium', category: 'mind' })),
    schedule_blocks: blocks, coach_messages: [], coach_conversations: [], todos: [], commitments: [],
});
const later = () => jest.setSystemTime(Date.now() + 5000);
const user = { id: 'u1' };
async function say(db: any, text: string) {
    const res = await (await (message as any)({ supabase: db, user }, { message: text })).json();
    later();
    return { text: res.response.dialogue_response as string, options: (res.response.proposed_options || []) as any[], id: res.message_id, undo: res.undo_token };
}
async function missed(db: any, ids = [MISSED]) {
    const res = await (await (quick as any)({ supabase: db, user }, { action: 'reschedule_missed', block_ids: ids })).json();
    later();
    return res.messages.at(-1);
}
async function tap(db: any, of: any, title: string) {
    const res = await (await (apply as any)({ supabase: db, user }, { message_id: of.id, option_id: of.options.find((o: any) => o.title === title).id })).json();
    later();
    return { text: res.reply.content as string, options: res.reply.options || [], id: res.reply.id, undo: res.undo_token };
}
const at = (db: any, id: string) => { const b = db.tables.schedule_blocks.find((x: any) => x.id === id); return b && `${b.date} ${b.start_time.slice(0, 5)}`; };
const topic = (db: any) => db.tables.coach_conversations[0].metadata.topic;
/** Everything but this one is where it was. */
const others = (db: any, ...but: string[]) => WEEK().filter(b => !but.includes(b.id)).forEach(b => expect([b.id, at(db, b.id)]).toEqual([b.id, `${b.date} ${b.start_time.slice(0, 5)}`]));
const short = (request: any, title: string, date: string) => {
    const lines: string[] = request.systemPrompt.split('\n');
    let day = '';
    for (const line of lines) {
        day = line.match(/2\d{3}-\d\d-\d\d/)?.[0] ?? day;
        const hit = day === date && line.match(/(b\d+) \d\d:\d\d-\d\d:\d\d (\w+)/);
        if (hit && hit[2] === title) return hit[1];
    }
    throw new Error(`${title} ${date} is not in the facts`);
};
type Turn = (request: any) => any;
const AIS: Array<[string, Turn | null]> = [
    ['no AI', null],
    ['the AI is right', r => ({ kind: 'change', wants: [{ do: 'move', id: short(r, 'Studying', WED), to: null }], say: '', answers: true })],
    ["the AI takes another day's Studying", r => ({ kind: 'change', wants: [{ do: 'move', id: short(r, 'Studying', FRI), to: { day: SAT } }], say: '', answers: true })],
    ['the AI gives no block', () => ({ kind: 'change', wants: [{ do: 'move', id: null, to: { day: SAT } }], say: '', answers: true })],
    ['the AI asks once more', () => ({ kind: 'unclear', wants: [], say: 'Which day works best for you?', answers: true })],
];
const use = (turn: Turn | null) => callAI.mockImplementation(async (r: any) => (turn ? { success: true, data: turn(r) } : { success: false }));

beforeEach(() => {
    jest.useFakeTimers({ now: new Date(`${THU}T06:32:00Z`), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] }); // 12:02 on Thursday in Kolkata
    callAI.mockReset().mockResolvedValue({ success: false });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

/** What each short answer to "I can move this: Studying: today at 16:00" has to do with the missed one. */
const SHORT: Array<[string, RegExp]> = [
    ['no, another day', /^2027-01-0\d /], ['saturday', new RegExp(`^${SAT}`)], ['saturday is good', new RegExp(`^${SAT}`)], ['sat works', new RegExp(`^${SAT}`)],
    ['tmrw?', new RegExp(`^${FRI} (?!10:00)`)], ['later', new RegExp(`^${THU} (?:1[7-9]|2[12])`)], ['k', new RegExp(`^${THU} 16:00`)], ['bet', new RegExp(`^${THU} 16:00`)],
    ['after dinner', new RegExp(`^${THU} (?:19:30|2)`)], ['make it 6', new RegExp(`^${THU} 18:00`)], ['6?', new RegExp(`^${THU} 18:00`)], ['idk you pick', new RegExp(`^${THU} 16:00`)],
    ['not today', /^2027-01-0\d /], ['nah another time', /^(?!2026-12-31 16:00)202[67]-/], ['sat evening', new RegExp(`^${SAT} (?:1[7-9]|2)`)], ['whatever', new RegExp(`^${THU} 16:00`)],
];

describe.each(AIS)('%s', (_, turn) => {
    it('his chat, word for word', async () => {
        const db = setup();
        use(turn);
        const offer = await missed(db);
        expect(offer.content).toMatch(/I can move this:\s+Studying: today at 16:00/);
        const second = await say(db, 'no, another day');
        expect(second.text).toMatch(/^Moved Studying to \d\d:\d\d (?:tomorrow|on \w+)\./);
        expect(second.options.map(o => o.title)).toEqual(['Another time']);
        expect(second.undo).toBeTruthy();
        const third = await say(db, 'saturday is good');
        expect(third.text).toMatch(/^Moved Studying to \d\d:\d\d on Saturday\./);
        expect(at(db, MISSED)).toMatch(new RegExp(`^${SAT}`));
        others(db, MISSED);
        await (undo as any)({ supabase: db, user }, { undo_token: third.undo });
        others(db);
    });
    it.each(SHORT)('"%s" is about the missed one', async (text, where) => {
        const db = setup();
        use(turn);
        await missed(db);
        const res = await say(db, text);
        expect(at(db, MISSED)).toMatch(where);
        expect(res.text).toMatch(/^Moved Studying to \d\d:\d\d/);
        expect(res.text).not.toMatch(/\?/);
        others(db, MISSED);
        expect(callAI).not.toHaveBeenCalled();
    });
});
it('no and forget it change nothing, and "forget it" ends it', async () => {
    for (const [text, stays] of [['nah', true], ['nahi yaar', true], ['forget it', false], ['nvm', false]] as const) {
        const db = setup();
        await missed(db);
        expect((await say(db, text)).text).toBe('OK, leaving it.');
        others(db);
        expect(!!topic(db)).toBe(stays);
        // Said no to: a "yes" afterwards does not do it after all
        await say(db, 'ok');
        others(db);
    }
});
it('several in one offer: "saturday" is for all of them', async () => {
    const db = setup([...WEEK(), block(MATHS, 'Maths', WED, '14:00-15:00', { status: 'missed' })]);
    const offer = await missed(db, [MISSED, MATHS]);
    expect(topic(db).blocks.sort()).toEqual([MISSED, MATHS]);
    expect(offer.options).toHaveLength(1);
    const res = await say(db, 'sat works');
    expect(res.text).toMatch(/Studying/);
    expect(res.text).toMatch(/Maths/);
    for (const id of [MISSED, MATHS]) expect(at(db, id)).toMatch(new RegExp(`^${SAT}`));
    others(db, MISSED);
});

/** Longer ones go to the AI, and the topic holds its answer. */
describe.each(AIS.slice(1))('longer messages, %s', (_, turn) => {
    it.each([
        ['im so dead today can we do another day', /^2027-01-0\d /], ["ngl today's packed, sat would be nicer for this", new RegExp(`^${SAT}`)],
        ['hmm i have a thing then, saturday evening after everything is better', new RegExp(`^${SAT} (?:1[7-9]|2)`)],
    ])('"%s"', async (text, where) => {
        const db = setup();
        use(turn);
        await missed(db);
        const res = await say(db, text);
        expect(callAI).toHaveBeenCalled();
        others(db, MISSED);
        expect([res.text, at(db, MISSED)]).toEqual([expect.stringMatching(/^Moved Studying/), expect.stringMatching(where)]);
    });
});
const talk = (text: string): Turn => () => ({ kind: 'chat', wants: [], say: text });

describe('longer conversations', () => {
    it('eight short messages about one block, with talk in between', async () => {
        const db = setup();
        use(talk('Fair enough.'));
        await missed(db);
        const seen: string[] = [];
        for (const text of ['nah another day', 'lol ok', 'hmm my teacher is so annoying', 'sat instead', 'bit later', 'ty', 'no 6', 'actually sunday']) {
            const res = await say(db, text);
            expect(res.text).not.toMatch(/can't tell|Nothing's open/);
            others(db, MISSED);
            seen.push(at(db, MISSED)!);
        }
        expect(seen[0] > `${THU} 24`).toBe(true);
        expect(seen[2]).toBe(seen[0]);
        expect(seen[3]).toMatch(new RegExp(`^${SAT}`));
        expect(seen[4] > seen[3]).toBe(true);
        expect(seen[5]).toBe(seen[4]);
        expect(seen[6]).toBe(`${SAT} 18:00`);
        expect(seen[7]).toMatch(new RegExp(`^${SUN}`));
    });
    it('talk after an offer does not end it, and what was turned down never comes back', async () => {
        const db = setup();
        use(talk('That sounds rough.'));
        await missed(db);
        await say(db, 'my head hurts so bad');
        expect(topic(db).blocks).toEqual([MISSED]);
        const places = [`${THU} 16:00`];
        for (const text of ['nah another time', 'another time', 'some other day', 'not friday', 'another time']) {
            await say(db, text);
            const now = at(db, MISSED)!;
            expect(places).not.toContain(now);
            places.push(now);
            others(db, MISSED);
        }
        expect(places.slice(-2).every(p => !p.startsWith(FRI))).toBe(true);
    });
    it('"yes" is about what she asked last, and not about the offer before it', async () => {
        const db = setup();
        use(talk('Did you sleep at all?'));
        await missed(db);
        await say(db, 'im so tired');
        await say(db, 'yes');
        expect(at(db, MISSED)).toBe(`${WED} 16:00`);
    });
});
describe('two topics after each other', () => {
    const gym: Turn = r => ({ kind: 'change', wants: [{ do: 'move', id: short(r, 'Gym', THU), to: { time: '18:00' } }], say: '' });
    it.each([['right', gym], ['wrong', (r: any) => ({ kind: 'change', wants: [{ do: 'move', id: short(r, 'Studying', FRI), to: { day: SUN } }], say: '' })], ['no', null]] as Array<[string, Turn | null]>)('Studying, then Gym, then "that one to sunday" (%s AI)', async (_, turn) => {
        const db = setup();
        await missed(db);
        await say(db, 'sat works');
        const studying = at(db, MISSED);
        use(gym);
        await say(db, 'move gym to 6');
        expect(at(db, GYM)).toBe(`${THU} 18:00`);
        use(turn);
        await say(db, 'that one to sunday');
        expect(at(db, GYM)).toMatch(new RegExp(`^${SUN}`));
        expect(at(db, MISSED)).toBe(studying);
        others(db, MISSED, GYM);
    });
    it('a question about Gym makes it Gym', async () => {
        const db = setup();
        await missed(db);
        use(() => ({ kind: 'question', wants: [], say: 'Gym is from 20:00 to 21:00 today.' }));
        await say(db, 'whens gym');
        expect(topic(db).blocks).toEqual([GYM]);
        use(r => ({ kind: 'change', wants: [{ do: 'move', id: short(r, 'Studying', FRI), to: { time: '18:00' } }], say: '' }));
        await say(db, 'can that be at 6');
        expect(at(db, GYM)).toBe(`${THU} 18:00`);
        others(db, GYM);
    });
    it('a name leaves the topic: "gym to saturday"', async () => {
        const db = setup();
        await missed(db);
        use(r => ({ kind: 'change', wants: [{ do: 'move', id: short(r, 'Gym', THU), to: { day: SAT } }], say: '' }));
        await say(db, 'nah do gym on saturday instead');
        expect(at(db, GYM)).toMatch(new RegExp(`^${SAT}`));
        others(db, GYM);
    });
});
it('the AI is told what it is about', async () => {
    const db = setup();
    use(talk('Fair enough.'));
    await missed(db);
    await say(db, 'my day is a mess honestly');
    const sent = callAI.mock.calls[0][0].systemPrompt;
    expect(sent).toMatch(/You are talking about b\d+ Studying \(missed 16:00 yesterday\)\. You offered 16:00 today and wait for their answer\./);
});
it('a tapped option and an undone one are the topic too', async () => {
    const db = setup();
    const offer = await missed(db);
    const done = await tap(db, offer, 'Do it');
    expect(topic(db)).toMatchObject({ blocks: [MISSED], state: 'moved' });
    await say(db, 'no sat');
    expect(at(db, MISSED)).toMatch(new RegExp(`^${SAT}`));
    expect(done.undo).toBeTruthy();
    others(db, MISSED);
});

it.each(['push it back pls', 'shift it a little', 'can you push that', 'move it to sunday', 'reschedule it', 'reschedule studying'])('without AI, "%s" is the missed one and not another day\'s', async text => {
    const db = setup();
    await missed(db);
    await say(db, text);
    others(db, MISSED);
});
it('"studying to saturday" is the one they were talking about', async () => {
    for (const turn of [null, (r: any) => ({ kind: 'change', wants: [{ do: 'move', id: short(r, 'Studying', FRI), to: { day: SAT } }], say: '' })]) {
        const db = setup();
        use(turn);
        await missed(db);
        await say(db, 'move studying to saturday');
        expect(at(db, MISSED)).toMatch(new RegExp(`^${SAT}`));
        others(db, MISSED);
        // Another day named: that one it is
        await say(db, "move sunday's studying to 6pm");
        expect(at(db, MISSED)).toMatch(new RegExp(`^${SAT}`));
    }
});

it('the day and the time are always in it', async () => {
    const db = setup();
    use(null);
    await missed(db);
    for (const text of ['later', 'make it 6', 'sat', 'bit earlier', 'tmrw', 'actually today', 'evening']) {
        const { text: answer } = await say(db, text);
        expect(answer).toMatch(/\d\d:\d\d (?:today|tomorrow|on \w+day)/);
    }
});

describe('"instead of Gym?": what is said about Gym is an answer', () => {
    const full = () => [
        block(MISSED, 'Studying', WED, '16:00-17:00', { status: 'missed' }),
        ...[THU, FRI, SAT, SUN].flatMap(d => [block(`c${d}`, 'College', d, '07:00-18:00', { block_type: 'anchor', goal_id: null }), block(`n${d}`, 'Family', d, '19:00-23:00', { block_type: 'anchor', goal_id: null })]),
        block(GYM, 'Gym', THU, '18:00-19:00'), ...[FRI, SAT, SUN].map(d => block(`g${d}`, 'Gym', d, '18:00-19:00')),
    ];
    const start = async () => {
        const db = setup(full());
        db.tables.goals.find((g: any) => g.id === 'studying').importance = 'high';
        db.tables.goals.find((g: any) => g.id === 'gym').importance = 'low';
        const res = await say(db, 'i missed studying yesterday, reschedule it');
        expect(res.text).toMatch(/instead of Gym\?/);
        return db;
    };
    it('and when the AI takes yet another block for it', async () => {
        const db = await start();
        use(r => ({ kind: 'change', wants: [{ do: 'move', id: short(r, 'Gym', FRI), to: { time: '18:00', length: 60 } }], say: '' }));
        await say(db, 'not the gym one pls');
        expect([at(db, GYM), at(db, `g${FRI}`)]).toEqual([`${THU} 18:00`, `${FRI} 18:00`]);
    });
    it.each([["but i really want to go to gym", false], ["i dont wanna lose gym", false], ['i can live without gym for once', true], ['gym next week is enough', true]] as Array<[string, boolean]>)('%s', async (text, yes) => {
        const db = await start();
        use(r => ({ kind: 'change', wants: [{ do: yes ? 'remove' : 'move', id: short(r, 'Gym', THU), to: null }], say: '' }));
        const res = await say(db, text);
        if (yes) expect(res.text).toMatch(/^Moved Studying to 18:00 today, and Gym is off/);
        expect(at(db, GYM)).toBe(yes ? undefined : `${THU} 18:00`);
        expect(at(db, MISSED)).toBe(yes ? `${THU} 18:00` : `${WED} 16:00`);
    });
});

it('"change it back" at the end of a longer message is an undo, whatever time the AI makes up', async () => {
    const db = setup();
    await missed(db);
    await say(db, 'sat');
    use(r => ({ kind: 'change', wants: [{ do: 'move', id: short(r, 'Studying', SAT), to: { day: THU, time: '20:00' } }], say: '' }));
    await say(db, 'oh no i misread that, can you put it back');
    others(db);
});
it('"aint happening" asks for another time, and "ho gayi" is done', async () => {
    const db = setup();
    use(r => ({ kind: 'change', wants: [{ do: 'remove', id: short(r, 'Gym', THU) }], say: '' }));
    await say(db, 'gym aint happening tonight');
    expect(at(db, GYM)).toBeTruthy();
    expect(at(db, GYM)).not.toBe(`${THU} 20:00`);
    const other = setup();
    await say(other, 'gym ho gayi');
    expect(other.tables.schedule_blocks.find((b: any) => b.id === GYM).status).toBe('done');
});

const hm = (time: string) => time.slice(0, 5);
/** The same weeks every time. */
const random = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
it.each(Array.from({ length: 60 }, (_, i) => i + 1))('random week %i: only the one they talk about moves, onto free time, and nothing turned down comes back', async seed => {
    const next = random(seed), pick = <T>(list: T[]) => list[Math.floor(next() * list.length)];
    const blocks = [block(MISSED, 'Studying', WED, '16:00-17:00', { status: 'missed' })];
    for (const [d, date] of [THU, FRI, SAT, SUN].entries()) for (let h = 8, n = 0; h < 21; n++) {
        h += 1 + Math.floor(next() * 3);
        const start = `${String(h).padStart(2, '0')}:00`, end = `${String(h + 1).padStart(2, '0')}:00`;
        if (h < 21) blocks.push(block(`r${d}${n}`, pick(['Studying', 'Gym', 'Maths']), date, `${start}-${end}`));
        h++;
    }
    const db = setup(blocks);
    const before = structuredClone(blocks);
    await missed(db);
    const refused: string[] = [];
    for (let i = 0; i < 6; i++) {
        const was = at(db, MISSED)!;
        const text = pick(['nah another time', 'another day pls', 'later', 'bit earlier', 'sat', 'sunday works', 'tmrw?', 'not saturday', 'evening', 'whatever', 'lol ok', 'something else?']);
        const res = await say(db, text);
        expect(res.text).not.toMatch(/can't tell|didn't get|wrong on my side/);
        const now = at(db, MISSED)!;
        for (const b of before.filter(x => x.id !== MISSED)) expect([text, b.id, at(db, b.id)]).toEqual([text, b.id, `${b.date} ${b.start_time.slice(0, 5)}`]);
        const mine = db.tables.schedule_blocks.find((x: any) => x.id === MISSED);
        if (now !== was) {
            expect(now > `${THU} 12`).toBe(true);
            for (const o of db.tables.schedule_blocks) if (o.id !== MISSED && o.date === mine.date) expect([text, hm(o.start_time) >= hm(mine.end_time) || hm(o.end_time) <= hm(mine.start_time)]).toEqual([text, true]);
            if (/another|else/.test(text)) expect(refused).not.toContain(now);
            refused.push(was, now);
        }
    }
});

describe('something else is on at that time', () => {
    const CLASH = ["i've my piano lesson then", 'it overlaps with school', "cant, i have a dentist appointment at that time", 'us time class hai yaar', "my cousin's party is then", 'that would be right in the middle of lunch', 'theres a family thing at the same time', 'that clashes w gym'];
    const FINE = ['i have time then', 'i have nothing then', "i'm free at that time", 'ok i got it then', "that doesn't clash with anything", 'perfect i have a free slot then', 'time hai tab'];
    it.each(CLASH)('"%s" is a no to that time, even when the AI reads a yes', async text => {
        for (const turn of [() => ({ kind: 'change', wants: [], reply: 'yes', say: '' }), () => ({ kind: 'chat', wants: [], say: 'Oh, sounds busy!' }), (r: any) => ({ kind: 'change', wants: [{ do: 'remove', id: short(r, 'Gym', THU) }], say: '' })]) for (const moved of [false, true]) {
            const db = setup();
            await missed(db);
            if (moved) await say(db, 'bet');
            use(turn);
            const res = await say(db, text);
            expect(res.text).toMatch(/^Moved Studying to/);
            expect(at(db, MISSED)).not.toBe(`${THU} 16:00`);
            expect(at(db, MISSED)).not.toBe(`${WED} 16:00`);
            others(db, MISSED);
        }
    });
    it.each(FINE)('"%s" is none', async text => {
        const db = setup();
        await missed(db);
        use(() => ({ kind: 'change', wants: [], reply: 'yes', say: '' }));
        await say(db, text);
        expect(at(db, MISSED)).toBe(`${THU} 16:00`);
        others(db, MISSED);
    });
});
