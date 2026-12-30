import { hhmm, timeAndDay } from '@/lib/coach/wording';

const MAX_LISTED_BLOCKS = 5;

/** Ask which block the user means, listing the ones it could be. */
export function describeWhichBlock(candidates: any[], today: string): string {
    if (candidates.length === 0) return 'Which one do you mean?';
    if (candidates.length === 1) return `Do you mean ${candidates[0].title || candidates[0].context}, ${timeAndDay(candidates[0].date, candidates[0].start_time, today)}?`;
    const spansDays = new Set(candidates.map(b => b.date)).size > 1;
    const listed = candidates.slice(0, MAX_LISTED_BLOCKS).map(b =>
        `${b.title || b.context} at ${spansDays ? timeAndDay(b.date, b.start_time, today) : hhmm(b.start_time)}`);
    return `Which one, ${listed.length > 1 ? `${listed.slice(0, -1).join(', ')} or ${listed[listed.length - 1]}` : listed[0]}?`;
}

/** Say which protected block the user pointed at, instead of moving the next-best one. */
export function describeImmutableBlock(block: any, time?: string, verb: string = 'move'): string {
    const name = block.title || block.context || 'That block';
    const does = verb === 'cancel' || verb === 'replace' ? verb : verb === 'done' ? 'change' : 'move';
    const range = `${hhmm(block.start_time)} to ${hhmm(block.end_time)}`;
    if ((block.block_type || '').toLowerCase() === 'anchor') {
        return `${name}, ${range}, is a fixed commitment, so I can't ${does} it.`;
    }
    return `${time ? `At ${time} you've got ${name}` : `That's your ${name}`}, ${range}. I can't ${does} that one.`;
}
