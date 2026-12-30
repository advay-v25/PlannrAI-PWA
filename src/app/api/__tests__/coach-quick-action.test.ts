import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler }));
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));

import { POST } from '../coach/quick-action/route';

const TODAY = '2026-12-24'; // Thursday
const PROFILE_COLUMNS = ['id', 'full_name', 'preferred_name', 'timezone', 'sleep_start', 'sleep_end', 'wind_down_mins', 'morning_routine_mins', 'bio_data'];

const block = (id: string, goal_id: string, start_time: string, end_time: string, date = TODAY) =>
    ({ id, user_id: 'u1', goal_id, title: id, date, start_time, end_time, block_type: 'goal', status: 'planned' });

function run(action: string, { clientTime = '12:47', goals = [] as any[], blocks = [] as any[], prefs = [] as any[] }) {
    const supabase = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', sleep_end: '10:00', sleep_start: '01:00', wind_down_mins: 30, morning_routine_mins: 45 }],
        profile_preferences: prefs,
        goals: goals.map(g => ({ user_id: 'u1', status: 'active', priority: 'medium', ...g })),
        schedule_blocks: blocks,
    }, { profiles: PROFILE_COLUMNS });
    return (POST as any)({ user: { id: 'u1' }, supabase }, { action, clientDate: TODAY, clientTime, clientTimezone: 'Asia/Kolkata' })
        .then((res: Response) => res.json());
}

it('B1: uses the real wake time and routine', async () => {
    const { ops } = await run('reduce_today_load', {
        goals: [{ id: 'gym', pillar: 'body', importance: 'medium' }],
        blocks: [block('Gym', 'gym', '18:00', '19:00')],
    });
    expect(ops).toEqual([expect.objectContaining({ new_date: '2026-12-25', new_start: '10:45', new_end: '11:45' })]);
});

it('B1: a routine edited in settings wins over the onboarding value', async () => {
    const { ops } = await run('reduce_today_load', {
        goals: [{ id: 'gym', pillar: 'body', importance: 'medium' }],
        blocks: [block('Gym', 'gym', '18:00', '19:00')],
        prefs: [{ user_id: 'u1', wake_time: '09:00', morning_routine_min: 60 }],
    });
    expect(ops[0].new_start).toBe('10:00');
});

it('B2: keeps high-importance goals on the day', async () => {
    const { ops, summary } = await run('reduce_today_load', {
        goals: [{ id: 'gym', pillar: 'body', importance: 'high' }, { id: 'read', pillar: 'mind', importance: 'low' }],
        blocks: [block('Gym', 'gym', '18:00', '19:00'), block('Reading', 'read', '20:00', '21:00')],
    });
    expect(ops.map((o: any) => o.block_id)).toEqual(['Reading']);
    expect(summary).toContain('Gym');
});

it('B7: starts on a quarter hour', async () => {
    const { ops } = await run('fix_today_schedule', {
        goals: [{ id: 'read', pillar: 'mind', importance: 'low' }],
        blocks: [block('Reading', 'read', '11:00', '12:00')],
    });
    expect(ops[0]).toMatchObject({ new_date: TODAY, new_start: '13:00' });
});

it('lists the moves in plain words, with one button for all of them', async () => {
    const { summary, messages } = await run('fix_today_schedule', {
        goals: [{ id: 'read', pillar: 'mind', importance: 'low' }],
        blocks: [block('Reading', 'read', '10:00', '11:00'), block('Essay', 'read', '11:00', '12:00')],
    });
    expect(summary).toMatch(/^You missed 2 things this morning\. I can move them:\nReading: today at 13:00\nEssay: today at \d\d:\d\d$/);
    expect(messages[0]).toMatchObject({ role: 'user', content: "I'm behind" });
    expect(messages[1].options).toEqual([expect.objectContaining({ title: 'Do it', plan: true })]);
});

it('Prompt 96: what is still going on, skipped or partly done is not something missed', async () => {
    const { ops, summary } = await run('fix_today_schedule', {
        goals: [{ id: 'read', pillar: 'mind', importance: 'low' }],
        blocks: [
            block('Now', 'read', '11:45', '13:45'), { ...block('Skipped', 'read', '10:00', '10:30'), status: 'skipped' },
            { ...block('Partly', 'read', '10:30', '11:00'), status: 'partial' }, { ...block('Off', 'read', '11:00', '11:30'), status: 'cancelled' },
        ],
    });
    expect(ops ?? []).toEqual([]);
    expect(summary).toMatch("You're not behind");
});
