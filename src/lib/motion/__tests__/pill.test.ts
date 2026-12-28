import { hasReached, isAtRest, isGoingDown, movePill, pillAt, type Pill } from '../pill';

const item = (i: number) => ({ top: i * 60, bottom: i * 60 + 54 });
const length = (p: Pill) => p.bottom.at - p.top.at;

const run = (from: Pill, to: ReturnType<typeof item>) => {
    const isDown = isGoingDown(from, to), seen: Pill[] = [];
    let pill = from, ms = 0, reached = 0;
    while (!isAtRest(pill, to) && ms < 3000) {
        pill = movePill(pill, to, isDown, 0.016);
        ms += 16;
        if (!reached && hasReached(pill, to, isDown)) reached = ms;
        seen.push(pill);
    }
    return { pill, ms, seen, reached, isDown };
};

describe('the pill of the menu', () => {
    it.each([[0, 5], [5, 0], [2, 3]])('gets long on the way from %i to %i and is short again', (a, b) => {
        const { pill, ms, seen, reached, isDown } = run(pillAt(item(a)), item(b));
        expect(isDown).toBe(b > a);
        expect(Math.max(...seen.map(length))).toBeGreaterThan(54 + Math.abs(b - a) * 12);
        expect(length(pill)).toBeCloseTo(54, 0);
        expect(ms).toBeLessThan(900);
        expect(reached).toBeLessThan(300);
        // The front edge is ahead from the start
        const first = seen[2], front = isDown ? first.bottom.speed : -first.top.speed, back = isDown ? first.top.speed : -first.bottom.speed;
        expect(front).toBeGreaterThan(back);
    });

    it('turns round on the way from where it is', () => {
        const half = run(pillAt(item(0)), item(5)).seen[8];
        expect(isGoingDown(half, item(0))).toBe(false);
        const next = movePill(half, item(0), false, 0.001);
        expect(Math.abs(next.top.at - half.top.at)).toBeLessThan(2);
        expect(run(half, item(0)).pill.top.at).toBeCloseTo(0, 0);
    });
});
