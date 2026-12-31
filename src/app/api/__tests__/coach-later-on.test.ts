/** Prompt 106: "no, later on Saturday" is later, on Saturday, and nothing is offered twice. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler, apiSuccess: (d: any) => d, apiError: (error: any) => ({ error }) }));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { POST as message } from '../coach/message/route';
import { POST as apply } from '../coach/apply/route';
import { POST as undo } from '../coach/undo/route';
import { GET as history } from '../coach/history/route';
import { oldButtons } from '@/lib/coach/old-buttons';

const TUE = '2026-12-29', WED = '2026-12-30', THU = '2026-12-31', FRI = '2027-01-01', SAT = '2027-01-02', SUN = '2027-01-03', MON = '2027-01-04';
const block = (id: string, title: string, date: string, at: string, extra: any = {}) => ({
    id, user_id: 'u1', title, context: title, date, start_time: `${at.slice(0, 5)}:00`, end_time: `${at.slice(6)}:00`,
    block_type: 'goal', status: 'planned', goal_id: title.trim().toLowerCase(), checklist: null, is_locked: false, ...extra,
});
const fixed = (id: string, title: string, date: string, at: string, block_type: string) => block(id, title, date, at, { block_type, goal_id: null });
const setup = (blocks: any[], extra: any = {}) => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Sam Example', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0 }],
    goals: ['Studying', 'Assignments', 'PlannrAI', 'Gym', 'Reading'].map(title => ({ id: title.toLowerCase(), user_id: 'u1', status: 'active', title, importance: 'medium', category: 'mind' })),
    schedule_blocks: structuredClone(blocks), coach_messages: [], coach_conversations: [], todos: [], commitments: [], ...extra,
});
const later = () => jest.setSystemTime(Date.now() + 5000);
async function say(db: any, text: string) {
    const res = await (await (message as any)({ supabase: db, user: { id: 'u1' } }, { message: text })).json();
    later();
    return { text: res.response.dialogue_response as string, options: (res.response.proposed_options || []) as any[], id: res.message_id, undo: res.undo_token, unreachable: res.unreachable };
}
async function tap(db: any, of: { id: string; options: any[] }, title: string) {
    const option_id = of.options.find(o => o.title === title).id;
    const res = await (await (apply as any)({ supabase: db, user: { id: 'u1' } }, { message_id: of.id, option_id })).json();
    later();
    return { text: res.reply.content as string, options: res.reply.options || [], id: res.reply.id, undo: res.undo_token };
}
const at = (db: any, id: string) => { const b = db.tables.schedule_blocks.find((x: any) => x.id === id); return b && `${b.date} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`; };
const all = (db: any) => structuredClone(db.tables.schedule_blocks);

/** Answers with these wants, turn by turn, the last one again and again. Ids are those of the tests. */
function answers(db: any, ...turns: any[][]) {
    let n = 0;
    callAI.mockImplementation(async (request: any) => {
        const short = (id: string) => {
            const b = db.tables.schedule_blocks.find((x: any) => x.id === id);
            if (!b) return id;
            const days = request.systemPrompt.split(/(?=(?:^|\n)(?:Today, |Tomorrow, )?(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day 2)/);
            const line = `${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)} ${b.title}`;
            for (const day of days.filter((d: string) => d.includes(b.date))) {
                const hit = day.split('\n').find((l: string) => l.includes(line))?.match(/(b\d+) /);
                if (hit) return hit[1];
            }
            throw new Error(`${id} is not in the facts`);
        };
        const wants = turns[Math.min(n++, turns.length - 1)].map(w => ({ ...w, ...(w.id ? { id: short(w.id) } : {}), ...(w.with ? { with: short(w.with) } : {}) }));
        return { success: true, data: { kind: 'change', wants, say: '' } };
    });
}
const nobody = () => callAI.mockResolvedValue({ success: false });

beforeEach(() => {
    jest.useFakeTimers({ now: new Date(`${WED}T19:19:00Z`), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] }); // 00:49 on Thursday in Kolkata
    callAI.mockReset().mockResolvedValue({ success: false });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

type Turn = any[] | null;
const FIRST = [{ do: 'move', id: 'plan', to: { day: SAT } }];
/** What the AI makes of the second message. It must not matter. */
const SECOND: Array<[string, Turn]> = [
    ['no AI', null], ['the AI is right', [{ do: 'move', id: 'plan', to: { day: SAT } }]], ['the AI takes another block', [{ do: 'move', id: 'gym', to: { day: SAT } }]],
    ['the AI makes a new one', [{ do: 'add', title: 'PlannrAI', to: { day: SAT, time: '15:00' } }]], ['the AI takes it off', [{ do: 'remove', id: 'plan' }]],
];
const WEEK = () => [block('plan', 'PlannrAI', FRI, '15:00-16:00'), block('gym', 'Gym', FRI, '17:00-18:00'), fixed('dinner', 'Dinner', SAT, '19:00-19:30', 'meal'), fixed('dinner5', 'Dinner', FRI, '19:00-19:30', 'meal')];
const start = async (second: Turn, blocks = WEEK()) => {
    const db = setup(blocks);
    if (second) answers(db, FIRST, second); else nobody();
    const first = await say(db, 'move plannrai to saturday');
    expect(first.text).toBe('Moved PlannrAI to 15:00 on Saturday.');
    return { db, first };
};
const plan = (db: any) => at(db, 'plan')!;
const back = async (db: any, token: string) => { await (undo as any)({ supabase: db, user: { id: 'u1' } }, { undo_token: token }); return plan(db); };

describe.each(SECOND)('%s', (_, second) => {
    it.each([
        ['no, later on saturday', `${SAT} 16:00-17:00`], ['later on saturday', `${SAT} 16:00-17:00`], ['saturday but later', `${SAT} 16:00-17:00`], ['No, later on Sat please', `${SAT} 16:00-17:00`],
        ['no, plannrai later on saturday', `${SAT} 16:00-17:00`], ['later that day', `${SAT} 16:00-17:00`],
        ['no, earlier on saturday', `${SAT} 14:00-15:00`], ['no, earlier', `${SAT} 14:00-15:00`],
        ['a bit later', `${SAT} 15:30-16:30`], ['no, a little earlier', `${SAT} 14:30-15:30`], ['an hour later', `${SAT} 16:00-17:00`], ['no, 2 hours earlier', `${SAT} 13:00-14:00`],
        ['no, after dinner', `${SAT} 19:45-20:45`], ['no, saturday evening', new RegExp(`^${SAT} (?:1[7-9]|2)`)], ['no, evening', new RegExp(`^${SAT} (?:1[7-9]|2)`)],
        ['not saturday', new RegExp(`^${SUN}`)], ["saturday doesn't work", new RegExp(`^${SUN}`)], ["no, can't do saturday", new RegExp(`^${SUN}`)],
        ['no, sunday', new RegExp(`^${SUN}`)], ['no, later', `${SAT} 16:00-17:00`], ['no, saturday', new RegExp(`^${SAT} (?!15:00)`)],
    ] as Array<[string, string | RegExp]>)('"%s"', async (text, to) => {
        const { db } = await start(second);
        const others = all(db).filter((b: any) => b.id !== 'plan');
        const res = await say(db, text);
        if (typeof to === 'string') expect(plan(db)).toBe(to); else expect(plan(db)).toMatch(to);
        expect(res.text).toMatch(/^Moved PlannrAI to /);
        expect(all(db).filter((b: any) => b.id !== 'plan')).toEqual(others);
        // One Undo, back to where it all began
        expect(await back(db, res.undo)).toBe(`${FRI} 15:00-16:00`);
    });

    it.each(['no, later on saturday', 'saturday but later', 'a bit later', 'no, earlier on saturday', 'not saturday', 'no, after dinner', 'no, saturday'])('"%s", after "Another time" was tapped once', async text => {
        const { db, first } = await start(second);
        const next = await tap(db, first, 'Another time');
        const now = plan(db);
        expect(now).toMatch(SAT);
        const res = await say(db, text);
        expect(res.text).not.toBe(next.text);
        expect([now, `${SAT} 15:00-16:00`]).not.toContain(plan(db));
        if (/later/.test(text)) { expect(plan(db)).toMatch(SAT); expect(plan(db) > now).toBe(true); }
        if (/earlier/.test(text)) { expect(plan(db)).toMatch(SAT); expect(plan(db) < now).toBe(true); }
        if (/dinner/.test(text)) expect(plan(db)).toBe(`${SAT} 19:45-20:45`);
        expect(plan(db).startsWith(SAT)).toBe(text !== 'not saturday');
        expect(await back(db, res.undo)).toBe(`${FRI} 15:00-16:00`);
    });

    it('said again and again, it goes on and never comes back', async () => {
        const { db } = await start(second);
        const seen = [plan(db)];
        for (const text of ['no, later on saturday', 'no, later on saturday', 'no, earlier on saturday', 'a bit later', 'no, saturday', 'no, saturday']) {
            const before = plan(db);
            const res = await say(db, text);
            expect(res.text).toMatch(/^Moved PlannrAI/);
            if (/later/.test(text)) expect(plan(db) > before).toBe(true);
            if (/earlier/.test(text)) expect(plan(db) < before).toBe(true);
            seen.push(plan(db));
        }
        expect(new Set(seen).size).toBe(seen.length);
        expect(seen.every(p => p.startsWith(SAT))).toBe(true);
    });

    it('"not saturday" holds for the rest of the conversation, until they name it', async () => {
        const { db } = await start(second);
        let res: any = await say(db, 'not saturday');
        for (let i = 0; i < 3 && res.options.length > 0; i++) { res = await tap(db, res, 'Another time'); expect(plan(db)).not.toMatch(SAT); }
        await say(db, 'no, saturday evening');
        expect(plan(db)).toMatch(SAT);
    });

    describe('nothing later that day', () => {
        const FULL = () => [...WEEK(), block('long', 'Reading', SAT, '16:10-22:30')];
        const ASKS = "Nothing's free later on Saturday. Sunday at 15:00 is free, want that?";
        it.each(['no, later on saturday', 'a bit later', 'later on saturday'])('"%s" is asked, and it stays where it is', async text => {
            const { db } = await start(second, FULL());
            const res = await say(db, text);
            expect(res.text).toBe(ASKS);
            expect(plan(db)).toBe(`${SAT} 15:00-16:00`);
            expect(res.options.map((o: any) => o.title)).toEqual(['Sunday at 15:00', 'Another time']);
        });
        it('yes, a tap, another time, and later than what was offered', async () => {
            for (const [answer, to] of [['yes', `${SUN} 15:00-16:00`], ['no, later on sunday', `${SUN} 16:00-17:00`], ['a bit later', `${SUN} 15:30-16:30`]]) {
                const { db } = await start(second, FULL());
                await say(db, 'no, later on saturday');
                await say(db, answer);
                expect(plan(db)).toBe(to);
            }
            const { db } = await start(second, FULL());
            const asked = await say(db, 'no, later on saturday');
            await tap(db, asked, 'Another time');
            expect([`${SAT} 15:00-16:00`, `${SUN} 15:00-16:00`]).not.toContain(plan(db));
        });
        it('"no" leaves it there', async () => {
            const { db } = await start(second, FULL());
            await say(db, 'no, later on saturday');
            await say(db, 'no');
            expect(plan(db)).toBe(`${SAT} 15:00-16:00`);
        });
    });
});

describe('where it is already', () => {
    it.each(['no, at 15:00', 'saturday', 'saturday afternoon', 'not sunday', '3pm'])('"%s": she says so and asks one thing', async text => {
        const { db } = await start(null);
        const res = await say(db, text);
        expect(res.text).toBe("PlannrAI's already at 15:00 on Saturday. When should it be?");
        expect(plan(db)).toBe(`${SAT} 15:00-16:00`);
        await say(db, '6pm');
        expect(plan(db)).toBe(`${SAT} 18:00-19:00`);
    });
    it('a request of its own for the same time', async () => {
        const { db } = await start(null);
        const res = await say(db, 'move plannrai to 3pm');
        expect(res.text).toBe("PlannrAI's already at 15:00 on Saturday. When should it be?");
    });
});

it('after a time they gave themselves it counts from there', async () => {
    for (const [text, to] of [['no, later on saturday', '12:00-13:00'], ['a bit later', '11:30-12:30'], ['no, after dinner', '19:45-20:45']]) {
        const db = setup(WEEK());
        nobody();
        await say(db, 'move plannrai to saturday at 11am');
        expect(plan(db)).toBe(`${SAT} 11:00-12:00`);
        const res = await say(db, text);
        expect(plan(db)).toBe(`${SAT} ${to}`);
        expect(await back(db, res.undo)).toBe(`${FRI} 15:00-16:00`);
    }
});
it('moved by hand since then: later than where it is now, and that stays theirs', async () => {
    const { db } = await start(null);
    Object.assign(db.tables.schedule_blocks.find((b: any) => b.id === 'plan'), { start_time: '10:00:00', end_time: '11:00:00' });
    const res = await say(db, 'a bit later');
    expect(plan(db)).toBe(`${SAT} 10:30-11:30`);
    expect(await back(db, res.undo)).toBe(`${SAT} 10:00-11:00`);
});
it.each(['later', 'maybe later', 'ok later', 'ask me later', 'remind me later', 'should it be later on saturday?', 'a day later', 'later this week'])('"%s" is not read as a place', async text => {
    const { db } = await start(null);
    await say(db, text);
    expect([`${SAT} 15:00-16:00`, `${SUN} 15:00-16:00`]).toContain(plan(db));
});
it('words the code does not know go to the AI, and its answer is later as well', async () => {
    const { db } = await start([{ do: 'move', id: 'plan', to: { day: SAT } }]);
    await say(db, 'could plannrai go on saturday but later cause i sleep long');
    expect(callAI).toHaveBeenCalledTimes(2);
    expect(plan(db)).toBe(`${SAT} 16:00-17:00`);
});

it('in random weeks: later is later, earlier is earlier, and nothing is on top of anything', async () => {
    let seed = 106;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
    const time = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    let asked = 0, moved = 0;
    for (let round = 0; round < 60; round++) {
        jest.setSystemTime(new Date(`${WED}T19:19:00Z`));
        const blocks = [block('plan', 'PlannrAI', FRI, '15:00-16:00')];
        for (const day of [THU, FRI, SAT, SUN]) {
            for (let m = 420 + rnd(8) * 15, i = 0; m < 1290; i++) {
                const long = 30 + rnd(12) * 15, end = Math.min(m + long, 1320);
                if (!(day === FRI && m < 960 && end > 900)) blocks.push(block(`${day}-${i}`, `Block${i}`, day, `${time(m)}-${time(end)}`, { goal_id: null, block_type: 'flex' }));
                m = end + rnd(8) * 15;
            }
        }
        const db = setup(blocks);
        nobody();
        await say(db, 'move plannrai to saturday');
        const seen = [plan(db)];
        for (let i = 0; i < 4; i++) {
            const text = ['no, later on saturday', 'a bit later', 'no, earlier on saturday', 'not saturday'][rnd(4)];
            const before = plan(db);
            if (!before.startsWith(SAT)) break;
            const res = await say(db, text);
            const now = plan(db);
            if (res.undo) {
                moved++;
                expect(seen).not.toContain(now);
                seen.push(now);
                if (text === 'not saturday') expect(now).not.toMatch(SAT);
                else { expect(now).toMatch(SAT); expect(/later/.test(text) ? now > before : now < before).toBe(true); }
            } else {
                asked++;
                expect(now).toBe(before);
                expect(res.text).toMatch(/\?$|left it where it is\.$/);
                break;
            }
            const own = db.tables.schedule_blocks.find((b: any) => b.id === 'plan');
            expect(db.tables.schedule_blocks.filter((b: any) => b.id !== 'plan' && b.date === own.date && b.start_time.slice(0, 5) < own.end_time.slice(0, 5) && b.end_time.slice(0, 5) > own.start_time.slice(0, 5))).toEqual([]);
        }
    }
    expect(moved).toBeGreaterThan(20);
    expect(asked).toBeGreaterThan(5);
});

describe('the button under older answers', () => {
    const withButton = async (db: any) => {
        const res: any = await (history as any)({ supabase: db, user: { id: 'u1' }, request: { nextUrl: { searchParams: new URLSearchParams() } } });
        const messages = res.messages.map((m: any) => ({ ...m, undoToken: m.undo_token }));
        const old = oldButtons(messages);
        return messages.filter((m: any) => m.options?.some((o: any) => o.another) && !m.selected_option_id && !old.has(m.id)).map((m: any) => m.content);
    };
    it('after a reload only the newest answer has it, and none once that is undone', async () => {
        const { db, first } = await start(null);
        for (const text of ['no, later on saturday', 'no, sunday', 'a bit later']) {
            const res = await say(db, text);
            expect(await withButton(db)).toEqual([res.text]);
        }
        const stale = await tap(db, first, 'Another time');
        expect(stale.text).toBe('That has changed since then. When do you want it?');
        const last = await say(db, 'no, saturday');
        expect(await withButton(db)).toEqual([last.text]);
        await back(db, last.undo);
        expect(await withButton(db)).toEqual([]);
    });
    it('gone as well after a time they gave themselves', async () => {
        const { db } = await start(null);
        await say(db, 'move plannrai to sunday at 11am');
        expect(await withButton(db)).toEqual([]);
    });
    it('another block changes nothing about it', async () => {
        const { db, first } = await start(null);
        await say(db, 'cancel gym on friday');
        expect(await withButton(db)).toEqual([first.text]);
    });
});
