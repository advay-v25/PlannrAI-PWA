import { hhmm, timeAndDay } from '@/lib/coach/wording';
import { sameTitle } from './which';

const MAX_LISTED_BLOCKS = 5;
const titleOf = (b: any): string => (b.title || b.context || 'a block').trim();

/** Ask which block the user means, listing the ones it could be. */
export function describeWhichBlock(candidates: any[], today: string): string {
    if (candidates.length === 0) return 'Which block do you mean?';
    if (candidates.length === 1) return `Do you mean ${titleOf(candidates[0])}, ${timeAndDay(candidates[0].date, candidates[0].start_time, today)}?`;
    const spansDays = new Set(candidates.map(b => b.date)).size > 1;
    const at = (b: any) => (spansDays ? timeAndDay(b.date, b.start_time, today) : hhmm(b.start_time));
    const or = (list: string[]) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}` : list[0]);
    if (candidates.every(b => sameTitle(b, candidates[0]))) return `Which ${titleOf(candidates[0])}, the one at ${or(candidates.slice(0, MAX_LISTED_BLOCKS).map(at))}?`;
    const listed = candidates.slice(0, MAX_LISTED_BLOCKS).map(b =>
        `${titleOf(b)} at ${at(b)}`);
    return `Which one, ${or(listed)}?`;
}

/** Say which protected block the user pointed at, instead of moving the next-best one. */
export function describeImmutableBlock(block: any, time?: string, verb: string = 'move'): string {
    const name = (block.title || block.context || 'That block').trim();
    const does = verb === 'cancel' || verb === 'replace' ? verb : verb === 'done' ? 'change' : 'move';
    const range = `${hhmm(block.start_time)} to ${hhmm(block.end_time)}`;
    if ((block.block_type || '').toLowerCase() === 'anchor') {
        return `${name}, ${range}, is a fixed commitment, so I can't ${does} it.`;
    }
    const type = (block.block_type || '').toLowerCase();
    const where = type === 'meal' ? ' You can change meal times in Settings.' : type === 'sleep' ? ' You can change your sleep times in Settings.' : '';
    return `${time ? `At ${time} you've got ${name}` : `That's your ${name}`}, ${range}. I can't ${does} that one.${where}`;
}
