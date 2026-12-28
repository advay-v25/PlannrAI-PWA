import { DRAIN_MS, fillAfter, isWithinReach } from '../hold';
import { BUBBLE, DAYS, LARGEST_TILT, MINUTES, nearestStep, shareOf, tiltAt, tiltWithin, valueAfterKey, valueAt } from '../slider';
import { frameSeconds, springOn } from '../spring';

/** Holds for some time in frames of a fixed length. */
const hold = (ms: number, frame: number, holdMs: number, from = 0) => {
    let filled = from;
    for (let t = 0; t < ms; t += frame) filled = fillAfter(filled, Math.min(frame, ms - t), true, holdMs);
    return filled;
};

describe('holding a button', () => {
    it.each([[1800], [3000]])('takes %i ms whatever the length of a frame', holdMs => {
        for (const frame of [8, 16.7, 60, 150]) {
            expect(hold(holdMs - 20, frame, holdMs)).toBeLessThan(1);
            expect(hold(holdMs, frame, holdMs)).toBe(1);
            expect(hold(holdMs / 2, frame, holdMs)).toBeCloseTo(0.5);
        }
    });

    it('counts nothing while the page hung', () => {
        expect(fillAfter(0.4, 900, true, 1800)).toBe(0.4);
        expect(fillAfter(0.4, 60_000, true, 1800)).toBe(0.4);
        expect(fillAfter(0.4, -5, true, 1800)).toBe(0.4);
    });

    it('drains in under half a second, and goes on from where it was', () => {
        expect(DRAIN_MS).toBeLessThan(500);
        expect(fillAfter(0.9, DRAIN_MS, false, 1800)).toBe(0);
        const left = fillAfter(0.9, 100, false, 1800);
        expect(left).toBeCloseTo(0.65);
        expect(hold(1800 * 0.35, 16, 1800, left)).toBeCloseTo(1);
    });

    it('lets a finger leave by 20 pixels', () => {
        const box = { left: 100, right: 300, top: 50, bottom: 96 };
        expect(isWithinReach(80, 30, box)).toBe(true);
        expect(isWithinReach(320, 116, box)).toBe(true);
        expect(isWithinReach(79, 70, box)).toBe(false);
        expect(isWithinReach(200, 117, box)).toBe(false);
    });
});

describe('the value of a slider', () => {
    it('is a real one for every position', () => {
        for (let i = -20; i <= 1020; i++) {
            const days = nearestStep(valueAt(i / 1000, DAYS), DAYS), minutes = nearestStep(valueAt(i / 1000, MINUTES), MINUTES);
            expect(Number.isInteger(days) && days >= 1 && days <= 7).toBe(true);
            expect(minutes % 5 === 0 && minutes >= 5 && minutes <= 180).toBe(true);
        }
    });

    it('is the nearest one', () => {
        expect(nearestStep(3.49, DAYS)).toBe(3);
        expect(nearestStep(3.51, DAYS)).toBe(4);
        expect(nearestStep(62.4, MINUTES)).toBe(60);
        expect(nearestStep(62.6, MINUTES)).toBe(65);
        expect([nearestStep(-4, DAYS), nearestStep(99, DAYS)]).toEqual([1, 7]);
        expect([nearestStep(0, MINUTES), nearestStep(240, MINUTES)]).toEqual([5, 180]);
        expect(nearestStep(NaN, MINUTES)).toBe(5);
        expect(shareOf(4, DAYS)).toBe(0.5);
    });

    it('goes by one step with the arrows, and stays within its ends', () => {
        expect(valueAfterKey('ArrowRight', 60, MINUTES)).toBe(65);
        expect(valueAfterKey('ArrowLeft', 60, MINUTES)).toBe(55);
        expect(valueAfterKey('ArrowUp', 37, MINUTES)).toBe(40);
        expect(valueAfterKey('ArrowDown', 37, MINUTES)).toBe(35);
        expect(valueAfterKey('ArrowUp', 7, DAYS)).toBe(7);
        expect(valueAfterKey('ArrowDown', 1, DAYS)).toBe(1);
        expect([valueAfterKey('Home', 4, DAYS), valueAfterKey('End', 4, DAYS)]).toEqual([1, 7]);
        expect(valueAfterKey('a', 4, DAYS)).toBeNull();
    });
});

describe('the tilt of the bubble', () => {
    it('leans back from where it goes, and hardly when slow', () => {
        expect(tiltAt(500)).toBeLessThan(-10);
        expect(tiltAt(-500)).toBeGreaterThan(10);
        expect(tiltAt(0)).toBe(0);
        expect(Math.abs(tiltAt(100))).toBeLessThan(2);
    });
    it('has a limit', () => {
        expect(tiltAt(100_000)).toBe(-LARGEST_TILT);
        expect(tiltAt(-100_000)).toBe(LARGEST_TILT);
    });
});

describe('the bubble near an edge', () => {
    it('never passes it, and still leans the other way', () => {
        for (let room = BUBBLE.half; room < 60; room += 3) for (const tilt of [-32, -10, 10, 32]) {
            const got = tiltWithin(tilt, room, room) * Math.PI / 180;
            expect(BUBBLE.top * Math.sin(Math.abs(got)) + BUBBLE.half * Math.cos(got)).toBeLessThanOrEqual(Math.max(room, BUBBLE.half) + 0.01);
        }
        expect(tiltWithin(32, 23, 200)).toBe(32);
        expect(tiltWithin(-32, 23, 200)).toBeGreaterThan(-3);
    });
});

describe('a spring', () => {
    it('arrives, and moves the same whatever the length of a frame', () => {
        const after = (ms: number, frame: number) => {
            let s = { at: 0, speed: 0 };
            for (let t = 0; t < ms; t += frame) s = springOn(s, 100, 420, 32, Math.min(frame, ms - t) / 1000);
            return s.at;
        };
        expect(after(700, 16)).toBeCloseTo(100, 0);
        for (const frame of [8, 33, 60]) expect(Math.abs(after(120, frame) - after(120, 16))).toBeLessThan(3);
    });
    it('does not jump after a long frame', () => {
        expect(frameSeconds(2000)).toBeLessThan(0.1);
        expect(frameSeconds(-1)).toBe(0);
    });
});
