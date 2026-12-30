import { withoutAI } from '../no-ai';

const TODAY = '2026-12-24', TOMORROW = '2026-12-25';
const block = (id: string, title: string, date: string, start: string, end: string, x = {}) =>
    ({ id, title, date, start_time: `${start}:00`, end_time: `${end}:00`, status: 'planned', block_type: 'goal', ...x });
const today = [
    block('a', 'Maths', TODAY, '09:00', '10:00', { status: 'done' }), block('b', 'Gym', TODAY, '15:00', '16:00'),
    block('c', 'Dinner', TODAY, '19:00', '19:30', { block_type: 'meal' }), block('d', 'Reading', TODAY, '20:00', '21:00'),
];
const ctx: any = {
    current: { date: TODAY, calendar_date: TODAY, time: '13:30' },
    schedule: { today, tomorrow: [], this_week: [...today, block('e', 'English essay', TOMORROW, '16:00', '17:30')] },
    todos: [{ id: '1', title: 'Buy milk' }, { id: '2', title: 'Call the dentist' }, { id: '3', title: 'Old one', is_completed: true }],
};

describe('what she knows without an AI', () => {
    it.each([
        ['what do i have left today', 'Gym at 15:00 and Reading at 20:00.'],
        ['whats left', 'Gym at 15:00 and Reading at 20:00.'],
        ['whats on friday now', 'English essay at 16:00.'],
        ['what do i have tomorrow', 'English essay at 16:00.'],
        ['whats tomorrow like', 'English essay at 16:00.'],
        ['what does tomorrow look like?', 'English essay at 16:00.'],
        ["what's on my list", 'Buy milk and Call the dentist.'],
        ["what's next", 'Gym at 15:00.'],
    ])('"%s"', (say, answer) => expect(withoutAI(say, ctx)).toBe(answer));

    it('what is fixed every week is part of the day', () => {
        const commitments = [{ id: 'c', title: 'College', start_time: '09:00', end_time: '11:30', days_of_week: [5] }];
        expect(withoutAI('whats tomorrow like', { ...ctx, commitments })).toBe('College at 09:00 and English essay at 16:00.');
    });

    it.each(['what should i do tomorrow', 'whats my best subject', 'what left you so quiet', 'im thinking about chess'])('"%s" takes an AI', say =>
        expect(withoutAI(say, ctx)).toBeNull());
});
