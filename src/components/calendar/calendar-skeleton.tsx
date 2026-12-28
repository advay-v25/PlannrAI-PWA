'use client';

import { useState, type CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import { PageBackground } from '@/components/ui/PageBackground';
import { skeletonLook, useLoad } from '@/components/ui/handoff';
import { SkeletonLine } from '@/components/ui/skeleton';
import { useCalendarTheme } from '@/hooks/use-calendar-theme';
import { calendarThemeVars } from '@/lib/calendar-themes';
import type { LoadPhase } from '@/lib/loading';
import { useIsPhone } from '@/hooks/use-is-phone';
import { PhoneBarActions } from '@/components/navigation/phone-bar';
import { useBarLook } from './phone-calendar-bars';
import { WeekGrid } from './week-grid';

const nothing = () => {};

/** The line under the laptop's header with how much of the day is done. */
export const CalendarStatsSkeleton = ({ phase }: { phase: LoadPhase }) => (
    <div aria-hidden="true" className={cn('flex items-center gap-3 mt-2 pt-2 border-t border-[var(--glass-border)] dark:border-white/[0.03]', skeletonLook(phase, true))}>
        <span className="text-[10px] font-medium">10 blocks · 9h</span>
        <div className="flex-1 h-0.5 bg-[var(--glass-bg)] rounded-full max-w-[160px]" />
        <span className="text-[10px] font-bold">50%</span>
    </div>
);

/**
 * The calendar before its page is there: its bars, and the real grid with something in the shape of
 * blocks. Empty until it is known whose theme to show, or another one would flash.
 */
export function CalendarSkeleton() {
    const { theme, mode, ready } = useCalendarTheme();
    const isPhone = useIsPhone();
    const barLook = useBarLook(ready ? theme : null, mode);
    const { phase } = useLoad(true, false);
    const [today] = useState(() => new Date());

    if (!ready) return <div className="h-full" />;
    const look = skeletonLook(phase);
    return (
        <div aria-hidden="true" inert className={cn('h-full w-full overflow-hidden flex flex-col relative max-md:[--screen-edge:env(safe-area-inset-bottom)]', theme && 'calendar-look')} style={calendarThemeVars(theme, mode) as CSSProperties}>
            {!theme && (
                <>
                    <div className="absolute inset-0 hidden dark:block bg-gradient-to-b from-black/60 via-black/80 to-[#050508] pointer-events-none -z-10" />
                    <PageBackground color="teal" variant="horizon" intensity="medium" />
                </>
            )}
            {isPhone ? (
                <>
                    <PhoneBarActions look={barLook}>
                        <div className={cn('flex items-center gap-1', look)}>
                            <SkeletonLine className="w-[88px] h-9 rounded-[10px]" />
                            <SkeletonLine className="w-9 h-9 rounded-[10px]" />
                            <SkeletonLine className="w-9 h-9 rounded-[10px]" />
                        </div>
                    </PhoneBarActions>
                    <div className="shrink-0 h-[38px] px-3 flex items-center bg-[var(--color-bg-primary)] border-b border-[var(--glass-border)]">
                        <div className={cn('flex-1 flex items-center gap-3', look)}>
                            <SkeletonLine className="w-32" />
                            <SkeletonLine className="w-11" />
                            <SkeletonLine className="ml-auto w-5 h-5" />
                            <SkeletonLine className="w-8 h-7 rounded-[10px]" />
                        </div>
                    </div>
                </>
            ) : (
                <div className="shrink-0 px-6 py-3 border-b border-[var(--glass-border)] bg-[var(--glass-bg)] themed:bg-[var(--color-bg-primary)]">
                    <div className={cn('h-8 flex items-center gap-3', look)}>
                        <SkeletonLine className="w-28" />
                        <SkeletonLine className="w-36" />
                        <SkeletonLine className="ml-auto w-24 h-7 rounded-lg" />
                        <SkeletonLine className="w-24 h-8 rounded-lg" />
                        <SkeletonLine className="w-28 h-8 rounded-lg" />
                        <SkeletonLine className="w-8 h-8 rounded-lg" />
                    </div>
                    <CalendarStatsSkeleton phase={phase} />
                </div>
            )}
            <div className="flex flex-1 overflow-hidden">
                <div className="hidden lg:block w-11 shrink-0 border-r border-[var(--glass-border)] themed:bg-[var(--color-bg-primary)]" />
                <div className="flex-1 overflow-hidden relative" style={theme ? { background: 'var(--cal-background)' } : undefined}>
                    <WeekGrid date={today} blocks={[]} onBlockMove={nothing} onBlockSelect={nothing} viewMode="day" loadPhase={phase} />
                </div>
            </div>
        </div>
    );
}
