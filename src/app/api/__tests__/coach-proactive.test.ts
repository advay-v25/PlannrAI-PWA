import { fakeSupabase } from '@/test-utils/fake-supabase';
import { reviewPlanWeek } from '@/lib/scheduling/dry-run';

jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => data,
}));
import { GET } from '../coach/proactive/route';

const block = (date: string, start_time: string, end_time: string, status: string, block_type = 'goal') =>
    ({ id: start_time, user_id: 'u1', title: start_time, date, start_time, end_time, status, block_type });
const ask = (blocks: any[], timezone = 'Asia/Kolkata') => (GET as any)({
    userId: 'u1',
    supabase: fakeSupabase({ profiles: [{ id: 'u1', timezone, created_at: '2026-01-01T00:00:00Z' }], schedule_blocks: blocks }),
});

beforeEach(() => { jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }); });
afterEach(() => { jest.useRealTimers(); });

describe('D3: proactive nudge', () => {
    it("uses the user's own day", async () => {
        jest.setSystemTime(new Date('2026-09-01T20:00:00Z')); // 01:30 on 2 Sep in Kolkata
        const { suggestion } = await ask([block('2026-09-01', '09:00', '10:00', 'planned'),
            block('2026-09-01', '11:00', '12:00', 'planned'), block('2026-09-01', '13:00', '14:00', 'planned')]);
        expect(suggestion).toBeUndefined();
    });

    it('counts a block as missed once it ends, not when the hour turns', async () => {
        jest.setSystemTime(new Date('2026-09-02T09:15:00Z')); // 14:45
        const blocks = [block('2026-09-02', '09:00', '10:00', 'planned'), block('2026-09-02', '11:00', '12:00', 'planned')];
        expect((await ask([...blocks, block('2026-09-02', '14:00', '14:30', 'planned')])).suggestion.id).toBe('missed-blocks');
        expect((await ask([...blocks, block('2026-09-02', '14:00', '15:00', 'planned')])).has_suggestion).toBe(false);
    });

    it("recognises a finished day, whatever its meals say", async () => {
        jest.setSystemTime(new Date('2026-09-02T09:15:00Z'));
        const { suggestion } = await ask([block('2026-09-02', '09:00', '10:00', 'done'), block('2026-09-02', '13:00', '13:30', 'planned', 'meal')]);
        expect(suggestion.id).toBe('all-done');
    });
});

it('D4: an open review dry-runs the week it is about to plan', () => {
    expect(reviewPlanWeek('2026-08-31')).toBe('2026-08-31'); // Monday, window open
    expect(reviewPlanWeek('2026-09-02')).toBe('2026-09-07');
    expect(reviewPlanWeek('2026-09-06')).toBe('2026-09-07');
});
