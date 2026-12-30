import type { LockedInTheWay } from '@/lib/services/patch-service';
import { hhmm, listNames, timeAndDay } from './wording';

/** One question about everything locked that a change would push or remove, and the button that does it. */
export function lockedQuestion(
    ops: any[], locked: { pushed: LockedInTheWay[]; removed?: string[] }, today: string, allowed: string[] = []
): { say: string; option: any | null } {
    const { pushed, removed = [] } = locked;
    const stuck = pushed.filter(b => !b.to);
    if (stuck.length > 0) return { say: `${whatIsLocked(stuck, today)}, and there's no room to move ${stuck.length > 1 ? 'them' : 'it'}, so I haven't changed anything.`, option: null };

    const names = pushed.map(b => b.title);
    const say = removed.length === 0
        ? `${whatIsLocked(pushed, today)}. Should I move ${pushed.length > 1 ? 'them' : 'it'} to ${listNames(pushed.map(b => hhmm(b.to!)))}?`
        : pushed.length === 0
            ? `${listNames(removed)} ${removed.length > 1 ? 'are' : 'is'} locked. Should I take ${removed.length > 1 ? 'them' : 'it'} off your calendar?`
            : `${listNames([...removed, ...names])} are locked. Should I take ${listNames(removed)} off your calendar and move ${listNames(pushed.map(b => `${b.title} to ${hhmm(b.to!)}`))}?`;
    return {
        say,
        option: { id: 'opt_1', title: 'Do it', impact: '', plan: true, recommended: true, ledger: { ops, may_move: [...new Set([...allowed, ...pushed.map(b => b.id)])] } },
    };
}

/** "Guitar is locked at 18:00", "Guitar (18:00) and Choir (19:30) are locked" */
function whatIsLocked(blocks: LockedInTheWay[], today: string): string {
    const at = (b: LockedInTheWay) => (b.date === today ? hhmm(b.start) : timeAndDay(b.date, b.start, today));
    return blocks.length === 1
        ? `${blocks[0].title} is locked at ${at(blocks[0])}`
        : `${listNames(blocks.map(b => `${b.title} (${at(b)})`))} are locked`;
}
