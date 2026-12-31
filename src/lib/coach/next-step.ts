/**
 * Act or ask. Every request Donna handles goes through `decideNextStep`; the
 * prompts describe the same rules, but this is what enforces them.
 */

/**
 * which:   two or more blocks fit
 * when:    no destination, and it was not left to her
 * taken:   the time asked for is not free
 * confirm: it would change something the user did not mention
 * open:    a question the model asked in its own words
 */
export type Question = 'which' | 'when' | 'taken' | 'confirm' | 'open';

/** Per request. A new request in the same chat starts from zero. */
export const MAX_QUESTIONS = 1;
/** For something new, such as a goal, the model may need two things that nobody can guess. */
const MAX_OPEN_QUESTIONS = 2;

export interface Situation {
    /** Is it clear which block or task is meant? */
    target: 'clear' | 'unclear';
    /** `not_needed` for cancelling or marking done; `chosen` when left to Donna. */
    destination: 'given' | 'chosen' | 'missing' | 'not_needed';
    slot: 'free' | 'taken' | 'not_needed';
    /** Removes, replaces or shortens something, or touches a commitment, a goal or several blocks, unasked. */
    unasked: boolean;
    /** Deletes something, or changes a goal or commitment. Never done on a guess. */
    destructive: boolean;
    /** The model wants to know something else. Its questions differ, so it may ask twice. */
    modelAsks?: boolean;
}

export type NextStep =
    | { step: 'act'; guess: boolean }
    | { step: 'ask'; question: Question }
    /** Out of questions, and a guess could do damage. Say what is missing, in one line. */
    | { step: 'stop'; missing: Question };

/** `asked`: the questions already put to the user about this request, in order. */
export function decideNextStep(situation: Situation, asked: readonly Question[] = []): NextStep {
    const question = openQuestion(situation);
    if (!question) return { step: 'act', guess: false };
    if (asked.length < (situation.modelAsks ? MAX_OPEN_QUESTIONS : MAX_QUESTIONS) && (question === 'open' || !asked.includes(question))) return { step: 'ask', question };
    return situation.destructive || situation.unasked
        ? { step: 'stop', missing: question }
        : { step: 'act', guess: true };
}

function openQuestion(s: Situation): Question | null {
    if (s.target === 'unclear') return 'which';
    if (s.unasked) return 'confirm';
    if (s.destination === 'missing') return 'when';
    if (s.slot === 'taken') return 'taken';
    if (s.modelAsks) return 'open';
    return null;
}
