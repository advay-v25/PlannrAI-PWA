/** Prompt 103: the core rules, over 2,000 weeks nobody made up by hand. The same ones every time. */
import { applyCoachPatch } from '../apply-patch';
import { askFor } from '@/test-utils/weeks';
import { afterOps, brokenRule, findOpen, findPlace, loadWeek, minutesIn, untilSunday, type Week } from '../core-rules';
import { isImmutableTarget } from '../block-resolver';
import { anotherTime, carryOut } from '../carry-out';
import { whatIsAt } from '../free-time';
import { hhmm, lengthOf, minutesOf } from '../wording';

const callAI = jest.fn();
jest.mock('@/lib/ai/unified-client', () => ({ callAI: (...a: any[]) => callAI(...a) }));

beforeEach(() => {
    callAI.mockReset().mockResolvedValue({ success: false });
    for (const l of ['log', 'warn', 'error'] as const) jest.spyOn(console, l).mockImplementation(() => {});
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

const placeOf = (b: any) => `${b.date} ${hhmm(b.start_time)}-${hhmm(b.end_time)}`;
const isOver = (b: any) => ['missed', 'skipped', 'cancelled'].includes(b.status);
const RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };

/** The rules, written a second time and in another way, so that a mistake in the gate itself shows. */
function broken(before: any[], after: any[], w: ReturnType<typeof askFor>, named: string[]): string[] {
    const wrong: string[] = [];
    const { goals, now, hours, commitments } = w;
    const rank = (b: any) => { const g = goals.find((x: any) => x.id === b.goal_id); return g ? RANK[g.importance] : -1; };
    const fixed = (b: any) => ['meal', 'sleep', 'wind_down', 'routine', 'anchor'].includes(b.block_type) || b.commitment_id || b.is_locked || b.status !== 'planned'
        || `${b.date} ${hhmm(b.start_time)}` <= `${now.date} ${now.time}`;
    const gone = before.filter(b => !after.some(a => a.id === b.id));
    const placed = after.filter(a => { const b = before.find(x => x.id === a.id); return !b || placeOf(a) !== placeOf(b); });
    if (gone.length > 1) wrong.push('more than one block came off');
    for (const g of gone) {
        if (fixed(g)) wrong.push(`fixed came off: ${g.title}`);
        const into = placed[0];
        if (rank(g) < 0 || rank(g) <= (rank(into) < 0 ? 3 : rank(into)) || g.goal_id === into.goal_id || g.title === into.title) wrong.push(`${g.title} is not of a lower priority than ${into.title}`);
    }
    for (const p of placed) {
        const was = before.find(b => b.id === p.id);
        if (was && !named.includes(p.id)) wrong.push(`${p.title} moved, and nobody asked for it`);
        const start = minutesOf(p.start_time), end = start + lengthOf(p.start_time, p.end_time);
        for (const o of after) if (o.id !== p.id && o.date === p.date && !isOver(o)) {
            const travel = o.block_type === 'anchor' ? o.meta?.travel_before ?? 0 : 0, back = o.block_type === 'anchor' ? o.meta?.travel_after ?? 0 : 0;
            if (minutesOf(o.start_time) - travel < end && minutesOf(o.start_time) + lengthOf(o.start_time, o.end_time) + back > start) wrong.push(`${p.title} is on top of ${o.title}`);
        }
        const weekday = new Date(`${p.date}T12:00:00Z`).getUTCDay();
        for (const c of commitments) if (c.days_of_week.includes(weekday) && !before.some(b => b.commitment_id === c.id && b.date === p.date)
            && minutesOf(c.start_time) - (c.travel_time_before ?? 0) < end && minutesOf(c.end_time) + (c.travel_time_after ?? 0) > start) wrong.push(`${p.title} is on top of ${c.title}`);
        if (`${p.date} ${hhmm(p.start_time)}` < `${now.date} ${now.time}`) wrong.push(`${p.title} went into the past`);
        if (start < hours.dayStart || end > hours.windDown) wrong.push(`${p.title} is in the night: ${placeOf(p)}`);
        if (start % 15) wrong.push('not on a quarter of an hour');
        // 23:59 is the end of the day
        const whole = (b: any) => lengthOf(b.start_time, b.end_time) + (hhmm(b.end_time) === '23:59' ? 1 : 0);
        if (was && whole(p) !== whole(was)) wrong.push(`another length: ${placeOf(was)} > ${placeOf(p)}`);
        if (was && p.date > untilSunday(was.date > now.date ? was.date : now.date).at(-1)!) wrong.push('next week, and nobody asked for that');
    }
    return wrong;
}

/** How much of the buffer is missing around a place, reckoned here once more. `commitment`: the minutes next to one of those. */
function shortOf(blocks: any[], date: string, start: number, minutes: number, buffer: number, id: string, commitment = buffer): number {
    let before = 0, after = 0;
    for (const b of blocks) {
        if (b.id === id || b.date !== date || isOver(b) || ['sleep', 'wind_down', 'routine', 'break', 'buffer'].includes(b.block_type)) continue;
        const travel = b.meta ?? {}, wanted = b.block_type === 'anchor' ? Math.max(commitment, buffer) : buffer;
        const from = minutesOf(b.start_time) - (travel.travel_before ?? 0), to = minutesOf(b.start_time) + lengthOf(b.start_time, b.end_time) + (travel.travel_after ?? 0);
        if (to <= start) before = Math.max(before, wanted - start + to);
        else if (from >= start + minutes) after = Math.max(after, wanted - from + start + minutes);
    }
    return before + after;
}

it('2,000 weeks: no rule is ever broken, and open space is taken when there is any', async () => {
    const seen = { open: 0, instead: 0, none: 0 };
    for (let seed = 1; seed <= 2000; seed++) {
        const w = askFor(seed);
        const { db, block, now, env } = w;
        const before = structuredClone(db.tables.schedule_blocks);
        const { calendar } = await loadWeek(db, 'u1', [...untilSunday(now.date), ...untilSunday(block.date)], now);
        const days = untilSunday(block.date > now.date ? block.date : now.date);
        const minutes = minutesIn(block);
        // Is there room anywhere? Looked for minute by quarter, without the finder
        const ahead = block.status === 'planned' && `${block.date} ${hhmm(block.end_time)}` > `${now.date} ${now.time}`;
        const free = days.flatMap(date => Array.from({ length: 96 }, (_, i) => i * 15).filter(start => start >= calendar.dayStart && start + minutes <= calendar.windDownStart
            && (date > now.date || start > minutesOf(now.time)) && !whatIsAt(calendar, date, start, start + minutes, [block.id])
            && !(ahead && date === block.date && start < minutesOf(block.end_time) && start + minutes > minutesOf(block.start_time))).map(start => ({ date, start })));

        const outcome = await carryOut(env, [{ kind: 'move', text: 'reschedule it', block_id: block.id }]);
        const at = (id: string) => db.tables.schedule_blocks.find((b: any) => b.id === id);
        if (free.length > 0) {
            seen.open++;
            // Done at once, in the open, on the first day with room, unless that one has other sport
            expect([seed, outcome.mode]).toEqual([seed, 'executed']);
            expect([seed, db.tables.schedule_blocks.length]).toEqual([seed, before.length]);
            // The first day where it can keep the buffer, else the first with any room
            const roomy = [15, 10].map(c => free.find(f => shortOf(calendar.blocks, f.date, f.start, minutes, 10, block.id, c) === 0)).find(Boolean);
            if (!w.isSport) expect([seed, at(block.id).date]).toEqual([seed, (roomy ?? free[0]).date]);
            expect([seed, broken(before, db.tables.schedule_blocks, w, [block.id])]).toEqual([seed, []]);
            continue;
        }
        // Nothing is done without a yes
        expect([seed, db.tables.schedule_blocks]).toEqual([seed, before]);
        const yes = outcome.options?.find(o => o.ledger.ops.length > 0);
        if (!yes) { seen.none++; expect(outcome.content).toMatch(/no room/); continue; }
        const { instead } = yes.ledger.asked;
        if (!instead) { seen.none++; expect(outcome.content).toMatch(/^(?:Your week's full|There's no other room this week)\. .* is free, want that\?$/); continue; }
        seen.instead++;
        const done = await applyCoachPatch('u1', { operations: yes.ledger.ops, asked: yes.ledger.asked }, db, now);
        expect([seed, done.ok]).toEqual([seed, true]);
        expect([seed, broken(before, db.tables.schedule_blocks, w, [block.id])]).toEqual([seed, []]);
    }
    // All three really come up
    for (const n of Object.values(seen)) expect(n).toBeGreaterThan(100);
}, 60_000);

it('300 weeks: "Another time" keeps to them too, and never comes back to a place', async () => {
    for (let seed = 5001; seed <= 5300; seed++) {
        const w = askFor(seed);
        const before = structuredClone(w.db.tables.schedule_blocks);
        let outcome = await carryOut(w.env, [{ kind: 'move', text: 'move it', block_id: w.block.id }]);
        const places: string[] = [];
        for (let i = 0; i < 4; i++) {
            if (outcome.mode === 'executed') {
                places.push(placeOf(w.db.tables.schedule_blocks.find((b: any) => b.id === w.block.id)));
                expect([seed, broken(before, w.db.tables.schedule_blocks, w, [w.block.id])]).toEqual([seed, []]);
            }
            const button = outcome.options?.find(o => o.another);
            if (!button) break;
            outcome = await anotherTime(w.env, button.another, '', outcome.applied?.undo_token ?? null);
        }
        expect([seed, new Set(places).size]).toEqual([seed, places.length]);
    }
}, 60_000);

it('1,500 weeks with 5, 10 and 15 minutes: with a place that keeps the buffer she never takes one that does not', async () => {
    const seen = { roomy: 0, noRoom: 0, missed: [] as any[] };
    for (let seed = 20001; seed <= 21500; seed++) {
        const buffer = ([5, 10, 15] as const)[seed % 3];
        const w = askFor(seed, buffer);
        const { db, now, env, block } = w;
        const past: Array<{ date: string; start: number; end: number }> = [];
        const minutes = minutesIn(block);
        /** The places there are now, by the quarter hour, and what each of them is short of. */
        const look = async (tried: typeof past) => {
            const own = db.tables.schedule_blocks.find((b: any) => b.id === block.id);
            const { calendar } = await loadWeek(db, 'u1', [...untilSunday(now.date), ...untilSunday(own.date)], now);
            const ahead = own.status === 'planned' && `${own.date} ${hhmm(own.end_time)}` > `${now.date} ${now.time}`;
            const not = [...tried, ...(ahead ? [{ date: own.date, start: minutesOf(own.start_time), end: minutesOf(own.start_time) + minutes }] : [])];
            const free = untilSunday(own.date > now.date ? own.date : now.date).flatMap(date => Array.from({ length: 96 }, (_, i) => i * 15).filter(start => start >= calendar.dayStart
                && start + minutes <= calendar.windDownStart && (date > now.date || start > minutesOf(now.time)) && !whatIsAt(calendar, date, start, start + minutes, [block.id])
                && !not.some(n => n.date === date && start < n.end && start + minutes > n.start)).map(start => ({ date, start })));
            const short = (f: { date: string; start: number }, c?: number) => shortOf(calendar.blocks, f.date, f.start, minutes, buffer, block.id, c);
            return { free, short, planner: free.some(f => short(f, 15) === 0), own: free.some(f => short(f) === 0) };
        };
        const check = (step: string, { free, short, planner, own }: Awaited<ReturnType<typeof look>>) => {
            const b = db.tables.schedule_blocks.find((x: any) => x.id === block.id);
            const place = { date: b.date, start: minutesOf(b.start_time) };
            past.push({ ...place, end: place.start + minutes });
            if (free.length === 0) return;
            if (!own) { seen.noRoom++; return; }
            seen.roomy++;
            if (short(place) > 0 || (planner && short(place, 15) > 0)) seen.missed.push([seed, step, placeOf(b)]);
        };
        // The same block three times in a row, and after each one "Another time" as well
        for (let round = 0; round < 3; round++) {
            const { date, start_time } = db.tables.schedule_blocks.find((x: any) => x.id === block.id);
            const was = { date, start: minutesOf(start_time), end: minutesOf(start_time) + minutes };
            let before = await look([]);
            let outcome = await carryOut(env, [{ kind: 'move', text: 'reschedule it', block_id: block.id }]);
            if (outcome.mode !== 'executed') break;
            check(`move ${round}`, before);
            const button = outcome.options?.find(o => o.another);
            if (!button) break;
            // Not where it was, and not where she put it before
            before = await look([was, ...past]);
            outcome = await anotherTime(env, button.another, '', outcome.applied?.undo_token ?? null);
            if (outcome.mode !== 'executed') break;
            check(`another ${round}`, before);
        }
    }
    if (process.env.SHOW) process.stdout.write(`BUFFERS ${JSON.stringify({ ...seen, missed: seen.missed.length })} ${JSON.stringify(seen.missed.slice(0, 5))}\n`);
    expect(seen.missed).toEqual([]);
    expect(seen.roomy).toBeGreaterThan(1000);
    expect(seen.noRoom).toBeGreaterThan(50);
}, 120_000);

it('600 weeks of "a bit later" and "earlier": the same, on that side of where it is', async () => {
    const seen = { roomy: 0, missed: [] as any[] };
    for (let seed = 30001; seed <= 30600; seed++) {
        const buffer = ([5, 10, 15] as const)[seed % 3];
        const { db, now, env, block } = askFor(seed, buffer);
        const minutes = minutesIn(block);
        let outcome = await carryOut(env, [{ kind: 'move', text: 'reschedule it', block_id: block.id }]);
        const tried: Array<{ date: string; start: number }> = [{ date: block.date, start: minutesOf(block.start_time) }];
        for (const how of [{ way: 'later' as const, gentle: seed % 2 === 0 }, { way: 'earlier' as const, gentle: seed % 4 < 2 }]) {
            const button = outcome.options?.find(o => o.another);
            if (outcome.mode !== 'executed' || !button) break;
            const here = structuredClone(db.tables.schedule_blocks.find((b: any) => b.id === block.id)), from = minutesOf(here.start_time);
            tried.push({ date: here.date, start: from });
            const { calendar } = await loadWeek(db, 'u1', [here.date], now);
            const short = (start: number) => shortOf(calendar.blocks, here.date, start, minutes, buffer, block.id);
            const hadRoom = Array.from({ length: 96 }, (_, i) => i * 15).some(s => (how.way === 'later' ? s > from : s < from) && s >= calendar.dayStart && s + minutes <= calendar.windDownStart
                && (here.date > now.date || s > minutesOf(now.time)) && !whatIsAt(calendar, here.date, s, s + minutes, [block.id])
                && !tried.some(t => t.date === here.date && t.start === s) && short(s) === 0);
            outcome = await anotherTime(env, button.another!, '', outcome.applied?.undo_token ?? null, how as any);
            const after = db.tables.schedule_blocks.find((b: any) => b.id === block.id);
            if (!hadRoom || placeOf(after) === placeOf(here) || after.date !== here.date) continue;
            seen.roomy++;
            if (short(minutesOf(after.start_time)) > 0) seen.missed.push([seed, how, placeOf(here), placeOf(after)]);
        }
    }
    if (process.env.SHOW) process.stdout.write(`LATER ${JSON.stringify({ ...seen, missed: seen.missed.length })} ${JSON.stringify(seen.missed.slice(0, 5))}\n`);
    expect(seen.missed).toEqual([]);
    expect(seen.roomy).toBeGreaterThan(200);
}, 60_000);

it('2,000 made-up changes: the gate lets nothing through that breaks a rule', async () => {
    let let_through = 0, refused = 0;
    for (let seed = 9001; seed <= 11000; seed++) {
        const w = askFor(seed);
        const { random, now, block } = w;
        const week = await loadWeek(w.db, 'u1', untilSunday(now.date), now);
        const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
        const start = 5 * Math.floor(random() * 288), date = pick([...untilSunday(now.date), '2027-01-05']);
        const time = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        const minutes = lengthOf(block.start_time, block.end_time);
        const ops = [{ op: 'move_event', event_id: block.id, date, to_start: time(start), to_end: time(Math.min(start + minutes, 1439)) },
            ...(random() < 0.4 ? [{ op: 'delete_event', event_id: pick(w.blocks.filter(b => b !== block).concat({ id: 'nobody' })).id }] : [])];
        const instead = ops[1]?.event_id;
        const after = afterOps(week.calendar.blocks, ops);
        const no = brokenRule(week, after, { blocks: [block.id], instead });
        if (no) { refused++; continue; }
        let_through++;
        expect([seed, broken(week.calendar.blocks, after, w, [block.id])]).toEqual([seed, []]);
    }
    expect(refused).toBeGreaterThan(500);
    expect(let_through).toBeGreaterThan(50);
}, 60_000);

describe('one by one', () => {
    const TODAY = '2026-12-24'; // Thursday
    const row = (id: string, at: string, extra: any = {}) => ({ id, title: id, date: TODAY, start_time: at.slice(0, 5), end_time: at.slice(6), block_type: 'goal', status: 'planned', goal_id: null, ...extra });
    const goals = [{ id: 'high', importance: 'high' }, { id: 'mid', importance: 'medium' }, { id: 'low', importance: 'low' }, { id: 'low2', importance: 'low' }];
    const full = (from = '08:00') => [0, 1, 2, 3].map(n => row(`wall${n}`, `${from}-22:00`, { date: `2026-12-${24 + n}`, block_type: 'anchor' }));
    const week = (blocks: any[]): Week => ({
        calendar: { blocks, dayStart: 480, dayEnd: 1380, windDownStart: 1320, wakeTime: '07:00', sleepStart: '23:00' }, goals, now: { date: TODAY, time: '12:00' },
    });
    const days = untilSunday(TODAY);
    const gym = row('Gym', '14:00-15:00', { goal_id: 'mid', status: 'missed' });

    it('its own day first, as near its usual time as it can be', () => {
        expect(findOpen(week([row('x', '13:30-16:00')]), gym, 60, { days })).toEqual({ date: TODAY, start: 750, minutes: 60 });
        expect(findOpen(week([row('x', '12:30-16:00')]), gym, 60, { days })).toEqual({ date: TODAY, start: 960, minutes: 60 });
    });
    it('a lower one today before a lower one tomorrow, the least important first', () => {
        const walls = full('08:00').map((b, i) => (i < 2 ? { ...b, end_time: '20:00' } : b));
        const today = row('Read', '20:00-22:00', { goal_id: 'low' }), tomorrow = row('Draw', '20:00-22:00', { goal_id: 'low2', date: '2026-12-25' });
        expect(findPlace(week([...walls, tomorrow, today]), gym, 60, { days })).toMatchObject({ date: TODAY, start: 1200, instead: { id: 'Read' } });
        expect(findPlace(week([...walls, tomorrow, { ...today, goal_id: 'mid' }]), gym, 60, { days })).toMatchObject({ date: '2026-12-25', instead: { id: 'Draw' } });
    });
    it('the free time next to it counts, and one that is still too short is no candidate', () => {
        const walls = full().map((b, i) => (i === 0 ? { ...b, end_time: '20:00' } : b));
        const short = row('Read', '20:30-21:00', { goal_id: 'low' });
        expect(findPlace(week([...walls, short]), gym, 60, { days })).toMatchObject({ start: 1260 });
        expect(findPlace(week([...walls, short]), gym, 90, { days })).toMatchObject({ instead: { id: 'Read' } });
        expect(findPlace(week([...walls, short, row('Class', '21:00-22:00', { block_type: 'anchor' })]), gym, 90, { days })).toBeNull();
    });
    it.each<[string, any]>([
        ['higher', { goal_id: 'high' }], ['the same', { goal_id: 'mid' }], ['without a goal', { goal_id: null }], ['a goal that is gone', { goal_id: 'nobody' }],
        ['locked', { goal_id: 'low', is_locked: true }], ['a commitment', { goal_id: 'low', commitment_id: 'c' }], ['a meal', { goal_id: 'low', block_type: 'meal' }],
        ['running', { goal_id: 'low', status: 'in_progress' }], ['of the same name', { goal_id: 'low', title: ' gym' }],
    ])('never instead of one that is: %s', (_, extra) => {
        const walls = full().map((b, i) => (i === 0 ? { ...b, end_time: '20:00' } : b));
        expect(findPlace(week([...walls, row('Other', '20:00-22:00', extra)]), gym, 60, { days })).toBeNull();
    });
    it('what is fixed stays, whatever was asked', () => {
        const meal = row('Lunch', '13:00-13:45', { block_type: 'meal' });
        expect(isImmutableTarget(meal)).toBe(true);
        expect(brokenRule(week([meal]), [], { blocks: ['Lunch'] })?.rule).toBe('fixed');
    });
});
