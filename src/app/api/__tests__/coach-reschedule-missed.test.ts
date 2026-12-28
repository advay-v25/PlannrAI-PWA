import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler }));
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));

import { POST as quickAction } from '../coach/quick-action/route';
import { POST as apply } from '../coach/apply/route';
import { mostImportantFirst } from '@/lib/coach/reschedule-missed';
import { handleMessage } from '@/lib/coach/requests';
import { findDayConversation } from '@/lib/coach/day-conversation';
import { PatchService } from '@/lib/services/patch-service';
import { undoCoachChange } from '@/lib/coach/undo';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// The week of Monday 21 December 2026
const [, TUE, WED, THU, FRI, SAT, SUN, NEXT_MON] = ['21', '22', '23', '24', '25', '26', '27', '28'].map(d => `2026-12-${d}`);
const [NEXT_TUE, NEXT_WED] = ['2026-12-29', '2026-12-30'];
const GOALS = [
    { id: 'study', title: 'Assignments', pillar: 'mind', importance: 'high' },
    { id: 'gym', title: 'Gym', pillar: 'body', importance: 'medium' },
    { id: 'read', title: 'Reading', pillar: 'mind', importance: 'low' },
    { id: 'run', title: 'Run', pillar: 'body', importance: 'low' },
];
let n = 0;
const block = (title: string, date: string, start_time: string, end_time: string, extra: any = {}) => ({
    id: uuid(++n), user_id: 'u1', title, date, start_time, end_time, status: 'missed', block_type: 'goal',
    goal_id: GOALS.find(g => g.title === title)?.id ?? null, actual_start_time: null, actual_end_time: null, meta: null, ...extra,
});
const busy = (date: string, start_time: string, end_time: string, extra: any = {}) =>
    block('Busy', date, start_time, end_time, { status: 'planned', ...extra });

/** `now` is a time in Kolkata. */
function setup(now: string, blocks: any[], profile: any = {}) {
    jest.setSystemTime(new Date(`${now}:00+05:30`));
    return fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', wind_down_mins: 30, morning_routine_mins: 30, bio_data: {}, ...profile }],
        profile_preferences: [], commitments: [], patch_runs: [], daily_logs: [], coach_conversations: [], coach_messages: [],
        goals: GOALS.map(g => ({ user_id: 'u1', status: 'active', ...g })), schedule_blocks: blocks,
    });
}
const ask = async (supabase: any, block_ids: unknown, userId = 'u1') => {
    const res = await (quickAction as any)({ user: { id: userId }, supabase }, { action: 'reschedule_missed', block_ids, clientTimezone: 'Asia/Kolkata' });
    return { status: res.status, ...(await res.json()) };
};
const plan = async (supabase: any, blocks: any[]) => {
    const { ops } = await ask(supabase, blocks.map(b => b.id));
    return ops.map((o: any) => `${o.title} ${o.new_date} ${o.new_start}-${o.new_end}`);
};
const doIt = async (supabase: any, message: any) => (await (apply as any)(
    { user: { id: 'u1' }, supabase }, { message_id: message.id, option_id: message.options[0].id })).json();

beforeEach(() => {
    n = 0;
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    for (const level of ['log', 'warn', 'error'] as const) jest.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('what is said', () => {
    it('names the day and the blocks, most important first, with one button', async () => {
        const blocks = [block('Gym', TUE, '09:00', '10:00'), block('Assignments', TUE, '17:00', '19:00')];
        const { messages } = await ask(setup(`${THU}T12:00`, blocks), blocks.map(b => b.id));
        expect(messages[0]).toMatchObject({ role: 'user', content: 'Reschedule what I missed on Tuesday: Assignments and Gym' });
        expect(messages[1].content).toBe('I can move these:\nAssignments: today at 17:00\nGym: today at 12:15');
        expect(messages[1].options).toEqual([expect.objectContaining({ title: 'Do it', plan: true })]);
    });
    it('yesterday, and different days', async () => {
        const [a, b] = [block('Gym', WED, '09:00', '10:00'), block('Reading', TUE, '20:00', '21:00')];
        const db = setup(`${THU}T12:00`, [a, b]);
        expect((await ask(db, [a.id])).messages[0].content).toBe('Reschedule what I missed yesterday: Gym');
        expect((await ask(db, [a.id, b.id])).messages[0].content).toBe('Reschedule what I missed: Gym and Reading');
    });
    it('changes nothing by itself', async () => {
        const blocks = [block('Gym', WED, '09:00', '10:00')];
        const db = setup(`${THU}T12:00`, blocks);
        const before = structuredClone(db.tables.schedule_blocks);
        await plan(db, blocks);
        expect(db.tables.schedule_blocks).toEqual(before);
    });
});

describe('which blocks', () => {
    it('leaves out what is finished, fixed, not over yet, gone, or not the user\'s', async () => {
        const good = block('Gym', WED, '09:00', '10:00');
        const others = [
            ...['done', 'partial', 'skipped', 'cancelled', 'inbox'].map(status => block('Reading', WED, '10:00', '11:00', { status })),
            ...['meal', 'sleep', 'routine', 'anchor', 'wind_down'].map(block_type => block('Fixed', WED, '12:00', '13:00', { block_type })),
            block('Class', WED, '13:00', '14:00', { commitment_id: 'c1' }),
            block('Reading', THU, '11:30', '12:30', { status: 'in_progress' }),
            block('Reading', WED, '15:00', '16:00', { user_id: 'someone-else' }),
        ];
        const db = setup(`${THU}T12:00`, [good, ...others]);
        const { ops } = await ask(db, [...others.map(b => b.id), uuid(999), good.id]);
        expect(ops.map((o: any) => o.block_id)).toEqual([good.id]);

        const nothing = await ask(db, others.map(b => b.id));
        expect(nothing.messages[1]).toMatchObject({ content: 'Those have already been taken care of.', options: null });
    });
    it('takes blocks that were never marked', async () => {
        const blocks = [block('Gym', WED, '09:00', '10:00', { status: 'planned' }), block('Reading', WED, '10:00', '11:00', { status: 'in_progress' })];
        expect(await plan(setup(`${THU}T12:00`, blocks), blocks)).toHaveLength(2);
    });
    it.each([[undefined], [[]], [['not-an-id']], [Array.from({ length: 21 }, (_, i) => uuid(i))]])('refuses %p', async ids => {
        expect((await ask(setup(`${THU}T12:00`, []), ids)).status).toBe(400);
    });
    it('a failed read is an error, not an empty answer', async () => {
        const db = fakeSupabase({ profiles: [{ id: 'u1' }], schedule_blocks: [] });
        const from = db.from;
        db.from = (table: string) => (table === 'schedule_blocks'
            ? { select: () => ({ eq: () => ({ in: async () => ({ data: null, error: { message: 'down' } }) }) }) } : from(table));
        await expect(ask(db, [uuid(1)])).rejects.toThrow('Could not read the calendar');
    });
});

it('order: high, medium, low, without a goal, then the earliest', () => {
    const blocks = [
        block('Walk', TUE, '08:00', '09:00'), block('Reading', TUE, '08:00', '09:00'), block('Gym', WED, '08:00', '09:00'),
        block('Gym', TUE, '10:00', '11:00'), block('Assignments', WED, '20:00', '21:00'), block('Gym', TUE, '09:00', '10:00'),
    ];
    expect(mostImportantFirst(blocks, GOALS).map(b => `${b.title} ${b.date.slice(-2)} ${b.start_time}`)).toEqual([
        'Assignments 23 20:00', 'Gym 22 09:00', 'Gym 22 10:00', 'Gym 23 08:00', 'Reading 22 08:00', 'Walk 22 08:00',
    ]);
});

describe('finding a time', () => {
    it('the most important one has first pick, and two never share a time', async () => {
        const blocks = [block('Reading', WED, '18:00', '19:00'), block('Assignments', WED, '18:00', '19:00')];
        expect(await plan(setup(`${THU}T12:00`, blocks), blocks))
            .toEqual([`Assignments ${THU} 18:00-19:00`, `Reading ${THU} 19:00-20:00`]);
    });
    it('full length on a later day before a shorter one today', async () => {
        const gym = block('Gym', WED, '18:00', '19:30');
        const db = setup(`${THU}T12:00`, [gym, busy(THU, '13:00', '22:30')]);
        expect(await plan(db, [gym])).toEqual([`Gym ${FRI} 18:00-19:30`]);
    });
    it('shorter when the full length fits nowhere, in the longest gap, and says so', async () => {
        const gym = block('Gym', WED, '18:00', '19:30');
        const full = [FRI, SAT, SUN, NEXT_MON, NEXT_TUE, NEXT_WED].map(d => busy(d, '07:30', d === SAT ? '21:45' : '22:30'));
        const db = setup(`${THU}T12:00`, [gym, busy(THU, '12:45', '22:30'), ...full]);
        const { summary, ops } = await ask(db, [gym.id]);
        expect(ops[0]).toMatchObject({ new_date: SAT, new_start: '21:45', new_end: '22:30' });
        expect(summary).toBe('I can move this:\nGym: Saturday at 21:45 (45 min instead of 90)');
    });
    it('at most two a day while another day has room, then more', async () => {
        const blocks = Array.from({ length: 15 }, (_, i) => `${String(i + 7).padStart(2, '0')}:00`).map(t => block('Reading', FRI, t, `${String(+t.slice(0, 2) + 1).padStart(2, '0')}:00`));
        const days = [SAT, SUN, NEXT_MON, NEXT_TUE, NEXT_WED, '2026-12-31', '2027-01-01'];
        expect((await plan(setup(`${SAT}T08:00`, blocks), blocks)).map((l: string) => l.split(' ')[1]))
            .toEqual([...days.flatMap(d => [d, d]), SAT]);
    });
    it('one body block a day', async () => {
        const blocks = [block('Gym', TUE, '09:00', '10:00'), block('Run', TUE, '10:00', '11:00')];
        const db = setup(`${WED}T08:00`, [...blocks, block('Run', WED, '19:00', '20:00', { status: 'planned' })]);
        expect((await plan(db, blocks)).map((l: string) => l.split(' ')[1])).toEqual([THU, FRI]);
    });
    it('today only from the next quarter hour, and nothing in the wind-down', async () => {
        const gym = block('Gym', WED, '09:00', '10:00');
        expect(await plan(setup(`${THU}T12:00`, [gym]), [gym])).toEqual([`Gym ${THU} 12:15-13:15`]);
        expect(await plan(setup(`${THU}T21:20`, [gym]), [gym])).toEqual([`Gym ${THU} 21:30-22:30`]);
        expect(await plan(setup(`${THU}T21:31`, [gym]), [gym])).toEqual([`Gym ${FRI} 09:00-10:00`]);
    });
    it('a bedtime after midnight', async () => {
        const read = block('Reading', WED, '23:30', '00:30');
        // Bed at 01:00 with 90 minutes of wind-down: the day ends at 23:30
        const late = { sleep_start: '01:00', wind_down_mins: 90, sleep_end: '09:00' };
        expect(await plan(setup(`${THU}T12:00`, [read], late), [read])).toEqual([`Reading ${THU} 22:30-23:30`]);
        // At 00:15 a block that runs until 00:30 is not over
        expect(await plan(setup(`${THU}T00:15`, [read], late), [read])).toEqual([]);
        expect(await plan(setup(`${THU}T00:30`, [read], late), [read])).toEqual([`Reading ${THU} 22:30-23:30`]);
    });
    it('stays away from commitments, and from fixed blocks even when they were cancelled', async () => {
        const gym = block('Gym', WED, '18:00', '19:00');
        const db = setup(`${THU}T12:00`, [gym, busy(THU, '19:00', '20:00', { block_type: 'meal', status: 'cancelled' })]);
        db.tables.commitments.push({ id: 'c1', user_id: 'u1', is_active: true, title: 'Class', start_time: '17:00', end_time: '18:30', days_of_week: [4], travel_time_after: 15 });
        expect(await plan(db, [gym])).toEqual([`Gym ${THU} 20:00-21:00`]);
    });
    it.each([
        ['Saturday evening', `${SAT}T20:00`, FRI, [SAT, SAT, SUN, SUN, NEXT_MON]],
        ['Sunday', `${SUN}T10:00`, SAT, [SUN, SUN, NEXT_MON, NEXT_MON, NEXT_TUE]],
        ['Monday', `${NEXT_MON}T10:00`, SUN, [NEXT_MON, NEXT_MON, NEXT_TUE, NEXT_TUE, NEXT_WED]],
    ])('%s: the days to come, also into next week', async (_name, now, missedOn, expected) => {
        const blocks = [1, 2, 3, 4, 5].map(i => block('Reading', missedOn, '09:00', '09:45', { goal_id: `g${i}` }));
        expect((await plan(setup(now, blocks), blocks)).map((l: string) => l.split(' ')[1])).toEqual(expected);
    });
    it('six days from now is the last one', async () => {
        const gym = block('Gym', WED, '18:00', '19:00');
        const full = [THU, FRI, SAT, SUN, NEXT_MON, NEXT_TUE].map(d => busy(d, '07:30', '22:30'));
        expect(await plan(setup(`${THU}T08:00`, [gym, ...full]), [gym])).toEqual([`Gym ${NEXT_WED} 18:00-19:00`]);
        expect(await plan(setup(`${THU}T08:00`, [gym, ...full, busy(NEXT_WED, '07:30', '22:30')]), [gym])).toEqual([]);
    });
    it('a full week: it stays where it is, and she says so', async () => {
        const [a, b] = [block('Gym', WED, '18:00', '19:00'), block('Reading', WED, '18:00', '18:20')];
        const full = [THU, FRI, SAT, SUN, NEXT_MON, NEXT_TUE, NEXT_WED].map(d => busy(d, '07:30', '22:30'));
        const none = await ask(setup(`${THU}T08:00`, [a, b, ...full]), [a.id, b.id]);
        expect(none.messages[1]).toMatchObject({ content: "There's no room for Gym and Reading in the next seven days, so they stay where they are.", options: null });

        full[1].end_time = '22:00'; // half an hour, for the first in order
        const some = await ask(setup(`${THU}T08:00`, [a, b, ...full]), [a.id, b.id]);
        expect(some.summary).toBe("I can move this:\nGym: tomorrow at 22:00 (30 min instead of 60)\nThere's no room for Reading in the next seven days, so it stays where it is.");
    });
});

describe('plan, Do it, Undo', () => {
    const missed = () => [
        block('Gym', WED, '09:00', '10:00', { actual_start_time: '09:02' }),
        block('Reading', WED, '20:00', '21:00', { status: 'in_progress', actual_start_time: '20:01' }),
        block('Assignments', WED, '15:00', '17:00', { status: 'planned', meta: { energy: 'high' } }),
    ];
    it('moves them, wipes the marks, and puts everything back', async () => {
        const blocks = missed();
        const db = setup(`${THU}T12:00`, blocks);
        const before = structuredClone(db.tables.schedule_blocks);
        const { messages, ops } = await ask(db, blocks.map(b => b.id));
        const done = await doIt(db, messages[1]);
        expect(done.success).toBe(true);
        for (const op of ops) {
            expect(db.tables.schedule_blocks.find((b: any) => b.id === op.block_id)).toMatchObject({
                date: op.new_date, start_time: op.new_start, status: 'planned', actual_start_time: null,
            });
        }
        await undoCoachChange(db, 'u1', done.undo_token, THU);
        expect(db.tables.schedule_blocks).toEqual(before);
    });
    it('keeps where each came from, next to what else was known, and the newest day when missed again', async () => {
        const blocks = missed();
        const db = setup(`${THU}T12:00`, blocks);
        const row = (i: number) => db.tables.schedule_blocks.find((b: any) => b.id === blocks[i].id);
        const { messages } = await ask(db, blocks.map(b => b.id));
        const { reply } = await doIt(db, messages[1]);
        expect(reply.content).toMatch(/^Done\. I moved /);
        expect(row(0).meta).toEqual({ rescheduled_from: WED, rescheduled_first: { date: WED, start_time: '09:00', end_time: '10:00' } });
        expect(row(2).meta).toEqual({ energy: 'high', rescheduled_from: WED, rescheduled_first: { date: WED, start_time: '15:00', end_time: '17:00' } });

        // Dragged, missed again, and rescheduled again
        await PatchService.applyPatch('u1', { ops: [{ op: 'move_event', event_id: blocks[0].id, to_start: '21:00', to_end: '22:00', date: THU }] }, db, 'manual');
        expect(row(0)).toMatchObject({ start_time: '21:00', meta: { rescheduled_from: WED } });
        row(0).status = 'missed';
        jest.setSystemTime(new Date(`${FRI}T08:00:00+05:30`));
        const again = await ask(db, [blocks[0].id]);
        await doIt(db, again.messages[again.messages.length - 1]);
        expect(row(0)).toMatchObject({ status: 'planned', meta: { rescheduled_from: THU, rescheduled_first: { date: WED } } });
    });
    it('"yes" works as well', async () => {
        const blocks = missed();
        const db = setup(`${THU}T12:00`, blocks);
        await ask(db, blocks.map(b => b.id));
        const outcome = await handleMessage({
            supabase: db, userId: 'u1', conversation: (await findDayConversation(db, 'u1', THU))!, today: THU, calendarDate: THU,
            coachName: 'Donna', time: '12:01', context: async () => { throw new Error('not needed'); },
        } as any, 'yes');
        expect(outcome!.mode).toBe('executed');
        expect(db.tables.schedule_blocks.every((b: any) => b.date >= THU && b.status === 'planned')).toBe(true);
    });

    it.each([['done', "You've already done Gym"], ['partial', "You've already done part of Gym"]])('marked as %s since: Undo leaves it', async (status, say) => {
        const blocks = [block('Gym', WED, '09:00', '10:00')];
        const db = setup(`${THU}T12:00`, blocks);
        const { messages } = await ask(db, [blocks[0].id]);
        const { undo_token } = await doIt(db, messages[1]);
        Object.assign(db.tables.schedule_blocks[0], { status, actual_end_time: '13:20' });
        const before = structuredClone(db.tables.schedule_blocks);
        const res = await undoCoachChange(db, 'u1', undo_token, THU);
        expect(JSON.stringify(res)).toContain(say);
        expect(db.tables.schedule_blocks).toEqual(before);
    });
    it('a plan from before midnight is not carried out after it', async () => {
        // Bed at 02:00, so at 00:01 it is still Wednesday to Donna
        const gym = block('Reading', TUE, '23:00', '23:30');
        const db = setup(`${WED}T23:02`, [gym], { sleep_start: '02:00' });
        const { messages, ops } = await ask(db, [gym.id]);
        expect(ops[0]).toMatchObject({ new_date: WED, new_start: '23:15' });
        jest.setSystemTime(new Date(`${THU}T00:01:00+05:30`));
        expect(await doIt(db, messages[1])).toMatchObject({ success: false, error: expect.stringMatching(/^23:15 has already gone/) });
        expect(db.tables.schedule_blocks[0]).toEqual(gym);
    });
    it('the hours cannot be read: no plan with made-up ones', async () => {
        const gym = block('Gym', WED, '09:00', '10:00');
        const db = setup(`${THU}T12:00`, [gym]);
        const from = db.from;
        db.from = (table: string) => (table === 'profile_preferences'
            ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'down' } }) }) }) } : from(table));
        await expect(ask(db, [gym.id])).rejects.toThrow("Could not read the user's hours");
    });

    const again = 'Open your daily review again and pick them there.';
    it.each([
        ['one was moved', (db: any) => { db.tables.schedule_blocks[0].date = FRI; }, `Gym has moved since I offered that. ${again}`],
        ['one was ticked off', (db: any) => { db.tables.schedule_blocks[0].status = 'done'; }, `Gym has been marked as done since I offered that. ${again}`],
        ['one was deleted', (db: any) => { db.tables.schedule_blocks.shift(); }, `Gym isn't on your calendar any more. ${again}`],
        ['one is longer now', (db: any) => { db.tables.schedule_blocks[0].end_time = '11:00'; }, `Gym has a different length now. ${again}`],
        ['a time was taken', (db: any) => { db.tables.schedule_blocks.push(busy(THU, '15:30', '16:00', { title: 'Dentist' })); }, `Dentist is at 15:30 now, so that no longer fits. ${again}`],
        ['a time has gone by', () => { jest.setSystemTime(new Date(`${THU}T15:01:00+05:30`)); }, null],
    ])('%s: all or nothing, and she says why', async (_name, change, say) => {
        const blocks = missed();
        const db = setup(`${THU}T14:30`, blocks);
        const { messages } = await ask(db, blocks.map(b => b.id));
        change(db);
        const before = structuredClone(db.tables.schedule_blocks);
        const res = await doIt(db, messages[1]);
        expect(res.success).toBe(false);
        if (say) expect(res.error).toBe(say);
        else expect(res.error).toMatch(/has already gone\. Open your daily review/);
        expect(db.tables.schedule_blocks).toEqual(before);
    });
});
