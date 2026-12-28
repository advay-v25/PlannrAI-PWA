import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The text of a button that can be busy. Both texts share one place, so the button is as wide while
 * it works as before, and a soft light goes over it.
 */
export function BusyLabel({ isBusy, busy, children, className }: { isBusy: boolean; busy: ReactNode; children: ReactNode; className?: string }) {
    const cell = 'col-start-1 row-start-1 inline-flex items-center justify-center gap-[inherit]';
    return (
        <span className={cn('busy-label inline-grid items-center justify-items-center gap-[inherit]', className)} data-busy={isBusy || undefined}>
            <span className={cn(cell, isBusy && 'invisible')}>{children}</span>
            <span className={cn(cell, !isBusy && 'invisible')}>{busy}</span>
        </span>
    );
}
