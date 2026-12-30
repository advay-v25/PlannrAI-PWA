/** Prompt 103: Aarav's own conversation of 31 December, 00:49, and his table, with and without an AI. */
import { fakeSupabase } from '@/test-utils/fake-supabase';
import { coachAnswer } from '@/test-utils/coach-ai';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler, apiSuccess: (d: any) => d, apiError: (error: any) => ({ error }) }));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { POST as message } from '../coach/message/route';
import { POST as apply } from '../coach/apply/route';
import { POST as undo } from '../coach/undo/route';

const WED = '2026-12-30', THU = '2026-12-31', FRI = '2027-01-01';
const block = (title: string, date: string, at: string, extra: any = {}) => ({
    id: title, user_id: 'u1', title, context: title, date, start_time: `${at.slice(0, 5)}:00`, end_time: `${at.slice(6)}:00`,
    block_type: 'goal', status: 'planned', goal_id: title.toLowerCase(), checklist: null, is_locked: false, ...extra,
});
const HIS = [block('Studying ', THU, '08:00-09:00'), block('Assignments', THU, '09:00-09:30'), block('PlannrAI', WED, '17:00-18:00', { status: 'missed' })];
const setup = (blocks: any[] = HIS, extra: any = {}) => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Sam Example', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0 }],
    goals: [['Studying ', 'high'], ['Assignments', 'medium'], ['PlannrAI', 'high'], ['Gym', 'medium'], ['Reading', 'low'], ['Guitar', 'medium']]
        .map(([title, importance]) => ({ id: title.toLowerCase(), user_id: 'u1', status: 'active', title, importance, category: title === 'Gym' ? 'body' : 'mind' })),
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
const at = (db: any, title: string) => { const b = db.tables.schedule_blocks.find((x: any) => x.title.trim() === title); return b && `${b.date} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`; };
const titles = (r: { options: any[] }) => r.options.map(o => o.title);

/** What a good reader answers: which block, and nothing about where. */
const READS: Array<[RegExp, string]> = [[/plannrai/i, 'PlannrAI'], [/studying/i, 'Studying '], [/assignments/i, 'Assignments'], [/gym/i, 'Gym'], [/reading/i, 'Reading']];
const reader = (db: any, wrongFirst = false) => {
    let times = 0;
    callAI.mockImplementation(async (request: any) => {
        const text = request.prompt;
        const id = wrongFirst && times++ === 0 ? 'Assignments' : READS.find(([r]) => r.test(text))?.[1];
        return coachAnswer(request, { ops: [{ type: 'move_block', block_id: id, ...(/9:45/.test(text) ? { new_start: '09:45' } : {}) }] }, db);
    });
};

beforeEach(() => {
    jest.useFakeTimers({ now: new Date(`${WED}T19:19:00Z`), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] }); // 00:49 in Kolkata
    callAI.mockReset().mockResolvedValue({ success: false });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe.each([['with an AI', true], ['without an AI', false]])('00:49, %s', (_, withAI) => {
    it.each([false, true])('his messages (assignments moved first: %s)', async first => {
        const db = setup();
        if (withAI) reader(db);
        if (first) {
            await say(db, 'move assignments to 9:45');
            expect(at(db, 'Assignments')).toBe(`${THU} 09:45-10:15`);
        }
        const assignments = at(db, 'Assignments');

        const missed = await say(db, 'I missed my plannrai block earlier today, reschedule it');
        expect(missed.text).toMatch(/^Moved PlannrAI to \d\d:\d\d (?:tomorrow|today|on Thursday)?\.?$/);
        expect(at(db, 'PlannrAI')).toMatch(`${THU} `);
        expect(titles(missed)).toEqual(['Another time']);
        const plannr = at(db, 'PlannrAI');

        const studying = await say(db, "I'll miss studying tomorrow morning, reschedule it");
        expect(studying.text).toMatch(/^Moved Studying to \d\d:\d\d/);
        expect(at(db, 'Studying')).not.toMatch(`${THU} 08:`);
        // In the morning they cannot
        expect(at(db, 'Studying')!.slice(11, 16) >= '12:00' || at(db, 'Studying')!.startsWith(FRI)).toBe(true);
        expect([at(db, 'Assignments'), at(db, 'PlannrAI')]).toEqual([assignments, plannr]);
        expect(studying.undo).toBeTruthy();
    });

    it('"no, studying at 8" is a correction of which one', async () => {
        const db = setup();
        reader(db, true); // the AI takes the wrong one first
        if (!withAI) callAI.mockResolvedValue({ success: false });
        await say(db, "I'll miss studying tomorrow morning, reschedule it");
        await say(db, 'no, studying at 8');
        expect(at(db, 'Assignments')).toBe(`${THU} 09:00-09:30`);
        expect(at(db, 'PlannrAI')).toBe(`${WED} 17:00-18:00`);
    });
});

describe('at noon, without an AI', () => {
    const DAY = [block('Gym', WED, '15:00-16:00'), block('Reading', WED, '20:00-21:00'), block('Guitar', WED, '18:00-18:45')];
    beforeEach(() => jest.setSystemTime(new Date(`${WED}T06:30:00Z`)));

    it('"move gym to 6" when something is there', async () => {
        const db = setup(DAY);
        const res = await say(db, 'move gym to 6');
        expect(res.text).toMatch(/^Guitar's at 18:00\. \d\d:\d\d is free, want that\?$/);
        expect(at(db, 'Gym')).toBe(`${WED} 15:00-16:00`);
    });
    it('"cancel reading tonight" and "reschedule guitar tomorrow"', async () => {
        const db = setup(DAY);
        expect((await say(db, 'cancel reading tonight')).undo).toBeTruthy();
        expect(at(db, 'Reading')).toBeUndefined();
        await say(db, 'move guitar to tomorrow');
        expect(at(db, 'Guitar')).toBe(`${THU} 18:00-18:45`);
    });
    it('what she cannot read she says, once and plainly', async () => {
        const res = await say(setup(DAY), 'some room for thinking about life');
        expect(res.text).toMatch(/^I can't reach the AI just now\./);
        expect(res.unreachable).toBe(true);
    });
});

describe('Another time and Undo', () => {
    it('three times another place, and one Undo back to the start', async () => {
        const db = setup();
        reader(db);
        let res: any = await say(db, "I'll miss studying tomorrow morning, reschedule it");
        const seen = [at(db, 'Studying')];
        for (let i = 0; i < 3; i++) { res = await tap(db, res, 'Another time'); seen.push(at(db, 'Studying')); }
        expect(new Set(seen).size).toBe(4);
        await (undo as any)({ supabase: db, user: { id: 'u1' } }, { undo_token: res.undo });
        expect(at(db, 'Studying')).toBe(`${THU} 08:00-09:00`);
    });

    it('a full week asks once about a lower one, and takes it only after the yes', async () => {
        const wall = (date: string, i: number) => block(`Class${i}`, date, '07:00-20:00', { block_type: 'anchor', goal_id: null });
        const blocks = [...[WED, THU, FRI, '2027-01-02', '2027-01-03'].map(wall), ...[THU, FRI, '2027-01-02', '2027-01-03'].map((d, i) => block(`Evening${i}`, d, '20:00-23:00', { goal_id: 'plannrai' })),
            block('Reading', WED, '20:00-23:00'), block('Gym', WED, '18:00-19:00', { status: 'missed' })];
        const db = setup(blocks);
        jest.setSystemTime(new Date(`${WED}T14:00:00Z`)); // 19:30
        reader(db);
        const before = structuredClone(db.tables.schedule_blocks);
        const res = await say(db, 'I missed gym, reschedule it');
        expect(res.text).toBe('No free time left this week. Put Gym at 20:00 today instead of Reading? Reading is low priority and comes off.');
        expect(titles(res)[0]).toBe('Do it');
        expect(db.tables.schedule_blocks).toEqual(before);
        await say(db, 'yes');
        expect(at(db, 'Reading')).toBeUndefined();
        expect(at(db, 'Gym')).toMatch(`${WED} 2`);
    });
});
