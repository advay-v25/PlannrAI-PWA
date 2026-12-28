import { generateWeekPlan } from '../plan-week';
import { fitMorningRoutine, MIN_ROUTINE_MINS } from '../../travel';
import * as fs from 'fs';
import * as path from 'path';

const toMins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };

/**
 * The founders' week: wake 07:00, 45-min morning routine, breakfast 08:00,
 * "Financial Management" Tue/Fri 08:00–09:40 with travel before it.
 */
function foundersContext(fm: { start?: string; end?: string; before?: number } = {}) {
    const ctx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture-context.json'), 'utf8'));
    ctx.user.sleep_end = '07:00';
    ctx.user.sleep_start = '23:00';
    ctx.user.morning_routine_mins = 45;
    ctx.user.meal_windows = {
        breakfast: { start: '08:00', end: '08:30' },
        lunch: { start: '13:00', end: '13:45' },
        dinner: { start: '19:30', end: '20:15' },
    };
    ctx.commitments = [{
        id: 'fm', title: 'Financial Management',
        start_time: fm.start ?? '08:00', end_time: fm.end ?? '09:40',
        days_of_week: [2, 5], is_active: true,
        travel_time_before: fm.before ?? 15, travel_time_after: 0,
    }];
    return ctx;
}

async function allVariants(ctx: any) {
    const out: any[] = [];
    for (const mode of ['balanced', 'momentum', 'recovery'] as const) {
        for (const v of await generateWeekPlan(JSON.parse(JSON.stringify(ctx)), '2026-08-31', mode, true)) out.push({ mode, v });
    }
    return out;
}

const routinesOn = (blocks: any[], date: string) =>
    blocks.filter(b => b.date === date && b.title === 'Morning Routine');

// 2026-08-31 is a Monday → Tue 09-01, Fri 09-04.
const TUE = '2026-09-01', FRI = '2026-09-04';
const CLEAR_DAYS = ['2026-08-31', '2026-09-02', '2026-09-03', '2026-09-05', '2026-09-06'];

describe('fitMorningRoutine', () => {
    it('places full length, compresses, or skips — never moves', () => {
        expect(fitMorningRoutine(420, 45, [{ start: 465, end: 580 }])).toEqual({ start: 420, end: 465 }); // flush
        expect(fitMorningRoutine(420, 45, [{ start: 450, end: 580 }])).toEqual({ start: 420, end: 450 }); // compressed
        expect(fitMorningRoutine(420, 45, [{ start: 430, end: 580 }])).toBeNull();                       // 10 < floor
        expect(fitMorningRoutine(420, 45, [{ start: 400, end: 500 }])).toBeNull();                       // covers wake
        expect(fitMorningRoutine(420, 45, [{ start: 0, end: 420 }])).toEqual({ start: 420, end: 465 });  // sleep ending at wake
        expect(fitMorningRoutine(420, 10, [])).toEqual({ start: 420, end: 430 });                        // short routine, clear day
        expect(MIN_ROUTINE_MINS).toBe(15);
    });
});

describe('Morning Routine in Plan Week (founders\' week)', () => {
    it('stays at 07:00–07:45 flush against 07:45 travel on Tue/Fri, never at 10:10', async () => {
        for (const { mode, v } of await allVariants(foundersContext())) {
            for (const date of [TUE, FRI]) {
                const r = routinesOn(v.blocks, date);
                expect({ mode, label: v.label, date, r: r.map(b => `${b.start_time}-${b.end_time}`) })
                    .toEqual({ mode, label: v.label, date, r: ['07:00-07:45'] });
            }
        }
    });

    it('never places a goal or flex block in the morning routine slot', async () => {
        for (const { v } of await allVariants(foundersContext())) {
            for (const b of v.blocks) {
                if (b.block_type !== 'goal' && b.block_type !== 'flex') continue;
                const routine = routinesOn(v.blocks, b.date)[0];
                const slotEnd = routine ? toMins(routine.end_time) : toMins('07:00');
                if (toMins(b.start_time) < slotEnd && toMins(b.end_time) > toMins('07:00')) {
                    throw new Error(`${v.label} ${b.date}: "${b.title}" ${b.start_time}-${b.end_time} in the morning slot`);
                }
            }
        }
    });

    it('compresses to 07:00–07:30 when travel starts 07:30, leaving travel intact', async () => {
        for (const { v } of await allVariants(foundersContext({ before: 30 }))) {
            for (const date of [TUE, FRI]) {
                expect(routinesOn(v.blocks, date).map(b => `${b.start_time}-${b.end_time}`)).toEqual(['07:00-07:30']);
                // nothing non-anchor inside the 07:30–08:00 travel window
                for (const b of v.blocks.filter((x: any) => x.date === date && x.block_type !== 'anchor')) {
                    expect(toMins(b.start_time) < toMins('08:00') && toMins(b.end_time) > toMins('07:30')).toBe(false);
                }
            }
        }
    });

    it('skips the routine (no stub, no relocation) when the window is under the floor', async () => {
        for (const { v } of await allVariants(foundersContext({ start: '07:10', end: '09:40', before: 0 }))) {
            for (const date of [TUE, FRI]) expect(routinesOn(v.blocks, date)).toEqual([]);
            // Clear days are unaffected.
            expect(routinesOn(v.blocks, '2026-08-31').map(b => `${b.start_time}-${b.end_time}`)).toEqual(['07:00-07:45']);
        }
    });

    it('clear days keep Morning Routine 07:00–07:45 and Breakfast 08:00–08:30', async () => {
        for (const { v } of await allVariants(foundersContext())) {
            for (const date of CLEAR_DAYS) {
                const day = v.blocks.filter((b: any) => b.date === date);
                expect(day.filter((b: any) => b.title === 'Morning Routine').map((b: any) => `${b.start_time}-${b.end_time}`)).toEqual(['07:00-07:45']);
                expect(day.filter((b: any) => b.title === 'Breakfast').map((b: any) => `${b.start_time}-${b.end_time}`)).toEqual(['08:00-08:30']);
            }
        }
    });
});
