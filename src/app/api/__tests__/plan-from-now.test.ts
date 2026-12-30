/** Prompt 102 section 1: planning a week or a day that has begun starts now. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('uuid', () => ({ v4: () => 'uuid' }));
jest.mock('@/lib/security/api-protection', () => ({ ...jest.requireActual('@/lib/api/envelope'), secureApiRoute: (h: any) => h }));
let supabase: any;
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));
jest.mock('@/lib/ai/unified-client', () => ({ callAI: async () => ({ success: false }) }));

import { POST as planWeek } from '../calendar/plan-week/route';
import { POST as planToday } from '../calendar/generate-today/route';
import { POST as optimizeDay } from '../calendar/optimize-day/route';
import { POST as applySchedule } from '../calendar/apply-schedule/route';
import { POST as undo } from '../calendar/undo/route';
import { POST as firstPlan } from '../onboarding/generate-initial/route';
import { applyCoachPatch } from '@/lib/coach/apply-patch';

const [MON, TUE, WED, THU, FRI, SAT, SUN] = [21, 22, 23, 24, 25, 26, 27].map(d => `2026-12-${d}`);
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let n = 0;
const GOALS = [
    { id: 'gym', title: 'Gym', pillar: 'body', importance: 'medium', minutes_per_day: 60, days_per_week: 3 },
    { id: 'read', title: 'Reading', pillar: 'mind', importance: 'high', minutes_per_day: 60, days_per_week: 5 },
    { id: 'code', title: 'Coding', pillar: 'craft', importance: 'medium', minutes_per_day: 60, days_per_week: 5 },
];
const block = (title: string, date: string, time: string, extra = {}) => ({
    id: uuid(++n), user_id: 'u1', title, date, start_time: `${time.slice(0, 5)}:00`, end_time: `${time.slice(6)}:00`, status: 'planned', block_type: 'goal',
    goal_id: GOALS.find(g => g.title === title)?.id ?? null, pillar: GOALS.find(g => g.title === title)?.pillar ?? null, checklist: null,
    is_locked: false, meta: null, actual_start_time: null, actual_end_time: null, ...extra,
});
function setup(at: string, blocks: any[], zone = 'Asia/Kolkata') {
    jest.setSystemTime(new Date(at));
    supabase = fakeSupabase({
        profiles: [{ id: 'u1', timezone: zone, sleep_start: '23:00', sleep_end: '07:00', morning_routine_mins: 30, wind_down_mins: 30, bio_data: {} }],
        profile_preferences: [], commitments: [], patch_runs: [], schedule_versions: [], daily_logs: [], user_states: [], memory_facts: [],
        weekly_reviews: [], coach_conversations: [], coach_messages: [], todos: [], coach_learnings: [], behavior_patterns: [],
        goals: GOALS.map(g => ({ ...g, user_id: 'u1', status: 'active', is_paused: false, category: g.pillar })), schedule_blocks: structuredClone(blocks),
    });
}
const context = () => ({ userId: 'u1', user: { id: 'u1' }, supabase });
const post = async (handler: any, body: any) => {
    const res = await handler(context(), body);
    const json = await res.json();
    return { status: res.status, ...(json.data ?? json) };
};
const rows = () => structuredClone(supabase.tables.schedule_blocks).sort((a: any, b: any) => (a.date + a.start_time + a.id).localeCompare(b.date + b.start_time + b.id));
const line = (b: any) => `${b.title} ${b.date.slice(8)} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`;
const minutes = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const overlaps = (blocks: any[]) => blocks.flatMap((a, i) => blocks.slice(i + 1)
    .filter(b => a.date === b.date && minutes(a.start_time) < minutes(b.end_time) && minutes(a.end_time) > minutes(b.start_time)).map(b => `${line(a)} / ${line(b)}`));
const done = (id: string, blocks: any[]) => blocks.filter(b => b.goal_id === id).reduce((sum, b) => sum + minutes(b.end_time) - minutes(b.start_time), 0);

/** What the calendar sends for an option. */
const apply = (option: any) => post(applySchedule, {
    action: option.plan.kind === 'week' ? 'plan_week' : 'optimize_day', patch: { add: option.patch.ops.map((o: any) => o.payload) },
    ...(option.plan.kind === 'week' ? { clear_week: true, week_start: option.plan.week_start } : { clear_date: option.plan.date }),
});
const takeBack = () => { const id = supabase.tables.schedule_versions[0].id = uuid(900); return post(undo, { version_id: id }); };

beforeEach(() => {
    n = 0;
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });
const noBugs = () => expect((console.error as jest.Mock).mock.calls.map(c => String(c[0])).filter(e => /PLANNER BUG|INVALID BLOCK/.test(e))).toEqual([]);

describe('a Thursday at 14:20', () => {
    const at = `${THU}T14:20:00+05:30`;
    const staying = () => [
        block('Reading', TUE, '10:00-11:00'), block('Coding', TUE, '16:00-17:00'), // nobody did them
        block('Lunch', TUE, '12:30-13:15', { block_type: 'meal' }),
        block('Gym', THU, '09:00-10:00', { status: 'done' }),
        block('Reading', THU, '11:00-12:00'),
        block('Coding', THU, '14:00-15:00'),
        block('Reading', THU, '18:00-19:00', { status: 'done' }),
        block('Guitar', FRI, '18:00-19:00', { is_locked: true, block_type: 'flex' }),
    ];
    const going = () => [block('Coding', THU, '20:00-21:00'), block('Reading', FRI, '08:00-09:00'), block('Dinner', FRI, '19:00-19:45', { block_type: 'meal' })];

    it.each(['balanced', 'momentum', 'recovery'])('plans the rest of the week around what stays, and Undo gives all of it back: %s', async mode => {
        const stays = staying();
        const goes = going();
        setup(at, [...stays, ...goes]);
        const before = rows();
        const plan = await post(planWeek, { mode, allow_weekend: true });
        expect(plan.options[0].plan).toEqual({ kind: 'week', week_start: MON });
        expect(plan.stays.map(line).sort()).toEqual(stays.map(line).sort());
        for (const option of plan.options) {
            const added = option.patch.ops.map((o: any) => o.payload);
            expect(added.filter((b: any) => b.date < THU || (b.date === THU && b.start_time < '14:30'))).toEqual([]);
            expect(overlaps([...plan.stays, ...added])).toEqual([]);
        }
        const result = await apply(plan.options[0]);
        expect(result).toMatchObject({ skipped: [], failed: [], removed: goes.length });
        const now = rows();
        for (const b of stays) expect(now.find((r: any) => r.id === b.id)).toEqual(b);
        for (const b of goes) expect(now.find((r: any) => r.id === b.id)).toBeUndefined();
        expect(overlaps(now)).toEqual([]);
        // The preview was right
        expect(now.map(line)).toEqual([...plan.stays, ...plan.options[0].patch.ops.map((o: any) => o.payload)]
            .sort((a, b) => (a.date + a.start_time).localeCompare(b.date + b.start_time)).map(line));
        expect(now.filter((b: any) => b.pillar === 'body' && b.date === THU)).toHaveLength(1);
        noBugs();

        await takeBack();
        expect(rows()).toEqual(before);
    });

    it('counts what was done and what stays, once, and not what nobody did', async () => {
        setup(at, staying());
        const { options } = await post(planWeek, { mode: 'balanced', allow_weekend: true });
        const added = options[0].patch.ops.map((o: any) => o.payload);
        expect(done('gym', added)).toBe(2 * 60);  // one of three is done
        // One of five is done; four days are left, and one of them has its hour already
        expect(done('read', added)).toBe(3 * 60);
        expect(options[0].analysis.unscheduled).toEqual({ Reading: 60, Coding: 60 });
        expect(done('code', added)).toBe(3 * 60); // the one that is running counts
    });

    it('partly done is done, as on the goal cards', async () => {
        setup(at, [block('Gym', MON, '09:00-10:00', { status: 'partial' }), block('Gym', TUE, '09:00-10:00', { status: 'missed' })]);
        const { options } = await post(planWeek, { mode: 'balanced', allow_weekend: true });
        expect(done('gym', options[0].patch.ops.map((o: any) => o.payload))).toBe(2 * 60);
    });

    it('what was ticked between looking and applying stays, and is not planned twice', async () => {
        const late = block('Coding', FRI, '10:00-11:00');
        setup(at, [late]);
        const { options } = await post(planWeek, { mode: 'balanced', allow_weekend: true });
        supabase.tables.schedule_blocks[0].status = 'done';
        await apply(options[0]);
        expect(rows().find((b: any) => b.id === late.id)).toMatchObject({ status: 'done', date: FRI, start_time: '10:00:00' });
        expect(rows().filter((b: any) => b.title === 'Coding' && b.date === FRI)).toHaveLength(1);
        expect(overlaps(rows())).toEqual([]);
    });

    it('applied an hour later, nothing lands before then', async () => {
        setup(at, []);
        const { options } = await post(planWeek, { mode: 'momentum', allow_weekend: true });
        jest.setSystemTime(new Date(`${THU}T15:40:00+05:30`));
        await apply(options[0]);
        expect(rows().filter((b: any) => b.date === THU && b.start_time.slice(0, 5) < '15:45').map(line)).toEqual([]);
        expect(overlaps(rows())).toEqual([]);
    });

    it('plans only today: from now on, around what stays, and Undo', async () => {
        setup(at, [...staying(), ...going()]);
        const before = rows();
        const plan = await post(planToday, { force: true });
        expect(plan.options[0].plan).toEqual({ kind: 'day', date: THU });
        const added = plan.options[0].patch.ops.map((o: any) => o.payload);
        expect(added.length).toBeGreaterThan(0);
        expect(added.filter((b: any) => b.start_time < '14:30' || b.date !== THU)).toEqual([]);
        expect(overlaps([...plan.stays, ...added])).toEqual([]);
        expect(added.map((b: any) => b.title)).not.toEqual(expect.arrayContaining(['Reading'])); // its hour is ticked already
        expect(added.map((b: any) => b.title)).not.toEqual(expect.arrayContaining(['Gym']));
        const result = await apply(plan.options[0]);
        expect(result.skipped).toEqual([]);
        for (const b of staying().filter(b => b.date === THU)) expect(rows().map(line)).toContain(line(b));
        expect(rows().filter((b: any) => b.date !== THU)).toEqual(before.filter((b: any) => b.date !== THU));
        await takeBack();
        expect(rows()).toEqual(before);
    });

    it('filling up today starts at the next quarter too', async () => {
        setup(at, [block('Reading', THU, '11:00-12:00')]);
        const { options } = await post(optimizeDay, {});
        const added = options[0].patch.ops.map((o: any) => o.payload);
        expect(added.map((b: any) => b.title)).toContain('Reading'); // nobody did it
        expect(added.every((b: any) => b.start_time >= '14:30' && minutes(b.start_time) % 5 === 0)).toBe(true);
    });

    it.each(['replan_day', 'replan_week'])('Donna does the same: %s', async type => {
        const partly = block('Coding', THU, '21:00-21:30', { status: 'partial' });
        const ahead = block('Gym', FRI, '08:00-09:00', { status: 'done' });
        const stays = [...staying(), partly, ahead];
        setup(at, stays);
        const before = rows();
        expect(await applyCoachPatch('u1', { operations: [{ type }] }, supabase)).toMatchObject({ ok: true, errors: [] });
        for (const b of stays) expect(rows().find((r: any) => r.id === b.id)).toEqual(b);
        const fresh = rows().filter((b: any) => !before.some((r: any) => r.id === b.id));
        expect(fresh.filter((b: any) => b.date < THU || (b.date === THU && b.start_time.slice(0, 5) < '14:30'))).toEqual([]);
        expect(overlaps(rows())).toEqual([]);
        expect(fresh.filter((b: any) => b.goal_id === 'gym').length).toBeLessThanOrEqual(1); // two are done
    });

    it('the first plan starts now as well', async () => {
        setup(at, []);
        await post(firstPlan, {});
        expect(rows().length).toBeGreaterThan(5);
        expect(rows().filter((b: any) => b.date < THU || (b.date === THU && b.start_time.slice(0, 5) < '14:30'))).toEqual([]);
    });
});

it('a week that cannot hold the rest says so', async () => {
    const full = [THU, FRI, SAT, SUN].map(d => block('Work', d, '07:00-22:30', { is_locked: true, block_type: 'flex' }));
    setup(`${THU}T14:20:00+05:30`, full);
    const plan = await post(planWeek, { mode: 'balanced', allow_weekend: true });
    expect(plan.warnings.join(' ')).toMatch(/Reading is 5 hours short this week: locked blocks take up the time/);
});

it('on a Sunday evening: one day, and still a week', async () => {
    const gym = block('Gym', MON, '09:00-10:00');
    const next = block('Reading', '2026-12-28', '09:00-10:00');
    setup(`${SUN}T19:10:00+05:30`, [gym, block('Coding', SUN, '20:00-21:00'), next]);
    const before = rows();
    const { options } = await post(planWeek, { mode: 'balanced', allow_weekend: true });
    expect(options[0].plan).toEqual({ kind: 'week', week_start: MON });
    expect([...new Set(options[0].patch.ops.map((o: any) => o.payload.date))]).toEqual([SUN]);
    await apply(options[0]);
    expect(rows().map(line)).toEqual(expect.arrayContaining([line(gym), line(next)])); // next week is not touched
    expect(rows().filter((b: any) => b.date === SUN && b.start_time.slice(0, 5) < '19:15')).toEqual([]);
    await takeBack();
    expect(rows()).toEqual(before);
});

it('on a Monday at 00:30, in the middle of the night', async () => {
    const night = block('Sleep', MON, '00:00-07:00', { block_type: 'sleep' });
    setup(`${MON}T00:30:00+05:30`, [night, block('Reading', MON, '09:00-10:00')]);
    const { options } = await post(planWeek, { mode: 'balanced', allow_weekend: true });
    expect((await apply(options[0])).skipped).toEqual([]);
    const monday = rows().filter((b: any) => b.date === MON);
    expect(monday.find((b: any) => b.id === night.id)).toEqual(night);
    expect(monday.filter((b: any) => b.block_type === 'sleep').map(line)).toEqual(['Sleep 21 00:00-07:00', 'Sleep 21 23:00-23:59']);
    expect(monday.map((b: any) => b.title)).toEqual(expect.arrayContaining(['Morning Routine', 'Breakfast', 'Lunch', 'Dinner']));
    expect(['gym', 'read', 'code'].map(id => done(id, rows()))).toEqual([180, 300, 300]);
});

it('a week that is ahead is planned whole, as before', async () => {
    const old = block('Reading', '2026-12-28', '09:00-10:00');
    setup(`${THU}T14:20:00+05:30`, [old]);
    const { options, stays } = await post(planWeek, { start_date: '2026-12-28', mode: 'balanced', allow_weekend: true });
    expect(stays).toEqual([]);
    await apply(options[0]);
    expect(rows().some((b: any) => b.id === old.id)).toBe(false);
    expect(rows().map((b: any) => b.date)).toContain('2026-12-28');
    expect(['gym', 'read', 'code'].map(id => done(id, rows()))).toEqual([180, 300, 300]);
});

it('now is where they live: in Los Angeles it is still Wednesday evening', async () => {
    const reading = block('Reading', WED, '15:00-16:00');
    setup('2026-12-24T01:20:00Z', [reading], 'America/Los_Angeles'); // Wednesday 17:20
    const { options } = await post(planWeek, { mode: 'balanced', allow_weekend: true });
    const added = options[0].patch.ops.map((o: any) => o.payload);
    expect(added.filter((b: any) => b.date === WED).length).toBeGreaterThan(0);
    expect(added.filter((b: any) => b.date < WED || (b.date === WED && b.start_time < '17:30'))).toEqual([]);
    await apply(options[0]);
    expect(rows().find((b: any) => b.id === reading.id)).toEqual(reading);
});

describe('refused', () => {
    beforeEach(() => setup(`${THU}T14:20:00+05:30`, [block('Reading', '2026-12-29', '09:00-10:00')]));
    const add = [{ title: 'New', date: FRI, start_time: '09:00', end_time: '10:00', block_type: 'flex' }];
    it.each([
        ['a week from a Thursday on', { action: 'plan_week', clear_week: true, week_start: THU }],
        ['a week without a Monday', { action: 'plan_week', clear_week: true }],
        ['a week that is over', { action: 'plan_week', clear_week: true, week_start: '2026-12-14' }],
        ['a day that is over', { action: 'optimize_day', clear_date: WED }],
    ])('%s', async (_, body) => {
        const before = rows();
        expect((await post(applySchedule, { ...body, patch: { add } })).status).toBe(400);
        expect(rows()).toEqual(before);
    });
    it('planning a day that is over', async () => {
        expect((await post(planToday, { date: WED, force: true })).status).toBe(400);
        expect((await post(optimizeDay, { date: WED })).status).toBe(400);
    });
    it('planning today when there is no day left', async () => {
        jest.setSystemTime(new Date(`${THU}T22:20:00+05:30`));
        expect((await post(planToday, { force: true })).status).toBe(400);
    });
});

it('a habit stack from before is no longer put on the routine of a new plan', async () => {
    setup(`${THU}T06:00:00+05:30`, []);
    supabase.tables.habit_stacks = [{ id: 'h', user_id: 'u1', trigger_habit: 'Coffee', action_habit: 'Stretch my back', action_duration_mins: 5, enabled: true, is_active: true }];
    const day = await post(planToday, { date: THU, force: true });
    const week = await post(planWeek, { start_date: MON, mode: 'balanced', allow_weekend: true });
    expect(day.options[0].patch.ops.some((o: any) => o.payload.title === 'Morning Routine')).toBe(true);
    expect(JSON.stringify([day, week])).not.toContain('Stretch my back');
});
