/** Prompt 102 section 5, from the setting to the calendar. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('uuid', () => ({ v4: () => 'uuid' }));
jest.mock('@/lib/security/api-protection', () => ({ ...jest.requireActual('@/lib/api/envelope'), secureApiRoute: (h: any) => h }));
let supabase: any;
const answer = jest.fn();
const homeAnswer = jest.fn();
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => answer(...a) }));
jest.mock('@/lib/ai/groq-client', () => ({ groqChat: (...a: any[]) => homeAnswer(...a) }));
jest.mock('@/lib/intelligence/context-engine', () => ({
    ContextEngine: { build: async () => ({ goals: supabase.tables.goals, weeklyGoalCounts: {}, energyCapacity: 100, computedMode: 'balanced', profile: supabase.tables.profiles[0] }) },
}));

import { POST as save } from '../settings/update/route';
import { GET as me } from '../profile/me/route';
import { POST as planToday } from '../calendar/generate-today/route';
import { POST as optimizeDay } from '../calendar/optimize-day/route';
import { POST as optimizeHome } from '../ai/optimize-day/route';
import { POST as quick } from '../coach/quick-action/route';
import { POST as applySchedule } from '../calendar/apply-schedule/route';
import { planMoves } from '@/lib/coach/reschedule-missed';
import { loadCalendarDays } from '@/lib/coach/free-time';

const [MON, TUE, WED, THU, FRI, SAT, SUN] = [21, 22, 23, 24, 25, 26, 27].map(d => `2026-12-${d}`);
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [GYM, BALL, READ] = [uuid(901), uuid(902), uuid(903)];
const minutes = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
let n = 0;
const block = (goal_id: string | null, date: string, time: string, extra = {}) => ({
    id: uuid(++n), user_id: 'u1', title: goal_id === GYM ? 'Gym' : goal_id === BALL ? 'Football' : 'Reading', date, start_time: `${time.slice(0, 5)}:00`, end_time: `${time.slice(6)}:00`,
    status: 'planned', block_type: 'goal', goal_id, pillar: goal_id === READ ? 'mind' : 'body', is_locked: false, is_fixed: false, commitment_id: null, meta: null, checklist: null, ...extra,
});
function setup(two: boolean, blocks: any[], { at = `${THU}T06:00:00+05:30`, days = 5 } = {}) {
    jest.setSystemTime(new Date(at));
    const goal = (id: string, title: string, pillar: string) => ({ id, title, pillar, user_id: 'u1', status: 'active', is_active: true, is_paused: false, category: pillar, importance: 'medium', energy_demand: 'medium', minutes_per_day: 60, days_per_week: days });
    supabase = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', sleep_start: '23:00', sleep_end: '07:00', morning_routine_mins: 0, wind_down_mins: 30, bio_data: { coach_name: 'Max', ...(two && { two_body_blocks: true }) } }],
        profile_preferences: [{ user_id: 'u1', meals_per_day: 3 }], commitments: [], patch_runs: [], schedule_versions: [], daily_logs: [], user_states: [], memory_facts: [],
        habit_stacks: [], weekly_reviews: [], coach_conversations: [], coach_messages: [], todos: [], coach_learnings: [], behavior_patterns: [],
        goals: [goal(GYM, 'Gym', 'body'), goal(BALL, 'Football', 'body'), goal(READ, 'Reading', 'mind')], schedule_blocks: structuredClone(blocks),
    });
    supabase.auth = { ...supabase.auth, getUser: async () => ({ data: { user: { id: 'u1' } } }) };
    const from = supabase.from;
    supabase.from = (table: string) => { const q = from(table); q.contains ??= () => q; return q; };
}
const post = async (handler: any, body: any) => {
    const res = await handler({ userId: 'u1', user: { id: 'u1' }, supabase }, body);
    const json = await res.json();
    return { status: res.status, ...(json.data ?? json) };
};
const sportOf = (blocks: any[]) => blocks.filter(b => [GYM, BALL].includes(b.goal_id)).sort((a, b) => a.start_time.localeCompare(b.start_time));
const isApart = (day: any[]) => expect(minutes(day[1].start_time) - minutes(day[0].end_time)).toBeGreaterThanOrEqual(120);

beforeEach(() => {
    n = 0;
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
    answer.mockReset().mockResolvedValue({ success: false });
    homeAnswer.mockReset();
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it('the setting is off for everybody, is kept on the profile, and leaves the rest there alone', async () => {
    setup(false, []);
    const read = async () => (await post(me, undefined)).preferences.two_body_blocks;
    expect(await read()).toBe(false);
    expect((await post(save, { two_body_blocks: true })).preferences.two_body_blocks).toBe(true);
    expect(supabase.tables.profiles[0].bio_data).toEqual({ coach_name: 'Max', two_body_blocks: true });
    expect(supabase.tables.profile_preferences[0]).toEqual({ user_id: 'u1', meals_per_day: 3 });
    expect(await read()).toBe(true);
    await post(save, { two_body_blocks: false });
    expect(supabase.tables.profiles[0].bio_data).toEqual({ coach_name: 'Max' });
    expect((await post(save, { two_body_blocks: 'yes' })).status).toBe(400);
});

describe('planning a day', () => {
    const fromAi = () => answer.mockResolvedValue({ success: true, data: { blocks: [
        { title: 'Gym', goal_id: GYM, pillar: 'body', block_type: 'goal', start_time: '09:00', end_time: '10:00' },
        { title: 'Football', goal_id: BALL, pillar: 'body', block_type: 'goal', start_time: '10:15', end_time: '11:15' },
        { title: 'Reading', goal_id: READ, pillar: 'mind', block_type: 'goal', start_time: '11:30', end_time: '12:30' },
        { title: 'Gym', goal_id: GYM, pillar: 'body', block_type: 'goal', start_time: '17:00', end_time: '18:00' },
    ] } });
    const plan = async (body = {}) => (await post(planToday, { date: THU, force: true, ...body })).options[0].patch.ops.map((o: any) => o.payload);

    it.each([['the AI', true], ['no AI', false]])('off: one sport block, with %s', async (_, ai) => {
        setup(false, []);
        if (ai) fromAi();
        expect(sportOf(await plan())).toHaveLength(1);
    });

    it.each([['the AI', true], ['no AI', false]])('on, in a short week: two, for two goals and two hours apart, with %s', async (_, ai) => {
        setup(true, []);
        if (ai) fromAi();
        const day = sportOf(await plan());
        expect(day.map(b => b.title).sort()).toEqual(['Football', 'Gym']);
        isApart(day);
        // Without the AI the first one is where that day always had it
        if (ai) expect(minutes(day[1].end_time)).toBeLessThanOrEqual(21.5 * 60);
    });

    it('on, but the week has days enough: one', async () => {
        setup(true, [], { days: 1 });
        fromAi();
        expect(sportOf(await plan())).toHaveLength(1);
    });

    it('sport that was done this morning counts', async () => {
        const done = [block(GYM, THU, '07:00-08:00', { status: 'done' })];
        setup(false, done, { at: `${THU}T09:00:00+05:30` });
        expect(sportOf(await plan())).toEqual([]);
        setup(true, done, { at: `${THU}T09:00:00+05:30` });
        const day = sportOf(await plan());
        expect(day.map(b => b.title)).toEqual(['Football']);
        expect(minutes(day[0].start_time)).toBeGreaterThanOrEqual(600);
    });

    it.each(['balanced', 'momentum'])('filling a day up does the same (%s)', async focus => {
        const reading = [block(READ, THU, '15:00-16:00')];
        for (const two of [false, true]) {
            setup(two, reading);
            for (const o of (await post(optimizeDay, { date: THU, target_date: THU, focus })).options) {
                const day = sportOf(o.ops ? o.ops.flatMap((op: any) => op.payload ?? []) : o.patch.ops.flatMap((op: any) => op.payload ?? []));
                if (day.length === 0) continue; // "Keep it as it is"
                expect(day).toHaveLength(two ? 2 : 1);
                if (two) isApart(day);
            }
        }
    });

    it("Home's re-optimize too", async () => {
        homeAnswer.mockResolvedValue(JSON.stringify({ optimizedBlocks: [
            { id: GYM, title: 'Gym', start_time: '10:00', end_time: '11:00', type: 'goal' }, { id: BALL, title: 'Football', start_time: '11:15', end_time: '12:15', type: 'goal' },
        ] }));
        setup(false, []);
        expect((await post(optimizeHome, { date: THU, blocks: [], energyLevel: 3 })).status).toBe(200);
        expect(supabase.tables.schedule_blocks.map((b: any) => b.title)).toEqual(['Gym']);
        expect(homeAnswer.mock.calls[0][0].messages[1].content).toContain('Max ONE body-related');
        setup(true, []);
        await post(optimizeHome, { date: THU, blocks: [], energyLevel: 3 });
        expect(sportOf(supabase.tables.schedule_blocks).map((b: any) => b.title)).toEqual(['Gym', 'Football']);
        isApart(sportOf(supabase.tables.schedule_blocks));
    });
});

describe('moving what is there', () => {
    const later = () => [FRI, SAT, SUN].map(d => block(BALL, d, '18:00-19:00'));

    it("\"I'm behind\": with sport on every other day it comes off the plan's hands, or shares a day", async () => {
        const calendar = [block(GYM, THU, '08:00-09:00'), block(BALL, THU, '18:00-19:00'), ...later()];
        const ask = () => post(quick, { action: 'fix_today_schedule', clientDate: THU, clientTime: '12:00', clientTimezone: 'Asia/Kolkata' });
        setup(false, calendar, { at: `${THU}T12:00:00+05:30` });
        expect((await ask()).ops).toEqual([]);
        setup(true, calendar, { at: `${THU}T12:00:00+05:30` });
        const [op] = (await ask()).ops;
        expect(op.new_date).toBe(THU);
        expect(minutes(op.new_end) <= 16 * 60).toBe(true);
    });

    it('a day without sport comes first', async () => {
        setup(true, [block(GYM, THU, '18:00-19:00'), block(BALL, FRI, '18:00-19:00')]);
        const { ops } = await post(quick, { action: 'reduce_today_load', clientDate: THU, clientTime: '12:00', clientTimezone: 'Asia/Kolkata' });
        expect(ops[0].new_date).toBe(SAT);
    });

    it('two sport blocks of today do not both go to the same day', async () => {
        setup(false, [block(GYM, THU, '16:00-17:00'), block(BALL, THU, '18:00-19:00')]);
        const { ops } = await post(quick, { action: 'reduce_today_load', clientDate: THU, clientTime: '12:00', clientTimezone: 'Asia/Kolkata' });
        expect(ops.map((o: any) => o.new_date)).toEqual([FRI, SAT]);
    });

    it('rescheduling what was missed', async () => {
        const missed = block(GYM, WED, '18:00-19:00', { status: 'missed' }) as any;
        const days = [THU, FRI, SAT, SUN];
        const go = async (two: boolean, blocks: any[]) => {
            setup(two, [missed, ...blocks]);
            const calendar = await loadCalendarDays(supabase, 'u1', days);
            return planMoves([missed], calendar, supabase.tables.goals, { date: THU, time: '06:00' }, days);
        };
        const everyDay = days.map(d => block(BALL, d, '18:00-19:00'));
        expect((await go(false, everyDay)).left).toHaveLength(1);
        const { moves } = await go(true, everyDay);
        expect([moves[0].date, minutes(moves[0].end) <= 16 * 60 || minutes(moves[0].start) >= 21 * 60]).toEqual([THU, true]);
        expect((await go(true, everyDay.slice(0, 3))).moves[0].date).toBe(SUN);
    });
});

describe('writing a plan', () => {
    const add = (goal_id: string, date: string, start_time: string, end_time: string) => ({ title: goal_id === GYM ? 'Gym' : 'Football', goal_id, pillar: 'body', block_type: 'goal', date, start_time, end_time });
    const lockedBall = (days: string[]) => days.map(d => block(BALL, d, '18:00-19:00', { is_locked: true }));
    const write = (body: any) => post(applySchedule, { action: 'plan_week', clear_week: true, week_start: MON, ...body });
    const all = [THU, FRI, SAT, SUN];

    it('off: a plan from when it was on does not bring two, and it is said why', async () => {
        setup(false, lockedBall(all));
        const { skipped } = await write({ patch: { add: [add(GYM, FRI, '08:00', '09:00')] } });
        expect(skipped).toEqual([expect.objectContaining({ title: 'Gym', code: 'body_day', body_limit: true })]);
        setup(false, []);
        await write({ patch: { add: [add(GYM, FRI, '08:00', '09:00'), add(BALL, FRI, '18:00', '19:00')] } });
        const sport = supabase.tables.schedule_blocks;
        expect(sport).toHaveLength(2);
        expect(new Set(sport.map((b: any) => b.date)).size).toBe(2);
    });

    it('on: it stays when it is two hours away, and else gets another place', async () => {
        setup(true, lockedBall(all));
        expect((await write({ patch: { add: [add(GYM, FRI, '08:00', '09:00'), add(GYM, SAT, '16:30', '17:30')] } })).skipped).toEqual([]);
        const gyms = supabase.tables.schedule_blocks.filter((b: any) => b.goal_id === GYM);
        expect(gyms).toHaveLength(2);
        expect(gyms.every((b: any) => minutes(b.end_time) <= 16 * 60)).toBe(true);
    });

    it('what somebody adds by hand is never refused', async () => {
        setup(false, [...lockedBall([FRI]), block(GYM, FRI, '08:00-09:00')]);
        const { skipped } = await post(applySchedule, { action: 'manual', patch: { add: [add(GYM, FRI, '19:15', '20:15')] } });
        expect((skipped ?? []).filter((s: any) => s.code === 'body_day')).toEqual([]);
    });
});
