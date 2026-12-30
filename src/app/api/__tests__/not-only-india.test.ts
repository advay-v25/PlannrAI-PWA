/** Prompt 100 section 8: the week and the day are those of the user, around midnight and around Monday. */
import { fakeSupabase } from '@/test-utils/fake-supabase';
import { getUserNow } from '@/lib/timezone';

let supabase: any;
jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => ({ ok: true, data }),
    apiError: (error: any, status = 400) => ({ ok: false, error, status }),
}));
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => supabase }));
jest.mock('@/lib/ai/unified-client', () => ({ callAI: async () => ({ success: false }) }));
const planned = jest.fn();
jest.mock('@/lib/calendar/ai/plan-week', () => ({ generateWeekPlan: (...args: any[]) => { planned(...args); return []; } }));

import { POST as planWeek } from '../calendar/plan-week/route';
import { GET as summary } from '../home/summary/route';
import { POST as firstPlan } from '../onboarding/generate-initial/route';
import { buildCalendarContext } from '@/lib/calendar/context-builder';

const context = (zone: string | null, url = 'http://x/') => {
    supabase = fakeSupabase({
        profiles: [{ id: 'u1', timezone: zone, bio_data: {}, body_preferences: {} }], profile_preferences: [{ user_id: 'u1' }],
        goals: [], commitments: [], habit_stacks: [], schedule_blocks: [], todos: [], coach_learned_preferences: [], behavior_patterns: [],
        user_states: [], energy_checkins: [], daily_logs: [], coach_learnings: [],
    });
    return { userId: 'u1', user: { id: 'u1' }, supabase, request: { url, headers: new Headers() } } as any;
};
beforeEach(() => {
    planned.mockClear();
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });
const at = (now: string) => jest.useFakeTimers({ now: new Date(now), doNotFake: ['nextTick', 'setImmediate'] });

// Monday is 2026-09-14 and 2026-09-21. The last column: the Monday of the week the coming Friday is in.
describe.each<[string, string | null, string, string, string, string]>([
    ['Los Angeles, Sunday 23:30', 'America/Los_Angeles', '2026-09-21T06:30:00Z', '2026-09-20', '2026-09-14', '2026-09-21'],
    ['Los Angeles, Monday 00:30', 'America/Los_Angeles', '2026-09-21T07:30:00Z', '2026-09-21', '2026-09-21', '2026-09-21'],
    ['Auckland, Sunday 23:30', 'Pacific/Auckland', '2026-09-20T11:30:00Z', '2026-09-20', '2026-09-14', '2026-09-21'],
    ['Auckland, Monday 00:30', 'Pacific/Auckland', '2026-09-20T12:30:00Z', '2026-09-21', '2026-09-21', '2026-09-21'],
    ['India, Monday 00:30', 'Asia/Kolkata', '2026-09-20T19:00:00Z', '2026-09-21', '2026-09-21', '2026-09-21'],
    ['no time zone: India', null, '2026-09-20T19:00:00Z', '2026-09-21', '2026-09-21', '2026-09-21'],
    ['one that does not exist: India', 'Mars/Base', '2026-09-20T19:00:00Z', '2026-09-21', '2026-09-21', '2026-09-21'],
])('%s', (_, zone, now, today, monday, friday) => {
    it('plans the right week', async () => {
        at(now);
        await planWeek(context(zone), {} as any);
        expect(planned.mock.calls[0][1]).toBe(monday);
    });
    it('knows which week friday is in, and starts now when that is this one', async () => {
        at(now);
        await planWeek(context(zone), { start_date: 'friday' } as any);
        expect(planned.mock.calls[0][1]).toBe(friday);
        expect(planned.mock.calls[0][5]).toBe(friday === monday ? today : undefined);
    });
    it('plans the first week from today', async () => {
        at(now);
        await firstPlan(context(zone), {} as any).catch(() => {});
        expect([planned.mock.calls[0][1], planned.mock.calls[0][5]]).toEqual([monday, today]);
    });
    it('Home and the calendar are about today', async () => {
        at(now);
        const ctx = context(zone);
        const asked: any[] = [];
        const from = supabase.from;
        supabase.from = (table: string) => { const q = from(table); const eq = q.eq; q.eq = (c: string, v: any) => { if (c === 'date') asked.push(v); return eq(c, v); }; return q; };
        await summary(ctx, undefined as any);
        await buildCalendarContext('u1', supabase);
        expect(asked.length).toBeGreaterThan(1);
        expect([...new Set(asked)]).toEqual([today]);
        expect((await getUserNow(supabase, 'u1')).date).toBe(today);
    });
});
