import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('uuid', () => ({ v4: () => 'id' }));
jest.mock('@/lib/security/api-protection', () => ({
    ...jest.requireActual('@/lib/api/envelope'),
    secureApiRoute: (handler: unknown) => handler,
}));

import { POST as opened } from '../daily-review/opened/route';
import { GET } from '../daily-review/route';

type Row = Record<string, unknown>;
const [MON, TUE, WED, THU] = ['21', '22', '23', '24'].map(d => `2026-12-${d}`);
let n = 0;
const block = (date: string, status: string, x: Row = {}): Row => ({
    id: `b${++n}`, user_id: 'u1', date, status, start_time: '09:00:00', end_time: '10:00:00', block_type: 'goal',
    goal_id: 'gym', pillar: 'body', title: 'Gym', ...x,
});
const setup = (blocks: Row[], bio_data: Row = {}) => ({
    profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', onboarding_complete: true, bio_data, updated_at: 't1' }],
    goals: [{ id: 'gym', user_id: 'u1', title: 'Gym', pillar: 'body', importance: 'high' }],
    daily_logs: [], schedule_blocks: blocks,
});
const call = async (handler: unknown, tables: Record<string, Row[]>, path = '', body?: unknown) => {
    const context = {
        userId: 'u1', user: { id: 'u1' }, supabase: fakeSupabase(tables),
        request: { nextUrl: new URL(`http://x/api/daily-review${path}`) },
    };
    const res: Response = await (handler as (c: unknown, b?: unknown) => Promise<Response>)(context, body);
    return { status: res.status, ...(await res.json()) };
};

beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-24T09:00:00+05:30') });
    jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('GET /api/daily-review', () => {
    it("shows yesterday, with the streak that ended there, and nobody else's blocks", async () => {
        const { data } = await call(GET, setup([
            block(MON, 'done'), block(TUE, 'partial'), block(WED, 'done'), block(THU, 'planned'), block(WED, 'missed', { user_id: 'u2' }),
        ]));
        expect(data).toMatchObject({ yesterday: WED, oldest: '2026-11-24', review: { date: WED, done: 1, total: 1 } });
        expect(data.review.wins).toContain('3 days in a row');
    });

    it('shows an older day when asked, and yesterday instead of today', async () => {
        const tables = setup([block(TUE, 'missed')]);
        expect((await call(GET, tables, `?date=${TUE}`)).data.review.date).toBe(TUE);
        expect((await call(GET, tables, `?date=${THU}`)).data.review.date).toBe(WED);
    });

    it('does not touch the stored streak', async () => {
        const tables: Record<string, Row[]> = { ...setup([block(WED, 'done')]), chain_state: [{ user_id: 'u1', current_streak: 9 }] };
        await call(GET, tables);
        expect(tables.chain_state).toEqual([{ user_id: 'u1', current_streak: 9 }]);
    });

    it.each(['schedule_blocks', 'goals'])('is an error when %s cannot be read, not a day of zeros', async table => {
        const context = { userId: 'u1', request: { nextUrl: new URL('http://x/') }, supabase: fakeSupabase(setup([]), { [table]: ['id'] }) };
        const res = await (GET as unknown as (c: unknown) => Promise<Response>)(context);
        expect(res.status).toBe(500);
    });
});

describe('remembering that it was opened', () => {
    const open = async (date: unknown, before: Row = {}) => {
        const tables = setup([], before);
        const res = await call(opened, tables, '', { date });
        return { status: res.status, bio: tables.profiles[0].bio_data };
    };

    it("remembers yesterday's and keeps the rest of the profile's data", async () => {
        expect((await open(WED, { coach_name: 'Max', daily_review_opened: TUE })).bio).toEqual({ coach_name: 'Max', daily_review_opened: WED });
    });

    it('never remembers an older day, today, or nonsense', async () => {
        for (const date of [TUE, THU, 'x']) expect((await open(date, { daily_review_opened: MON })).bio).toEqual({ daily_review_opened: MON });
        expect((await open(5)).status).toBe(400);
    });

    it('never goes back to an earlier day, for instance after flying west', async () => {
        expect((await open(WED, { daily_review_opened: THU })).bio).toEqual({ daily_review_opened: THU });
    });
});
