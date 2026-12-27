'use client';

import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import { PageBackground } from '@/components/ui/PageBackground';
import { LoadingTimeout } from '@/components/ui/loading-timeout';
import { useCalendarTheme } from '@/hooks/use-calendar-theme';
import { calendarThemeVars } from '@/lib/calendar-themes';
import { PHONE } from '@/lib/calendar/grid-size';
import { useIsPhone } from '@/hooks/use-is-phone';
import { PhoneBarActions } from '@/components/navigation/phone-bar';
import { useBarLook } from './phone-calendar-bars';

const SHIMMER = 'skeleton-shimmer bg-[var(--glass-bg)]';
/** Hour and length of what stands in for the blocks of a day. */
const BLOCKS = [[0.5, 1], [2, 1.5], [4, 0.5], [5, 2], [7.5, 1], [9, 1.5]];

/** The same bars and heights as the calendar on a phone, so that nothing moves when it comes. */
function PhoneSkeleton({ isWeek, hasTheme }: { isWeek: boolean; hasTheme: boolean }) {
    const days = Array.from({ length: isWeek ? 7 : 1 }, (_, i) => i);
    return (
        <>
            <div className="shrink-0 h-[38px] px-3 flex items-center gap-3 bg-[var(--color-bg-primary)] border-b border-[var(--glass-border)]">
                <div className={cn('w-32 h-5 rounded', SHIMMER)} />
                <div className={cn('w-11 h-5 rounded', SHIMMER)} />
                <div className={cn('ml-auto w-5 h-5 rounded', SHIMMER)} />
                <div className={cn('w-8 h-7 rounded-[10px]', SHIMMER)} />
            </div>
            <div className="shrink-0 h-9 flex border-b border-[var(--glass-border)] bg-[var(--color-bg-primary)]">
                <div className="shrink-0 border-r border-[var(--glass-border)]" style={{ width: PHONE.hours }} />
                {days.map(i => (
                    <div key={i} className="flex-1 flex items-center justify-center" style={{ minWidth: PHONE.day }}>
                        <div className={cn('h-4 rounded', isWeek ? 'w-16' : 'w-44', SHIMMER)} />
                    </div>
                ))}
            </div>
            <div className="flex-1 min-h-0 flex overflow-hidden" style={hasTheme ? { background: 'var(--cal-background)' } : undefined}>
                <div className="shrink-0 bg-[var(--color-bg-primary)] border-r border-[var(--glass-border)]" style={{ width: PHONE.hours }} />
                {days.map(i => (
                    <div key={i} className="flex-1 relative border-r border-[var(--glass-border)] themed:border-[var(--cal-grid)]" style={{ minWidth: PHONE.day }}>
                        {BLOCKS.map(([hour, length]) => (
                            <div key={hour} className="absolute inset-x-1" style={{ top: hour * PHONE.hour, height: length * PHONE.hour - 1 }}>
                                <div className={cn('h-full rounded-lg', SHIMMER)} />
                            </div>
                        ))}
                    </div>
                ))}
            </div>
        </>
    );
}

export function CalendarSkeleton({ view = 'day' }: { view?: 'day' | 'week' }) {
    const { theme, mode, ready } = useCalendarTheme();
    const isPhone = useIsPhone();
    const barLook = useBarLook(ready ? theme : null, mode);

    return (
        <LoadingTimeout>
            {ready && <div className={cn("h-full bg-[var(--color-bg-primary)] overflow-hidden flex flex-col", theme && "calendar-look")} style={calendarThemeVars(theme, mode) as CSSProperties}>
                {!theme && <PageBackground color="teal" variant="horizon" intensity="subtle" />}

                {isPhone ? (
                    <>
                        <PhoneBarActions look={barLook}>
                            <div className={cn('w-[88px] h-9 rounded-[10px]', SHIMMER)} />
                            <div className={cn('w-9 h-9 rounded-[10px]', SHIMMER)} />
                            <div className={cn('w-9 h-9 rounded-[10px]', SHIMMER)} />
                        </PhoneBarActions>
                        <PhoneSkeleton isWeek={view === 'week'} hasTheme={!!theme} />
                    </>
                ) : (<>
                {/* Top Header Skeleton */}
                <div className="shrink-0 px-6 py-3 border-b border-[var(--glass-border)] bg-[var(--color-bg-secondary)] dark:bg-black/80 themed:bg-[var(--color-bg-primary)] backdrop-blur-xl flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1">
                            <div className="w-8 h-8 rounded-lg skeleton-shimmer bg-[var(--glass-bg)]" />
                            <div className="w-16 h-8 rounded-lg skeleton-shimmer bg-[var(--glass-bg)]" />
                            <div className="w-8 h-8 rounded-lg skeleton-shimmer bg-[var(--glass-bg)]" />
                        </div>
                        <div className="w-40 h-5 rounded skeleton-shimmer bg-[var(--glass-bg)]" />
                    </div>
                    <div className="flex items-center gap-2">
                        <div className="w-24 h-8 rounded-lg skeleton-shimmer bg-[var(--glass-bg)]" />
                        <div className="w-8 h-8 rounded-lg skeleton-shimmer bg-[var(--glass-bg)]" />
                        <div className="w-8 h-8 rounded-lg skeleton-shimmer bg-[var(--glass-bg)]" />
                        <div className="w-8 h-8 rounded-lg skeleton-shimmer bg-[var(--glass-bg)]" />
                    </div>
                </div>

                {/* Main Content Skeleton */}
                <div className="flex flex-1 overflow-hidden relative">
                    {/* Weekly progress bar skeleton */}
                    <div className="hidden lg:flex flex-col items-center gap-3 w-11 shrink-0 border-r border-[var(--glass-border)] themed:bg-[var(--color-bg-primary)] py-8">
                        <div className="w-4 h-8 skeleton-shimmer bg-[var(--glass-bg)] rounded" />
                        <div className="flex-1 w-1.5 bg-[var(--glass-bg)] rounded-full skeleton-shimmer" />
                    </div>

                    {/* Grid Skeleton */}
                    <div className="flex-1 p-4 grid grid-cols-7 gap-4" style={theme ? { background: 'var(--cal-background)' } : undefined}>
                        {Array.from({ length: 7 }).map((_, i) => (
                            <div key={i} className="flex flex-col gap-4 border-r border-dashed border-white/[0.02] themed:border-[var(--cal-grid)] last:border-0 pr-4">
                                <div className="w-8 h-8 rounded-full skeleton-shimmer bg-[var(--glass-bg)] mx-auto" />
                                <div className="flex-1 flex flex-col gap-3 mt-4">
                                    <div className="h-24 rounded-xl skeleton-shimmer bg-[var(--glass-bg)]" />
                                    <div className="h-32 rounded-xl skeleton-shimmer bg-[var(--glass-bg)] mt-8" />
                                    <div className="h-16 rounded-xl skeleton-shimmer bg-[var(--glass-bg)] mt-4" />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
                </>)}
            </div>}
        </LoadingTimeout>
    );
}
