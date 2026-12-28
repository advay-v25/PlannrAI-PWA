import { reviewDay, type DayBlock, type ReviewGoal } from '../day';

const WED = '2026-12-23', THU = '2026-12-24';
const goals: ReviewGoal[] = [
    { id: 'gym', title: 'Gym', pillar: 'body', importance: 'high' },
    { id: 'read', title: 'Reading', pillar: 'mind', importance: 'medium' },
    { id: 'code', title: 'Coding', pillar: 'craft', importance: 'low' },
];
let n = 0;
const block = (x: Partial<DayBlock> = {}): DayBlock => ({
    id: `b${++n}`, date: WED, start_time: '09:00:00', end_time: '10:00:00', status: 'missed', block_type: 'goal',
    goal_id: null, pillar: null, title: 'Call the bank', ...x,
});
const of = (id: string, x: Partial<DayBlock> = {}) => {
    const goal = goals.find(g => g.id === id)!;
    return block({ goal_id: id, pillar: goal.pillar, title: goal.title, ...x });
};
const review = (blocks: DayBlock[], streak = 0) => reviewDay(WED, blocks, goals, THU, streak);

describe('the list to reschedule', () => {
    it.each([
        ['missed', true], ['planned', true], ['in_progress', true], [null, true],
        ['done', false], ['partial', false], ['skipped', false], ['cancelled', false],
    ])('a block that is %s: %s', (status, listed) => {
        expect(review([of('gym', { status })]).reschedule).toHaveLength(listed ? 1 : 0);
    });

    it.each(['sleep', 'meal', 'routine', 'anchor', 'wind_down'])('never has a %s block', block_type => {
        const day = review([block({ block_type })]);
        expect(day.reschedule).toEqual([]);
        expect(day.losses).toEqual([]);
    });

    it('never has a commitment', () => {
        expect(review([block({ commitment_id: 'c1' })]).reschedule).toEqual([]);
    });

    it('goes from high to low, then without a goal, and the earliest first', () => {
        const day = review([
            block({ start_time: '06:00:00', end_time: '06:30:00' }), of('code', { start_time: '07:00:00', end_time: '08:00:00' }),
            of('read'), of('gym', { start_time: '18:00:00', end_time: '19:00:00' }), of('gym', { start_time: '12:00:00', end_time: '13:00:00' }),
        ]);
        expect(day.reschedule.map(r => [r.title, r.importance, r.start])).toEqual([
            ['Gym', 'high', '12:00'], ['Gym', 'high', '18:00'], ['Reading', 'medium', '09:00'], ['Coding', 'low', '07:00'], ['Call the bank', null, '06:00'],
        ]);
    });
});

describe('figures, wins and losses', () => {
    it('counts goal blocks only, and time done and missed', () => {
        const day = review([
            of('gym', { status: 'done' }), of('read', { status: 'partial', end_time: '09:30:00' }), of('code', { end_time: '10:30:00' }),
            of('code', { status: 'skipped' }), block(), block({ block_type: 'meal', status: 'done' }),
        ]);
        expect([day.done, day.total, day.doneMinutes, day.missedMinutes]).toEqual([2, 3, 90, 90]);
        expect(day.losses).toEqual([
            { title: 'Coding', minutes: 90, importance: 'low', pillar: 'craft' }, { title: 'Call the bank', minutes: 60, importance: null, pillar: null },
        ]);
    });

    it('puts two blocks of one goal on one line, and two goals with one title on two', () => {
        const twice = [of('read', { status: 'done' }), of('read', { status: 'done', start_time: '20:00:00', end_time: '20:30:00' })];
        expect(review([...twice, of('gym')]).wins).toEqual(['Reading, 1h 30m']);
        const two = reviewDay(WED, [of('read'), of('read', { goal_id: 'read2' })], [...goals, { id: 'read2', title: 'Reading', importance: 'low' }], THU);
        expect(two.losses).toEqual([
            { title: 'Reading', minutes: 60, importance: 'medium', pillar: 'mind' }, { title: 'Reading', minutes: 60, importance: 'low', pillar: null },
        ]);
    });

    it('says more only when it is true', () => {
        expect(review([of('gym', { status: 'done' }), of('read', { status: 'done' })], 4).wins)
            .toEqual(['Gym, 1h', 'Reading, 1h', 'Everything done.', 'Every high-priority block done.', '4 days in a row']);
        expect(review([of('gym', { status: 'done' }), of('read')], 1).wins).toEqual(['Gym, 1h', 'Every high-priority block done.']);
        expect(review([of('read', { status: 'done' }), of('code')]).wins).toEqual(['Reading, 1h']);
        expect(review([of('gym')]).wins).toEqual([]);
    });

    it('has at most five wins and leaves out the least important goals', () => {
        const many: ReviewGoal[] = [1, 2, 3, 4, 5, 6].map(i => ({ id: `g${i}`, title: `Goal ${i}`, importance: i === 6 ? 'medium' : 'low' }));
        const day = reviewDay(WED, many.map(g => block({ goal_id: g.id, pillar: 'mind', status: 'done' })), many, THU);
        expect(day.wins).toEqual(['Goal 6, 1h', 'Goal 1, 1h', 'Goal 2, 1h', 'Goal 3, 1h', 'Everything done.']);
    });

    it('counts a block past midnight in full', () => {
        expect(review([of('code', { start_time: '23:30:00', end_time: '01:00:00' })]).missedMinutes).toBe(90);
    });

    it('still knows a block whose goal was deleted', () => {
        const day = reviewDay(WED, [of('gym')], [], THU);
        expect([day.total, day.losses[0].title, day.reschedule[0].importance]).toEqual([1, 'Gym', null]);
    });
});

describe('the priority and pillar of what was missed', () => {
    it('is on the losses and on the list to reschedule, and null without a goal', () => {
        const day = review([of('gym'), of('read', { start_time: '11:00:00', end_time: '12:00:00' }), of('code'), block()]);
        const expected = [['high', 'body'], ['medium', 'mind'], ['low', 'craft'], [null, null]];
        expect(day.losses.map(l => [l.importance, l.pillar])).toEqual(expected);
        expect(day.reschedule.map(r => [r.importance, r.pillar])).toEqual(expected);
    });

    it('reads a goal from the New Goal window, which has a category but no pillar yet', () => {
        const fresh: ReviewGoal[] = [{ id: 'new', title: 'Guitar', category: 'craft' }, { id: 'old', title: 'Taxes', category: 'future' }, { id: 'odd', title: 'Odd' }];
        const day = reviewDay(WED, fresh.map(g => block({ goal_id: g.id, title: g.title })), fresh, THU);
        expect(day.losses.map(l => [l.title, l.importance, l.pillar])).toEqual([['Guitar', 'medium', 'craft'], ['Taxes', 'medium', 'craft'], ['Odd', 'medium', null]]);
    });
});

it('is empty without blocks, or with only the fixed parts of a day', () => {
    expect(review([])).toMatchObject({ weekday: 'Wednesday', empty: true, total: 0, wins: [], losses: [], reschedule: [] });
    expect(review([block({ block_type: 'sleep' }), block({ block_type: 'meal', status: 'done' })]).empty).toBe(true);
    expect(review([of('gym', { status: 'skipped' })]).empty).toBe(false);
    expect(review([block()]).empty).toBe(false);
});

it('does not hold what is still to come against a day', () => {
    const day = reviewDay(WED, [of('gym', { status: 'planned' }), of('read', { status: 'done' })], goals, WED);
    expect([day.done, day.total, day.losses, day.reschedule]).toEqual([1, 1, [], []]);
});
