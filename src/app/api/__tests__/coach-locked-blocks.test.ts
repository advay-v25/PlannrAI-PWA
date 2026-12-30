/** Prompt 102, section 2: nothing locked moves unless they name it. */
import { fakeSupabase } from '@/test-utils/fake-supabase';
import { coachAnswer, type Says } from '@/test-utils/coach-ai';

jest.mock('@/lib/security/api-protection', () => ({
    secureApiRoute: (handler: any) => handler,
    apiSuccess: (data: any) => data,
    apiError: (error: any) => ({ error }),
}));
const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

import { applyCoachPatch } from '@/lib/coach/apply-patch';
import { PatchService } from '@/lib/services/patch-service';
import { POST as message } from '../coach/message/route';
import { POST as quick } from '../coach/quick-action/route';

const TODAY = '2026-12-24', TOMORROW = '2026-12-25'; // Thursday, 12:00
const block = (id: string, title: string, at: string, extra: any = {}) => ({
    id, user_id: 'u1', title, context: title, date: TODAY, start_time: `${at.slice(0, 5)}:00`, end_time: `${at.slice(6)}:00`, block_type: 'goal', status: 'planned',
    goal_id: null, pillar: null, checklist: null, is_locked: false, meta: null, commitment_id: null, ...extra,
});
const GUITAR = block('guitar', 'Guitar', '18:00-19:00', { is_locked: true });
const setup = (...blocks: any[]) => fakeSupabase({
    profiles: [{ id: 'u1', full_name: 'Sam Example', timezone: 'Asia/Kolkata', sleep_end: '07:00', sleep_start: '23:00', morning_routine_mins: 0, wind_down_mins: 0, bio_data: {} }],
    goals: [], coach_messages: [], coach_conversations: [], todos: [], commitments: [], patch_runs: [], schedule_versions: [], profile_preferences: [],
    schedule_blocks: structuredClone(blocks),
});
const where = (db: any) => Object.fromEntries(db.tables.schedule_blocks.map((b: any) => [b.title, `${b.date === TODAY ? '' : `${b.date} `}${b.start_time.slice(0, 5)}`]));
const user = { user: { id: 'u1' } };
const tick = () => jest.setSystemTime(Date.now() + 1000);
const send = async (db: any, line: string) => {
    const res = await (await (message as any)({ supabase: db, ...user }, { message: line })).json();
    tick();
    return res.response.dialogue_response as string;
};
const ai = (db: any, says: Says) => callAI.mockImplementation(async (request: any) => coachAnswer(request, says, db));
const move = (block_id: string, new_start: string, new_end: string, new_date = TODAY) => ({ type: 'move_block', block_id, new_date, new_start, new_end });
const BOTH = [move('gym', '18:00', '19:00'), move('walk', '09:00', '09:30', TOMORROW)];
const SAID = 'move gym to 6pm and walk to tomorrow at 9';
const two = () => [block('gym', 'Gym', '14:00-15:00'), block('walk', 'Walk', '15:00-15:30')];

beforeEach(() => {
    jest.useFakeTimers({ now: new Date(`${TODAY}T06:30:00Z`), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
    callAI.mockReset().mockResolvedValue({ success: false });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('1. nothing makes way by itself, locked or not', () => {
    const asked = { blocks: ['gym'], time: true, dates: [TODAY] };
    it.each<[string, any[], any[]]>([
        ['locked, right in the way', [GUITAR], [move('gym', '18:00', '19:00')]],
        ['not locked either', [{ ...GUITAR, is_locked: false }], [move('gym', '18:00', '19:00')]],
        ['together with something that is not a block', [GUITAR], [move('gym', '18:00', '19:00'), { type: 'create_todo', data: { title: 'Milk' } }]],
        ['a new block', [GUITAR], [{ type: 'create_block', data: { title: 'Call', date: TODAY, start_time: '18:30', end_time: '19:00' } }]],
    ])('%s', async (_, there, operations) => {
        const db = setup(block('gym', 'Gym', '14:00-15:00'), ...there);
        const before = structuredClone(db.tables);
        expect(await applyCoachPatch('u1', { operations, asked }, db)).toMatchObject({ ok: false, reason: 'rejected', broken: { rule: 'overlap', other: { id: 'guitar' } } });
        expect(db.tables).toEqual(before);
    });
    it('and a locked block nobody named never comes off for another', async () => {
        const db = setup(block('gym', 'Gym', '14:00-15:00'), GUITAR);
        expect(await applyCoachPatch('u1', { operations: [{ type: 'delete_block', block_id: 'guitar' }, move('gym', '18:00', '19:00')], asked: { ...asked, instead: 'guitar' } }, db))
            .toMatchObject({ ok: false, broken: { rule: 'fixed' } });
    });
    it('called off, it holds no time', async () => {
        const db = setup(...two(), { ...GUITAR, status: 'skipped' });
        expect(await applyCoachPatch('u1', { operations: [move('gym', '18:00', '19:00')], asked }, db)).toMatchObject({ ok: true });
    });
});

it('2. two things, one to where something locked is: does the other, and offers the nearest free time', async () => {
    const db = setup(...two(), GUITAR);
    ai(db, { ops: BOTH });
    expect(await send(db, SAID)).toBe("Moved Walk to 09:00 tomorrow. Guitar's at 18:00. 19:00 is free, want that?");
    await send(db, 'yes');
    expect(where(db)).toEqual({ Gym: '19:00', Walk: `${TOMORROW} 09:00`, Guitar: '18:00' });
});

describe('4. the locked block itself', () => {
    it('"move guitar to 7" is done at once, and it stays locked', async () => {
        const db = setup(...two(), GUITAR);
        await send(db, 'move guitar to 7pm');
        expect(where(db).Guitar).toBe('19:00');
        expect(db.tables.schedule_blocks.find((b: any) => b.id === 'guitar').is_locked).toBe(true);
    });

    it('removing it asks first', async () => {
        const db = setup(...two(), GUITAR);
        expect(await send(db, 'cancel guitar')).toBe('Guitar is locked. Should I take it off your calendar?');
        expect(where(db)).toHaveProperty('Guitar');
        await send(db, 'yes');
        expect(where(db)).not.toHaveProperty('Guitar');
        // What is not locked goes at once
        await send(db, 'cancel walk');
        expect(where(db)).not.toHaveProperty('Walk');
    });
});

describe('5. everywhere else', () => {
    it.each(['reduce_today_load', 'do_more_today'])('%s leaves it out, and asks nothing about it', async action => {
        const date = action === 'do_more_today' ? TOMORROW : TODAY;
        const db = setup({ ...GUITAR, date, goal_id: 'g1' }, block('read', 'Reading', '20:00-21:00', { date, goal_id: 'g2' }));
        db.tables.goals.push({ id: 'g1', user_id: 'u1', title: 'Guitar', pillar: 'craft', status: 'active' }, { id: 'g2', user_id: 'u1', title: 'Reading', pillar: 'mind', status: 'active' });
        const res = await (await (quick as any)({ supabase: db, ...user }, { action })).json();
        expect(JSON.stringify(res.messages.at(-1).options)).toContain('"read"');
        expect(JSON.stringify(res.messages.at(-1).options)).not.toContain('"guitar"');
    });
});

it('6. dragging by hand is as it was', async () => {
    const db = setup(...two(), GUITAR);
    const drag = (event_id: string, to_start: string, to_end: string) => PatchService.applyPatch('u1', { ops: [{ op: 'move_event', event_id, to_start, to_end, date: TODAY }] } as any, db, 'manual_move');
    expect(await drag('guitar', '20:00', '21:00')).toMatchObject({ success: true });
    expect((await drag('gym', '20:00', '21:00')).errors[0]).toMatch(/^Overlap/);
});
