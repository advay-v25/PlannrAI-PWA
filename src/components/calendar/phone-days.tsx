import { format, isSameDay } from 'date-fns';
import { PHONE } from '@/lib/calendar/grid-size';
import { skeletonLook } from '@/components/ui/handoff';
import type { LoadPhase } from '@/lib/loading';
import { cn } from '@/lib/utils';

/** The line above the hours on a phone, of glass, with the day or the days that are shown and how much of each is done. */
export function PhoneDays({ days, blocks, isWeek, loadPhase }: { days: Date[]; blocks: any[]; isWeek: boolean; loadPhase: LoadPhase }) {
    const isWaiting = loadPhase === 'quiet' || loadPhase === 'shown';
    return (
        <div data-day-names className="liquid-glass liquid-glass-line sticky top-0 z-20 h-9 w-max min-w-full flex text-[12px] text-[var(--glass-text)]">
            <div className="shrink-0 sticky left-0 z-10 bg-[var(--color-bg-primary)] border-r border-[var(--glass-border)]" style={{ width: PHONE.hours }} />
            {days.map(day => {
                const date = format(day, 'yyyy-MM-dd');
                const isToday = isSameDay(day, new Date());
                const dayBlocks = blocks.filter(b => b.date === date);
                const done = dayBlocks.filter(b => b.status === 'done').length;
                const number = (
                    <b className={cn(
                        'shrink-0 min-w-6 h-6 rounded-full flex items-center justify-center text-[13px]',
                        isToday
                            ? 'bg-orange-500 text-black themed:bg-[var(--cal-chosen)] themed:text-[var(--cal-chosen-text)] themed:ring-1 themed:ring-[var(--bubble-line)]'
                            : !isWeek && 'ring-1 ring-[var(--glass-text)]/40'
                    )}>
                        {format(day, 'd')}
                    </b>
                );
                return isWeek ? (
                    <div key={date} aria-current={isToday ? 'date' : undefined} className="flex-1 flex items-center justify-center gap-1 whitespace-nowrap" style={{ minWidth: PHONE.day }}>
                        <span className={cn(isToday && 'font-bold')}>{format(day, 'EEE')}</span>
                        {number}
                        {isWaiting && <span aria-hidden="true" className={cn('text-[10.5px]', skeletonLook(loadPhase, true))}>0/0</span>}
                        {!isWaiting && dayBlocks.length > 0 && <span className="text-[10.5px]">{done}/{dayBlocks.length}<span className="sr-only"> done</span></span>}
                    </div>
                ) : (
                    <div key={date} aria-current={isToday ? 'date' : undefined} className="flex-1 min-w-0 flex items-center gap-2 whitespace-nowrap">
                        <span className="flex-1 text-right">{format(day, 'EEEE')}</span>
                        {number}
                        <span className="flex-1">{isWaiting ? <span aria-hidden="true" className={skeletonLook(loadPhase, true)}>0 of 0 done</span> : dayBlocks.length > 0 && `${done} of ${dayBlocks.length} done`}</span>
                    </div>
                );
            })}
        </div>
    );
}
