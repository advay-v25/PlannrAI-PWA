/** Prompt 108: "Next Week Not Planned" only at the weekend, and only when no plan was made. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler, apiSuccess: (d: any) => d, apiError: (error: any) => ({ error }) }));

import { GET as summary } from '../home/summary/route';
import { GET as state } from '../home/state/route';
import { nowInTimezone } from '@/lib/timezone';
import { isNextWeekPlanned, isWeekend } from '@/lib/next-week';

const row = (date: string, block_type: string) => ({ id: `${block_type}-${date}`, user_id: 'u1', title: block_type, date, start_time: '10:00:00', end_time: '11:00:00', status: 'planned', block_type, goal_id: null });
const setup = (blocks: any[], timezone = 'Asia/Kolkata') => fakeSupabase({
    profiles: [{ id: 'u1', timezone, sleep_start: '23:00', sleep_end: '07:00', created_at: '2026-01-01' }], schedule_blocks: blocks, commitments: [], goals: [], user_states: [], profile_preferences: [], task_items: [],
});
const ask = async (route: any, db: any, date: string) => { const url = new URL(`http://x/api?date=${date}`); return route({ supabase: db, userId: 'u1', user: { id: 'u1' }, request: { url: String(url), nextUrl: url } }); };
/** As in src/app/app/page.tsx */
const banner = async (db: any, date: string) => isWeekend(date) && (await ask(summary, db, date)).nextWeekPlanned === false;

const FRI = '2027-01-08', SAT = '2027-01-09', SUN = '2027-01-10', MON = '2027-01-11', LATER = '2027-01-18';
const NONE: any[] = [], PLANNED = [row('2027-01-13', 'sleep'), row('2027-01-13', 'goal')], MOVED = [row(MON, 'goal')], ANCHOR = [row(MON, 'anchor')];
beforeEach(() => { for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

describe.each([['Asia/Kolkata', '+05:30'], ['America/Los_Angeles', '-08:00']])('in %s', (timezone, offset) => {
    it.each([[FRI, '23:59', false], [SAT, '00:00', true], [SUN, '23:59', true], [MON, '00:00', false]])('%s %s: %s', async (date, time, shows) => {
        jest.useFakeTimers({ now: new Date(`${date}T${time}:00${offset}`), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
        const day = nowInTimezone(timezone).date; // the page takes it from the clock of the browser
        expect(day).toBe(date);
        expect(await banner(setup(NONE, timezone), day)).toBe(shows);
        expect(await banner(setup(MOVED, timezone), day)).toBe(shows);
        expect(await banner(setup(ANCHOR, timezone), day)).toBe(shows);
        expect(await banner(setup([...PLANNED, row(LATER, 'sleep')], timezone), day)).toBe(false);
        expect((await ask(state, setup(NONE, timezone), day)).state === 'PLANNING_NEEDED').toBe(shows);
        expect((await ask(state, setup(PLANNED, timezone), day)).state).not.toBe('PLANNING_NEEDED');
    });
});
it('the nights of this week or the one after next are not next week', async () => {
    for (const date of [SAT, SUN]) expect(await isNextWeekPlanned(setup([row(SUN, 'sleep'), row(LATER, 'sleep')]) as any, 'u1', date)).toBe(false);
});
it('says nothing when it could not be read', async () => {
    const broken = { from: () => { const q: any = { then: (ok: any) => ok({ data: null, error: { message: 'timeout' } }) }; for (const m of ['select', 'eq', 'gte', 'lte', 'limit']) q[m] = () => q; return q; } };
    expect(await isNextWeekPlanned(broken as any, 'u1', SAT)).toBeNull();
    expect(await isNextWeekPlanned({ from: () => { throw new Error('gone'); } } as any, 'u1', SAT)).toBeNull();
});
