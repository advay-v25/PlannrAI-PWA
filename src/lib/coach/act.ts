import type { SupabaseClient } from '@supabase/supabase-js';
import { applyCoachPatch, lockedAmong } from './apply-patch';
import type { CoachContext } from './context-builder';
import type { Asked, Broken } from './core-rules';
import type { DayConversation } from './day-conversation';
import type { AppliedRecord, ReplyMode } from './messages';
import type { Pending } from './pending';
import type { Topic } from './topic';
import { describeApplied, hhmm, listNames, nameIs, othersDone } from './wording';

export interface CoachEnv {
    supabase: SupabaseClient;
    userId: string;
    conversation: DayConversation;
    /** The coach's day */
    today: string;
    /** The date on the user's phone; a day ahead of `today` after midnight */
    calendarDate: string;
    /** HH:MM */
    time: string;
    /** What the user calls her */
    coachName: string;
    /** The user pressed Stop, so nothing may be changed any more. */
    stopped?: () => Promise<boolean>;
    /** Built on first use: only some requests need all of it. */
    context: () => Promise<CoachContext>;
    /** Until when an AI may be asked, as Date.now() */
    deadline?: number;
}

export interface Outcome {
    content: string;
    mode: ReplyMode;
    options?: any[] | null;
    applied?: AppliedRecord | null;
    /** What Donna waits for next. `null` when the request is finished or dropped. */
    pending: Omit<Pending, 'message_id'> | null;
    /** A message whose change was just undone */
    undoneToken?: string;
    /** What it is about from now on, when that cannot be read from the rest. Null: nothing any more. */
    topic?: Topic | null;
}

export const say = (content: string, mode: ReplyMode = 'acknowledge'): Outcome => ({ content, mode, pending: null });

const BROKEN = 'Something went wrong on my side. Try that again?';
export const HALF = 'Only part of that went through. Have a look at your calendar before trying again.';

/** Why nothing was changed, for the user. */
export function whyNot(broken: Broken | undefined): string {
    const name = broken?.other?.title || broken?.other?.context;
    if (broken?.rule === 'overlap' && name) return `${nameIs(name)} at ${hhmm(broken.other.start_time)}, so I haven't changed anything.`;
    if (broken?.rule === 'gone by') return "That time has already gone, so I haven't changed anything.";
    return "That would change something it shouldn't, so I've left everything as it is.";
}

const isRemoval = (op: any) => /^delete(?:_block|_event)?$/.test(op.type || op.op);

/** Does it, through the same gate as a tapped option. `agreed`: they said yes to exactly this. */
export async function act(env: CoachEnv, ops: any[], { asked, wording, agreed }: { asked?: Asked; wording?: string; agreed?: boolean } = {}): Promise<Outcome> {
    if (await env.stopped?.()) return say('Stopped.');
    if (!agreed) {
        const locked = await lockedAmong(ops.filter(isRemoval).map(op => op.block_id || op.event_id).filter(Boolean), env.userId, env.supabase);
        if (locked.length > 0) {
            const many = locked.length > 1;
            return {
                content: `${listNames(locked)} ${many ? 'are' : 'is'} locked. Should I take ${many ? 'them' : 'it'} off your calendar?`, mode: 'propose',
                options: [{ id: 'opt_1', title: 'Do it', impact: '', plan: true, recommended: true, ledger: { ops, asked } }],
                pending: { request: null, asked: ['confirm'] },
            };
        }
    }
    const result = await applyCoachPatch(env.userId, { operations: ops, asked }, env.supabase, { date: env.calendarDate, time: env.time });
    if (!result.ok) return say(result.reason === 'rejected' ? whyNot(result.broken) : result.reason === 'partial' ? HALF : BROKEN);
    const done = result.changes.length > 0 ? describeApplied(result.changes, env.today) : wording || plainly(ops, (await env.context()).goals || []);
    // What is not on the calendar or the list has to be mentioned as well
    const others = result.changes.length > 0 && othersDone(ops, []).length > 0 ? othersDone(ops, (await env.context()).goals || []) : [];
    return {
        content: [done, others.length > 0 && `I also ${listNames(others)}.`, result.errors.length > 0 && "The rest didn't go through.", result.note].filter(Boolean).join(' '),
        mode: 'executed',
        applied: { undo_token: result.undoToken, changes: result.changes },
        pending: null,
    };
}

/** Nothing on the calendar or the list, but something did change: a goal, a setting, something to remember. */
function plainly(ops: any[], goals: Array<{ id: string; title: string }>): string {
    if (ops.length > 0 && ops.every(op => (op.type || op.op) === 'update_memory')) return "Got it, I'll remember that.";
    const others = othersDone(ops, goals);
    return others.length > 0 ? `Done. I ${listNames(others)}.` : 'Done.';
}
