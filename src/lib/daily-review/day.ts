import { isComplete, isEligible, isScored, type BlockLike } from '@/lib/chain/chain-service';
import { dayCompletion, isPending } from '@/lib/chain/completion';
import { computeMetrics, durationMinutes } from '@/lib/chain/week-stats';
import { isImmutableTarget } from '@/lib/coach/block-resolver';
import { canBeRescheduled, mostImportantFirst, type GoalRow } from '@/lib/coach/reschedule-missed';
import { importanceOf, type Importance } from '@/lib/goals/importance';
import { wasMovedFrom } from '@/lib/calendar/rescheduled';
import { lengthText, weekdayOf } from './text';

/** What has to be read of a block to review its day. */
export const DAY_BLOCK_FIELDS = 'id, date, start_time, end_time, status, block_type, pillar, goal_id, title, context, commitment_id';

export interface DayBlock extends BlockLike {
    id: string; date: string; start_time: string; end_time: string
    context?: string | null; commitment_id?: string | null; meta?: unknown
}
export interface ReviewGoal extends GoalRow { title?: string | null; category?: string | null }

/** What shows how important something missed was. Both null for a block without a goal. */
export interface MissedGoalInfo { importance: Importance | null; pillar: string | null }

export interface MissedRow extends MissedGoalInfo {
    id: string;
    title: string;
    start: string;
    end: string;
}

export interface DayReview {
    date: string;
    weekday: string;
    /** Nothing was on that day, apart from sleep, meals and other fixed parts. */
    empty: boolean;
    /** Goal blocks, counted as the weekly review does. */
    done: number;
    total: number;
    doneMinutes: number;
    missedMinutes: number;
    wins: string[];
    /** `movedTo` is the day it was put on instead. It counts there, and no longer in the figures of this one. */
    losses: ({ title: string; minutes: number; movedTo?: string } & MissedGoalInfo)[];
    /** Missed or never marked, and movable. Most important first. */
    reschedule: MissedRow[];
    /** How many of those are in `total`. */
    rescheduleCounted: number;
}

const WINS = 5;

/** A goal made in the New Goal window has only a `category` until it is edited. 'future' is an old name of craft. */
export function goalInfo(goal: Pick<ReviewGoal, 'importance' | 'priority' | 'pillar' | 'category'> | undefined): MissedGoalInfo {
    if (!goal) return { importance: null, pillar: null };
    const pillar = goal.pillar || goal.category || null;
    return { importance: importanceOf(goal), pillar: pillar === 'future' ? 'craft' : pillar };
}

/**
 * One day in review. The daily review shows it, and the weekly review shows seven, so
 * they cannot differ. Only facts from the calendar. `today` decides what is still to come. `rescheduled` are blocks that
 * were given another day: what was missed on this one is not in `blocks` any more.
 */
export function reviewDay(date: string, blocks: DayBlock[], goals: ReviewGoal[], today: string, streak = 0, rescheduled: DayBlock[] = []): DayReview {
    const moved = rescheduled.filter(b => wasMovedFrom(b, date));
    const ofDay = blocks.filter(b => b.date === date);
    const goalOf = (b: DayBlock) => goals.find(g => g.id === b.goal_id);
    const blockName = (b: DayBlock) => b.title || b.context || 'Untitled block';
    const isDue = (b: DayBlock) => date <= today && !isPending(b, today);

    /** One line per goal, or per name where there is no goal, in the order given. */
    const perGoal = (list: DayBlock[], areMoved = false) => {
        const lines = new Map<string, DayReview['losses'][number]>();
        for (const b of list) {
            const key = `${b.goal_id || `name:${blockName(b).trim().toLowerCase()}`}${areMoved ? ` ${b.date}` : ''}`;
            const line = lines.get(key) ?? { title: goalOf(b)?.title || blockName(b), minutes: 0, ...goalInfo(goalOf(b)), ...(areMoved && { movedTo: b.date }) };
            lines.set(key, { ...line, minutes: line.minutes + durationMinutes(b) });
        }
        return [...lines.values()];
    };

    const counted = ofDay.filter(isEligible);
    const { total, complete } = dayCompletion(date, ofDay, today);
    const { completedMinutes, skippedMinutes } = computeMetrics(ofDay, [], today);

    const movable = mostImportantFirst(ofDay.filter(b => isDue(b) && canBeRescheduled(b)), goals);
    const missed = mostImportantFirst(
        ofDay.filter(b => isDue(b) && (isScored(b) ? isEligible(b) && !isComplete(b) : canBeRescheduled(b))),
        goals,
    );

    const isHigh = (b: DayBlock) => { const goal = goalOf(b); return !!goal && importanceOf(goal) === 'high'; };
    const high = counted.filter(isHigh);
    const facts = [
        total > 0 && complete === total && moved.length === 0 && 'Everything done.',
        high.length > 0 && high.every(isComplete) && !moved.some(isHigh) && 'Every high-priority block done.',
        streak >= 2 && `${streak} days in a row`,
    ].filter((fact): fact is string => !!fact);
    const finished = perGoal(mostImportantFirst(counted.filter(isComplete), goals))
        .map(line => `${line.title}, ${lengthText(line.minutes)}`);

    return {
        date,
        weekday: weekdayOf(date),
        empty: moved.length === 0 && !ofDay.some(b => isScored(b) || (!isImmutableTarget(b) && !b.commitment_id && b.status !== 'cancelled')),
        done: complete,
        total,
        doneMinutes: completedMinutes,
        missedMinutes: skippedMinutes,
        wins: [...finished.slice(0, WINS - facts.length), ...facts],
        losses: [...perGoal(missed), ...perGoal(mostImportantFirst(moved, goals), true)],
        rescheduleCounted: movable.filter(isEligible).length,
        reschedule: movable.map(b => ({
            id: b.id, title: blockName(b), ...goalInfo(goalOf(b)),
            start: b.start_time.slice(0, 5), end: b.end_time.slice(0, 5),
        })),
    };
}
