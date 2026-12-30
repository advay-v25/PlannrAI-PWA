import type { LayoutBlock } from '@/lib/calendar-layout';

/** The first hour of the grid. The last one is 23. */
export const FIRST_HOUR = 0;

/** The sizes of the grid in px. Everything in it is calculated from the same one. */
export interface GridSize {
    isPhone: boolean;
    /** How high an hour is. */
    hour: number;
    /** How wide the column with the hours is. */
    hours: number;
    /** How narrow a day can get in a week. */
    day: number;
    /** Free above the first hour and below the last one. */
    room: number;
}

export const LAPTOP: GridSize = {
    isPhone: false,
    hour: 120,
    hours: 56,
    day: 110,
    // A block grows by 3% under the mouse, so by 1.5% on each side: enough for one of up to eight hours
    room: 16,
};
export const PHONE: GridSize = { isPhone: true, hour: 64, hours: 36, day: 104, room: 6 };

/** With a mouse a block is never too low to read or to hit. On a phone it is as high as its time, less a line between two. */
export const heightOf = (layout: LayoutBlock, size: GridSize) =>
    size.isPhone ? Math.max(layout.height - 1, 1) : Math.max(layout.height, 28);

/** A block under 15 minutes is drawn as 15. This ends it where the next one starts. */
export function endAtNext(layouts: Map<string, LayoutBlock>): Map<string, LayoutBlock> {
    const all = [...layouts.values()];
    return new Map(all.map(layout => {
        const following = all.filter(l => l.top > layout.top && l.colIndex === layout.colIndex).map(l => l.top - layout.top);
        return [layout.id, { ...layout, height: Math.min(layout.height, ...following) }];
    }));
}

const LINE = 15;
export type BlockFit = { kind: 'line' } | { kind: 'title' } | { kind: 'full'; lines: number };

/** What there is room for in a block on a phone: one small line, the title, or the title with its time. */
export function fitOnPhone(height: number): BlockFit {
    if (height < 24) return { kind: 'line' };
    if (height < 40) return { kind: 'title' };
    const taken = 10 + 14;
    return { kind: 'full', lines: Math.min(3, Math.max(1, Math.floor((height - taken) / LINE))) };
}

/**
 * When a dropped block starts, in minutes of the day: the quarter nearest to its upper edge.
 * `offset` is how far that edge is below the start of `hour`, or above it when negative.
 * One of `length` minutes stays that long, so it cannot start later than where it still fits.
 */
export function dropTime(hour: number, offset: number, size: GridSize, length = 0): number {
    const minutes = hour * 60 + Math.round((offset / size.hour) * 4) * 15;
    const latest = Math.floor((23 * 60 + 59 - Math.max(length, 0)) / 15) * 15;
    return Math.max(FIRST_HOUR * 60, Math.min(latest, minutes));
}

/** The hour, with a fraction, of "07:30" or "07:30:00". */
export const hourOf = (time: string) => Number(time.slice(0, 2)) + Number(time.slice(3, 5)) / 60;

/** These begin and end a day, so they are no reason to look at the night. */
const EDGES_OF_A_DAY = ['sleep', 'wind_down', 'routine'];

/**
 * The hour at the top of the grid when the calendar opens. With today in it: a little before `now`. Otherwise half
 * an hour before waking up, or at the first block when one starts sooner. `seen` is how much of the grid is on the screen, in px.
 */
export function openingHour({ now, wakeTime = '07:00', blocks, size, seen }: {
    /** Null when today is not shown. */
    now: number | null;
    wakeTime?: string;
    /** The ones that are shown, and the hour each is drawn from. */
    blocks: { block_type?: string | null; from: number }[];
    size: GridSize;
    seen: number;
}): number {
    // On a phone a third of the way down, so that what is next has the most room
    if (now !== null) return Math.max(0, now - (size.isPhone ? seen / 3 : 200) / size.hour);
    const early = blocks.filter(b => !EDGES_OF_A_DAY.includes(b.block_type ?? '')).map(b => b.from);
    return Math.max(0, Math.min(hourOf(wakeTime) - 0.5, ...early));
}

/** The hours before waking up and after going to sleep, as parts of one day. Someone who goes to bed after midnight has one. */
export function nightHours(wakeTime: string, sleepTime: string): [from: number, to: number][] {
    const [wake, sleep] = [hourOf(wakeTime), hourOf(sleepTime)];
    return sleep < wake ? [[sleep, wake]] : [[0, wake], [sleep, 24]];
}

/** What is known about a block while it is held. */
export interface HeldBlock {
    /** In minutes. */
    length: number;
    /** How high it is drawn, travel included. Under the mouse it is measured a little larger. */
    height: number;
    /** How much of that is travel before it starts. */
    before: number;
}

/** Where a held block itself starts on the screen, without its travel and as if it had not grown. */
export const startEdge = (rect: { top: number; height: number }, block: HeldBlock) =>
    rect.top + (rect.height - block.height) / 2 + block.before;

/** The day whose column is under the middle of a held block, or the nearest one. */
export function dayUnder(rect: { left: number; width: number }, days: { left: number; width: number }[]): number {
    const middle = rect.left + rect.width / 2;
    const away = days.map(d => Math.max(d.left - middle, middle - d.left - d.width, 0));
    return away.indexOf(Math.min(...away));
}
