import { isComplete, isEligible, isScored, type BlockLike } from '@/lib/chain/chain-service';
import { dayCompletion, isPending } from '@/lib/chain/completion';
import { computeMetrics, durationMinutes } from '@/lib/chain/week-stats';
import { isImmutableTarget } from '@/lib/coach/block-resolver';
import { canBeRescheduled, importanceOf, mostImportantFirst, type GoalRow, type Importance } from '@/lib/coach/reschedule-missed';

/** What has to be read of a block to review its day. */
export const DAY_BLOCK_FIELDS = 'id, date, start_time, end_time, status, block_type, pillar, goal_id, title, context, commitment_id';

export interface DayBlock extends BlockLike {
    id: string; date: string; start_time: string; end_time: string
    context?: string | null; commitment_id?: string | null
}
export interface ReviewGoal extends GoalRow { title?: string | null }

export interface MissedRow {
    id: string;
    title: string;
    /** Null for a block without a goal. */
    importance: Importance | null;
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
    losses: { title: string; minutes: number }[];
    /** Missed or never marked, and movable. Most important first. */
    reschedule: MissedRow[];
}

const WINS = 5;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];

/** "45m", "1h", "1h 30m" */
export function lengthText(minutes: number): string {
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    return [h > 0 && `${h}h`, (m > 0 || h === 0) && `${m}m`].filter(Boolean).join(' ');
}

/**
 * One day in review. The daily review shows it, and the weekly review shows seven, so
 * they cannot differ. Only facts from the calendar. `today` decides what is still to come.
 */
export function reviewDay(date: string, blocks: DayBlock[], goals: ReviewGoal[], today: string, streak = 0): DayReview {
    const ofDay = blocks.filter(b => b.date === date);
    const goalOf = (b: DayBlock) => goals.find(g => g.id === b.goal_id);
    const blockName = (b: DayBlock) => b.title || b.context || 'Untitled block';
    const isDue = (b: DayBlock) => date <= today && !isPending(b, today);

    /** One line per goal, or per name where there is no goal, in the order given. */
    const perGoal = (list: DayBlock[]) => {
        const lines = new Map<string, { title: string; minutes: number }>();
        for (const b of list) {
            const key = b.goal_id || `name:${blockName(b).trim().toLowerCase()}`;
            const line = lines.get(key) ?? { title: goalOf(b)?.title || blockName(b), minutes: 0 };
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

    const high = counted.filter(b => { const goal = goalOf(b); return goal && importanceOf(goal) === 'high'; });
    const facts = [
        total > 0 && complete === total && 'Everything done.',
        high.length > 0 && high.every(isComplete) && 'Every high-priority block done.',
        streak >= 2 && `${streak} days in a row`,
    ].filter((fact): fact is string => !!fact);
    const finished = perGoal(mostImportantFirst(counted.filter(isComplete), goals))
        .map(line => `${line.title}, ${lengthText(line.minutes)}`);

    return {
        date,
        weekday: weekdayOf(date),
        empty: !ofDay.some(b => isScored(b) || (!isImmutableTarget(b) && !b.commitment_id && b.status !== 'cancelled')),
        done: complete,
        total,
        doneMinutes: completedMinutes,
        missedMinutes: skippedMinutes,
        wins: [...finished.slice(0, WINS - facts.length), ...facts],
        losses: perGoal(missed),
        reschedule: movable.map(b => {
            const goal = goalOf(b);
            return {
                id: b.id, title: blockName(b), importance: goal ? importanceOf(goal) : null,
                start: b.start_time.slice(0, 5), end: b.end_time.slice(0, 5),
            };
        }),
    };
}
