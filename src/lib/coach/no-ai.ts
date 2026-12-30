import type { CoachContext } from './context-builder';
import { hhmm, minutesOf } from './wording';

/** Said when no AI could be reached. What Donna can do by herself still works. */
export const NO_AI = "I can't think freely right now. Give me a name, a day and a time and I can still add it, for example: add gym tomorrow at 8pm for an hour.";

/** Saved as the reply's intent, so "Send again" is still there after a reload. */
export const NO_AI_INTENT = 'ai_unreachable';

const ASKS_NEXT = /^(?:(?:so|and|ok|okay|hey)[\s,]+)*(?:what(?:['’]?s| is)(?: up| on)? next|what(?:['’]?s| is) (?:my|the) next (?:block|thing|one))\b/i;

/** The one question she can answer from the calendar alone. */
export function withoutAI(message: string, { schedule, current }: Pick<CoachContext, 'schedule' | 'current'>): string | null {
    if (!ASKS_NEXT.test(message.trim())) return null;
    const next = schedule.today.find(b => b.status === 'planned' && minutesOf(b.start_time) > minutesOf(current.time)) as any;
    return next ? `${next.title || next.context} at ${hhmm(next.start_time)}.` : "Nothing else today, you're done.";
}
