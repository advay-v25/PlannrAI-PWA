import { fakeSupabase } from '@/test-utils/fake-supabase';

jest.mock('@/lib/security/api-protection', () => ({ secureApiRoute: (handler: any) => handler }));
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }));

import { POST } from '../coach/quick-action/route';

const TODAY = '2026-12-24'; // Thursday
const PROFILE_COLUMNS = ['id', 'full_name', 'preferred_name', 'timezone', 'sleep_start', 'sleep_end', 'wind_down_mins', 'morning_routine_mins', 'bio_data'];

const block = (id: string, goal_id: string, start_time: string, end_time: string, date = TODAY) =>
    ({ id, user_id: 'u1', goal_id, title: id, date, start_time, end_time, block_type: 'goal', status: 'planned' });

function run(action: string, { at = '12:47', goals = [] as any[], blocks = [] as any[], prefs = [] as any[] }) {
    jest.useFakeTimers({ now: new Date(`${TODAY}T${at}:00+05:30`), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    const supabase = fakeSupabase({
        profiles: [{ id: 'u1', timezone: 'Asia/Kolkata', sleep_end: '10:00', sleep_start: '01:00', wind_down_mins: 30, morning_routine_mins: 45 }],
        profile_preferences: prefs,
        goals: goals.map(g => ({ user_id: 'u1', status: 'active', priority: 'medium', ...g })),
        schedule_blocks: blocks,
    }, { profiles: PROFILE_COLUMNS });
    return (POST as any)({ user: { id: 'u1' }, supabase }, { action, clientTimezone: 'Asia/Kolkata' })
        .then((res: Response) => res.json());
}

afterEach(() => { jest.useRealTimers(); });

it('its usual time, on the next day with room', async () => {
    const { ops } = await run('reduce_today_load', {
        goals: [{ id: 'gym', pillar: 'body', importance: 'medium' }],
        blocks: [block('Gym', 'gym', '18:00', '19:00')],
    });
    expect(ops).toEqual([expect.objectContaining({ new_date: '2026-12-25', new_start: '18:00', new_end: '19:00' })]);
});

it('B1: a routine edited in settings wins over the onboarding value', async () => {
    const { ops } = await run('reduce_today_load', {
        goals: [{ id: 'gym', pillar: 'body', importance: 'medium' }],
        blocks: [block('Gym', 'gym', '18:00', '19:00'), ...['2026-12-25', '2026-12-26', '2026-12-27'].map(d => block(`Full ${d}`, 'x', '11:00', '23:59', d))],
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
    expect(summary).toBe('You missed Reading and Essay today. I\'d move Reading to 13:00 today and Essay to 14:00 today.');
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

describe('one clear proposal, on any day', () => {
    const goals = [{ id: 'exam', pillar: 'mind', importance: 'high' }, { id: 'read', pillar: 'mind', importance: 'low' }, { id: 'art', pillar: 'craft', importance: 'medium' }, { id: 'gym', pillar: 'body', importance: 'medium' }];
    const week = ['2026-12-25', '2026-12-26', '2026-12-27'];
    const sentences = (text: string) => text.split(/(?<=[.?!])\s+/).length;
    const full = week.map(d => block(`Full ${d}`, 'exam', '10:45', '23:59', d));

    it('too much: the least important go, three at most, and what matters stays', async () => {
        const { summary, ops } = await run('reduce_today_load', { goals, blocks: [
            block('Exam', 'exam', '14:00', '15:00'), block('Reading', 'read', '15:00', '16:00'), block('Painting', 'art', '16:00', '17:00'),
            block('Novel', 'read', '17:00', '18:00'), block('Sketching', 'art', '18:00', '19:00'),
        ] });
        expect(ops.map((o: any) => o.title)).toEqual(['Novel', 'Reading', 'Sketching']);
        expect(summary).toBe("I'd move Novel to 17:00 tomorrow, Reading to 15:00 tomorrow and Sketching to 18:00 tomorrow. Exam and Painting stay. Shall I?");
    });
    it('too much, and the week is full: nothing goes by itself, she asks about the least important one', async () => {
        const { summary, ops, messages } = await run('reduce_today_load', { goals, blocks: [block('Exam', 'exam', '14:00', '15:00'), block('Reading', 'read', '15:00', '16:00'), ...full] });
        expect(summary).toBe("There's no free time left this week to move anything to. Want me to take Reading off today? It's low priority.");
        expect(ops).toEqual([expect.objectContaining({ type: 'delete_block', block_id: 'Reading' })]);
        expect(messages[1].options).toHaveLength(1);
    });
    it('too much on an empty day, or with only what matters', async () => {
        expect((await run('reduce_today_load', { goals })).summary).toBe("There's nothing left today that I can move.");
        expect((await run('reduce_today_load', { goals, blocks: [block('Exam', 'exam', '14:00', '15:00')] })).summary).toBe("Only what matters most is left today, so I'd leave it as it is.");
    });
    it('behind: what matters most first, and an honest line when there is no room', async () => {
        const blocks = [block('Reading', 'read', '11:00', '12:00'), block('Exam', 'exam', '10:45', '11:45')];
        expect((await run('fix_today_schedule', { goals, blocks: [...blocks, ...full, block('Party', 'x', '14:00', '23:59')], at: '12:47' })).summary)
            .toBe("You missed Exam and Reading today. I'd move Exam to 13:00 today. There's no room this week for Reading.");
        expect((await run('fix_today_schedule', { goals, blocks: [...blocks, ...full, block('Party', 'x', '12:30', '23:59')], at: '12:47' })).summary)
            .toBe("You missed Exam and Reading today, and there's no free time left this week. I'd let them go.");
        const many = ['10:45', '11:15', '11:45', '12:15'].map((t, i) => block(`Thing ${i}`, 'art', t, `${t.slice(0, 2)}:59`));
        const { summary, ops } = await run('fix_today_schedule', { goals, blocks: many, at: '13:10' });
        expect(ops).toHaveLength(3);
        expect(summary).toMatch(/^You missed 4 things today\. I'd start with what matters most: Thing 0 to /);
    });
    it('time left: the most important thing that fits, and never sport', async () => {
        const later = [block('Reading', 'read', '11:00', '12:00', week[0]), block('Gym', 'gym', '12:00', '13:00', week[0]), block('Exam', 'exam', '16:00', '17:00', week[1])];
        const { summary, ops } = await run('do_more_today', { goals, blocks: later });
        expect(summary).toBe("Nice. Exam's planned for Saturday, and there's room for it at 13:00 today. Want to do it then?");
        expect(ops).toEqual([expect.objectContaining({ block_id: 'Exam', new_date: TODAY, new_start: '13:00' })]);
        expect((await run('do_more_today', { goals, blocks: later, at: '23:50' })).summary).toBe("There isn't enough free time left today to bring anything forward.");
        expect((await run('do_more_today', { goals })).summary).toBe("There's nothing later this week to bring forward.");
    });
    it('no more than three short sentences, ever', async () => {
        for (const action of ['reduce_today_load', 'fix_today_schedule', 'do_more_today']) for (const at of ['09:00', '12:47', '18:00', '23:55']) for (const blocks of [[], full, [...full, block('Reading', 'read', '15:00', '16:00')]]) {
            expect(sentences((await run(action, { goals, blocks, at })).summary)).toBeLessThanOrEqual(3);
        }
    });
});
