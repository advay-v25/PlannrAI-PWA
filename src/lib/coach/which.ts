import { DAY_WORDS, hasEnded, isDestinationAt, isImmutableTarget, shiftDate, STOPWORDS, toWords, blockContainsTime } from './block-resolver';
import { splitClauses } from './clauses';
import { findDates, findTimes, partOf, type DayPart } from './destination';
import { hhmm, minutesOf } from './wording';

/**
 * Is this the block they mean? The AI says which one, and this looks at what they wrote:
 * a name, a day, a time, "the one after lunch", or "it" with the messages before.
 * The wrong block is the worst mistake there is, so whatever does not fit is asked.
 */

// ── What they wrote, in full ────────────────────────────────────────────────

const NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const NUMBER = `(${NUMBERS.join('|')}|\\d{1,2})`;
const digits = (word: string) => (/^\d/.test(word) ? +word : NUMBERS.indexOf(word.toLowerCase()) + 1);
const SHORT: Array<[RegExp, string | ((...m: string[]) => string)]> = [
    [/\b(?:tmr+w?|tmw|2mr+w?|tom+or+ow|tommorr?ow|tomm?orow)\b/gi, 'tomorrow'], [/\b(?:tdy|2day)\b/gi, 'today'], [/\b(?:tonite|2nite|2night)\b/gi, 'tonight'],
    [/\bmon\b/gi, 'monday'], [/\btues?\b/gi, 'tuesday'], [/\bweds?\b/gi, 'wednesday'], [/\bthu(?:rs?)?\b/gi, 'thursday'],
    [/\bfri\b/gi, 'friday'], [/\bsat\b(?!\s+(?:down|next|on|in|with|at the))/gi, 'saturday'], [/\bsun\b(?<!\bthe sun)/gi, 'sunday'],
    [/(?<=\b(?:move|push|shift|re-?schedule|re-?sched|postpone|cancel|skip) the )sun\b/gi, 'sunday'],
    [/\b(?:padh?ai|padhna|padhne)\b/gi, 'studying'],
    [/\bsom(?:a|)?[vw]aa?r\b/gi, 'monday'], [/\bmangal[vw]aa?r\b/gi, 'tuesday'], [/\bbudh[vw]aa?r\b/gi, 'wednesday'], [/\b(?:guru|veer|bruhaspati)[vw]aa?r\b/gi, 'thursday'],
    [/\bshukra?[vw]aa?r\b/gi, 'friday'], [/\bshani[vw]aa?r\b/gi, 'saturday'], [/\b(?:ravi|it)[vw]aa?r\b/gi, 'sunday'],
    [new RegExp(`\\bhalf past ${NUMBER}\\b`, 'gi'), (_, h) => `${digits(h)}:30`],
    [new RegExp(`\\bquarter past ${NUMBER}\\b`, 'gi'), (_, h) => `${digits(h)}:15`],
    [new RegExp(`\\bquarter to ${NUMBER}\\b`, 'gi'), (_, h) => `${digits(h) - 1 || 12}:45`],
    [new RegExp(`\\b${NUMBER}\\s*o['’]?\\s?clock\\b`, 'gi'), (_, h) => `${digits(h)}:00`],
    [/(?<=[a-z]{2} )n(?= [a-z]{2})/gi, 'and'], [/\b(\d{1,2}) ?baje\b/gi, '$1:00'], [/\bh\/?w\b/gi, 'homework'], [/\bre-?sched\b/gi, 'reschedule'],
    [new RegExp(`\\b(at|to|by|after|before|until|till) (${NUMBERS.join('|')})\\b(?!\\s+(?:of|more|hours?|minutes?|days?|weeks?|blocks?|things?))`, 'gi'), (_, lead, h) => `${lead} ${digits(h)}`],
];
/** "tmrw", "sat", "3 o'clock", "half past five": what the code looks at. The AI gets what was written. */
export const inFull = (text: string): string => SHORT.reduce((rest, [short, full]) => rest.replace(short, full as any), text);

// ── Names ───────────────────────────────────────────────────────────────────

/** Words in a title that do not tell it from any other. */
const COMMON = new Set([...STOPWORDS, 'morning', 'afternoon', 'evening', 'night', 'session', 'daily', 'weekly', 'your', 'you', 'part', 'shortened']);

/** One letter wrong, missing, extra, or two swapped. */
function oneOff(a: string, b: string): boolean {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    const [x, y] = [a.slice(i), b.slice(i)];
    return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1)
        || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
/** "study" for Studying, "math" for Maths, "studing": the same word. */
export function sameWord(said: string, title: string): boolean {
    const [a, b] = [said, title].map(w => w.replace(/['’]s$/, ''));
    if (a === b) return true;
    // "studied" for Studying
    if (/ied$/.test(a) && a.length > 5 && b === a.replace(/ied$/, 'ying')) return true;
    const [short, long] = a.length < b.length ? [a, b] : [b, a];
    if (short.length >= 4 && long.startsWith(short) && long.length - short.length <= 3) return true;
    return short.length >= 5 && oneOff(a, b);
}

const titleOf = (b: any): string => (b.title || b.context || '').trim();
const wordsOf = (b: any) => {
    const all = toWords(titleOf(b)).filter(w => w.length > 1);
    const telling = all.filter(w => !COMMON.has(w));
    // A block called just "Morning" has nothing else to go by
    return telling.length > 0 ? { words: telling, all: false } : { words: all, all: true };
};
export const sameTitle = (a: any, b: any) => toWords(titleOf(a)).join(' ') === toWords(titleOf(b)).join(' ');

/** The blocks whose name is in the text. "Maths homework" is not Maths, and "maths" is Maths before it is Maths homework. */
export function namedIn<B>(text: string, blocks: B[]): B[] {
    const said = toWords(text);
    const hits = blocks.flatMap(block => {
        const { words, all } = wordsOf(block);
        const at = words.map(w => said.findIndex(s => sameWord(s, w)));
        const found = at.filter(i => i >= 0);
        return found.length > 0 && (!all || found.length === words.length)
            ? [{ block, found: new Set(found), full: found.length === words.length, exact: words.every((w, i) => said[at[i]] === w) }] : [];
    });
    const within = (a: Set<number>, b: Set<number>) => [...a].every(i => b.has(i));
    return hits.filter(h => !hits.some(o => o !== h && !sameTitle(o.block, h.block) && within(h.found, o.found)
        && (o.found.size > h.found.size || (o.full && !h.full) || (o.full && h.full && o.exact && !h.exact)))).map(h => h.block);
}

// ── Days, times and other ways to point ─────────────────────────────────────

export interface Clock { today: string; calendarDate: string; time: string }
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export interface DaySaid { index: number; word: string; dates: string[] }
/** The days in a text, each with the dates it can be. "Friday" is the coming one, or the last one. */
export function daysSaid(text: string, clock: Clock): DaySaid[] {
    const { today, calendarDate } = clock;
    const list: DaySaid[] = findDates(text, today).flatMap(d => (d.date ? [{ index: d.index, word: text.slice(d.index, d.index + d.length), dates: [d.date] }] : []));
    for (const m of text.matchAll(new RegExp(`\\b(?:day after tomorrow|${DAY_WORDS}|yesterday|kal|aaj|parso)\\b`, 'gi'))) {
        const word = m[0].toLowerCase();
        const weekday = WEEKDAYS.indexOf(word.replace(/^next\s+/, ''));
        const ahead = (weekday - new Date(`${today}T12:00:00Z`).getUTCDay() + 7) % 7;
        const dates = weekday >= 0 && word.startsWith('next') ? [shiftDate(today, ahead || 7)] : word === 'tomorrow' ? [shiftDate(today, 1)] : word === 'yesterday' ? [shiftDate(today, -1), ...(calendarDate !== today ? [today] : [])]
            : word === 'day after tomorrow' ? [shiftDate(today, 2)]
                : word === 'kal' ? [shiftDate(today, 1), shiftDate(today, -1)] : word === 'parso' ? [shiftDate(today, 2), shiftDate(today, -2)]
                    : weekday >= 0 ? [shiftDate(today, ahead || 7), shiftDate(today, ahead - 7), ...(ahead ? [] : [today])]
                        // After midnight "today" can be either, and above "yesterday" the day that just ended
                        : [...new Set([today, calendarDate])];
        list.push({ index: m.index!, word: m[0], dates });
    }
    // "Skip gym tomorrow, not today"
    return list.filter(d => !/\bnot\s+$/i.test(text.slice(0, d.index))).sort((a, b) => a.index - b.index);
}

/** "Thursday's guitar", "aaj ka guitar" */
export const OWNED = /^(?:['’]s| ka| ki| ke| wal[aei])\b/i;
/** "Thursday instead", "tomorrow works": there it is where it goes */
const GOES_THEN = /^(?: (?:morning|afternoon|evening|night))? (?:instead|works|would work|(?:is|would be) (?:better|fine|good|great|free|ok(?:ay)?)|would (?:suit|fit)|suits|fits)\b/i;
/** "Put it on Thursday", "do guitar on Thursday". Not "didn't do guitar on Thursday". */
const PUTS_THERE = /\b(?:put|fit|squeeze|slot|stick|do|have|schedule|plan|book|set|play|place|add|go|be|happen|make|rather|prefer)\b[^.,;!?]*$/i;
const DID_NOT = /(?:\bnot|\bnever|n['’]?t|\bnahi|\bmissed)\b[^.,;!?]*$/i;
/** "...the guitar on Thursday somewhere else", "... longer", "... to Saturday": the place comes behind it, or there is none */
const AND_THEN = /^(?: (?:morning|afternoon|evening|night))? (?:to |onto |until |till |somewhere|some ?(?:time|where)|another|a (?:different|new|better)|an? (?:half )?hour|longer|shorter|for \d|\d+ ?(?:m|min\w*|h|hrs?|hours?)\b)/i;
const PART_BEHIND = /^\s+(morning|afternoon|evening|night)\b/i;

/**
 * The days in a text that say which block it is, because it is on that day: "reschedule the guitar on Thursday", with
 * it on Thursday. That counts for today as well. They are a place only when the words say so: "to Thursday".
 */
export function daysOfIt(text: string, block: any, clock: Clock): Array<{ index: number; length: number }> {
    const isIt = (part: string) => namedIn(part, [block]).length > 0;
    // "Do it on Thursday": "it" says which one, so the day does not
    const named = isIt(text) || /\b(?:one|block|session|class)\b/i.test(text) || findTimes(text).some(t => t.readings.includes(hhmm(block.start_time)) && !isDestinationAt(text, t.index));
    return daysSaid(text, clock).flatMap(({ index, word, dates }) => {
        const before = text.slice(0, index), after = text.slice(index + word.length);
        // "Wednesday's reading", "the wednesday reading": that is never a place, whichever one the AI took
        const close = isIt(after.replace(OWNED, '').replace(PART_BEHIND, '').trim().split(/\s+/).slice(0, 2).join(' ')) && /^(?:['’]s)?\s/i.test(after);
        // "I can't make it to today's guitar"
        if (isDestinationAt(text, index) && !(close && OWNED.test(after))) return [];
        if (!dates.includes(block.date) && !close) return [];
        const behind = after.match(PART_BEHIND), length = word.length + (behind && partsSaid(behind[1])[0] === partOf(block.start_time) ? behind[0].length : 0);
        // "Tonight", with it this morning, is not when it is
        const [part] = partsSaid(word);
        if (!close && part && part !== partOf(block.start_time)) return [];
        const its = close || OWNED.test(after) || /\bfrom\s+$/i.test(before) || /\bone (?:on|from)\s+$/i.test(before);
        if (!its && (!named || GOES_THEN.test(after) || (PUTS_THERE.test(before) && !DID_NOT.test(before) && !AND_THEN.test(after)))) return [];
        // "On", "from", and the "earlier" of "I missed it earlier today", go with it
        const start = before.search(/(?:\bearlier\s+)?(?:\b(?:on|from)\s+)?$/i);
        return [{ index: start, length: index + length - start }];
    });
}
/** The text without those days, so that nothing takes them for the place. */
export const withoutItsOwnDays = (text: string, block: any, clock: Clock): string => daysOfIt(text, block, clock)
    .reduceRight((rest, d) => `${rest.slice(0, d.index)}${' '.repeat(d.length)}${rest.slice(d.index + d.length).replace(/^(?:['’]s)(?=\s)/i, '  ')}`, text);

/**
 * Did they say that it goes to this day, when that is not this week? "Next Thursday", "to Thursday", "on the 7th".
 * The name of the day it is on already does not say so.
 */
export function saidThatDay(text: string, date: string, block: any, clock: Clock): boolean {
    const rest = withoutItsOwnDays(inFull(text), block, clock);
    return daysSaid(rest, clock).some(d => d.dates.includes(date)) || /\bnext week\b|\bweekend\b/i.test(rest);
}

const PART_WORDS: Array<[RegExp, DayPart]> = [
    [/\b(?:morning|subah|first thing|(?:after|when|once) i(?:['’]?ve)? w[ao]ke(?:n)?(?: up)?)\b/i, 'morning'], [/\b(?:afternoon|dopahar)\b/i, 'afternoon'], [/\b(?:evening|tonight|night|shaam|raat)\b/i, 'evening'],
];
export const partsSaid = (text: string): DayPart[] => PART_WORDS.filter(([word]) => word.test(text)).map(([, part]) => part);

/** What a request says about where it goes, so that the rest can say which block it is. */
export interface Goes { date?: string; time?: string; part?: string; besideId?: string }
export interface Look {
    blocks: any[];
    clock: Clock;
    kind: 'move' | 'cancel' | 'done' | 'replace' | 'swap';
    /** The messages before this one: what "it" can be */
    about?: string;
    /** The message this one corrects: its day counts when this one names none */
    before?: string;
    /** What the chat is about: that comes before the messages before */
    topic?: string[];
    /** What was changed last, for when two of the same name fit equally well */
    recent?: string[];
}

const LAST = /\b(?:my|the)\s+last\s+(?:block|one|session|event|task|thing)\b/i;
const NEXT = /\b(?:my|the)\s+next\s+(?:block|one|session|event|task|thing)\b/i;
export const BESIDE = /\b(?:one|ones|thing|block|session|class|task|what(?:ever)?(?:['’]s| is| comes| i(?:['’]ve)?(?: have)?(?: got)?)?)\s+(?:that(?:['’]s| is| comes)\s+)?(?:right |just )?(after|before|baad|pehle)\s+(?:my\s+|the\s+)?([\p{L}][\p{L}\p{N}' ]*?)(?=\s+(?:to|by|till|until|on|at|and|today|tonight|tomorrow|please|pls)\b|[.,!?]|$)/iu;
const MISSED = /\b(?:missed|didn['’]?t|did not|couldn['’]?t|could not|yesterday|earlier|chhoot|reh gaya)\b/i;
/** Words of the request itself, in English and Hinglish: none of them names a block. */
const PLAIN = new Set(`a about actually after again all also am an and another any as at back be because before both but by can cant can't cancel change could day days delete delay did didnt didn't do does doing done dont don't
    earlier early else finish finished fine for forward from gonna go going good great had has have hey hi hour hours how i i'd i'll i'm if im in instead into is it it's its just keep last late later let lets like little longer make maybe me mean meant min mins minute minutes miss missed missing
    move moved my need new next no nope not now of off ok okay on one ones only or other our out part please pls postpone push put really remove reschedule right same schedule session shift short shorter should skip slot so some something somewhere sorry
    swap switch take thanks that that's the them then there these they thing things think this those time times to today tomorrow tonight too until till up us use wait want wanna was we well what whatever when where which will with won't wont work would yes yeah yesterday you your
    block blocks calendar drop earlier everything first free half nice nicer happening happen aint ain't isn't isnt doing gotten needs need has find time times space room fit squeeze get getting busy possible give new somewhere else home tonight energy able play plan postponed replace rest second start than
    morning afternoon evening night monday tuesday wednesday thursday friday saturday sunday am pm noon o'clock bit
    lol lmao haha sry srry ngl tbh rn ig idk imo btw bro bruh dude man yo hmm uh um ugh pls plz kinda sorta gonna gotta wanna
    stick catch give slot place scratch ditch scrap dekhenge over week weekend
    ill id whenever other skipping cancelling canceling dropping removing deleting bail bailing
    mera meri mere apna apni baje kal aaj parso ka ki ke ko kar karo kardo do de dena dedo hai hain ho mein me se par pe usko use isko ise ye yeh wo woh uska iska hata hatao hatado baad pehle subah shaam raat dopahar nahi mat bhi wala wali aur bhai yaar hoga hogi payega payegi paunga paungi paega paegi paaunga sakta sakti nhi nahin nai jayega jayegi reh rah liye jagah hoti hota raha rahi because cuz coz`.split(/\s+/));

/** Anything in the text that could be a name, and that no block has. */
export const unknownWords = (text: string, blocks: any[]): string[] => {
    const known = blocks.flatMap(b => toWords(titleOf(b)));
    return toWords(text).filter(w => w.length > 1 && !/^\d/.test(w) && !PLAIN.has(w.replace(/['’]s$/, '')) && !PLAIN.has(w) && !known.some(k => sameWord(w, k)));
};

/** Only the parts of the message that are about this block. "Move gym to 6 and cancel tomorrow's reading" has two. */
function partsAbout(text: string, block: any): string {
    const parts = splitClauses(text).map(c => c.text).filter(part => namedIn(part, [block]).length > 0);
    return parts.length > 0 ? parts.join(', ') : text;
}

const isOpen = (b: any) => ['planned', 'in_progress'].includes(b.status || 'planned');

/** Of blocks with one name: those that fit the day, the time and the part of the day they wrote, and then the likeliest day. */
function likeliest(same: any[], text: string, goes: Goes, look: Look): { fits: any[]; elsewhere: boolean } {
    const { clock, kind } = look;
    const days = daysSaid(text, clock).filter(d => !(goes.date && d.dates.includes(goes.date)) && !isDestinationAt(text, d.index));
    const times = findTimes(text).filter(t => !(goes.time && t.readings.includes(goes.time)) && !isDestinationAt(text, t.index));
    const parts = partsSaid(text).filter(p => p !== goes.part);
    let fits = same;
    const narrow = (to: any[]) => { fits = to; return to.length === 0; };
    if (days.length > 0 && narrow(fits.filter(b => days.some(d => d.dates.includes(b.date))))) return { fits: same, elsewhere: true };
    if (times.length > 0) {
        const starts = fits.filter(b => times.some(t => t.readings.includes(hhmm(b.start_time))));
        if (narrow(starts.length > 0 ? starts : fits.filter(b => times.some(t => t.readings.some(r => blockContainsTime(b, r)))))) return { fits: same, elsewhere: true };
    }
    // Two of one name on a day: "the evening one". A part of the day alone never says that it is not there
    const inPart = fits.filter(b => parts.includes(partOf(b.start_time)));
    if (inPart.length > 0) fits = inPart;

    const over = (b: any) => hasEnded(b, clock);
    // The missed one they are talking about, and not tomorrow's of the same name
    const topic = days.length === 0 && times.length === 0 && inPart.length === 0 ? fits.filter(b => look.topic?.includes(b.id) && (kind === 'move' || !over(b))) : [];
    if (topic.length === 1) return { fits: topic, elsewhere: false };
    const ahead = fits.filter(b => !over(b) && isOpen(b));
    const behind = fits.filter(b => over(b) || !isOpen(b));
    if (kind === 'done') {
        const begun = fits.filter(b => isOpen(b) && (over(b) || (b.date === clock.calendarDate && minutesOf(b.start_time) <= minutesOf(clock.time))));
        fits = begun.length > 0 ? lastDay(begun) : ahead.length > 0 ? ahead : behind;
    } else if (kind === 'move' && MISSED.test(text) && behind.some(b => b.status !== 'done')) {
        const open = behind.filter(b => b.status !== 'done'), missed = open.filter(b => b.status === 'missed');
        fits = lastDay(missed.length > 0 && /\bmissed\b/i.test(text) ? missed : open);
    } else if (ahead.length > 0) {
        // "Thursday" on a Thursday is today first. Today's is over and there is one next week: it can be either
        const isToday = (b: any) => b.date === clock.today || b.date === clock.calendarDate;
        const over = days.some(d => d.dates.length > 2) && !ahead.some(isToday) ? behind.filter(b => isToday(b) && b.status !== 'done') : [];
        fits = [...over, ...ahead];
    }
    else fits = lastDay(behind);

    if (fits.length > 1 && days.length === 0 && look.before) {
        const said = daysSaid(look.before, clock).filter(d => !isDestinationAt(look.before!, d.index));
        const then = fits.filter(b => said.some(d => d.dates.includes(b.date)));
        if (then.length > 0) fits = then;
    }
    if (fits.length > 1 && days.length === 0) {
        const today = fits.filter(b => b.date === clock.calendarDate || b.date === clock.today);
        if (today.length > 0) fits = today;
    }
    const recent = fits.filter(b => look.recent?.includes(b.id));
    if (fits.length > 1 && recent.length === 1) fits = recent;
    return { fits, elsewhere: false };
}
const lastDay = (blocks: any[]) => {
    const last = blocks.map(b => b.date).sort().at(-1);
    return blocks.filter(b => b.date === last);
};

/** What this text says about which block it is. `fits` is empty when it says nothing. */
export function pointsAt(text: string, goes: Goes, look: Look, /** The one that is thought to be meant */ guess?: any): { fits: any[]; how: 'name' | 'place' | 'context' | 'nothing'; elsewhere?: boolean; named: any[] } {
    const movable = look.blocks.filter(b => !isImmutableTarget(b));
    // "move gym after maths": Maths is where it goes
    const beside = look.blocks.find(b => b.id === goes.besideId);
    const own = beside ? movable.filter(b => !sameTitle(b, beside)) : movable;
    const named = namedIn(text, own);
    const { clock } = look;

    const next = text.match(BESIDE);
    if (next && !(guess && namedIn(text, [guess]).length > 0)) {
        const days = daysSaid(text, clock).filter(d => !(goes.date && d.dates.includes(goes.date)));
        const date = days[0] ? days[0].dates[0] : clock.calendarDate;
        const onDay = look.blocks.filter(b => b.date === date && b.status !== 'cancelled').sort((a, b) => a.start_time.localeCompare(b.start_time));
        const at = onDay.findIndex(b => namedIn(next[2], [b]).length > 0);
        if (at >= 0) {
            const after = /after|baad/i.test(next[1]);
            const found = (after ? onDay.slice(at + 1) : onDay.slice(0, at).reverse())
                // Meals and routines are passed over. A class is not: that one she can only say no to
                .find(b => !isImmutableTarget(b) || b.block_type === 'anchor');
            return { fits: found ? [found] : [], how: 'place', named };
        }
    }

    if (named.length > 0) {
        const same = guess && named.some(b => sameTitle(b, guess)) ? named.filter(b => sameTitle(b, guess)) : named;
        const about = partsAbout(text, same[0]);
        // "Swap gym and studying tomorrow": the day is for both
        const both = look.kind === 'swap' && daysSaid(about, clock).length === 0;
        return { ...likeliest(same, both ? text : about, goes, look), how: 'name', named };
    }
    if (NEXT.test(text)) {
        const first = movable.filter(b => b.date === clock.calendarDate && isOpen(b) && minutesOf(b.start_time) >= minutesOf(clock.time))
            .sort((a, b) => a.start_time.localeCompare(b.start_time))[0];
        return { fits: first ? [first] : [], how: 'place', named };
    }
    if (LAST.test(text)) {
        const day = daysSaid(text, clock).find(d => !(goes.date && d.dates.includes(goes.date)) && !isDestinationAt(text, d.index));
        const last = movable.filter(b => (day?.dates ?? [clock.calendarDate]).includes(b.date) && isOpen(b) && !hasEnded(b, clock))
            .sort((a, b) => a.start_time.localeCompare(b.start_time)).at(-1);
        return { fits: last ? [last] : [], how: 'place', named };
    }
    // "my 3 o'clock"
    const times = findTimes(text).filter(t => !(goes.time && t.readings.includes(goes.time)) && !isDestinationAt(text, t.index));
    if (times.length > 0) {
        const days = daysSaid(text, clock).filter(d => !(goes.date && d.dates.includes(goes.date)));
        const dates = days.length > 0 ? days.flatMap(d => d.dates) : [clock.calendarDate, clock.today];
        const there = movable.filter(b => dates.includes(b.date) && times.some(t => t.readings.some(r => blockContainsTime(b, r))));
        const starts = there.filter(b => times.some(t => t.readings.includes(hhmm(b.start_time))));
        const fits = starts.length > 0 ? starts : there;
        const ahead = fits.filter(b => !hasEnded(b, clock));
        if (fits.length > 0) return { fits: ahead.length > 0 ? ahead : fits, how: 'place', named };
    }
    const topic = look.topic?.length ? own.filter(b => look.topic!.includes(b.id) && !isImmutableTarget(b)) : [];
    if (topic.length > 0 && !leavesTopic(text, look.blocks)) return { fits: topic, how: 'context', named };
    const before = look.about ? namedIn(look.about, own) : [];
    if (before.length > 0) {
        const same = guess && before.some(b => sameTitle(b, guess)) ? before.filter(b => sameTitle(b, guess)) : before;
        // A day or a time in the messages before says which one as well, but it may be where it went
        const recent = same.filter(b => look.recent?.includes(b.id));
        // "No, the one tomorrow" is not the one she just moved
        const points = daysSaid(text, clock).some(d => !(goes.date && d.dates.includes(goes.date)) && !isDestinationAt(text, d.index));
        if (recent.length > 0 && !points) return { fits: recent, how: 'context', named };
        // "After gym you have revision and guitar." "Move that": it can be any of them
        if (before.some(b => !sameTitle(b, before[0]))) return { fits: likelyOf(before, text, goes, look).sort((a, b) => `${a.date} ${a.start_time}`.localeCompare(`${b.date} ${b.start_time}`)), how: 'context', named };
        return { fits: likeliest(same, text, goes, look).fits, how: 'context', named };
    }
    return { fits: [], how: 'nothing', named };
}

/** "The other one", "the one on Saturday", "move saturday to sunday": that is not what they were talking about. "That one" is. */
const ANOTHER_ONE = new RegExp(String.raw`\b(?:the )?(?:other|dusr[aei]|doosr[aei]) (?:one|wal[aei])\b|\bthe (?:${DAY_WORDS}|yesterday|morning|afternoon|evening) one\b|\bthe one (?:on|at|after|before|in|from|(?:${DAY_WORDS}|yesterday))\b|\b(?:move|cancel|skip|shift|push|drop|delete|remove|reschedule|put) (?:the one )?(?:on )?(?:${DAY_WORDS}|yesterday)(?:['’]?s (?!to\b)|(?= to\b))`, 'i');
/** Does it name something, or point somewhere else? */
export const leavesTopic = (text: string, blocks: any[]): boolean => namedIn(text, blocks).length > 0 || ANOTHER_ONE.test(text);

export type Verdict =
    | { ok: true }
    /** Something else was meant. `candidates` are the ones it can be. `elsewhere`: that name is there, but not then */
    | { ok: false; candidates: any[]; elsewhere?: boolean; /** They wrote a word that is no block's name */ unknown?: string };

/** Holds the AI's choice to what they wrote. */
export function isMeant(guess: any, text: string, goes: Goes, look: Look): Verdict {
    const { fits, how, elsewhere, named } = pointsAt(text, goes, look, guess);
    if (how === 'nothing') {
        const [unknown] = unknownWords(text, look.blocks);
        return { ok: false, candidates: unknown ? [guess] : [], unknown };
    }
    if (elsewhere) return { ok: false, candidates: fits, elsewhere };
    if (how === 'name' && !named.some(b => sameTitle(b, guess))) return { ok: false, candidates: named.length > 6 ? fits : unique([...fits, ...likelyOf(named, text, goes, look)]) };
    if (fits.length === 1 && fits[0].id === guess.id) return { ok: true };
    // "It", and nothing in this message says otherwise: with one word that no block has, it may be something else
    return { ok: false, candidates: fits };
}
/** The meal, the night or the commitment they named, when nothing that can move is meant. `called` is the name the AI gave. */
export function fixedOne(text: string, goes: Goes, look: Look, called?: string): any | null {
    const fixed = look.blocks.filter(b => isImmutableTarget(b) && b.id !== goes.besideId);
    const named = namedIn(called ?? text, fixed);
    if (named.length === 0) return null;
    if (called === undefined) {
        const { how, fits } = pointsAt(text, goes, look);
        if (fits.length > 0 && (how === 'name' || how === 'place')) return null;
    }
    const { fits } = likeliest(named.filter(b => sameTitle(b, named[0])), partsAbout(text, named[0]), goes, look);
    return fits.find(b => !hasEnded(b, look.clock)) ?? fits[0] ?? named[0];
}
const unique = (blocks: any[]) => [...new Map(blocks.map(b => [b.id, b])).values()];
/** For each name the likeliest one. */
const likelyOf = (named: any[], text: string, goes: Goes, look: Look) => named
    .filter((b, i) => named.findIndex(o => sameTitle(o, b)) === i)
    .flatMap(b => likeliest(named.filter(o => sameTitle(o, b)), partsAbout(text, b), goes, look).fits);
