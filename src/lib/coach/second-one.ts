import { toWords } from './block-resolver';
import { hhmm, type BlockTime, type ChangeRecord } from './wording';

/**
 * "Put reading on Friday" can mean the Reading that is planned, or one more. Donna
 * moves it, says so, and offers to have both. "Add" and "another" always mean a new one.
 */

/** Only about a block that is there already. */
const MOVES = /\b(?:re-?schedul\w*|mov(?:e|ed|ing)|shift\w*|postpon\w*|delay\w*|push\w*|bring|chang\w*|switch\w*|swap\w*|replace\w*|miss(?:ed)?|didn['’]?t|another (?:time|day|slot)|earlier|later|instead)\b/i;
/** "I can't do gym tomorrow": nobody who cannot make it wants two */
const CANNOT = /\b(?:can['’]?t|cannot|won['’]?t|not able|unable|no time)\b/i;
const EITHER = /\b(?:put|schedule|book|plan|block out|pencil|fit|squeeze|slot|set|place|do|have|get|need|want|like)\b/i;
/** "another gym", but not "another hour of gym" or "another time". */
const ONE_MORE = String.raw`(?:another|one more|an? (?:second|extra|additional))\s+(?!(?:\d|half|hours?\b|hrs?\b|min|days?\b|weeks?\b|times?\b|ones?\b|blocks?\b|sessions?\b|slots?\b|things?\b|few\b|couple\b))`;
export const NEW_ONE = new RegExp(`^${ONE_MORE}`, 'i');
const ALWAYS_NEW = new RegExp(String.raw`\badd\b|\b${ONE_MORE}`, 'i');

export const names = (title: string, said: string) => {
    const words = toWords(said);
    return toWords(title).some(w => w.length > 2 && words.includes(w));
};

/** Were these words about a block of this name, without saying whether it is the one that is there? */
export const mayMeanNew = (said: string, title: string) => EITHER.test(said) && !MOVES.test(said) && !CANNOT.test(said) && names(title, said);
/** "Add gym later today" is an addition: with "add", only a word that asks for a move itself says otherwise. */
export const asksForNew = (said: string) => ALWAYS_NEW.test(said) && !MOVES.test(said.replace(/\b(?:earlier|later|instead)\b/gi, ''));

/** What has to be known of a block to put it back, and to make one like it. */
export type FirstOne = Pick<Record<string, any>, 'id' | 'title' | 'context' | 'date' | 'start_time' | 'end_time' | 'status' | 'block_type' | 'goal_id' | 'pillar'>;

export const alike = (block: FirstOne, to: BlockTime) => ({
    title: block.title || block.context, block_type: block.block_type || 'flex', goal_id: block.goal_id ?? null, pillar: block.pillar ?? null,
    date: to.date, start_time: hhmm(to.start), end_time: hhmm(to.end),
});

/** The button under "I moved Reading …": the first goes back, and there is a new one at the time that was asked for. */
export function secondOne(first: FirstOne, changes: ChangeRecord[]): any[] | null {
    const to = changes.length === 1 && changes[0].kind === 'moved' && changes[0].block_id === first.id ? changes[0].to : null;
    if (!to) return null;
    const title = first.title || first.context;
    const was = { date: first.date, start_time: hhmm(first.start_time), end_time: hhmm(first.end_time) };
    return [{
        id: 'second', title: 'Add a second one instead', impact: '', second: true,
        again: `Ask me to add another ${title} and I will.`,
        back: { title, date: was.date, start: was.start_time, end: was.end_time },
        ledger: {
            // Back where it was, whatever time that is, and the new one where it is now
            asked: { blocks: [first.id], time: true, length: true, dates: [was.date, to.date] },
            ops: [
                // With the mark it had: moving it took that off
                { type: 'update_block', block_id: first.id, title, changes: { ...was, ...(['missed', 'skipped'].includes(first.status) ? { status: first.status } : {}) } },
                { type: 'create_block', data: alike(first, to) },
            ],
        },
    }];
}
