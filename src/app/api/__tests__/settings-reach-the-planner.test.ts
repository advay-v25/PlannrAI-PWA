import { fakeSupabase } from '@/test-utils/fake-supabase';
import { columnsByTable } from '@/test-utils/schema';

jest.mock('uuid', () => ({ v4: () => 'uuid' }));
jest.mock('@/lib/security/api-protection', () => ({ ...jest.requireActual('@/lib/api/envelope'), secureApiRoute: (h: any) => h }));
let supabase: any;
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));
let answer: any = { success: false, error: 'off' };
const asked: any[] = [];
jest.mock('@/lib/ai/unified-client', () => ({ callAI: async (request: any) => { asked.push(request); return answer; } }));

import { buildCalendarContext, resolveDaySettings } from '@/lib/calendar/context-builder';
import { generateWeekPlan } from '@/lib/calendar/ai/plan-week';
import { buildCoachContext } from '@/lib/coach/context-builder';
import { computeWeekCapacity } from '@/lib/scheduling/capacity';
import { shownPreferences } from '@/lib/shown-preferences';
import { applyCoachPatch } from '@/lib/coach/apply-patch';
import { POST as generateToday } from '../calendar/generate-today/route';
import { POST as applySchedule } from '../calendar/apply-schedule/route';
import { POST as updateSettings } from '../settings/update/route';
import { POST as onboarding } from '../onboarding/complete/route';
import { GET as goalsPage } from '../goals/route';
import { GET as profileMe } from '../profile/me/route';

/** Prompt 85 §1: what is saved in Settings counts, then the first setup, then the default. */

const [MON, TUE, WED, SUN] = ['2026-12-28', '2026-12-29', '2026-12-30', '2027-01-03'];
/** What the columns of `profiles` hold when nobody ever chose anything. */
const FROM_THE_DATABASE = { meals_per_day: 3, meal_windows: { breakfast: '08:00', lunch: '12:30', dinner: '19:00' } };
const PROFILE = { id: 'u1', full_name: 'Someone', timezone: 'Asia/Kolkata', sleep_start: '23:00', sleep_end: '07:00', morning_routine_mins: 30, wind_down_mins: 45, bio_data: {}, ...FROM_THE_DATABASE };
const SAVED_MEALS = { breakfast: { start: '08:15', end: '09:15' }, lunch: { start: '13:15', end: '14:30' }, dinner: { start: '20:15', end: '21:30' } };
const PREFS = { user_id: 'u1', meals_per_day: 3, two_meals_selection: null, meal_windows: SAVED_MEALS, wind_down_min: 30, morning_routine_min: 0, buffer_min: 10, sleep_start: '23:00', wake_time: '07:00' };
const TIMES: Record<string, string> = { Breakfast: '08:15-08:45', Lunch: '13:15-14:00', Dinner: '20:15-21:00' };

const goal = (id: string, title: string) => ({ id, title, user_id: 'u1', pillar: 'mind', category: 'mind', importance: 'medium', energy_demand: 'medium', minutes_per_day: 60, days_per_week: 5, status: 'active', is_paused: false });
function setup({ prefs = {}, profile = {}, blocks = [], commitments = [], now = `${MON}T06:00` }: any = {}) {
    jest.setSystemTime(new Date(`${now}:00+05:30`));
    supabase = fakeSupabase({
        profiles: [{ ...PROFILE, ...profile }], profile_preferences: prefs ? [{ ...PREFS, ...prefs }] : [], commitments, schedule_blocks: blocks,
        goals: [goal('read', 'Reading'), goal('write', 'Writing')], patch_runs: [], schedule_versions: [], daily_logs: [], user_states: [], memory_facts: [],
        habit_stacks: [], coach_learnings: [], behavior_patterns: [], coach_conversations: [], coach_messages: [], todos: [], anchors: [], ai_prompts: [],
    });
}
const post = async (handler: any, body: any) => {
    const res = await handler({ userId: 'u1', user: { id: 'u1' }, supabase, request: { headers: new Headers(), url: 'http://localhost/api' } }, body);
    const json = await res.json();
    return { status: res.status, ...(json.data ?? json) };
};
const span = (b: any) => `${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`;
const mealsOn = (blocks: any[], date: string) => blocks.filter(b => b.date === date && b.block_type === 'meal')
    .sort((a, b) => a.start_time.localeCompare(b.start_time)).map(b => `${b.title} ${span(b)}`);
const weekPlan = async () => (await generateWeekPlan(await buildCalendarContext('u1', supabase, MON), MON, 'balanced', true))[0].blocks;
const dayPlan = async (date = TUE) => {
    const { options } = await post(generateToday, { date, force: true });
    return options[0].patch.ops.map((o: any) => o.payload);
};
const days = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(`${MON}T12:00:00Z`) + i * 86400000).toISOString().slice(0, 10));

beforeEach(() => {
    asked.length = 0;
    answer = { success: false, error: 'off' };
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('which value counts', () => {
    it.each([
        ['meals_per_day', { meals_per_day: 2 }, 2, 3],
        ['wind_down_mins', { wind_down_min: 15 }, 15, 45],
        ['morning_routine_mins', { morning_routine_min: 60 }, 60, 30],
        ['wind_down_mins', { wind_down_min: 0 }, 0, 45],
        ['morning_routine_mins', { morning_routine_min: 0 }, 0, 30],
        ['sleep_start', { sleep_start: '22:00' }, '22:00', '23:00'],
        ['sleep_end', { wake_time: '06:00' }, '06:00', '07:00'],
        ['default_buffer_duration', { buffer_min: 5 }, 5, 10],
        ['weekend_intensity', { weekend_intensity: 'off' }, 'off', 'light'],
    ] as const)('%s: %j is saved', (key, saved, inSettings, fromSetup) => {
        expect((resolveDaySettings(PROFILE, saved) as any)[key]).toBe(inSettings);
        for (const nothing of [null, {}, Object.fromEntries(Object.keys(saved).map(k => [k, null]))])
            expect((resolveDaySettings(PROFILE, nothing) as any)[key]).toBe(fromSetup);
    });

    it('has a default for a user with nothing at all, and takes a 0 from the profile', () => {
        expect(resolveDaySettings(null, null)).toMatchObject({
            sleep_start: '23:00', sleep_end: '07:00', wind_down_mins: 30, morning_routine_mins: 0, meals_per_day: 3, two_meals_selection: null,
            meal_windows: { breakfast: { start: '08:00', end: '09:30' }, lunch: { start: '12:00', end: '13:30' }, dinner: { start: '18:00', end: '19:30' } },
        });
        expect(resolveDaySettings({ wind_down_mins: 0, wind_down_minutes: 45 }, null).wind_down_mins).toBe(0);
        expect(resolveDaySettings({ wind_down_minutes: 45 }, null).wind_down_mins).toBe(45);
    });

    it('reads both shapes of the meal times, meal by meal', () => {
        const starts = (profile: any, prefs: any) => Object.values(resolveDaySettings({ meal_windows: profile }, { meal_windows: prefs }).meal_windows).map(w => w.start);
        const plain = FROM_THE_DATABASE.meal_windows;
        expect(starts(plain, SAVED_MEALS)).toEqual(['08:15', '13:15', '20:15']);
        expect(starts(plain, { lunch: { start: '13:15', end: '14:00' } })).toEqual(['08:00', '13:15', '19:00']);
        expect(starts(SAVED_MEALS, { lunch: '11:45' })).toEqual(['08:15', '11:45', '20:15']);
        expect(starts(null, { dinner: '8:30:00' })).toEqual(['08:00', '12:00', '08:30']);
        for (const wrong of ['', 'noon', '25:00', '12:60', 7, null, [], {}, { start: '' }, { start: null, end: '13:00' }])
            expect(starts(plain, { lunch: wrong })).toEqual(['08:00', '12:30', '19:00']);
        for (const wrong of ['text', 3, [], null]) expect(starts(plain, wrong)).toEqual(['08:00', '12:30', '19:00']);
    });
});

const CHOICES: Array<[string, any, string[]]> = [
    ['three meals', { meals_per_day: 3 }, ['Breakfast', 'Lunch', 'Dinner']],
    ['breakfast and lunch', { meals_per_day: 2, two_meals_selection: 'breakfast_lunch' }, ['Breakfast', 'Lunch']],
    ['lunch and dinner', { meals_per_day: 2, two_meals_selection: 'lunch_dinner' }, ['Lunch', 'Dinner']],
    ['breakfast and dinner', { meals_per_day: 2, two_meals_selection: 'breakfast_dinner' }, ['Breakfast', 'Dinner']],
    ['two, without saying which', { meals_per_day: 2 }, ['Breakfast', 'Dinner']],
];
describe.each(CHOICES)('%s', (_name, prefs, titles) => {
    const expected = titles.map(t => `${t} ${TIMES[t]}`);

    it('are on every day of a planned week, once, at the saved times', async () => {
        setup({ prefs });
        const blocks = await weekPlan();
        for (const date of days) expect(mealsOn(blocks, date)).toEqual(expected);
        expect(blocks.some(b => b.title === 'Morning Routine')).toBe(false);
        expect(blocks.filter(b => b.goal_id).length).toBeGreaterThan(5);
    });

    it.each(['without the AI', 'with the AI'])('are on a single planned day, %s', async how => {
        setup({ prefs });
        if (how === 'with the AI') answer = { success: true, data: { blocks: [
            { title: 'Morning Routine', block_type: 'routine', start_time: '07:00', end_time: '07:45' },
            { title: 'Breakfast', block_type: 'meal', start_time: '10:00', end_time: '10:30' },
            { title: 'Reading', block_type: 'goal', goal_id: 'read', start_time: '12:45', end_time: '13:45' },
            { title: 'Lunch', block_type: 'meal', start_time: '12:00', end_time: '12:45' },
            { title: 'Snack', block_type: 'meal', start_time: '16:00', end_time: '16:15' },
            { title: 'Writing', block_type: 'goal', goal_id: 'write', start_time: '20:00', end_time: '21:00' },
            { title: 'Dinner', block_type: 'flex', start_time: '19:00', end_time: '19:45' },
        ] } };
        const blocks = await dayPlan();
        expect(mealsOn(blocks, TUE)).toEqual(expected);
        expect(blocks.filter((b: any) => /breakfast|lunch|dinner|snack/i.test(b.title))).toHaveLength(titles.length);
        expect(blocks.some((b: any) => b.title === 'Morning Routine')).toBe(false);
        for (const title of ['Reading', 'Writing']) expect(blocks.filter((b: any) => b.title === title)).toHaveLength(1);
        const sorted = [...blocks].sort((a: any, b: any) => a.start_time.localeCompare(b.start_time));
        sorted.slice(1).forEach((b: any, i: number) => expect([b.title, b.start_time >= sorted[i].end_time]).toEqual([b.title, true]));
        expect(asked[0].systemPrompt).toContain(titles.map(t => `${t} ${TIMES[t].replace('-', '–')}`).join(', '));
    });

    it('are what Settings shows, what the Goals page counts and what Donna knows', async () => {
        setup({ prefs });
        const planner = await buildCalendarContext('u1', supabase, MON);
        const shown = shownPreferences(supabase.tables.profile_preferences[0], supabase.tables.profiles[0]);
        expect(shown).toMatchObject({
            meals_per_day: planner.user.meals_per_day, meal_windows: planner.user.meal_windows, morning_routine_min: planner.user.morning_routine_mins,
            wind_down_min: planner.user.wind_down_mins, sleep_start: planner.user.sleep_start, wake_time: planner.user.sleep_end,
            buffer_min: planner.user.default_buffer_duration, weekend_intensity: planner.user.weekend_intensity,
        });
        const { capacity } = await post(goalsPage, undefined);
        expect(capacity.available_minutes).toBe(Math.round(planner.weekCapacity!.availableMins / 7));
        const donna = await buildCoachContext('u1', supabase);
        for (const key of ['sleep_start', 'sleep_end', 'wind_down_mins', 'morning_routine_mins', 'meals_per_day', 'weekend_intensity'] as const)
            expect([key, donna.user[key]]).toEqual([key, planner.user[key]]);
        // Lunch and dinner take 15 minutes more than another pair
        const minutes = titles.reduce((sum, t) => sum + (t === 'Breakfast' ? 30 : 45), 0);
        expect(computeWeekCapacity(planner.user, [], []).mealMins).toBe(minutes * 7);
    });
});

it('plans the first setup where nothing is saved, and the routine it chose', async () => {
    setup({ prefs: null, profile: { meals_per_day: 2, meal_windows: { breakfast: '08:30', dinner: '19:15' } } });
    const blocks = await weekPlan();
    expect(mealsOn(blocks, TUE)).toEqual(['Breakfast 08:30-09:00', 'Dinner 19:15-20:00']);
    expect(blocks.filter(b => b.title === 'Morning Routine' && b.date === TUE).map(span)).toEqual(['07:00-07:30']);
});

it.each([['23:00', 0], ['00:00', 0], ['01:00', 0], ['01:00', 30]])('still plans a day that ends at %s with %i minutes of winding down', async (sleep_start, wind_down_min) => {
    setup({ prefs: { sleep_start, wind_down_min, wake_time: '08:00' } });
    const blocks = await weekPlan();
    expect(mealsOn(blocks, TUE)).toEqual(Object.entries(TIMES).map(([t, at]) => `${t} ${at}`));
    expect(blocks.some(b => b.goal_id)).toBe(true);
    expect(blocks.some(b => b.block_type === 'wind_down')).toBe(wind_down_min > 0);
    expect(mealsOn(await dayPlan(), TUE)).toHaveLength(3);
});

describe('planning again after going from three meals to two', () => {
    const block = (id: string, title: string, date: string, at: string, extra: any = {}) => ({
        id, user_id: 'u1', title, date, start_time: `${at.slice(0, 5)}:00`, end_time: `${at.slice(6)}:00`, status: 'planned', block_type: 'meal', goal_id: null, is_locked: false, meta: null, ...extra,
    });
    const old = () => days.flatMap(date => [block(`b${date}`, 'Breakfast', date, '08:00-08:30'), block(`l${date}`, 'Lunch', date, '12:30-13:15'), block(`d${date}`, 'Dinner', date, '19:00-19:45')]);
    const two = { meals_per_day: 2, two_meals_selection: 'lunch_dinner' };
    const apply = async () => post(applySchedule, { action: 'plan_week', clear_week: true, week_start: MON, patch: { add: await weekPlan() } });
    const NEW = ['Lunch 13:15-14:00', 'Dinner 20:15-21:00'];

    it('leaves no old one, and keeps finished and rescheduled blocks', async () => {
        const blocks = old();
        Object.assign(blocks.find(b => b.id === `l${MON}`)!, { status: 'done' });
        blocks.push(block('moved', 'Reading', WED, '10:00-11:00', { block_type: 'goal', goal_id: 'read', meta: { rescheduled_from: '2026-12-27' } }));
        setup({ prefs: two, blocks, now: `${TUE}T06:00` });
        await apply();
        const now = supabase.tables.schedule_blocks;
        for (const date of days.slice(1)) expect(mealsOn(now, date)).toEqual(NEW);
        // Monday's finished lunch is history, and a second one next to it would be wrong
        expect(mealsOn(now, MON)).toEqual(['Lunch 12:30-13:15', NEW[1]]);
        expect(now.filter((b: any) => b.id === 'moved')).toHaveLength(1);
    });

    it('does the same when Donna is asked, and leaves the meals that are over today', async () => {
        setup({ prefs: { ...two, meal_windows: { ...SAVED_MEALS, lunch: { start: '14:15', end: '15:00' } } }, blocks: old(), now: `${TUE}T13:30` });
        expect(await applyCoachPatch('u1', { operations: [{ type: 'replan_day' }] }, supabase)).toMatchObject({ ok: true, errors: [] });
        expect(mealsOn(supabase.tables.schedule_blocks, TUE)).toEqual(['Breakfast 08:00-08:30', 'Lunch 12:30-13:15', NEW[1]]);
        expect(await applyCoachPatch('u1', { operations: [{ type: 'replan_week' }] }, supabase)).toMatchObject({ ok: true, errors: [] });
        for (const date of days.slice(2)) expect(mealsOn(supabase.tables.schedule_blocks, date)).toEqual(['Lunch 14:15-15:00', NEW[1]]);
    });
});

describe('saving', () => {
    it.each([{ meals_per_day: 2 }, { two_meals_selection: 'lunch_dinner' }, { meal_windows: { lunch: { start: '13:00', end: '14:00' } } }])('%j lets Donna offer to plan again, and leaves the calendar alone', async patch => {
        const blocks = [{ id: 'l', user_id: 'u1', title: 'Lunch', date: TUE, start_time: '12:30:00', end_time: '13:15:00', block_type: 'meal', status: 'planned' }];
        setup({ blocks: structuredClone(blocks) });
        await post(updateSettings, patch);
        expect(supabase.tables.profiles[0].bio_data).toMatchObject({ needs_rescheduling: true });
        expect(supabase.tables.schedule_blocks).toEqual(blocks);
        expect(supabase.tables.profile_preferences[0]).toMatchObject(patch);
    });

    const FIRST = { full_name: 'Someone', timezone: 'Asia/Kolkata', sleep_start: '23:00', sleep_end: '07:00', meals_per_day: 2, two_meals_selection: 'lunch_dinner', commitments: [], goals: [] };
    it('the first setup says which two meals, also to a database without that column', async () => {
        setup({ prefs: null });
        await post(onboarding, FIRST);
        expect(supabase.tables.profile_preferences[0]).toMatchObject({ meals_per_day: 2, two_meals_selection: 'lunch_dinner' });

        setup({ prefs: null });
        supabase = fakeSupabase(supabase.tables, { profile_preferences: columnsByTable().profile_preferences.filter((c: string) => c !== 'two_meals_selection') });
        expect((await post(onboarding, FIRST)).status).toBe(200);
        expect(supabase.tables.profile_preferences[0]).toMatchObject({ meals_per_day: 2 });
    });

    it('opening Settings for the first time changes nothing for the planner', async () => {
        const profile = { meals_per_day: 2, meal_windows: { breakfast: '09:00', dinner: '19:15' }, sleep_start: '22:30', bio_data: { default_buffer_duration: 5 } };
        setup({ prefs: null, profile });
        const before = resolveDaySettings(supabase.tables.profiles[0], null);
        supabase.auth = { getUser: async () => ({ data: { user: { email: 'someone@example.com' } } }) };
        await post(profileMe, undefined);
        expect(resolveDaySettings(supabase.tables.profiles[0], supabase.tables.profile_preferences[0])).toEqual({ ...before, two_meals_selection: 'breakfast_dinner' });
    });

    it('a preview of Settings looks without saving anything', async () => {
        setup({ prefs: null });
        supabase.auth = { getUser: async () => ({ data: { user: { email: 'someone@example.com' } } }) };
        const res = await (profileMe as any)({ userId: 'u1', user: { id: 'u1' }, supabase, request: { nextUrl: new URL('http://localhost/api/profile/me?peek=1') } });
        expect((await res.json()).data.preferences).toMatchObject({ buffer_min: 10 });
        expect(supabase.tables.profile_preferences).toEqual([]);
    });
});
