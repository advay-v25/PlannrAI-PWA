import { blockContainsTime, resolveTargetBlock, resolveTargetDay } from '../block-resolver';
import { classifyIntent, CoachIntent } from '../intent-classifier';
import { generateCoachResponse } from '../response-generator';

jest.mock('@/lib/ai/unified-client', () => ({
    callAI: jest.fn().mockResolvedValue({ success: false }),
}));

const TODAY = '2026-09-16'; // Wednesday
const TOMORROW = '2026-09-17';
const REPORTED = 'I have a meeting at 2:30pm today, reschedule what I had for then';

function block(id: string, title: string, start: string, end: string, block_type = 'goal', extra: any = {}): any {
    return { id, title, date: TODAY, start_time: `${start}:00`, end_time: `${end}:00`, block_type, status: 'planned', ...extra };
}

// Bio blocks first, the order the week writer inserts them in.
const sleep = block('sleep', 'Sleep', '00:00', '07:00', 'sleep');
const routine = block('routine', 'Morning Routine', '07:00', '07:45', 'routine');
const lunch = block('lunch', 'Lunch', '13:00', '13:45', 'meal');
const anchor = block('anchor', 'Decision Making', '16:00', '17:30', 'anchor');
const study = block('study', 'Studying', '14:00', '15:00');
const gym = block('gym', 'Gym Session', '18:00', '19:00');
const schedule = [sleep, routine, lunch, anchor, study, gym];

const resolve = (message: string, blocks: any[] = schedule) =>
    resolveTargetBlock(message, blocks, resolveTargetDay(message, TODAY)) as any;

describe('time containment decides', () => {
    it('resolves the reported message to the block covering 2:30pm, not Sleep', () => {
        expect(resolve(REPORTED)).toMatchObject({ kind: 'resolved', via: 'time', block: { id: 'study' } });
    });

    it('does not depend on row order', () => {
        expect(resolve(REPORTED, [...schedule].reverse()).block.id).toBe('study');
    });

    it.each(['2:30pm', '2:30 pm', '14:30', '2:30'])('understands "%s"', time => {
        expect(resolve(`reschedule what I had at ${time}`)).toMatchObject({ kind: 'resolved', block: { id: 'study' } });
    });

    it('treats the end as exclusive and the start as inclusive', () => {
        const before = block('before', 'Reading', '13:30', '14:30');
        const after = block('after', 'Writing', '14:30', '15:30');
        expect(blockContainsTime(before, '14:30')).toBe(false);
        expect(resolve(REPORTED, [before, after]).block.id).toBe('after');
        expect(resolve(REPORTED, [before]).kind).toBe('ambiguous');
    });

    it('handles overnight blocks in both directions', () => {
        const overnight = block('night', 'Sleep', '23:00', '06:00', 'sleep');
        expect(blockContainsTime(overnight, '23:30')).toBe(true);
        expect(resolve('move what I had at 1am today', [overnight, study])).toMatchObject({ kind: 'immutable', block: { id: 'night' } });
        expect(blockContainsTime(overnight, '14:30')).toBe(false);
        expect(resolve(REPORTED, [overnight, study]).block.id).toBe('study');
    });

    it('does not mistake the destination time for the target', () => {
        expect(resolve('move my gym to 2:30pm').block.id).toBe('gym');
        expect(resolve('move my gym session to today at 1:15pm').block.id).toBe('gym');
        expect(resolve('move my 2:30pm block to 6pm').block.id).toBe('study');
    });

    it('moves the block the user names, not the one at a time mentioned in passing', () => {
        expect(resolve('I have a meeting at 2:30pm, reschedule my gym').block.id).toBe('gym');
        // ...but a block merely sharing a word with the excuse is not named
        const meeting = block('meeting', 'Meeting', '10:00', '11:00');
        expect(resolve(REPORTED, [...schedule, meeting]).block.id).toBe('study');
    });
});

describe('immutable blocks are never targets', () => {
    it.each([
        ['reschedule my sleep', 'sleep'],
        ['move my lunch to 3pm', 'lunch'],
        ['I missed my morning routine', 'routine'],
        ['reschedule decision making', 'anchor'],
        ['reschedule what I had at 3am today', 'sleep'],
        ['reschedule what I had at 1:15pm', 'lunch'],
    ])('refuses "%s"', (message, id) => {
        expect(resolve(message)).toMatchObject({ kind: 'immutable', block: { id } });
    });

    it('does not refuse a movable block that shares a word with a protected one', () => {
        const run = block('run', 'Run', '08:00', '08:30');
        expect(resolve('move my morning run', [...schedule, run])).toMatchObject({ kind: 'resolved', block: { id: 'run' } });
    });
});

describe('scoring needs a clear winner', () => {
    it('does not give every block on the day the same score', () => {
        const result = resolve('I did not get to the gym today, reschedule it');
        expect(result).toMatchObject({ kind: 'resolved', via: 'score', block: { id: 'gym' } });
        expect(result.scores.map((s: any) => [s.block.id, s.score])).toEqual([['gym', 5], ['study', 0]]);
    });

    it('finds a named block on another day, and prefers today when it repeats', () => {
        const later = { ...gym, id: 'gym2', date: TOMORROW };
        expect(resolve('move my gym', [study, later]).block.id).toBe('gym2');
        expect(resolve('move my gym', [later, gym, study]).block.id).toBe('gym');
    });

    it('asks when several blocks cover the time, listing only those', () => {
        const overlap = block('overlap', 'Reading', '14:15', '15:15');
        const result = resolve(REPORTED, [...schedule, overlap]);
        expect(result.kind).toBe('ambiguous');
        expect(result.candidates.map((b: any) => b.id)).toEqual(['study', 'overlap']);
    });

    it('asks when nothing in the message identifies a block', () => {
        const result = resolve('reschedule it today');
        expect(result.kind).toBe('ambiguous');
        expect(result.candidates.map((b: any) => b.id)).toEqual(['study', 'gym']);
    });

    it('asks when two blocks tie on a name', () => {
        const second = block('gym2', 'Gym Session', '20:00', '21:00');
        expect(resolve('reschedule my gym today', [...schedule, second]).candidates.map((b: any) => b.id)).toEqual(['gym', 'gym2']);
    });
});

describe('resolveTargetDay', () => {
    it.each([
        ['today', TODAY], ['yesterday', '2026-09-15'], ['tomorrow', TOMORROW],
        ['on friday', '2026-09-18'], ['on monday', '2026-09-14'],
    ])('%s', (phrase, date) => {
        expect(resolveTargetDay(`reschedule gym ${phrase}`, TODAY)).toEqual({ targetDate: date, explicitDayFound: true, searchDates: [date] });
    });

    it('searches three days either side, stopping at Sunday', () => {
        expect(resolveTargetDay('reschedule gym', '2026-09-18').searchDates).toEqual(
            ['2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18', '2026-09-19', '2026-09-20']);
    });
});

/** Without a route resolution, findMissedBlock has to reach the same answers from context. */
describe.each([['with the route resolution', true], ['through findMissedBlock alone', false]])('coach reply %s', (_name, viaRoute) => {
    const reply = async (message: string, blocks: any[] = schedule) => {
        const context: any = {
            user: { first_name: 'Test', sleep_end: '07:00', sleep_start: '23:00' },
            schedule: { today: blocks, tomorrow: [], this_week: blocks },
            goals: [], commitments: [], todos: [], learned_preferences: [],
            user_state: {},
            current: { date: TODAY, calendar_date: TODAY, time: '09:00', day_of_week: 'Wednesday', in_active_wake_cycle: false },
        };
        if (viaRoute) {
            const resolution = resolve(message, blocks);
            context.block_resolution = resolution;
            context.pre_resolved_block = resolution.kind === 'resolved' ? resolution.block : null;
        }
        const classification = await classifyIntent(message, [], {});
        expect(classification.primary_intent).toBe(CoachIntent.MOVE_BLOCK);
        return generateCoachResponse(message, [], context, undefined, null, classification);
    };

    beforeEach(() => { jest.spyOn(console, 'log').mockImplementation(() => {}); });
    afterEach(() => { jest.restoreAllMocks(); });

    it('offers three options for the block at 2:30pm, with its own duration', async () => {
        const res = await reply(REPORTED);
        expect(res.dialogue_response).toContain('reschedule Studying for 60 minutes');
        expect(res.proposed_options).toHaveLength(3);
    });

    it.each([
        ['reschedule my sleep', "That's your Sleep block (00:00–07:00) — I can't move that. Did you mean a different block?"],
        ['reschedule my lunch', "That's your Lunch block (13:00–13:45) — I can't move that. Did you mean a different block?"],
        ['reschedule what I had at 3am', "That's your Sleep block (00:00–07:00) — I can't move that. Did you mean something else at 3am?"],
        ['reschedule what I had at 4:30pm', '"Decision Making" (16:00–17:30) is a fixed commitment — I can\'t move that. Did you mean something else at 4:30pm?'],
    ])('refuses "%s" specifically', async (message, expected) => {
        const res = await reply(message);
        expect(res.dialogue_response).toBe(expected);
        expect(res.proposed_options).toBeNull();
    });

    it('asks which of the overlapping blocks was meant', async () => {
        const res = await reply(REPORTED, [...schedule, block('overlap', 'Reading', '14:15', '15:15')]);
        expect(res.dialogue_response).toBe(
            'Which block would you like to reschedule? I can see: "Studying" at 14:00, "Reading" at 14:15. ' +
            "Mention the block name or time and I'll find the best slot.");
        expect(res.proposed_options).toBeNull();
    });
});
