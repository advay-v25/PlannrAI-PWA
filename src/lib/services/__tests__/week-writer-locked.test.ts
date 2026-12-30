import { fakeSupabase } from '@/test-utils/fake-supabase';
import { noRoomNote } from '@/lib/calendar/no-room';
import { columnsByTable } from '@/test-utils/schema';
import { writeWeek } from '../week-writer';

/** Prompt 97: a block was locked between making the plan and applying it. */

const [MON, TUE, WED, SAT, SUN] = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-26', '2026-12-27'];
const WEEK = [MON, TUE, WED, '2026-12-24', '2026-12-25', SAT, SUN];
let n = 0;
const GOALS = { Gym: 'gym', Run: 'run', Reading: 'read' } as Record<string, string>;
const block = (title: string, date: string, start: string, end: string, extra = {}) => ({
    id: `b${++n}`, user_id: 'u1', title, date, start_time: `${start}:00`, end_time: `${end}:00`, status: 'planned',
    block_type: GOALS[title] ? 'goal' : 'flex', goal_id: GOALS[title] ?? null, pillar: null, is_locked: false, meta: null, ...extra,
});
const locked = (title: string, date: string, start: string, end: string, extra = {}) => block(title, date, start, end, { is_locked: true, ...extra });
const draft = (title: string, date: string, start: string, end: string, extra = {}) => {
    const { id: _id, user_id: _user, is_locked: _locked, ...rest } = block(title, date, start, end, extra);
    return rest;
};

async function apply(standing: any[], add: any[], now = `${MON}T08:00`, commitments: any[] = []) {
    jest.setSystemTime(new Date(`${now}:00+05:30`));
    const goal = (id: string, title: string, pillar: string, days_per_week: number) =>
        ({ id, user_id: 'u1', title, pillar, importance: 'medium', status: 'active', minutes_per_day: 60, days_per_week });
    const db = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', sleep_start: '23:00', sleep_end: '07:00', wind_down_mins: 30 }],
        profile_preferences: [], commitments, schedule_versions: [],
        goals: [goal('gym', 'Gym', 'body', 3), goal('run', 'Run', 'body', 2), goal('read', 'Reading', 'mind', 5)],
        schedule_blocks: standing,
    }, columnsByTable());
    const result = await writeWeek({
        userId: 'u1', supabase: db, action: 'plan_week', clearRange: { start: MON, end: SUN }, markCutoffDate: now.slice(0, 10), add, snapshot: false,
    });
    const calendar = db.tables.schedule_blocks.map((b: any) => `${b.title} ${b.date.slice(8)} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`).sort();
    return { calendar, note: noRoomNote(result.skipped), skipped: result.skipped };
}
let errors: jest.SpyInstance;
beforeEach(() => {
    jest.useFakeTimers();
    for (const l of ['log', 'warn'] as const) jest.spyOn(console, l).mockImplementation(() => {});
    errors = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { expect(errors).not.toHaveBeenCalled(); jest.useRealTimers(); jest.restoreAllMocks(); });

it('a goal goes to another free time on the same day', async () => {
    const { calendar, note } = await apply([locked('Dentist', TUE, '17:30', '18:30')], [draft('Gym', TUE, '18:00', '19:00')]);
    expect(calendar).toEqual(['Dentist 22 17:30-18:30', 'Gym 22 18:45-19:45']);
    expect(note).toBeNull();
});

it('else to another day in the week, and not to a weekend the plan leaves free', async () => {
    const full = (d: string) => locked('Work', d, '07:00', '22:30');
    const { calendar, note } = await apply([full(MON), full(TUE), full(WED), full('2026-12-24')], [draft('Gym', TUE, '18:00', '19:00')]);
    expect(calendar).toContain('Gym 25 18:00-19:00');
    expect(note).toBeNull();
    const none = await apply(WEEK.slice(0, 5).map(full), [draft('Gym', TUE, '18:00', '19:00')]);
    expect(none.calendar.filter((l: string) => l.startsWith('Gym'))).toEqual([]);
    expect(none.note).toBe('There was no room for Gym on Tuesday.');
});

it('a meal moves aside on its own day, not further than the planner would', async () => {
    const dinner = draft('Dinner', TUE, '19:00', '19:45', { block_type: 'meal' });
    expect((await apply([locked('Choir', TUE, '18:30', '20:00')], [dinner])).calendar).toContain('Dinner 22 20:15-21:00');
    const { calendar, note } = await apply([locked('Party', TUE, '16:00', '22:00')], [dinner]);
    expect(calendar).toEqual(['Party 22 16:00-22:00']);
    expect(note).toBe('There was no room for Dinner on Tuesday.');
});

it('never two body blocks on one day, and not over the minutes of the goal for a day', async () => {
    const { calendar } = await apply(
        [locked('Run', TUE, '08:00', '09:00')],
        [draft('Gym', TUE, '18:00', '19:00'), draft('Gym', WED, '18:00', '19:00'), draft('Reading', TUE, '10:00', '11:00')]);
    expect(calendar).toEqual(['Gym 21 18:00-19:00', 'Gym 23 18:00-19:00', 'Reading 22 10:00-11:00', 'Run 22 08:00-09:00']);
});

it('the time of a locked Gym counts, so Gym is not in the week a fourth time', async () => {
    for (const extra of [{}, { goal_id: null, block_type: 'flex' }]) {
        const { calendar, note } = await apply(
            [locked('Gym', TUE, '12:00', '13:00', extra)],
            [draft('Gym', MON, '18:00', '19:00'), draft('Gym', TUE, '18:00', '19:00'), draft('Gym', '2026-12-24', '18:00', '19:00')]);
        expect(calendar).toEqual(['Gym 21 18:00-19:00', 'Gym 22 12:00-13:00', 'Gym 24 18:00-19:00']);
        expect(note).toBeNull();
    }
});

it('a locked block that was missed is no longer in the way', async () => {
    const { calendar } = await apply([locked('Gym', TUE, '18:00', '19:00', { status: 'missed' })], [draft('Gym', TUE, '18:00', '19:00')]);
    expect(calendar).toEqual(['Gym 22 18:00-19:00', 'Gym 22 18:00-19:00']);
});

it('what is no loss is not named: a meal that is there, a day that is over, the night', async () => {
    const { note, skipped } = await apply(
        [locked('Lunch', WED, '13:00', '13:45', { block_type: 'meal' }), block('Reading', MON, '10:00', '11:00', { status: 'done' }), locked('Party', WED, '22:00', '23:30')],
        [draft('Lunch', WED, '12:30', '13:15', { block_type: 'meal' }), draft('Gym', MON, '10:00', '11:00'), draft('Reading', MON, '10:00', '11:00'), draft('Sleep', WED, '23:00', '23:59', { block_type: 'sleep' })],
        `${TUE}T08:00`);
    expect(note).toBeNull();
    expect(skipped.map(s => s.code).sort()).toEqual(['night', 'over', 'over']);
    errors.mockClear(); // Gym on a day that is over still goes in the log, as before
});

it('today it is not put at a time that has gone by', async () => {
    const { calendar } = await apply([locked('Call', MON, '12:00', '22:30')], [draft('Reading', MON, '12:00', '13:00')], `${MON}T11:20`);
    expect(calendar).toContain('Reading 22 12:00-13:00');
});

it('names a few, and counts the rest', () => {
    const skipped = (title: string, date: string, code = 'overlap') => ({ title, date, code: code as any });
    expect(noRoomNote([skipped('Gym (Part)', TUE), skipped('Gym', WED), skipped('Reading', SAT, 'daily_limit')]))
        .toBe('There was no room for Gym on Tuesday and Wednesday and Reading on Saturday.');
    expect(noRoomNote(['Lunch', 'A', 'B', 'C', 'D', 'E'].map(t => skipped(t, TUE))))
        .toBe('There was no room for A on Tuesday, B on Tuesday, C on Tuesday, D on Tuesday and 2 more.');
    expect(noRoomNote([skipped('Gym', TUE, 'there')])).toBeNull();
});
