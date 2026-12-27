'use client';

import { useState } from 'react';
import { format, getDay, getDaysInMonth, isSameDay, startOfMonth } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/** The month that opens from the date. */
export function MiniCalendar({ selectedDate, onSelectDate }: { selectedDate: Date; onSelectDate: (d: Date) => void }) {
    const [viewMonth, setViewMonth] = useState(new Date(selectedDate));
    const monthStart = startOfMonth(viewMonth);
    const firstDayOffset = getDay(monthStart); // 0=Sun
    const daysInMonth = getDaysInMonth(viewMonth);
    const today = new Date();

    const cells: (Date | null)[] = [];
    for (let i = 0; i < firstDayOffset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(viewMonth.getFullYear(), viewMonth.getMonth(), d));

    return (
        <div className="select-none">
            <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-bold text-[var(--text-primary)]">{format(viewMonth, 'MMMM yyyy')}</span>
                <div className="flex gap-1">
                    <button onClick={() => setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1))}
                        aria-label="Previous month"
                        className="p-1 max-md:p-2.5 rounded hover:bg-[var(--glass-bg)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors">
                        <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1))}
                        aria-label="Next month"
                        className="p-1 max-md:p-2.5 rounded hover:bg-[var(--glass-bg)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors">
                        <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>
            <div className="grid grid-cols-7 gap-0.5 text-center">
                {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(d => (
                    <div key={d} className="text-[10px] font-bold text-[var(--text-tertiary)] py-1">{d}</div>
                ))}
                {cells.map((date, i) => {
                    if (!date) return <div key={`empty-${i}`} />;
                    const isToday = isSameDay(date, today);
                    const isSelected = isSameDay(date, selectedDate);
                    return (
                        <button
                            key={i}
                            onClick={() => onSelectDate(date)}
                            className={cn(
                                "w-7 h-7 max-md:w-9 max-md:h-9 rounded-full text-xs font-medium transition-all flex items-center justify-center mx-auto",
                                isSelected ? "bg-orange-500 text-black font-bold themed:bg-[var(--cal-chosen)] themed:text-[var(--cal-chosen-text)] themed:ring-1 themed:ring-[var(--bubble-line)]" :
                                isToday ? "bg-[var(--glass-bg)] text-[var(--text-primary)] font-bold ring-1 ring-orange-500/50 themed:ring-[var(--chat-ring)]" :
                                "text-[var(--text-secondary)] hover:bg-[var(--glass-bg)] hover:text-[var(--text-primary)]"
                            )}
                        >
                            {date.getDate()}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
