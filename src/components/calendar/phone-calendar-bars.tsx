'use client';

import { useEffect, useMemo, useState, type CSSProperties, type RefObject } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Download, Layout, Palette, RotateCcw, Zap } from 'lucide-react';
import { PhoneBarActions, ScreenEnd } from '@/components/navigation/phone-bar';
import { calendarThemeVars, type CalendarTheme } from '@/lib/calendar-themes';
import type { ChatMode } from '@/lib/chat-themes';
import { shortDate } from '@/lib/calendar/short-date';
import { chatEnd } from '@/lib/theme-end';
import { cn } from '@/lib/utils';
import { MiniCalendar } from './mini-calendar';

type View = 'day' | 'week';
const VIEWS: { view: View; name: string }[] = [{ view: 'day', name: 'Day' }, { view: 'week', name: 'Week' }];

/** The bar at the top of the app in the colours of the calendar. */
export function useBarLook(theme: CalendarTheme | null, mode: ChatMode) {
    return useMemo(() => (theme ? {
        className: 'calendar-look',
        style: { ...calendarThemeVars(theme, mode), background: 'var(--color-bg-primary)' } as CSSProperties,
    } : undefined), [theme, mode]);
}

/** The colour in which the calendar ends at the bottom of a phone. */
export const CalendarEnd = ({ theme, mode }: { theme: CalendarTheme | null; mode: ChatMode }) =>
    <ScreenEnd colour={theme ? chatEnd(theme, mode) : 'var(--color-bg-secondary)'} />;

/** What lies behind the hours. On a phone it runs into the colour at the end. */
export const calendarGround = (theme: CalendarTheme | null): CSSProperties =>
    ({ background: `var(--run-out-layer,) ${theme ? 'var(--cal-background)' : 'var(--cal-ground, none)'}` });

interface CalendarOnPhoneBarProps {
    theme: CalendarTheme | null;
    mode: ChatMode;
    view: View;
    onView: (view: View) => void;
    onOptimize: () => void;
    onPlanWeek: () => void;
}

/** What the calendar puts in the bar at the top of the app. */
export function CalendarOnPhoneBar({ theme, mode, view, onView, onOptimize, onPlanWeek }: CalendarOnPhoneBarProps) {
    const icon = 'w-9 h-9 rounded-[10px] flex items-center justify-center text-[var(--text-primary)] bg-[var(--glass-bg)] border border-[var(--glass-border)]';
    return (
        <PhoneBarActions look={useBarLook(theme, mode)}>
            <div role="group" aria-label="View" className="h-9 p-0.5 flex rounded-[10px] bg-[var(--glass-bg)] border border-[var(--glass-border)]">
                {VIEWS.map(({ view: v, name }) => (
                    <button
                        key={v}
                        onClick={() => onView(v)}
                        aria-pressed={view === v}
                        className={cn('px-2 rounded-lg text-[12px] font-bold', view === v
                            ? 'bg-orange-500 text-black themed:bg-[var(--cal-chosen)] themed:text-[var(--cal-chosen-text)] themed:ring-1 themed:ring-[var(--bubble-line)]'
                            : 'text-[var(--text-secondary)]')}
                    >
                        {name}
                    </button>
                ))}
            </div>
            <button onClick={onOptimize} aria-label="Optimize day" className={icon}><Zap className="w-4 h-4" aria-hidden="true" /></button>
            <button onClick={onPlanWeek} aria-label="Plan week" className={icon}><Layout className="w-4 h-4" aria-hidden="true" /></button>
        </PhoneBarActions>
    );
}

interface PhoneCalendarLineProps {
    date: Date;
    view: View;
    onStep: (direction: -1 | 1) => void;
    onToday: () => void;
    onPick: (date: Date) => void;
    onExport: () => void;
    /** Null when there is nothing to undo. */
    onUndo: (() => void) | null;
    themeButton: RefObject<HTMLButtonElement | null>;
    isThemesOpen: boolean;
    onThemes: () => void;
}

/** The line above the calendar on a phone. */
export function PhoneCalendarLine({ date, view, onStep, onToday, onPick, onExport, onUndo, themeButton, isThemesOpen, onThemes }: PhoneCalendarLineProps) {
    const [isMonthOpen, setIsMonthOpen] = useState(false);
    const close = () => setIsMonthOpen(false);

    // The view can be changed in the bar above it
    const [viewSeen, setViewSeen] = useState(view);
    if (view !== viewSeen) {
        setViewSeen(view);
        close();
    }
    useEffect(() => {
        if (!isMonthOpen) return;
        const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsMonthOpen(false); };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isMonthOpen]);

    const button = 'h-full min-w-[30px] px-1 shrink-0 flex items-center justify-center text-[var(--text-secondary)]';
    const unit = view === 'day' ? 'day' : 'week';
    return (
        <div className="relative z-30 shrink-0 h-[38px] px-1.5 flex items-center whitespace-nowrap text-[13px] font-semibold bg-[var(--color-bg-primary)] border-b border-[var(--glass-border)]">
            <button onClick={() => onStep(-1)} aria-label={`Previous ${unit}`} className={button}><ChevronLeft className="w-4 h-4" aria-hidden="true" /></button>
            <button onClick={() => setIsMonthOpen(!isMonthOpen)} aria-expanded={isMonthOpen} className="h-full tracking-tight text-[var(--text-primary)]">
                {shortDate(date, view)}
            </button>
            <button onClick={() => onStep(1)} aria-label={`Next ${unit}`} className={button}><ChevronRight className="w-4 h-4" aria-hidden="true" /></button>
            <button onClick={onToday} className={button}>Today</button>

            <div className="ml-auto h-full flex items-center">
                {onUndo && <button onClick={onUndo} aria-label="Undo last action" className={cn(button, 'text-orange-700 dark:text-orange-400 themed:text-[var(--text-primary)]')}><RotateCcw className="w-4 h-4" aria-hidden="true" /></button>}
                <button ref={themeButton} onClick={onThemes} aria-expanded={isThemesOpen} aria-label="Calendar theme" className={button}><Palette className="w-4 h-4" aria-hidden="true" /></button>
            </div>

            <AnimatePresence>
                {isMonthOpen && (
                    <>
                        <div className="fixed inset-0 z-40" onClick={close} />
                        <motion.div
                            initial={{ opacity: 0, y: -10, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -10, scale: 0.95 }}
                            transition={{ duration: 0.15, ease: 'easeOut' }}
                            className="absolute top-full left-2 mt-1.5 z-50 w-[296px] p-3 origin-top-left whitespace-normal rounded-2xl border border-[var(--glass-border)] themed:border-[var(--bubble-line)] bg-[var(--color-bg-primary)] shadow-2xl"
                        >
                            <MiniCalendar selectedDate={date} onSelectDate={d => { onPick(d); close(); }} />
                            <button onClick={() => { onExport(); close(); }} className="mt-2 w-full min-h-11 flex items-center justify-center gap-2 border-t border-[var(--glass-border)] pt-2 text-[13px] text-[var(--text-secondary)]">
                                <Download className="w-4 h-4" aria-hidden="true" />
                                Export to Apple/Google Calendar
                            </button>
                        </motion.div>
                    </>
                )}
            </AnimatePresence>
        </div>
    );
}
