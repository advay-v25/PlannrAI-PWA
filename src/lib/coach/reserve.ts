import type { CoachEnv, Outcome } from './act';
import { byHerself, staysAsItIs } from './by-herself';
import { isImmutableTarget } from './block-resolver';
import { statedLength } from './busy-window';
import { findDates, parseDestination } from './destination';
import { blocksIn } from './facts';
import { held } from './held';
import { judge } from './judge';
import { isPutOff } from './not-then';
import { readByRules } from './requests';
import { topicOf } from './topic';
import { asksAdvice } from './understand';
import type { Reading, Want } from './ask-ai';
import { inFull, namedIn, pointsAt, sameTitle, unknownWords, type Clock, type Look } from './which';
import { lengthOf } from './wording';

/**
 * When no AI answers. "reschedule studing tmrw", "i cant do gym tomorrow", "make gym 90 min": the code
 * reads those the way the AI would, and `judge` holds that to the same checks.
 */

const SWAPS = /\bswap\b/i;
const MOVES = /\b(?:re-?schedul\w*|mov(?:e|ing)|shift|postpone|delay|badal\w*|missed|(?:can['’]?t|cannot|won['’]?t) (?:do|make|go to)|i['’]?ll miss)\b/i;
const TAKES_OFF = /\b(?:cancel|skip|delete|remove|drop|hata\w*)\b/i;
const SIZES = /\b(?:make|wants?|needs?|extend|set)\b/i;
/** A question, a "not", or more than one thing at a time: the code cannot tell what is meant. */
const TOO_MUCH = /\?|^\W*(?:what|when|why|how|who|where|which|is|are|did|do|does|should|would|could|if)\b|\b(?:don['’]?t|do not|not|never|nahi|mat|maybe|might|if|unless|or|all|both|every\w*|each|rest|week|instead|except|goals?|always)\b/i;

export function readPlainly(message: string, blocks: any[], clock: Clock, topic?: string[]): Reading | null {
    const text = inFull(message).trim();
    if (TOO_MUCH.test(text) || asksAdvice(text) || text.split(/\s+/).length > 15 || findDates(text, clock.today).some(d => !d.date)) return null;
    // Every word has to be one that is known
    if (unknownWords(text, blocks).length > 0) return null;
    const minutes = statedLength(text);
    const kinds = [SWAPS.test(text) && 'swap', MOVES.test(text) && 'move', TAKES_OFF.test(text) && 'remove', minutes && SIZES.test(text) && 'size'].filter(Boolean);
    if (kinds.length !== 1 || (minutes && kinds[0] !== 'size')) return null;
    const [kind] = kinds;

    // "move gym after maths": Maths is where it goes
    const beside = parseDestination(text, clock)?.near?.name;
    const named = namedIn(text, blocks).filter(b => !beside || namedIn(beside, [b]).length === 0);
    const kindsOfBlock = named.filter((b, i) => named.findIndex(o => sameTitle(o, b)) === i);
    if (kindsOfBlock.length !== (kind === 'swap' ? 2 : 1)) return null;

    const look: Look = { blocks, clock, kind: kind === 'swap' ? 'swap' : kind === 'remove' ? 'cancel' : 'move', topic };
    const to = kind === 'size' ? { length: minutes! } : null;
    const picks = kindsOfBlock.map(one => {
        if (isImmutableTarget(one)) return one;
        const { fits, elsewhere } = pointsAt(text, kind === 'swap' ? {} : held(to, one, text, clock).goes, look, one);
        return elsewhere ? null : fits;
    });
    if (picks.some(p => !p || (Array.isArray(p) && (p.length === 0 || (kind === 'swap' && p.length > 1))))) return null;
    const [block, other] = picks.map(p => (Array.isArray(p) ? p[0] : p));
    // "I want to study for an hour", with two there: that is not a change
    if (kind === 'size' && /\bwants?\b/i.test(text) && minutes! <= lengthOf(block.start_time, block.end_time)) return null;
    const want: Want = kind === 'swap' ? { do: 'swap', block, with: other, to: null } : { do: kind === 'remove' ? 'remove' : 'move', block, to };
    return { kind: 'change', say: '', wants: [want], ops: [], answers: false, dropped: 0, shortFor: () => '' };
}

/** Null when the code does not understand it either. */
export async function handleWithoutAI(env: CoachEnv, message: string, history: Array<{ role: string; content: string }>): Promise<Outcome | null> {
    const about = history.slice(-2).map(m => m.content).join('\n');
    // "Skip gym tonight and do it whenever": the rules would only read the first half
    const later = isPutOff(inFull(message)) ? await byHerself(env, message, about, { alone: true }) : null;
    if (later) return later.outcome();
    const byRules = await readByRules(env, message, history);
    if (byRules) return byRules;
    const reading = readPlainly(message, blocksIn(await env.context()), env, topicOf(env.conversation)?.blocks);
    const own = await byHerself(env, message, about, { alone: true });
    if (own?.absent || (own && !reading)) return own.outcome();
    return reading ? judge(env, reading, [], { message, text: message, about, agreed: null }, null) : staysAsItIs(env, message);
}
