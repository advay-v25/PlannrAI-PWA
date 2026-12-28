'use client';

import { Calendar, ChevronLeft, SearchX } from 'lucide-react';
import { PageBackground } from '@/components/ui/PageBackground';
import { Blank } from '@/components/ui/skeleton';

/** A day of which nothing is known. */
export function NoTimeline({ displayDate, onLeave }: { displayDate: string; onLeave: () => void }) {
    return (
        <div className="flex-1 h-full flex flex-col relative overflow-hidden">
            <PageBackground variant="aurora" intensity="strong" />
            
            <header className="h-16 max-md:h-12 flex items-center px-6 max-md:px-3.5 border-b border-[var(--glass-border)] bg-[var(--glass-bg-active)] dark:bg-black/20 backdrop-blur-md z-10">
                <button
                    onClick={onLeave}
                    className="flex items-center gap-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] dark:hover:text-white transition-colors"
                >
                    <ChevronLeft className="w-5 h-5" />
                    <span className="font-medium text-sm">Back to Dashboard</span>
                </button>
            </header>

            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center z-10">
                <div className="w-24 h-24 max-md:w-14 max-md:h-14 mb-6 max-md:mb-3.5 rounded-full bg-[var(--glass-bg)] border border-[var(--glass-border)] flex items-center justify-center shadow-[0_0_30px_rgba(var(--color-primary-rgb),0.15)] relative">
                    <div className="absolute inset-0 bg-gradient-to-br from-[var(--color-primary)]/20 to-transparent rounded-full" />
                    <SearchX className="w-10 h-10 max-md:w-6 max-md:h-6 text-[var(--text-secondary)] relative z-10" />
                </div>
                
                <h1 className="text-2xl font-bold text-[var(--text-primary)] dark:text-white mb-2 tracking-tight">
                    No Timeline Found
                </h1>
                <p className="text-[var(--text-secondary)] max-w-sm mx-auto mb-8 max-md:mb-5 text-sm">
                    We couldn't find any historical data or schedule blocks for <span className="text-[var(--text-primary)] dark:text-white font-medium">{displayDate}</span>. The daily log may be empty or the date is out of bounds.
                </p>

                <button
                    onClick={onLeave}
                    className="px-6 py-3 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-[var(--text-primary)] dark:text-white font-bold rounded-xl transition-all shadow-[0_0_15px_var(--color-primary-glow)] flex items-center gap-2"
                >
                    <Calendar className="w-4 h-4" />
                    Return to Today
                </button>
            </div>
        </div>
    );
}

export const NoTimelineSkeleton = () => <Blank className="h-full flex flex-col"><NoTimeline displayDate="January 10th, 2026" onLeave={() => {}} /></Blank>;
