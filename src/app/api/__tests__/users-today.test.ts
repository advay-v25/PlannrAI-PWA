/** "Today" is the user's date. In UTC it is still yesterday, or already tomorrow. */
import { fakeSupabase } from '@/test-utils/fake-supabase';
import { columnsByTable } from '@/test-utils/schema';

let supabase: any;
jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => ({ ok: true, data }),
    apiError: (error: any, status = 400) => ({ ok: false, error, status }),
    validateRequiredFields: () => ({ valid: true, missing: [] }),
}));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));
jest.mock('@/lib/ai/unified-client', () => ({ callAI: async () => ({ success: false }) }));

import { PUT as updateAnchor } from '../anchors/route';
import { POST as updateSettings } from '../settings/update/route';
import { PUT as updateHabit } from '../habit-stacks/route';
import { POST as todos } from '../todos/route';
import { POST as nextMove } from '../next-move/route';
import { CalendarEngine } from '@/lib/calendar/calendar-engine';
import { PatchService } from '@/lib/services/patch-service';
import { defaultWeek } from '@/lib/chain/week-stats';

const ID = '11111111-1111-4111-8111-111111111111';
const columns = columnsByTable();
const call = (handler: any, body: any) => handler({ userId: 'u1', user: { id: 'u1' }, supabase }, body);
const blocks = () => Object.fromEntries(supabase.tables.schedule_blocks.map((b: any) => [b.id, b]));

const CASES = [
    // UTC date: the 15th, 19:30
    { zone: 'Asia/Kolkata', clock: '01:00', now: '2026-09-15T19:30:00Z', yesterday: '2026-09-15', today: '2026-09-16', tomorrow: '2026-09-17' },
    // UTC date: the 17th, 01:00
    { zone: 'America/New_York', clock: '21:00', now: '2026-09-17T01:00:00Z', yesterday: '2026-09-15', today: '2026-09-16', tomorrow: '2026-09-17' },
];

describe.each(CASES)('$clock in $zone', ({ zone, clock, now, yesterday, today, tomorrow }) => {
    beforeEach(() => {
        for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
        jest.useFakeTimers({ now: new Date(now) });
        const block = (id: string, date: string, over = {}) =>
            ({ id, user_id: 'u1', date, status: 'planned', meta: {}, start_time: '23:00', end_time: '23:59', block_type: 'sleep', commitment_id: ID, ...over });
        supabase = fakeSupabase({
            profiles: [{ id: 'u1', timezone: zone, bio_data: {}, body_preferences: {} }],
            profile_preferences: [{ user_id: 'u1' }],
            commitments: [{ id: ID, user_id: 'u1', title: 'Work', start_time: '09:00', end_time: '17:00', days_of_week: [0, 1, 2, 3, 4, 5, 6], is_active: true, travel_time_before: 0, travel_time_after: 0 }],
            habit_stacks: [{ id: ID, user_id: 'u1', last_completed: yesterday, current_streak: 4, longest_streak: 4, total_completions: 4, max_grace_days: 1, grace_days_used: 0 }],
            habit_instances: [], todos: [], daily_logs: [], goals: [], patch_runs: [], schedule_versions: [],
            schedule_blocks: [block('yesterday', yesterday), block('today', today), block('tomorrow', tomorrow)],
        }, columns);
    });
    afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

    it('travel time changes from today on', async () => {
        expect((await call(updateAnchor, { id: ID, travel_time_before: 15 })).ok).toBe(true);
        const on = (date: string) => supabase.tables.schedule_blocks.filter((b: any) => b.date === date).map((b: any) => b.meta.travel_before);
        expect([on(yesterday), on(today), on(tomorrow)]).toEqual([[undefined], [15], [15]]);
    });

    it('a new bedtime changes from today on', async () => {
        expect((await call(updateSettings, { sleep_start: '22:00' })).ok).toBe(true);
        expect(blocks().yesterday.start_time).toBe('23:00');
        expect(blocks().today.start_time).toBe('22:00');
    });

    it('a habit ticked now counts for today and keeps the streak', async () => {
        await call(updateHabit, { id: ID, mark_complete: true });
        expect(supabase.tables.habit_stacks[0]).toMatchObject({ last_completed: today, current_streak: 5 });
    });

    it('a to-do due today is due today', async () => {
        const due = async (dueDate: string) =>
            (await call(todos, { action: 'create_todo', title: 'Pay rent', priority: 'high', dueDate })).data?.calendar_suggestion;
        expect(await due(today)).toBe(true);
        expect(await due(yesterday)).toBe(false);
        expect(await due(tomorrow)).toBe(false);
    });

    it('logs land on today', async () => {
        await call(nextMove, { action: 'selected' });
        expect(supabase.tables.daily_logs).toMatchObject([{ log_date: today }]);
    });

    it('inbox items and undated blocks land on today', async () => {
        expect(await CalendarEngine.addInboxItem('u1', 'Call bank', 30, supabase)).toMatchObject({ date: today });
        const added = await PatchService.applyPatch('u1', {
            ops: [{ op: 'create_todo', payload: { title: 'Buy shoes' } }, { op: 'create_event', event: { title: 'Walk', start_time: '08:00', end_time: '08:30' } }],
        } as any, supabase, 'manual');
        expect(added.errors).toEqual([]);
        expect(supabase.tables.schedule_blocks.find((b: any) => b.title === 'Walk')).toMatchObject({ date: today });
    });

    it('auto-place never picks a time that has passed', async () => {
        supabase.tables.schedule_blocks = [{ id: 'inbox', user_id: 'u1', date: today, status: 'inbox', start_time: '00:00', end_time: '00:00' }];
        const placed = await CalendarEngine.autoPlace('u1', 'inbox', 30, today, supabase);
        expect(placed.start_time >= clock).toBe(true);
    });
});

it('last week follows the user\'s Monday', () => {
    // Monday 01:00 in India, still Sunday in UTC
    jest.useFakeTimers({ now: new Date('2026-09-20T19:30:00Z') });
    expect(defaultWeek('Asia/Kolkata')).toEqual({ weekStart: '2026-09-14', weekEnd: '2026-09-20' });
    expect(defaultWeek('America/New_York')).toEqual({ weekStart: '2026-09-07', weekEnd: '2026-09-13' });
    jest.useRealTimers();
});
