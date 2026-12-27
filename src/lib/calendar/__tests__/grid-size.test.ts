import { calculateLayout } from '@/lib/calendar-layout';
import { dayUnder, dropTime, endAtNext, fitOnPhone, heightOf, LAPTOP, PHONE, quarterUnder, startEdge } from '../grid-size';
import { shortDate } from '../short-date';

const block = (id: string, start_time: string, end_time: string) => ({ id, start_time, end_time });
const onPhone = (...blocks: ReturnType<typeof block>[]) => endAtNext(calculateLayout(blocks, PHONE.hour));

describe('how high a block is', () => {
    it('leaves a line between blocks that follow each other on a phone, down to 5 minutes', () => {
        const blocks = [block('a', '09:00', '09:15'), block('b', '09:15', '09:20'), block('c', '09:20', '09:50'), block('d', '09:50', '11:00')];
        const all = [...onPhone(...blocks).values()];
        for (let i = 1; i < all.length; i++) {
            expect(all[i - 1].top + heightOf(all[i - 1], PHONE)).toBeLessThan(all[i].top);
        }
    });

    it('does not shorten a block for one beside it', () => {
        const all = onPhone(block('a', '09:00', '10:00'), block('b', '09:30', '10:30'));
        expect(all.get('a')?.height).toBe(64);
    });

    it('is at least 28px with a mouse', () => {
        const a = calculateLayout([block('a', '09:00', '09:05')], LAPTOP.hour).get('a')!;
        expect(heightOf(a, LAPTOP)).toBe(30);
        expect(heightOf({ ...a, height: 10 }, LAPTOP)).toBe(28);
    });
});

describe('what fits in a block on a phone', () => {
    it.each([
        [15, { kind: 'line' }],
        [31, { kind: 'title' }],
        [47, { kind: 'full', lines: 1, hasPillar: false }],
        [63, { kind: 'full', lines: 2, hasPillar: false }],
        [95, { kind: 'full', lines: 3, hasPillar: true }],
    ])('%dpx', (height, fit) => expect(fitOnPhone(height)).toEqual(fit));

    it('is never more than its height', () => {
        for (let height = 40; height < 200; height++) {
            const fit = fitOnPhone(height);
            if (fit.kind !== 'full') throw new Error('expected both');
            expect(10 + fit.lines * 15 + 13 + (fit.hasPillar ? 18 : 0)).toBeLessThanOrEqual(height);
        }
    });
});

describe('the time under a finger', () => {
    it('is the quarter that is tapped', () => {
        expect([0, 15, 16, 33, 63, 64].map(y => quarterUnder(y, PHONE))).toEqual([0, 0, 15, 30, 45, 45]);
    });

    it('is the quarter nearest to the upper edge of a dropped block', () => {
        expect(dropTime(14, 0, PHONE)).toBe(14 * 60);
        expect(dropTime(14, 7, PHONE)).toBe(14 * 60);
        expect(dropTime(14, 9, PHONE)).toBe(14 * 60 + 15);
        expect(dropTime(15, -16, PHONE)).toBe(14 * 60 + 45);
        expect(dropTime(14, 63, PHONE)).toBe(15 * 60);
    });

    it('stays in the grid', () => {
        expect(dropTime(6, -30, PHONE)).toBe(6 * 60);
        expect(dropTime(23, 200, PHONE)).toBe(23 * 60 + 45);
    });
});

describe.each([['laptop', LAPTOP], ['phone', PHONE]])('a block dropped on a %s', (_name, size) => {
    const lengths = [30, 60, 90, 150, 240];
    const quarters = [0, 15, 30, 45];
    const px = (minutes: number) => (minutes / 60) * size.hour;

    it.each(lengths.flatMap(length => quarters.map(at => [length, at])))('of %d minutes with its top at :%d lands there, whichever hour it covers most', (length, at) => {
        for (const past of [-7, 0, 7]) {
            for (const hour of [14, 15, 16]) {
                expect(dropTime(hour, px((14 - hour) * 60 + at + past), size, length)).toBe(14 * 60 + at);
            }
        }
    });

    it('keeps its length at the end of the day', () => {
        expect(lengths.map(length => dropTime(23, px(30), size, length))).toEqual([23 * 60 + 15, 22 * 60 + 45, 22 * 60 + 15, 21 * 60 + 15, 19 * 60 + 45]);
        expect(dropTime(23, 0, size, 59)).toBe(23 * 60);
        expect(dropTime(6, px(-60), size, 240)).toBe(6 * 60);
    });
});

describe('a held block', () => {
    it('is as high as it is drawn, not as it grows under the mouse', () => {
        expect(startEdge({ top: 92.8, height: 494.4 }, { length: 240, height: 480, before: 0 })).toBeCloseTo(100);
    });
    it('starts after its travel', () => {
        expect(startEdge({ top: 100, height: 180 }, { length: 60, height: 180, before: 60 })).toBe(160);
    });
    it('is on the day under its middle, or the nearest', () => {
        const days = [0, 100, 200].map(left => ({ left, width: 100 }));
        expect([-90, 10, 60, 140, 290].map(left => dayUnder({ left, width: 90 }, days))).toEqual([0, 0, 1, 1, 2]);
    });
});

describe('the short date', () => {
    it.each([
        ['2026-12-27', 'day', '27 Dec'],
        ['2026-12-27', 'week', '21 to 27 Dec'],
        ['2026-12-28', 'week', '28 Dec to 3 Jan'],
        ['2027-01-03', 'week', '28 Dec to 3 Jan'],
    ] as const)('%s, %s', (date, view, text) => expect(shortDate(new Date(`${date}T12:00`), view)).toBe(text));
});
