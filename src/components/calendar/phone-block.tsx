import { Check, Lock } from 'lucide-react';
import { PriorityMark } from '@/components/goals/priority-blocks';
import type { Importance } from '@/lib/goals/importance';
import { fitOnPhone } from '@/lib/calendar/grid-size';
import { cn } from '@/lib/utils';

interface PhoneBlockProps {
    block: any;
    importance: Importance | null;
    /** Without the travel before and after it. */
    height: number;
    isDayView: boolean;
    colors: { text: string; metaText: string; dot: string };
    isDone: boolean;
    isMissed: boolean;
}

/** What stands in a block on a phone. How much goes by its height, and what is too long ends in "…". */
export function PhoneBlock({ block, importance, height, isDayView, colors, isDone, isMissed }: PhoneBlockProps) {
    const fit = fitOnPhone(height);
    const isLine = fit.kind === 'line';
    /** Under 15 minutes, which no plan makes but anyone can. A name that fits in it is too small to read, so it is only there for a screen reader. */
    const isTiny = height < 13;
    const isFull = fit.kind === 'full';
    const lines = isFull ? fit.lines : 1;
    const faded = isMissed && 'opacity-70 themed:opacity-100';
    const icon = cn('shrink-0', isLine ? 'w-2.5 h-2.5' : 'w-3 h-3');

    return (
        <div className={cn(
            'relative z-10 flex-1 min-h-0 min-w-0 flex',
            isFull ? 'flex-col py-1 pr-1.5' : 'items-center pr-1.5',
            isLine ? 'gap-1 pl-1.5' : isDayView ? 'pl-5' : 'pl-2.5'
        )}>
            {importance && !isTiny && (
                <PriorityMark
                    importance={importance}
                    color="currentColor"
                    size={isLine ? 'lying' : isFull ? (isDayView ? 'day' : 'week') : (isDayView ? 'dayLow' : 'weekLow')}
                    className={cn(!isLine && 'absolute', !isLine && !isFull && 'top-1/2 -translate-y-1/2', isFull && 'top-1.5', isDayView ? 'left-[9px]' : 'left-1', isLine && 'left-0', colors.text, faded)}
                />
            )}
            <div className={cn('flex min-w-0 gap-1', isFull ? 'items-start' : 'flex-1 items-center')}>
                <span
                    className={cn(
                        'flex-1 min-w-0 font-bold tracking-tight',
                        isTiny ? 'sr-only' : isLine ? 'text-[10.5px] leading-[13px]' : isDayView ? 'text-[13px] leading-[15px]' : 'text-[12px] leading-[15px]',
                        lines === 1 ? 'truncate' : 'overflow-hidden [display:-webkit-box] [-webkit-box-orient:vertical] wrap-anywhere hyphens-auto',
                        colors.text,
                        isMissed && 'line-through',
                        faded
                    )}
                    style={lines > 1 ? { WebkitLineClamp: lines } : undefined}
                >
                    {block.title || block.context || 'Untitled'}
                </span>
                {isDone && !isTiny && <Check className={cn(icon, 'text-emerald-400 themed:text-[var(--cal-tick)]')} />}
                {(block.block_type === 'anchor' || block.block_type === 'meal') && !isTiny && <Lock className={cn(icon, colors.metaText)} />}
            </div>
            {isFull && (
                <div className="shrink-0 truncate text-[10px] leading-[13px] font-mono text-[var(--cal-time)]">
                    {block.start_time?.slice(0, 5)} - {block.end_time?.slice(0, 5)}
                </div>
            )}
            {isFull && fit.hasPillar && (
                <div className="mt-auto shrink-0 pt-1 flex items-center gap-1.5 min-w-0 border-t border-[var(--glass-border)]">
                    <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', colors.dot)} aria-hidden="true" />
                    <span className={cn('text-[9px] leading-[13px] font-bold uppercase tracking-wider truncate', colors.metaText)}>
                        {block.goal?.category || block.goal?.pillar || block.pillar || block.block_type || 'general'}
                    </span>
                </div>
            )}
        </div>
    );
}
