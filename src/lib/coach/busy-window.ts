import { blockContainsTime, extractSourceTimes, isDestinationAt, resolveTargetDay } from './block-resolver';
import { splitClauses } from './clauses';
import { findTimes } from './destination';

/** Time the user said is taken: "I have a meeting at 2:30pm today". */
export interface BusyWindow {
    date: string;
    start_time: string;
    end_time: string;
}

const DEFAULT_MEETING_MINS = 60;
const DAY_MINS = 24 * 60;

const toMinutes = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + (m || 0);
};
// '24:00' keeps a window that reaches midnight later than its own start.
const toTime = (mins: number) =>
    `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

/** "From 21:00 to 1": in the evening, an end before 6 in the morning is the night after it. */
export const endsInTheNight = (start: number, end: number) => start >= 12 * 60 && end < 6 * 60;

/** End time given for something starting at `start`: "until 4", "from 2pm to 4pm", "2:30pm-4pm". */
export function statedEnd(before: string, after: string, start: number): number | null {
    // "move my 2:30pm to 6pm" says where the block goes, not when the meeting ends.
    const isRange = !/\b(?:my|the)\s*$/i.test(before);
    if (/^.*?\b(?:until|till|ends? at)\s+midnight\b/i.test(after) || (isRange && /^\s*(?:-|–|to)\s*midnight\b/i.test(after))) return DAY_MINS;
    const match = after.match(/^.*?\b(?:until|till|ends? at)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i)
        || (isRange ? after.match(/^\s*(?:-|–|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i) : null);
    if (!match) return null;

    let hour = parseInt(match[1]);
    const meridiem = match[3]?.toLowerCase();
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    let end = hour * 60 + parseInt(match[2] || '0');
    if (meridiem !== 'pm' && end <= start && endsInTheNight(start, end) && (meridiem || hour === 0 || end + 12 * 60 <= start)) return DAY_MINS;
    if (!meridiem && end <= start && hour < 12) end += 12 * 60;
    return end > start && end <= DAY_MINS ? end : null;
}

/** Length given anywhere in the message: "for 2 hours", "a 90-minute call", "half an hour". */
export function statedLength(message: string): number | null {
    if (/\bhalf an hour\b/i.test(message)) return 30;
    // "in 2 hours" and "by 30 min" are offsets, not lengths.
    const match = message.match(/(?<!\b(?:in|by)\s+)\b(\d+(?:\.\d+)?)[\s-]*(hours?|hrs?|h|minutes?|mins?|m)\b/i);
    if (match) {
        const mins = Math.round(parseFloat(match[1]) * (match[2].toLowerCase().startsWith('h') ? 60 : 1));
        return mins > 0 ? mins : null;
    }
    return /\ban hour\b/i.test(message) ? 60 : null;
}

export function getBusyWindows(
    message: string,
    target: { date: string; start_time: string; end_time: string },
    today: string
): BusyWindow[] {
    const { targetDate } = resolveTargetDay(message, today);
    const length = statedLength(message) ?? DEFAULT_MEETING_MINS;

    const spelledOut = extractSourceTimes(message);
    return [...bareWindows(message, target, today, length), ...spelledOut.flatMap(mention => {
        // A bare "2:30" has two readings; the one inside the block being moved is the one meant.
        const meant = targetDate === target.date
            ? mention.readings.filter(t => blockContainsTime(target, t))
            : [];
        const at = message.indexOf(mention.raw);
        return (meant.length > 0 ? meant : mention.readings).map(reading => {
            const start = toMinutes(reading);
            const end = statedEnd(message.slice(0, at), message.slice(at + mention.raw.length), start) ?? start + length;
            return { date: targetDate, start_time: reading, end_time: toTime(Math.min(end, DAY_MINS)) };
        });
    })];
}

/**
 * What only a reason can say: bare hours ("a call at 3", "from 2 to 4"), and windows
 * with one end ("class till 4"). Of two readings, the one in or nearest the block is meant.
 */
function bareWindows(message: string, target: { date: string; start_time: string; end_time: string }, today: string, length: number): BusyWindow[] {
    const near = toMinutes(target.start_time);
    const closest = (readings: string[]) => readings.find(t => blockContainsTime(target, t))
        ?? [...readings].sort((a, b) => {
            const cost = (t: string) => Math.abs(toMinutes(t) - near) + (toMinutes(t) < 7 * 60 ? DAY_MINS : 0);
            return cost(a) - cost(b);
        })[0];

    return splitClauses(message).filter(c => c.reason).flatMap(({ text }) => {
        const named = resolveTargetDay(text, today);
        const date = named.explicitDayFound ? named.targetDate : resolveTargetDay(message, today).targetDate;
        const spelledOut = extractSourceTimes(text);
        let covered = -1; // the end of "2 to 4" is not another meeting
        return findTimes(text).flatMap((time, i, all) => {
            if (i <= covered || spelledOut.some(s => text.indexOf(s.raw) === time.index)) return [];
            const start = toMinutes(closest(time.readings));
            const window = (from: number, to: number) => [{ date, start_time: toTime(from), end_time: toTime(Math.min(to, DAY_MINS)) }];
            const lead = text.slice(0, time.index).match(/\b(until|till|before|by|after)\s+(?:about\s+|around\s+)?$/i)?.[1].toLowerCase();
            if (lead === 'after') return window(start, DAY_MINS);
            if (lead) return i > 0 ? [] : window(0, start);
            if (isDestinationAt(text, time.index)) return [];
            const end = statedEnd(text.slice(0, time.index), text.slice(time.index + time.length), start);
            if (end && all[i + 1]) covered = i + 1;
            return window(start, end ?? start + length);
        });
    });
}
