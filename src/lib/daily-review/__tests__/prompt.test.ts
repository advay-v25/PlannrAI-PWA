import { cameFromInside } from '../not-now';
import type { DayReview } from '../day';
import { promptLine } from '../text';

const line = (done: number, total: number, movable: number, losses = Math.max(total - done, movable), counted = movable) => promptLine({
    weekday: 'Wednesday', done, total, reschedule: Array(movable).fill({}), rescheduleCounted: counted, losses: Array(losses).fill({}),
} as unknown as DayReview);

it.each([
    [[3, 6, 3], 'Wednesday: 3 of 6 done. You can reschedule the other three.'],
    [[5, 6, 1], 'Wednesday: 5 of 6 done. You can reschedule the other one.'],
    [[3, 6, 2], 'Wednesday: 3 of 6 done. You can reschedule two blocks.'],
    [[0, 2, 2], 'Wednesday: 0 of 2 done. You can reschedule them.'],
    [[0, 1, 1], 'Wednesday: 0 of 1 done. You can reschedule it.'],
    [[6, 6, 0], 'Wednesday: everything done.'],
    [[3, 3, 1], 'Wednesday: 3 of 3 done. You can reschedule one block.'],
    [[2, 3, 0], 'Wednesday: 2 of 3 done.'],
    [[0, 0, 1], 'Wednesday: one block did not happen. You can reschedule it.'],
    [[0, 0, 12], 'Wednesday: 12 blocks did not happen. You can reschedule them.'],
])('%j says "%s"', (counts, said) => expect(line(...(counts as [number, number, number]))).toBe(said));

it('does not call another block "the other one"', () => {
    // One goal block that cannot be moved was missed, and one block without a goal that can
    expect(line(2, 3, 1, 2, 0)).toBe('Wednesday: 2 of 3 done. You can reschedule one block.');
    expect(line(0, 1, 1, 2, 0)).toBe('Wednesday: 0 of 1 done. You can reschedule one block.');
});

it.each([
    ['a reload', 'reload', 'https://x.app/app/goals', false],
    ['a new tab', 'navigate', '', false],
    ['signing in', 'navigate', 'https://x.app/login', false],
    ['a link in an email', 'navigate', 'https://mail.example/app', false],
    ['a full load inside the app', 'navigate', 'https://x.app/app/goals', true],
])('%s counts as opening the app: %s', (_, type, referrer, inside) => {
    expect(cameFromInside(type, referrer, 'https://x.app')).toBe(inside);
});
