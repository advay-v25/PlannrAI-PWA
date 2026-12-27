'use client';

import { motion } from 'framer-motion';
import { Check, Edit2, Play, AlertCircle, RefreshCw, X, Brain, CalendarIcon } from 'lucide-react';
import { format } from 'date-fns';
import Link from 'next/link';

interface CommandCenterProps {
    userName?: string;
    plannedMinutes: number;
    unscheduledMinutes: number;
    overdueCount: number;
    state: string; // 'IN_BLOCK', 'BEHIND_SCHEDULE', 'NO_SCHEDULE', etc.
    activeBlock: any;
    nextBlock: any;
    timeRemaining: number | null;
    timeUntilNext: number | null;
    onAction: (action: string, payload?: any) => void;
    isLoading?: boolean;
}

function formatDuration(minutes: number) {
    if (minutes < 60) return `${Math.floor(minutes)}m`;
    const h = Math.floor(minutes / 60);
    const m = Math.floor(minutes % 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function getGreeting(name: string = "") {
    const hour = new Date().getHours();
    const timeOfDay = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    return name ? `${timeOfDay}, ${name.split(' ')[0]}` : timeOfDay;
}

export function CommandCenter({
    userName,
    plannedMinutes,
    unscheduledMinutes,
    overdueCount,
    state,
    activeBlock,
    nextBlock,
    timeRemaining,
    timeUntilNext,
    onAction,
    isLoading
}: CommandCenterProps) {

    if (isLoading) {
        return (
            <div className="h-[40vh] flex flex-col justify-center animate-pulse">
                <div className="w-48 h-8 bg-[var(--glass-bg)] rounded-lg mb-4" />
                <div className="w-64 h-4 bg-[var(--glass-bg)] rounded-lg mb-2" />
                <div className="w-32 h-4 bg-[var(--glass-bg)] rounded-lg mb-12" />
            </div>
        );
    }

    // Determine the next event text
    let nextEventText = null;
    if (activeBlock) {
        const remainingStr = timeRemaining != null && !isNaN(timeRemaining) ? ` (${Math.round(timeRemaining)}m remaining)` : '';
        nextEventText = `Currently: ${activeBlock.title}${remainingStr}`;
    } else if (nextBlock) {
        const untilNextStr = timeUntilNext != null && !isNaN(timeUntilNext) ? ` in ${Math.round(timeUntilNext)} min` : '';
        nextEventText = `Next: ${nextBlock.title}${untilNextStr}`;
    } else if (state === 'NO_SCHEDULE') {
        nextEventText = "Your schedule is empty. Time to plan.";
    } else {
        nextEventText = "You've finished your scheduled blocks for today!";
    }

    return (
        <div className="flex flex-col justify-center md:pt-8 md:pb-4">
            <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-8 max-md:mb-0 max-md:flex max-md:flex-col max-md:gap-2.5"
            >
                <div className="max-md:flex max-md:flex-wrap max-md:items-baseline max-md:justify-between max-md:gap-x-3">
                <h1 className="text-sm font-semibold md:text-6xl md:font-bold tracking-tight text-[var(--text-primary)] max-md:truncate mb-6 max-md:mb-0">
                    {getGreeting(userName)}
                </h1>
                
                <div className="flex max-md:flex-wrap items-center gap-6 text-sm max-md:gap-x-2.5 max-md:gap-y-0 max-md:text-[11px] text-[var(--text-secondary)] font-medium mb-10 max-md:mb-0">
                    <div className="flex items-center gap-2 max-md:gap-1.5">
                        <div className="w-2.5 h-2.5 max-md:w-1.5 max-md:h-1.5 rounded-full bg-[var(--color-primary)] shadow-[0_0_8px_var(--color-primary-glow)]" />
                        <span>{formatDuration(plannedMinutes)} planned</span>
                    </div>
                    {overdueCount > 0 && (
                        <div className="flex items-center gap-2 max-md:gap-1.5 text-red-700 dark:text-red-400 md:text-red-400">
                            <div className="w-2.5 h-2.5 max-md:w-1.5 max-md:h-1.5 rounded-full bg-red-400 animate-pulse shadow-[0_0_8px_rgba(248,113,113,0.6)]" />
                            <span>{overdueCount} tasks overdue</span>
                        </div>
                    )}
                </div>
                </div>

                <div className="p-5 max-md:px-3.5 max-md:py-2.5 rounded-2xl bg-[var(--glass-bg)] border border-[var(--glass-border)] w-full mb-6 max-md:mb-0 shadow-[var(--shadow-md)] flex flex-col gap-4">
                    <div className="flex items-center justify-between max-md:gap-3">
                        <span className="text-xl max-md:text-[15px] max-md:leading-5 max-md:line-clamp-2 font-medium text-[var(--text-primary)]">
                            {nextEventText}
                        </span>
                        {activeBlock && (
                            <div className="flex items-center gap-3">
                                <button 
                                    onClick={() => onAction('mark_done', activeBlock)}
                                    className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 transition-colors"
                                    title="Mark as Done"
                                >
                                    <Check size={20} />
                                </button>
                                <button 
                                    onClick={() => onAction('mark_incomplete', activeBlock)}
                                    className="p-2.5 rounded-xl bg-red-500/10 text-red-500 hover:bg-red-500/20 transition-colors"
                                    title="Mark Incomplete"
                                >
                                    <X size={20} />
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                {/* Actions & Recent Capture */}
                <div className="flex flex-col max-md:grid max-md:grid-cols-[auto_auto_minmax(0,1fr)] xl:flex-row items-stretch gap-4 max-md:gap-2.5 w-full">
                    <button 
                        onClick={() => onAction('generate_schedule')}
                        className="flex-none flex items-center justify-center gap-2 bg-gradient-to-br from-[var(--color-primary)] to-orange-600 hover:scale-[1.02] active:scale-[0.98] text-white border border-white/10 px-6 py-4 max-md:px-3.5 max-md:h-11 max-md:py-0 max-md:rounded-xl rounded-2xl text-sm font-bold shadow-[0_0_20px_var(--color-primary-glow)] transition-all"
                    >
                        Plan My Day
                    </button>
                    
                    <button 
                        onClick={() => onAction('next_move')}
                        className="flex-none flex items-center justify-center gap-2 px-6 py-4 max-md:px-3.5 max-md:h-11 max-md:py-0 max-md:rounded-xl rounded-2xl text-sm font-bold border border-[var(--glass-border)] bg-[var(--glass-bg)] hover:bg-[var(--glass-bg-hover)] text-[var(--text-primary)] hover:scale-[1.02] active:scale-[0.98] transition-all shadow-sm"
                    >
                        Need help?
                    </button>

                    {/* Up Next Block */}
                    <div className="flex-1 group min-w-0">
                        <Link href="/app/calendar" className="block relative h-full flex items-center justify-between gap-3 px-5 py-3 max-md:px-3 max-md:py-1 max-md:rounded-xl rounded-2xl border border-white/10 max-md:border-[var(--glass-border)] bg-white/5 hover:bg-white/10 transition-all shadow-sm overflow-hidden group-hover:border-white/20">
                            <div className="absolute inset-0 opacity-10 group-hover:opacity-30 bg-gradient-to-r from-blue-500/20 via-purple-500/10 to-transparent transition-opacity duration-500" />
                            
                            <div className="relative flex items-center gap-4 max-md:gap-2.5 min-w-0 w-full">
                                <div className="max-md:hidden w-10 h-10 rounded-xl bg-black/20 flex flex-shrink-0 items-center justify-center border border-white/5 group-hover:scale-105 group-hover:bg-black/30 transition-all duration-300">
                                    <CalendarIcon className="w-5 h-5 text-blue-400 group-hover:text-blue-300" />
                                </div>
                                <div className="flex flex-col min-w-0 flex-1 justify-center">
                                    <span className="text-[10px] leading-tight font-bold uppercase tracking-widest max-md:tracking-wide text-[var(--text-muted)] max-md:text-[var(--text-tertiary)] mb-1 max-md:mb-0">
                                        Up Next
                                    </span>
                                    <span className="text-sm leading-tight font-semibold text-[var(--text-primary)] truncate group-hover:text-[var(--color-primary)] transition-colors">
                                        {nextBlock ? nextBlock.title : "No upcoming events"}
                                    </span>
                                </div>
                                {nextBlock && nextBlock.start_time && (
                                    <div className="hidden md:flex px-4 py-1.5 rounded-full bg-[var(--glass-bg)] border border-[var(--glass-border)] text-[10px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest group-hover:bg-[var(--glass-bg-hover)] group-hover:text-[var(--text-primary)] transition-all flex-shrink-0">
                                        {format(new Date(`2000-01-01T${nextBlock.start_time}`), 'h:mm a')}
                                    </div>
                                )}
                                {!nextBlock && (
                                    <div className="hidden md:flex px-4 py-1.5 rounded-full bg-[var(--glass-bg)] border border-[var(--glass-border)] text-[10px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest group-hover:bg-[var(--glass-bg-hover)] group-hover:text-[var(--text-primary)] transition-all flex-shrink-0">
                                        View Calendar
                                    </div>
                                )}
                            </div>
                        </Link>
                    </div>
                </div>
            </motion.div>
        </div>
    );
}
