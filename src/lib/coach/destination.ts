import { DAY_WORDS, isDestinationAt, shiftDate } from './block-resolver';
import { minutesOf } from './wording';

/** Where something should go, as far as the user said. */
export interface Destination {
    date?: string;
    /** HH:MM, most literal first. A bare "6" reads as 06:00 and 18:00. */
    times?: string[];
    /** Whether `times` is the start itself, or only a limit: "after 5pm", "before noon". */
    bound?: 'at' | 'after' | 'before';
    part?: DayPart;
    /** "after dinner", "before gym" */
    near?: { side: 'after' | 'before'; name: string };
    /** Minutes from where it is now: "an hour later", "30 min earlier" */
    shift?: number;
}

export type DayPart = 'morning' | 'afternoon' | 'evening';
export const DAY_PARTS: Record<DayPart, [number, number]> = {
    morning: [0, 12 * 60], afternoon: [12 * 60, 17 * 60], evening: [17 * 60, 24 * 60],
};
export const partOf = (time: string): DayPart => {
    const m = minutesOf(time);
    return m < DAY_PARTS.morning[1] ? 'morning' : m < DAY_PARTS.afternoon[1] ? 'afternoon' : 'evening';
};

interface Clock {
    /** The coach's day. "Tomorrow" is the day after it. */
    today: string;
    /** The date on the user's phone. After midnight, "today at 19:00" can only mean this one. */
    calendarDate: string;
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, half: 0.5 };
const pad = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

/** The coming day of that name. Said on a Thursday, "Thursday" is a week away. */
function comingWeekday(name: string, today: string): string {
    const from = new Date(`${today}T12:00:00Z`).getUTCDay();
    return shiftDate(today, ((WEEKDAYS.indexOf(name) - from + 6) % 7) + 1);
}

function dateOf(word: string, { today, calendarDate }: Clock): string | null {
    const w = word.toLowerCase();
    if (/^(today|tonight|this )/.test(w)) return calendarDate;
    if (w === 'tomorrow') return shiftDate(today, 1);
    const weekday = w.replace(/^next\s+/, '');
    return WEEKDAYS.includes(weekday) ? comingWeekday(weekday, today) : null;
}

interface TimeMention { index: number; length: number; readings: string[] }

/** Clock times: "18:30", "6.30pm", "6pm", "at 6", "noon". */
export function findTimes(text: string): TimeMention[] {
    const found: TimeMention[] = [];
    const add = (index: number, length: number, readings: string[]) => {
        if (!found.some(f => index < f.index + f.length && index + length > f.index)) found.push({ index, length, readings });
    };
    for (const m of text.matchAll(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/gi)) {
        let h = +m[1] % 12;
        if (m[3].toLowerCase() === 'pm') h += 12;
        if (+m[1] <= 12 && +(m[2] || 0) < 60) add(m.index!, m[0].length, [pad(h, +(m[2] || 0))]);
    }
    for (const m of text.matchAll(/\b(\d{1,2}):(\d{2})\b/g)) {
        const h = +m[1];
        if (h > 23 || +m[2] > 59) continue;
        const twelveHour = h >= 1 && h < 12 && !m[1].startsWith('0');
        add(m.index!, m[0].length, [pad(h, +m[2]), ...(twelveHour ? [pad(h + 12, +m[2])] : [])]);
    }
    // A bare hour needs a word in front that makes it one, and nothing after that makes it a count
    for (const m of text.matchAll(/\b(?:to|at|by|from|after|before|around|about|till|until)\s+(\d{1,2})\b(?![:.]\d|\s*(?:-|more|min|hour|hr|h\b|day|week|block|thing|task|time|%|st\b|nd\b|rd\b|th\b))/gi)) {
        const h = +m[1];
        if (h > 23) continue;
        add(m.index! + m[0].length - m[1].length, m[1].length, h >= 1 && h < 12 ? [pad(h, 0), pad(h + 12, 0)] : [pad(h, 0)]);
    }
    for (const m of text.matchAll(/\b(?:noon|midday)\b/gi)) add(m.index!, m[0].length, ['12:00']);
    return found.sort((a, b) => a.index - b.index);
}

function findShift(text: string): number | undefined {
    const unit = '(hours?|hrs?|h|minutes?|mins?|m)';
    const m = text.match(new RegExp(`\\b(?:by\\s+)?(?:(half) an hour|(\\d+(?:\\.\\d+)?|an?|one|two|three)\\s*${unit})\\s*(later|earlier|back|forward|sooner|ahead)?\\b`, 'i'));
    // "back an hour" says it first, "an hour later" last
    const before = m && text.slice(0, m.index).match(/\b(back|forward|later|earlier)\s*(?:by\s*)?$/i)?.[1];
    if (!m || !(m[4] || before || /\bby\s/i.test(m[0]))) return undefined;
    const amount = m[1] ? 30 : (NUMBER_WORDS[m[2].toLowerCase()] ?? parseFloat(m[2])) * (/^h/i.test(m[3]) ? 60 : 1);
    const earlier = /earlier|forward|sooner|ahead/i.test(m[4] || before || '') || /\b(?:bring|forward)\b/i.test(text);
    return Math.round(earlier ? -amount : amount);
}

/**
 * Reads the destination out of a message. With `everything`, any day or time in
 * it is one: the message only answers "when?", or adds something new. Otherwise
 * just what follows "to", "after" and the like: in "move my 2pm to 5pm", 2pm
 * says which block.
 */
export function parseDestination(text: string, clock: Clock, everything = false): Destination | null {
    const dest: Destination = {};

    const day = [...text.matchAll(new RegExp(`\\b(${DAY_WORDS})\\b(?!'s|’s)`, 'gi'))]
        .find(m => dateOf(m[1], clock) && (everything || isDestinationAt(text, m.index!)));
    if (day) dest.date = dateOf(day[1], clock)!;

    // "7", or "maybe 7 then", when a time was asked for
    const bare = everything ? text.match(/^\D*\b(\d{1,2})(?:\s+(?:please|then|instead|works|is (?:fine|good)))?[\s.!?]*$/i) : null;
    const times = findTimes(text);
    if (bare && times.length === 0 && +bare[1] < 24) {
        times.push(...findTimes(`at ${bare[1]}`).map(t => ({ ...t, index: text.lastIndexOf(bare[1]) })));
    }
    const time = times.find(t => everything || isDestinationAt(text, t.index));
    if (time) {
        dest.times = time.readings;
        const lead = text.slice(0, time.index).match(/\b(after|before|by|from)\s+(?:about\s+|around\s+)?$/i)?.[1].toLowerCase();
        dest.bound = lead === 'after' || lead === 'from' ? 'after' : lead === 'before' || lead === 'by' ? 'before' : 'at';
        if (everything && lead === 'from') dest.bound = 'at'; // "add study from 3 to 5"
    }

    const part = [...text.matchAll(/\b(morning|afternoon|evening|tonight)s?\b(?!\s+routine)/gi)]
        .find(m => everything || isDestinationAt(text, m.index!));
    if (part && !time) dest.part = part[1].toLowerCase() === 'tonight' ? 'evening' : part[1].toLowerCase() as DayPart;

    if (!time) {
        const near = text.match(/\b(after|before)\s+(?:my\s+|the\s+)?([a-z][\p{L}\p{N} ]*?)(?=\s+(?:today|tonight|tomorrow|on|please)\b|[.,!?]|$)/iu);
        if (near && !new RegExp(`^(?:${DAY_WORDS}|that|this|then|it)$`, 'i').test(near[2])) {
            dest.near = { side: near[1].toLowerCase() as 'after' | 'before', name: near[2].trim().toLowerCase() };
        }
        dest.shift = findShift(text);
        if (dest.shift === undefined) delete dest.shift;
    }
    return Object.keys(dest).length > 0 ? dest : null;
}

/** "you pick", "whatever", "anything's fine", "sort it out" */
export const leavesItToDonna = (text: string) =>
    /\b(?:you (?:pick|choose|decide)|your (?:call|choice|pick)|up to you|whatever|whenever|wherever|any ?time|any (?:slot|day)|any(?:thing)?(?:'s|’s| is)? (?:fine|works|good|ok(?:ay)?)|(?:doesn't|doesn’t|don't|don’t) (?:matter|mind|care)|surprise me|best (?:time|slot)|somewhere (?:else|better)|find (?:a|another|some) (?:time|slot|place)|(?:sort|figure) it out|when(?:ever)? (?:i'm|i’m|i am|it's|it’s) free|later(?: today)?)\b/i.test(text);
