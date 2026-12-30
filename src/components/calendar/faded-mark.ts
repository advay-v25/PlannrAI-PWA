/**
 * The blocks of priority at the side of what is over. In light mode they step back with the block.
 * In dark mode the whole block is faded already, and only a missed one has a paler mark. In a theme nothing is.
 */
export const fadedMark = (isDone: boolean, isMissed: boolean) =>
    isMissed ? 'opacity-50 dark:opacity-70 themed:opacity-100' : isDone ? 'opacity-50 dark:opacity-100 themed:opacity-100' : '';
