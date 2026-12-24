/**
 * Splits a message into its parts and tells a reason from a request: in "I have
 * a call at 3, move gym", only the second half asks for something.
 */

export interface Clause {
    text: string;
    /** Why, not what: "I have a call at 3pm", "because I'm tired" */
    reason: boolean;
}

// "2:30pm. Move…" splits, "6.30pm" does not
const BREAKS = /[,;!?\n]+|\.(?!\d)|\b(?:and|so|but|then)\b|\b(?=(?:because|cause|cos|since)\b)/i;
const BECAUSE = /^(?:because|cause|cos|since)\b\s*/i;
const SITUATION = /^(?:(?:sorry|oh|um|hey|hi|ok|okay|well|actually|also)\s+)*(?:i|i['’](?:m|ve)|we|we['’](?:re|ve)|my|there['’]s|there is|it['’]s|was|am|got|had|have|having|feeling|too|sick|tired|exhausted|something came up)\b/i;
/** Something else is being asked for, however it starts. */
const WANTS = /\b(?:want|wanna|need|should|could|would|like|love|prefer|rather|instead|shorten|shorter|longer|make|keep|please|can (?:you|i|we)|do (?:it|that)|let['’]s)\b/i;

export const splitClauses = (message: string): Clause[] =>
    message.split(BREAKS).map(part => part.trim()).filter(Boolean).map(text => ({
        text, reason: (BECAUSE.test(text) || SITUATION.test(text)) && !WANTS.test(text),
    }));

/** The message without its reasons. "I did half of gym" is all there is, so it stays. */
export const withoutReasons = (message: string) => {
    const asked = splitClauses(message).filter(c => !c.reason);
    return asked.length > 0 ? asked.map(c => c.text).join(', ') : message;
};

/** "half of gym", "the last 30 minutes", "to 30 minutes": part of a block, not all of it. */
export const isAboutPart = (message: string) =>
    /\b(?:half|quarter|most|some|part|bit|rest|almost|nearly|partly|partially|\d+\s*%|\d+[\s-]*(?:hours?|hrs?|h|minutes?|mins?|m))\b|\b(?:an|one|two) (?:hour|minute)|\b(?:first|last) (?:few|couple|\d+)\b/i
        .test(withoutReasons(message));
