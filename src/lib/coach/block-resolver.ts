import { IMMUTABLE_BLOCK_TYPES } from '@/lib/validation/calendar-contract';

/**
 * Decides WHICH block a "reschedule…" message is about.
 *
 * Order matters: a time the user names decides the target by containment, and
 * scoring is only reached when the message gives no time or nothing covers it.
 * When there is no clear winner the answer is 'ambiguous', never a guess.
 *
 * Used by the pre-resolver in api/coach/message and by findMissedBlock.
 */

export interface ResolvableBlock {
    id: string;
    date: string;
    start_time: string;
    end_time: string;
    title?: string | null;
    context?: string | null;
    block_type?: string | null;
    status?: string | null;
}

export type BlockResolution<B extends ResolvableBlock = ResolvableBlock> =
    | { kind: 'resolved'; block: B; via: 'time' | 'score'; scores?: BlockScore<B>[] }
    /** The user pointed at a sleep/meal/anchor/etc. `time` is how they wrote it, if they did. */
    | { kind: 'immutable'; block: B; time?: string }
    | { kind: 'ambiguous'; candidates: B[]; scores?: BlockScore<B>[] }
    | { kind: 'none' };

export interface BlockScore<B extends ResolvableBlock = ResolvableBlock> {
    block: B;
    score: number;
}

/** The top score must beat the runner-up by one real signal (a time hit). */
export const RESOLUTION_MARGIN = 5;

export function isImmutableTarget(block: { block_type?: string | null }): boolean {
    return (IMMUTABLE_BLOCK_TYPES as readonly string[]).includes((block.block_type || '').toLowerCase());
}

// ── Time ────────────────────────────────────────────────────────────────────

function toMinutes(time: string): number {
    const [h, m] = time.split(':').map(Number);
    return h * 60 + (m || 0);
}

/** End is exclusive. An end at or before the start means the block runs past midnight. */
export function blockContainsTime(block: { start_time: string; end_time: string }, time: string): boolean {
    const start = toMinutes(block.start_time);
    const end = toMinutes(block.end_time);
    const t = toMinutes(time);
    return start < end ? t >= start && t < end : t >= start || t < end;
}

interface TimeMention {
    raw: string;
    /** HH:MM, most literal first. A bare "2:30" also reads as 14:30. */
    readings: string[];
}

// "move gym TO 5pm" / "after 5pm" says where a block should go, not which block it is.
// Days and times can follow each other either way round: "to tomorrow at 9am", "to 19:00 today".
const DESTINATION_BEFORE = new RegExp(
    '\\b(?:to|ko|into|onto|until|till|after|before|by|(?<!\\b(?:had|have|got|planned|scheduled|booked|set|was|is)\\s)for)\\s+' +
    '(?:(?:about|around|at|on|in|the|early|late|this|next|today|tonight|tomorrow|morning|afternoon|evening|noon|[a-z]+day' +
    '|\\d{1,2}(?:[:.]\\d{2})?\\s*(?:am|pm)?|\\d{1,2}(?:st|nd|rd|th)|\\d{1,2}/\\d{1,2}|of|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*),?\\s+)*$', 'i');

/** "kal pe daal do" has it behind the day */
const DESTINATION_BEHIND = /^\S+ (?:pe|par|ko) (?:daal|dal|rakh|kar|shift|move|le)\b/i;
/** Does what starts at `index` say where something should go? */
export const isDestinationAt = (message: string, index: number) => DESTINATION_BEFORE.test(message.slice(0, index)) || /\brather (?:do|have|make)\b[^,.!?]*$/i.test(message.slice(0, index)) || DESTINATION_BEHIND.test(message.slice(index));

/** Words for a day, as a regex alternation. */
export const DAY_WORDS =
    'today|tonight|tomorrow|this (?:morning|afternoon|evening)|(?:next )?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)';

export function extractSourceTimes(message: string): TimeMention[] {
    const fmt = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const isDestination = (index: number) => isDestinationAt(message, index);
    const mentions: TimeMention[] = [];

    // The lookahead leaves "2:30 pm" to the am/pm pattern; otherwise it would also read as 02:30.
    for (const match of message.matchAll(/\b(\d{1,2}):(\d{2})\b(?!\s*(?:am|pm)\b)/gi)) {
        const h = parseInt(match[1]);
        const m = parseInt(match[2]);
        if (h > 23 || m > 59 || isDestination(match.index!)) continue;
        const readings = [fmt(h, m)];
        if (h >= 1 && h < 12 && !match[1].startsWith('0')) readings.push(fmt(h + 12, m));
        mentions.push({ raw: match[0], readings });
    }
    for (const match of message.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gi)) {
        let h = parseInt(match[1]);
        const m = parseInt(match[2] || '0');
        if (h > 23 || m > 59 || isDestination(match.index!)) continue;
        if (match[3].toLowerCase() === 'pm' && h < 12) h += 12;
        if (match[3].toLowerCase() === 'am' && h === 12) h = 0;
        mentions.push({ raw: match[0], readings: [fmt(h, m)] });
    }
    return mentions;
}

// ── Day ─────────────────────────────────────────────────────────────────────

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export function shiftDate(date: string, days: number): string {
    const d = new Date(`${date}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().split('T')[0];
}

const withoutDestinationDays = (message: string) => message.replace(new RegExp(`\\b(?:${DAY_WORDS})\\b`, 'gi'),
    (word, index: number, whole: string) => (isDestinationAt(whole, index) ? '' : word));

/**
 * The day a message refers to, and the dates worth searching for it. `today` is
 * the coach's logical day. Weekday names resolve to the nearest such day between
 * a week ago and this Sunday.
 *
 * Days that say where the block should go are left out: in "move gym to
 * tomorrow", tomorrow is not where to look for it.
 */
export function resolveTargetDay(message: string, today: string): {
    targetDate: string;
    explicitDayFound: boolean;
    searchDates: string[];
} {
    message = withoutDestinationDays(message);
    const explicit = (targetDate: string) => ({ targetDate, explicitDayFound: true, searchDates: [targetDate] });

    if (/\b(?:today|tonight|this (?:morning|afternoon|evening))\b/i.test(message)) return explicit(today);
    if (/\byesterday\b/i.test(message)) return explicit(shiftDate(today, -1));
    if (/\btomorrow\b/i.test(message)) return explicit(shiftDate(today, 1));

    const todayDow = new Date(`${today}T12:00:00Z`).getUTCDay();
    const daysUntilSunday = todayDow === 0 ? 0 : 7 - todayDow;

    const named = DAYS.findIndex(day => new RegExp(`\\b${day}\\b`, 'i').test(message));
    if (named !== -1) {
        let best: number | null = null;
        for (let i = -7; i <= daysUntilSunday; i++) {
            if ((todayDow + i + 7) % 7 !== named) continue;
            if (best === null || Math.abs(i) < Math.abs(best)) best = i;
        }
        if (best !== null) return explicit(shiftDate(today, best));
    }

    const searchDates: string[] = [];
    for (let i = -3; i <= Math.min(3, daysUntilSunday); i++) searchDates.push(shiftDate(today, i));
    return { targetDate: today, explicitDayFound: false, searchDates };
}

/**
 * The same for a block that is about to change. "Cancel gym on Monday" is never
 * about last Monday, so weekdays are the coming ones and the search starts today.
 */
export function resolveComingDay(message: string, today: string): ReturnType<typeof resolveTargetDay> {
    const near = resolveTargetDay(message, today);
    if (!near.explicitDayFound) {
        return { ...near, searchDates: Array.from({ length: 8 }, (_, i) => shiftDate(today, i)) };
    }
    const said = withoutDestinationDays(message);
    if (/\b(?:today|tonight|tomorrow|yesterday|this (?:morning|afternoon|evening))\b/i.test(said)) return near;
    const ahead = (new Date(`${near.targetDate}T12:00:00Z`).getUTCDay() - new Date(`${today}T12:00:00Z`).getUTCDay() + 7) % 7;
    const date = shiftDate(today, ahead === 0 && /\bnext\s+[a-z]+day\b/i.test(said) ? 7 : ahead);
    return { targetDate: date, explicitDayFound: true, searchDates: [date] };
}

/** Is it over? Something that runs past midnight is not over at midnight. */
export function hasEnded(block: { date: string; start_time: string; end_time: string }, now: { calendarDate: string; time: string }): boolean {
    const lastDay = toMinutes(block.end_time) <= toMinutes(block.start_time) ? shiftDate(block.date, 1) : block.date;
    return lastDay < now.calendarDate || (lastDay === now.calendarDate && toMinutes(block.end_time) <= toMinutes(now.time));
}

// ── Names ───────────────────────────────────────────────────────────────────

const RESCHEDULE_VERBS = new Set([
    'cancel', 'delete', 'remove', 'drop', 'clear', 'scrap', 'finished', 'replace', 'put',
    'move', 'reschedule', 'shift', 'postpone', 'delay', 'push', 'change', 'miss', 'missed', 'skip', 'skipped',
]);
const DETERMINERS = new Set(['my', 'the', 'our', 'this', 'that', 'a', 'an', 'am', 'pm']);
export const STOPWORDS = new Set([
    'a', 'an', 'and', 'at', 'for', 'from', 'had', 'have', 'i', 'in', 'is', 'it', 'me', 'my', 'of', 'on', 'or',
    'that', 'the', 'then', 'this', 'to', 'today', 'tomorrow', 'was', 'what', 'with', 'yesterday',
    // Generic: "my 2:30 block" does not name Focus Block.
    'all', 'block', 'blocks', 'day', 'everything', 'schedule', 'thing', 'things', 'time', 'week',
]);

export function toWords(text: string): string[] {
    return text.toLowerCase().replace(/’/g, "'").match(/[\p{L}\p{N}']+/gu) || [];
}

function blockWords(block: ResolvableBlock): string[] {
    return toWords(block.title || block.context || '');
}

/**
 * Blocks named as the OBJECT of the request: "reschedule my gym", "missed lunch".
 * "I have a meeting at 2:30" does not name a block called Meeting.
 */
export function findNamedBlocks<B extends ResolvableBlock>(message: string, blocks: B[]): B[] {
    const words = toWords(message);
    const matches: Array<{ block: B; length: number; full: boolean }> = [];

    words.forEach((word, i) => {
        if (!RESCHEDULE_VERBS.has(word)) return;
        let start = i + 1;
        while (start < words.length &&
            (DETERMINERS.has(words[start]) || words[start].endsWith("'s") || /^\d/.test(words[start]))) start++;
        if (start >= words.length || STOPWORDS.has(words[start])) return;

        for (const block of blocks) {
            const immutable = isImmutableTarget(block);
            // "my sleep" and "my meal" name the block whatever its title says.
            const names = [blockWords(block)];
            if (immutable) names.push(toWords((block.block_type || '').replace(/_/g, ' ')));

            for (const name of names) {
                let length = 0;
                while (start + length < words.length && name.includes(words[start + length])) length++;
                const full = length > 0 && name.every(w => words.slice(start, start + length).includes(w));
                // Half a name is not enough to refuse: "morning run" is not Morning Routine.
                if (length > 0 && (full || !immutable)) matches.push({ block, length, full });
            }
        }
    });

    const longest = Math.max(0, ...matches.map(m => m.length));
    const best = matches.filter(m => m.length === longest);
    const full = best.filter(m => m.full);
    return uniqueById((full.length > 0 ? full : best).map(m => m.block));
}

function uniqueById<B extends ResolvableBlock>(blocks: B[]): B[] {
    return [...new Map(blocks.map(b => [b.id, b])).values()];
}

// ── Resolution ──────────────────────────────────────────────────────────────

/**
 * The part of resolution that is a decision rather than a weighing: the user
 * named a protected block, or named a time that a block on `targetDate` covers.
 * 'none' means neither settled it.
 */
export function resolveByTime<B extends ResolvableBlock>(
    message: string,
    blocks: B[],
    targetDate: string
): BlockResolution<B> {
    const all = uniqueById(blocks);
    const named = findNamedBlocks(message, all);
    const namedMovable = named.filter(b => !isImmutableTarget(b));

    if (named.length > 0 && namedMovable.length === 0) {
        return { kind: 'immutable', block: named.find(b => b.date === targetDate) || named[0] };
    }

    // "Reschedule my gym, I have a meeting at 2:30" is about gym, whatever is on at 2:30.
    const pool = (namedMovable.length > 0 ? namedMovable : all).filter(b => b.date === targetDate);
    const movable = pool.filter(b => !isImmutableTarget(b));
    const hits: B[] = [];
    let blocked: { block: B; time: string } | null = null;

    for (const mention of extractSourceTimes(message)) {
        const covering = mention.readings
            .map(t => movable.filter(b => blockContainsTime(b, t)))
            .find(found => found.length > 0);
        if (covering) {
            hits.push(...covering);
        } else if (!blocked) {
            // Prefer the afternoon reading of a bare "2:30" here too.
            for (const t of [...mention.readings].reverse()) {
                const block = pool.find(b => isImmutableTarget(b) && blockContainsTime(b, t));
                if (block) {
                    blocked = { block, time: mention.raw };
                    break;
                }
            }
        }
    }

    const unique = uniqueById(hits);
    if (unique.length === 1) return { kind: 'resolved', block: unique[0], via: 'time' };
    if (unique.length > 1) return { kind: 'ambiguous', candidates: unique };
    if (blocked) return { kind: 'immutable', ...blocked };
    return { kind: 'none' };
}

function scoreBlocks<B extends ResolvableBlock>(
    message: string,
    blocks: B[],
    day: { targetDate: string; explicitDayFound: boolean }
): Array<BlockScore<B> & { matchesMessage: boolean }> {
    const words = toWords(message);
    const sentence = ` ${words.join(' ')} `;
    const times = extractSourceTimes(message);

    return blocks.map(block => {
        const name = blockWords(block);
        const title = name.join(' ');
        const hits = [...new Set(name)].filter(w => w.length >= 2 && !STOPWORDS.has(w) && words.includes(w));
        let score = hits.length * 2;

        // The full title, or a word no other title shares ("gym" for "Gym Session"), identifies the block.
        const distinctive = hits.some(w =>
            !blocks.some(other => blockWords(other).join(' ') !== title && blockWords(other).includes(w)));
        if (title && (sentence.includes(` ${title} `) || distinctive)) score += 3;

        score += 5 * times.filter(t => t.readings.some(r => block.start_time?.startsWith(r))).length;

        const matchesMessage = score > 0;
        if (block.status === 'missed') score += 3;
        // Only a preference between days, so only when the query spans several of them.
        if (matchesMessage && !day.explicitDayFound && block.date === day.targetDate) score += 10;
        return { block, score, matchesMessage };
    }).sort((a, b) => b.score - a.score);
}

/** Full resolution: a time decides; otherwise score, and require a clear winner. */
export function resolveTargetBlock<B extends ResolvableBlock>(
    message: string,
    blocks: B[],
    day: { targetDate: string; explicitDayFound: boolean }
): BlockResolution<B> {
    const byTime = resolveByTime(message, blocks, day.targetDate);
    if (byTime.kind !== 'none') return byTime;

    const movable = uniqueById(blocks).filter(b => !isImmutableTarget(b));
    if (movable.length === 0) return { kind: 'none' };

    const named = findNamedBlocks(message, movable);
    const ranked = scoreBlocks(message, movable, day)
        .filter(s => named.length === 0 || named.includes(s.block));
    const scores = ranked.map(({ block, score }) => ({ block, score }));

    // Once the message points at some blocks, the rest are not in the running.
    const matching = ranked.filter(s => s.matchesMessage);
    const contenders = matching.length > 0 ? matching : ranked;
    const top = contenders[0];
    if (top.score - (contenders[1]?.score ?? 0) >= RESOLUTION_MARGIN) {
        return { kind: 'resolved', block: top.block, via: 'score', scores };
    }

    let tied = contenders.filter(s => top.score - s.score < RESOLUTION_MARGIN);
    if (top.score > 0) {
        tied = tied.filter(s => s.score > 0);
    } else {
        // Nothing pointed anywhere: offer what is still open on the day in question.
        const open = tied.filter(s => s.block.status === 'planned' || !s.block.status);
        if (open.length > 0) tied = open;
        const onDay = tied.filter(s => s.block.date === day.targetDate);
        if (onDay.length > 0) tied = onDay;
    }
    return { kind: 'ambiguous', candidates: tied.map(s => s.block), scores };
}
