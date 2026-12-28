import {
    TRAVEL_TIME_OPTIONS,
    normalizeTravelMins,
    widenByTravel,
    blockDisplayRange,
    resolveDayTravel,
    resolvedAnchorRanges,
    occupiedRanges,
    mergeIntervals,
    travelWarning,
    mirrorTravel,
} from '../travel';
import { generateWeekPlan } from '../ai/plan-week';
import * as fs from 'fs';
import * as path from 'path';

const toMins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };

describe('travel time helpers', () => {
    it('offers None→60 in fives', () => {
        expect(TRAVEL_TIME_OPTIONS).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60]);
    });

    it('normalizes junk to a valid value', () => {
        expect(normalizeTravelMins(undefined)).toBe(0);
        expect(normalizeTravelMins(null)).toBe(0);
        expect(normalizeTravelMins(-10)).toBe(0);
        expect(normalizeTravelMins('20')).toBe(20);
        expect(normalizeTravelMins(22)).toBe(20);
        expect(normalizeTravelMins(999)).toBe(60);
    });

    it('clamps travel at midnight instead of wrapping', () => {
        expect(widenByTravel(10, 60, 30, 0)).toEqual({ start: 0, end: 60 });
        expect(widenByTravel(1400, 1430, 0, 30)).toEqual({ start: 1400, end: 1440 });
    });

    it('widens only anchor blocks', () => {
        const anchor = { block_type: 'anchor', start_time: '09:00', end_time: '15:00', meta: { travel_before: 30, travel_after: 15 } };
        const goal = { block_type: 'goal', start_time: '16:00', end_time: '17:00', meta: { travel_before: 30 } };
        expect(occupiedRanges([anchor, goal])).toEqual([{ start: 510, end: 915 }, { start: 960, end: 1020 }]);
        // Pre-feature anchors (no travel meta) behave exactly as before.
        expect(occupiedRanges([{ block_type: 'anchor', start_time: '09:00', end_time: '15:00' }])).toEqual([{ start: 540, end: 900 }]);
    });

    it('reports display geometry, clamped to the day', () => {
        const r = blockDisplayRange({ block_type: 'anchor', start_time: '00:10', end_time: '23:50', meta: { travel_before: 30, travel_after: 30 } });
        expect(r).toEqual({ start_time: '00:00', end_time: '23:59', before: 10, after: 9 });
    });

    it('warns when travel crosses midnight or wake time', () => {
        expect(travelWarning('09:00', '15:00', 30, 15, '07:00')).toBeNull();
        expect(travelWarning('07:10', '15:00', 30, 0, '07:00')).toMatch(/wake time/);
        expect(travelWarning('00:10', '01:00', 30, 0)).toMatch(/midnight/);
        expect(travelWarning('22:00', '23:50', 0, 30)).toMatch(/past midnight/);
    });
});

// Fixtures from the adjacent-anchor spec. `a(start, end, before, after)`.
const a = (start_time: string, end_time: string, travel_before = 0, travel_after = 0) =>
    ({ block_type: 'anchor', start_time, end_time, meta: { travel_before, travel_after } });

describe('resolveDayTravel — adjacent anchors', () => {
    it('merge: overlapping wants become one band owned by A', () => {
        const A = a('09:00', '10:00', 0, 15);
        const B = a('10:20', '11:00', 15, 0);
        expect(resolveDayTravel([A, B])).toEqual([{ before: 0, after: 20 }, { before: 0, after: 0 }]);
        const [ra, rb] = resolvedAnchorRanges([A, B]);
        expect([ra.end, rb.start]).toEqual([toMins('10:20'), toMins('10:20')]); // contiguous, no overlap
    });

    it('merge: order of input does not matter', () => {
        const A = a('09:00', '10:00', 0, 15);
        const B = a('10:20', '11:00', 15, 0);
        expect(resolveDayTravel([B, A])).toEqual([{ before: 0, after: 0 }, { before: 0, after: 20 }]);
    });

    it('clamp: a single travel longer than the gap is trimmed to exactly the gap', () => {
        expect(resolveDayTravel([a('09:00', '10:00', 0, 15), a('10:10', '11:00')]))
            .toEqual([{ before: 0, after: 10 }, { before: 0, after: 0 }]);
        // Only B has travel → B keeps the band.
        expect(resolveDayTravel([a('09:00', '10:00'), a('10:10', '11:00', 15, 0)]))
            .toEqual([{ before: 0, after: 0 }, { before: 10, after: 0 }]);
    });

    it('independent: far-apart anchors keep both bands and the free time between them', () => {
        const anchors = [a('09:00', '10:00', 0, 15), a('12:00', '13:00', 15, 0)];
        expect(resolveDayTravel(anchors)).toEqual([{ before: 0, after: 15 }, { before: 15, after: 0 }]);
        const zones = mergeIntervals(occupiedRanges(anchors));
        expect(zones).toEqual([{ start: 540, end: 615 }, { start: 705, end: 780 }]);
        expect(zones[1].start - zones[0].end).toBe(90); // 10:15–11:45 stays schedulable
    });

    it('touching: back-to-back anchors lose their inner travel', () => {
        expect(resolveDayTravel([a('09:00', '10:00', 20, 15), a('10:00', '11:00', 15, 20)]))
            .toEqual([{ before: 20, after: 0 }, { before: 0, after: 20 }]);
        // Overlapping / contained anchors: travel never lands on anchor time.
        expect(resolveDayTravel([a('09:00', '12:00', 0, 15), a('10:00', '11:00', 15, 15)]))
            .toEqual([{ before: 0, after: 15 }, { before: 0, after: 0 }]);
    });

    it('sliver: a <30-minute island between two bands is merged', () => {
        // A ends 10:00 (after 15), B starts 10:35 (before 15): leftover 5 min.
        expect(resolveDayTravel([a('09:00', '10:00', 0, 15), a('10:35', '11:00', 15, 0)]))
            .toEqual([{ before: 0, after: 35 }, { before: 0, after: 0 }]);
        // Leftover of exactly 30 stays schedulable.
        expect(resolveDayTravel([a('09:00', '10:00', 0, 15), a('11:00', '12:00', 15, 0)]))
            .toEqual([{ before: 0, after: 15 }, { before: 15, after: 0 }]);
    });

    it('day edges: clamps at wake, sleep start and midnight', () => {
        const edges = { wakeTime: '07:00', sleepStart: '23:00' };
        expect(resolveDayTravel([a('07:15', '08:00', 30, 0), a('22:00', '22:50', 0, 30)], edges))
            .toEqual([{ before: 15, after: 0 }, { before: 0, after: 10 }]);
        // Anchor that starts before wake gets no travel before it.
        expect(resolveDayTravel([a('06:00', '06:30', 30, 0)], edges)).toEqual([{ before: 0, after: 0 }]);
        // After-midnight sleep → midnight is the only upper bound.
        expect(resolveDayTravel([a('23:40', '23:50', 0, 30)], { sleepStart: '01:00' })).toEqual([{ before: 0, after: 10 }]);
        expect(resolveDayTravel([a('00:10', '01:00', 30, 0)])).toEqual([{ before: 10, after: 0 }]);
    });

    it('regression: a lone anchor with travel is unchanged', () => {
        expect(resolveDayTravel([a('09:00', '15:00', 30, 15)])).toEqual([{ before: 30, after: 15 }]);
    });

    it('reads commitment rows too', () => {
        const c = { start_time: '09:00:00', end_time: '10:00:00', travel_time_before: 20, travel_time_after: 10 };
        expect(resolveDayTravel([c])).toEqual([{ before: 20, after: 10 }]);
    });
});

describe('travel back mirroring', () => {
    it('mirrors until edited directly, then stays independent', () => {
        let s = { before: 0, after: 0, afterTouched: false };
        s = mirrorTravel(s, { before: 20 });
        expect(s).toMatchObject({ before: 20, after: 20 });
        s = mirrorTravel(s, { after: 10 });
        expect(s).toMatchObject({ before: 20, after: 10, afterTouched: true });
        s = mirrorTravel(s, { before: 30 });
        expect(s).toMatchObject({ before: 30, after: 10 });
    });
});

describe('plan week respects travel windows', () => {
    it('never places anything inside a merged band between two anchors', async () => {
        const ctx = JSON.parse(fs.readFileSync(path.join(__dirname, '../ai/__tests__/fixture-context.json'), 'utf8'));
        ctx.commitments = [
            ...ctx.commitments,
            { id: 'A', title: 'Class A', start_time: '11:00', end_time: '12:00', days_of_week: [1, 2, 3, 4, 5], is_active: true, travel_time_before: 0, travel_time_after: 30 },
            { id: 'B', title: 'Class B', start_time: '13:00', end_time: '14:00', days_of_week: [1, 2, 3, 4, 5], is_active: true, travel_time_before: 30, travel_time_after: 0 },
        ];
        // 30 + 30 >= 60 gap → 12:00–13:00 is one protected band.
        const zoneStart = toMins('11:00');
        const zoneEnd = toMins('14:00');
        for (const mode of ['balanced', 'momentum', 'recovery'] as const) {
            for (const v of await generateWeekPlan(ctx, '2026-08-31', mode, false)) {
                for (const b of v.blocks as any[]) {
                    const dow = new Date(b.date + 'T12:00:00').getDay();
                    if (dow === 0 || dow === 6 || b.block_type === 'anchor') continue;
                    if (toMins(b.start_time) < zoneEnd && toMins(b.end_time) > zoneStart) {
                        throw new Error(`${mode}/"${v.label}" ${b.date}: "${b.title}" ${b.start_time}-${b.end_time} inside Class A–B band`);
                    }
                }
            }
        }
    });

    const loadFixture = () =>
        JSON.parse(fs.readFileSync(path.join(__dirname, '../ai/__tests__/fixture-context.json'), 'utf8'));

    it('places nothing inside an anchor or its travel time', async () => {
        const ctx = loadFixture();
        ctx.commitments = [
            ...ctx.commitments,
            {
                id: 'travel-test', title: 'College', start_time: '10:00', end_time: '15:00',
                days_of_week: [1, 2, 3, 4, 5], is_active: true,
                travel_time_before: 30, travel_time_after: 15,
            },
        ];
        const zoneStart = toMins('09:30');
        const zoneEnd = toMins('15:15');

        for (const mode of ['balanced', 'momentum', 'recovery'] as const) {
            const variants = await generateWeekPlan(ctx, '2026-08-31', mode, false);
            for (const v of variants) {
                for (const b of v.blocks as any[]) {
                    const dow = new Date(b.date + 'T12:00:00').getDay();
                    if (dow === 0 || dow === 6 || b.block_type === 'anchor') continue;
                    const s = toMins(b.start_time);
                    const e = toMins(b.end_time);
                    if (s < zoneEnd && e > zoneStart) {
                        throw new Error(`${mode}/"${v.label}" ${b.date}: "${b.title}" ${b.start_time}-${b.end_time} lands inside College + travel (09:30-15:15)`);
                    }
                }
            }
        }
    });
});
