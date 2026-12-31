import type { CoachContext } from './context-builder';
import { DAY_WORDS, hasEnded, resolveComingDay } from './block-resolver';
import { hhmm, listNames, minutesOf } from './wording';
import { blocksIn, commitmentsOn } from './facts';

/** Said when no AI could be reached. What Donna can do by herself still works. */
export const NO_AI = "I can't reach the AI just now. Moving, cancelling and adding still work when you name the block, for example: add gym tomorrow at 8pm for an hour.";

/** Saved as the reply's intent, so "Try again" is still there after a reload. */
export const NO_AI_INTENT = 'ai_unreachable';

const ASKS_NEXT = /^(?:(?:so|and|ok|okay|hey)[\s,]+)*(?:what(?:['’]?s| is)(?: up| on)? next|what(?:['’]?s| is) (?:my|the) next (?:block|thing|one))\b/i;

const ASKS_LIST = /^what(?:['’]?s| is)? (?:still )?(?:on|in) my (?:to-?do )?list\W*$/i;
const ASKS_LEFT = /^what(?:['’]?s| is| do i have| have i got)? (?:still )?left(?: for)?(?: today| tonight)?\W*$/i;
const ASKS_DAY = new RegExp(`^(?:what(?:['’]?s| is| do i have)(?: on| planned)?(?: for| on)? (${DAY_WORDS})(?: like| looking like| now)?|what does (${DAY_WORDS}) look like)\\W*$`, 'i');
const EVERY_DAY = ['routine', 'meal', 'wind_down', 'sleep', 'break'];

/** What she can answer from the calendar and the list alone. */
export function withoutAI(message: string, ctx: Pick<CoachContext, 'schedule' | 'current' | 'todos'> & Partial<Pick<CoachContext, 'commitments'>>): string | null {
    const { current } = ctx, text = message.trim();
    /** With what is fixed every week, in order of time. */
    const on = (date: string): any[] => {
        const blocks = blocksIn(ctx);
        return [...blocks.filter(b => b.date === date), ...commitmentsOn(ctx, date, blocks)].sort((a, b) => hhmm(a.start_time).localeCompare(hhmm(b.start_time)));
    };
    if (ASKS_LIST.test(text)) {
        const open = ctx.todos.filter(t => !t.is_completed).map(t => t.title);
        return open.length ? `${listNames(open.slice(0, 6))}${open.length > 6 ? `, and ${open.length - 6} more` : ''}.` : 'Your list is empty.';
    }
    const day = text.match(ASKS_DAY), left = ASKS_LEFT.test(text);
    if (day || left) {
        const date = day ? resolveComingDay(day[1] || day[2], current.date).targetDate : current.date;
        const clock = { calendarDate: current.calendar_date ?? current.date, time: current.time };
        const things = on(date).filter(b => !EVERY_DAY.includes(b.block_type)
            && ['planned', 'in_progress'].includes(b.status) && !hasEnded(b, clock));
        if (things.length === 0) return left || date === current.date ? 'Nothing else today.' : null;
        return `${listNames(things.map(b => `${(b.title || b.context).trim()} at ${hhmm(b.start_time)}`))}.`;
    }
    if (!ASKS_NEXT.test(text)) return null;
    const next = on(current.date).find(b => b.status === 'planned' && minutesOf(b.start_time) > minutesOf(current.time));
    return next ? `${(next.title || next.context).trim()} at ${hhmm(next.start_time)}.` : "Nothing else today, you're done.";
}
