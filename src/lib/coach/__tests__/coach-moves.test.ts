import { getBusyWindows } from '../busy-window';
import { buildCoachContext } from '../context-builder';
import { handleMessage } from '@/test-utils/coach-alone';
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/ai/unified-client', () => ({ callAI: jest.fn().mockResolvedValue({ success: false }) }));

const TODAY = '2026-12-24'; // Thursday
const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

function block(id: string, title: string, start_time: string, end_time: string, block_type = 'goal', extra: any = {}): any {
    return { id, title, date: TODAY, start_time, end_time, block_type, status: 'planned', ...extra };
}

function context(blocks: any[], user: any = {}, current: any = {}): any {
    return {
        user: { sleep_end: '07:00', sleep_start: '23:00', ...user },
        schedule: { today: blocks.filter(b => b.date === TODAY), tomorrow: [], this_week: blocks },
        goals: [], commitments: [], todos: [], learned_preferences: [], user_state: {},
        current: { date: TODAY, calendar_date: TODAY, time: '12:47', day_of_week: 'Thursday', in_active_wake_cycle: false, ...current },
    };
}

/** What the message route does with a plain request. */
async function reply(message: string, blocks: any[], user: any = {}, current: any = {}) {
    const ctx = context(blocks, user, current);
    const supabase = fakeSupabase({
        schedule_blocks: blocks.map(b => ({ user_id: 'u1', ...b })), profiles: [{ id: 'u1', ...ctx.user }], commitments: [], coach_messages: [],
    });
    return (await handleMessage({
        supabase, userId: 'u1', conversation: { id: 'c', metadata: {} },
        today: ctx.current.date, calendarDate: ctx.current.calendar_date, coachName: 'Donna', time: ctx.current.time, context: async () => ctx,
    }, message))!;
}

beforeEach(() => { jest.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); });

describe('B6: time the user says is taken', () => {
    const message = 'I have a meeting at 2:30pm today, reschedule what I had for then';
    const gym = block('gym', 'Gym', '14:00', '15:00');
    const reading = block('reading', 'Reading', '15:00', '16:00');

    it.each([['nothing else on', [gym]], ['a block right after', [gym, reading]]])('goes nowhere between 14:30 and 15:30 with %s', async (_name, blocks) => {
        const res = await reply(message, blocks);
        const { to } = res.applied!.changes[0];
        expect(to!.date !== TODAY || mins(to!.start) >= mins('15:30') || mins(to!.end) <= mins('14:30')).toBe(true);
    });

    it.each([
        ['I have a meeting at 2:30pm', '14:30', '15:30'],
        ['I have a meeting at 2:30', '14:30', '15:30'],
        ['I have a 2 hour meeting at 2:30pm', '14:30', '16:30'],
        ['meeting at 2:30pm for 45 min', '14:30', '15:15'],
        ['meeting from 2:30pm to 4pm', '14:30', '16:00'],
        ['meeting at 2:30pm today until 4', '14:30', '16:00'],
        ['move my 2:30pm to 6pm', '14:30', '15:30'],
        ['meeting at 2:30pm, tell me in 2 hours', '14:30', '15:30'],
    ])('reads "%s"', (text, start_time, end_time) => {
        expect(getBusyWindows(text, gym, TODAY)).toEqual([{ date: TODAY, start_time, end_time }]);
    });
});

describe('B1, B8, B9: coach context', () => {
    const build = (energy_level: number) => {
        const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
        return buildCoachContext('u1', fakeSupabase({
            profiles: [{ id: 'u1', full_name: 'Aarav Aher', timezone: 'Asia/Kolkata' }],
            energy_checkins: [{ user_id: 'u1', energy_level, checked_in_at: '1' }],
            daily_logs: [{ user_id: 'u1', log_date: day, energy_level: null, mood: 'good', created_at: new Date().toISOString() }],
        }, { daily_logs: ['id', 'user_id', 'log_date', 'energy_level', 'mood', 'created_at'] }));
    };

    it('reads the name and the energy trend', async () => {
        const ctx = await build(3);
        expect(ctx.user.first_name).toBe('Aarav');
        expect(ctx.bio_rhythm_trend).toEqual([expect.objectContaining({ energy_level: 3, mood: 'good' })]);
    });

    it('treats 3 out of 5 as neutral and 2 as low', async () => {
        expect((await build(3)).user_state.is_minimal_mode).toBe(false);
        expect((await build(2)).user_state.is_minimal_mode).toBe(true);
    });
});
