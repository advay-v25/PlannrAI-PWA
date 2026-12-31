/** Donna never asks when, which day, which time, or how long. The AI likes to, so its questions are looked at here. */

const WHEN = [
    /(?:^|[,;:] |\b(?:so|and|but|or|ok|okay|sure|then|know|me|till|until|from|for|exactly|say) )when(?:['’]?s| (?:is|are|do|does|did|would|should|will|can|could|you|works?|exactly|to|suits?|it|that|were|shall|else|on|in)\b|\?)/i,
    /\b(?:what|which|whats|what's) (?:other |exact |new |specific )?(?:time|day|days|times|date|hour|slot|part of the day|weekday)\b/i, /\bat what\b/i, /\bhow (?:long|much time|many (?:hours|minutes|mins))\b/i,
];
/** Does it ask for a day, a time or a length? "Tell me when" asks as well. */
export const asksWhen = (text: string): boolean => sentences(text).some(isAboutWhen);
const sentences = (text: string): string[] => (text.match(/[^.!?\n]+(?:[.!?](?=\d)[^.!?\n]*)*[.!?]*/g) ?? []).map(s => s.trim()).filter(Boolean);
const isAboutWhen = (s: string): boolean => (s.endsWith('?') && WHEN.some(w => w.test(s)))
    || /\b(?:tell me|let me know|just say|give me|pick|choose|need to know)\b[^.!?]*\b(?:when\b|what time|which (?:day|time)|how long|a (?:time|day)\b|the (?:time|day)\b)/i.test(s);
/** "Tomorrow at 17:00, or in the evening?" leaves the choice to them as well. */
const offersPlaces = (s: string): boolean => s.endsWith('?') && /\b(?:today|tomorrow|tonight|morning|afternoon|evening|later|earlier|week|(?:sun|mon|tues|wednes|thurs|fri|satur)day|\d{1,2}:\d\d|\d{1,2} ?(?:am|pm))\b/i.test(s);
/** What the AI said, without what Donna never asks. */
export const withoutWhen = (text: string, /** Talk may mention a day in a question */ talk: boolean): string => {
    const all = sentences(text), kept = all.filter(s => !isAboutWhen(s) && (talk || !offersPlaces(s)));
    return kept.length === all.length ? text : kept.join(' ');
};
/**
 * It asks where something goes, so it read a change: "When would you like to fit it in?" Not "how long
 * did it take?", which is about what is over.
 */
export const asksForPlace = (text: string): boolean => sentences(text).some(s => !/\b(?:did|was|were|been|went)\b/i.test(s)
    && (isAboutWhen(s) || (offersPlaces(s) && /\b(?:move|put|shift|fit|push|re-?schedule|do) (?:it|that|this)\b|\bor\b/i.test(s))));
export const asksBack = (text: string): boolean => sentences(text).some(s => s.endsWith('?')) || asksWhen(text);
