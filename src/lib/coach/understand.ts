import { statedEnd, statedLength } from './busy-window';
import { blockContainsTime, DAY_WORDS, isDestinationAt, resolveComingDay, resolveTargetDay, shiftDate, toWords } from './block-resolver';
import { splitClauses } from './clauses';
import { findDates, findTimes, LEAVES_IT, leavesItToDonna, parseDestination, partOf, type Destination } from './destination';
import type { CoachRequest } from './pending';
import { NEW_ONE } from './second-one';
import { minutesOf } from './wording';

/**
 * Reads what can be read without the model: plain requests, and answers to
 * Donna's last question. Anything it is not sure of is left to the model.
 */

interface Clock { today: string; calendarDate: string }

// ── Requests ────────────────────────────────────────────────────────────────

const LEAD_IN = /^(?:(?:actually|ok(?:ay)?|hey|hi|donna|please|pls|also|and|then|now|no|yes|yeah|wait|sorry|oh|um|hmm|just|so|can you|could you|can i|could i|can we|could we|would you|will you|i want to|i'd like to|i need to|i have to|i|let's|lets|go ahead and)\b[,!.]?\s*)+/i;
/** What can come before a name when someone is spoken to. */
const BEFORE_NAME = String.raw`(?:(?:hey|hi|hello|yo|good (?:morning|afternoon|evening)|ok|okay|alright|well|so|actually|sorry|wait|oh|um|hmm|please|yes|yeah|yep|sure|no|nope|great|cool|perfect|nice|awesome|thanks|thank you|thx|ty|cheers)[\s,.!]+)*`;
const THANK_YOU = String.raw`(?<!\b(?:say|send|write|a|my|to)\s+)\b(?:thanks|thank you|thx|ty|cheers)(?: (?:so much|very much|a lot|again))?`;
/** "Max is ill" is about someone called Max. "Max will you…" is not. */
const ABOUT_THEM = String.raw`(?:is|isn['’]t|was|has|had|and|or|will(?!\s+you\b)|wants?|needs?|said|says|asked|called|cancell?ed|moved)\b`;

/** The message without the coach's name, where it is only there to address the coach. Otherwise unchanged. */
export function withoutName(message: string, name: string): string {
    const text = message.normalize('NFC').trim();
    // A full stop at the end of the name is easily left out
    const spelled = name.replace(/[.\s]+$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]").replace(/ /g, '\\s+');
    // Whole words: not "Maxine", "Max's" or "max-effort"
    const word = String.raw`(?<![\p{L}\p{M}\p{N}]|[\p{L}\p{N}]['’\-])${spelled}(?![\p{L}\p{M}\p{N}]|['’\-][\p{L}\p{N}])\.*`;

    let rest = text;
    const first = text.match(new RegExp(`^(${BEFORE_NAME})${word}(\\s*[,!:;.]+)?\\s*`, 'iu'));
    if (first) {
        const [all, before, mark] = first;
        const after = text.slice(all.length);
        // A coach called Mark, and "mark gym as done"; one called Will, and "will you move gym"
        const itself = (text.match(LEAD_IN)?.[0].length ?? 0) > before.length || VERBS.some(([, verb]) => verb.test(text.slice(before.length)));
        if (mark || !(itself || new RegExp(`^${ABOUT_THEM}`, 'i').test(after))) rest = before + after;
    }
    rest = rest.replace(new RegExp(`(?:\\s*,\\s*|(${THANK_YOU})\\s+)${word}([\\s.!?\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\uFE0F]*)$`, 'iu'),
        (_, thanks = '', end) => thanks + end).trim();
    return rest !== text && /[\p{L}\p{N}]/u.test(rest) ? rest : message;
}

const VERBS: Array<[CoachRequest['kind'], RegExp]> = [
    ['replace', /^(?:replace\s+(?=.+\s(?:with|for)\s)|swap\s+(?=.+\sfor\s))/i],
    // "gonna skip reading tonight": decided, so it goes. "i might skip" is not decided. The "i" may be gone by now.
    ['cancel', /^(?:(?:i?['’]?m |(?:i )?am )?(?:just )?(?:gonna|going to) |i?['’]?ll )?(?:cancel|delete|remove|drop|scrap|skip)\b/i],
    ['move', /^(?:move|reschedule|shift|postpone|delay|push|bring|change|put)\b/i],
    ['move', /^(?:(?:have\s+)?missed|(?:didn't|didn’t|did not|didnt|couldn't|couldn’t) (?:do|get to|make|finish|go to))\b/i],
    ['done', /^(?:have\s+)?(?:finished|completed|(?:am )?done with|did(?!\s+(?:i|you|we|it|that|my|the|donna)\b))\b|^(?:mark|set|check|tick|cross)\b(?=.*\b(?:done|complete[d]?|finished|off)\b)/i],
    // "schedule is too full": a noun
    ['add', /^(?:add|schedule(?!['’]s|\s+(?:is|isn['’]t|looks?|seems?|feels?|was|has|had|gets?|got|will|needs?)\b)|book|block out|pencil in|remind me to)\b/i],
];
/** Bigger than one block, or not a block at all. */
const TOO_BIG = /\b(?:all|everything|every|each|both|rest of|goals?|habits?|commitments?|routines?|settings?|week|weekly|daily|from now on|always|never|don't|don’t|do not|except|unless|if|bedtime|(?:sleep|wake|bed|breakfast|lunch|dinner)(?: up)? times?)\b/i;
const PRONOUN = /^(?:it|that|this|them|that one|this one)\b/i;

/** "Should I skip gym?" wants an opinion. Nothing may change because of it. */
export const asksAdvice = (text: string) =>
    /\b(?:should|shall) (?:i|we)\b|\b(?:is it (?:ok|okay|alright|fine|worth|better|bad|a (?:good|bad) idea)|would it be|do you think|what if)\b|^\W*(?:maybe|perhaps)\b[^?]*\?\s*$/i.test(text);

const ASKING = /\b(?:should|shall) (?:i|we)\b|\b(?:is it (?:ok|okay|alright|fine|worth|better|bad|a (?:good|bad) idea)|would it be (?:ok|okay|better|bad|fine)?|do you think|what if)\b|^\W*(?:maybe|perhaps)\b|\?/gi;
const AGREES = /\b(?:yes|yeah|yep|sure|definitely|absolutely|good (?:idea|call)|makes sense|sounds (?:good|fine|right)|skip|(?:better|best|okay|ok|fine) to (?:rest|skip|stop|wait|move|leave)|take (?:it|them) off|let (?:it|them) go|catch up|cancel|drop (?:it|them)|that works)\b/i;
/** Anything that takes it back, or half of it. Then she asks. */
const HOLDS_BACK = /\b(?:don['’]?t|do not|shouldn['’]?t|wouldn['’]?t|no|not (?:a good|today|yet|worth|skip\w*|really|necessarily)|instead of|keep (?:it|them|the|your|going)|stick|push through|still (?:go|do)|anyway|try to|at least|only if|unless|but|half|short\w*|depends)\b/i;

/** "Should I skip gym then?" "It's better to rest." "Yes": what was asked for, as an order. Null when she did not simply agree. */
export function agreedAdvice(question: string, reply: string): string | null {
    if (!asksAdvice(question) || !AGREES.test(reply) || HOLDS_BACK.test(reply) || reply.trim().endsWith('?')) return null;
    return question.replace(ASKING, ' ').replace(/\s+/g, ' ').trim();
}

export interface ReadRequest extends CoachRequest {
    /** "it", "that": whatever was talked about last */
    refersBack?: boolean;
    /** The words after the verb */
    object: string;
    /** The part of the message that asks, and the parts that say why */
    clause: string;
    reasons: string[];
    /** "put groceries at 6": an addition, unless something of that name is already there */
    orAdd?: ReadRequest | null;
}

export function readRequest(message: string, clock: Clock): ReadRequest | null {
    const text = message.trim();
    if (asksAdvice(text)) return null;
    if (findDates(text, clock.today).some(d => !d.date)) return null; // there is no 31/2
    const parts = splitClauses(text);
    const clauses = parts.map(c => c.text.replace(LEAD_IN, '')).filter(Boolean);
    const found = clauses.flatMap(clause => {
        const verb = VERBS.find(([, pattern]) => pattern.test(clause));
        return verb ? [{ kind: verb[0], clause, object: clause.replace(verb[1], '').trim() }] : [];
    });
    if (found.length !== 1 || TOO_BIG.test(text.replace(/\bthis week\b/i, 'week'))) return null;

    const [{ kind, object }] = found;
    const { clause } = found[0];
    if (!object) return null;
    // Every other part has to be a reason, or add nothing: "and shorten it" is a second request
    const others = parts.filter(c => c.text.replace(LEAD_IN, '') !== clause);
    if (kind !== 'add' && others.some(c => !c.reason && leftover(c.text.replace(LEAD_IN, '').replace(LEAVES_IT, ' '), [], true).length > 0)) return null;
    const asked = parts.filter(c => !c.reason || !others.includes(c)).map(c => c.text).join(', ');
    const refersBack = PRONOUN.test(object);
    const base = { text, object, refersBack, clause, reasons: others.filter(c => c.reason).map(c => c.text) };

    // "put another gym on Friday" is an addition, whatever is there already
    if (kind === 'add' || (/^put\b/i.test(clause) && NEW_ONE.test(object))) return readAddition(clause, base, clock);
    if (kind === 'replace') {
        const [, out, into] = object.match(/^(.+?)\s+(?:with|for)\s+(.+)$/i)!;
        // "swap" with a time in it is an ordinary move, and "replace" needs two names
        if (findTimes(into).length > 0) return null;
        return { ...base, kind, object: out, title: tidyTitle(into.replace(new RegExp(`\\b(?:${DAY_WORDS})\\b`, 'gi'), ' ')) };
    }
    if (kind === 'done') return { ...base, kind };

    if (kind === 'cancel') {
        // "remove 30 min from gym" is not a cancellation
        return /^\d|\b(?:my|the) (?:list|tasks?|todos?)$/i.test(object) && !/\bblock\b/i.test(object) ? null : { ...base, kind };
    }

    // "put gym at 5pm": with this verb any time is where it goes
    const destination = parseDestination(asked, clock, /^put\b/i.test(clause));
    if (!destination && /^(?:change|put|bring)\b/i.test(clause)) return null;
    return {
        ...base, kind, destination, leftToDonna: !destination && leavesItToDonna(asked),
        orAdd: /^put\b/i.test(clause) ? readAddition(clause, base, clock) : undefined,
    };
}

const TIME = String.raw`(?:\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)\b|\d{1,2}:\d{2}\b|noon\b|midday\b|midnight\b)`;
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
        .replace(/^(?:(?:a|an|some|me(?!\s+time)|us|my|the|new|block|event|task|called|named|for|to|of)\s+)+/i, '')
        .replace(/\s+for (?:it|that|this|them)$/i, '')
        .replace(/(?:\s+(?:at|on|for|from|by|in|to|please|pls|block|session))+$/i, '').trim();
    return title.charAt(0).toUpperCase() + title.slice(1);
};

const blankDates = (text: string, { today }: Clock) => findDates(text, today)
    .reduceRight((rest, d) => `${rest.slice(0, d.index).replace(/\b(?:on|for|by)\s+$/i, '')} ${rest.slice(d.index + d.length)}`, text);

/** "for 2 hours", "5:30 to 7" */
export function lengthSaid(said: string): number | undefined {
    const time = findTimes(said)[0];
    if (time) {
        const start = minutesOf(time.readings[time.readings.length - 1]);
        const end = statedEnd(said.slice(0, time.index), said.slice(time.index + time.length), start);
        if (end) return end - start;
    }
    return statedLength(said) ?? undefined;
}

function readAddition(clause: string, base: Pick<ReadRequest, 'text' | 'object' | 'refersBack' | 'clause' | 'reasons'>, clock: Clock): ReadRequest | null {
    // The rest of the message too: "add milk and eggs at 6" was split at "and"
    const said = base.text.slice(base.text.toLowerCase().indexOf(clause.toLowerCase()))
        .replace(/^(?:add|put|schedule|book|block out|pencil in|remind me to)\b/i, '').trim().replace(NEW_ONE, '');
    const toList = /\b(?:to|on|in) (?:my |the )?(?:to-?do |task |shopping )?(?:list|todos?|tasks)\b/i;
    const reminder = /^remind/i.test(clause);
    // "put a movie there": where that is was said before
    if (/\bthere\b/i.test(said)) return null;
    if (base.refersBack || /^(?:more|another|\d)/i.test(said) || /\bto (?:my |the )?(?:gym|reading|study)\b/i.test(said)) return null;

    const title = tidyTitle(WHEN.reduce((rest, pattern) => rest.replace(pattern, ' '), blankDates(said, clock).replace(toList, ' ')).replace(/[.!?]+$/, ''));
    // Left over from a time that was only half read: "Friday, 6 or so"
    if (/\s,|\bor so\b/i.test(title)) return null;
    if (!title || /^(?:day|week|schedule|something|time)$/i.test(title) || title.length > 80) return null;

    const destination = parseDestination(said, clock, true);
    const minutes = lengthSaid(said);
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
    if (/^undo\b/i.test(text) && text.split(/\s+/).length <= 7) return 'undo';
    if (/^(?:revert|reverse)(?: (?:it|that|this|(?:the|that|my) (?:last )?change))?$/i.test(text)) return 'undo';
    if (/^(?:go back|(?:put|move|change) (?:it|that|them) back|take (?:it|that) back)$/i.test(text)) return 'undo';
    if (/^(?:(?:no|nah|nope|actually)[,\s]+)*(?:leave|keep|put) (?:it|that|them) (?:back )?(?:where|how|as|like|the way) (?:it|they) (?:was|were)(?: before)?$/i.test(text)) return 'cancel';
    if (/^(?:cancel (?:that|it|that change)|(?:have |'ve )?changed my mind)$/i.test(text)) return 'cancel';
    return null;
}

// ── Answers ─────────────────────────────────────────────────────────────────

export interface Choice {
    id: string; date?: string; start?: string;
    /** It replaces or shortens something, so naming its time is not enough to pick it. */
    costs?: boolean;
}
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
/** "ok good night" ends the talk. The "ok" in it is not a yes. */
const GOODBYE = /\b(?:good ?night|gn|bye|goodbye|see (?:you|ya)|ttyl|talk (?:to you )?later)\b/i;
/** "ok thanks" to a list of times is good manners, not a choice. */
const POLITE = /^(?:ok|okay|cool|great|perfect|sure)?[,.!\s]*(?:thanks|thank you|ty|cheers)[.!\s]*$/i;
const ORDINALS: Array<[RegExp, number]> = [
    [/\b(?:first|1st|option (?:1|one))\b/i, 0], [/\b(?:second|2nd|option (?:2|two))\b/i, 1],
    [/\b(?:third|3rd|option (?:3|three))\b/i, 2], [/\blast\b/i, -1],
];
/** "maybe later", "forget it": about the question, not about a time. "Leave it to you" is not one. */
const DROPS = /\b(?:forget (?:it|that|about it)|leave it(?! (?:up )?(?:to|with) you)|never ?mind|drop it|not (?:now|right now|yet)|don(?:'|’)?t bother|(?:ask|tell|remind) me later|maybe (?:later|another (?:time|day))|some other time)\b/i;
/** "the later one", of two on offer. */
const BY_ORDER = /\bthe (earlier|earliest|later|latest)\b|\b(earlier|later) (?:one|option|slot)\b/i;
const byOrder = <T>(text: string, list: T[], when: (item: T) => string): T | undefined => {
    const word = text.match(BY_ORDER);
    if (!word) return undefined;
    const sorted = [...list].sort((a, b) => when(a).localeCompare(when(b)));
    return /earl/i.test(word[0]) ? sorted[0] : sorted[sorted.length - 1];
};
const FILLER = new Set(`hmm hm um uh nah a about again and around at be better can could day did do does fine for go good great how i i'd i'll i'm in instead is it it's
    just let's lets like make maybe me mean meant my no of ok okay on one or option perfect please pls prefer slot so sounds sure thanks that that's the them
    then there think this time to try want we what which with work works would yes yeah yep yup you slot block early late earlier later than
    move put reschedule shift change wait actually sorry oh oops`.split(/\s+/));

/** Harmless in an answer, but in a request they change what is meant. */
const MEANINGFUL = new Set(['early', 'earlier', 'late', 'later', 'than', 'instead', 'no']);
const REQUEST_FILLER = new Set(`as done complete completed finished off due had have was were booked planned scheduled calendar schedule
    session block blocks event appointment donna also just really now o'clock`.split(/\s+/));

/**
 * Words that say more than "when", "which one" or "yes". `strict` is for a new
 * request: amounts and numbers count too, and `unread` has dealt with the days and times.
 */
function leftover(message: string, known: string[], strict = false): string[] {
    if (strict) {
        return toWords(message).filter(w => !known.includes(w) && (MEANINGFUL.has(w) || !(FILLER.has(w) || REQUEST_FILLER.has(w))));
    }
    const ranges = findTimes(message);
    let text = [...message].map((c, i) => (ranges.some(t => i >= t.index && i < t.index + t.length) ? ' ' : c)).join('');
    text = text
        .replace(new RegExp(`\\b(?:${DAY_WORDS})\\b`, 'gi'), ' ')
        .replace(/\b(?:morning|afternoon|evening|night)s?\b/gi, ' ')
        .replace(/\b(?:(?:right|straight|directly|immediately|just)\s+)?(?:after|before)\s+(?:my\s+|the\s+)?[\p{L}]+\b/giu, ' ')
        .replace(/\b(?:half an hour|(?:\d+|an?|one|two|three)\s*(?:hours?|hrs?|minutes?|mins?))\b/gi, ' ')
        .replace(/\bwhat about\b|\bhow about\b|\bdo it\b|\bgo (?:for it|ahead)\b/gi, ' ');
    for (const [pattern] of ORDINALS) text = text.replace(pattern, ' ');
    return toWords(text).filter(w => !/^\d+$/.test(w) && !FILLER.has(w.replace(/’/g, "'")) && !known.includes(w));
}

/** "thanks", "ok great": nothing is asked. "ok" alone may still mean yes to something. */
export const isThanks = (message: string) =>
    /^(?:(?:ok(?:ay)?|cool|great|perfect|nice|awesome|thanks|thank you|thx|ty|cheers)\b(?: (?:so much|very much|a lot|again|donna)\b)*[\s,.!\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F]*)+$/iu.test(message.trim())
    && !/^ok(?:ay)?\W*$/i.test(message.trim());

/** Only a goodbye, and nothing asked: what she says back. "good night, move gym to 5" is a request. */
export function goodbye(message: string): string | null {
    const text = message.trim();
    if (!GOODBYE.test(text) || !/^(?:(?:ok(?:ay)?|alright|well|thanks?|thank you|thx|good ?night|gn|bye+|goodbye|see (?:you|ya)|ttyl|talk (?:to you )?later|later|tomorrow|donna|for now|then|im|i['’]?m|going|off|to|bed|sleep)\b[\s,.!\p{Extended_Pictographic}\uFE0F]*)+$/iu.test(text)) return null;
    return /\b(?:night|gn|bed|sleep)\b/i.test(text.replace(/goodnight/i, 'night')) ? 'Good night. Sleep well.' : 'See you later.';
}

/** "my next block", "the next one", "what's next". Not "next Friday" or "the next two". */
export const NEXT_BLOCK = /^(?:(?:(?:my|the)\s+)?next\s+(?:block|one|session|event|task|thing)|what(?:['’]?s| is)\s+next)\b/i;

interface Target { title: string; date: string; start_time: string; end_time: string }

/**
 * What a request says that has not been understood, once it is known which blocks
 * it could be about. Anything here means the shortcut would act on half a message.
 */
export function unread(read: ReadRequest, targets: Target[], clock: Clock): string[] {
    const { kind, clause, destination } = read;
    const moves = kind === 'move';
    const goesTo = (index: number) => moves && (/^put\b/i.test(clause) || isDestinationAt(clause, index));
    let text = clause;
    const take = (index: number, length: number) => { text = text.slice(0, index) + ' '.repeat(length) + text.slice(index + length); };
    const left: string[] = [];

    // Each day and time is either where one of these blocks is, or the one place it goes to
    const days = [
        ...[...clause.matchAll(new RegExp(`\\b(?:${DAY_WORDS}|yesterday)\\b(?:['’]s)?`, 'gi'))].map(m => ({ index: m.index!, length: m[0].length, word: m[0] })),
        ...findDates(clause, clock.today).map(d => ({ ...d, word: clause.slice(d.index, d.index + d.length) })),
    ];
    let went = 0;
    for (const day of days) {
        take(day.index, day.length);
        if (goesTo(day.index)) { if (++went > 1) left.push(day.word); continue; }
        const date = 'date' in day ? day.date : (kind === 'done' ? resolveTargetDay : resolveComingDay)(day.word, clock.today).targetDate;
        const evening = /tonight|evening/i.test(day.word);
        const fits = targets.some(t => (t.date === date || (t.date === clock.calendarDate && /^(?:today|tonight|this)/i.test(day.word)))
            && (!evening || partOf(t.start_time) === 'evening'));
        if (!fits && !read.refersBack) left.push(day.word);
    }
    went = 0;
    for (const time of findTimes(clause)) {
        take(time.index, time.length);
        if (goesTo(time.index) || (moves && /^put\b/i.test(clause))) { if (++went > 1) left.push('time'); continue; }
        // "cancel gym from 14:30" is the end of it, not all of it
        const limit = !moves && /\b(?:from|until|till|after|before|by)\s+$/i.test(clause.slice(0, time.index));
        if (limit || !targets.some(t => time.readings.some(r => blockContainsTime(t, r)))) left.push('time');
    }
    for (const part of clause.matchAll(/\b(morning|afternoon|evening|night)\b/gi)) {
        if (!text.slice(part.index!, part.index! + part[0].length).trim()) continue; // in "this evening"
        take(part.index!, part[0].length);
        const wanted = part[0].toLowerCase() === 'night' ? 'evening' : part[0].toLowerCase();
        if (!(moves && destination?.part === wanted) && !targets.some(t => partOf(t.start_time) === wanted)) left.push(part[0]);
    }

    if (moves && destination) {
        if (destination.near) text = text.replace(new RegExp(`\\b${destination.near.side}\\s+(?:my\\s+|the\\s+)?${destination.near.name.replace(/[^\p{L}\p{N} ]/gu, '.')}`, 'iu'), ' ');
        if (destination.shift !== undefined) {
            text = text.replace(/\b(?:by\s+)?(?:half an hour|(?:\d+(?:\.\d+)?|an?|one|two|three)\s*(?:hours?|hrs?|h|minutes?|mins?|m)\b|(?<=by\s+)\d+)/i, ' ')
                .replace(/\b(?:back|forward|later|earlier|sooner|ahead)\b/i, ' ');
        }
        // What leads to the time she used: "by 5pm", "until 6"
        if (destination.times) text = text.replace(/\b(?:after|before|from|until|till|onto|into)\b/i, ' ');
        text = text.replace(/\b(?:onto|into)\b/gi, ' ');
    }
    if (read.leftToDonna) text = text.replace(LEAVES_IT, ' ');
    const verb = VERBS.find(([k, pattern]) => k === kind && pattern.test(text));
    if (verb) text = text.replace(verb[1], ' ');
    text = text.replace(/\bfrom (?:my |the )?(?:calendar|schedule|day|list|to-?dos?)\b|\bfrom\s*$/i, ' ').replace(/\bby\b/i, moves ? ' ' : 'by');

    const known = [...targets.map(t => t.title), read.title || ''].flatMap(toWords);
    return [...left, ...leftover(text, known, true)];
}

/** "is tomorrow better?" wants an opinion on an option. "how about 5pm?" picks one. */
export const asksAboutOption = (message: string) =>
    /^(?:(?:and|so|ok|okay|hm+|but)[\s,]+)*(?:(?:is|are)\b(?!\s+(?:fine|good|ok|okay|great)\b)|(?:would|does)\b(?!\s+be\b))/i.test(message.trim());

export function readAnswer(message: string, clock: Clock, waiting: {
    /** Title of the block being talked about */
    subject?: string;
    options?: Choice[];
    candidates?: Candidate[];
}): Answer {
    const text = message.trim();
    if (NO.test(text)) return { type: 'drop' };
    const dates = findDates(text, clock.today);
    if (GOODBYE.test(text) || asksAboutOption(text) || dates.some(d => !d.date)) return { type: 'new' };

    const { options = [], candidates = [] } = waiting;
    const known = [waiting.subject || '', ...candidates.map(c => c.title)].flatMap(toWords);
    const extra = leftover(dates.reduceRight((rest, d) => `${rest.slice(0, d.index)} ${rest.slice(d.index + d.length)}`, text), known);
    // "later" on its own is not "you pick"
    const leaves = leavesItToDonna(text.replace(/\blater\b/gi, ' '));
    const destination = parseDestination(text, clock, true);
    if (!destination && DROPS.test(text)) return { type: 'drop' };
    if (extra.length > 0) {
        return leaves && text.split(/\s+/).length <= 6 ? { type: 'chosen' } : { type: 'new' };
    }

    const ordinal = ORDINALS.find(([pattern]) => pattern.test(text));

    // "Do you mean Studying at 08:00?" "Yes"
    if (candidates.length === 1 && YES.test(text) && !/^(?:no|nope|nah)\b/i.test(text)) return { type: 'which', ids: [candidates[0].id], destination };
    if (candidates.length > 0) {
        const which = pickCandidates(text, candidates, ordinal?.[1], destination);
        if (which) return which;
    }
    // "no, it's okay" has an "okay" in it, and is still a no
    if (/^(?:no|nope|nah)\b/i.test(text) && !destination && !ordinal && !BY_ORDER.test(text)
        && !leavesItToDonna(text.replace(/\b(?:later|whatever)\b/gi, ' '))) return { type: 'drop' };
    if (candidates.length > 0) {
        // nothing below is about which block
    } else if (options.length > 0) {
        const bare = text.match(/^(\d)[.!\s]*$/);
        const index = ordinal ? ordinal[1] : bare && +bare[1] >= 1 && +bare[1] <= options.length ? +bare[1] - 1 : null;
        const timed = options.filter(o => o.date && o.start);
        const byPlace = index === null ? byOrder(text, timed, o => `${o.date} ${o.start}`) : options.at(index);
        if (byPlace) return { type: 'option', id: byPlace.id };
        // "tomorrow evening" and "tomorrow after gym" say more than the day
        if ((destination?.date || destination?.times) && !destination.near && destination.shift === undefined) {
            const matching = timed.filter(o => !o.costs
                && (!destination.part || partOf(o.start!) === destination.part)
                && (!destination.date || o.date === destination.date)
                && (!destination.times || (destination.bound === 'at' && destination.times.includes(o.start!.slice(0, 5)))));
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

    const placed = byOrder(text, candidates, c => `${c.date} ${c.start_time}`);
    if (placed) return { type: 'which', ids: [placed.id], destination: null };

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
