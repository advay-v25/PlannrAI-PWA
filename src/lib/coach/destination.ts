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
    near?: { side: 'after' | 'before'; name: string; /** When it is known which block that is */ id?: string; /** "Right after gym" */ close?: boolean };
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

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "17:15 maybe" is not the 15th of May */
const MONTH_NAMES = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
/** "5 Dec" and "5/12" are not five o'clock */
const REST_OF_DATE = new RegExp(`^(?:\\s*(?:${MONTH_NAMES})\\b|/\\d)`, 'i');

export interface DateMention {
    index: number;
    length: number;
    /** Null when there is no such day: 31/2 */
    date: string | null;
}

/** Dates: "25 Dec", "Dec 25", "25th December", "28/12" (day first), "the 26th". One that has passed means the next one. */
export function findDates(text: string, today: string): DateMention[] {
    const found: DateMention[] = [];
    const [year, month] = today.split('-').map(Number);
    const real = (y: number, m: number, d: number) => {
        const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const parsed = new Date(`${date}T12:00:00Z`);
        return !isNaN(+parsed) && parsed.toISOString().slice(0, 10) === date ? date : null;
    };
    const add = (m: RegExpMatchArray, date: string | null) => {
        const index = m.index!;
        if (!found.some(f => index < f.index + f.length && index + m[0].length > f.index)) found.push({ index, length: m[0].length, date });
    };
    const dayAndMonth = (d: number, m: number, y?: string) => {
        if (y) return real(+y < 100 ? 2000 + +y : +y, m, d);
        const date = real(year, m, d);
        return date && date < today ? real(year + 1, m, d) : date;
    };
    const name = `(${MONTH_NAMES})\\b\\.?`;
    const monthOf = (word: string) => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;
    for (const m of text.matchAll(new RegExp(`\\b(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${name}(?:\\s+(\\d{4})\\b)?`, 'gi'))) add(m, dayAndMonth(+m[1], monthOf(m[2]), m[3]));
    for (const m of text.matchAll(new RegExp(`\\b${name}\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b(?![:.]\\d|\\s*(?:am|pm)\\b)`, 'gi'))) add(m, dayAndMonth(+m[2], monthOf(m[1])));
    for (const m of text.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/g)) add(m, +m[2] >= 1 ? dayAndMonth(+m[1], +m[2], m[3]) : null);
    for (const m of text.matchAll(/\bthe\s+(\d{1,2})(?:st|nd|rd|th)\b(?!\s+(?:one|option|time|slot))/gi)) {
        const thisMonth = real(year, month, +m[1]);
        add(m, thisMonth && thisMonth >= today ? thisMonth : month === 12 ? real(year + 1, 1, +m[1]) : real(year, month + 1, +m[1]));
    }
    return found.sort((a, b) => a.index - b.index);
}

/** "delay gym by 15": with these verbs a plain amount is how much later. */
const LATER_VERB = /\b(?:push|delay|postpone|shift)\b/i;

export interface TimeMention { index: number; length: number; readings: string[] }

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
    for (const m of text.matchAll(/\b(to|at|by|from|after|before|around|about|till|until)\s+(\d{1,2})\b(?![:.]\d|\s*(?:-|more|min|hour|hr|h\b|day|week|block|thing|task|time|%|st\b|nd\b|rd\b|th\b))/gi)) {
        const h = +m[2];
        if (h > 23 || REST_OF_DATE.test(text.slice(m.index! + m[0].length))) continue;
        if (m[1].toLowerCase() === 'by' && LATER_VERB.test(text)) continue;
        add(m.index! + m[0].length - m[2].length, m[2].length, h >= 1 && h < 12 ? [pad(h, 0), pad(h + 12, 0)] : [pad(h, 0)]);
    }
    for (const m of text.matchAll(/\b(?:noon|midday)\b/gi)) add(m.index!, m[0].length, ['12:00']);
    return found.sort((a, b) => a.index - b.index);
}

function findShift(text: string): number | undefined {
    const later = LATER_VERB.test(text);
    // "by 15" with no unit is minutes
    const bare = later && text.match(/\b(?:(earlier|forward)\s+)?by\s+(\d+)\b(?!\s*(?::|\.\d|am\b|pm\b|hours?\b|hrs?\b|h\b|minutes?\b|mins?\b|m\b))/i);
    if (bare) return bare[1] ? -bare[2] : +bare[2];
    const unit = '(hours?|hrs?|h|minutes?|mins?|m)';
    const m = text.match(new RegExp(`\\b(?:by\\s+)?(?:(half) an hour|(\\d+(?:\\.\\d+)?|an?|one|two|three)\\s*${unit})\\s*(later|earlier|back|forward|sooner|ahead)?\\b`, 'i'));
    // "back an hour" says it first, "an hour later" last
    const before = m && text.slice(0, m.index).match(/\b(back|forward|later|earlier)\s*(?:by\s*)?$/i)?.[1];
    // "push gym an hour", but not "push my 30 min walk"
    const plain = !!m && later && /^\s*(?:$|[.,!?]|(?:please|pls|then|today|tonight|tomorrow)\b)/i.test(text.slice(m.index! + m[0].length));
    if (!m || !(m[4] || before || plain || /\bby\s/i.test(m[0]))) return undefined;
    const amount = m[1] ? 30 : (NUMBER_WORDS[m[2].toLowerCase()] ?? parseFloat(m[2])) * (/^h/i.test(m[3]) ? 60 : 1);
    const earlier = /earlier|forward|sooner|ahead/i.test(m[4] || before || '') || /\b(?:bring|forward)\b/i.test(text);
    return Math.round(earlier ? -amount : amount);
}

/** "Right after gym": with nothing in between. */
export const isClose = (text: string): boolean => /\b(?:right|straight|directly|immediately|just) (?:after|before)\b/i.test(text);

/**
 * Reads the destination out of a message. With `everything`, any day or time in
 * it is one: the message only answers "when?", or adds something new. Otherwise
 * just what follows "to", "after" and the like: in "move my 2pm to 5pm", 2pm
 * says which block.
 */
export function parseDestination(text: string, clock: Clock, everything = false): Destination | null {
    const dest: Destination = {};

    const day = [
        ...[...text.matchAll(new RegExp(`\\b(${DAY_WORDS})\\b(?!'s|’s)`, 'gi'))].map(m => ({ index: m.index!, date: dateOf(m[1], clock) })),
        ...findDates(text, clock.today),
    ].sort((a, b) => a.index - b.index).find(m => m.date && (everything || isDestinationAt(text, m.index)));
    if (day) dest.date = day.date!;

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
        if (near && !new RegExp(`^(?:${DAY_WORDS}|that|this|then|it|all)$`, 'i').test(near[2])) {
            dest.near = { side: near[1].toLowerCase() as 'after' | 'before', name: near[2].trim().toLowerCase(), ...(isClose(text) ? { close: true } : {}) };
        }
        dest.shift = findShift(text);
        if (dest.shift === undefined) delete dest.shift;
    }
    return Object.keys(dest).length > 0 ? dest : null;
}

/** "you pick", "whatever", "anything's fine", "sort it out" */
export const LEAVES_IT = /\b(?:you (?:pick|choose|decide)|your (?:call|choice|pick)|up to you|whatever|whenever|wherever|any ?time|any (?:slot|day)|any(?:thing)?(?:'s|’s| is)? (?:fine|works|good|ok(?:ay)?)|(?:doesn't|doesn’t|don't|don’t) (?:matter|mind|care)|surprise me|best (?:time|slot)|somewhere (?:else|better)|find (?:a|another|some) (?:time|slot|place)|(?:sort|figure) it out|when(?:ever)? (?:i'm|i’m|i am|it's|it’s) free|later(?: today)?)\b/i;
export const leavesItToDonna = (text: string) => LEAVES_IT.test(text);
