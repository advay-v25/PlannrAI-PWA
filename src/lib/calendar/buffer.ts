/** The time between two blocks, from Settings. Everything that picks a time by itself asks here whether a place keeps it. */

/** The planner's own minutes around a commitment, whatever the buffer in Settings is. */
export const AROUND_COMMITMENT = 15;
/** Nothing has to be kept clear of these: they are a pause themselves, or the edge of the day. */
const NEEDS_NO_BUFFER = new Set(['sleep', 'wind_down', 'routine', 'break', 'buffer']);

/** Something that is on the day already. A commitment is an `anchor`, with its travel in the times. */
export interface Beside { start: number; end: number; type?: string | null }

/** The minutes that belong between a block of this type and the next one. */
export const bufferTo = (type: string | null | undefined, buffer: number): number =>
    !buffer || NEEDS_NO_BUFFER.has(type || '') ? 0 : type === 'anchor' ? Math.max(buffer, AROUND_COMMITMENT) : buffer;
const between = (a: Beside, b: Beside, buffer: number): number => {
    const both = [bufferTo(a.type, buffer), bufferTo(b.type, buffer)];
    return both.includes(0) ? 0 : Math.max(...both);
};

/**
 * How many minutes of the buffer a place does not keep, before and after it together. 0: it keeps it. With `own` only
 * the user's setting counts, also next to a commitment.
 */
export function shortOf(day: Beside[], start: number, end: number, buffer: number, own = false): number {
    let before = 0, after = 0;
    for (const b of day) {
        const wanted = Math.min(bufferTo(b.type, buffer), own ? buffer : Infinity);
        if (b.end <= start) before = Math.max(before, wanted - (start - b.end));
        if (b.start >= end) after = Math.max(after, wanted - (b.start - end));
    }
    return before + after;
}

/** The first start with this length that is free, a place that keeps the buffer before one that does not. */
export function firstFree(day: Beside[], minutes: number, from: number, until: number, buffer: number): number | null {
    const starts = [from, ...day.flatMap(b => [b.end, b.end + bufferTo(b.type, buffer)])]
        .filter(s => s >= from && s + minutes <= until && !day.some(b => b.start < s + minutes && b.end > s)).sort((a, b) => a - b);
    let best: number | null = null, least = Infinity;
    for (const start of starts) {
        const short = shortOf(day, start, start + minutes, buffer);
        if (short < least) { best = start; least = short; }
    }
    return best;
}

/** One that may be moved. `until`: when it has to be over, when that is before the day ends. `keepOff`: where it does not go, as sport after a meal. */
export interface Movable extends Beside { until?: number; keepOff?: Array<{ start: number; end: number }> }

/**
 * A day somebody else wrote, with the buffer between its blocks. What touches makes room, in the order it has, and
 * what still has none goes to the closest place of the day that has it. Nothing gets shorter or comes off, and what
 * fits nowhere with the buffer keeps as much of it as there is.
 */
export function withBuffers<T extends Movable>(blocks: T[], fixed: Beside[], buffer: number, from: number, until: number): T[] {
    const overlaps = (a: Beside, b: Beside) => a.start < b.end && a.end > b.start;
    const placed = blocks.map(b => ({ ...b }));
    const mayStart = (b: T, start: number) => start === b.start || !b.keepOff?.some(o => overlaps({ start, end: start + b.end - b.start }, o));
    // One that is on top of something is not for here
    const can = (b: T) => b.start >= from && b.end <= Math.min(until, b.until ?? until) && ![...fixed, ...placed.filter(o => o !== b)].some(o => overlaps(b, o));
    const movable = placed.filter(can).sort((a, b) => a.start - b.start);
    const still = [...fixed, ...placed.filter(b => !movable.includes(b))].sort((a, b) => a.start - b.start);
    const groups = new Map<number, T[]>();
    for (const b of movable) {
        const next = still.findIndex(s => s.start >= b.end);
        const key = next < 0 ? still.length : next;
        groups.set(key, [...(groups.get(key) || []), b]);
    }
    for (const [next, group] of groups) {
        const left = still.filter(s => s.end <= group[0].start).sort((a, b) => b.end - a.end)[0];
        const right = still[next];
        const open = Math.max(from, left?.end ?? from), close = Math.min(until, right?.start ?? until);
        // Before each one, and after the last
        const gaps = [left ? between(left, group[0], buffer) : 0, ...group.slice(1).map((b, i) => between(group[i], b, buffer)), right ? between(group.at(-1)!, right, buffer) : 0];
        let missing = gaps.reduce((a, b) => a + b, 0) + group.reduce((sum, b) => sum + b.end - b.start, 0) - (close - open);
        for (let i = gaps.length - 1; i >= 0 && missing > 0; i--) {
            const less = Math.min(gaps[i], missing);
            gaps[i] -= less;
            missing -= less;
        }
        const lengths = group.map(b => b.end - b.start);
        let at = open;
        const starts = group.map((b, i) => { const start = Math.max(b.start, at + gaps[i]); at = start + lengths[i]; return start; });
        let end = close - gaps.at(-1)!;
        for (let i = group.length - 1; i >= 0; i--) {
            starts[i] = Math.min(starts[i], end - lengths[i], (group[i].until ?? 1440) - lengths[i]);
            end = starts[i] - gaps[i];
        }
        // Too little room because one of them has to be over early, or stays off a time: as it was
        if (starts[0] < open || starts.some((s, i) => !mayStart(group[i], s)) || starts.some((s, i) => i > 0 && s < starts[i - 1] + lengths[i - 1])) continue;
        group.forEach((b, i) => { b.start = starts[i]; b.end = starts[i] + lengths[i]; });
    }
    // Three times over, for one that goes makes room for another
    for (const b of [...movable, ...movable, ...movable]) {
        const others = [...fixed, ...placed.filter(o => o !== b)];
        if (NEEDS_NO_BUFFER.has(b.type || '') || shortOf(others, b.start, b.end, buffer) === 0) continue;
        const minutes = b.end - b.start, wanted = b.start;
        let best: number | null = null;
        for (let start = Math.ceil(from / 15) * 15; start + minutes <= Math.min(until, b.until ?? until); start += 15) {
            if (!mayStart(b, start) || others.some(o => overlaps({ start, end: start + minutes }, o)) || shortOf(others, start, start + minutes, buffer) > 0) continue;
            if (best === null || Math.abs(start - wanted) <= Math.abs(best - wanted)) best = start;
        }
        if (best !== null) { b.start = best; b.end = best + minutes; }
    }
    return placed;
}
