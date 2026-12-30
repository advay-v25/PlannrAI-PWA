import type { DayReview } from './day';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];

/** "45m", "1h", "1h 30m" */
export function lengthText(minutes: number): string {
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    return [h > 0 && `${h}h`, (m > 0 || h === 0) && `${m}m`].filter(Boolean).join(' ');
}

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const inWords = (n: number) => NUMBERS[n] ?? String(n);
const blocks = (n: number) => `${inWords(n)} ${n === 1 ? 'block' : 'blocks'}`;

/** The line on the card: "Wednesday: 3 of 6 done. You can reschedule the other three." */
export function promptLine({ weekday, done, total, reschedule, rescheduleCounted, losses }: DayReview): string {
    const movable = reschedule.length;
    if (total === 0) {
        const were = blocks(movable);
        return `${weekday}: ${were} did not happen. You can reschedule ${movable === 1 ? 'it' : 'them'}.`;
    }
    if (done === total && losses.length === 0) return `${weekday}: everything done.`;
    const count = `${weekday}: ${done} of ${total} done.`;
    if (movable === 0) return losses.some(l => l.movedTo) ? `${count} The rest was moved to another day.` : count;
    // Exactly the ones that were not done, not just as many
    const areTheRest = movable === total - done && rescheduleCounted === movable;
    if (done === 0 && areTheRest) return `${count} You can reschedule ${movable === 1 ? 'it' : 'them'}.`;
    return `${count} You can reschedule ${areTheRest ? `the other ${inWords(movable)}` : blocks(movable)}.`;
}
