import { askedFor } from '@/test-utils/asked';
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('uuid', () => ({ v4: () => 'uuid' }));
jest.mock('@/lib/security/api-protection', () => ({ ...jest.requireActual('@/lib/api/envelope'), secureApiRoute: (h: any) => h }));
let supabase: any;
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));

import { POST as applySchedule } from '../calendar/apply-schedule/route';
import { POST as undo } from '../calendar/undo/route';
import { POST as reviewWeek } from '../weekly-review/execute/route';
import { POST as quickAction } from '../coach/quick-action/route';
import { POST as applyChoice } from '../coach/apply/route';
import { applyCoachPatch } from '@/lib/coach/apply-patch';
import { undoCoachChange } from '@/lib/coach/undo';

/** Prompt 72: every way of planning a week keeps what was rescheduled, and undo gives the week back. */

const [LAST_MON, LAST_SUN, MON, TUE, WED, SUN] = ['2026-12-14', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-27'];
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let n = 0;
let user = 'u1';
const GOALS = [
    { id: 'gym', title: 'Gym', pillar: 'body', importance: 'medium', minutes_per_day: 60, days_per_week: 3 },
    { id: 'read', title: 'Reading', pillar: 'mind', importance: 'high', minutes_per_day: 45, days_per_week: 5 },
];
const block = (title: string, date: string, start: string, end: string, extra = {}) => ({
    id: uuid(++n), user_id: user, title, date, start_time: `${start}:00`, end_time: `${end}:00`, status: 'planned', block_type: 'goal',
    goal_id: GOALS.find(g => g.title === title)?.id ?? null, pillar: null, checklist: null, is_locked: false, meta: null,
    actual_start_time: null, actual_end_time: null, ...extra,
});
const moved = (title: string, date: string, start: string, end: string, extra = {}) =>
    block(title, date, start, end, { meta: { rescheduled_from: LAST_SUN }, ...extra });

function setup(now: string, blocks: any[]) {
    jest.setSystemTime(new Date(`${now}:00+05:30`));
    supabase = fakeSupabase({
        profiles: [{ id: user, timezone: 'Asia/Kolkata', sleep_start: '23:00', sleep_end: '07:00', morning_routine_mins: 30, wind_down_mins: 30, bio_data: {} }],
        profile_preferences: [], commitments: [], patch_runs: [], schedule_versions: [], daily_logs: [], user_states: [], memory_facts: [],
        weekly_reviews: [], coach_conversations: [], coach_messages: [], todos: [],
        goals: GOALS.map(g => ({ ...g, user_id: user, status: 'active', is_paused: false, category: g.pillar })), schedule_blocks: blocks,
    });
    return supabase;
}
const context = () => ({ userId: user, user: { id: user }, supabase });
const post = async (handler: any, body: any) => {
    const res = await handler(context(), body);
    const json = await res.json();
    return json.data ?? json;
};
const rows = () => structuredClone(supabase.tables.schedule_blocks)
    .sort((a: any, b: any) => (a.date + a.start_time + a.id).localeCompare(b.date + b.start_time + b.id));
const line = (b: any) => `${b.title} ${b.date} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`;
const minutes = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const overlapping = () => {
    const all = rows().filter((b: any) => b.status === 'planned');
    return all.flatMap((a: any, i: number) => all.slice(i + 1)
        .filter((b: any) => a.date === b.date && minutes(a.start_time) < minutes(b.end_time) && minutes(a.end_time) > minutes(b.start_time)
            && minutes(a.end_time) > minutes(a.start_time) && minutes(b.end_time) > minutes(b.start_time))
        .map((b: any) => `${line(a)} / ${line(b)}`));
};
const lastWeek = () => ['14', '16', '18'].map(d => block('Gym', `2026-12-${d}`, '18:00', '19:00', { status: 'done' }))
    .concat(['14', '15', '16', '17', '18'].map(d => block('Reading', `2026-12-${d}`, '20:00', '20:45', { status: 'done' })));

beforeEach(() => {
    n = 0;
    user = `user-${Math.random()}`; // the review remembers who has just run it
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

const donna = (op: string) => async () => {
    const res = await applyCoachPatch(user, { operations: [{ type: op }] }, supabase);
    expect(res).toMatchObject({ ok: true, errors: [] });
    if (!res.ok) throw new Error('failed');
    return { note: res.note, undo: () => undoCoachChange(supabase, user, res.undoToken!, MON) };
};
const review = async () => {
    const res = await post(reviewWeek, { mode: 'auto', changes: [], weekStart: LAST_MON, weekEnd: LAST_SUN });
    expect(res).toMatchObject({ replanned: true, plan_error: null, plan: { week_start: MON, week_end: SUN } });
    return { note: res.blocks_dropped, undo: () => post(undo, { token: res.undo_token }) };
};
const calendarPlan = (body: any) => async () => {
    const res = await post(applySchedule, body);
    expect(res.added).toBeGreaterThan(0);
    const id = supabase.tables.schedule_versions[0].id = uuid(900);
    return { note: res.skipped, undo: () => post(undo, { version_id: id }) };
};
const add = (date: string, start: string, end: string) => ({ title: 'New', date, start_time: start, end_time: end, block_type: 'flex' });

const PATHS: Array<[string, () => Promise<{ note: any; undo: () => Promise<any> }>, string]> = [
    ['the weekly review, copying last week', review, 'week'],
    ['the weekly review, from nothing', review, 'week without a last one'],
    ['"redo my week"', donna('replan_week'), 'week'],
    ['"redo my day"', donna('replan_day'), 'day'],
    ['"Plan week" in the calendar', calendarPlan({ action: 'plan_week', clear_week: true, week_start: MON, patch: { add: [add(TUE, '09:30', '10:30'), add(WED, '09:00', '10:00')] } }), 'week'],
    ['a new plan for one day', calendarPlan({ action: 'optimize_day', clear_date: TUE, patch: { add: [add(TUE, '09:30', '10:30')] } }), 'week'],
];

describe.each(PATHS)('%s', (_name, run, kind) => {
    const kept = () => kind === 'day'
        ? [moved('Call', MON, '12:00', '13:00', { block_type: 'flex' }), moved('Reading', MON, '08:00', '08:45', { status: 'missed' })]
        : [moved('Gym', TUE, '09:00', '10:00', { meta: { rescheduled_from: LAST_SUN, energy: 'low' } }), moved('Reading', TUE, '12:00', '12:45')];

    it('keeps them, once, with nothing on top, and undo gives back exactly what was there', async () => {
        const mine = kept();
        setup(`${MON}T10:05`, [...(kind === 'week' ? lastWeek() : []), ...mine, block('Old', TUE, '15:00', '16:00')]);
        const before = rows();
        const { undo: takeBack, note } = await run();

        for (const b of mine) {
            const now = supabase.tables.schedule_blocks.filter((r: any) => r.id === b.id);
            expect(now).toHaveLength(1);
            expect(now[0]).toMatchObject({ title: b.title, goal_id: b.goal_id, meta: b.meta });
            expect(now[0].date >= MON && now[0].date <= SUN).toBe(true);
        }
        expect(overlapping()).toEqual([]);
        expect(JSON.stringify(note ?? '')).not.toMatch(/no.room/);

        await takeBack();
        expect(rows()).toEqual(before);
    });
});

/** Prompt 97: a locked block stays, and everything is planned around it. */
describe.each(PATHS)('%s, with something locked every evening', (_name, run, kind) => {
    it('leaves it where it is, puts nothing on it, and loses nothing', async () => {
        const choir = ['21', '22', '23', '24', '25', '26', '27'].map(d => block('Choir', `2026-12-${d}`, '18:30', '20:30', { is_locked: true, block_type: 'flex' }));
        setup(`${MON}T10:05`, [...(kind === 'week' ? lastWeek() : []), ...structuredClone(choir)]);
        const { note } = await run();
        expect(rows().filter((b: any) => b.title === 'Choir')).toEqual(choir);
        expect(overlapping()).toEqual([]);
        const lost = Array.isArray(note) ? note.filter(s => !['there', 'over', 'night'].includes(s.code)) : note;
        expect(lost ?? []).toEqual([]);
        const errors = (console.error as jest.Mock).mock.calls.map(c => String(c[0]));
        expect(errors.filter(e => e.includes('PLANNER BUG'))).toEqual([]);
    });
});

it('Donna moves a locked block when she is asked to move that very one', async () => {
    const choir = block('Choir', TUE, '18:30', '20:30', { is_locked: true, block_type: 'flex' });
    setup(`${MON}T10:05`, [choir]);
    const move = { type: 'move_block', block_id: choir.id, new_date: TUE, new_start: '16:00', new_end: '18:00' };
    const res = await applyCoachPatch(user, { operations: [move], asked: askedFor(move) }, supabase);
    expect(res).toMatchObject({ ok: true });
    expect(rows().map(line)).toEqual([`Choir ${TUE} 16:00-18:00`]);
});

it.each([['keeps its place', '21:15', true], ['has to move', '08:00', false]])('a mark of its own comes back with undo when it %s', async (_name, start, stays) => {
    // Marked as missed ahead of time. At 08:00 the plan has breakfast.
    const reading = moved('Reading', TUE, start, `${start.slice(0, 2)}:45`, { status: 'missed' });
    setup(`${MON}T10:05`, [...lastWeek(), reading]);
    const before = rows();
    const { undo: takeBack } = await donna('replan_week')();
    const now = supabase.tables.schedule_blocks.find((b: any) => b.id === reading.id);
    expect(now.date === TUE && now.start_time.slice(0, 5) === start).toBe(stays);
    await takeBack();
    expect(rows()).toEqual(before);
});

it('Donna says what no longer fitted', async () => {
    const full = ['22', '23', '24', '25', '26', '27'].map(d => block('Work', `2026-12-${d}`, '07:00', '22:45', { block_type: 'anchor' }));
    setup(`${MON}T22:40`, [moved('Gym', TUE, '09:00', '10:00'), ...full]);
    const before = rows();
    const { note, undo: takeBack } = await donna('replan_week')();
    expect(note).toMatch(/^There was no room for (Reading|Gym) on \d days, .*Gym on /);
    await takeBack();
    expect(rows()).toEqual(before);
});

it('one body block a day: when only today is planned again and Gym is in it, the other one goes, and she says so', async () => {
    setup(`${MON}T10:05`, [moved('Gym', MON, '12:00', '13:00')]);
    const before = rows();
    const { note, undo: takeBack } = await donna('replan_day')();
    expect(rows().filter((b: any) => b.title === 'Gym')).toHaveLength(1);
    expect(note).toBe('There was no room for Gym on Monday.');
    await takeBack();
    expect(rows()).toEqual(before);
});

/** What was missed the day before, two on yes, "Do it", and on Monday the week is planned in the weekly review. */
it.each([
    ['Sunday\'s review on a Monday', LAST_SUN, `${MON}T07:10`],
    ['Saturday\'s review on a Sunday', '2026-12-19', `${LAST_SUN}T21:00`],
    ['Friday\'s review on a Saturday', '2026-12-18', '2026-12-19T21:30'],
])('%s, and then the weekly review, through the routes', async (_name, missedOn, at) => {
    const missed = () => [
        block('Gym', missedOn, '16:00', '17:00', { status: 'missed' }), block('Reading', missedOn, '14:00', '14:45', { status: 'missed' }),
    ];
    // A day from which almost nothing can be used any more
    const start = (now: string) => {
        n = 0;
        return setup(now, [...lastWeek().filter(b => b.date !== missedOn), ...missed(), ...(at.startsWith('2026-12-19') ? [block('Trip', LAST_SUN, '07:00', '23:00', { block_type: 'flex' })] : [])]);
    };
    const nextWeek = () => rows().filter((b: any) => b.date >= MON);

    start(`${MON}T07:10`);
    await review();
    const plain = nextWeek().map(line);

    user = `user-${Math.random()}`;
    start(at);
    const ids = supabase.tables.schedule_blocks.filter((b: any) => b.status === 'missed').map((b: any) => b.id);
    const { messages } = await post(quickAction, { action: 'reschedule_missed', block_ids: ids, clientTimezone: 'Asia/Kolkata' });
    const donnas = messages[messages.length - 1];
    expect((await post(applyChoice, { message_id: donnas.id, option_id: donnas.options[0].id })).success).toBe(true);
    expect(nextWeek().map((b: any) => b.title).sort()).toEqual(expect.arrayContaining(['Gym']));

    jest.setSystemTime(new Date(`${MON}T07:10:00+05:30`));
    const afterDoIt = rows();
    const { undo: takeBack } = await review();

    expect(rows().filter((b: any) => ids.includes(b.id)).map((b: any) => b.title).sort()).toEqual(['Gym', 'Reading']);
    expect(nextWeek().filter((b: any) => !ids.includes(b.id)).map(line)).toEqual(plain);
    expect(overlapping()).toEqual([]);
    await takeBack();
    expect(rows()).toEqual(afterDoIt);
});
