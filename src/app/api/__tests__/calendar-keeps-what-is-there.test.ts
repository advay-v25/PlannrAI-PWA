import { fakeSupabase } from '@/test-utils/fake-supabase';
import { columnsByTable } from '@/test-utils/schema';

let supabase: any;
jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => ({ ok: true, data }),
    apiError: (error: any, status = 400, _code?: string, details?: any) => ({ ok: false, error, status, details }),
}));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));

import { POST as applySchedule } from '../calendar/apply-schedule/route';
import { POST as undo } from '../calendar/undo/route';
import { POST as optimize } from '../calendar/optimize-day/route';
import { POST as move } from '../calendar/move-block/route';
import { GET as summary } from '../calendar/summary/route';
import { endAfter } from '@/lib/calendar/end-after';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const block = (n: number, title: string, date: string, start: string, end: string, over = {}) => ({
    id: id(n), user_id: 'u1', title, date, start_time: start, end_time: end, status: 'planned', block_type: 'flex', is_locked: false, ...over,
});
const reading = { id: 'g1', user_id: 'u1', title: 'Read', pillar: 'mind', category: 'mind', status: 'active', is_paused: false, minutes_per_day: 60, days_per_week: 7, importance: 5 };
const call = (handler: any, body?: any, url = 'http://x/') => handler({ userId: 'u1', user: { id: 'u1' }, supabase, request: { url } }, body);
const put = (...blocks: any[]) => supabase.tables.schedule_blocks.push(...blocks);
const calendar = () => supabase.tables.schedule_blocks
    .map((b: any) => `${b.date} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)} ${b.title}`).sort();
const find = (title: string) => supabase.tables.schedule_blocks.find((b: any) => b.title === title);

beforeEach(() => {
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
    jest.useFakeTimers({ now: new Date('2026-09-14T03:00:00Z') });
    supabase = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', bio_data: {} }], profile_preferences: [], commitments: [], habit_stacks: [],
        goals: [reading], patch_runs: [], schedule_versions: [], schedule_blocks: [],
    }, columnsByTable());
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('undoing a planned week', () => {
    beforeEach(async () => {
        put(block(1, 'Old', '2026-09-15', '09:00', '10:00'), block(2, 'Kept', '2026-09-16', '09:00', '10:00', { is_locked: true }));
        await call(applySchedule, {
            action: 'plan_week', clear_week: true, week_start: '2026-09-14',
            patch: { add: [{ title: 'New', date: '2026-09-17', start_time: '07:00', end_time: '08:00', block_type: 'goal' }] },
        });
        supabase.tables.schedule_versions[0].id = id(9);
    });

    it('leaves what was added and changed since', async () => {
        put(block(3, 'Dentist', '2026-09-17', '15:00', '16:00'));
        find('Kept').start_time = '08:30';
        await call(undo, { version_id: id(9) });
        expect(calendar()).toEqual(['2026-09-15 09:00-10:00 Old', '2026-09-16 08:30-10:00 Kept', '2026-09-17 15:00-16:00 Dentist']);
    });

    it('does not bring back what was deleted since', async () => {
        supabase.tables.schedule_blocks.splice(supabase.tables.schedule_blocks.indexOf(find('Kept')), 1);
        await call(undo, { version_id: id(9) });
        expect(calendar()).toEqual(['2026-09-15 09:00-10:00 Old']);
    });
});

describe('optimizing a day', () => {
    const apply = (option: any) => call(applySchedule, {
        action: 'optimize_day', patch: {
            add: option.patch.ops.filter((o: any) => o.op === 'create_event').map((o: any) => o.payload),
            update: option.patch.ops.filter((o: any) => o.op === 'update_event').map((o: any) => ({ id: o.event_id, changes: o.fields })),
        },
    });

    it('sees what is on a day of another week', async () => {
        put(block(1, 'Meeting', '2026-09-22', '07:00', '12:00'));
        await apply((await call(optimize, { focus: 'balanced', date: '2026-09-22' })).data.options[0]);
        expect(calendar()).toHaveLength(2);
        expect(find('Read').start_time >= '12:00').toBe(true);
    });

    it('sees the Monday after a Sunday', async () => {
        jest.setSystemTime(new Date('2026-09-20T03:00:00Z'));
        put(block(1, 'Errand', '2026-09-20', '15:00', '16:00'), block(2, 'Meeting', '2026-09-21', '07:00', '12:00'));
        await apply((await call(optimize, { focus: 'recovery', date: '2026-09-20' })).data.options[0]);
        expect(find('Errand').date).toBe('2026-09-21');
        expect(find('Errand').start_time >= '12:00').toBe(true);
    });

    it('does not move what is locked', async () => {
        put(block(1, 'Dentist', '2026-09-15', '15:00', '16:00', { is_locked: true }));
        expect((await call(optimize, { focus: 'recovery', date: '2026-09-15' })).data.options[0].patch.ops).toEqual([]);
    });

    it('refuses a new block on top of another, also when the day is not cleared', async () => {
        put(block(1, 'Meeting', '2026-09-15', '09:00', '10:00'));
        const { data } = await call(applySchedule, { action: 'optimize_day', patch: { add: [{ title: 'Read', date: '2026-09-15', start_time: '09:30', end_time: '10:30', block_type: 'goal' }] } });
        expect(data).toMatchObject({ added: 0, skipped: [{ title: 'Read' }] });
    });
});

it('a block longer than its goal allows now can still go to another time that day', async () => {
    put(block(1, 'Read', '2026-09-15', '09:00', '10:30', { goal_id: 'g1', block_type: 'goal' }));
    const to = (date: string, start: string, end: string) => call(move, { block_id: id(1), new_date: date, new_start_time: start, new_end_time: end });
    expect((await to('2026-09-15', '11:00', '12:30')).ok).toBe(true);
    expect((await to('2026-09-16', '11:00', '12:30')).details.errors[0]).toMatch('Daily limit');
});

it('a calendar that could not be read is not an empty one', async () => {
    const from = supabase.from;
    supabase.from = (table: string) => {
        if (table !== 'schedule_blocks') return from(table);
        const query: any = new Proxy(() => {}, { get: (_, key) => key === 'then' ? (done: any) => done({ data: null, error: { message: 'connection lost' } }) : () => query });
        return query;
    };
    expect(await call(summary, undefined, 'http://x/?start=2026-09-14')).toMatchObject({ ok: false, status: 500 });
    expect(await call(summary, undefined, 'http://x/?start=2026-13-45')).toMatchObject({ ok: false, status: 400 });
});

it('the end moves with the start', () => {
    expect(endAfter('09:00', '10:30', '14:00')).toBe('15:30');
    expect(endAfter('09:00', '10:30', '23:00')).toBe('23:59');
    expect(endAfter('09:00', '08:00', '10:00')).toBe('08:00');
});
