'use client';

import { useContext, useState, useRef, useEffect, useLayoutEffect, useMemo, type RefObject } from 'react';
import { format, addDays, startOfWeek, isSameDay, differenceInCalendarDays, differenceInMinutes } from 'date-fns';
import { DndContext, rectIntersection, useDraggable, useDroppable, DragEndEvent, type DragStartEvent, useSensor, useSensors, MouseSensor, TouchSensor, type ClientRect, type CollisionDetection } from '@dnd-kit/core';
import { PriorityMark } from '@/components/goals/priority-blocks';
import { importanceOf } from '@/lib/goals/importance';
import { isLocked } from '@/lib/calendar/locked';
import { cn } from '@/lib/utils';
import type { LoadPhase } from '@/lib/loading';
import { skeletonLook, Still } from '@/components/ui/handoff';
import { SkeletonCard } from '@/components/ui/skeleton';
import { Lock, Check, Plus } from 'lucide-react';
import { calculateLayout, LayoutBlock } from '@/lib/calendar-layout';
import { motion } from 'framer-motion';
import { usePremiumCalendar } from './premium-calendar-styles';
import { useIsPhone } from '@/hooks/use-is-phone';
import { dayUnder, dropTime, endAtNext, FIRST_HOUR, heightOf, LAPTOP, nightHours, openingHour, PHONE, startEdge, type GridSize, type HeldBlock } from '@/lib/calendar/grid-size';
import { SLOW_SCROLL } from '@/lib/drag-scroll';
import { getEventCoordinates } from '@dnd-kit/utilities';
import { fadedMark } from './faded-mark';
import { HeldBlockCard, placeOf, type Place, type Point } from './held-block';
import { PhoneBlock } from './phone-block';
import { PhoneDays } from './phone-days';
import { useShake } from './use-shake';
import { blockDisplayRange, isAnchorBlock, resolveDayTravel, type Travel } from '@/lib/calendar/travel';

interface WeekGridProps {
    date: Date;
    blocks: any[];
    onBlockMove: (id: string, newDate: string, newStart: string, newEnd: string) => void;
    onBlockSelect: (block: any) => void;
    onCellClick?: (date: string, hour: number) => void;
    /** The hour at the top of the screen. The page keeps it for when the grid comes back after loading. */
    topHour?: RefObject<number | null>;
    /** On a phone: goes up when "Today" is tapped. */
    toNow?: number;
    viewMode?: 'day' | 'week';
    /**
     * §1: the calendar never goes away during planning. Instead of replacing
     * the grid with a spinner, goal blocks become shimmering ghosts in place
     * while the fixed scaffolding stays solid — so the user watches their own
     * week being rebuilt rather than watching the app disappear.
     */
    planningPhase?: 'generating' | 'applying' | null;
    /**
     * §4b: during apply we already KNOW the new blocks — they are the chosen
     * option's `create_event` payloads. Ghosting those instead of the old ones
     * turns the longest, emptiest phase into the most informative one, and the
     * settle is a transition rather than a swap.
     */
    incomingBlocks?: Array<{ date: string; start_time: string; end_time: string; title?: string; block_type?: string; pillar?: string }>;
    /** When the user wakes up and goes to sleep, once it is known: where the calendar opens, the shade of the night, and Tier 3's plausible ghosts on an empty week. */
    wakeTime?: string;
    windDownTime?: string;
    /** While the week is on its way: something in the shape of blocks, which fades once it is there. */
    loadPhase?: LoadPhase;
}

/** Hour and length of what stands in for the blocks of a day. */
const STAND_INS = [[0.5, 1], [2, 1.5], [4.5, 1], [6.5, 1], [8, 1.5], [10, 0.5], [11, 2], [13.5, 1], [15, 1.5], [17.5, 1], [19, 0.5], [20, 1.5], [22, 1]];

/**
 * §2 Tier 1 — the fixed scaffolding a replan does not touch. `writeWeek`'s
 * clear step spares all of these, so they are not unknown and must never be
 * drawn as placeholders; showing them solid is what makes the ghosting of
 * everything else legible.
 */
function isFixedScaffolding(b: any): boolean {
    if (b.status === 'done' || isLocked(b)) return true;
    return ['anchor', 'meal', 'sleep', 'wind_down', 'routine'].includes(b.block_type);
}

const HOURS = Array.from({ length: 24 - FIRST_HOUR }, (_, i) => i + FIRST_HOUR);

/**
 * Where a block is across its day. At the outside of the day it leaves enough room to grow
 * under the mouse without being cut off; between two side by side the gap is fixed.
 */
function placeAcross({ colIndex, totalCols }: Pick<LayoutBlock, 'colIndex' | 'totalCols'>, isDayView: boolean): { left: string; width: string } {
    const gap = isDayView ? 4 : 2;
    const margin = `max(${gap}px, 1.6%)`;
    const width = `(100% - 2 * ${margin} - ${(totalCols - 1) * gap * 2}px) / ${totalCols}`;
    return {
        left: `calc(${margin} + ${colIndex} * (${width} + ${gap * 2}px))`,
        width: `calc(${width})`,
    };
}

const lengthOf = (block: { start_time: string; end_time: string }) =>
    differenceInMinutes(new Date(`2000-01-01T${block.end_time}`), new Date(`2000-01-01T${block.start_time}`));

/** The hour in which a held block will start. The library would take the one it covers most, which for a long block is a later one. */
const startingHour = (size: GridSize, seen: () => { top: number; bottom: number } | null): CollisionDetection => args => {
    if (rectIntersection(args).length === 0) return [];
    // The hours go on above and below what is seen of them. Nobody means to put a block there
    const { top, bottom } = args.collisionRect;
    const grid = seen();
    if (grid && (bottom <= grid.top || top >= grid.bottom)) return [];
    const days: ClientRect[] = [];
    for (let rect; (rect = args.droppableRects.get(`cell-${days.length}-${FIRST_HOUR}`));) days.push(rect);
    const day = dayUnder(args.collisionRect, days);
    if (day < 0) return [];
    const held = args.active.data.current as HeldBlock;
    const start = dropTime(FIRST_HOUR, startEdge(args.collisionRect, held) - days[day].top, size, held.length);
    const id = `cell-${day}-${Math.floor(start / 60)}`;
    const droppableContainer = args.droppableContainers.find(c => c.id === id);
    return droppableContainer ? [{ id, data: { droppableContainer, value: 1 } }] : [];
};

const NO_TRAVEL: Travel = { before: 0, after: 0 };

/**
 * Each anchor's travel on one day, resolved against its neighbours (clamped,
 * never overlapping another anchor, merged into ONE band owned by one anchor
 * where two anchors' travel meets). Keyed by block id.
 */
function resolveTravelByBlock(dayBlocks: any[], wakeTime?: string): Map<string, Travel> {
    const anchors = dayBlocks.filter(isAnchorBlock);
    const travel = resolveDayTravel(anchors, { wakeTime });
    return new Map(anchors.map((a, i) => [a.id, travel[i]]));
}

/**
 * Layout geometry for a block. An anchor with travel time occupies its whole
 * (resolved) travel-inclusive span on the grid, so overlap columns account
 * for it — and because resolved spans never overlap a neighbouring anchor,
 * travel alone can never split two anchors into side-by-side columns. The
 * block's own start/end are left untouched for everything else.
 */
function layoutShape(b: any, travelById: Map<string, Travel>): any {
    const travel = travelById.get(b.id);
    if (!travel || (travel.before === 0 && travel.after === 0)) return b;
    const r = blockDisplayRange(b, travel);
    return { ...b, start_time: r.start_time, end_time: r.end_time };
}

// Pillar colors using CSS variables for consistency across pages.
//
// Two distinct visual treatments by category:
//  - Fixed/structural blocks (anchor/meal/sleep) stay FILLED and translucent
//    — a layered "satin" wash (diagonal glass-sheen over a color tint) plus
//    a solid 3px accent stripe on the leading edge, so these read as solid,
//    settled parts of the day.
//  - Planned/goal blocks (mind/body/craft/default) are outline-first: a
//    neutral glass background with NO pillar-colored fill, and a thicker,
//    stronger-opacity border carrying the pillar identity instead — this
//    keeps the grid calmer at a glance (a week full of solid-colored tiles
//    reads as "jarring") while a thick, well-defined outline is still
//    unambiguous per pillar, especially against the border-only lookalikes.
//
// IMPORTANT: these must be fully-literal strings, not built via template
// interpolation of a color variable — Tailwind's build-time scanner only
// picks up class names it can find as literal text in the source, so a
// helper like `` `border-[${cssVar}]/55` `` would silently compile to
// nothing. Also note `var(--x)/NN` opacity shorthand only works on
// Tailwind's own color utilities (e.g. `border-[var(--x)]/55`) — inside a
// raw arbitrary `[background:...]` property it is NOT valid CSS and
// silently drops the whole declaration, so those use color-mix() instead
// (the same technique Tailwind itself compiles that shorthand down to).
const PILLAR_COLORS: Record<string, { bg: string; border: string; borderWidth?: string; text: string; metaText: string; dot: string; glow: string; edge: string }> = {
    // A full-perimeter saturated color ring around a near-white card reads
    // as a coloring-book sticker, not a premium app — so every block type
    // now shares the SAME thin, mostly-neutral border, and each pillar's
    // color is demoted to a single restrained left accent stripe (the same
    // convention Google Calendar/Notion Calendar/Fantastical use), plus a
    // subtle top-highlight/bottom-shade bevel and a tight outer glow for
    // depth. One consistent border language across all types = "unified";
    // color as an accent rather than an outline = "clean" instead of loud.
    mind: {
        bg: 'bg-[var(--cal-block)]',
        border: 'border border-[var(--cal-line)]',
        text: 'text-[var(--cal-mind)]',
        metaText: 'text-[var(--cal-mind)]',
        dot: 'bg-[var(--cal-mind)]',
        edge: '',
        glow: '',
    },
    body: {
        bg: 'bg-[var(--cal-block)]',
        border: 'border border-[var(--cal-line)]',
        text: 'text-[var(--cal-body)]',
        metaText: 'text-[var(--cal-body)]',
        dot: 'bg-[var(--cal-body)]',
        edge: '',
        glow: '',
    },
    craft: {
        bg: 'bg-[var(--cal-block)]',
        border: 'border border-[var(--cal-line)]',
        text: 'text-[var(--cal-craft)]',
        metaText: 'text-[var(--cal-craft)]',
        dot: 'bg-[var(--cal-craft)]',
        edge: '',
        glow: '',
    },
    anchor: {
        bg: 'bg-[var(--cal-block)]',
        border: 'border border-[var(--cal-line)]',
        text: 'text-[var(--cal-fixed)]',
        metaText: 'text-[var(--cal-fixed)]',
        dot: 'bg-[var(--cal-fixed)]',
        edge: '',
        glow: '',
    },
    routine: {
        bg: 'bg-[var(--cal-block)]',
        border: 'border border-[var(--cal-line)]',
        text: 'text-[var(--cal-fixed)]',
        metaText: 'text-[var(--cal-fixed)]',
        dot: 'bg-[var(--cal-fixed)]',
        edge: '',
        glow: '',
    },
    wind_down: {
        bg: 'bg-[var(--cal-block)]',
        border: 'border border-[var(--cal-line)]',
        text: 'text-[var(--cal-fixed)]',
        metaText: 'text-[var(--cal-fixed)]',
        dot: 'bg-[var(--cal-fixed)]',
        edge: '',
        glow: '',
    },
    meal: {
        bg: 'bg-[var(--cal-block)]',
        border: 'border border-[var(--cal-line)]',
        text: 'text-[var(--cal-meal)]',
        metaText: 'text-[var(--cal-meal)]',
        dot: 'bg-[var(--cal-meal)]',
        edge: '',
        glow: '',
    },
    sleep: {
        bg: 'bg-[var(--cal-block)]',
        border: 'border border-[var(--cal-line)]',
        text: 'text-[var(--cal-fixed)]',
        metaText: 'text-[var(--cal-fixed)]',
        dot: 'bg-[var(--cal-fixed)]',
        glow: '',
        edge: '',
    },
    break: {
        bg: 'bg-[var(--cal-block)]',
        border: 'border border-[var(--cal-line)]',
        text: 'text-[var(--cal-break)]',
        metaText: 'text-[var(--cal-break)]',
        dot: 'bg-[var(--cal-break)]',
        glow: '',
        edge: '',
    },
    default: {
        bg: 'bg-[var(--cal-block)]',
        border: 'border border-[var(--cal-line)]',
        text: 'text-[var(--cal-mind)]',
        metaText: 'text-[var(--cal-mind)]',
        dot: 'bg-[var(--cal-mind)]',
        edge: '',
        glow: '',
    },
};

// Some meals (e.g. a user-defined recurring "Breakfast" set up the same way
// as a fixed commitment like "College") get created via the commitments/
// anchor path rather than the AI meal generator, storing them as block_type
// 'anchor' instead of 'meal' — but they should still read visually as a
// meal, not collapse into the generic gray anchor treatment used for actual
// fixed commitments. Match on title so this only catches genuine meals.
const MEAL_TITLE_PATTERN = /^(breakfast|lunch|dinner|snack)s?$/i;

function getBlockColors(block: any) {
    // block_type identity takes priority over lock status — a locked meal
    // (e.g. a protected breakfast slot) must still read as a meal block, not
    // collapse into the generic gray anchor treatment. Only truly
    // uncategorized locked blocks fall back to anchor styling.
    if (block.block_type === 'meal' || (block.block_type === 'anchor' && MEAL_TITLE_PATTERN.test((block.title || '').trim()))) {
        return PILLAR_COLORS.meal;
    }
    if (block.block_type === 'anchor') return PILLAR_COLORS.anchor;
    if (block.block_type === 'sleep') return PILLAR_COLORS.sleep;
    if (block.block_type === 'routine') return PILLAR_COLORS.routine;
    if (block.block_type === 'wind_down') return PILLAR_COLORS.wind_down;
    if (block.block_type === 'break' || block.block_type === 'buffer') return PILLAR_COLORS.break;
    if (block.is_locked) return PILLAR_COLORS.anchor;
    const pillar = (block.goal?.category || block.goal?.pillar || block.pillar || '').toLowerCase();
    return PILLAR_COLORS[pillar] || PILLAR_COLORS.default;
}

/** Where the priority is from the top left corner of a block, and from what height its normal size has room. */
const PRIORITY_PLACE = {
    week: { left: 4, top: 10, from: 40 },
    day: { left: 9, top: 10, from: 46 },
};

/**
 * Not in a theme: there every block looks the same, and only its tick or the line through its title tells.
 * In light mode the words would be too pale to read, so only the block itself steps back (`block-over` in globals.css).
 */
const STATUS_STYLES: Record<string, string> = {
    done: 'block-over dark:opacity-60 dark:saturate-50 themed:opacity-100 themed:filter-none',
    missed: 'block-over dark:opacity-40 dark:saturate-0 themed:opacity-100 themed:filter-none',
    cancelled: 'block-over dark:opacity-25 dark:saturate-0 line-through themed:opacity-100 themed:filter-none themed:no-underline',
};

export function WeekGrid({ date, blocks, onBlockMove, onBlockSelect, onCellClick, viewMode = 'week', planningPhase = null, incomingBlocks, wakeTime, windDownTime, topHour, toNow = 0, loadPhase = 'done' }: WeekGridProps) {
    const isPhone = useIsPhone();
    const size = isPhone ? PHONE : LAPTOP;
    const cellHeight = size.hour;
    const isWaiting = loadPhase === 'quiet' || loadPhase === 'shown';
    const days = useMemo(() => {
        const weekStart = startOfWeek(date, { weekStartsOn: 1 });
        return viewMode === 'week'
            ? Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
            : [date]; // Day view = single column
    }, [date, viewMode]);
    const gridRef = useRef<HTMLDivElement>(null);

    // Current time marker
    const [nowTop, setNowTop] = useState(0);
    const [nowDayIndex, setNowDayIndex] = useState(-1);

    useEffect(() => {
        const updateTime = () => {
            const now = new Date();
            const minutes = now.getHours() * 60 + now.getMinutes();
            setNowTop(((minutes - FIRST_HOUR * 60) / 60) * cellHeight);
            const idx = days.findIndex(d => isSameDay(d, now));
            setNowDayIndex(idx);
        };
        updateTime();
        const interval = setInterval(updateTime, 60000);
        return () => clearInterval(interval);
    }, [days, cellHeight]);

    // Resolved anchor travel per day (index → block id → travel).
    const dayTravel = useMemo(() => {
        const out = new Map<number, Map<string, Travel>>();
        days.forEach((day, i) => {
            const dayStr = format(day, 'yyyy-MM-dd');
            out.set(i, resolveTravelByBlock(blocks.filter(b => b.date === dayStr), wakeTime));
        });
        return out;
    }, [blocks, days, wakeTime]);

    // Pre-compute layout per day
    const dayLayouts = useMemo(() => {
        const layouts = new Map<number, Map<string, LayoutBlock>>();
        days.forEach((day, i) => {
            const dayStr = format(day, 'yyyy-MM-dd');
            const travelById = dayTravel.get(i) || new Map();
            const dayBlocks = blocks.filter(b => b.date === dayStr).map(b => layoutShape(b, travelById));
            const layout = calculateLayout(dayBlocks, cellHeight);
            layouts.set(i, isPhone ? endAtNext(layout) : layout);
        });
        return layouts;
    }, [blocks, days, dayTravel, cellHeight, isPhone]);

    // The calendar opens at now, or at the start of the day when it shows another one. After that the time of day
    // stays where it is, whatever is shown, also when a phone is turned. Only "Today" on a phone goes to now again,
    // and with a mouse the first time that today comes into view. Nothing else in here moves it, so not the next minute.
    const ownTopHour = useRef<number | null>(null);
    const hourAtTop = topHour ?? ownTopHour;
    const wentToNow = useRef(toNow);
    const sawToday = useRef(false);
    /** Where it opened, for as long as something can still come in that says it should be elsewhere. */
    const opened = useRef<number | null>(null);
    const first = format(days[0], 'yyyy-MM-dd');
    const isWeek = viewMode === 'week';
    const open = () => {
        const grid = gridRef.current;
        if (!grid) return;
        const now = new Date();
        const hasToday = days.some(day => isSameDay(day, now));
        const hour = openingHour({
            now: hasToday ? now.getHours() + now.getMinutes() / 60 : null,
            wakeTime, size, seen: grid.clientHeight,
            blocks: isWaiting ? [] : days.flatMap((day, i) => blocks.filter(b => b.date === format(day, 'yyyy-MM-dd')).map(b => ({ block_type: b.block_type, from: (dayLayouts.get(i)?.get(b.id)?.top ?? 24 * cellHeight) / cellHeight }))),
        });
        grid.scrollTop = (hour - FIRST_HOUR) * cellHeight;
        hourAtTop.current = grid.scrollTop / cellHeight;
        sawToday.current ||= hasToday;
        opened.current = hasToday ? null : hourAtTop.current;
    };
    const place = useRef(open);
    useLayoutEffect(() => { place.current = open; });
    // Before the first picture, and not smoothly: that would come by from midnight
    useLayoutEffect(() => {
        const grid = gridRef.current;
        if (!grid) return;
        const today = differenceInCalendarDays(new Date(), new Date(`${first}T00:00`));
        const hasToday = today >= 0 && today < (isWeek ? 7 : 1);
        const isAsked = isPhone ? wentToNow.current !== toNow : hasToday && !sawToday.current;
        if (hourAtTop.current == null || isAsked) {
            place.current();
            if (!isPhone && isWeek && hasToday && today > 0) grid.scrollLeft = Math.max(0, size.hours + today * size.day - 60);
        } else {
            grid.scrollTop = hourAtTop.current * cellHeight;
            opened.current = null;
            sawToday.current ||= hasToday;
        }
        wentToNow.current = toNow;
        // On a phone a week starts at today, or at Monday if today is not in it
        if (isPhone) grid.scrollLeft = isWeek && hasToday ? today * (grid.scrollWidth - size.hours) / 7 : 0;
    }, [isPhone, isWeek, first, toNow, hourAtTop, cellHeight, size]);
    // Its blocks and the time of waking up can come later. Someone who has scrolled by then stays there
    useLayoutEffect(() => {
        if (opened.current === null) return;
        if (Math.abs((hourAtTop.current ?? 0) - opened.current) > 0.02) opened.current = null;
        else place.current();
        if (!isWaiting && wakeTime) opened.current = null;
    }, [isWaiting, wakeTime, hourAtTop]);

    /** How far the lowest block goes on below the last hour. */
    const overrun = useMemo(() => {
        const bottoms = [...dayLayouts.values()].flatMap(day => [...day.values()].map(l => l.top + heightOf(l, size)));
        return Math.max(0, ...bottoms.map(bottom => bottom - 24 * cellHeight));
    }, [dayLayouts, size, cellHeight]);
    // Below that the line at the bottom of an iPhone
    const room = { paddingTop: size.room, paddingBottom: `calc(${size.room + overrun}px + var(--screen-edge, 0px))` };
    // Behind everything, also behind the lines of the hours
    const night = useMemo(() => {
        if (!wakeTime || !windDownTime) return undefined;
        const at = (hour: number) => `${size.room + (hour - FIRST_HOUR) * cellHeight}px`;
        // From the edge of the day it goes on into the room beside it
        return nightHours(wakeTime, windDownTime).map(([from, to]) => {
            const [start, end] = [from === 0 ? '0px' : at(from), to === 24 ? '100%' : at(to)];
            return `linear-gradient(transparent ${start}, var(--cal-night) ${start} ${end}, transparent ${end})`;
        }).join(', ');
    }, [wakeTime, windDownTime, size, cellHeight]);

    // §3: ghost geometry comes from the SAME calculateLayout, the same
    // height of an hour and the same first hour as the real blocks. There are two
    // ways to draw a rectangle at 14:30 on Wednesday, and a second layout
    // function would drift the first time anyone touched either constant — the
    // symptom being a jump at the exact moment the plan lands.
    const ghostsByDay = useMemo(() => {
        const out = new Map<number, Array<{ key: string; block: any; layout: LayoutBlock }>>();
        if (!planningPhase) return out;

        const toMins = (t: string) => {
            const [h, m] = String(t).split(':').map(Number);
            return (h || 0) * 60 + (m || 0);
        };
        const toTime = (m: number) =>
            `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

        days.forEach((day, i) => {
            const dayStr = format(day, 'yyyy-MM-dd');
            const dayBlocks = blocks.filter(b => b.date === dayStr);
            const travelById = dayTravel.get(i) || new Map();
            const fixed = dayBlocks.filter(isFixedScaffolding).map(b => layoutShape(b, travelById));

            let source: any[];
            if (planningPhase === 'applying' && incomingBlocks) {
                // §4b Tier 2': ghosts of the NEW blocks, titles and all.
                source = incomingBlocks
                    .filter(b => b.date === dayStr && b.block_type === 'goal')
                    .map((b, n) => ({ ...b, id: `incoming-${dayStr}-${n}` }));
            } else {
                // Tier 2: the goal blocks about to be replaced, at their
                // existing positions, so the week keeps its familiar
                // silhouette while the new plan is computed.
                source = dayBlocks
                    .filter(b => !isFixedScaffolding(b) && b.block_type === 'goal')
                    .map(b => ({ ...b, ghostTitle: null }));
            }

            // §2 Tier 3: an empty target week would otherwise draw nothing and
            // look broken. Sketch plausible ghosts inside the user's real
            // waking bounds, avoiding the Tier 1 scaffolding. An impression,
            // not a prediction.
            if (source.length === 0 && planningPhase === 'generating') {
                const wake = toMins(wakeTime || '07:00');
                const end = toMins(windDownTime || '22:00');
                const busy = fixed.map(b => ({ s: toMins(b.start_time), e: toMins(b.end_time) }));
                const synthetic: any[] = [];
                let cursor = wake;
                let n = 0;
                while (cursor < end - 60 && synthetic.length < 4) {
                    const clash = busy.find(x => x.s < cursor + 90 && x.e > cursor);
                    if (clash) { cursor = clash.e + 30; continue; }
                    synthetic.push({
                        id: `tier3-${dayStr}-${n++}`,
                        date: dayStr,
                        start_time: toTime(cursor),
                        end_time: toTime(Math.min(cursor + 90, end)),
                        block_type: 'goal',
                        pillar: ['craft', 'mind', 'body'][n % 3],
                        isTier3: true,
                    });
                    cursor += 90 + 75;
                }
                source = synthetic;
            }

            if (source.length === 0) { out.set(i, []); return; }

            // Laid out against the fixed blocks too, so a ghost never lands on
            // top of an anchor that is staying put.
            const layoutMap = calculateLayout([...fixed, ...source], cellHeight);
            out.set(i, source.map(b => {
                const l = layoutMap.get(b.id);
                if (!l) return null;
                return {
                    key: b.id,
                    block: b,
                    layout: { ...l, top: l.top - (FIRST_HOUR * cellHeight) },
                };
            }).filter(Boolean) as Array<{ key: string; block: any; layout: LayoutBlock }>);
        });
        return out;
    }, [planningPhase, incomingBlocks, blocks, days, wakeTime, windDownTime, dayTravel, cellHeight]);

    const pointer = useRef<Point>({ x: 0, y: 0 });
    const keepPointer = (e: React.PointerEvent) => { pointer.current = { x: e.clientX, y: e.clientY }; };
    const [held, setHeld] = useState<Held | null>(null);

    const cardOf = (id: string) => gridRef.current?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`) ?? null;
    const handleDragStart = ({ active, activatorEvent }: DragStartEvent) => {
        const id = String(active.id);
        const card = cardOf(id);
        const dayIndex = days.findIndex(day => format(day, 'yyyy-MM-dd') === blocks.find(b => b.id === id)?.date);
        const layout = dayLayouts.get(dayIndex)?.get(id);
        if (!card || !layout) return;
        setHeld({
            id, layout, from: placeOf(card), grabbedAt: getEventCoordinates(activatorEvent) ?? pointer.current,
            travel: dayTravel.get(dayIndex)?.get(id) || NO_TRAVEL, look: card.closest<HTMLElement>('.calendar-page'), target: null,
        });
    };
    /** Wherever the block is after this, there it goes: to its new place, or back. */
    const letGo = () => setHeld(prev => prev && { ...prev, target: () => cardOf(prev.id) });
    const heldBlock = held && blocks.find(b => b.id === held.id);
    if (held && !heldBlock) setHeld(null);

    const handleDragEnd = (event: DragEndEvent) => {
        letGo();
        const { active, over } = event;
        if (!over) return;

        const block = blocks.find(b => b.id === active.id);
        if (!block) return;

        const parts = (over.id as string).split('-');
        const dayIndex = parseInt(parts[1]);
        const hour = parseInt(parts[2]);
        const targetDate = format(days[dayIndex], 'yyyy-MM-dd');

        const activeRect = active.rect.current.translated;
        if (!activeRect) return;

        const duration = lengthOf(block);
        const startTotalMinutes = dropTime(hour, startEdge(activeRect, active.data.current as HeldBlock) - over.rect.top, size, duration);
        // Minutes of the day and not Date objects: those rolled past midnight, to an end before the start
        const endTotalMinutes = Math.min(23 * 60 + 59, startTotalMinutes + duration);
        const toHHMM = (totalMinutes: number) =>
            `${Math.floor(totalMinutes / 60).toString().padStart(2, '0')}:${(totalMinutes % 60).toString().padStart(2, '0')}`;
        const targetStart = toHHMM(startTotalMinutes);
        const targetEnd = toHHMM(endTotalMinutes);

        // Skip if the block would land back in the exact slot it started
        // in — `active.id !== over.id` used to guard this but can never be
        // false (a block id and a "cell-x-y" id never match), so it never
        // actually caught a no-op drop and fired an unnecessary API call.
        if (block.date === targetDate && block.start_time?.slice(0, 5) === targetStart) return;

        onBlockMove(active.id as string, targetDate, targetStart, targetEnd);
    };

    const collisionDetection = useMemo(() => startingHour(size, () => {
        const grid = gridRef.current;
        if (!grid) return null;
        const names = grid.querySelector('[data-day-names]')?.getBoundingClientRect().bottom;
        const { top, bottom } = grid.getBoundingClientRect();
        return { top: names ?? top, bottom };
    }), [size]);

    // MouseSensor (not PointerSensor) alongside TouchSensor: PointerSensor
    // also fires for touch pointer events, which raced against TouchSensor's
    // 250ms long-press delay and could win the "is this a drag or a scroll"
    // decision — causing accidental drags when a user tried to scroll the
    // grid on mobile. Splitting mouse and touch onto dedicated sensors
    // removes that race entirely.
    const sensors = useSensors(
        useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } })
    );

    return (
        <DndContext onDragStart={handleDragStart} onDragEnd={handleDragEnd} onDragCancel={letGo} sensors={sensors} collisionDetection={collisionDetection} autoScroll={isPhone ? SLOW_SCROLL : true}>
            <div className={cn("h-full relative no-scrollbar overscroll-contain [-webkit-overflow-scrolling:touch] [touch-action:pan-x_pan-y] max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden", viewMode === 'day' ? "overflow-y-auto overflow-x-hidden" : "overflow-auto")} ref={gridRef}
                onPointerDownCapture={keepPointer} onPointerMoveCapture={keepPointer}
                onScroll={e => { hourAtTop.current = e.currentTarget.scrollTop / cellHeight; }}>
                <div className="calendar-galaxy-bg themed:hidden" />

                {isPhone ? <PhoneDays days={days} blocks={blocks} isWeek={viewMode === 'week'} loadPhase={loadPhase} /> : (
                /* Day Headers. As wide as the days in a theme, or blocks show beside it when it scrolls sideways. */
                <div data-day-names className="sticky top-0 z-20 themed:w-max themed:min-w-full flex border-b border-[var(--glass-border)] bg-[var(--color-bg-primary)] shadow-lg">
                    <div className="w-14 shrink-0 sticky left-0 z-30 bg-[var(--color-bg-primary)] border-r border-[var(--glass-border)]" />
                    {days.map((day, i) => {
                        const isToday = isSameDay(day, new Date());
                        const dayStr = format(day, 'yyyy-MM-dd');
                        const dayBlocks = blocks.filter(b => b.date === dayStr);
                        const done = dayBlocks.filter(b => b.status === 'done').length;
                        return (
                            <div key={i} className={cn(
                                "flex-1 text-center py-3 border-r border-[var(--glass-border)] last:border-r-0 transition-colors relative",
                                viewMode === 'day' ? 'min-w-0 max-w-full' : 'min-w-[110px]'
                            )}>
                                <div className="flex flex-col items-center gap-1">
                                    <div className={cn(
                                        "text-[10px] uppercase font-bold tracking-widest",
                                        isToday ? "text-orange-800 dark:text-orange-400 themed:text-[var(--text-primary)]" : "text-[var(--text-tertiary)]"
                                    )}>
                                        {format(day, 'EEE')}
                                    </div>
                                    <div className={cn(
                                        "w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all shadow-inner",
                                        isToday ? "bg-gradient-to-tr from-[var(--color-primary-fill)] to-purple-600 dark:from-orange-500/80 dark:to-purple-500/80 text-white dark:text-[var(--text-primary)] backdrop-blur-md border border-white/40 dark:border-white/30 shadow-[0_0_15px_rgba(249,115,22,0.4)] themed:bg-none themed:bg-[var(--cal-chosen)] themed:text-[var(--cal-chosen-text)] themed:border-[var(--bubble-line)] themed:shadow-none" : "text-[var(--text-secondary)] hover:bg-[var(--glass-bg)]"
                                    )}>
                                        {format(day, 'd')}
                                    </div>
                                    {isWaiting && <div className={cn('text-[9px] font-mono', skeletonLook(loadPhase, true))}>0/0</div>}
                                    {!isWaiting && dayBlocks.length > 0 && (
                                        <div className="text-[9px] text-[var(--text-tertiary)] font-mono">
                                            <span className={done === dayBlocks.length ? "text-emerald-800 dark:text-emerald-400/80 dark:drop-shadow-[0_0_5px_rgba(52,211,153,0.5)] themed:text-[var(--text-primary)] themed:drop-shadow-none" : ""}>
                                                {done}/{dayBlocks.length}
                                            </span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
                )}

                {/* Grid Body */}
                <div
                    // In a theme and on a phone nothing in here comes over the day names
                    className="flex relative themed:isolate themed:w-max themed:min-w-full max-md:isolate max-md:w-max max-md:min-w-full"
                    style={{ minHeight: HOURS.length * cellHeight }}
                    aria-busy={planningPhase ? 'true' : undefined}
                >
                    {planningPhase && (
                        <span className="sr-only" role="status" aria-live="polite">
                            {planningPhase === 'applying' ? 'Applying your plan' : 'Generating your week'}
                        </span>
                    )}

                    {/* Time Column */}
                    <div className="shrink-0 sticky left-0 z-10 themed:z-40 max-md:z-40 bg-[var(--color-bg-primary)] border-r border-[var(--glass-border)]" style={{ ...room, width: size.hours }}>
                        {HOURS.map(h => (
                            <div key={h} className="border-b border-dashed border-[var(--glass-border)] text-[10px] text-[var(--text-tertiary)] text-right pr-2 max-md:pr-1 pt-1 font-mono"
                                style={{ height: cellHeight }}>
                                {h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`}
                            </div>
                        ))}
                        {isPhone && nowDayIndex >= 0 && (
                            <div
                                className="absolute left-0 right-1.5 py-0.5 text-right text-[10px] leading-[13px] font-bold tracking-tight tabular-nums whitespace-nowrap rounded bg-[var(--color-bg-primary)] text-orange-700 dark:text-orange-400 themed:text-[var(--text-primary)]"
                                style={{ top: size.room + nowTop, transform: 'translateY(-50%)' }}
                            >
                                {format(new Date(), 'H:mm')}
                                {viewMode === 'day' && <span aria-hidden="true" className={cn(NOW_DOT, 'absolute left-full w-2 h-2 ml-0.5 top-1/2 -translate-y-1/2')} />}
                            </div>
                        )}
                    </div>

                    {/* Day Columns */}
                    {days.map((day, dayIndex) => {
                        const dayStr = format(day, 'yyyy-MM-dd');
                        const dayBlocks = blocks.filter(b => b.date === dayStr);
                        const layoutMap = dayLayouts.get(dayIndex) || new Map();
                        const isToday = isSameDay(day, new Date());
                        const isPast = day < new Date(new Date().setHours(0,0,0,0));

                        return (
                            <div key={dayIndex} className={cn(
                                "flex-1 border-r border-[var(--glass-border)] themed:border-[var(--cal-grid)] last:border-r-0 relative transition-colors",
                                viewMode === 'day' && 'min-w-0 max-w-full',
                                isToday && "bg-[var(--glass-bg)] themed:bg-transparent",
                                isToday && viewMode === 'week' && "themed:bg-[var(--cal-today)]",
                                isPast && "bg-[var(--glass-bg)] dark:opacity-80 themed:bg-transparent themed:opacity-100"
                            )} style={{ ...room, backgroundImage: night, minWidth: viewMode === 'day' ? undefined : size.day }}>
                              <div className="relative">
                                {/* Hour Droppables */}
                                {HOURS.map(h => (
                                    <DroppableHour
                                        key={h}
                                        dayIndex={dayIndex}
                                        hour={h}
                                        size={size}
                                        onClick={() => onCellClick?.(format(day, 'yyyy-MM-dd'), h)}
                                    />
                                ))}

                                {(isWaiting || loadPhase === 'fading') && (
                                    <div aria-hidden="true" className={cn('absolute inset-0 pointer-events-none', skeletonLook(loadPhase))}>
                                        {STAND_INS.map(([hour, length]) => (
                                            <SkeletonCard
                                                key={hour}
                                                className="skeleton-bar absolute border-0 rounded-lg"
                                                style={{ ...placeAcross({ colIndex: 0, totalCols: 1 }, viewMode === 'day'), top: hour * cellHeight, height: length * cellHeight - 1 }}
                                            />
                                        ))}
                                    </div>
                                )}

                                {/* On a phone the line for now is under the blocks, and each of them draws its own piece of it, under its text */}
                                {isPhone && dayIndex === nowDayIndex && (
                                    <>
                                        <div aria-hidden="true" className={cn('absolute inset-x-0', NOW_LINE)} style={{ top: nowTop - 1 }} />
                                        {/* A single day is right beside the hours, which lie over it. They have the dot then */}
                                        {viewMode === 'week' && <div aria-hidden="true" className={cn(NOW_DOT, 'absolute z-30 left-0 w-2 h-2 -ml-1')} style={{ top: nowTop - 4 }} />}
                                    </>
                                )}

                                {/* Block Overlays */}
                                {!isWaiting && dayBlocks.map((block, index) => {
                                    const layout = layoutMap.get(block.id);
                                    if (!layout) return null;
                                    // §2: while planning, the goal blocks in
                                    // flux give way to ghosts; the fixed
                                    // scaffolding stays rendered for real,
                                    // dimmed, because it genuinely survives.
                                    if (planningPhase && !isFixedScaffolding(block)) return null;
                                    const adjustedLayout = {
                                        ...layout,
                                        top: layout.top - (FIRST_HOUR * cellHeight)
                                    };
                                    const travel = dayTravel.get(dayIndex)?.get(block.id) || NO_TRAVEL;
                                    const card = (
                                        <BlockCard
                                            key={block.id}
                                            block={block}
                                            travel={travel}
                                            layout={adjustedLayout}
                                            // The inspector can't see neighbouring anchors, so
                                            // hand it the day-resolved travel with the block.
                                            onClick={() => onBlockSelect(isAnchorBlock(block) ? { ...block, resolved_travel: travel } : block)}
                                            isDayView={viewMode === 'day'}
                                            size={size}
                                            index={index}
                                            held={held?.id !== block.id ? null : held?.target ? 'landing' : 'held'}
                                            nowTop={isPhone && dayIndex === nowDayIndex ? nowTop : undefined}
                                        />
                                    );
                                    // Only wrapped while planning. `display:
                                    // contents` keeps the card's absolute
                                    // positioning resolving against the day
                                    // column, and leaving the idle path
                                    // completely untouched avoids putting a
                                    // structural change anywhere near
                                    // drag-and-drop for no reason.
                                    return planningPhase ? (
                                        <div key={block.id} className="contents plan-scaffold-dim">{card}</div>
                                    ) : card;
                                })}

                                {/* §2/§3: the ghost layer. Same stacking
                                    context as BlockCard, pointer-events: none,
                                    and rendered WITHOUT unmounting the grid —
                                    unmounting loses scroll position, which is
                                    exactly where the user is looking. */}
                                {(ghostsByDay.get(dayIndex) || []).map(({ key, block, layout }, gi) => {
                                    const colors = getBlockColors(block);
                                    return (
                                        <div
                                            key={key}
                                            className="absolute pointer-events-none z-20 plan-ghost"
                                            style={{
                                                top: layout.top,
                                                height: heightOf(layout, size),
                                                ...placeAcross(layout, viewMode === 'day'),
                                                // §5: sweep Monday → Sunday so it
                                                // reads as progress, not a stuck screen.
                                                animationDelay: `${dayIndex * 60 + gi * 30}ms`,
                                            }}
                                        >
                                            <div className={cn(
                                                'relative w-full h-full rounded-lg overflow-hidden skeleton-shimmer',
                                                colors.border,
                                                colors.bg,
                                            )}>
                                                {/* §2: pillar colour at low opacity. A week of grey
                                                    boxes would lose exactly the information this
                                                    change exists to add — a Gym ghost must still
                                                    read as a body block. */}
                                                <div className={cn('absolute inset-0 opacity-[0.18]', colors.dot)} />
                                                <div className={cn('absolute left-0 top-0 bottom-0 w-[3px] opacity-60', colors.dot)} />
                                                {block.title ? (
                                                    <div className="relative px-2 py-1 max-md:py-0 text-[10px] font-semibold text-[var(--text-secondary)] truncate opacity-80 themed:opacity-100">
                                                        {block.title}
                                                    </div>
                                                ) : (
                                                    <div className={cn('relative m-2 h-2 w-2/3 rounded opacity-30', colors.dot)} />
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}

                                {/* Current Time Line — gradient */}
                                {!isPhone && dayIndex === nowDayIndex && (
                                    <div
                                        className="absolute right-0 z-30 themed:z-auto pointer-events-none flex items-center"
                                        // The middle of the line, which is as high as its dot or the time beside it
                                        style={{ top: nowTop - 6, left: -size.hours }}
                                    >
                                        {/* In a theme it is on a colour of its own, and stays with the hours when the week goes sideways */}
                                        <div style={{ width: size.hours }} className="text-[10px] text-orange-600 dark:text-orange-400 font-bold text-right pr-2 shrink-0 drop-shadow-[0_0_8px_rgba(251,146,60,0.8)] themed:sticky themed:left-0 themed:z-50 themed:text-[var(--cal-now)] themed:drop-shadow-none">
                                            <span className="themed:px-1 themed:py-0.5 themed:rounded themed:bg-[var(--color-bg-primary)]">{format(new Date(), 'HH:mm')}</span>
                                        </div>
                                        <div className="flex-1 relative themed:z-30 flex items-center">
                                            <div className={NOW_DOT} />
                                            <div className={cn('flex-1', NOW_LINE)} />
                                        </div>
                                    </div>
                                )}
                              </div>
                            </div>
                        );
                    })}
                </div>
            </div>
            {held && heldBlock && (
                <HeldBlockCard
                    key={held.id}
                    {...held}
                    pointer={pointer}
                    onLanded={() => setHeld(null)}
                    className={cn(lookOf(heldBlock, partsOf(heldBlock, held.travel, held.layout, size), size),
                        'shadow-[0_20px_40px_rgba(249,115,22,0.4)] ring-2 ring-orange-400/80 themed:shadow-xl themed:ring-[var(--chat-ring)]')}
                >
                    <BlockFace block={heldBlock} travel={held.travel} layout={held.layout} isDayView={viewMode === 'day'} size={size} />
                </HeldBlockCard>
            )}
        </DndContext>
    );
}

/** One hour of a day. On a phone a tap on it does nothing: there blocks are added through the coach. */
function DroppableHour({ dayIndex, hour, size, onClick }: { dayIndex: number; hour: number; size: GridSize; onClick: () => void }) {
    const { setNodeRef, isOver } = useDroppable({ id: `cell-${dayIndex}-${hour}` });
    return (
        <div
            ref={setNodeRef}
            onClick={size.isPhone ? undefined : onClick}
            className={cn(
                "border-b border-dashed border-[var(--glass-border)] dark:border-white/[0.03] themed:border-[var(--cal-grid)] transition-colors",
                !size.isPhone && 'cursor-pointer group',
                isOver ? "bg-purple-500/20 border-l-2 border-purple-400/60 shadow-[inset_0_0_20px_rgba(168,85,247,0.15)] themed:bg-[var(--cal-chosen)] themed:border-l-[var(--chat-ring)] themed:shadow-none" : !size.isPhone && "hover:bg-[var(--glass-bg)] themed:hover:bg-[var(--color-bg-primary)]"
            )}
            style={{ height: size.hour }}
        >
            {!size.isPhone && <div className="opacity-0 group-hover:opacity-100 flex items-center justify-center h-full transition-opacity">
                <Plus className="w-3 h-3 text-[var(--text-tertiary)] themed:rounded-full themed:bg-[var(--color-bg-primary)] themed:shadow-[0_0_0_4px_var(--color-bg-primary)]" />
            </div>}
        </div>
    );
}

const NOW_DOT = 'w-3 h-3 rounded-full bg-orange-500 dark:bg-orange-400 animate-pulse shadow-[0_0_15px_rgba(251,146,60,0.8)] -ml-1.5 shrink-0 themed:bg-[var(--cal-now)] themed:shadow-none themed:animate-none';
const NOW_LINE = 'h-[2px] bg-gradient-to-r from-orange-600 dark:from-orange-500 via-[#d90479] to-purple-500 shadow-[0_0_15px_rgba(249,115,22,0.5)] themed:bg-none themed:bg-[var(--cal-now)] themed:shadow-none';

/** A block that is held or on its way to its place, and what is needed to draw it. */
interface Held {
    id: string;
    layout: LayoutBlock;
    travel: Travel;
    from: Place;
    grabbedAt: Point;
    look: HTMLElement | null;
    target: (() => HTMLElement | null) | null;
}

interface CardProps {
    block: any;
    travel: Travel;
    layout: LayoutBlock;
    isDayView: boolean;
    size: GridSize;
}

/** How high a block is drawn, and its travel and itself in that. */
function partsOf(block: any, resolvedTravel: Travel, layout: LayoutBlock, size: GridSize) {
    // Travel bands (day-resolved): the layout already spans the travel-inclusive
    // range. A merged band between two anchors belongs to one of them only, so
    // it is drawn once.
    const travel = blockDisplayRange(block, resolvedTravel);
    const height = heightOf(layout, size);
    const before = (travel.before / 60) * size.hour;
    const after = (travel.after / 60) * size.hour;
    return { travel, height, before, after, body: height - before - after };
}

/** On a phone the travel is a strip that the page shines through, and the block itself lies on it. */
const SEE_THROUGH = 'bg-[color-mix(in_srgb,var(--cal-block)_55%,transparent)]';
const surfaceOf = (block: any) => {
    const { bg, border, borderWidth, glow } = getBlockColors(block);
    return cn(bg, border, borderWidth, glow);
};

const hasStrip = ({ travel }: Pick<ReturnType<typeof partsOf>, 'travel'>) => travel.before > 0 || travel.after > 0;

const lookOf = (block: any, parts: ReturnType<typeof partsOf>, size: GridSize) => {
    return cn(
        // Isolated: a short block runs on under the next. No blur: a week has a hundred of them, and nothing shows through
        "rounded-xl overflow-hidden flex flex-col isolate shadow-lg",
        size.isPhone && hasStrip(parts) ? SEE_THROUGH : surfaceOf(block),
        STATUS_STYLES[block.status] || '',
        // A long press moves it, so it selects nothing
        size.isPhone && 'select-none [-webkit-touch-callout:none]',
        size.isPhone && (parts.body < 24 ? 'rounded-[5px]' : 'rounded-lg')
    );
};

interface BlockCardProps extends CardProps {
    onClick: () => void;
    index?: number;
    held: 'held' | 'landing' | null;
    /** Where the line for now is on its day, when the block draws a piece of it. */
    nowTop?: number;
}

function BlockCard({ onClick, index = 0, held, nowTop, ...card }: BlockCardProps) {
    const { block, layout, isDayView, size } = card;
    const parts = partsOf(block, card.travel, layout, size);
    const { height, before } = parts;

    const isFixed = block.is_locked || block.block_type === 'anchor' || block.block_type === 'meal' || block.block_type === 'sleep';
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: block.id,
        data: { length: lengthOf(block), height, before } satisfies HeldBlock,
        disabled: isFixed
    });
    const shake = useShake(size.isPhone && isFixed);
    const nowInside = nowTop === undefined ? -1 : nowTop - layout.top;

    /** In a picture it is there at once. */
    const isStill = useContext(Still);
    const animatingBlocks = usePremiumCalendar(state => state.animatingBlocks);
    const animBlock = animatingBlocks.find(b => b.id === block.id);
    /** The animation whose waiting time is over. Until then the block stays hidden. */
    const [shown, setShown] = useState(() => (animBlock && Date.now() >= animBlock.showAfter ? animBlock : null));
    const isHidden = !!animBlock && shown !== animBlock;

    useEffect(() => {
        if (!animBlock) return;
        const timer = setTimeout(() => setShown(animBlock), Math.max(0, animBlock.showAfter - Date.now()));
        return () => clearTimeout(timer);
    }, [animBlock]);

    return (
        <motion.div
            ref={setNodeRef}
            data-block-id={block.id}
            // On its way to this place: it is there at once, and seen when the moving one has arrived
            initial={held === 'landing' || isStill ? false : isHidden ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
            // Held, this is only the mark of where it came from. The one that moves is `HeldBlockCard`
            animate={isHidden ? { opacity: 0 } : { opacity: held === 'held' ? 0.35 : 1, scale: 1 }}
            transition={held ? { duration: 0 } : { type: 'spring', stiffness: 400, damping: 30, delay: isHidden ? 0 : index * 0.05 }}
            style={{
                top: `${layout.top}px`,
                height: `${height}px`,
                ...placeAcross(layout, isDayView),
                ...(held === 'landing' && { visibility: 'hidden', transition: 'none' }),
            }}
            {...listeners}
            {...shake}
            {...attributes}
            onClick={() => { if (!isDragging) onClick(); }}
            onKeyDown={e => {
                if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                e.preventDefault();
                onClick();
            }}
            className={cn(
                lookOf(block, parts, size),
                "absolute cursor-pointer touch-manipulation",
                // Not opacity: framer-motion fades the block in, and a transition on top fades it in twice.
                // Not visibility either, or it is gone for a moment when the moving one has arrived
                "[transition-property:all,opacity,visibility] [transition-duration:300ms,0s,0s] ease-in-out hover:scale-[1.03] hover:z-20 group",
                !held && getBlockColors(block).edge,
            )}
        >
            {nowInside > 0 && nowInside < height && (
                <div aria-hidden="true" className={cn('absolute inset-x-0 z-10', NOW_LINE)}
                    // Less half of itself, and the border of the block where that is around all of it
                    style={{ top: nowInside - (hasStrip(parts) ? 1 : 2) }} />
            )}
            <BlockFace {...card} />
        </motion.div>
    );
}

/** What stands in a block. */
function BlockFace({ block, travel: resolvedTravel, layout, isDayView, size }: CardProps) {
    const colors = getBlockColors(block);
    const isDone = block.status === 'done';
    const isMissed = block.status === 'missed' || block.status === 'cancelled';
    const { travel, before: beforePx, after: afterPx, body: bodyHeight } = partsOf(block, resolvedTravel, layout, size);

    // Only once the goal itself is here: no guess in the meantime
    const importance = block.goal_id && block.goal ? importanceOf(block.goal) : null;
    const view = isDayView ? 'day' : 'week';
    const { left, top, from } = PRIORITY_PLACE[view];
    const isLow = bodyHeight < from;

    return (
        <>
            {travel.before > 0 && <TravelBand edge="before" mins={travel.before} heightPx={beforePx} isDayView={isDayView} isPhone={size.isPhone} dotClass={colors.dot} />}
            {size.isPhone ? (
                <PhoneBlock surface={hasStrip({ travel }) ? cn('rounded-lg', surfaceOf(block)) : undefined} block={block} importance={importance} height={bodyHeight} isDayView={isDayView} colors={colors} isDone={isDone} isMissed={isMissed} />
            ) : (
            <div className={cn("p-2.5 flex-1 min-h-0 flex flex-col relative z-10", isDayView && "pl-5")}>
                {importance && (
                    <PriorityMark
                        importance={importance}
                        color="currentColor"
                        size={isLow ? `${view}Low` : view}
                        // In the padding, so the title does not move, and faded where the title is
                        className={cn("absolute", isLow && "-translate-y-1/2", colors.text, fadedMark(isDone, isMissed))}
                        style={{ left, top: isLow ? '50%' : top }}
                    />
                )}
                <div className="flex items-start justify-between gap-1.5">
                    <span className={cn(
                        "text-[12px] font-bold leading-tight tracking-tight flex-1",
                        isDayView ? "text-[13px]" : "",
                        colors.text,
                        isMissed && "line-through dark:opacity-70 themed:opacity-100"
                    )}>
                        {block.title || block.context || 'Untitled'}
                    </span>
                    {isDone && <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 themed:text-[var(--cal-tick)] shrink-0" />}
                    {(block.block_type === 'anchor' || block.block_type === 'meal') && <Lock className={cn("w-3 h-3 shrink-0", colors.metaText)} />}
                </div>

                {/* Time display — always show in day view, or when block is tall enough */}
                {(isDayView || bodyHeight > 35) && (
                    <div className="text-[10px] font-mono mt-0.5 text-[var(--cal-time)]">
                        {block.start_time?.slice(0, 5)} - {block.end_time?.slice(0, 5)}
                    </div>
                )}

                {bodyHeight > 60 && (
                    <div className="mt-auto pt-1 flex items-center justify-between border-t border-[var(--glass-border)]">
                        <div className="flex items-center gap-1.5 min-w-0">
                            <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", colors.dot)} aria-hidden="true" />
                            <div className={cn("text-[9px] font-bold uppercase tracking-wider truncate", colors.metaText)}>
                                {block.goal?.category || block.goal?.pillar || block.pillar || block.block_type || 'general'}
                            </div>
                        </div>
                        {isDone && (
                            <div className="text-[9px] text-emerald-800 dark:text-emerald-400/60 themed:text-[var(--text-tertiary)] font-bold">DONE</div>
                        )}
                    </div>
                )}
            </div>
            )}
            {travel.after > 0 && <TravelBand edge="after" mins={travel.after} heightPx={afterPx} isDayView={isDayView} isPhone={size.isPhone} dotClass={colors.dot} />}
        </>
    );
}

/**
 * Leading/trailing travel segment of an anchor: same card surface, quieter
 * tint and dimmed text — part of the anchor, but not the anchor itself. Short
 * bands (e.g. 5 min) render as a bare shaded strip so text never overflows.
 */
function TravelBand({ edge, mins, heightPx, isDayView, isPhone, dotClass }: { edge: 'before' | 'after'; mins: number; heightPx: number; isDayView: boolean; isPhone: boolean; dotClass: string }) {
    if (isPhone) return <span className="block shrink-0" style={{ height: heightPx }}><span className="sr-only">Travel {mins} minutes {edge === 'before' ? 'there' : 'back'}. </span></span>;
    const showLabel = heightPx >= 16;
    return (
        <div
            className={cn(
                'relative shrink-0 overflow-hidden border-dashed border-[var(--cal-line)]',
                edge === 'before' ? 'border-b' : 'border-t'
            )}
            style={{ height: heightPx }}
            title={`Travel ${edge === 'before' ? 'there' : 'back'} · ${mins} min`}
        >
            <div className={cn('absolute inset-0 opacity-[0.07] dark:opacity-[0.10]', dotClass)} aria-hidden="true" />
            {showLabel ? (
                <div className={cn("relative h-full flex items-center px-2.5 text-[9px] leading-none font-semibold uppercase tracking-wider text-[var(--cal-travel)] truncate", isDayView && "pl-5")}>
                    <span>Travel · {mins}m</span>
                </div>
            ) : (
                <span className="sr-only">Travel {mins} minutes</span>
            )}
        </div>
    );
}
