/** Prompt 108: a planned day, an optimised day and another place after a clash keep the buffer from Settings where there is room. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('uuid', () => ({ v4: () => 'uuid' }));
jest.mock('@/lib/security/api-protection', () => ({ ...jest.requireActual('@/lib/api/envelope'), secureApiRoute: (h: any) => h }));
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { numbers } from '@/test-utils/weeks';
import { shortOf } from '@/lib/calendar/buffer';
import { ConflictService } from '@/lib/scheduling/conflict-service';
import { POST as planToday } from '../calendar/generate-today/route';
import { POST as optimizeDay } from '../calendar/optimize-day/route';

const THU = '2026-12-24', NAMES = ['Reading', 'Coding', 'Maths', 'Guitar', 'Essay'];
const goals = NAMES.map(title => ({ id: title.toLowerCase(), user_id: 'u1', status: 'active', is_paused: false, title, pillar: 'mind', category: 'mind', importance: 'medium', minutes_per_day: 60, days_per_week: 5 }));
const time = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const minutes = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const rangeOf = (b: any) => ({ start: minutes(b.start_time), end: minutes(b.end_time), type: b.block_type });
const post = async (handler: any, body: any, blocks: any[], buffer: number) => {
    const supabase = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', sleep_start: '23:00', sleep_end: '07:00', morning_routine_mins: 30, wind_down_mins: 30, bio_data: {} }],
        profile_preferences: [{ user_id: 'u1', buffer_min: buffer }], commitments: [], patch_runs: [], schedule_versions: [], daily_logs: [], user_states: [], memory_facts: [],
        weekly_reviews: [], coach_conversations: [], coach_messages: [], todos: [], coach_learnings: [], behavior_patterns: [], goals, schedule_blocks: blocks,
    });
    const json = await (await handler({ userId: 'u1', user: { id: 'u1' }, supabase }, body)).json();
    return json.data ?? json;
};

beforeEach(() => {
    jest.useFakeTimers({ now: new Date(`${THU}T06:00:00+05:30`), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

it('200 days the AI wrote without a minute in between', async () => {
    let tight = 0, total = 0;
    for (let seed = 1; seed <= 200; seed++) {
        const random = numbers(seed), buffer = [5, 10, 15][seed % 3], blocks: any[] = [];
        for (let at = 480 + 15 * Math.floor(random() * 8), i = 0; i < 5 && at < 1200; i++) {
            const long = [45, 60, 60][Math.floor(random() * 3)];
            blocks.push({ title: NAMES[i], goal_id: NAMES[i].toLowerCase(), block_type: 'goal', pillar: 'mind', start_time: time(at), end_time: time(at + long) });
            at += long + (random() < 0.3 ? 60 : 0);
        }
        callAI.mockResolvedValue({ success: true, data: { blocks, summary: 's', philosophy: 'p' } });
        const { options } = await post(planToday, { date: THU, mode: 'balanced', force: true }, [], buffer);
        const day = options[0].patch.ops.map((o: any) => o.payload);
        for (const b of day.filter((b: any) => b.block_type === 'goal')) {
            total++;
            const { start, end } = rangeOf(b);
            if (shortOf(day.filter((o: any) => o !== b).map(rangeOf), start, end, buffer) > 0) tight++;
        }
    }
    expect(total).toBeGreaterThan(800);
    expect(tight).toBe(0);
});

it.each([5, 10, 15])('an optimised day has %i minutes between everything, and a packed one still gets what fits', async buffer => {
    const { options } = await post(optimizeDay, { date: THU, focus: 'balanced' }, [], buffer);
    const day = options[0].patch.ops.map((o: any) => rangeOf(o.payload));
    expect(day).toHaveLength(5);
    for (const b of day) expect(shortOf(day.filter((o: any) => o !== b), b.start, b.end, buffer)).toBe(0);
    expect(options[0].description).toContain(`with ${buffer}min buffers:`);

    // One hour is open, and nothing is left around it
    const wall = (id: string, from: string, to: string) => ({ id, user_id: 'u1', title: id, date: THU, start_time: from, end_time: to, block_type: 'flex', status: 'planned', goal_id: null });
    const full = await post(optimizeDay, { date: THU, focus: 'balanced' }, [wall('a', '07:30', '12:00'), wall('b', '13:00', '22:30')], buffer);
    expect(full.options[0].patch.ops.map((o: any) => `${o.payload.start_time}-${o.payload.end_time}`)).toEqual(['12:00-13:00']);
    expect(full.options[0].description).toContain('where they fit');
});

it('the other place after a clash', () => {
    const on = (start_time: string, end_time: string) => ({ date: THU, start_time, end_time, block_type: 'goal' }) as any;
    const at = (from: string, to: string) => ({ start: new Date(`${THU}T${from}:00`), end: new Date(`${THU}T${to}:00`) });
    const next = (blocks: any[]) => ConflictService.findNextGap(at('10:00', '11:00'), blocks, 10)!.start.toTimeString().slice(0, 5);
    expect(next([on('10:30', '11:30'), on('12:30', '13:00')])).toBe('13:10');
    expect(next([on('10:30', '11:30'), on('12:30', '23:59')])).toBe('11:30');
});
