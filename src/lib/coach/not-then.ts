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
    String.raw`\b(?:miss ho|reh|rah) ja(?:y|e)\w*\b`,
].join('|'), 'i');

const DAY = String.raw`(?:day after tomorrow|${DAY_WORDS}|kal|parso)`;
/** Where something else begins without a comma: "cant do gym today | move it to sat", "cant today | sat instead". */
const TURNS = new RegExp(String.raw`(?<!\b(?:can['’]?t|cannot|won['’]?t|don['’]?t|not|to|gonna|able|please|pls|just)\s)\b(?=(?:(?:just |please |pls |(?:need|want|have|got) to |gotta |can (?:we|you|u|i) |let['’]?s )?(?:move|put|shift|push|re-?schedule|re-?sched|postpone|switch|make it|do it|find|fit)\b|(?:to |on )?${DAY}(?: (?:morning|afternoon|evening|night))? (?:instead|kar(?:unga|ungi|enge|lunga|lungi|te)|works|is (?:better|fine|free|good)|would)\b))`, 'i');

const pieces = (text: string): string[] => splitClauses(text).flatMap(c => c.text.split(TURNS)).map(p => p.trim()).filter(Boolean);

/** What is left when the parts that only say when it can not be are taken out. Empty when that is all there is. */
export const withoutNotThen = (text: string): string => {
    if (!REFUSES.test(text)) return splitClauses(text).map(c => c.text).join(', ') || text;
    return pieces(text).filter(p => !REFUSES.test(p)).join(', ');
};
/** The parts that say when it can not be. */
export const notThen = (text: string): string[] => pieces(text).filter(p => REFUSES.test(p));

/** "Before friday", "until 6": also in a part that refuses, that is where it does go. */
export const isLimit = (text: string, index: number): boolean => /\b(?:to|till|until|before|by|after|except|but)\s+$/i.test(text.slice(0, index));
