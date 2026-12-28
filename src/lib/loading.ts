/** What is there sooner than this comes without a skeleton. */
export const QUIET_MS = 150;
/** A skeleton that was shown stays at least this long, so that nothing flickers. */
export const LEAST_MS = 300;
export const FADE_MS = 250;
/** Longer than this and it says so. */
export const GIVE_UP_MS = 15_000;

/**
 * quiet: only the frame of the page. shown: the skeleton. fading: the page over it.
 * done: only the page. late, failed: a message with "Try again".
 */
export type LoadPhase = 'quiet' | 'shown' | 'fading' | 'done' | 'late' | 'failed';

export interface Load {
    phase: LoadPhase;
    /** When this phase began. */
    since: number;
}

/** The next phase, and how long until there may be another. No wait means that only news changes it. */
export function nextLoad({ phase, since }: Load, now: number, isLoading: boolean, hasFailed: boolean): Load & { wait?: number } {
    const age = now - since;
    const to = (next: LoadPhase, wait?: number) => ({ phase: next, since: now, wait });
    const stay = (wait?: number) => ({ phase, since, wait });

    if (phase === 'done') return stay();
    if (phase === 'fading') return age >= FADE_MS ? to('done') : stay(FADE_MS - age);
    if (hasFailed && isLoading) return phase === 'failed' ? stay() : phase === 'shown' && age < LEAST_MS ? stay(LEAST_MS - age) : to('failed');
    if (!isLoading) {
        if (phase !== 'shown') return to('done');
        return age >= LEAST_MS ? to('fading', FADE_MS) : stay(LEAST_MS - age);
    }
    // Tried again after a failure
    if (phase === 'failed') return to('shown', GIVE_UP_MS);
    if (phase === 'quiet') return age >= QUIET_MS ? to('shown', GIVE_UP_MS) : stay(QUIET_MS - age);
    if (phase === 'shown') return age >= GIVE_UP_MS ? to('late') : stay(GIVE_UP_MS - age);
    return stay();
}
