/** Prompt 114: "on Thursday", said on a Thursday. The day a block is on says which block, not where it goes. */
import { fakeSupabase } from '@/test-utils/fake-supabase';
import { askFor } from '@/test-utils/weeks';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler }));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { shiftDate } from '@/lib/coach/block-resolver';
import { carryOut } from '@/lib/coach/carry-out';
import { untilSunday } from '@/lib/coach/core-rules';
import { saidThatDay } from '@/lib/coach/which';
import { POST as message } from '../coach/message/route';

const MONDAY = '2026-12-28';
const NAMES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const GUITAR = '11111111-1111-4111-8111-111111111111';
const block = (id: string, title: string, date: string, at: string, extra: any = {}) => ({
    id, user_id: 'u1', title, context: title, date, start_time: `${at.slice(0, 5)}:00`, end_time: `${at.slice(6)}:00`,
    block_type: 'goal', status: 'planned', goal_id: title.toLowerCase(), checklist: null, is_locked: false, ...extra,
});
/** One Guitar, `ahead` days from today, or over already. */
function setup(date: string, at: string, extra: any[] = []) {
    return fakeSupabase({
        profiles: [{ id: 'u1', full_name: 'Sam Example', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:30', morning_routine_mins: 0 }],
        goals: ['Guitar', 'Maths'].map(title => ({ id: title.toLowerCase(), user_id: 'u1', status: 'active', title, importance: 'medium', category: 'craft', minutes_per_day: 45 })),
        schedule_blocks: [block(GUITAR, 'Guitar', date, at), ...extra],
        coach_messages: [], coach_conversations: [], todos: [], commitments: [],
    });
}
const place = (db: any, id = GUITAR) => { const b = db.tables.schedule_blocks.find((x: any) => x.id === id); return b ? `${b.date} ${b.start_time.slice(0, 5)}` : 'gone'; };
async function say(db: any, text: string) {
    const res = await (await (message as any)({ supabase: db, user: { id: 'u1' } }, { message: text })).json();
    jest.setSystemTime(Date.now() + 5000);
    return { text: res.response.dialogue_response as string, options: (res.response.proposed_options || []) as any[] };
}
type Ai = (id: string | null, today: string, right: string | null) => any;
const move = (to: any) => (id: string | null) => ({ kind: 'change', wants: [{ do: 'move', id, to }], say: '' });
const AIS: Record<string, Ai | null> = {
    'no place': id => move(null)(id),
    'today as the place': (id, today) => move({ day: today })(id),
    'next week as the place': (id, today) => move({ day: shiftDate(today, 7) })(id),
    'the right day': (id, _, right) => move(right ? { day: right } : null)(id),
    'no block': () => ({ kind: 'unclear', wants: [], say: 'When would you like to do Guitar?' }),
    'no AI': null,
};
function use(ai: Ai | null, today: string, right: string | null) {
    callAI.mockImplementation(async (r: any) => (ai && r.purpose === 'read'
        ? { success: true, data: ai(r.systemPrompt.match(/^(b\d+) [^\n]*Guitar/m)?.[1] ?? null, today, right) } : { success: false }));
}
const at = (date: string, time: string) => jest.useFakeTimers({ now: new Date(`${date}T${time}:00+05:30`), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });

beforeEach(() => { callAI.mockReset(); for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {}); });
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

const capital = (d: string) => d[0].toUpperCase() + d.slice(1);
const WHICH = [
    'reschedule guitar on DAY', 'reschedule the TIME guitar on DAY', 'move the DAY guitar', "move DAY's guitar", 'push the SHORT guitar back', 'reschedule the guitar on DAY',
    "reschedule today's guitar", 'move the guitar on DAY somewhere else', "can't do guitar on DAY", 'missing guitar on DAY', 'DAY guitar needs another time', 'DAY ka guitar shift kar do',
];
const TONIGHT = ["reschedule tonight's guitar", "move this evening's guitar", 'reschedule guitar tonight', 'aaj ka guitar shift kar do'];
/** When it is, and where it is: ahead or over. */
const WHEN: Array<[string, string, string]> = [
    ['in the morning, ahead', '08:10', '17:00-17:45'], ['at night, ahead', '21:07', '22:00-22:45'], ['at night, over', '21:07', '17:00-17:45'], ['in the morning, over', '11:10', '08:00-08:45'],
];

describe.each(NAMES)('on a %s', name => {
    const today = shiftDate(MONDAY, NAMES.indexOf(name)), sunday = untilSunday(today).at(-1)!;
    const fill = (text: string, time: string) => text.replace(/DAY/g, name).replace('SHORT', name.slice(0, 3)).replace('TIME', time);
    describe.each(WHEN)('%s', (_, now, where) => {
        const evening = where >= '17';
        it.each(Object.keys(AIS))('with an AI that gives %s', async kind => {
            const wrong: string[] = [];
            for (const line of [...WHICH, ...(evening ? TONIGHT : [])]) {
                const text = fill(line, where.slice(0, 5)), db = setup(today, where);
                at(today, now); use(AIS[kind], today, null);
                const reply = await say(db, text), is = place(db);
                const date = is.slice(0, 10), stays = is === `${today} ${where.slice(0, 5)}`;
                // On a Sunday night there is nothing left of the week: then next week is only offered
                const offered = today === sunday && stays && /want that\?$|no room for/i.test(reply.text);
                const ok = offered || (!stays && date >= today && date <= sunday);
                if (!ok) wrong.push(`${text} | ${is} | ${reply.text}`);
                if (/can't do|missing/.test(line) && !stays && date === today) wrong.push(`${text} | same day | ${reply.text}`);
            }
            expect(wrong).toEqual([]);
        });
        it.each(Object.keys(AIS))('to another day, with an AI that gives %s', async kind => {
            const wrong: string[] = [];
            for (const other of [1, 2, 3, 4, 5, 6]) {
                const to = shiftDate(today, other), toName = NAMES[(NAMES.indexOf(name) + other) % 7];
                for (const line of ['reschedule the guitar on DAY to OTHER', "move DAY's guitar to OTHER", "move today's guitar to OTHER", 'move the DAY guitar to OTHER', 'aaj ka guitar OTHER ko shift kar do']) {
                    const text = fill(line, '').replace('OTHER', toName), db = setup(today, where);
                    at(today, now); use(AIS[kind], today, to);
                    const reply = await say(db, text), is = place(db);
                    if (is.slice(0, 10) !== to) wrong.push(`${text} | ${is} | ${reply.text}`);
                }
            }
            expect(wrong).toEqual([]);
        });
        it.each(Object.keys(AIS))('next week when they say so, with an AI that gives %s', async kind => {
            const wrong: string[] = [];
            for (const line of ['move guitar to DAY', 'move guitar to next DAY', "move today's guitar to next DAY", 'reschedule guitar to DAY']) {
                const text = fill(line, ''), db = setup(today, where), to = shiftDate(today, 7);
                at(today, now); use(AIS[kind], today, to);
                const reply = await say(db, text), is = place(db);
                if (is.slice(0, 10) !== to) wrong.push(`${text} | ${is} | ${reply.text}`);
            }
            expect(wrong).toEqual([]);
        });
    });
});

const THU = '2026-12-31', FRI = '2027-01-01', SAT = '2027-01-02', NEXT_THU = '2027-01-07';
const SECOND = '22222222-2222-4222-8222-222222222222', MATHS = '33333333-3333-4333-8333-333333333333';
const next = () => block(SECOND, 'Guitar', NEXT_THU, '17:00-17:45'), maths = () => block(MATHS, 'Maths', THU, '18:30-19:30');
const doing = (what: string, to: any = null): Ai => id => ({ kind: 'change', wants: [{ do: what, id, to }], say: '' });
const length = (db: any) => { const b = db.tables.schedule_blocks.find((x: any) => x.id === GUITAR); return (+b.end_time.slice(0, 2) * 60 + +b.end_time.slice(3, 5)) - (+b.start_time.slice(0, 2) * 60 + +b.start_time.slice(3, 5)); };

describe('one today and one next Thursday', () => {
    it.each([['21:07', '22:00-22:45'], ['21:07', '17:00-17:45'], ['08:10', '17:00-17:45']])('at %s, with it at %s, she asks which one', async (now, where) => {
        for (const text of ['reschedule guitar on thursday', 'move the thursday guitar']) for (const kind of Object.keys(AIS).slice(0, 4)) {
            const db = setup(THU, where, [next()]);
            at(THU, now); use(AIS[kind], THU, null);
            const reply = await say(db, text);
            expect([text, kind, place(db), place(db, SECOND), reply.text]).toEqual([text, kind, `${THU} ${where.slice(0, 5)}`, `${NEXT_THU} 17:00`, expect.stringMatching(/^Which Guitar/)]);
        }
    });
    it.each(["reschedule today's guitar", "move tonight's guitar", 'aaj ka guitar shift kar do'])('"%s" is about today', async text => {
        const db = setup(THU, '22:00-22:45', [next()]);
        at(THU, '21:07'); use(AIS['today as the place'], THU, null);
        await say(db, text);
        expect(place(db)).not.toBe(`${THU} 22:00`);
        expect([place(db) < '2027-01-04', place(db, SECOND)]).toEqual([true, `${NEXT_THU} 17:00`]);
    });
    it.each(["cancel next thursday's guitar", 'cancel guitar next thursday'])('"%s" leaves the one of today', async text => {
        const db = setup(THU, '22:00-22:45', [next()]);
        at(THU, '21:07'); callAI.mockImplementation(async (r: any) => (r.purpose === 'read' ? { success: true, data: doing('remove')(r.systemPrompt.match(/^(b\d+) 17:00-17:45 Guitar/m)?.[1] ?? null, THU, null) } : { success: false }));
        await say(db, text);
        expect(place(db)).toBe(`${THU} 22:00`);
    });
});

describe('other things on the day it is on', () => {
    beforeEach(() => at(THU, '15:00'));
    it.each(['cancel guitar on thursday', "skip tonight's guitar", "cancel today's guitar", 'cancel the thursday guitar'])('"%s" takes off the one of today', async text => {
        for (const ai of [doing('remove'), doing('remove', { day: THU }), null]) {
            const db = setup(THU, '17:00-17:45'); use(ai, THU, null);
            await say(db, text);
            expect([text, place(db)]).toEqual([text, 'gone']);
        }
    });
    it.each(['make guitar on thursday longer', "make today's guitar 30 min longer", 'extend guitar on thursday by 30 minutes', 'extend guitar by 30 minutes', "make tonight's guitar 75 minutes"])('"%s" keeps its day and time', async text => {
        for (const ai of [doing('move', { length: 30 }), doing('move', { day: THU, length: 30 }), doing('move', { day: NEXT_THU, length: 30 })]) {
            const db = setup(THU, '17:00-17:45'); use(ai, THU, null);
            const reply = await say(db, text);
            expect([text, reply.text, place(db), length(db)]).toEqual([text, reply.text, `${THU} 17:00`, 75]);
        }
    });
    it.each(['swap guitar and maths on thursday', "swap today's guitar and maths"])('"%s" swaps the two of today', async text => {
        const db = setup(THU, '17:00-17:45', [maths()]);
        callAI.mockImplementation(async (r: any) => (r.purpose === 'read' ? { success: true, data: { kind: 'change', say: '', wants: [{ do: 'swap', id: r.systemPrompt.match(/^(b\d+) [^\n]*Guitar/m)[1], with: r.systemPrompt.match(/^(b\d+) [^\n]*Maths/m)[1] }] } } : { success: false }));
        const reply = await say(db, text);
        expect([reply.text, place(db), place(db, MATHS)]).toEqual([reply.text, `${THU} 18:30`, `${THU} 17:00`]);
    });
    it.each(["can't do guitar on thursday", "can't make it to today's guitar", 'cant do guitar tonight', 'aaj guitar nahi ho payega'])('"%s" goes to another day of this week', async text => {
        for (const kind of ['no place', 'today as the place', 'next week as the place', 'no block']) {
            const db = setup(THU, '17:00-17:45'); use(AIS[kind], THU, null);
            const reply = await say(db, text);
            expect([text, kind, reply.text, place(db)]).toEqual([text, kind, reply.text, expect.stringMatching(/^2027-01-0[1-3] /)]);
        }
    });
    it.each([
        ['move the thursday guitar to 8pm', `${THU} 20:00`], ["push tonight's guitar to 20:00", `${THU} 20:00`], ['reschedule guitar on thursday to saturday at 10am', `${SAT} 10:00`], ['move guitar from thursday to friday', FRI], ['aaj ka guitar kal pe shift kar do', FRI],
        ['put guitar on friday', FRI], ['guitar on thursday, move it to saturday', SAT], ['do guitar on friday instead', FRI], ['reschedule guitar on thursday evening to friday morning', FRI],
    ])('"%s"', async (text, to) => {
        for (const kind of ['no place', 'today as the place', 'next week as the place']) {
            const db = setup(THU, '17:00-17:45'); use(AIS[kind], THU, null);
            const reply = await say(db, text);
            expect([text, kind, reply.text, place(db)]).toEqual([text, kind, reply.text, expect.stringContaining(to)]);
        }
    });
    it('a taken time next week is not talked about', async () => {
        const db = setup('2026-12-30', '21:00-21:45', [block(MATHS, 'Maths', '2027-01-06', '20:15-21:30')]);
        at('2026-12-30', '20:00'); use(AIS['no place'], '2026-12-30', null);
        const reply = await say(db, 'reschedule the 21:00 guitar on wednesday');
        expect([reply.text, place(db) < '2027-01-04']).toEqual([expect.not.stringMatching(/Maths|6 Jan/), true]);
    });
});

describe('the gate', () => {
    const guitar = block(GUITAR, 'Guitar', THU, '17:00-17:45'), clock = { today: THU, calendarDate: THU, time: '15:00' };
    it.each([['reschedule guitar on thursday', false], ["move today's guitar", false], ['move the thu guitar', false], ['push guitar back', false], ['move guitar to thursday', true], ['move guitar to next thursday', true], ['put guitar on thursday', true], ['move guitar to 7 jan', true]])('"%s": to next Thursday? %s', (text, ok) => {
        expect(saidThatDay(text, NEXT_THU, guitar, clock)).toBe(ok);
    });
    it('stops a day of next week that nobody wrote, whoever read it', async () => {
        at(THU, '15:00');
        const db = setup(THU, '17:00-17:45');
        const env: any = { supabase: db, userId: 'u1', conversation: { id: 'c', metadata: {} }, today: THU, calendarDate: THU, time: '15:00', context: async () => ({ schedule: {}, goals: [] }) };
        await carryOut(env, [{ kind: 'move', text: 'reschedule guitar on thursday', block_id: GUITAR, destination: { date: NEXT_THU }, may_mean_new: false }]);
        expect(place(db) > `${THU} 00:00` && place(db) < '2027-01-04').toBe(true);
    });
});

/** The random weeks again, with sentences that name the day of the block. Half of them on that very day. */
const SHIFTS = ['reschedule X on DAY', 'reschedule the TIME X on DAY', 'move the DAY X', "move DAY's X", 'push the X on DAY back', "can't do X on DAY", 'DAY ka X shift kar do'];
const TODAYS = ["reschedule today's X", 'aaj ka X shift kar do', "can't do X today"];
const OFFER = /^Which \w+, the one at |instead of \w+\? |is free, want that\?$|There's no room for |is locked/;
const minutes = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const rows = (db: any) => db.tables.schedule_blocks.map((b: any) => ({ id: b.id, title: b.title, date: b.date, start: minutes(b.start_time), end: minutes(b.end_time) }));
it.each(Array.from({ length: 1000 }, (_, i) => i + 1))('week %i', async seed => {
    const { db, now, random, block: one, blocks } = askFor(seed + 5000, ([undefined, 5, 10, 15] as const)[seed % 4]);
    const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
    // On the very day, when there is something of theirs on it
    const today = blocks.filter((b: any) => b.date === now.date && b.block_type === 'goal' && b.status !== 'done');
    const it = seed % 2 && today.length ? pick(today) : one, isToday = it.date === now.date;
    const day = NAMES[(new Date(`${it.date}T12:00:00Z`).getUTCDay() + 6) % 7];
    const text = pick(isToday && random() < 0.4 ? TODAYS : SHIFTS).replace('X', it.title.toLowerCase()).replace('DAY', day).replace('TIME', it.start_time.slice(0, 5));
    jest.useFakeTimers({ now: new Date(`${now.date}T${now.time}:00+05:30`), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
    const to = pick([null, { day: now.date }, { day: it.date }, { day: shiftDate(now.date, 7) }, { day: shiftDate(it.date, 7) }]), way = seed % 6;
    callAI.mockImplementation(async (r: any) => {
        if (r.purpose !== 'read' || way === 0) return { success: false };
        const id = r.systemPrompt.split('\n').find((l: string) => l.startsWith('b') && l.includes(`${it.start_time.slice(0, 5)}-${it.end_time.slice(0, 5)} ${it.title}`))?.match(/^b\d+/)?.[0];
        return { success: true, data: way === 1 || !id ? { kind: 'unclear', wants: [], say: 'When suits you?' } : { kind: 'change', wants: [{ do: 'move', id, to }], say: '' } };
    });
    const was = rows(db);
    const reply = await say(db, text), is = rows(db), about = [seed, text, reply.text];
    const changed = is.filter((b: any) => JSON.stringify(b) !== JSON.stringify(was.find((w: any) => w.id === b.id)));
    const sunday = untilSunday(now.date).at(-1)!;
    expect([...about, was.filter((b: any) => !is.some((x: any) => x.id === b.id)), changed.map((b: any) => b.title).filter((t: string) => t !== it.title)]).toEqual([...about, [], []]);
    // The one they named, and never next week without being asked
    expect([...about, changed.filter((b: any) => b.date > sunday || b.date < now.date)]).toEqual([...about, []]);
    expect([...about, changed.map((b: any) => was.find((w: any) => w.id === b.id)?.date).filter((d: string) => d !== it.date)]).toEqual([...about, []]);
    for (const b of changed) expect([...about, is.filter((o: any) => o.id !== b.id && o.date === b.date && o.start < b.end && o.end > b.start)]).toEqual([...about, []]);
    if (changed.length === 0) expect(about).toEqual([seed, text, expect.stringMatching(OFFER)]);
});
