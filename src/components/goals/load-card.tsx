'use client';

import { motion } from 'framer-motion';
import { Zap } from 'lucide-react';
import { GlassCard } from '@/components/ui/glass-card';
import type { GoalCapacity } from '@/hooks/use-goals-manager';

/** How much of a day the goals take up. */
export function LoadCard({ capacity }: { capacity: GoalCapacity | null }) {
    const loadPercent = capacity?.load_percentage || 0;
    // §3: busiest-day figures, from the same capacity model as the bar.
    const busiest = capacity?.busiest_day;
    const busiestIsOver = !!busiest?.is_over;
    const formatHm = (mins: number) => {
        const h = Math.floor(Math.max(0, mins) / 60);
        const m = Math.max(0, mins) % 60;
        return h > 0 ? `${h}h${m > 0 ? ` ${m}m` : ''}` : `${m}m`;
    };
    const isOverload = loadPercent > 70;
    const isCritical = loadPercent > 90;
    const isOverCapacity = loadPercent > 100;

    return (
        <GlassCard padding="sm" className="relative overflow-hidden group">
            <div className="absolute inset-0 bg-gradient-to-r from-[var(--glass-bg)] to-[var(--glass-bg-subtle)] opacity-50" />

            <div className="relative z-10 flex flex-col gap-3 max-md:gap-1.5">
                <div className="flex justify-between items-center">
                    <span className="text-sm max-md:text-xs uppercase font-bold text-[var(--text-tertiary)] tracking-wider">Daily Load</span>
                    <div className="flex items-center gap-3">
                        <div className="flex items-baseline gap-1">
                            <span className="text-xl font-mono font-bold text-[var(--text-primary)]">
                                {capacity?.used_minutes || 0}
                            </span>
                            <span className="text-xs text-[var(--text-secondary)]">min</span>
                        </div>
                        <span className="text-[var(--text-tertiary)]">•</span>
                        <span className={`text-xl font-bold ${isCritical ? 'text-red-700 dark:text-red-400' : isOverload ? 'text-amber-800 dark:text-amber-400' : 'text-green-800 dark:text-green-400'}`}>
                            {capacity?.load_percentage || 0}%
                        </span>
                    </div>
                </div>

                {/* Progress Bar */}
                <div className="h-2 max-md:h-1.5 w-full bg-[var(--glass-border)] rounded-full overflow-hidden">
                    <motion.div
                        initial={{ x: '-100%' }}
                        animate={{ x: `${Math.min(loadPercent, 100) - 100}%` }}
                        className={`h-full ${isCritical ? 'bg-red-500' : isOverload ? 'bg-amber-500' : 'bg-green-500'}`}
                        transition={{ duration: 1, ease: 'easeOut' }}
                    />
                </div>

                {/* §3: the busiest day, not the weekly average. A 66%
                    average can hide a 130% Tuesday, and it is the Tuesday
                    that makes the week undeliverable. Both figures come
                    from the same shared capacity model as the bar above. */}
                {busiest && (
                    <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-[var(--text-secondary)]">
                            Busiest day:{' '}
                            <span className={`font-semibold ${busiestIsOver ? 'text-red-700 dark:text-red-400' : 'text-[var(--text-primary)]'}`}>
                                {formatHm(busiest.planned_minutes)} planned
                            </span>
                            {' '}of {formatHm(busiest.free_minutes)} free ({busiest.label})
                        </span>
                        {busiestIsOver && (
                            <span className="px-2 py-0.5 rounded-full bg-red-500/15 text-red-300 font-semibold whitespace-nowrap">
                                over by {formatHm(busiest.planned_minutes - busiest.free_minutes)}
                            </span>
                        )}
                    </div>
                )}

                {isOverload && (
                    <div className={`mt-2 max-md:mt-1 p-3 max-md:p-2.5 rounded-lg text-xs flex gap-2 items-start ${isCritical ? 'bg-red-500/10 text-red-200 max-md:text-red-800 max-md:dark:text-red-200' : 'bg-amber-500/10 text-amber-200 max-md:text-amber-900 max-md:dark:text-amber-200'}`}>
                        <Zap className="w-4 h-4 flex-shrink-0" />
                        <div className="flex flex-col gap-1">
                            <p>
                                {isOverCapacity
                                    ? `CRITICAL: You are over your daily capacity by ${capacity?.over_by_min_per_day} minutes per day.`
                                    : isCritical
                                    ? `Warning: Your schedule is highly congested (${loadPercent}%).`
                                    : `Notice: Your schedule is filling up (${loadPercent}%).`}
                            </p>
                            {isOverCapacity && (
                                <p className="opacity-80">
                                    To generate a feasible schedule, you must lower your goal targets by at least {capacity?.over_by_min_per_day}m/day, or pause/archive some goals.
                                </p>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </GlassCard>
    );
}
