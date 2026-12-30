import { Fragment } from 'react';
import { Check } from 'lucide-react';
import { PriorityMark } from '@/components/goals/priority-blocks';
import { fadedMark } from './faded-mark';
import type { Importance } from '@/lib/goals/importance';
import { fitOnPhone } from '@/lib/calendar/grid-size';
import { cn } from '@/lib/utils';

interface PhoneBlockProps {
    block: any;
    importance: Importance | null;
    /** Without the travel before and after it. */
    height: number;
    isDayView: boolean;
    colors: { text: string };
    isDone: boolean;
    isMissed: boolean;
    /** Its own look, when it lies on a strip of travel. */
    surface?: string;
}

/** "09:00:00" as "9:00". */
const plain = (time: string | null | undefined) => time?.slice(0, 5).replace(/^0(?=\d:)/, '') ?? '';
/** Shorter words fit on a line in any case, so only longer ones may have to end in "…". */
const LONG_WORD = 9;
/** Over the line for now, and with the colour of the block on both sides, so that the line stops before it. */
const OVER_LINE = 'relative z-20 w-fit max-w-full bg-[var(--cal-block)] shadow-[2px_0_var(--cal-block),-2px_0_var(--cal-block)]';

/** What stands in a block on a phone. How much goes by its height, and what is too long ends in "…". */
export function PhoneBlock({ block, importance, height, isDayView, colors, isDone, isMissed, surface }: PhoneBlockProps) {
    const fit = fitOnPhone(height);
    const isLine = fit.kind === 'line';
    /** Under 15 minutes, which no plan makes but anyone can. A name that fits in it is too small to read, so it is only there for a screen reader. */
    const isTiny = height < 13;
    const isFull = fit.kind === 'full';
    const lines = isFull ? fit.lines : 1;
    const faded = isMissed && 'dark:opacity-70 themed:opacity-100';
    const name: string = block.title || block.context || 'Untitled';
    const kind = block.goal?.category || block.goal?.pillar || block.pillar || block.block_type;
    const tick = isDone && !isTiny && <Check className={cn('shrink-0 relative z-20 text-emerald-700 dark:text-emerald-400 themed:text-[var(--cal-tick)]', isLine ? 'w-2.5 h-2.5' : 'w-3 h-3')} aria-hidden="true" />;
    // In a week the names need the whole line
    const isTickBelow = isFull && !isDayView;
    const [start, end] = [plain(block.start_time), plain(block.end_time)];

    return (
        <div className={cn(
            'relative flex-1 min-h-0 min-w-0 flex pr-[3px]',
            isFull ? 'flex-col py-1' : 'items-center',
            isLine ? 'gap-1 pl-1.5' : isDayView ? 'pl-5' : 'pl-2.5',
            surface
        )}>
            {importance && !isTiny && (
                <PriorityMark
                    importance={importance}
                    color="currentColor"
                    size={isLine ? 'lying' : isFull ? (isDayView ? 'day' : 'week') : (isDayView ? 'dayLow' : 'weekLow')}
                    className={cn('z-20', !isLine && 'absolute', !isLine && !isFull && 'top-1/2 -translate-y-1/2', isFull && 'top-1.5', isDayView ? 'left-[9px]' : 'left-1', isLine && 'left-0', colors.text, fadedMark(isDone, !!isMissed))}
                />
            )}
            <div className={cn('flex min-w-0 gap-1', isFull ? 'items-start' : 'flex-1 items-center')}>
                <span
                    className={cn(
                        'min-w-0 font-bold tracking-tight',
                        isTiny ? 'sr-only' : OVER_LINE,
                        !isTiny && (isLine ? 'text-[10.5px] leading-[13px]' : isDayView ? 'text-[13px] leading-[15px]' : 'text-[12px] leading-[15px]'),
                        lines === 1 ? 'truncate' : 'overflow-hidden [display:-webkit-box] [-webkit-box-orient:vertical]',
                        colors.text,
                        isMissed && 'line-through',
                        faded
                    )}
                    style={lines > 1 ? { WebkitLineClamp: lines } : undefined}
                >
                    {lines === 1 ? name : name.split(/\s+/).map((word, i) => (
                        <Fragment key={i}>
                            {i > 0 && ' '}
                            {word.length > LONG_WORD ? <span className="inline-block max-w-full truncate align-top">{word}</span> : word}
                        </Fragment>
                    ))}
                </span>
                {!isTickBelow && tick}
            </div>
            {isFull && (
                <div className="shrink-0 flex items-center gap-1 text-[11px] leading-[14px]">
                    <span className={cn('truncate tabular-nums text-[var(--cal-time)]', OVER_LINE)}>
                        {start}{isDayView ? ` to ${end}` : <span className="sr-only"> to {end}</span>}
                    </span>
                    {isTickBelow && tick}
                </div>
            )}
            <span className="sr-only">{!isFull && `, ${start} to ${end}`}{kind && `, ${String(kind).replace('_', ' ')}`}{isDone && ', done'}</span>
        </div>
    );
}
