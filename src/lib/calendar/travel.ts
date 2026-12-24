/**
 * Travel time around commitments (anchors).
 *
 * A commitment carries `travel_time_before` / `travel_time_after` (minutes).
 * Materialized anchor blocks carry the same values as `meta.travel_before` /
 * `meta.travel_after`. The anchor's own start/end times never change — travel
 * is carried alongside and every exclusion zone / slot finder widens the
 * anchor's range by it, so nothing can be scheduled inside someone's commute.
 *
 * Travel is never used raw. `resolveDayTravel` looks at a whole day's anchors
 * and returns each one's EFFECTIVE travel: clamped to wake/sleep/midnight,
 * never overlapping another anchor, and merged into one band (owned by one
 * anchor) where two anchors' travel would meet. Every scheduler, slot finder
 * and renderer goes through it.
 */

export const MAX_TRAVEL_MINS = 60;
export const TRAVEL_STEP_MINS = 5;

/** None (0), 5, 10 … 60 */
export const TRAVEL_TIME_OPTIONS: number[] = Array.from(
    { length: MAX_TRAVEL_MINS / TRAVEL_STEP_MINS + 1 },
    (_, i) => i * TRAVEL_STEP_MINS
);

const DAY_MINS = 24 * 60;

/**
 * Shortest block the planners will place. A free gap between two travel bands
 * shorter than this is unusable, so the two bands are merged over it instead
 * (the "sliver rule").
 */
export const MIN_SCHEDULABLE_MINS = 30;

export type Interval = { start: number; end: number };
export type Travel = { before: number; after: number };
/** Day edges travel may not cross. Both optional; midnight always applies. */
export type DayEdges = { wakeTime?: string | null; sleepStart?: string | null };

/** Anything carrying commitment travel columns. */
type TravelSource = { travel_time_before?: unknown; travel_time_after?: unknown } | null | undefined;

/** The block fields travel math reads (DB rows, virtual anchors, AI blocks, commitments). */
export type TravelBlock = {
    block_type?: string | null;
    commitment_id?: string | null;
    start_time: string;
    end_time: string;
    meta?: unknown;
    travel_time_before?: unknown;
    travel_time_after?: unknown;
};

/** Coerce anything into a valid travel value: 0–60, multiple of 5. */
export function normalizeTravelMins(value: unknown): number {
    const n = typeof value === 'string' ? Number(value) : value;
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return 0;
    const rounded = Math.round(n / TRAVEL_STEP_MINS) * TRAVEL_STEP_MINS;
    return Math.min(MAX_TRAVEL_MINS, Math.max(0, rounded));
}

function toMins(t: string | null | undefined): number {
    const [h, m] = String(t || '0:0').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
}

/** Minutes → "HH:MM", clamped to the day (00:00–23:59). */
export function toHHMM(mins: number): string {
    const safe = Math.min(DAY_MINS - 1, Math.max(0, mins));
    return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

/** Travel carried by a commitment row. */
export function getCommitmentTravel(c: TravelSource): { before: number; after: number } {
    return {
        before: normalizeTravelMins(c?.travel_time_before),
        after: normalizeTravelMins(c?.travel_time_after),
    };
}

/** Travel carried by a schedule block (only anchors have any). */
export function getBlockTravel(b: TravelBlock | null | undefined): { before: number; after: number } {
    if (!b || (b.block_type !== 'anchor' && !b.commitment_id)) return { before: 0, after: 0 };
    const meta = (b.meta && typeof b.meta === 'object' ? b.meta : {}) as Record<string, unknown>;
    return {
        before: normalizeTravelMins(meta.travel_before ?? b.travel_time_before),
        after: normalizeTravelMins(meta.travel_after ?? b.travel_time_after),
    };
}

/**
 * Widen [start, end] (minutes) by travel, clamped to the same calendar day.
 * Travel that would cross midnight is trimmed at 00:00 / 24:00 rather than
 * wrapping into a nonsense zone.
 */
export function widenByTravel(start: number, end: number, before: number, after: number): { start: number; end: number } {
    return {
        start: Math.max(0, start - before),
        end: Math.min(DAY_MINS, end + after),
    };
}

/** Schedule blocks that are anchors (materialized or virtual). */
export function isAnchorBlock(b: { block_type?: string | null; commitment_id?: string | null } | null | undefined): boolean {
    return !!b && (b.block_type === 'anchor' || !!b.commitment_id);
}

/** Configured travel of an anchor-like item: block meta first, then commitment columns. */
function rawTravel(item: TravelBlock): Travel {
    const meta = (item.meta && typeof item.meta === 'object' ? item.meta : {}) as Record<string, unknown>;
    return {
        before: normalizeTravelMins(meta.travel_before ?? item.travel_time_before),
        after: normalizeTravelMins(meta.travel_after ?? item.travel_time_after),
    };
}

/** Upper edge of the day in minutes: sleep start (after-midnight sleep counts as 24:00), else midnight. */
function dayUpperBound(sleepStart?: string | null): number {
    if (!sleepStart) return DAY_MINS;
    const sl = toMins(sleepStart);
    return sl < 12 * 60 ? DAY_MINS : Math.min(DAY_MINS, sl);
}

/**
 * Resolve one day's anchors into each anchor's EFFECTIVE travel.
 *
 * `anchors` are all anchors on the same day, in any order and any supported
 * shape (commitment rows, anchor blocks). Returns `{ before, after }` aligned
 * with the input. Rules:
 *
 * - Anchors that touch or overlap form one segment. Travel only exists at a
 *   segment's outer edges, so travel never overlaps an anchor's own time
 *   (touching anchors: the inner travel collapses to 0). Where several
 *   anchors share an edge, the one wanting the most travel owns it.
 * - Edges clamp to wake time (before) and sleep start (after); midnight
 *   always applies.
 * - Between consecutive segments with `gap` free minutes, wanting A.after
 *   and B.before:
 *   - A.after + B.before >= gap → the whole gap is ONE band. It belongs to A
 *     when A has travel (B.before = 0), otherwise to B. (This also clamps a
 *     single over-long travel to exactly the gap.)
 *   - both have travel and the leftover free time is under
 *     MIN_SCHEDULABLE_MINS → merged the same way (sliver rule).
 *   - otherwise both are kept and the time between them stays schedulable.
 *
 * Anchors with no positive duration (e.g. overnight wraps) get no travel.
 */
export function resolveDayTravel(anchors: TravelBlock[], opts: DayEdges = {}): Travel[] {
    const out: Travel[] = anchors.map(() => ({ before: 0, after: 0 }));
    const lower = opts.wakeTime ? toMins(opts.wakeTime) : 0;
    const upper = dayUpperBound(opts.sleepStart);

    const items = anchors
        .map((a, i) => ({ i, s: toMins(a.start_time), e: toMins(a.end_time), ...rawTravel(a) }))
        .filter(x => x.e > x.s)
        .sort((a, b) => a.s - b.s || a.e - b.e);

    type Segment = { s: number; e: number; members: typeof items };
    const segments: Segment[] = [];
    for (const x of items) {
        const last = segments[segments.length - 1];
        if (last && x.s <= last.e) {
            last.e = Math.max(last.e, x.e);
            last.members.push(x);
        } else {
            segments.push({ s: x.s, e: x.e, members: [x] });
        }
    }

    // Per segment: who owns each edge, and how much travel it can have
    // before looking at neighbours (day edges + midnight only).
    const edges = segments.map(seg => {
        const starters = seg.members.filter(m => m.s === seg.s);
        const enders = seg.members.filter(m => m.e === seg.e);
        const beforeOwner = starters.reduce((a, b) => (b.before > a.before ? b : a));
        const afterOwner = enders.reduce((a, b) => (b.after > a.after ? b : a));
        return {
            beforeOwner: beforeOwner.i,
            afterOwner: afterOwner.i,
            before: Math.max(0, Math.min(beforeOwner.before, seg.s - lower, seg.s)),
            after: Math.max(0, Math.min(afterOwner.after, upper - seg.e, DAY_MINS - seg.e)),
        };
    });

    for (let k = 0; k + 1 < segments.length; k++) {
        const gap = segments[k + 1].s - segments[k].e;
        const a = edges[k].after;
        const b = edges[k + 1].before;
        if (a + b === 0) continue;
        const overlaps = a + b >= gap;
        const sliver = a > 0 && b > 0 && gap - a - b < MIN_SCHEDULABLE_MINS;
        if (!overlaps && !sliver) continue;
        if (a > 0) {
            edges[k].after = gap;
            edges[k + 1].before = 0;
        } else {
            edges[k + 1].before = gap;
        }
    }

    segments.forEach((_, k) => {
        out[edges[k].beforeOwner].before = edges[k].before;
        out[edges[k].afterOwner].after = edges[k].after;
    });
    return out;
}

/** Each anchor's travel-inclusive range after day-level resolution, aligned with the input. */
export function resolvedAnchorRanges(anchors: TravelBlock[], opts: DayEdges = {}): Array<Interval & Travel> {
    const travel = resolveDayTravel(anchors, opts);
    return anchors.map((a, i) => ({
        ...widenByTravel(toMins(a.start_time), toMins(a.end_time), travel[i].before, travel[i].after),
        ...travel[i],
    }));
}

/**
 * Occupied range of every block on ONE day, aligned with the input: anchors
 * carry their resolved travel, everything else its own times.
 */
export function occupiedRanges(blocks: TravelBlock[], opts: DayEdges = {}): Interval[] {
    const anchorIdx = blocks.map((b, i) => (isAnchorBlock(b) ? i : -1)).filter(i => i >= 0);
    const resolved = resolvedAnchorRanges(anchorIdx.map(i => blocks[i]), opts);
    const out: Interval[] = blocks.map(b => ({ start: toMins(b.start_time), end: toMins(b.end_time) }));
    anchorIdx.forEach((blockIdx, k) => { out[blockIdx] = { start: resolved[k].start, end: resolved[k].end }; });
    return out;
}

/**
 * Union of intervals: overlapping or touching intervals become one, so no two
 * zones ever describe the same minutes. `combine` merges any extra fields
 * (e.g. titles); by default the first interval's fields are kept.
 */
export function mergeIntervals<T extends Interval>(list: T[], combine?: (a: T, b: T) => T): T[] {
    const sorted = [...list].sort((a, b) => a.start - b.start || a.end - b.end);
    const out: T[] = [];
    for (const z of sorted) {
        const last = out[out.length - 1];
        if (last && z.start <= last.end) {
            const merged = combine ? combine(last, z) : last;
            out[out.length - 1] = { ...merged, start: last.start, end: Math.max(last.end, z.end) };
        } else {
            out.push({ ...z });
        }
    }
    return out;
}

/**
 * Display geometry for an anchor with travel: the widened start/end strings
 * plus the travel actually shown. Pass the day-resolved travel; without it
 * the anchor's configured travel is used (single-anchor view).
 */
export function blockDisplayRange(b: TravelBlock, resolved?: Travel): { start_time: string; end_time: string; before: number; after: number } {
    const s = toMins(b.start_time);
    const e = toMins(b.end_time);
    const { before, after } = resolved ?? getBlockTravel(b);
    const widened = widenByTravel(s, e, before, after);
    // The grid has no 24:00 row, so the displayed end stops at 23:59.
    const displayEnd = Math.min(widened.end, DAY_MINS - 1);
    return {
        start_time: toHHMM(widened.start),
        end_time: toHHMM(displayEnd),
        before: s - widened.start,
        after: Math.max(0, displayEnd - e),
    };
}

/** "None", "5 min", … for pickers. */
export function formatTravelOption(mins: number): string {
    return mins === 0 ? 'None' : `${mins} min`;
}

/**
 * Human warning for travel that runs past the edges of the day. Returns null
 * when the configuration is fine. `wakeTime` is optional (HH:MM).
 */
export function travelWarning(
    startTime: string,
    endTime: string,
    before: number,
    after: number,
    wakeTime?: string | null
): string | null {
    if (!startTime || !endTime) return null;
    const s = toMins(startTime);
    const e = toMins(endTime);
    const warnings: string[] = [];
    if (before > 0 && s - before < 0) {
        warnings.push('Travel time starts before midnight — it will be trimmed to 00:00.');
    } else if (before > 0 && wakeTime && s - before < toMins(wakeTime)) {
        warnings.push(`Travel time starts before your wake time (${wakeTime.slice(0, 5)}).`);
    }
    if (after > 0 && e + after > DAY_MINS) {
        warnings.push('Travel time back runs past midnight — it will be trimmed at 24:00.');
    }
    return warnings.length ? warnings.join(' ') : null;
}

/**
 * Mirroring rule: while "travel back" has not been edited directly it follows
 * "travel time"; once edited it is independent. Returns the next state.
 */
export function mirrorTravel(
    state: { before: number; after: number; afterTouched: boolean },
    change: { before?: number; after?: number }
): { before: number; after: number; afterTouched: boolean } {
    if (change.after !== undefined) {
        return { ...state, after: change.after, afterTouched: true };
    }
    if (change.before !== undefined) {
        return {
            ...state,
            before: change.before,
            after: state.afterTouched ? state.after : change.before,
        };
    }
    return state;
}

/**
 * Shortest Morning Routine worth placing. When the time between wake and the
 * first hard boundary is below this, the routine is skipped for the day rather
 * than squeezed into a stub (or moved).
 */
export const MIN_ROUTINE_MINS = 15;

/**
 * Place the Morning Routine. It is anchored to wake time and never moves:
 * it runs from `wake` until the first hard boundary after wake (a
 * travel-inclusive anchor range — no separation buffer — or any other hard
 * zone), at full `configuredMins` when that fits, compressed to the window
 * when it does not, and skipped (null) when the window is under
 * MIN_ROUTINE_MINS. `dayEnd` caps the window (e.g. wind-down start).
 */
export function fitMorningRoutine(
    wake: number,
    configuredMins: number,
    hardZones: Interval[],
    dayEnd: number = DAY_MINS
): Interval | null {
    if (configuredMins <= 0) return null;
    let boundary = Math.max(wake, Math.min(dayEnd, DAY_MINS));
    for (const z of hardZones) {
        if (z.end > wake && z.start < boundary) boundary = Math.max(wake, z.start);
    }
    const window = boundary - wake;
    if (window >= configuredMins) return { start: wake, end: wake + configuredMins };
    if (window < MIN_ROUTINE_MINS) return null;
    return { start: wake, end: wake + window };
}
