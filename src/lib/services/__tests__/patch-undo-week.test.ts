import { fakeSupabase } from '@/test-utils/fake-supabase';
import { PatchService } from '../patch-service';

const iso = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const block = (id: string, date: string) => ({
    id, user_id: 'u1', date, title: id, start_time: '09:00', end_time: '10:00', block_type: 'goal', status: 'planned',
});

const setup = (op: string) => fakeSupabase({
    patch_runs: [{
        id: 'run', user_id: 'u1', applied: true, schedule_version_id: 'v1',
        patch: { ops: [{ op }] }, inverse_patch: { ops: [] },
    }],
    schedule_versions: [{
        id: 'v1', user_id: 'u1', created_at: new Date().toISOString(), snapshot: [block('old gym', iso(1))],
    }],
    // The new plan: one day that had a block before, and one that was empty
    schedule_blocks: [block('new gym', iso(1)), block('new reading', iso(2)), block('far away', iso(40))],
});

beforeEach(() => { for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); });

it.each(['plan_current_week', 'plan_next_week'])('D1: undoing %s brings the old week back', async (op) => {
    const supabase = setup(op);
    expect(await PatchService.undoPatch('u1', 'run', supabase)).toMatchObject({ success: true });
    expect(supabase.tables.schedule_blocks.map((b: any) => b.title).sort()).toEqual(['far away', 'old gym']);
    expect(supabase.tables.patch_runs[0].applied).toBe(false);
});
