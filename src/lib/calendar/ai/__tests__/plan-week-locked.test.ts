import * as fs from 'fs';
import * as path from 'path';
import { generateWeekPlan, shortfallsOf, type WeekPlanVariant } from '../plan-week';
import { LOCKED_REASON } from '@/lib/calendar/no-room';

/** Prompt 97: planning a week goes around locked blocks, and counts their time. */

const MON = '2026-08-31';
const DAYS = ['2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05', '2026-09-06'];
const MODES = ['balanced', 'momentum', 'recovery'] as const;
const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const length = (b: { start_time: string; end_time: string }) => mins(b.end_time) - mins(b.start_time);

const goal = (title: string, pillar: string, minutes_per_day: number, days_per_week: number, importance = 5) => ({
    id: title.toLowerCase(), title, pillar, category: pillar, importance, minutes_per_day, days_per_week,
    weekly_target_minutes: minutes_per_day * days_per_week, energy_demand: 'medium', is_active: true,
});
const GOALS = [goal('Gym', 'body', 60, 3, 9), goal('Reading', 'mind', 45, 5), goal('Studying', 'craft', 90, 5, 9)];
let n = 0;
const locked = (title: string, date: string, start_time: string, end_time: string, extra = {}) => ({
    id: `l${++n}`, title, date, start_time, end_time, status: 'planned', block_type: 'flex', is_locked: true, ...extra,
});

function contextWith(target_week: any[], goals = GOALS, extra = {}) {
    const ctx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture-context.json'), 'utf8'));
    const done = (id: string) => target_week.filter(b => b.goal_id === id && b.status === 'done').reduce((s, b) => s + length(b), 0);
    return {
        ...ctx, goals, commitments: [],
        user: { ...ctx.user, sleep_start: '23:00', sleep_end: '07:00', wind_down_mins: 30, morning_routine_mins: 30, failure_modes: [], ...extra },
        capacity: { ...ctx.capacity, weekly_available_hours: 80, is_overcommitted: false },
        schedule: { today: [], target_week },
        goalProgress: goals.map(g => ({
            goal_id: g.id, goal_title: g.title, weekly_target_minutes: g.weekly_target_minutes,
            completed_minutes_target_week: done(g.id), remaining_minutes: Math.max(0, g.weekly_target_minutes - done(g.id)),
        })),
    };
}
const onTop = (v: WeekPlanVariant, standing: any[]) => v.blocks.flatMap(b => standing
    .filter(l => l.date === b.date && mins(l.start_time) < mins(b.end_time) && mins(l.end_time) > mins(b.start_time))
    .map(l => `${b.title} ${b.date} ${b.start_time}-${b.end_time} on ${l.title}`));
const planned = (v: WeekPlanVariant, id: string) => v.blocks.filter(b => b.goal_id === id).reduce((s, b) => s + length(b), 0);

beforeEach(() => { for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

describe.each(MODES)('%s', mode => {
    const plan = (ctx: any, weekend = true, from?: string) => generateWeekPlan(ctx, MON, mode, weekend, undefined, from);

    it('puts nothing on a locked block in the middle of every evening, and every goal keeps its time', async () => {
        const standing = DAYS.map(d => locked('Choir', d, '18:30', '20:30'));
        const before = await plan(contextWith([]));
        const after = await plan(contextWith(standing));
        expect(after).toHaveLength(before.length);
        after.forEach((v, i) => {
            expect(onTop(v, standing)).toEqual([]);
            for (const g of GOALS) expect([g.id, planned(v, g.id)]).toEqual([g.id, planned(before[i], g.id)]);
            expect(v.blocks.filter(b => b.title === 'Dinner')).toHaveLength(7);
        });
    });

    it('also with commitments beside, under and over the locked blocks', async () => {
        const standing = DAYS.flatMap(d => [locked('Choir', d, '17:00', '18:30'), locked('Call', d, '18:00', '19:00'), locked('Late', d, '22:00', '23:30')]);
        const ctx = contextWith(standing);
        ctx.commitments = [{ id: 'c', title: 'Work', is_active: true, days_of_week: [1, 2, 3, 4, 5], start_time: '09:00', end_time: '17:30', travel_time_before: 30, travel_time_after: 30 }];
        const work = DAYS.slice(0, 5).map(date => ({ title: 'Work', date, start_time: '08:30', end_time: '18:00' }));
        for (const v of await plan(ctx)) expect(onTop(v, [...standing, ...work])).toEqual([]);
    });

    it.each([
        ['tied to the goal', { goal_id: 'gym', block_type: 'goal' }],
        ['put there by hand, with the name of the goal', {}],
    ])('a locked hour of Gym is an hour of Gym: %s', async (_name, extra) => {
        const gym = locked('Gym', DAYS[1], '18:00', '19:00', extra);
        const [before, after] = [await plan(contextWith([])), await plan(contextWith([gym]))];
        after.forEach((v, i) => {
            expect(planned(v, 'gym')).toBe(planned(before[i], 'gym') - 60);
            expect(v.blocks.filter(b => b.pillar === 'body' && b.date === DAYS[1])).toEqual([]);
        });
    });

    it('done and locked counts once, and missed or cancelled does not count', async () => {
        const at = (status: string) => locked('Gym', DAYS[0], '18:00', '19:00', { goal_id: 'gym', block_type: 'goal', status });
        const [free, done, missed, cancelled] = await Promise.all([[], [at('done')], [at('missed')], [at('cancelled')]].map(b => plan(contextWith(b))));
        free.forEach((v, i) => {
            expect(planned(done[i], 'gym')).toBe(planned(v, 'gym') - 60);
            expect(missed[i].blocks).toEqual(v.blocks);
            expect(cancelled[i].blocks).toEqual(v.blocks);
        });
    });

    it('from a certain day on, the locked blocks before and after it count once', async () => {
        const gyms = [DAYS[0], DAYS[4]].map(d => locked('Gym', d, '18:00', '19:00', { goal_id: 'gym', block_type: 'goal' }));
        for (const v of await plan(contextWith(gyms), true, DAYS[2])) {
            expect(v.blocks.every(b => b.date >= DAYS[2])).toBe(true);
            expect(planned(v, 'gym')).toBeLessThanOrEqual(60);
            expect(onTop(v, gyms)).toEqual([]);
        }
    });

    it('a week without room says that the locked blocks are the reason', async () => {
        const standing = DAYS.map(d => locked('Work', d, '07:30', '22:30'));
        for (const v of await plan(contextWith(standing))) {
            expect(onTop(v, standing)).toEqual([]);
            const gym = shortfallsOf(v).find(s => s.goal_id === 'gym')!;
            expect(gym).toMatchObject({ held_up_by_locks: true, reason: LOCKED_REASON });
            expect(v.stats.unscheduled_reasons!.Gym).toEqual([LOCKED_REASON]);
        }
    });
});

it('the night gets shorter for a locked block in it, and does not move into the day', async () => {
    const early = locked('Run', DAYS[2], '06:00', '07:30');
    const [v] = await generateWeekPlan(contextWith([early]) as any, MON, 'balanced');
    const night = v.blocks.filter(b => b.date === DAYS[2] && b.block_type === 'sleep').map(b => `${b.start_time}-${b.end_time}`);
    expect(night).toEqual(['00:00-06:00', '23:00-23:59']);
});

it('a meal that is locked is not planned a second time', async () => {
    const lunch = locked('Lunch', DAYS[2], '15:00', '15:45', { block_type: 'meal' });
    const [v] = await generateWeekPlan(contextWith([lunch]) as any, MON, 'balanced');
    expect(v.blocks.filter(b => b.title === 'Lunch').map(b => b.date)).toEqual(DAYS.filter(d => d !== DAYS[2]));
});

it('the block of a commitment changes nothing: the commitment is there already', async () => {
    const work = { id: 'c', title: 'Work', is_active: true, days_of_week: [1, 2, 3, 4, 5], start_time: '09:00', end_time: '17:00' };
    const blocks = DAYS.slice(0, 5).map(d => locked('Work', d, '09:00', '17:00', { block_type: 'anchor', commitment_id: 'c' }));
    const plan = (b: any[]) => generateWeekPlan({ ...contextWith(b), commitments: [work] } as any, MON, 'balanced');
    expect(await plan(blocks)).toEqual(await plan([]));
});
