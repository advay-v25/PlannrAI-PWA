import { DAY_WORDS } from './block-resolver';
import { splitClauses } from './clauses';

/**
 * "Missing sitesmith today", "can't do gym tomorrow", "aaj nahi ho payega": together with a day that
 * means not on that day. One place for what counts as that, for everything that reads a message.
 */
export const REFUSES = new RegExp([
    String.raw`\b(?:can['’]?t|cannot|can not|won['’]?t|wont|ai ?n['’]?t|unable|not able)\b`,
    String.raw`\bmiss(?:ing)?\b`,
    String.raw`\b(?:is ?n['’]?t|not) (?:gonna |going to |be )*(?:do|doing|make|making|get to|getting to|go|going|gonna|attend\w*|happen\w*|possible|manag\w*|get(?:ting)? done)\b`,
    String.raw`\b(?:does ?n['’]?t|did ?n['’]?t|not) (?:really )?(?:work|fit|suit)\b`, String.raw`\bno[- ]go\b`,
    String.raw`\bno (?:time|chance|energy|way)\b`, String.raw`\btoo (?:tired|sick|ill|busy|exhausted|drained|sore|sleepy|full) (?:for|to do|to go|to make)\b(?=.*\b(?:today|tonight|tomorrow|aaj|kal|\w+day)\b)`,
    String.raw`\bnot (?:today|tonight|tomorrow)\b`, String.raw`\b(?:have to|has to|gotta|gonna|going to|need to) pass on\b`, String.raw`\bmood (?:nahi|nahin|nhi|no)\b`, String.raw`\bdon['’]?t have (?:any |the |enough )?(?:time|energy)\b`,
    // "nahi hoga", "nahi ho payega", "nahi kar paunga". What did not happen, "nahi hua", is over
    String.raw`\b(?:nahi|nahin|nhi|nai|no) (?:ho|hoga|hogi|kar|kr|karna|ja)\b(?! (?:pay[ai]|paa?yi|gay[ai])\b)`, String.raw`\b(?:nahi|nahin|nhi|nai) (?:ho|kar)\w*(?: pa\w*g[ai]\w*| sak\w*)\b`,
    String.raw`\bpossible (?:nahi|nahin|nhi|nai)\b`, String.raw`\boff the table\b`, String.raw`\bwrite[- ]?off\b`,
    String.raw`\b(?:miss ho|reh|rah) ja(?:y|e)\w*\b`,
].join('|'), 'i');

const DAY = String.raw`(?:day after tomorrow|${DAY_WORDS}|kal|parso)`;
/** Where something else begins without a comma: "cant do gym today | move it to sat", "cant today | sat instead". */
const TURNS = new RegExp(String.raw`(?<!\b(?:can['’]?t|cannot|won['’]?t|don['’]?t|not|to|gonna|able|please|pls|just)\s)\b(?=(?:(?:just |please |pls |(?:need|want|have|got) to |gotta |can (?:we|you|u|i) |let['’]?s )?(?:move|put|shift|push|re-?schedule|re-?sched|postpone|switch|make it|do it|find|fit)\b|(?:to |on )?${DAY}(?: (?:morning|afternoon|evening|night))? (?:instead|\w+(?:unga|ungi|enge)|karte|works|is (?:better|fine|free|good)|would)\b))`, 'i');

const pieces = (text: string): string[] => splitClauses(text).flatMap(c => c.text.split(TURNS)).map(p => p.trim()).filter(Boolean);

/** What is left when the parts that only say when it can not be are taken out. Empty when that is all there is. */
export const withoutNotThen = (text: string): string => {
    const off = refusing(text);
    if (!off(text)) return splitClauses(text).map(c => c.text).join(', ') || text;
    return pieces(text).filter(p => !off(p)).join(', ');
};
/** The parts that say when it can not be. */
export const notThen = (text: string): string[] => pieces(text).filter(refusing(text));
/** "Skip gym tonight, put it some other time": the skipping only says when it can not be */
function refusing(text: string): (part: string) => boolean {
    const later = isPutOff(text);
    return part => REFUSES.test(part) || (later && (SKIPS.test(part) || NONE_THEN.test(part)));
}

/** "Before friday", "until 6": also in a part that refuses, that is where it does go. */
export const isLimit = (text: string, index: number): boolean => /\b(?:to|till|until|before|by|after|except|but)\s+$/i.test(text.slice(0, index));

/** Taking it off, or leaving it out */
const SKIPS = /\b(?:skip\w*|cancel\w*|drop\w*|remov\w*|delet\w*|ditch\w*|scrap\w*|scratch|bail\w*|bin|omit|get(?:ting)? rid|axe|rehne d[oe]|off|leave (?:\S+ ){0,3}?out|pass on)\b/i;
const SOME_TIME = String.raw`(?:some|any|an|a|on)? ?(?:other|another|different|new) (?:time|day|date|slot|evening|night|morning|afternoon)|some ?(?:time|day|where)(?: else)?|when(?:ever|\s+i\b)|later|baad|soon`;
const OTHER_TIME = String.raw`(?:${SOME_TIME}|next week|(?:on |at |over |this |the )*weekend|(?:on |at |by |after |before |around )*(?:${DAY}|\d{1,2}(?::\d\d)?(?: ?[ap]m)?)|after \w+|this week)`;
const DOES = String.raw`(?:do|doing|put|putting|move|moving|shift|push|fit|squeeze|place|stick|slot|give(?: me)?|make|re-?schedule|resched|have|find|get|continue|finish|try|redo|keep|start|hit|kar\w*)`;
const PUTS_IT = [
    // "put it some other time", "do it whenever", "give me it tomorrow"
    new RegExp(String.raw`\b${DOES}\b (?:it|that|this|one|them)(?: \w+){0,2}? ?\b${OTHER_TIME}\b`, 'i'),
    // "I'd rather go tomorrow", "want to do it on sunday"
    new RegExp(String.raw`\b(?:rather|prefer|want|wanna|better|happy to|i['’]?ll|let['’]?s)\b(?: \S+){0,4}? ${OTHER_TIME}\b`, 'i'),
    // "kal dekhenge"
    new RegExp(String.raw`\b${DAY} \w+(?:unga|ungi|enge)\b`, 'i'),
    // "it can go tomorrow"
    new RegExp(String.raw`\b(?:it|that) (?:can |could |should |has to |needs to )?(?:go|be|happen) (?:on |to |in )?${OTHER_TIME}`, 'i'),
    // "do tomorrow instead"
    new RegExp(String.raw`\b${DOES} (?:on |at |to |for |in )?${OTHER_TIME}(?: (?:instead|then|please|pls))?$`, 'i'),
    // "some other time pls", "tomorrow instead". Only "tomorrow" is a second day to take it off
    new RegExp(String.raw`^(?:(?:maybe|or|just|rather|actually|no|ok|okay|wait|but|then|for|to|on) )*(?:(?:${SOME_TIME})(?: (?:please|pls|then|yaar|bro|instead|works))*|${OTHER_TIME} (?:instead|works|is (?:better|fine|good|free)|better)(?: for (?:it|that|me|this))?(?: (?:please|pls|then|yaar|bro))*)$`, 'i'),
    /\b(?:re-?schedul\w*|resched|make up for it|make it up|catch up on it|find (?:it )?(?:another|a new|some) (?:time|day|place|slot))\b/i,
    new RegExp(String.raw`\b(?:still|later) (?:wanna|want to|gotta|need to|have to) (?:do|fit|get|make)\b|\b(?:wanna|want to|gonna|i['’]?ll) (?:still )?(?:do|finish) (?:it|that)\b.*\b${OTHER_TIME}\b`, 'i'),
];
/** "Put it some other time", "tomorrow instead": that it should happen, at another time. */
export const putsItLater = (text: string): boolean => PUTS_IT.some(p => p.test(text.trim().replace(/[.!\s]+$/, '')));

/**
 * "Skipping gym tonight, put it some other time": it is only not now, and nothing may come off. Another
 * block in the second half is another matter: "skip gym and do reading later".
 */
export function isPutOff(text: string, namesAnother: (part: string) => boolean = () => false): boolean {
    if (!SKIPS.test(text) && !NONE_THEN.test(text)) return false;
    // "Skip gym to tomorrow", "for another day"
    if (new RegExp(String.raw`(?<!\b${DAY} )\bto ${DAY}\b|\b(?:for|to|until|till) (?:later|(?:an)?other (?:time|day)|some (?:other|time|day)\b)`, 'i').test(text) && !/\bfrom\b/i.test(text)) return true;
    const parts = splitClauses(text.replace(/&/g, ' and ').replace(/(?<=\w) - (?=\w)/g, ', '))
        .flatMap(c => c.text.split(TURNS).map(p => ({ text: p.trim(), reason: c.reason && !putsItLater(c.text) }))).filter(p => p.text);
    const isSkip = (p: string) => SKIPS.test(p) || NONE_THEN.test(p), skip = parts.findIndex(p => isSkip(p.text));
    const skipped = daysIn(parts[skip]?.text ?? '');
    return parts.some(({ text: p, reason }, i) => i !== skip && !reason && !REFUSES.test(p) && !namesAnother(p) && (!isSkip(p) || /\bon\b/i.test(p)) && (putsItLater(p) || AGAIN.test(p)
        // Whatever they say about another day, unless it is one more to skip: "today, tomorrow and friday"
        || (daysIn(p).some(d => !skipped.includes(d) && (d !== 'today' || skipped.length > 0)) && !ONLY_DAYS.test(p))))
        // "Skip gym tonight do it tomorrow", without anything in between
        || parts.some(({ text: p }) => { const at = p.search(/\b(?:do|put|move|shift|push|make) (?:it|that)\b/i); return at > 0 && SKIPS.test(p.slice(0, at)) && !namesAnother(p.slice(at)) && putsItLater(p.slice(at)); });
}
/** "No gym today" */
const NONE_THEN = new RegExp(String.raw`^(?:(?:so|ok|okay|and|sorry) )*no (?:\S+ ){1,3}(?:on )?${DAY}\b`, 'i');
/** "Move it along", "rebook it", "schedule it again" */
const AGAIN = /\b(?:again|(?:mov(?:e|ing)|shift|push|put|re-?book|re-?plan|re-?do|re-?sched\w*|schedule|book|plan|bring|place) (?:it|that|this)(?! off)|(?:bring|put|move) (?:it|that) back)\b/i;
const daysIn = (text: string) => (text.toLowerCase().match(new RegExp(String.raw`\b${DAY}\b`, 'gi')) ?? []).map(d => (/^(?:tonight|aaj)$/.test(d) ? 'today' : d));
/** "And tomorrow too", "on friday": more days for the same thing */
const ONLY_DAYS = new RegExp(String.raw`^(?:(?:and|also|on|this|both|plus|or|then|too|as well|please|pls|my|the|one|morning|afternoon|evening|night|${DAY}|['’]s)[\s]*)+$`, 'i');

/** For what an AI wants to take off: is it to happen at another time, whichever words they have for that? */
export const wantsLater = (text: string, namesAnother?: (part: string) => boolean): boolean =>
    isPutOff(text, namesAnother) || (!SKIPS.test(text) && pieces(text).some(p => !REFUSES.test(p) && !namesAnother?.(p) && putsItLater(p)));

/** With these the day is where it may stay, or where it goes: "move tonight's gym", "fit it in today", "later today" */
const GOES_ON = /\b(?:mov\w*|re-?sched\w*|shift\w*|push\w*|postpon\w*|delay\w*|chang\w*|swap|switch|put|fit|squeeze|find|do|doing|plan|add|bring|missed|later|earlier|sooner|after|before|around|at \d+|instead|baad|pehle|\w+(?:unga|ungi|enge)|karte)\b/i;
/** The day it is on, named as the day on which something is wrong: "gotta bail on gym tonight", "gym got messed up today". */
export const refusesItsDay = (text: string, isItsDay: (part: string) => boolean): boolean =>
    pieces(text).some(p => isNotThen(p, isItsDay));
const isNotThen = (part: string, isItsDay: (part: string) => boolean) => isItsDay(part) && (SKIPS.test(part) || !GOES_ON.test(part));
/** What is left without the parts that name its own day: "gotta bail on gym tonight, put it somewhere". */
export const withoutItsDay = (text: string, isItsDay: (part: string) => boolean): string => pieces(text).filter(p => !isNotThen(p, isItsDay) && !REFUSES.test(p)).join(', ');
/** Only when they say so: "skip gym tonight". */
export const skipsItsDay = (text: string, isItsDay: (part: string) => boolean): boolean => pieces(text).some(p => isItsDay(p) && SKIPS.test(p));
