/** Prompt 108: whenever there is room, a block that finds its own place keeps the buffer from Settings. */
import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler, apiSuccess: (d: any) => d, apiError: (error: any) => ({ error }) }));
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { POST as message } from '../coach/message/route';
import { POST as apply } from '../coach/apply/route';
import { POST as quickAction } from '../coach/quick-action/route';

const FRI = '2027-01-01', SAT = '2027-01-02', SUN = '2027-01-03';
const block = (title: string, date: string, at: string, extra: any = {}) => ({
    id: title.toLowerCase(), user_id: 'u1', title, context: title, date, start_time: `${at.slice(0, 5)}:00`, end_time: `${at.slice(6)}:00`,
    block_type: 'goal', status: 'planned', goal_id: title.toLowerCase(), checklist: null, is_locked: false, ...extra,
});
const STUDYING = '11111111-1111-4111-8111-111111111111';
const wall = (title: string, date: string, at: string) => block(title, date, at, { block_type: 'flex', goal_id: null });
/** His week: Studying was missed, Saturday is full, and on Sunday PlannrAI starts at 15:15. */
const setup = (buffer = 10, sunday = [block('PlannrAI', SUN, '15:15-17:15')]) => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Sam Example', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0, wind_down_mins: 0 }],
    profile_preferences: [{ user_id: 'u1', buffer_min: buffer }],
    goals: ['Studying', 'PlannrAI'].map(title => ({ id: title.toLowerCase(), user_id: 'u1', status: 'active', title, importance: 'medium', category: 'mind' })),
    schedule_blocks: [block('Studying', FRI, '15:00-15:30', { status: 'missed' }), wall('Trip', SAT, '07:00-23:00'), ...sunday], coach_messages: [], coach_conversations: [], todos: [], commitments: [],
});
const at = (db: any, id = 'studying') => { const b = db.tables.schedule_blocks.find((x: any) => x.id === id); return `${b.date} ${b.start_time.slice(0, 5)}-${b.end_time.slice(0, 5)}`; };
const ctx = (db: any) => ({ supabase: db, user: { id: 'u1' } });
const say = async (db: any, text: string) => { const res = await (await (message as any)(ctx(db), { message: text })).json(); jest.setSystemTime(Date.now() + 5000); return res; };

beforeEach(() => {
    callAI.mockReset().mockResolvedValue({ success: false });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
    jest.useFakeTimers({ now: new Date(`${FRI}T22:50:00+05:30`), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('his example: PlannrAI starts at 15:15, and Studying ended right there', () => {
    it.each([[5, '14:30-15:00'], [10, '14:30-15:00'], [15, '14:30-15:00']])('from the button, with %i minutes', async (buffer, place) => {
        const db = setup(buffer);
        db.tables.schedule_blocks[0].id = STUDYING;
        const { messages } = await (await (quickAction as any)(ctx(db), { action: 'reschedule_missed', block_ids: [STUDYING] })).json();
        const done = await (await (apply as any)(ctx(db), { message_id: messages[1].id, option_id: messages[1].options[0].id })).json();
        expect(done.success).toBe(true);
        expect(at(db, STUDYING)).toBe(`${SUN} ${place}`);
        expect(at(db, 'plannrai')).toBe(`${SUN} 15:15-17:15`);
    });
    it.each(['I missed studying, reschedule it', 'move studying to sunday', 'reschedule studying'])('"%s"', async text => {
        const db = setup();
        await say(db, text);
        expect(at(db)).toBe(`${SUN} 14:30-15:00`);
    });
});

it('moved again and again it keeps doing so', async () => {
    const db = setup();
    await say(db, 'reschedule studying');
    for (let i = 0; i < 4; i++) {
        await say(db, 'another time');
        const [from, to] = at(db).slice(11).split('-');
        expect([from, from >= '17:30' || to <= '15:00']).toEqual([from, true]);
    }
});

it('a time they name is that time, and "right after" is right after', async () => {
    const db = setup();
    await say(db, 'move studying to 14:45 on sunday');
    expect(at(db)).toBe(`${SUN} 14:45-15:15`);
    await say(db, 'move studying right after plannrai');
    expect(at(db)).toBe(`${SUN} 17:15-17:45`);
    const other = setup();
    await say(other, 'move studying to sunday after plannrai');
    expect(at(other)).toBe(`${SUN} 17:30-18:00`);
});

it('with no such place left it takes the one that keeps the most, and still asks nothing', async () => {
    const db = setup(15, [wall('Morning', SUN, '07:00-14:20'), block('PlannrAI', SUN, '15:15-17:15'), wall('Evening', SUN, '17:45-23:00')]);
    const res = await say(db, 'reschedule studying');
    expect(at(db)).toBe(`${SUN} 14:30-15:00`);
    expect(res.undo_token).toBeTruthy();
});
