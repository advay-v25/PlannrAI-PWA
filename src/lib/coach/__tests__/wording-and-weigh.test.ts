import { weigh } from '../judge';
import { busyThen } from '../response-generator';
import { readRequest } from '../understand';
import { chatDay } from '../wording';

const TODAY = '2026-12-24'; // Thursday

it.each([
    ['2026-12-24', 'Today'],
    ['2026-12-23', 'Yesterday'],
    ['2026-12-21', 'Monday'],
    ['2026-12-18', 'Friday'],
    ['2026-12-17', 'Thu 17 Dec'],
])('names the chat of %s "%s"', (day, name) => expect(chatDay(day, TODAY)).toBe(name));

it.each([
    ['Redo my week.', false],
    ['I missed 3 things. Redo the rest of today.', false],
    ['plan my day around my goals', false],
    ["i'm behind on assignments, sort it out", true],
    ['move gym to 19:00', true],
])('"%s": asks before replanning = %s', (said, unasked) => {
    const ctx: any = { schedule: [], today: TODAY, today_schedule: [], upcoming_schedule: [], goals: [] };
    expect(weigh([{ type: 'replan_week' }], said, ctx).unasked).toBe(unasked);
});

const schedule = { today: [], tomorrow: [], this_week: [
    { id: 'g', title: 'Gym', date: TODAY, start_time: '20:00:00', end_time: '21:00:00', status: 'planned' },
    { id: 'a', title: 'Assignments', date: '2026-12-25', start_time: '16:00:00', end_time: '18:00:00', status: 'planned' },
] };

it.each([
    ["i'm exhausted, should i skip gym?", true],
    ['is it ok to skip gym?', true],
    ["i'm exhausted, skip gym", false],
])('"%s": asks before cancelling = %s', (said, unasked) => {
    expect(weigh([{ type: 'delete_block', block_id: 'g' }], said, { schedule, goals: [], commitments: [] } as any).unasked).toBe(unasked);
});

it('an opinion is never read as a request', () => {
    const clock: any = { today: TODAY, date: TODAY, time: '12:00' };
    expect(readRequest('should i move gym to 5pm?', clock)).toBeNull();
    expect(readRequest('move gym to 5pm', clock)).toMatchObject({ kind: 'move' });
});

it.each([['17:00', true], ['18:00', false], ['15:30', false]])('is the user busy tomorrow at %s: %s', (start_time, busy) => {
    const then = busyThen({ schedule } as any, { extracted_constraint: { type: 'availability_check', date: '2026-12-25', start_time } } as any);
    expect(then.includes('Assignments is on from 16:00 to 18:00')).toBe(busy);
});
