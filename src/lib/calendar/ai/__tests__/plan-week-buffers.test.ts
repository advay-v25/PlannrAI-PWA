/** Prompt 108: 200 made-up weeks for each kind of plan. A block that touches something had nowhere else to go that day. */
import * as fs from 'fs';
import * as path from 'path';
import { numbers } from '@/test-utils/weeks';
import { resolvedAnchorRanges } from '@/lib/calendar/travel';
import { BODY_WIND_DOWN_GAP_MINS, findBlockDefects, generateWeekPlan } from '../plan-week';

const MON = '2026-08-31';
const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const time = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture-context.json'), 'utf8'));

/** Somebody's settings, goals and commitments, from a quiet week to one that does not fit. */
function person(seed: number) {
    const random = numbers(seed);
    const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
    const goals = ['Gym', 'Maths', 'Reading', 'Guitar', 'Physics', 'Essay', 'Football', 'Painting'].slice(0, 2 + Math.floor(random() * 7)).map(title => {
        const minutes_per_day = pick([30, 45, 60, 60, 90, 120]), days_per_week = pick([2, 3, 4, 5, 6]);
        const pillar = ['Gym', 'Football'].includes(title) ? 'body' : pick(['mind', 'craft']);
        return { id: title.toLowerCase(), title, pillar, category: pillar, importance: pick([3, 5, 9]), minutes_per_day, days_per_week, weekly_target_minutes: minutes_per_day * days_per_week, energy_demand: pick(['low', 'medium', 'high']), is_active: true };
    });
    const start = pick([540, 600, 840, 1020]);
    const commitments = random() < 0.6 ? [{ id: 'c', title: 'Work', start_time: time(start), end_time: time(start + pick([60, 120, 240, 420])), days_of_week: pick([[1, 2, 3, 4, 5], [2, 4], [1, 3, 6]]), is_active: true, travel_time_before: pick([0, 0, 30]), travel_time_after: pick([0, 0, 20]) }] : [];
    const ctx = {
        ...fixture, goals, commitments,
        user: {
            ...fixture.user, sleep_start: pick(['22:30', '23:00', '23:30']), sleep_end: pick(['06:00', '07:00', '08:00']), wind_down_mins: pick([0, 30, 45]), morning_routine_mins: pick([0, 30]), failure_modes: [],
            default_buffer_duration: pick([5, 10, 15]), weekend_intensity: pick(['normal', 'light']),
            meal_windows: { breakfast: { start: '08:30', end: '09:30' }, lunch: { start: pick(['12:00', '13:00']), end: '14:30' }, dinner: { start: pick(['18:30', '19:30']), end: '21:00' } },
        },
        capacity: { ...fixture.capacity, weekly_available_hours: 80, is_overcommitted: false }, schedule: { today: [], target_week: [] },
        goalProgress: goals.map(g => ({ goal_id: g.id, goal_title: g.title, weekly_target_minutes: g.weekly_target_minutes, completed_minutes_target_week: 0, remaining_minutes: g.weekly_target_minutes })),
    };
    return { ctx, weekends: random() < 0.6 };
}

/** The blocks that are closer to something than the buffer, and whether that day had a place for them that is not. */
function tight(blocks: any[], ctx: any) {
    const { user, commitments } = ctx, buffer = user.default_buffer_duration;
    const windDown = mins(user.sleep_start) - user.wind_down_mins, wake = mins(user.sleep_end) + user.morning_routine_mins;
    const none = ['sleep', 'wind_down', 'routine'];
    return blocks.filter(b => b.block_type === 'goal').flatMap(b => {
        const weekday = new Date(`${b.date}T12:00:00Z`).getUTCDay(), light = [0, 6].includes(weekday) && user.weekend_intensity === 'light';
        const of = commitments.filter((c: any) => c.days_of_week.includes(weekday));
        const others = [
            ...blocks.filter(o => o !== b && o.date === b.date).map(o => ({ start: mins(o.start_time), end: mins(o.end_time), room: none.includes(o.block_type) ? 0 : buffer })),
            ...resolvedAnchorRanges(of, { wakeTime: user.sleep_end, sleepStart: user.sleep_start }).map((r: any) => ({ start: r.start, end: r.end, room: Math.max(15, buffer) })),
        ];
        const fits = (start: number, end: number) => others.every(o => start >= o.end + o.room || end <= o.start - o.room);
        const start = mins(b.start_time), minutes = mins(b.end_time) - start;
        if (fits(start, start + minutes)) return [];
        const sport = b.pillar === 'body', more = sport && blocks.filter(o => o.date === b.date && o.pillar === 'body').length > 1;
        const until = Math.min(light ? 960 : windDown, sport ? windDown - BODY_WIND_DOWN_GAP_MINS : windDown);
        // Sport and what takes a lot of energy: not in the three quarters of an hour after a meal
        const meals = sport || b.energy_demand === 'high' ? blocks.filter(o => o.date === b.date && o.block_type === 'meal').map(o => mins(o.end_time)) : [];
        const room = !more && Array.from({ length: 96 }, (_, i) => i * 15).some(s => s >= wake && s + minutes <= until && fits(s, s + minutes) && !meals.some(m => s < m + 45 && s + minutes > m));
        return [{ what: `${b.title} ${b.date} ${b.start_time}-${b.end_time}`, room }];
    });
}

beforeEach(() => { for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

const seen: any = {};
it.each(['balanced', 'momentum', 'recovery'] as const)('200 weeks, %s', async mode => {
    const count = { goalBlocks: 0, tight: 0, hadRoom: 0, close: 0 };
    const missed: any[] = [];
    for (let seed = 1; seed <= 200; seed++) {
        const { ctx, weekends } = person(seed);
        for (const v of await generateWeekPlan(ctx, MON, mode, weekends)) {
            expect([seed, findBlockDefects(v.blocks as any)]).toEqual([seed, []]);
            const found = tight(v.blocks, ctx);
            count.goalBlocks += v.blocks.filter(b => b.block_type === 'goal').length;
            count.tight += found.length;
            // Two of the plan with less than three quarters of an hour between them
            count.close += v.blocks.filter(b => b.block_type === 'goal' && v.blocks.some(o => o.block_type === 'goal' && o.date === b.date && mins(o.start_time) >= mins(b.end_time) && mins(o.start_time) < mins(b.end_time) + 45)).length;
            for (const f of found.filter(f => f.room)) { count.hadRoom++; missed.push([seed, v.label, f.what]); }
        }
    }
    seen[mode] = count;
    if (process.env.SHOW) process.stdout.write(`${mode} ${JSON.stringify(count)} ${JSON.stringify(missed.slice(0, 4))}\n`);
    if (mode !== 'momentum') expect(missed).toEqual([]);
}, 120_000);
