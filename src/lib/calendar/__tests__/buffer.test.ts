import { numbers } from '@/test-utils/weeks';
import { firstFree, shortOf, withBuffers, type Beside } from '../buffer';

const at = (from: string, to: string, type = 'goal'): Beside => ({ start: +from.slice(0, 2) * 60 + +from.slice(3), end: +to.slice(0, 2) * 60 + +to.slice(3), type });

describe('does a place keep the buffer', () => {
    const [start, end] = [600, 660]; // 10:00-11:00
    it.each<[string, Beside, number]>([
        ['touching', at('11:00', '12:00'), 10], ['five minutes off', at('11:05', '12:00'), 5], ['ten minutes off', at('11:10', '12:00'), 0],
        ['before it', at('09:00', '09:55'), 5], ['a commitment has a quarter of an hour', at('11:10', '12:00', 'anchor'), 5],
        ['sleep', at('11:00', '12:00', 'sleep'), 0], ['the routine', at('09:00', '10:00', 'routine'), 0], ['a break', at('11:00', '11:15', 'break'), 0], ['a meal', at('11:00', '12:00', 'meal'), 10],
    ])('%s', (_, other, short) => expect(shortOf([other], start, end, 10)).toBe(short));
});

it('the first free place with room, and without any the one that keeps the most', () => {
    expect(firstFree([at('08:00', '09:00'), at('10:00', '11:00')], 45, 480, 1320, 10)).toBe(670);
    expect(firstFree([at('08:00', '09:00'), at('10:00', '11:00'), at('11:55', '22:00')], 45, 480, 1320, 10)).toBe(550);
    expect(firstFree([at('08:00', '22:00')], 45, 480, 1320, 10)).toBeNull();
});

it('1,000 days somebody else wrote: nothing is lost, shorter or on top of another, and what is too close had no room', () => {
    let moved = 0, tight = 0;
    for (let seed = 1; seed <= 1000; seed++) {
        const random = numbers(seed), pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
        const buffer = pick([5, 10, 15]), full = pick([0.3, 0.6, 0.9, 1]);
        const blocks: Array<Beside & { id: number }> = [], fixed: Beside[] = [];
        for (let t = 480; t < 1320;) {
            const minutes = Math.min(pick([30, 45, 60, 90]), 1320 - t);
            if (random() < full) {
                const type = pick(['goal', 'goal', 'goal', 'flex', 'buffer', 'meal', 'anchor']);
                if (['meal', 'anchor'].includes(type)) fixed.push({ start: t, end: t + minutes, type });
                else blocks.push({ id: blocks.length, start: t, end: t + minutes, type });
            }
            t += minutes + (random() < 0.3 ? 15 : 0);
        }
        const before = structuredClone(blocks), after = withBuffers(blocks, fixed, buffer, 480, 1320);
        expect(blocks).toEqual(before);
        expect(after.map(b => [b.id, b.end - b.start])).toEqual(before.map(b => [b.id, b.end - b.start]));
        const all = [...after, ...fixed].sort((a, b) => a.start - b.start);
        expect([seed, all.every((b, i) => b.start >= 480 && b.end <= 1320 && (i === 0 || b.start >= all[i - 1].end))]).toEqual([seed, true]);
        const whole = (list: Beside[], b: Beside) => shortOf([...list.filter(o => o !== b), ...fixed], b.start, b.end, buffer);
        for (const b of after) {
            if (b.start !== before[b.id].start) moved++;
            if (b.type === 'buffer' || whole(after, b) === 0) continue;
            tight++;
            const others = [...after.filter(o => o !== b), ...fixed], minutes = b.end - b.start;
            const room = Array.from({ length: 96 }, (_, i) => i * 15).filter(s => s >= 480 && s + minutes <= 1320
                && !others.some(o => o.start < s + minutes && o.end > s) && shortOf(others, s, s + minutes, buffer) === 0);
            expect([seed, b.id, room]).toEqual([seed, b.id, []]);
        }
    }
    expect(moved).toBeGreaterThan(500);
    expect(tight).toBeGreaterThan(500);
});
