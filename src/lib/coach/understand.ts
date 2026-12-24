import { statedEnd, statedLength } from './busy-window';
import { DAY_WORDS, shiftDate, toWords } from './block-resolver';
import { findTimes, leavesItToDonna, parseDestination, partOf, type Destination } from './destination';
import type { CoachRequest } from './pending';
import { minutesOf } from './wording';

/**
 * Reads what can be read without the model: plain requests, and answers to
 * Donna's last question. Anything it is not sure of is left to the model.
 */

interface Clock { today: string; calendarDate: string }

// ── Requests ────────────────────────────────────────────────────────────────

const LEAD_IN = /^(?:(?:actually|ok(?:ay)?|hey|hi|donna|please|pls|also|and|then|now|no|yes|yeah|wait|sorry|oh|um|hmm|just|so|can you|could you|can i|could i|can we|could we|would you|will you|i want to|i'd like to|i need to|i have to|i|let's|lets|go ahead and)\b[,!.]?\s*)+/i;
const VERBS: Array<[CoachRequest['kind'], RegExp]> = [
    ['replace', /^(?:replace\s+(?=.+\s(?:with|for)\s)|swap\s+(?=.+\sfor\s))/i],
    ['cancel', /^(?:cancel|delete|remove|drop|scrap|skip)\b/i],
    ['move', /^(?:move|reschedule|shift|postpone|delay|push|bring|change|put)\b/i],
    ['move', /^(?:(?:have\s+)?missed|(?:didn't|didn’t|did not|didnt|couldn't|couldn’t) (?:do|get to|make|finish|go to))\b/i],
    ['done', /^(?:have\s+)?(?:finished|completed|(?:am )?done with|did(?!\s+(?:i|you|we|it|that|my|the|donna)\b))\b|^(?:mark|set|check|tick|cross)\b(?=.*\b(?:done|complete[d]?|finished|off)\b)/i],
    ['add', /^(?:add|schedule|book|block out|pencil in|remind me to)\b/i],
];
/** Bigger than one block, or not a block at all. */
const TOO_BIG = /\b(?:all|everything|every|each|both|rest of|goals?|habits?|commitments?|routines?|settings?|week|weekly|daily|from now on|always|never|don't|don’t|do not|except|unless|if|bedtime|(?:sleep|wake|bed|breakfast|lunch|dinner)(?: up)? times?)\b/i;
const PRONOUN = /^(?:it|that|this|them|that one|this one)\b/i;

/** "Should I skip gym?" wants an opinion. Nothing may change because of it. */
export const asksAdvice = (text: string) =>
    /\b(?:should|shall) (?:i|we)\b|\b(?:is it (?:ok|okay|alright|fine|worth|better|bad|a (?:good|bad) idea)|would it be|do you think|what if)\b/i.test(text);

export interface ReadRequest extends CoachRequest {
    /** "it", "that": whatever was talked about last */
    refersBack?: boolean;
    /** The words after the verb */
    object: string;
    /** "put groceries at 6": an addition, unless something of that name is already there */
    orAdd?: ReadRequest | null;
}

export function readRequest(message: string, clock: Clock): ReadRequest | null {
    const text = message.trim();
    if (asksAdvice(text)) return null;
    // "2:30pm. Move…" splits, "6.30pm" does not
    const clauses = text.split(/[,;!?\n]+|\.(?!\d)|\b(?:and|so|but|then)\b/i)
        .map(c => c.trim().replace(LEAD_IN, '')).filter(Boolean);
    const found = clauses.flatMap(clause => {
        const verb = VERBS.find(([, pattern]) => pattern.test(clause));
        return verb ? [{ kind: verb[0], clause, object: clause.replace(verb[1], '').trim() }] : [];
    });
    if (found.length !== 1 || TOO_BIG.test(text.replace(/\bthis week\b/i, 'week'))) return null;

    let [{ kind, object }] = found;
    const { clause } = found[0];
    if (!object) return null;
    const refersBack = PRONOUN.test(object);
    const base = { text, object, refersBack };

    if (kind === 'add') return readAddition(clause, base, clock);
    if (kind === 'replace') {
        const [, out, into] = object.match(/^(.+?)\s+(?:with|for)\s+(.+)$/i)!;
        // "swap" with a time in it is an ordinary move, and "replace" needs two names
        if (findTimes(into).length > 0) return null;
        return { ...base, kind, object: out, title: tidyTitle(into) };
    }
    if (kind === 'done') return { ...base, kind };

    if (kind === 'cancel') {
        // "remove 30 min from gym" is not a cancellation
        return /^\d|\b(?:my|the) (?:list|tasks?|todos?)$/i.test(object) && !/\bblock\b/i.test(object) ? null : { ...base, kind };
    }

    // "put gym at 5pm": with this verb any time is where it goes
    const destination = parseDestination(text, clock, /^put\b/i.test(clause));
    if (!destination && /^(?:change|put|bring)\b/i.test(clause)) return null;
    return {
        ...base, kind, destination, leftToDonna: !destination && leavesItToDonna(text),
        orAdd: /^put\b/i.test(clause) ? readAddition(clause, base, clock) : undefined,
    };
}

const TIME = String.raw`(?:\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)\b|\d{1,2}:\d{2}\b|noon\b|midday\b)`;
const WHEN = [
    new RegExp(String.raw`\b(?:from\s+)?(?:${TIME}|\d{1,2})\s*(?:-|–|to|until|till)\s*(?:${TIME}|\d{1,2}\b)`, 'gi'),
    new RegExp(String.raw`\b(?:at|by|from|around|about|after|before|for|until|till)\s+(?:about\s+|around\s+)?(?:${TIME}|\d{1,2}\b(?!\s*(?:min|hour|hr|h\b|m\b)))`, 'gi'),
    new RegExp(String.raw`\b${TIME}`, 'gi'),
    /\b(?:for\s+)?(?:half an hour|an hour|\d+(?:\.\d+)?[\s-]*(?:hours?|hrs?|h|minutes?|mins?|m)\b)/gi,
    new RegExp(String.raw`\b(?:on|for|by|this|in the)?\s*\b(?:${DAY_WORDS})\b(?:\s+(?:morning|afternoon|evening|night))?`, 'gi'),
    /\b(?:in|on) the (?:morning|afternoon|evening)\b/gi,
    /\b(?:after|before) (?:my |the )?(?:breakfast|lunch|dinner|work|college|school|class|gym)\b/gi,
];
const tidyTitle = (text: string) => {
    const title = text.replace(/["“”]/g, '').replace(/\s+/g, ' ').trim()
        .replace(/^(?:(?:a|an|some|my|the|new|block|event|task|called|named|for|to)\s+)+/i, '')
        .replace(/(?:\s+(?:at|on|for|from|by|in|to|please|pls|block|session))+$/i, '').trim();
    return title.charAt(0).toUpperCase() + title.slice(1);
};

function readAddition(clause: string, base: { text: string; object: string; refersBack: boolean }, clock: Clock): ReadRequest | null {
    // The rest of the message too: "add milk and eggs at 6" was split at "and"
    const said = base.text.slice(base.text.toLowerCase().indexOf(clause.toLowerCase()))
        .replace(/^(?:add|put|schedule|book|block out|pencil in|remind me to)\b/i, '').trim();
    const toList = /\b(?:to|on|in) (?:my |the )?(?:to-?do |task |shopping )?(?:list|todos?|tasks)\b/i;
    const reminder = /^remind/i.test(clause);
    if (base.refersBack || /^(?:more|another|\d)/i.test(said) || /\bto (?:my |the )?(?:gym|reading|study)\b/i.test(said)) return null;

    const title = tidyTitle(WHEN.reduce((rest, pattern) => rest.replace(pattern, ' '), said.replace(toList, ' ')).replace(/[.!?]+$/, ''));
    if (!title || /^(?:day|week|schedule|something|time)$/i.test(title) || title.length > 80) return null;

    const destination = parseDestination(said, clock, true);
    const time = findTimes(said)[0];
    let minutes = statedLength(said) ?? undefined;
    if (time) {
        const start = minutesOf(time.readings[time.readings.length - 1]);
        const end = statedEnd(said.slice(0, time.index), said.slice(time.index + time.length), start);
        if (end) minutes = end - start;
    }
    return {
        ...base, kind: 'add', object: title, title, destination,
        minutes: minutes ?? (reminder ? 30 : undefined),
        // On the calendar only if it has a time, or that is what was asked for
        leftToDonna: !toList.test(said) && /^(?:schedule|book|block|pencil)/i.test(clause),
    };
}

// ── Undo ────────────────────────────────────────────────────────────────────

export type TakeBack = 'undo' | 'cancel';
/** "undo that", and "cancel that" / "I changed my mind", which can also mean the open question. */
export function readTakeBack(message: string): TakeBack | null {
    const text = message.trim().replace(LEAD_IN, '').replace(/[.!\s]+$/, '');
    if (/^(?:undo|revert|reverse)\b/i.test(text) && text.split(/\s+/).length <= 7) return 'undo';
    if (/^(?:go back|(?:put|move|change) (?:it|that|them) back|take (?:it|that) back)$/i.test(text)) return 'undo';
    if (/^(?:cancel (?:that|it|that change)|(?:have |'ve )?changed my mind)$/i.test(text)) return 'cancel';
    return null;
}

// ── Answers ─────────────────────────────────────────────────────────────────

export interface Choice { id: string; date?: string; start?: string }
export interface Candidate { id: string; title: string; date: string; start_time: string; end_time: string }

export type Answer =
    | { type: 'drop' }
    | { type: 'chosen' }
    | { type: 'option'; id: string }
    | { type: 'which'; ids: string[]; destination: Destination | null }
    | { type: 'destination'; destination: Destination }
    /** Not an answer. An old question must never capture a new message. */
    | { type: 'new' };

const NO = /^(?:no|nope|nah|no thanks|no thank you|never ?mind|forget (?:it|that|about it)|leave it|drop it|not now|don't|don’t|don't bother|stop)(?:[,.!\s]+(?:thanks|thank you|leave it|never ?mind|forget it|don't|it's fine|it’s fine))*[.!\s]*$/i;
const YES = /\b(?:yes|yeah|yep|yup|sure|ok|okay|do it|go for it|go ahead|sounds good|perfect|great|please do|that works|works)\b/i;
/** "ok thanks" to a list of times is good manners, not a choice. */
const POLITE = /^(?:ok|okay|cool|great|perfect|sure)?[,.!\s]*(?:thanks|thank you|ty|cheers)[.!\s]*$/i;
const ORDINALS: Array<[RegExp, number]> = [
    [/\b(?:first|1st|option (?:1|one))\b/i, 0], [/\b(?:second|2nd|option (?:2|two))\b/i, 1],
    [/\b(?:third|3rd|option (?:3|three))\b/i, 2], [/\blast\b/i, -1],
];
const FILLER = new Set(`hmm hm um uh nah a about again and around at be better can could day did do does fine for go good great how i i'd i'll i'm in instead is it it's
    just let's lets like make maybe me mean meant my no of ok okay on one or option perfect please pls prefer slot so sounds sure thanks that that's the them
    then there think this time to try want we what which with work works would yes yeah yep yup you slot block early late earlier later than
    move put reschedule shift change`.split(/\s+/));

/** Words that say more than "when", "which one" or "yes". */
function leftover(message: string, known: string[]): string[] {
    const ranges = findTimes(message);
    let text = [...message].map((c, i) => (ranges.some(t => i >= t.index && i < t.index + t.length) ? ' ' : c)).join('');
    text = text
        .replace(new RegExp(`\\b(?:${DAY_WORDS})\\b`, 'gi'), ' ')
        .replace(/\b(?:morning|afternoon|evening|night)s?\b/gi, ' ')
        .replace(/\b(?:after|before)\s+(?:my\s+|the\s+)?[\p{L}]+\b/giu, ' ')
        .replace(/\b(?:half an hour|(?:\d+|an?|one|two|three)\s*(?:hours?|hrs?|minutes?|mins?))\b/gi, ' ')
        .replace(/\bwhat about\b|\bhow about\b|\bdo it\b|\bgo (?:for it|ahead)\b/gi, ' ');
    for (const [pattern] of ORDINALS) text = text.replace(pattern, ' ');
    return toWords(text).filter(w => !/^\d+$/.test(w) && !FILLER.has(w.replace(/’/g, "'")) && !known.includes(w));
}

export function readAnswer(message: string, clock: Clock, waiting: {
    /** Title of the block being talked about */
    subject?: string;
    options?: Choice[];
    candidates?: Candidate[];
}): Answer {
    const text = message.trim();
    if (NO.test(text)) return { type: 'drop' };

    const { options = [], candidates = [] } = waiting;
    const known = [waiting.subject || '', ...candidates.map(c => c.title)].flatMap(toWords);
    const extra = leftover(text, known);
    const leaves = leavesItToDonna(text);
    if (extra.length > 0) {
        return leaves && text.split(/\s+/).length <= 6 ? { type: 'chosen' } : { type: 'new' };
    }

    const destination = parseDestination(text, clock, true);
    const ordinal = ORDINALS.find(([pattern]) => pattern.test(text));

    if (candidates.length > 0) {
        const which = pickCandidates(text, candidates, ordinal?.[1], destination);
        if (which) return which;
    } else if (options.length > 0) {
        const bare = text.match(/^(\d)[.!\s]*$/);
        const index = ordinal ? ordinal[1] : bare && +bare[1] >= 1 && +bare[1] <= options.length ? +bare[1] - 1 : null;
        const byPlace = index === null ? undefined : options.at(index);
        if (byPlace) return { type: 'option', id: byPlace.id };
        if (destination?.date || destination?.times) {
            const matching = options.filter(o => o.date && o.start
                && (!destination.date || o.date === destination.date)
                && (!destination.times || (destination.bound === 'at' && destination.times.includes(o.start.slice(0, 5)))));
            if (matching.length === 1) return { type: 'option', id: matching[0].id };
        }
    }
    if (destination) return { type: 'destination', destination };
    if (leaves) return { type: 'chosen' };
    if (options.length > 0 && YES.test(text) && !(options.length > 1 && POLITE.test(text))) return { type: 'option', id: options[0].id };
    return { type: 'new' };
}

function pickCandidates(
    text: string, candidates: Candidate[], ordinal: number | undefined, destination: Destination | null
): Answer | null {
    if (ordinal !== undefined && candidates.at(ordinal)) return { type: 'which', ids: [candidates.at(ordinal)!.id], destination: null };

    const words = toWords(text);
    const hits = candidates.map(c => new Set(toWords(c.title).filter(w => words.includes(w))).size);
    const most = Math.max(...hits);
    const named = most > 0 ? candidates.filter((_, i) => hits[i] === most) : candidates;

    // Between two of the same name, "the 8:00 one" or "today's" decides
    const narrowed = destination ? named.filter(c =>
        (!destination.date || c.date === destination.date)
        && (!destination.times || destination.times.includes(c.start_time.slice(0, 5)))
        && (!destination.part || partOf(c.start_time) === destination.part)) : [];
    if (narrowed.length > 0 && (named.length > 1 || most === 0)) return { type: 'which', ids: narrowed.map(c => c.id), destination: null };
    return most > 0 ? { type: 'which', ids: named.map(c => c.id), destination } : null;
}

/** What the user adds now, on top of what they said before. */
export function mergeDestination(before: Destination | null | undefined, now: Destination): Destination {
    const newTime = now.times || now.part || now.near || now.shift !== undefined;
    return newTime ? { ...now, date: now.date ?? before?.date } : { ...before, ...now };
}

/** "later" is after where it is now, not anywhere at all. */
export const asksForLater = (text: string) => /\blater\b/i.test(text) && !/\blater (?:this|in the) week\b/i.test(text);
export const nextDay = (date: string) => shiftDate(date, 1);
