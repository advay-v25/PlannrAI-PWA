'use client';

import { useMemo, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import Link from 'next/link';
import { addDays, format, startOfWeek } from 'date-fns';
import { AnimatePresence, motion } from 'framer-motion';
import { Calendar, ChevronLeft, ChevronRight, Download, Layout, Palette, Plus, RotateCcw, Sparkles, Zap } from 'lucide-react';
import { CalendarStatsSkeleton } from '@/components/calendar/calendar-skeleton';
import { MiniCalendar } from '@/components/calendar/mini-calendar';
import { CalendarEnd, calendarGround, CalendarOnPhoneBar, PhoneCalendarLine } from '@/components/calendar/phone-calendar-bars';
import { WeekGrid } from '@/components/calendar/week-grid';
import { LoadProblem, skeletonLook } from '@/components/ui/handoff';
import { LiquidGlassButton } from '@/components/ui/liquid-glass-button';
import { PageBackground } from '@/components/ui/PageBackground';
import type { useCalendarTheme } from '@/hooks/use-calendar-theme';
import { useCoachName } from '@/hooks/use-coach-name';
import { useIsPhone } from '@/hooks/use-is-phone';
import { calendarThemeVars } from '@/lib/calendar-themes';
import type { LoadPhase } from '@/lib/loading';
import { cn } from '@/lib/utils';

export type CalendarViewMode = 'day' | 'week';

type Grid = Parameters<typeof WeekGrid>[0];

export interface CalendarViewProps extends Pick<Grid, 'blocks' | 'planningPhase' | 'incomingBlocks' | 'wakeTime' | 'windDownTime' | 'topHour' | 'toNow' | 'onBlockMove' | 'onBlockSelect' | 'onCellClick'>, Pick<ReturnType<typeof useCalendarTheme>, 'theme' | 'mode'> {
    loadPhase: LoadPhase;
    date: Date;
    view: CalendarViewMode;
    themeButton: RefObject<HTMLButtonElement | null>;
    isThemesOpen?: boolean;
    onView: (view: CalendarViewMode) => void;
    onStep: (direction: -1 | 1) => void;
    onToday: () => void;
    onPick: (date: Date) => void;
    onOptimize: () => void;
    onPlanWeek: () => void;
    onExport: () => void;
    /** Null when there is nothing to undo. */
    onUndo: (() => void) | null;
    onThemes: () => void;
    onAdd: () => void;
    onRetry: () => void;
    /** Next to the grid: the details of a block, or the themes. */
    children?: ReactNode;
    dialogs?: ReactNode;
}

// ── Weekly Progress Sidebar ──────────────────────────────────────
function WeeklyProgressBar({ blocks, weekStart, loadPhase }: { blocks: any[]; weekStart: Date; loadPhase: LoadPhase }) {
    const weekStats = useMemo(() => {
        const weekEnd = addDays(weekStart, 6);
        const ws = format(weekStart, 'yyyy-MM-dd');
        const we = format(weekEnd, 'yyyy-MM-dd');
        const wb = blocks.filter(b =>
            b.date >= ws && b.date <= we &&
            b.block_type !== 'sleep' && b.block_type !== 'meal'
        );
        if (wb.length === 0) return { pct: 0, done: 0, total: 0 };
        const done = wb.filter(b => b.status === 'done').length;
        return { pct: Math.round((done / wb.length) * 100), done, total: wb.length };
    }, [blocks, weekStart]);

    return (
        <motion.div
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            className="hidden lg:flex flex-col items-center gap-3 w-11 shrink-0 border-r border-[var(--glass-border)] themed:bg-[var(--color-bg-primary)] py-8"
        >
            <span
                className="text-[9px] font-bold text-[var(--text-tertiary)] uppercase tracking-widest"
                style={{ writingMode: 'vertical-rl', textOrientation: 'mixed', transform: 'rotate(180deg)' }}
            >
                Week
            </span>
            <div className="flex-1 w-1.5 bg-[var(--glass-bg)] rounded-full overflow-hidden relative min-h-[100px]">
                <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: `${weekStats.pct}%` }}
                    transition={{ duration: 1.2, ease: 'easeOut', delay: 0.3 }}
                    className="absolute bottom-0 left-0 right-0 rounded-full"
                    style={{ background: 'linear-gradient(to top, hsla(158, 76%, 50%, 1), hsla(158, 76%, 50%, 0.35))' }}
                />
            </div>
            <div className={cn("flex flex-col items-center gap-0.5", (loadPhase === 'quiet' || loadPhase === 'shown') && skeletonLook(loadPhase, true))}>
                <span className="text-xs font-bold text-[var(--text-secondary)]">{weekStats.pct}%</span>
                <span className="text-[8px] text-[var(--text-tertiary)] font-medium">{weekStats.done}/{weekStats.total}</span>
            </div>
        </motion.div>
    );
}

/** How the calendar looks, given its blocks. It loads and changes nothing itself: its page does, and the preview in the menu has no page. */
export function CalendarView({
    theme, mode, loadPhase, date, blocks, view, wakeTime, windDownTime, planningPhase, incomingBlocks, topHour, toNow, themeButton, isThemesOpen = false,
    onView, onStep, onToday, onPick, onOptimize, onPlanWeek, onExport, onUndo, onThemes, onAdd, onRetry, onBlockMove, onBlockSelect, onCellClick, children, dialogs,
}: CalendarViewProps) {
    const isPhone = useIsPhone();
    const coachName = useCoachName();
    const isShimmering = loadPhase === 'quiet' || loadPhase === 'shown';
    const [showMiniCalendar, setShowMiniCalendar] = useState(false);
    /** Until it has gone: the bar it opens from lies over the grid, or it would be behind the blocks. */
    const [isMonthOnTop, setIsMonthOnTop] = useState(false);

    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const viewDateStr = format(date, 'yyyy-MM-dd');
    const weekStart = startOfWeek(date, { weekStartsOn: 1 });

    // ── Day Stats ────────────────────────────────────────────────
    const viewDayBlocks = useMemo(() =>
        blocks.filter(b => b.date === viewDateStr), [blocks, viewDateStr]
    );
    const dayStats = useMemo(() => {
        const total = viewDayBlocks.length;
        const done = viewDayBlocks.filter(b => b.status === 'done').length;
        const hoursMins = viewDayBlocks.reduce((sum, b) => {
            const [sh, sm] = (b.start_time || '00:00').split(':').map(Number);
            const [eh, em] = (b.end_time || '00:00').split(':').map(Number);
            return sum + ((eh * 60 + em) - (sh * 60 + sm));
        }, 0);
        const hours = Math.round(hoursMins / 60 * 10) / 10;
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
        return { total, done, hours, pct };
    }, [viewDayBlocks]);

    // ── Date title ───────────────────────────────────────────────
    const dateTitle = view === 'week'
        ? `${format(weekStart, 'MMM d')} – ${format(addDays(weekStart, 6), 'MMM d, yyyy')}`
        : format(date, 'MMMM d, yyyy');
    return (
        <div className="h-full w-full bg-transparent text-[var(--text-primary)] overflow-hidden flex flex-col relative max-md:[--screen-edge:env(safe-area-inset-bottom)]">
            <CalendarEnd theme={theme} mode={mode} />
            {!theme && (
                <>
                    {/* Dark-only overlay (removed for light mode to show ambient glows) */}
                    <div className="absolute inset-0 hidden dark:block bg-gradient-to-b from-black/60 via-black/80 to-[#050508] pointer-events-none -z-10" />
                    <PageBackground color="teal" variant="horizon" intensity="medium" />
                </>
            )}

            {/* The theme is for the calendar and what opens in it. The dialogs further down keep their normal look. */}
            <div className={cn("calendar-page contents", theme && "calendar-look")} style={calendarThemeVars(theme, mode) as CSSProperties}>

            {/* ── Top Header ────────────────────────────────────── */}
            {isPhone ? (
                <>
                    <CalendarOnPhoneBar
                        theme={theme}
                        mode={mode}
                        view={view}
                        onView={onView}
                        onOptimize={onOptimize}
                        onPlanWeek={onPlanWeek}
                    />
                    <PhoneCalendarLine
                        date={date}
                        view={view}
                        onStep={onStep}
                        onToday={onToday}
                        onPick={onPick}
                        onExport={onExport}
                        onUndo={onUndo}
                        themeButton={themeButton}
                        isThemesOpen={isThemesOpen}
                        onThemes={onThemes}
                    />
                </>
            ) : (
            <div className={cn("shrink-0 px-6 py-3 border-b border-[var(--glass-border)] bg-[var(--glass-bg)] themed:bg-[var(--color-bg-primary)] backdrop-blur-xl", isMonthOnTop && "relative z-[41]")}>
                <div className="flex flex-wrap items-center justify-between gap-y-2">
                    {/* Left: Nav + Date */}
                    <div className="flex items-center gap-3">
                        <div className="flex items-center gap-0.5">
                            <button aria-label="Previous" onClick={() => onStep(-1)}
                                className="p-1.5 rounded-lg hover:bg-[var(--glass-bg)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors">
                                <ChevronLeft className="w-4 h-4" />
                            </button>
                            <button onClick={onToday}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--glass-bg)] dark:hover:bg-white/8 transition-colors uppercase tracking-wider">
                                Today
                            </button>
                            <button aria-label="Next" onClick={() => onStep(1)}
                                className="p-1.5 rounded-lg hover:bg-[var(--glass-bg)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors">
                                <ChevronRight className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="relative">
                            <button 
                                onClick={() => { setShowMiniCalendar(!showMiniCalendar); setIsMonthOnTop(true); }} 
                                className="text-sm font-semibold text-[var(--text-secondary)] tracking-tight hover:text-[var(--text-primary)] transition-colors cursor-pointer select-none"
                            >
                                {dateTitle}
                            </button>
                            <AnimatePresence onExitComplete={() => setIsMonthOnTop(false)}>
                                {showMiniCalendar && (
                                    <>
                                        {/* The bar is frosted, so "fixed" goes by the bar and not by the screen */}
                                        <div className="fixed top-0 left-0 w-screen h-dvh z-40" onClick={() => setShowMiniCalendar(false)} />
                                        <motion.div 
                                            initial={{ opacity: 0, y: -10, scale: 0.95 }}
                                            animate={{ opacity: 1, y: 0, scale: 1 }}
                                            exit={{ opacity: 0, y: -10, scale: 0.95 }}
                                            transition={{ duration: 0.15, ease: "easeOut" }}
                                            className="absolute top-full left-0 mt-2 z-50 origin-top-left w-64 p-3 rounded-2xl border border-[var(--glass-border)] themed:border-[var(--bubble-line)] bg-[var(--color-bg-primary)] shadow-2xl"
                                        >
                                            <MiniCalendar 
                                                selectedDate={date} 
                                                onSelectDate={(d) => { onPick(d); setShowMiniCalendar(false); }} 
                                            />
                                        </motion.div>
                                    </>
                                )}
                            </AnimatePresence>
                        </div>
                    </div>

                    {/* Right: Compact Actions */}
                    <div className="flex items-center gap-1.5">
                        {/* View Toggle */}
                        <div className="flex bg-[var(--glass-bg)] rounded-lg p-0.5 mr-1">
                            <button onClick={() => onView('day')}
                                className={cn("px-2.5 py-1 rounded-md text-[11px] font-bold transition-all",
                                    view === 'day' ? "bg-orange-500 text-black themed:bg-[var(--cal-chosen)] themed:text-[var(--cal-chosen-text)] themed:ring-1 themed:ring-[var(--bubble-line)]" : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]")}>
                                Day
                            </button>
                            <button onClick={() => onView('week')}
                                className={cn("px-2.5 py-1 rounded-md text-[11px] font-bold transition-all",
                                    view === 'week' ? "bg-orange-500 text-black themed:bg-[var(--cal-chosen)] themed:text-[var(--cal-chosen-text)] themed:ring-1 themed:ring-[var(--bubble-line)]" : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]")}>
                                Week
                            </button>
                        </div>

                        {/* Undo */}
                        <AnimatePresence>
                            {onUndo && (
                                <motion.button
                                    initial={{ scale: 0, opacity: 0 }}
                                    animate={{ scale: 1, opacity: 1 }}
                                    exit={{ scale: 0, opacity: 0 }}
                                    onClick={onUndo}
                                    title="Undo last action"
                                    className="p-2 rounded-lg text-orange-400/80 bg-orange-500/10 border border-orange-500/15 themed:text-[var(--text-primary)] themed:bg-[var(--glass-bg)] themed:border-[var(--bubble-line)]
                                    hover:bg-orange-500/20 transition-all">
                                    <RotateCcw className="w-3.5 h-3.5" />
                                </motion.button>
                            )}
                        </AnimatePresence>

                        {/* AI: Optimize Day */}
                        <LiquidGlassButton
                            onClick={onOptimize}
                            title="Optimize today's schedule with AI"
                            variant="primary"
                            size="sm"
                            className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 overflow-hidden group"
                        >
                            <Zap className="w-3.5 h-3.5 group-hover:text-amber-300 transition-colors" />
                            <span className="text-xs font-bold">Optimize</span>
                        </LiquidGlassButton>

                        {/* AI: Plan Week */}
                        <LiquidGlassButton
                            onClick={onPlanWeek}
                            title="Plan your entire week with AI"
                            variant="primary"
                            size="sm"
                            className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 overflow-hidden group"
                        >
                            <Layout className="w-3.5 h-3.5 group-hover:text-blue-300 transition-colors" />
                            <span className="text-xs font-bold">Plan Week</span>
                        </LiquidGlassButton>

                        {/* Export ICS */}
                        <button
                            onClick={onExport}
                            title="Export to Apple/Google Calendar"
                            className="p-2 rounded-lg text-[var(--text-tertiary)]
                            hover:bg-[var(--glass-bg)] hover:text-orange-400 themed:hover:text-[var(--text-primary)] transition-all">
                            <Download className="w-4 h-4" />
                        </button>

                        <button
                            ref={themeButton}
                            onClick={onThemes}
                            aria-expanded={isThemesOpen}
                            aria-label="Calendar theme"
                            title="Calendar theme"
                            className="p-2 rounded-lg text-[var(--text-tertiary)]
                            hover:bg-[var(--glass-bg)] hover:text-[var(--text-primary)] transition-all">
                            <Palette className="w-4 h-4" aria-hidden="true" />
                        </button>

                        <div className="w-px h-5 bg-[var(--glass-bg)] mx-1" />



                        {/* Add Task — minimal CTA */}
                        <button onClick={onAdd}
                            title="Add a new block"
                            className="p-2 rounded-lg bg-orange-500 text-black hover:bg-orange-400 transition-all shadow-lg shadow-orange-500/15 themed:shadow-none themed:ring-1 themed:ring-[var(--bubble-line)]">
                            <Plus className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                {/* Minimal Stats Strip */}
                {isShimmering && <CalendarStatsSkeleton phase={loadPhase} />}
                {!isShimmering && viewDayBlocks.length > 0 && (
                    <div className="flex items-center gap-3 mt-2 pt-2 border-t border-[var(--glass-border)] dark:border-white/[0.03]">
                        <span className="text-[10px] text-[var(--text-tertiary)] font-medium">
                            {dayStats.total} blocks · {dayStats.hours}h
                        </span>
                        <div className="flex-1 h-0.5 bg-[var(--glass-bg)] rounded-full overflow-hidden max-w-[160px]">
                            <motion.div
                                initial={{ x: '-100%' }}
                                animate={{ x: `${dayStats.pct - 100}%` }}
                                transition={{ duration: 0.8, ease: 'easeOut' }}
                                className={cn("h-full rounded-full transition-colors duration-700",
                                    dayStats.pct >= 70 ? 'bg-emerald-500/70' : dayStats.pct >= 30 ? 'bg-orange-500/70' : 'bg-[var(--glass-bg)]'
                                )}
                            />
                        </div>
                        <span className={cn("text-[10px] font-bold themed:text-[var(--text-secondary)]",
                            dayStats.pct >= 70 ? 'text-emerald-800 dark:text-emerald-400/70' : dayStats.pct >= 30 ? 'text-orange-800 dark:text-orange-400/70' : 'text-[var(--text-tertiary)]'
                        )}>{dayStats.pct}%</span>
                    </div>
                )}
            </div>
            )}

            {/* ── Main Content ──────────────────────────────────── */}
            <div className="flex flex-col lg:flex-row flex-1 overflow-hidden">

                {/* Weekly progress bar — left of grid */}
                <WeeklyProgressBar blocks={blocks} weekStart={weekStart} loadPhase={loadPhase} />

                {/* Grid Area */}
                <main className="flex-1 overflow-hidden relative"
                    // It is this that is as tall as what can be seen. The grid scrolls over it.
                    style={calendarGround(theme)}>
                    {/* Empty State for Day view (any empty day) */}
                    {view === 'day' && viewDayBlocks.length === 0 && loadPhase === 'done' && (
                        <motion.div
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="absolute inset-0 max-md:left-9 max-md:p-3 z-10 flex items-center justify-center pointer-events-none"
                        >
                            {isPhone ? (
                                <div className="pointer-events-auto max-w-full py-1.5 pl-4 pr-1.5 flex items-center gap-3 rounded-full text-[14px] text-[var(--text-primary)] bg-[var(--color-bg-primary)] border border-[var(--glass-border)] themed:border-[var(--bubble-line)] shadow-lg">
                                    <span className="truncate">Nothing planned {viewDateStr === todayStr ? 'today' : 'this day'}</span>
                                    <Link href="/app/coach" className="shrink-0 max-w-[45vw] h-11 px-4 flex items-center rounded-full font-semibold bg-orange-500 text-black themed:bg-[var(--cal-chosen)] themed:text-[var(--cal-chosen-text)] themed:ring-1 themed:ring-[var(--bubble-line)]">
                                        <span className="truncate">Ask {coachName}</span>
                                    </Link>
                                </div>
                            ) : (
                            <div className="pointer-events-auto text-center p-8 max-md:p-5 rounded-2xl bg-[var(--glass-bg)] themed:bg-[var(--color-bg-primary)] border border-[var(--glass-border)]
                                backdrop-blur-xl max-w-sm shadow-2xl">
                                <div className="w-14 h-14 rounded-2xl bg-orange-500/10 flex items-center justify-center mx-auto mb-4">
                                    <Calendar className="w-7 h-7 text-orange-400" />
                                </div>
                                <h3 className="text-[var(--text-primary)] font-bold text-lg mb-2">No schedule for {viewDateStr === todayStr ? 'today' : 'this day'}</h3>
                                <p className="text-[var(--text-tertiary)] text-sm mb-5">
                                    Let AI plan your entire day based on your goals, energy, and commitments.
                                </p>
                                <LiquidGlassButton
                                    onClick={onOptimize}
                                    variant="primary"
                                    size="md"
                                    className="mx-auto"
                                >
                                    <Sparkles className="w-4 h-4" /> Plan {viewDateStr === todayStr ? 'Today' : 'This Day'} with AI
                                </LiquidGlassButton>
                            </div>
                            )}
                        </motion.div>
                    )}

                    <span role="status" className="sr-only">{loadPhase === 'shown' ? 'Loading your calendar' : ''}</span>
                    {(loadPhase === 'late' || loadPhase === 'failed') && (
                        <div className="absolute inset-0 z-10 flex items-center justify-center p-3 pointer-events-none">
                            <LoadProblem
                                text={loadPhase === 'late' ? 'Loading your calendar takes longer than usual.' : "Couldn't load your calendar."}
                                onRetry={onRetry}
                                className="pointer-events-auto"
                            />
                        </div>
                    )}

                    <WeekGrid
                        loadPhase={loadPhase}
                        date={date}
                        blocks={blocks}
                        onBlockMove={onBlockMove}
                        onBlockSelect={onBlockSelect}
                        onCellClick={onCellClick}
                        viewMode={view}
                        planningPhase={planningPhase}
                        incomingBlocks={incomingBlocks}
                        wakeTime={wakeTime}
                        windDownTime={windDownTime}
                        topHour={topHour}
                        toNow={toNow}
                    />
                </main>

                {children}
            </div>
            </div>

            {dialogs}
        </div>
    );
}
