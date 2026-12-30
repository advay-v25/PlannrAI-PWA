import { hhmm, timeAndDay, whenLabel } from '@/lib/coach/wording';
import type { CoachContext } from '@/lib/coach/context-builder';
import type { ProposedOption } from '@/types/coach-v4';
import type { BusyWindow } from '@/lib/coach/busy-window';

// ============ UTILITY FUNCTIONS ============

function timeToMinutes(time: string): number {
    const [h, m] = time.split(':').map(Number);
    return h * 60 + m;
}

function getDayOfWeek(date: string): string {
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    return days[new Date(date + 'T12:00:00').getDay()];
}

function minutesToTime(minutes: number): string {
    if (minutes === 1440) return '00:00';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

function addDays(date: string, days: number): string {
    const d = new Date(date);
    d.setDate(d.getDate() + days);
    return d.toISOString().split('T')[0];
}

function getBlockPillarAndPriority(block: any, coachCtx: CoachContext) {
    const goal = coachCtx.goals.find((g: any) => g.id === block.goal_id);
    // Goals are stored with `category` (primary) and optionally `pillar` (legacy/alternate).
    // Fall back to block-level pillar if neither is set on the goal.
    const pillar = (goal?.category || goal?.pillar || block.pillar || 'craft').toLowerCase();

    // Goals are stored with `importance` ('low'|'medium'|'high').
    // `priority` is a separate column that may hold a string or number variant.
    // Use importance first, then priority, so we always read the correct DB field.
    const rawImportance: string | number | null =
        goal?.importance ?? goal?.priority ?? null;
    let priorityVal = 2; // medium by default when importance is unknown
    if (rawImportance === 'high' || rawImportance === 3) priorityVal = 3;
    else if (rawImportance === 'low' || rawImportance === 1) priorityVal = 1;

    return { pillar, priority: rawImportance, priorityVal, goalId: block.goal_id, importanceKnown: rawImportance != null };
}

// ============ REAL SLOT FINDER ============

interface FreeSlot { start: string; end: string; duration_mins: number }

function findAvailableSlots(
    blocks: Array<{ start_time: string; end_time: string; date: string }>,
    date: string,
    minDurationMinutes: number,
    wakeTime: string,
    sleepTime: string,
    count: number = 8,
    notBeforeTime?: string,
    treatAllBlocksAsOccupied: boolean = true
): FreeSlot[] {
    const dayBlocks = blocks
        .filter(b => {
            if (b.date !== date) return false;

            if (treatAllBlocksAsOccupied) {
                const status = (b as any).status || '';
                if (status === 'missed') return false;
                return true;
            }

            const rawType = (b as any).block_type || '';
            const type = rawType.toLowerCase().trim();
            const title = ((b as any).title || '').toLowerCase().trim();
            const isLocked = (b as any).is_locked || (b as any).is_fixed;

            // Occupied if sleep, meal, anchor, buffer, wind_down, locked/fixed, or title indicates it
            const isOccupiedType = 
                type === 'sleep' ||
                type === 'meal' ||
                type === 'anchor' ||
                type === 'buffer' ||
                type === 'wind_down' ||
                title.includes('sleep') ||
                title.includes('breakfast') ||
                title.includes('lunch') ||
                title.includes('dinner') ||
                title.includes('meal') ||
                title.includes('wind down') ||
                title.includes('buffer') ||
                title.includes('work') ||
                isLocked;

            return isOccupiedType;
        })
        .sort((a, b) => timeToMinutes(a.start_time) - timeToMinutes(b.start_time));

    const wakeMin = timeToMinutes(wakeTime);
    let sleepMin = timeToMinutes(sleepTime);
    if (sleepMin <= wakeMin) sleepMin = 1440; // Bedtime at or after midnight: the day ends at midnight

    // Next quarter hour: a suggested start should not be the current minute
    const notBeforeMin = notBeforeTime ? Math.ceil(timeToMinutes(notBeforeTime) / 15) * 15 : 0;
    const results: FreeSlot[] = [];

    let cursor = Math.max(wakeMin, notBeforeMin);
    for (const block of dayBlocks) {
        const blockStart = timeToMinutes(block.start_time);
        const blockEnd = timeToMinutes(block.end_time);

        // Advance cursor past blocks that are entirely before our start
        if (blockEnd <= cursor) { 
            continue; 
        }

        const gapStart = cursor;
        const gapEnd = Math.min(Math.max(blockStart, cursor), sleepMin);
        const gapMins = gapEnd - gapStart;

        if (gapMins >= minDurationMinutes) {
            results.push({ start: minutesToTime(gapStart), end: minutesToTime(gapEnd), duration_mins: gapMins });
            if (results.length >= count) return results;
        }
        
        cursor = Math.max(cursor, blockEnd);
    }

    // Final gap before sleep
    const finalGapMins = sleepMin - cursor;
    if (finalGapMins >= minDurationMinutes) {
        results.push({ start: minutesToTime(cursor), end: minutesToTime(sleepMin), duration_mins: finalGapMins });
    }

    return results.slice(0, count);
}

const MAX_LISTED_BLOCKS = 5;

/** Ask which block the user means, listing the ones it could be. */
export function describeWhichBlock(candidates: any[], today: string): string {
    if (candidates.length === 0) return 'Which one do you mean?';
    const spansDays = new Set(candidates.map(b => b.date)).size > 1;
    const listed = candidates.slice(0, MAX_LISTED_BLOCKS).map(b =>
        `${b.title || b.context} at ${spansDays ? timeAndDay(b.date, b.start_time, today) : hhmm(b.start_time)}`);
    return `Which one, ${listed.length > 1 ? `${listed.slice(0, -1).join(', ')} or ${listed[listed.length - 1]}` : listed[0]}?`;
}

/** Say which protected block the user pointed at, instead of moving the next-best one. */
export function describeImmutableBlock(block: any, time?: string, verb: string = 'move'): string {
    const name = block.title || block.context || 'That block';
    const does = verb === 'cancel' || verb === 'replace' ? verb : verb === 'done' ? 'change' : 'move';
    const range = `${hhmm(block.start_time)} to ${hhmm(block.end_time)}`;
    if ((block.block_type || '').toLowerCase() === 'anchor') {
        return `${name}, ${range}, is a fixed commitment, so I can't ${does} it.`;
    }
    return `${time ? `At ${time} you've got ${name}` : `That's your ${name}`}, ${range}. I can't ${does} that one.`;
}

// ============ DETERMINISTIC SINGLE-BLOCK RESCHEDULE ENGINE ============
// Computes the 3 reschedule options in code (find_time / find_empty_time / find_block).
// The LLM never chooses times — so it cannot hallucinate or collide with anchors/meals/sleep.

interface ComputedReschedule {
    kind: 'today' | 'week' | 'replace';
    date: string;       // YYYY-MM-DD
    start: string;      // HH:MM
    end: string;        // HH:MM
    shrunk: boolean;    // true if we had to shorten the block to fit (min 30 min)
    replacedBlock?: any; // option 3 only
}

function getWeekDaysFrom(startDate: string): string[] {
    const days: string[] = [];
    let curr = startDate;
    for (let i = 0; i < 8; i++) {
        days.push(curr);
        if (getDayOfWeek(curr) === 'sunday') break;
        curr = addDays(curr, 1);
    }
    return days;
}

// find_empty_time for ONE day. Tries the FULL block duration in every gap first;
// only if nothing fits anywhere that day does it shrink to a smaller block (min 30 min).
// treatAll=true → every existing block (anchor/meal/sleep/buffer/goal) is occupied space.
function findSlotOnDay(
    weekBlocks: any[], date: string, duration: number,
    wakeTime: string, sleepTime: string, notBefore?: string
): { start: string; end: string; shrunk: boolean } | null {
    const full = findAvailableSlots(weekBlocks, date, duration, wakeTime, sleepTime, 8, notBefore, true);
    if (full.length > 0) {
        const s = full[0];
        return { start: s.start, end: minutesToTime(timeToMinutes(s.start) + duration), shrunk: false };
    }
    const small = findAvailableSlots(weekBlocks, date, 30, wakeTime, sleepTime, 8, notBefore, true);
    if (small.length > 0) {
        const s = small[0];
        const useDur = Math.max(30, Math.min(duration, s.duration_mins));
        if (useDur >= 30) {
            return { start: s.start, end: minutesToTime(timeToMinutes(s.start) + useDur), shrunk: useDur < duration };
        }
    }
    return null;
}

// find_block: the best LOWER-importance, same-pillar, different-goal, non-immutable block to replace.
// Two-pass: pass 1 requires strictly lower importance; pass 2 (fallback) allows any same-pillar
// different-goal block when importance is not set or all goals share the same level.
function findReplaceableBlock(
    missedBlock: any, duration: number, coachCtx: CoachContext,
    canHold: (block: any) => boolean
): any | null {
    const missedInfo = getBlockPillarAndPriority(missedBlock, coachCtx);
    const missedGoalId = missedBlock.goal_id;
    const missedTitle = (missedBlock.title || '').toLowerCase();
    const missedContext = (missedBlock.context || '').toLowerCase();
    const now = coachCtx.current;

    const seen = new Set<string>();

    const getCandidates = (requireSamePillar: boolean, allowSameGoalOrTitle: boolean = false) => {
        return [...(coachCtx.schedule.this_week || []), ...(coachCtx.schedule.today || [])].filter((b: any) => {
            if (!b.id || seen.has(b.id)) return false;
            if (b.id === missedBlock.id) return false;
            const type = (b.block_type || '').toLowerCase();
            if (['sleep', 'meal', 'wind_down', 'anchor', 'buffer', 'routine'].includes(type)) return false;
            if (b.status !== 'planned' || b.is_locked) return false;
            const calendarDate = now.calendar_date ?? now.date;
            if (b.date < calendarDate) return false;
            if (b.date === calendarDate && b.start_time <= now.time) return false;
            if (!canHold(b)) return false;
            const bInfo = getBlockPillarAndPriority(b, coachCtx);
            if (requireSamePillar && bInfo.pillar !== missedInfo.pillar) return false;
            
            if (!allowSameGoalOrTitle) {
                if (b.goal_id && b.goal_id === missedGoalId) return false;
                if ((b.title || '').toLowerCase() === missedTitle) return false;
                if ((b.context || '').toLowerCase() === missedContext) return false;
            }
            return true;
        });
    };

    const sortCandidates = (list: any[]) => list.sort((a: any, b: any) => {
        const aI = getBlockPillarAndPriority(a, coachCtx);
        const bI = getBlockPillarAndPriority(b, coachCtx);
        if (aI.priorityVal !== bI.priorityVal) return aI.priorityVal - bI.priorityVal; // lowest importance first
        const aDur = timeToMinutes(a.end_time) - timeToMinutes(a.start_time);
        const bDur = timeToMinutes(b.end_time) - timeToMinutes(b.start_time);
        const aDiff = Math.abs(aDur - duration);
        const bDiff = Math.abs(bDur - duration);
        if (aDiff !== bDiff) return aDiff - bDiff;                             // closest duration match
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        return a.start_time.localeCompare(b.start_time);
    });

    const tryFind = (requireSamePillar: boolean, allowSameGoalOrTitle: boolean = false, enforceLowerPriority: boolean = false) => {
        const baseCandidates = getCandidates(requireSamePillar, allowSameGoalOrTitle);
        
        if (enforceLowerPriority && missedInfo.importanceKnown) {
            const strictCandidates = baseCandidates.filter((b: any) => {
                const bInfo = getBlockPillarAndPriority(b, coachCtx);
                return bInfo.importanceKnown && bInfo.priorityVal < missedInfo.priorityVal;
            });
            if (strictCandidates.length > 0) {
                return sortCandidates(strictCandidates)[0];
            }
        }

        const fallback = baseCandidates.filter((b: any) => {
            if (enforceLowerPriority) {
                const bInfo = getBlockPillarAndPriority(b, coachCtx);
                if (missedInfo.importanceKnown && bInfo.importanceKnown && bInfo.priorityVal > missedInfo.priorityVal) return false;
            }
            return true;
        });
        return fallback.length > 0 ? sortCandidates(fallback)[0] : null;
    };

    // Strategy 1: Same pillar, different goal/title, lower or equal priority
    let block = tryFind(true, false, true);
    
    // Strategy 2: Any pillar, different goal/title, lower or equal priority
    if (!block) {
        seen.clear();
        block = tryFind(false, false, true);
    }
    
    // Strategy 3: Absolute Failsafe - Any pillar, any goal/title, any priority 
    // (still sorts to pick the lowest priority available)
    if (!block) {
        seen.clear();
        block = tryFind(false, true, false);
    }

    return block;
}

const MIN_SLOT_MINS = 30;

/** End of a placed block. One that runs to midnight ends at 23:59, as the planner writes it. */
function endAfter(start: string, duration: number): string {
    return minutesToTime(Math.min(timeToMinutes(start) + duration, 1439));
}

export function computeRescheduleOptions(
    missedBlock: any, duration: number, coachCtx: CoachContext,
    /** Times the user said are taken. Nothing may be placed over them. */
    busy: BusyWindow[] = []
) {
    // The morning routine belongs to the start of the day even when no block marks it
    const wakeTime = minutesToTime(
        timeToMinutes(coachCtx.user.sleep_end || '07:00') + (coachCtx.user.morning_routine_mins || 0)
    );
    const sleepTime = coachCtx.user.sleep_start || '23:00';
    const weekBlocks = [...(coachCtx.schedule.this_week || []), ...busy] as any[];
    const now = coachCtx.current;

    // §3a: log both before doing anything with them. They are derived from
    // different reference points (logical day vs wall clock) and used to
    // disagree by a day just after midnight, which is what put a "today" slot
    // on the wrong date and let it collide with an anchor it never saw.
    console.log(
        `[Coach] reschedule: current.date=${now.date} day_of_week=${now.day_of_week} ` +
        `calendar_date=${now.calendar_date ?? '(unset)'} time=${now.time} ` +
        `in_active_wake_cycle=${now.in_active_wake_cycle} | missed block on ${missedBlock?.date}`
    );
    const expectedDow = new Date(`${now.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' });
    if (expectedDow !== now.day_of_week) {
        console.error(
            `[Coach] DATE MISMATCH: current.date=${now.date} is a ${expectedDow} but ` +
            `day_of_week says ${now.day_of_week}. Reschedule dates will be wrong.`
        );
    }

    // §3b: Option 1 is anchored to the MISSED BLOCK's day, not to whichever day
    // the coach's clock resolved to — those differ during an active wake cycle,
    // and using `now.date` computed the slot against the wrong day's anchors.
    // A day that is over has no room left on it, so never before the date it really is.
    const calendarDate = now.calendar_date ?? now.date;
    const sameDayDate = missedBlock?.date > calendarDate ? missedBlock.date : calendarDate;
    const notBefore = sameDayDate === calendarDate ? now.time : undefined;

    // Largest contiguous slot, not the first one found. `findAvailableSlots`
    // returns gaps in chronological order, so taking [0] gave the earliest
    // opening (right after the morning routine) while hours sat free later.
    const largestSlotOn = (date: string, minDuration: number, notBeforeTime?: string) => {
        const slots = findAvailableSlots(weekBlocks, date, minDuration, wakeTime, sleepTime, 24, notBeforeTime, true);
        if (slots.length === 0) return null;
        return slots.reduce((best, s) => (s.duration_mins > best.duration_mins ? s : best));
    };

    // OPTION 1 — same day as the missed block, largest free slot, exact duration
    let opt1: ComputedReschedule | null = null;
    const todayBest = largestSlotOn(sameDayDate, duration, notBefore);
    if (todayBest) {
        opt1 = {
            kind: 'today', date: sameDayDate,
            start: todayBest.start,
            end: endAfter(todayBest.start, duration),
            shrunk: false,
        };
    } else {
        // Nothing holds it whole today — fall back to a shortened slot.
        const shrunk = findSlotOnDay(weekBlocks, sameDayDate, duration, wakeTime, sleepTime, notBefore);
        if (shrunk) opt1 = { kind: 'today', date: sameDayDate, ...shrunk };
    }

    // OPTION 2 — a DIFFERENT, LATER day, largest free slot on that day.
    // §3c: it must never resolve to Option 1's day.
    let opt2: ComputedReschedule | null = null;
    const laterDays = getWeekDaysFrom(addDays(sameDayDate, 1)).filter(d => d !== opt1?.date && d > sameDayDate);
    let bestLater: { date: string; slot: FreeSlot } | null = null;
    for (const d of laterDays) {
        const best = largestSlotOn(d, duration);
        if (best && (!bestLater || best.duration_mins > bestLater.slot.duration_mins)) {
            bestLater = { date: d, slot: best };
        }
    }
    if (bestLater) {
        opt2 = {
            kind: 'week', date: bestLater.date,
            start: bestLater.slot.start,
            end: endAfter(bestLater.slot.start, duration),
            shrunk: false,
        };
    } else { // only if the full block fits NOWHERE later this week, shrink (min 30)
        for (const d of laterDays) {
            const slot = findSlotOnDay(weekBlocks, d, duration, wakeTime, sleepTime);
            if (slot) { opt2 = { kind: 'week', date: d, ...slot }; break; }
        }
    }

    // OPTION 3 — replace a lower-priority block
    let opt3: ComputedReschedule | null = null;
    const lengthOf = (b: any) => timeToMinutes(b.end_time) - timeToMinutes(b.start_time);
    const canHold = (b: any) => lengthOf(b) >= MIN_SLOT_MINS && !busy.some(w =>
        w.date === b.date
        && timeToMinutes(w.start_time) < timeToMinutes(b.end_time)
        && timeToMinutes(w.end_time) > timeToMinutes(b.start_time));
    const replaceable = findReplaceableBlock(missedBlock, duration, coachCtx, canHold);
    if (replaceable) {
        const useDur = Math.min(duration, lengthOf(replaceable)); // clamp into the freed slot, never overflow
        opt3 = {
            kind: 'replace',
            date: replaceable.date,
            start: replaceable.start_time,
            end: minutesToTime(timeToMinutes(replaceable.start_time) + useDur),
            shrunk: useDur < duration,
            replacedBlock: replaceable,
        };
    }

    return { opt1, opt2, opt3 };
}

export function buildCoachOption(
    opt: ComputedReschedule, idx: number, block: any, minutes: number, today: string, recommended: boolean
): ProposedOption {
    const { date, start, end, replacedBlock } = opt;
    const title = whenLabel(date, start, today);
    const replaces = replacedBlock && (replacedBlock.title || replacedBlock.context);
    const shortened = opt.shrunk ? `${timeToMinutes(end) - timeToMinutes(start)} min instead of ${minutes}` : undefined;
    const description = [replaces && `Replaces ${replaces}`, shortened].filter(Boolean).join(', ') || undefined;
    return {
        id: `opt_${idx}`,
        title,
        description,
        replaces,
        shortened,
        impact: [title, description].filter(Boolean).join('. '),
        recommended,
        ledger: {
            // Named as the patch service's callers expect; `ops` is typed for the model's format
            ops: ([
                ...(replacedBlock ? [{ type: 'delete_block', block_id: replacedBlock.id, title: replaces }] : []),
                {
                    type: 'move_block', block_id: block.id, title: block.title || block.context,
                    new_start: hhmm(start), new_end: hhmm(end), new_date: date,
                },
            ] as any[]),
            reason: title,
        },
    };
}
