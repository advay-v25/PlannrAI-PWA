import { generateWeekPlan, allocateDayShares, humanizeRejection } from '../plan-week';
import * as fs from 'fs';
import * as path from 'path';

const load = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture-context.json'), 'utf8'));

describe('gap analysis reasons', () => {
    it('every short goal carries a human-readable reason', async () => {
        for (const mode of ['balanced', 'momentum', 'recovery'] as const) {
            for (const v of await generateWeekPlan(load(), '2026-08-31', mode, true)) {
                const short = Object.keys(v.stats.unscheduled_minutes);
                for (const title of short) {
                    const reasons = v.stats.unscheduled_reasons?.[title] || [];
                    expect({ title, n: reasons.length > 0 && reasons.length <= 2 }).toEqual({ title, n: true });
                }
                // Reasons exist only for short goals.
                expect(Object.keys(v.stats.unscheduled_reasons || {}).sort()).toEqual(short.sort());
            }
        }
    });

    it('humanizes the planner rules', () => {
        expect(humanizeRejection('no window holds the full 120m (pass 1; deferring to another day)')).toBe('no free window fits 120 min unsplit');
        expect(humanizeRejection('mode day cap: no deep-work minutes left today')).toBe('daily deep-work limit for this plan style');
        expect(humanizeRejection('days_per_week cap reached (4/4)')).toBe('days-per-week target already reached');
    });
});

describe('rationing by weekly capacity', () => {
    it('is a no-op on a week with headroom', () => {
        const goals = [{ id: 'a', importance: 9, needMins: 300 }, { id: 'b', importance: 2, needMins: 200 }];
        const alloc = allocateDayShares(goals, 10_000);
        expect([...alloc.entries()]).toEqual([['a', 300], ['b', 200]]);
    });

    it('with headroom, no goal is reported as capped', async () => {
        const ctx = load();
        ctx.capacity.weekly_available_hours = 1000;
        for (const v of await generateWeekPlan(ctx, '2026-08-31', 'balanced', true)) {
            for (const reasons of Object.values(v.stats.unscheduled_reasons || {})) {
                expect(reasons.some(r => r.startsWith('capped by weekly capacity'))).toBe(false);
            }
        }
    });

    it('on an over-subscribed week, capped goals are reported with the reason', async () => {
        const ctx = load();
        ctx.capacity.weekly_available_hours = 5; // remaining need this week is ~11.5h
        const [v] = await generateWeekPlan(ctx, '2026-08-31', 'balanced', true);
        const capped = Object.entries(v.stats.unscheduled_reasons || {})
            .filter(([, r]) => r[0].startsWith('capped by weekly capacity'));
        expect(capped.length).toBeGreaterThan(0);
        for (const [title, r] of capped) {
            expect(r[0]).toMatch(/exceed available time by \d+\.\dh$/);
            expect(v.stats.unscheduled_minutes[title]).toBeGreaterThan(0);
        }
    });
});
