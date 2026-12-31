import { fakeSupabase } from '@/test-utils/fake-supabase';
import { columnsByTable } from '@/test-utils/schema';
import { writeWeek, type WriteWeekOptions } from '../week-writer';

/** Prompt 72: what was rescheduled is still there after the week has been planned. */

const columns = columnsByTable();
const [MON, TUE, WED, SUN] = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-27'];
const WEEK = [MON, TUE, WED, '2026-12-24', '2026-12-25', '2026-12-26', SUN];
const LAST_SUN = '2026-12-20';

let n = 0;
const block = (title: string, date: string, start: string, end: string, extra = {}) => ({
    id: `b${++n}`, user_id: 'u1', title, date, start_time: `${start}:00`, end_time: `${end}:00`, status: 'planned',
    block_type: 'goal', goal_id: { Gym: 'gym', Run: 'run', Reading: 'read', Assignments: 'study' }[title] ?? null, pillar: null,
    is_locked: false, meta: null, actual_start_time: null, actual_end_time: null, ...extra,
});
const moved = (title: string, date: string, start: string, end: string, extra = {}) =>
    block(title, date, start, end, { meta: { rescheduled_from: LAST_SUN, energy: 'high' }, ...extra });
const draft = (title: string, date: string, start: string, end: string, extra = {}) => {
    const { id: _id, user_id: _user, ...rest } = block(title, date, start, end, extra);
    return rest;
};
const busy = (date: string, start = '07:30', end = '22:30') => draft('Work', date, start, end, { block_type: 'flex' });

function setup(blocks: any[], now = `${MON}T08:00`) {
    jest.setSystemTime(new Date(`${now}:00+05:30`));
    return fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', sleep_start: '23:00', sleep_end: '07:00', morning_routine_mins: 30, wind_down_mins: 30 }],
        profile_preferences: [], commitments: [], schedule_versions: [],
        goals: [
            { id: 'gym', user_id: 'u1', title: 'Gym', pillar: 'body', importance: 'medium', status: 'active', minutes_per_day: 60 },
            { id: 'run', user_id: 'u1', title: 'Run', pillar: 'body', importance: 'low', status: 'active', minutes_per_day: 60 },
            { id: 'read', user_id: 'u1', title: 'Reading', pillar: 'mind', importance: 'low', status: 'active', minutes_per_day: 60 },
            { id: 'study', user_id: 'u1', title: 'Assignments', pillar: 'mind', importance: 'high', status: 'active', minutes_per_day: 60 },
        ],
        schedule_blocks: blocks,
    }, columns);
}
const plan = (db: any, add: any[] = [], opts: Partial<WriteWeekOptions> = {}) => writeWeek({
    userId: 'u1', supabase: db, action: 'weekly_review', clearRange: { start: MON, end: SUN }, notBefore: MON, markCutoffDate: MON, add, ...opts,
});
const calendar = (db: any) => db.tables.schedule_blocks
    .map((b: any) => `${b.title} ${b.date.slice(8)} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`).sort();

beforeEach(() => {
    jest.useFakeTimers();
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it('the fault: it is still there, once, and the same row', async () => {
    const gym = moved('Gym', TUE, '09:00', '10:00');
    const db = setup([gym, block('Old', TUE, '15:00', '16:00')]);
    const result = await plan(db, [draft('Reading', TUE, '11:00', '12:00')]);
    expect(calendar(db)).toEqual(['Gym 22 09:00-10:00', 'Reading 22 11:00-12:00']);
    expect(db.tables.schedule_blocks.find((b: any) => b.title === 'Gym')).toEqual(gym);
    expect(result).toMatchObject({ added: 1, removed: 1, skipped: [] });
});

it('also when the new plan is empty', async () => {
    const db = setup([moved('Gym', TUE, '09:00', '10:00')]);
    await plan(db);
    expect(calendar(db)).toEqual(['Gym 22 09:00-10:00']);
});

it('an odd time that is still free stays exactly as it is', async () => {
    const db = setup([moved('Reading', TUE, '09:10', '09:50')]);
    await plan(db, [busy(TUE, '10:00', '22:30')]);
    expect(calendar(db)).toContain('Reading 22 09:10-09:50');
});

it('too close to something now: a place with the buffer, the same day and an hour away at most', async () => {
    const run = async (from: string) => {
        const db = setup([moved('Reading', TUE, '09:10', '09:50')]);
        await plan(db, [busy(TUE, from, '22:30')]);
        return calendar(db)[0];
    };
    expect(await run('09:50')).toBe('Reading 22 09:00-09:40');
    // 07:30 would be more than an hour away
    const db = setup([moved('Reading', TUE, '09:00', '10:00')]);
    await plan(db, [busy(TUE, '08:45', '09:00'), busy(TUE, '10:00', '22:30')]);
    expect(calendar(db)).toContain('Reading 22 09:00-10:00');
});

it('its time is taken: the closest free time that day', async () => {
    const db = setup([moved('Reading', TUE, '09:00', '10:00')]);
    const result = await plan(db, [draft('Work', TUE, '08:30', '10:30', { block_type: 'flex' })]);
    expect(calendar(db)).toEqual(['Reading 22 10:45-11:45', 'Work 22 08:30-10:30']);
    expect(result.skipped).toEqual([]);
    expect(db.tables.schedule_blocks[0]).toMatchObject({ goal_id: 'read', meta: { rescheduled_from: LAST_SUN, energy: 'high' } });
});

it('the whole day is full: another day of the week, at full length', async () => {
    const db = setup([moved('Reading', TUE, '09:00', '10:00')], `${MON}T07:00`);
    await plan(db, [busy(MON), busy(TUE, '07:30', '22:00'), busy(WED, '08:30', '12:00')]);
    expect(calendar(db)).toContain('Reading 23 12:15-13:15');
});

it('only a shorter time is left', async () => {
    const db = setup([moved('Reading', TUE, '09:00', '10:00')], `${MON}T07:00`);
    await plan(db, WEEK.map(d => busy(d, '07:30', d === SUN ? '21:45' : '22:30')));
    expect(calendar(db)).toContain('Reading 27 21:45-22:30');
});

it('the whole week is full: removed, and reported', async () => {
    const db = setup([moved('Reading', TUE, '09:00', '10:00')], `${MON}T07:00`);
    const result = await plan(db, WEEK.map(d => busy(d)));
    expect(db.tables.schedule_blocks).toHaveLength(7);
    expect(result.skipped).toEqual([{ title: 'Reading', date: TUE, start_time: '09:00:00', reason: expect.any(String), code: 'no_room' }]);
    expect(result.removed).toBe(1);
});

it('does not use up the minutes of its goal, nor is it held back by them', async () => {
    const db = setup([moved('Reading', TUE, '09:00', '10:00')]);
    const result = await plan(db, [draft('Reading', TUE, '20:00', '21:00')]);
    expect(calendar(db)).toEqual(['Reading 22 09:00-10:00', 'Reading 22 20:00-21:00']);
    expect(result.skipped).toEqual([]);
});

it('one body block a day', async () => {
    const db = setup([moved('Gym', TUE, '09:00', '10:00')]);
    await plan(db, [draft('Run', MON, '18:00', '19:00'), draft('Run', TUE, '18:00', '19:00')]);
    expect(calendar(db)).toContain('Gym 23 09:00-10:00');
});

it.each(['done', 'partial', 'skipped', 'cancelled'])('%s: cleared or kept as before', async status => {
    const run = async (meta: any) => {
        const db = setup([block('Gym', TUE, '09:00', '10:00', { status, meta }), block('Reading', MON, '07:30', '08:00', { status, meta })]);
        await plan(db, [draft('Assignments', TUE, '09:00', '10:00')]);
        return calendar(db);
    };
    expect(await run({ rescheduled_from: LAST_SUN })).toEqual(await run(null));
});

it('two after the same time: the most important one gets it', async () => {
    const db = setup([moved('Reading', TUE, '09:00', '10:00'), moved('Assignments', TUE, '09:00', '10:00')]);
    await plan(db);
    expect(calendar(db)).toEqual(['Assignments 22 09:00-10:00', 'Reading 22 10:15-11:15']);
});

describe('today', () => {
    const at = `${MON}T12:05`;
    const today = () => [moved('Reading', MON, '09:00', '10:00'), moved('Assignments', MON, '16:00', '17:00')];
    it('is planned from now on: what has gone by stays where it is, and so does what is still to come', async () => {
        const db = setup(today(), at);
        await plan(db, [], { action: 'plan_week', notBefore: null });
        expect(calendar(db)).toEqual(['Assignments 21 16:00-17:00', 'Reading 21 09:00-10:00']);
    });
    it('is not cleared: earlier today is left alone, and what is still to come makes way for the plan', async () => {
        const db = setup(today(), at);
        await plan(db, [draft('Work', MON, '16:00', '17:00', { block_type: 'flex' })]);
        expect(calendar(db)).toEqual(['Assignments 21 17:15-18:15', 'Reading 21 09:00-10:00', 'Work 21 16:00-17:00']);
    });
    it('one that is running keeps its time', async () => {
        const db = setup([moved('Reading', MON, '11:50', '12:50', { status: 'in_progress', actual_start_time: '11:50' })], at);
        const before = structuredClone(db.tables.schedule_blocks);
        await plan(db, [], { action: 'plan_week', notBefore: null });
        expect(db.tables.schedule_blocks).toEqual(before);
    });
    it('one that was missed earlier today stays where it was missed', async () => {
        const db = setup([moved('Reading', MON, '09:00', '10:00', { status: 'missed' })], at);
        await plan(db, [], { action: 'plan_week', notBefore: null });
        expect(db.tables.schedule_blocks).toMatchObject([{ start_time: '09:00:00', status: 'missed' }]);
    });
});

it('finding a place fails: it stays where it is', async () => {
    const db = setup([moved('Gym', TUE, '09:00', '10:00')]);
    const from = db.from;
    db.from = (table: string) => Object.assign(from(table), table !== 'goals' ? {} : {
        select: () => ({ eq: () => Object.assign(Promise.resolve({ data: null, error: { message: 'down' } }), { eq: async () => ({ data: [], error: null }) }) }),
    });
    const result = await plan(db, [draft('Work', TUE, '09:00', '10:00', { block_type: 'flex' })]);
    expect(calendar(db)).toEqual(['Gym 22 09:00-10:00', 'Work 22 09:00-10:00']);
    expect(result).toMatchObject({ added: 1, skipped: [] });
});

it('a locked one is left alone, as before, and what was planned there goes next to it', async () => {
    const db = setup([moved('Gym', TUE, '09:00', '10:00', { is_locked: true })]);
    await plan(db, [draft('Reading', TUE, '09:00', '10:00')]);
    expect(calendar(db)).toEqual(['Gym 22 09:00-10:00', 'Reading 22 10:15-11:15']);
});
