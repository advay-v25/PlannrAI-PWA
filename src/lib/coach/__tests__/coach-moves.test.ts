import { getBusyWindows } from '../busy-window';
import { resolveTargetBlock, resolveTargetDay } from '../block-resolver';
import { buildCoachContext } from '../context-builder';
import { classifyIntent } from '../intent-classifier';
import { computeRescheduleOptions, generateCoachResponse } from '../response-generator';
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

/** What the message route does: resolve, attach, generate. */
async function reply(message: string, blocks: any[], user: any = {}, current: any = {}) {
    const ctx = context(blocks, user, current);
    const resolution: any = resolveTargetBlock(message, blocks, resolveTargetDay(message, TODAY));
    ctx.block_resolution = resolution;
    ctx.pre_resolved_block = resolution.kind === 'resolved' ? resolution.block : null;
    return generateCoachResponse(message, [], ctx, undefined, null, await classifyIntent(message, [], {}));
}
const moveOf = (option: any) => option.ledger.ops.find((o: any) => o.type === 'move_block');

beforeEach(() => { jest.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { jest.restoreAllMocks(); });

/** Fills every day but the given gaps, through Sunday. */
const restOfWeekFull = ['2026-12-25', '2026-12-26', '2026-12-27']
    .map(date => block(`full-${date}`, 'Conference', '07:00', '23:00', 'anchor', { date }));

describe('B3: bedtime after midnight', () => {
    it.each(['00:00', '01:00', '02:30'])('an empty day has free time with a %s bedtime', sleep_start => {
        const gym = block('gym', 'Gym', '08:00', '09:00', 'goal', { status: 'missed' });
        const { opt1, opt2 } = computeRescheduleOptions(gym, 60, context([gym], { sleep_start }));
        expect(opt1).toMatchObject({ date: TODAY, start: '13:00', end: '14:00' });
        expect(opt2).not.toBeNull();
    });
});

describe('B1: the day starts after the morning routine', () => {
    it('never offers a slot before 10:45 to someone who wakes at 10:00 with a 45-minute routine', () => {
        const gym = block('gym', 'Gym', '18:00', '19:00');
        const { opt2 } = computeRescheduleOptions(gym, 60, context([gym], { sleep_end: '10:00', morning_routine_mins: 45 }));
        expect(opt2!.start).toBe('10:45');
    });
});

describe('B4: options that can be applied', () => {
    it('leaves out days with no room, and recommends the first real option', async () => {
        const gym = block('gym', 'Gym', '08:00', '09:00', 'goal', { status: 'missed' });
        const today = block('today', 'Conference', '09:00', '23:00', 'anchor');
        const res = await reply('reschedule my gym', [gym, today]);
        expect(res.proposed_options!.length).toBeGreaterThan(0);
        for (const option of res.proposed_options!) expect(option.ledger.ops.length).toBeGreaterThan(0);
        expect(res.proposed_options!.map(o => !!o.recommended)).toEqual(
            res.proposed_options!.map((_, i) => i === 0));
        expect(moveOf(res.proposed_options![0]).new_date).not.toBe(TODAY);
    });

    it('says so when nothing is left', async () => {
        const gym = block('gym', 'Gym', '08:00', '09:00', 'goal', { status: 'missed' });
        const today = block('today', 'Conference', '09:00', '23:00', 'anchor');
        const res = await reply('reschedule my gym', [gym, today, ...restOfWeekFull]);
        expect(res.proposed_options).toBeNull();
        expect(res.dialogue_response).toContain("can't find a single free gap");
    });
});

describe('B5: shortened moves', () => {
    // 45 minutes free at 13:00, nothing after it today
    const gym = block('gym', 'Gym', '08:00', '10:00', 'goal', { status: 'missed' });
    const evening = block('evening', 'Dinner out', '13:45', '23:00', 'anchor');

    it('says how much shorter the block gets', async () => {
        const res = await reply('reschedule my gym', [gym, evening, ...restOfWeekFull]);
        expect(res.proposed_options).toHaveLength(1);
        expect(res.proposed_options![0].description).toBe('45 min instead of 120');
    });

    it('puts full-length options first and recommends one of them', async () => {
        const res = await reply('reschedule my gym', [gym, evening]);
        expect(res.proposed_options!.map(o => o.description)).toEqual([undefined, '45 min instead of 120']);
        expect(res.proposed_options!.map(o => o.recommended)).toEqual([true, false]);
    });

    it('never replaces a block too short to hold it, or runs past the one it replaces', () => {
        const short = block('short', 'Stretch', '18:00', '18:15');
        const dinner = block('dinner', 'Dinner', '18:15', '19:00', 'meal');
        const target = block('gym', 'Gym', '08:00', '10:00');
        expect(computeRescheduleOptions(target, 120, context([target, short, dinner])).opt3).toBeNull();

        const reading = block('reading', 'Reading', '20:00', '20:45');
        const { opt3 } = computeRescheduleOptions(target, 120, context([target, short, dinner, reading]));
        expect(opt3).toMatchObject({ start: '20:00', end: '20:45', shrunk: true });
    });
});

describe('B6: time the user says is taken', () => {
    const message = 'I have a meeting at 2:30pm today, reschedule what I had for then';
    const gym = block('gym', 'Gym', '14:00', '15:00');
    const reading = block('reading', 'Reading', '15:00', '16:00');

    it.each([
        ['nothing else on', [gym]],
        ['a block to replace right after', [gym, reading]],
    ])('offers nothing between 14:30 and 15:30 with %s', async (_name, blocks) => {
        const res = await reply(message, blocks);
        expect(res.proposed_options!.length).toBeGreaterThan(0);
        for (const move of res.proposed_options!.map(moveOf).filter(m => m.new_date === TODAY)) {
            expect(mins(move.new_start) >= mins('15:30') || mins(move.new_end) <= mins('14:30')).toBe(true);
        }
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

describe('B7: start times', () => {
    it('rounds the current time up to the next quarter hour', () => {
        const gym = block('gym', 'Gym', '08:00', '09:00', 'goal', { status: 'missed' });
        expect(computeRescheduleOptions(gym, 60, context([gym])).opt1!.start).toBe('13:00');
        expect(computeRescheduleOptions(gym, 60, context([gym], {}, { time: '13:00' })).opt1!.start).toBe('13:00');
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
