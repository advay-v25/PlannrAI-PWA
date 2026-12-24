import { fakeSupabase } from '@/test-utils/fake-supabase';
import { columnsByTable } from '@/test-utils/schema';

let supabase: any;
jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => ({ ok: true, data }),
    apiError: (error: any, status = 400) => ({ ok: false, error, status }),
}));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));

import { POST as applySchedule } from '../calendar/apply-schedule/route';
import { POST as undo } from '../calendar/undo/route';
import { PatchService } from '@/lib/services/patch-service';

const columns = columnsByTable();
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const block = (n: number, title: string, date: string, start: string, over = {}) => ({
    id: id(n), user_id: 'u1', title, date, start_time: start, end_time: `${String(+start.slice(0, 2) + 1).padStart(2, '0')}:00`,
    status: 'planned', block_type: 'goal', is_locked: false, ...over,
});
const call = (handler: any, body: any) => handler({ userId: 'u1', user: { id: 'u1' }, supabase }, body);
const calendar = () => supabase.tables.schedule_blocks
    .map((b: any) => `${b.date} ${b.start_time.slice(0, 5)} ${b.title}`).sort();

const BEFORE = ['2026-09-15 09:00 Old gym', '2026-09-17 09:00 Old reading', '2026-09-24 09:00 Next week'];

beforeEach(() => {
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
    jest.useFakeTimers({ now: new Date('2026-09-14T06:00:00Z') });
    supabase = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', bio_data: {} }],
        commitments: [], goals: [], patch_runs: [], schedule_versions: [],
        schedule_blocks: [
            block(1, 'Old gym', '2026-09-15', '09:00'),
            block(2, 'Old reading', '2026-09-17', '09:00'),
            block(3, 'Next week', '2026-09-24', '09:00'),
        ],
    }, columns);
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

const plan = () => call(applySchedule, {
    action: 'plan_week', clear_week: true, week_start: '2026-09-14',
    patch: { add: [{ title: 'New run', date: '2026-09-16', start_time: '07:00', end_time: '08:00', block_type: 'goal' }] },
});

/** The database makes the ids; the route only accepts a uuid. */
const versionId = () => (supabase.tables.schedule_versions[0].id = id(9));

it('a new week plan can be undone, and the undo undone', async () => {
    expect((await plan()).data.version_id).toBeTruthy();
    expect(calendar()).toEqual(['2026-09-16 07:00 New run', '2026-09-24 09:00 Next week']);

    expect((await call(undo, { version_id: versionId() })).ok).toBe(true);
    expect(calendar()).toEqual(BEFORE);

    jest.setSystemTime(new Date('2026-09-14T06:01:00Z'));
    supabase.tables.schedule_versions.reverse();
    supabase.tables.schedule_versions[0].id = id(8);
    expect((await call(undo, { version_id: id(8) })).ok).toBe(true);
    expect(calendar()).toEqual(['2026-09-16 07:00 New run', '2026-09-24 09:00 Next week']);
});

it('undo leaves other weeks and finished work alone', async () => {
    await plan();
    supabase.tables.schedule_blocks.find((b: any) => b.title === 'New run').status = 'done';
    supabase.tables.schedule_blocks.find((b: any) => b.title === 'Next week').start_time = '11:00';
    await call(undo, { version_id: versionId() });
    expect(calendar()).toEqual(['2026-09-15 09:00 Old gym', '2026-09-16 07:00 New run', '2026-09-17 09:00 Old reading', '2026-09-24 11:00 Next week']);
});

it('a failed restore says so and deletes nothing', async () => {
    await plan();
    const version = versionId();
    const from = supabase.from;
    supabase.from = (table: string) => Object.assign(from(table), table !== 'schedule_blocks' ? {} : {
        upsert: async () => ({ data: null, error: { message: 'connection lost' } }),
    });
    expect(await call(undo, { version_id: version })).toMatchObject({ ok: false, status: 500 });
    expect(calendar()).toEqual(['2026-09-16 07:00 New run', '2026-09-24 09:00 Next week']);
});

it('Donna can create a goal', async () => {
    const result = await PatchService.applyPatch('u1', {
        ops: [{ op: 'create_goal', payload: { title: 'Read more', pillar: 'Mind', minutes_per_day: 20, days_per_week: 5 } }],
    } as any, supabase, 'coach');
    expect(result).toMatchObject({ success: true, errors: [] });
    expect(supabase.tables.goals).toMatchObject([{ title: 'Read more', category: 'mind', pillar: 'mind', status: 'active' }]);
});
