import { blockContainsTime, extractSourceTimes, resolveTargetDay } from './block-resolver';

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

/** End time given for something starting at `start`: "until 4", "from 2pm to 4pm", "2:30pm-4pm". */
export function statedEnd(before: string, after: string, start: number): number | null {
    // "move my 2:30pm to 6pm" says where the block goes, not when the meeting ends.
    const isRange = !/\b(?:my|the)\s*$/i.test(before);
    const match = after.match(/^.*?\b(?:until|till|ends? at)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i)
        || (isRange ? after.match(/^\s*(?:-|–|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i) : null);
    if (!match) return null;

    let hour = parseInt(match[1]);
    const meridiem = match[3]?.toLowerCase();
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    let end = hour * 60 + parseInt(match[2] || '0');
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

    return extractSourceTimes(message).flatMap(mention => {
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
    });
}
