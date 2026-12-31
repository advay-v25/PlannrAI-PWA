import type { CSSProperties, ReactNode } from 'react';
import { importanceLabel, type Importance } from '@/lib/goals/importance';
import { cn } from '@/lib/utils';

const FAINT = (percent: number) => `color-mix(in srgb, var(--text-primary) ${percent}%, transparent)`;
/** On a button, in the colour of its text, whether it is chosen or not. */
const FAINT_TEXT = 'color-mix(in srgb, currentColor 35%, transparent)';

/** Width, height and distance of the blocks in px, and the colour of the empty ones. */
const SIZES = {
    // A closed goal is a lower card on a phone
    card: { width: 7, height: 'var(--card-block, 17px)', gap: 4, empty: FAINT(16) },
    // Together as high as the line that was here, so that the header of an open goal stays low
    cardOpen: { width: 7, height: 8, gap: 4, empty: FAINT(16) },
    choice: { width: 4, height: 5, gap: 2, empty: FAINT_TEXT },
    week: { width: 3, height: 6, gap: 2, empty: FAINT(22) },
    weekLow: { width: 3, height: 5, gap: 2, empty: FAINT(22) },
    day: { width: 4, height: 8, gap: 2, empty: FAINT(22) },
    dayLow: { width: 4, height: 5, gap: 2, empty: FAINT(22) },
    // On their side, for a block of 15 minutes on a phone
    lying: { width: 5, height: 3, gap: 1.5, empty: FAINT(22) },
    line: { width: 4, height: 5, gap: 2, empty: FAINT(22) },
    row: { width: 4, height: 9, gap: 2.5, empty: FAINT(22) },
};
export type PrioritySize = keyof typeof SIZES;

const FILLED: Record<Importance, number> = { high: 3, medium: 2, low: 1 };

interface PriorityBlocksProps {
    importance: Importance;
    /** Of the filled blocks. */
    color: string;
    size: PrioritySize;
}

/** How important a goal is: three stacked blocks for high, two for medium, one for low. Not read out: see `PriorityMark`. */
export function PriorityBlocks({ importance, color, size }: PriorityBlocksProps) {
    const { width, height, gap, empty } = SIZES[size];
    return (
        <span aria-hidden className={cn('inline-flex shrink-0', size === 'lying' ? 'flex-row-reverse' : 'flex-col')} style={{ gap }}>
            {[3, 2, 1].map(level => (
                <span
                    key={level}
                    className="block shrink-0 rounded-full"
                    style={{ width, height, backgroundColor: level <= FILLED[importance] ? color : empty }}
                />
            ))}
        </span>
    );
}

/** The blocks with their meaning in words, for a screen reader and for the mouse. */
export function PriorityMark({ className, style, ...blocks }: PriorityBlocksProps & { className?: string; style?: CSSProperties }) {
    const label = importanceLabel(blocks.importance);
    return (
        <span title={label} className={cn('relative inline-flex shrink-0', className)} style={style}>
            <PriorityBlocks {...blocks} />
            <span className="sr-only">{label} </span>
        </span>
    );
}

const PILLARS = ['mind', 'body', 'craft'];
/** The colour of a pillar on the goals page and in the reviews. */
export const pillarColorOf = (pillar: string | null | undefined): string =>
    pillar && PILLARS.includes(pillar) ? `var(--color-${pillar})` : 'var(--text-secondary)';

/** The same colour for words, and for a button with white words on it: deeper in light mode. */
export const pillarWordsOf = (pillar: string | null | undefined): string =>
    pillar && PILLARS.includes(pillar) ? `var(--color-${pillar}-words)` : 'var(--text-secondary)';

/** What a review knows of a missed goal. An answer from before these fields has neither. */
export interface MissedGoal { importance?: Importance | null; pillar?: string | null }

/**
 * A name in running text with the blocks in front of it. They are in the space before its first
 * letter and not a character of their own, so a line never breaks between the two.
 */
export function NameWithPriority({ importance, pillar, children }: MissedGoal & { children: ReactNode }) {
    if (!importance) return <>{children}</>;
    return (
        <span className="relative pl-3">
            <PriorityMark
                importance={importance}
                color={pillarColorOf(pillar)}
                size="line"
                // Centred on the letters, whose box is 1.21em high
                // As far from the word before it, with the space there, as from its own name
                className="absolute left-0.5"
                style={{ top: 'calc((1.21em - 19px) / 2)' }}
            />
            {children}
        </span>
    );
}
