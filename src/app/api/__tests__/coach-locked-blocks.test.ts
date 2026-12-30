/** Prompt 102, section 2: Donna never moves something locked without a yes. */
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
import { POST as apply } from '../coach/apply/route';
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
    goals: [], coach_messages: [], coach_conversations: [], todos: [], commitments: [], patch_runs: [], schedule_versions: [],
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
const tap = async (db: any, option_id = 'opt_1') => {
    const last = db.tables.coach_messages.filter((m: any) => m.role === 'assistant' && m.options).at(-1);
    const res = await (await (apply as any)({ supabase: db, ...user }, { message_id: last.id, option_id })).json();
    tick();
    return res;
};
const ai = (db: any, says: Says) => callAI.mockImplementation(async (request: any) => coachAnswer(request, says, db));
const move = (block_id: string, new_start: string, new_end: string, new_date = TODAY) => ({ type: 'move_block', block_id, new_date, new_start, new_end });
/** Two things at once is not one free place: these are put where they were asked to go, and push. */
const BOTH = [move('gym', '18:00', '19:00'), move('walk', '09:00', '09:30', TOMORROW)];
const SAID = 'move gym to 6pm and walk to tomorrow at 9';
const two = () => [block('gym', 'Gym', '14:00-15:00'), block('walk', 'Walk', '15:00-15:30')];

beforeEach(() => {
    jest.useFakeTimers({ now: new Date(`${TODAY}T06:30:00Z`), doNotFake: ['nextTick', 'setImmediate', 'setTimeout'] });
    callAI.mockReset();
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('1. the server stops before anything is written', () => {
    const lock = (id: string, at: string) => block(id, id, at, { is_locked: true });
    it.each<[string, any[], any[], any[]]>([
        ['right in the way', [GUITAR], [move('gym', '18:00', '19:00')], [{ id: 'guitar', start: '18:00:00', to: '19:00:00' }]],
        ['only reached by another that was pushed', [block('read', 'Read', '17:00-18:00'), GUITAR], [move('gym', '17:00', '18:00')], [{ id: 'guitar', to: '19:00:00' }]],
        ['two of them', [GUITAR, lock('choir', '19:00-20:00')], [move('gym', '18:00', '19:00')], [{ id: 'guitar', to: '19:00:00' }, { id: 'choir', to: '20:00:00' }]],
        ['no room for it later', [lock('late', '22:30-23:50')], [move('gym', '22:30', '23:15')], [{ id: 'late', to: null }]],
        ['together with something that is not a block', [GUITAR], [move('gym', '18:00', '19:00'), { type: 'create_todo', data: { title: 'Milk' } }], [{ id: 'guitar', to: '19:00:00' }]],
        ['a new block', [GUITAR], [{ type: 'create_block', data: { title: 'Call', date: TODAY, start_time: '18:30', end_time: '19:00' } }], [{ id: 'guitar', to: '19:00:00' }]],
        ['marked as done in the same change', [GUITAR], [{ type: 'update_block', block_id: 'guitar', changes: { status: 'done' } }, move('gym', '18:00', '19:00')], [{ id: 'guitar' }]],
    ])('%s', async (_, there, operations, locked) => {
        const db = setup(block('gym', 'Gym', '14:00-15:00'), ...there);
        const before = structuredClone(db.tables);
        const patch = { operations };
        expect(await applyCoachPatch('u1', patch, db)).toMatchObject({ ok: false, reason: 'locked', locked });
        expect(db.tables).toEqual(before);
    });

    it('has a code of its own, and lets the rest through', async () => {
        const op = { op: 'move_event', event_id: 'gym', to_start: '18:00', to_end: '19:00', date: TODAY };
        expect(await PatchService.applyPatch('u1', { ops: [op] } as any, setup(...two(), GUITAR), 'coach')).toMatchObject({ code: 'LOCKED_IN_THE_WAY', changes: 0 });
        // Not locked, or called off: as before
        for (const extra of [{ is_locked: false }, { status: 'skipped' }]) {
            expect(await PatchService.applyPatch('u1', { ops: [op] } as any, setup(...two(), { ...GUITAR, ...extra }), 'coach')).toMatchObject({ success: true });
        }
    });
});

describe('2. one question', () => {
    const asked = async (...more: any[]) => {
        const db = setup(...two(), GUITAR, ...more);
        ai(db, { ops: BOTH });
        return { db, question: await send(db, SAID) };
    };

    it('"yes" does the whole thing, with one Undo', async () => {
        const { db, question } = await asked();
        expect(question).toBe('Guitar is locked at 18:00. Should I move it to 19:00?');
        expect(where(db)).toEqual({ Gym: '14:00', Walk: '15:00', Guitar: '18:00' });
        expect(db.tables.coach_messages.at(-1).options).toMatchObject([{ title: 'Do it' }]);
        await send(db, 'yes');
        expect(where(db)).toEqual({ Gym: '18:00', Walk: `${TOMORROW} 09:00`, Guitar: '19:00' });
        expect(db.tables.schedule_blocks.find((b: any) => b.id === 'guitar').is_locked).toBe(true);
        await send(db, 'undo that');
        expect(where(db)).toEqual({ Gym: '14:00', Walk: '15:00', Guitar: '18:00' });
    });

    it('so does the button', async () => {
        const { db } = await asked();
        expect(await tap(db)).toMatchObject({ success: true });
        expect(where(db)).toMatchObject({ Gym: '18:00', Guitar: '19:00' });
    });

    it.each(['no', 'whatever', 'hmm not sure', 'thanks'])('"%s" changes nothing', async line => {
        const { db } = await asked();
        ai(db, { kind: 'chat', say: 'OK.' });
        await send(db, line);
        expect(where(db)).toEqual({ Gym: '14:00', Walk: '15:00', Guitar: '18:00' });
    });

    it('no room for it later: she says so, and changes nothing', async () => {
        const db = setup(...two(), block('late', 'Late show', '18:00-23:30', { is_locked: true }));
        ai(db, { ops: BOTH });
        expect(await send(db, SAID)).toBe("Late show is locked at 18:00, and there's no room to move it, so I haven't changed anything.");
        expect(where(db)).toMatchObject({ Gym: '14:00', 'Late show': '18:00' });
    });

    it('one thing to a time that is taken: the nearest free place, as before', async () => {
        const db = setup(...two(), GUITAR);
        expect(await send(db, 'move gym to 6pm')).toMatch(/^Guitar's at 18:00\. Does \d\d:\d\d work\?$/);
        await send(db, 'yes');
        expect(where(db).Guitar).toBe('18:00');
        expect(where(db).Gym).not.toBe('14:00');
    });
});

it('3. the yes is only for what she named: something else that is locked by then is a new question', async () => {
    const db = setup(...two(), GUITAR, block('choir', 'Choir', '19:00-20:00'));
    ai(db, { ops: BOTH });
    // Choir is not locked, so it is mentioned as something that moves too, or not at all
    expect(await send(db, SAID)).toContain('Guitar');
    db.tables.schedule_blocks.find((b: any) => b.id === 'choir').is_locked = true;
    const before = where(db);
    expect(await send(db, 'yes')).toBe('Choir is locked at 19:00. Should I move it to 20:00?');
    expect(where(db)).toEqual(before);
    await send(db, 'yes');
    expect(where(db)).toMatchObject({ Gym: '18:00', Guitar: '19:00', Choir: '20:00' });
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

    it('and removing one while another makes way is one question', async () => {
        const db = setup(...two(), GUITAR, block('choir', 'Choir', '20:00-21:00', { is_locked: true }));
        ai(db, { ops: [{ type: 'delete_block', block_id: 'choir' }, move('gym', '18:00', '19:00')] });
        expect(await send(db, 'cancel choir and move gym to 6pm')).toBe('Choir and Guitar are locked. Should I take Choir off your calendar and move Guitar to 19:00?');
        await send(db, 'yes');
        expect(where(db)).toEqual({ Gym: '18:00', Walk: '15:00', Guitar: '19:00' });
    });
});

describe('5. everywhere else', () => {
    it('an option that can be tapped: asks when something locked is in the way by then', async () => {
        const db = setup(...two(), GUITAR);
        ai(db, { ops: [], options: [{ title: 'Six', ops: BOTH }, { title: 'Eight', ops: [move('gym', '20:00', '21:00'), BOTH[1]] }], say: 'Which one?' });
        await send(db, 'move gym and walk somewhere better');
        const [first] = db.tables.coach_messages.at(-1).options;
        expect(first.description).toBe('Moves Guitar (locked) to 19:00');
        // Its row says so, and tapping it is the yes. A block that was locked since is not in it
        db.tables.schedule_blocks.push(block('choir', 'Choir', '19:00-20:00', { is_locked: true }));
        const before = where(db);
        expect(await tap(db)).toMatchObject({ success: false, reason: 'locked', error: 'Choir is locked at 19:00. Should I move it to 20:00?', reply: { options: [{ title: 'Do it' }] } });
        expect(where(db)).toEqual(before);
        await send(db, 'yes');
        expect(where(db)).toMatchObject({ Gym: '18:00', Guitar: '19:00', Choir: '20:00' });
    });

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

it('7. several are one question, and it is asked once', async () => {
    const db = setup(...two(), GUITAR, block('choir', 'Choir', '19:00-20:00', { is_locked: true }));
    ai(db, { ops: BOTH });
    expect(await send(db, SAID)).toBe('Guitar (18:00) and Choir (19:00) are locked. Should I move them to 19:00 and 20:00?');
    expect(await send(db, 'yes')).not.toContain('?');
    expect(where(db)).toMatchObject({ Gym: '18:00', Guitar: '19:00', Choir: '20:00' });
});

it('7. something else that moves is in the same question', async () => {
    const db = setup(...two(), block('read', 'Reading', '18:00-19:00'), { ...GUITAR, start_time: '19:00:00', end_time: '20:00:00' });
    ai(db, { ops: BOTH });
    expect(await send(db, SAID)).toMatch(/That pushes Reading later\. Guitar is locked and would move to 20:00\. Should I\?$/);
    await send(db, 'yes');
    expect(where(db)).toMatchObject({ Gym: '18:00', Reading: '19:00', Guitar: '20:00' });
});
