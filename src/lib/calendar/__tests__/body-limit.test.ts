/** Prompt 102 section 5: one sport block a day, or two when Settings says so. */
import * as fs from 'fs';
import * as path from 'path';
import { generateWeekPlan, shortfallsOf, BODY_WIND_DOWN_GAP_MINS, type WeekPlanVariant } from '../ai/plan-week';
import { bodyFitsAt, bodyLimitOf, mustShareDays, ONE_A_DAY_REASON, placeForBody, roomForBody } from '../body-limit';
import { heldUpNote, noRoomNote, shortLine } from '../no-room';

const MON = '2026-08-31';
const DAYS = ['2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05', '2026-09-06'];
const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);

describe('the rule', () => {
    const gym = { goal_id: 'gym', start: 600, end: 660 };

    it('is one a day unless exactly this was turned on', () => {
        for (const bio of [null, undefined, {}, { two_body_blocks: false }, { two_body_blocks: 'yes' }]) expect(bodyLimitOf(bio)).toBe(1);
        expect(bodyLimitOf({ two_body_blocks: true })).toBe(2);
    });

    it('needs another goal, a free place, and two hours between', () => {
        const day = [{ start: 420, end: 1320 }];
        expect(roomForBody(day, 'run', [], 1)).toEqual(day);
        expect(roomForBody(day, 'run', [gym], 1)).toEqual([]);
        expect(roomForBody(day, 'gym', [gym], 2)).toEqual([]);
        expect(roomForBody(day, 'run', [gym, { goal_id: 'swim', start: 900, end: 960 }], 2)).toEqual([]);
        expect(roomForBody(day, 'run', [gym], 2)).toEqual([{ start: 420, end: 480 }, { start: 780, end: 1320 }]);
        expect(bodyFitsAt({ start: 779, end: 840 }, 'run', [gym], 2)).toBe(false);
        expect(bodyFitsAt({ start: 780, end: 840 }, 'run', [gym], 2)).toBe(true);
    });

    it('finds the nearest free time that is far enough away', () => {
        const at = (wanted: number, busy: any[] = []) => placeForBody({ minutes: 60, wanted, goalId: 'run' }, busy, [gym], 2, { from: 420, until: 1260 });
        expect(at(1000)).toBe(1000);
        expect(at(700)).toBe(780);
        expect(at(700, [{ start: 780, end: 800 }])).toBe(800);
        expect(at(1250)).toBe(1200);
        expect(at(700, [{ start: 420, end: 1210 }])).toBeNull();
    });

    it('shares a day only when the rest of the week is too short', () => {
        const goals = (days: number) => [{ id: 'gym', days_per_week: days }, { id: 'run', days_per_week: days }];
        const monday = [{ date: MON, goal_id: 'gym' }];
        expect(mustShareDays(MON, goals(3), monday, { weekends: true })).toBe(false); // 5 more, 6 days
        expect(mustShareDays(MON, goals(4), monday, { weekends: true })).toBe(true); // 7 more
        expect(mustShareDays(MON, goals(3), monday, { weekends: false })).toBe(true); // 5 more, 4 days
        expect(mustShareDays(DAYS[6], goals(1), [{ date: DAYS[6], goal_id: 'gym' }], { weekends: true })).toBe(true);
    });
});

const goal = (id: string, pillar: string, days_per_week: number, minutes_per_day = 60, importance = 5) => ({
    id, title: id[0].toUpperCase() + id.slice(1), pillar, category: pillar, importance, minutes_per_day, days_per_week,
    weekly_target_minutes: minutes_per_day * days_per_week, energy_demand: 'medium', is_active: true,
});
function contextWith(goals: any[], two: boolean, target_week: any[] = []) {
    const ctx = JSON.parse(fs.readFileSync(path.join(__dirname, '../ai/__tests__/fixture-context.json'), 'utf8'));
    return {
        ...ctx, goals, commitments: [],
        user: { ...ctx.user, sleep_start: '23:00', sleep_end: '07:00', wind_down_mins: 30, morning_routine_mins: 30, failure_modes: [], bio_data: { two_body_blocks: two } },
        capacity: { ...ctx.capacity, weekly_available_hours: 80, is_overcommitted: false },
        schedule: { today: [], target_week },
        goalProgress: goals.map(g => ({ goal_id: g.id, goal_title: g.title, weekly_target_minutes: g.weekly_target_minutes, completed_minutes_target_week: 0, remaining_minutes: g.weekly_target_minutes })),
    };
}
const sport = (v: WeekPlanVariant, date: string) => v.blocks.filter(b => b.date === date && b.pillar === 'body').sort((a, b) => a.start_time.localeCompare(b.start_time));
const daysOf = (v: WeekPlanVariant, id: string) => new Set(v.blocks.filter(b => b.goal_id === id).map(b => b.date)).size;

beforeEach(() => { for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

describe.each(['balanced', 'momentum', 'recovery'] as const)('a week, %s', mode => {
    const others = [goal('reading', 'mind', 5), goal('studying', 'craft', 5, 90, 9)];
    const plan = (goals: any[], two: boolean, weekend = true, week: any[] = []) => generateWeekPlan(contextWith(goals, two, week) as any, MON, mode, weekend);
    const isRight = (v: WeekPlanVariant, most: number) => {
        for (const date of DAYS) {
            const day = sport(v, date);
            expect(day.length).toBeLessThanOrEqual(most);
            expect(new Set(day.map(b => b.goal_id)).size).toBe(day.length);
            if (day[1]) expect(mins(day[1].start_time) - mins(day[0].end_time)).toBeGreaterThanOrEqual(120);
            // Winding down is at 22:30, and a light weekend ends at 16:00 or later
            for (const b of day) expect(mins(b.end_time)).toBeLessThanOrEqual(22.5 * 60 - BODY_WIND_DOWN_GAP_MINS);
        }
    };
    const five = [goal('gym', 'body', 5, 60, 9), goal('football', 'body', 4, 60, 8), ...others];

    it('off: one a day, and it says that the setting is why', async () => {
        for (const v of await plan(five, false)) {
            isRight(v, 1);
            const short = shortfallsOf(v).filter(s => ['gym', 'football'].includes(s.goal_id));
            expect(short.length).toBeGreaterThan(0);
            expect(short.every(s => s.held_up_by_body_limit && s.reason === ONE_A_DAY_REASON)).toBe(true);
            expect(v.stats.unscheduled_reasons![short[0].title]).toEqual([ONE_A_DAY_REASON]);
        }
    });

    it('on: both get their days, on as few shared days as that takes', async () => {
        for (const v of await plan(five, true)) {
            isRight(v, 2);
            expect([daysOf(v, 'gym'), daysOf(v, 'football')]).toEqual([5, 4]);
            expect(DAYS.filter(d => sport(v, d).length === 2)).toHaveLength(2);
            expect(shortfallsOf(v).filter(s => s.held_up_by_body_limit)).toEqual([]);
        }
    });

    it('on, without weekends: the same in five days', async () => {
        for (const v of await plan([goal('gym', 'body', 4, 60, 9), goal('football', 'body', 3, 60, 8), ...others], true, false)) {
            isRight(v, 2);
            expect([daysOf(v, 'gym'), daysOf(v, 'football')]).toEqual([4, 3]);
            expect(DAYS.filter(d => sport(v, d).length === 2)).toHaveLength(2);
        }
    });

    it('on, but a day each is possible: the plan is the same as with it off', async () => {
        const goals = [goal('gym', 'body', 3), goal('football', 'body', 3), ...others];
        expect((await plan(goals, true)).map(v => v.blocks)).toEqual((await plan(goals, false)).map(v => v.blocks));
    });

    it('on, with one sport goal: still one a day', async () => {
        for (const v of await plan([goal('gym', 'body', 7), ...others], true)) isRight(v, 1);
    });

    it('on: a locked sport block takes one of the places, and keeps its two hours', async () => {
        const locked = DAYS.map((date, i) => ({ id: `l${i}`, title: 'Football', goal_id: 'football', pillar: 'body', block_type: 'goal', date, start_time: '12:00', end_time: '13:00', status: 'planned', is_locked: true }));
        const goals = [goal('gym', 'body', 3, 60, 9), goal('football', 'body', 7, 60, 9), ...others];
        for (const v of await plan(goals, true, true, locked)) {
            expect(daysOf(v, 'football')).toBe(0);
            expect(daysOf(v, 'gym')).toBe(3);
            for (const b of v.blocks.filter(b => b.goal_id === 'gym')) expect(mins(b.end_time) <= 600 || mins(b.start_time) >= 900).toBe(true);
        }
        for (const v of await plan(goals, false, true, locked)) expect(daysOf(v, 'gym')).toBe(0);
    });
});

describe('the words', () => {
    it('name the setting only when it is why', () => {
        const lost = { title: 'Gym', date: '2026-09-01', code: 'body_day' as const };
        expect(noRoomNote([lost])).toBe('There was no room for Gym on Tuesday.');
        expect(noRoomNote([{ ...lost, body_limit: true }])).toBe('There was no room for Gym on Tuesday. Two sport blocks a day is off in Settings.');
        expect(shortLine('Gym', 60, [ONE_A_DAY_REASON])).toBe('Gym is 1 hour short this week. Two sport blocks a day is off in Settings.');
        expect(heldUpNote([
            { title: 'Gym', short_by_mins: 60, held_up_by_body_limit: true }, { title: 'Football', short_by_mins: 60, held_up_by_body_limit: true }, { title: 'Reading', short_by_mins: 60 },
        ])).toBe('Gym is 1 hour short this week. Football is 1 hour short this week. Two sport blocks a day is off in Settings.');
    });
});
