/**
 * How many sport blocks a day may have. The one place that says so: one, or two when
 * "Two sport blocks a day" is on in Settings. It is for what the app plans by itself:
 * what the user adds, or asks the coach for by name, is never refused because of it.
 */
export type BodyLimit = 1 | 2;

/** Kept in `profiles.bio_data`. */
export const bodyLimitOf = (bioData: any): BodyLimit => (bioData?.two_body_blocks === true ? 2 : 1);

/** Between two sport blocks on one day, in minutes. */
export const BETWEEN_BODY_BLOCKS = 120;

/** Why a goal is short when only this setting is in the way. */
export const ONE_A_DAY_REASON = 'Two sport blocks a day is off in Settings';

interface Range { start: number; end: number }
export interface BodyOnDay extends Range { goal_id?: string | null }

/** May this day have a sport block for this goal as well? Two are never for the same goal. */
export const mayAddBody = (goalId: string | null | undefined, onDay: BodyOnDay[], limit: BodyLimit): boolean =>
    onDay.length < limit && !onDay.some(b => !!goalId && b.goal_id === goalId);

/** The time that the sport blocks of a day keep free of other sport. */
export const aroundBody = (onDay: BodyOnDay[]): Range[] =>
    onDay.map(b => ({ start: b.start - BETWEEN_BODY_BLOCKS, end: b.end + BETWEEN_BODY_BLOCKS }));

/** What of this free time a sport block for this goal can use. */
export function roomForBody(free: Range[], goalId: string | null | undefined, onDay: BodyOnDay[], limit: BodyLimit): Range[] {
    if (!mayAddBody(goalId, onDay, limit)) return [];
    return aroundBody(onDay).reduce((left, taken) => left.flatMap(w => (w.start >= taken.end || w.end <= taken.start ? [w] : [
        { start: w.start, end: Math.min(w.end, taken.start) },
        { start: Math.max(w.start, taken.end), end: w.end },
    ].filter(part => part.end > part.start))), free);
}

/** Can a sport block be at exactly this time? */
export const bodyFitsAt = (at: Range, goalId: string | null | undefined, onDay: BodyOnDay[], limit: BodyLimit): boolean =>
    roomForBody([at], goalId, onDay, limit).some(w => w.start === at.start && w.end === at.end);

/**
 * For planning a single day: is what is left of the week too short to give every sport goal
 * its days with one a day? Only then does a day get two.
 */
export function mustShareDays(
    date: string, goals: Array<{ id: string; days_per_week?: number | null }>,
    inTheWeek: Array<{ date: string; goal_id?: string | null }>, { weekends }: { weekends: boolean }
): boolean {
    const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
    const dayAt = (i: number) => new Date(Date.parse(`${date}T12:00:00Z`) + (i - weekday) * 86400000).toISOString().slice(0, 10);
    const week = [0, 1, 2, 3, 4, 5, 6].map(dayAt);
    const later = week.filter((day, i) => day > date && (weekends || i < 5) && !inTheWeek.some(b => b.date === day)).length;
    const needed = goals.reduce((sum, g) => sum + Math.max(0, (g.days_per_week || 5)
        - new Set(inTheWeek.filter(b => b.goal_id === g.id && week.includes(b.date)).map(b => b.date)).size), 0);
    return needed > later;
}

/** The free start closest to `wanted` for another sport block, between `from` and `until` and around `busy`. */
export function placeForBody(
    { minutes, wanted, goalId }: { minutes: number; wanted: number; goalId: string | null | undefined },
    busy: Range[], onDay: BodyOnDay[], limit: BodyLimit, { from, until }: { from: number; until: number }
): number | null {
    const free: Range[] = [];
    let cursor = from;
    for (const b of [...busy].sort((x, y) => x.start - y.start)) {
        if (b.start > cursor) free.push({ start: cursor, end: Math.min(b.start, until) });
        cursor = Math.max(cursor, b.end);
    }
    free.push({ start: cursor, end: until });
    const starts = roomForBody(free.filter(w => w.end > w.start), goalId, onDay, limit)
        .filter(w => w.end - w.start >= minutes)
        .map(w => Math.min(Math.max(wanted, w.start), w.end - minutes));
    return starts.sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0] ?? null;
}
