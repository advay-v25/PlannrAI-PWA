'use client';

import { startTransition, useState, useEffect, useMemo, useCallback, useRef, Suspense, type CSSProperties } from 'react';
import { useNewDay } from '@/hooks/use-new-day';
import { useEscape } from '@/hooks/use-escape';
import { useCalendar } from '@/hooks/use-calendar';
import { useCalendarTheme } from '@/hooks/use-calendar-theme';
import { useChatTheme } from '@/hooks/use-chat-theme';
import { calendarOpensWith } from '@/lib/calendar/days';
import { asking, freshAhead, keepAhead } from '@/lib/ahead';
import { apiClient } from '@/lib/api-client';
import { wakingHours } from '@/lib/calendar/day-settings';
import { useSearchParams } from 'next/navigation';
import { cn } from '@/lib/utils';

import { CalendarView } from '@/components/calendar/calendar-view';
import { useAboveKeyboard } from '@/hooks/use-above-keyboard';
import { BlockInspector } from '@/components/calendar/block-inspector';
import { CalendarThemePanel } from '@/components/calendar/calendar-theme-panel';
import { useToast } from '@/components/ui/toast';
import { format, addDays, addWeeks, subWeeks, subDays } from 'date-fns';
import { AnimatePresence, motion } from 'framer-motion';

import { ConflictModal } from '@/components/calendar/conflict-modal';
import { PlanWeekModal } from '@/components/calendar/plan-week-modal';
import { DayOptimizerModal } from '@/components/calendar/day-optimizer-modal';
import { CalendarSkeleton } from '@/components/calendar/calendar-skeleton';
import { useLoad } from '@/components/ui/handoff';
import { endAfter } from '@/lib/calendar/end-after';


// ── Types ────────────────────────────────────────────────────────
type ViewMode = 'day' | 'week';

// ── Daily Goal Progress Ring ─────────────────────────────────────
function DailyGoalRing({ pct }: { pct: number }) {
    const radius = 40;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference - (pct / 100) * circumference;

    return (
        <div className="relative w-28 h-28 mx-auto">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
                <circle cx="50" cy="50" r={radius} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="8" />
                <circle cx="50" cy="50" r={radius} fill="none" stroke="url(#orangeGrad)" strokeWidth="8"
                    strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={offset}
                    className="transition-all duration-1000 ease-out" />
                <defs>
                    <linearGradient id="orangeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#f97316" />
                        <stop offset="100%" stopColor="#ea580c" />
                    </linearGradient>
                </defs>
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-black text-[var(--text-primary)]">{pct}%</span>
            </div>
        </div>
    );
}

// ── Task Category Summary ────────────────────────────────────────
function TaskCategories({ blocks }: { blocks: any[] }) {
    const categories = useMemo(() => {
        const map: Record<string, { count: number; color: string }> = {};
        const colorMap: Record<string, string> = {
            goal: 'bg-[#B9954C] dark:bg-[#D6BB80]', anchor: 'bg-[#6E7889] dark:bg-[#9AA4B5]', meal: 'bg-[#B97F6E] dark:bg-[#D6A797]',
            routine: 'bg-[#9782B5] dark:bg-[#BBA9D6]', buffer: 'bg-[#8F8C84] dark:bg-[#8B8B96]', flex: 'bg-[#7C6FC0] dark:bg-[#A99CE0]',
            sleep: 'bg-[#6E7889] dark:bg-[#9AA4B5]', wind_down: 'bg-[#6E7889] dark:bg-[#9AA4B5]',
            mind: 'bg-[#7C6FC0] dark:bg-[#A99CE0]', body: 'bg-[#5F9377] dark:bg-[#8FBFA3]', craft: 'bg-[#B9954C] dark:bg-[#D6BB80]',
        };
        blocks.forEach(b => {
            const type = b.block_type || 'other';
            if (!map[type]) map[type] = { count: 0, color: colorMap[type] || 'bg-white/30' };
            map[type].count++;
        });
        return Object.entries(map).sort((a, b) => b[1].count - a[1].count).slice(0, 5);
    }, [blocks]);

    if (categories.length === 0) return null;

    return (
        <div className="space-y-2">
            <h4 className="text-xs font-bold text-[var(--text-tertiary)] uppercase tracking-wider">Tasks</h4>
            {categories.map(([type, { count, color }]) => (
                <div key={type} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <div className={cn("w-2.5 h-2.5 rounded-sm", color)} />
                        <span className="text-xs text-[var(--text-secondary)] capitalize">{type.replace('_', ' ')}</span>
                    </div>
                    <span className="text-xs font-bold text-[var(--text-primary)] dark:text-white/80">{count}</span>
                </div>
            ))}
        </div>
    );
}

// ── Main Calendar Page ───────────────────────────────────────────
export default function CalendarPage() {
    return (
        <Suspense fallback={<CalendarSkeleton />}>
            <CalendarPageInner />
        </Suspense>
    );
}

function CalendarPageInner() {
    const searchParams = useSearchParams();
    const [opensWith] = useState(() => calendarOpensWith(searchParams));
    const {
        selectedDate, setSelectedDate,
        blocks, inbox, goals,
        isLoading, isWaiting, error, week,
        addBlock, autoPlace, moveBlock, updateBlock, deleteBlock,
        createCommitment, refresh,
        planWeek, optimizeDay, applyOption,
        isOptimizing, isPlanning, isApplying,
        lastUndoToken, undoLastCalendarAction,
        conflictError, dismissConflict
    } = useCalendar(opensWith.date);

    const { phase: loadPhase, restart } = useLoad(isWaiting, !!error && !isLoading, week);

    const { showToast } = useToast();
    const [viewMode, setViewMode] = useState<ViewMode>(opensWith.view);
    // In small pieces: a week is a lot to draw in one go on a phone
    const showView = useCallback((view: ViewMode) => startTransition(() => setViewMode(view)), []);
    const aboveKeyboard = useAboveKeyboard();
    /** The grid stays at this hour, also when it goes away for a moment to load. */
    const topHour = useRef<number | null>(null);
    const [toNow, setToNow] = useState(0);
    const [selectedBlock, setSelectedBlock] = useState<any>(null);
    useEscape(() => setSelectedBlock(null), !!selectedBlock);
    const [showAddModal, setShowAddModal] = useState(false);
    const [addModalDefaults, setAddModalDefaults] = useState<{ date?: string; hour?: number }>({});
    const [showPlanWeekModal, setShowPlanWeekModal] = useState(false);
    const [showOptimizerModal, setShowOptimizerModal] = useState(false);

    // One panel at a time: the theme, or the details of a block
    const { theme, mode, ready, choose } = useCalendarTheme();
    const { theme: coachTheme } = useChatTheme();
    const wantsThemes = searchParams.get('panel') === 'theme';
    const [showThemes, setShowThemes] = useState(wantsThemes);
    const themeButton = useRef<HTMLButtonElement>(null);
    const openBlock = (block: any) => {
        setShowThemes(false);
        setSelectedBlock(block);
    };
    const closeThemes = () => {
        setShowThemes(false);
        themeButton.current?.focus();
    };
    // The link in Settings opens the panel, and an old day opens on its date. A refresh should not, so the router
    // has to know too: with its own state passed on, it would keep the old address and put it back later.
    const wantsDay = searchParams.has('date');
    useEffect(() => {
        if (!wantsThemes && !wantsDay) return;
        const url = new URL(window.location.href);
        url.searchParams.delete('panel');
        url.searchParams.delete('date');
        window.history.replaceState({}, '', url);
    }, [wantsThemes, wantsDay]);

    const [autoPlanned, setAutoPlanned] = useState(false);

    // Saved "Weekend Work" preference (Settings → Structure) — Plan Week
    // must default to this instead of always scheduling weekends.
    const [allowWeekendPref, setAllowWeekendPref] = useState(true);
    // The user's real waking bounds, as the planner has them: where the grid opens, the shade of the night,
    // and where a fresh week's ghosts are. Not known until they are here.
    const [hours, setHours] = useState(() => {
        const settings = freshAhead('settings');
        return settings && wakingHours(settings);
    });
    useEffect(() => {
        const asked = asking('settings');
        apiClient.get<any>('/api/profile/me')
            .then(res => {
                const pref = res?.preferences?.allow_weekend_work;
                if (typeof pref === 'boolean') setAllowWeekendPref(pref);
                if (res?.preferences) keepAhead('settings', { profile: res.profile, preferences: res.preferences }, asked);
                setHours(wakingHours(res ?? {}));
            })
            .catch(() => setHours(now => now ?? wakingHours({})));
    }, []);

    // §4b: the chosen option already carries every new block's date, time,
    // title and pillar, so the apply phase can show the ACTUAL incoming
    // schedule settling into place rather than a generic shimmer.
    const [incomingBlocks, setIncomingBlocks] = useState<any[] | undefined>(undefined);

    // §4c: a hard ceiling. A skeleton that keeps shimmering after a failed
    // request is worse than no skeleton at all.
    const SKELETON_TIMEOUT_MS = 90_000;
    const [skeletonExpired, setSkeletonExpired] = useState(false);
    useEffect(() => {
        if (!isPlanning && !isApplying) { setSkeletonExpired(false); return; }
        const t = setTimeout(() => setSkeletonExpired(true), SKELETON_TIMEOUT_MS);
        return () => clearTimeout(t);
    }, [isPlanning, isApplying]);

    const todayStr = format(new Date(), 'yyyy-MM-dd');
    // Opened again on another day, it goes along when it was showing the day that is over
    useNewDay(before => { if (format(selectedDate, 'yyyy-MM-dd') === before) setSelectedDate(new Date()); });

    // ── Auto-plan after onboarding ───────────────────────────────
    useEffect(() => {
        const setupComplete = searchParams.get('setup');
        if (setupComplete === 'complete' && !autoPlanned) {
            setAutoPlanned(true);
            showToast('✅ Your week plan is ready!', 'success');
            // Clean up URL param
            const url = new URL(window.location.href);
            url.searchParams.delete('setup');
            window.history.replaceState({}, '', url);
            // Switch to week view to show the full plan
            setViewMode('week');
            refresh();
        }
        
        const action = searchParams.get('action');
        if (action === 'optimize_day') {
            setShowOptimizerModal(true);
            // optionally clean up URL
            const url = new URL(window.location.href);
            url.searchParams.delete('action');
            window.history.replaceState({}, '', url);
        }
    }, [searchParams, autoPlanned]); // eslint-disable-line react-hooks/exhaustive-deps

    // Keep selectedBlock in sync with latest block data after refreshes
    useEffect(() => {
        if (!selectedBlock) return;
        const updated = blocks.find(b => b.id === selectedBlock.id);
        if (updated) setSelectedBlock(updated);
    }, [blocks]); // eslint-disable-line react-hooks/exhaustive-deps

    const todayBlocks = useMemo(() => blocks.filter(b => b.date === todayStr), [blocks, todayStr]);
    const hasScheduleToday = todayBlocks.length > 0;

    // "Plan Today with AI" (empty-day CTA) now opens the same DayOptimizerModal
    // used by the "Optimize" button — see the empty-state button below. This
    // gives every AI-generated day plan the same real preview/confirm step
    // instead of silently deleting and auto-applying (generate-today itself
    // no longer performs any writes; apply-schedule does, only after the user
    // explicitly confirms in the modal).

    // ── Handlers ─────────────────────────────────────────────────
    const handleBlockMove = async (id: string, date: string, start: string, end: string) => {
        await moveBlock(id, start, end, date);
    };

    const handleBlockAction = async (action: string, payload?: any) => {
        if (!selectedBlock) return;
        try {
            switch (action) {
                case 'done':
                    await apiClient.schedule.updateBlockStatus({
                        block_id: selectedBlock.id,
                        status: 'done'
                    });
                    showToast("✅ Block completed", 'success');
                    break;
                case 'skip':
                    await apiClient.schedule.updateBlockStatus({
                        block_id: selectedBlock.id,
                        status: 'missed'
                    });
                    showToast("Marked incomplete", 'info');
                    break;
                case 'delete':
                    setSelectedBlock(null);
                    await deleteBlock(selectedBlock.id);
                    return;
                case 'update':
                    if (payload) await updateBlock(selectedBlock.id, payload);
                    break;
            }
            await refresh();
        } catch (e: any) {
            showToast(e?.message || "Action failed", 'error');
        }
    };

    const handleCellClick = (date: string, hour: number) => {
        setAddModalDefaults({ date, hour });
        setShowAddModal(true);
    };

    const handleAddBlock = async (data: { title: string; date: string; start_time: string; end_time: string; isAnchor?: boolean; isLocked?: boolean }) => {
        // Refused, it stays open with what was typed
        const isAdded = data.isAnchor
            ? await createCommitment(data)
            : await addBlock({ title: data.title, context: data.title, date: data.date, start_time: data.start_time, end_time: data.end_time, is_locked: data.isLocked });
        if (isAdded) setShowAddModal(false);
    };

    // Navigation
    const navigateDate = (dir: -1 | 1) => {
        if (viewMode === 'week') {
            setSelectedDate(dir === -1 ? subWeeks(selectedDate, 1) : addWeeks(selectedDate, 1));
        } else {
            setSelectedDate(dir === -1 ? subDays(selectedDate, 1) : addDays(selectedDate, 1));
        }
    };

    const goToToday = () => {
        setSelectedDate(new Date());
        setToNow(n => n + 1);
    };
    const toggleThemes = () => {
        setSelectedBlock(null);
        setShowThemes(!showThemes);
    };
    const openAdd = () => {
        setAddModalDefaults({});
        setShowAddModal(true);
    };
    const exportCalendar = () => {
        window.open(`/api/calendar/export-ics?date=${format(selectedDate, 'yyyy-MM-dd')}`, '_blank');
    };

    // ── Loading ──────────────────────────────────────────────────
    // Only until it is known whose theme to show. After that the bars and the grid are
    // there at once, and only the blocks and their numbers wait.
    if (!ready) return <CalendarSkeleton />;

    // Prompt 53: the grid renders its own in-place skeleton instead of being
    // covered by an overlay, so this is just which phase to draw.
    const planningPhase: 'generating' | 'applying' | null =
        skeletonExpired ? null : isApplying ? 'applying' : isPlanning ? 'generating' : null;

    return (
        <CalendarView
            theme={theme}
            mode={mode}
            loadPhase={loadPhase}
            date={selectedDate}
            blocks={blocks}
            view={viewMode}
            {...hours}
            planningPhase={planningPhase}
            incomingBlocks={incomingBlocks}
            topHour={topHour}
            toNow={toNow}
            themeButton={themeButton}
            isThemesOpen={showThemes}
            onView={showView}
            onStep={navigateDate}
            onToday={goToToday}
            onPick={setSelectedDate}
            onOptimize={() => setShowOptimizerModal(true)}
            onPlanWeek={() => setShowPlanWeekModal(true)}
            onExport={exportCalendar}
            onUndo={lastUndoToken ? undoLastCalendarAction : null}
            onThemes={toggleThemes}
            onAdd={openAdd}
            onRetry={() => { restart(); void refresh(); }}
            onBlockMove={handleBlockMove}
            onBlockSelect={openBlock}
            onCellClick={handleCellClick}
            dialogs={<>
            {/* ── Modals ────────────────────────────────────────── */}
            <AnimatePresence>
                {showAddModal && (
                    <AddBlockModal
                        defaults={addModalDefaults}
                        goals={goals}
                        onSubmit={handleAddBlock}
                        onClose={() => setShowAddModal(false)}
                    />
                )}
            </AnimatePresence>

            <AnimatePresence>
                {showPlanWeekModal && (
                    <PlanWeekModal
                        onClose={() => setShowPlanWeekModal(false)}
                        onApply={async (opt: any) => {
                            // §4b: ghost the NEW blocks from the option's own
                            // create_event payloads, then take the modal down —
                            // the grid is now the thing to look at.
                            setIncomingBlocks(
                                (opt?.patch?.ops || [])
                                    .filter((o: any) => o.op === 'create_event' || o.op === 'create')
                                    .map((o: any) => o.payload || o.event || {})
                            );
                            setShowPlanWeekModal(false);
                            try {
                                await applyOption(opt);
                            } catch {
                                /* toast surfaces the reason; skeleton clears below */
                            } finally {
                                setIncomingBlocks(undefined);
                            }
                        }}
                        isApplying={isApplying}
                        planWeek={planWeek}
                        context={null}
                        defaultAllowWeekend={allowWeekendPref}
                    />
                )}
            </AnimatePresence>

            <AnimatePresence>
                {showOptimizerModal && (
                    <DayOptimizerModal
                        date={selectedDate}
                        onClose={() => setShowOptimizerModal(false)}
                        onApply={(opt) => { applyOption(opt); setShowOptimizerModal(false); }}
                        optimizeDay={optimizeDay}
                    />
                )}
            </AnimatePresence>

            <ConflictModal
                error={conflictError}
                onClose={dismissConflict}
                onConfirmOption={async (opt) => {
                    dismissConflict();
                    try {
                        if (conflictError?.pendingAction) {
                            const { type, payload } = conflictError.pendingAction;
                            if (type === 'create') {
                                await apiClient.schedule.createBlock({ ...payload, resolution_strategy: opt.id });
                            } else if (type === 'move') {
                                await apiClient.schedule.moveBlock(payload.id, payload.newDate, payload.newStart, payload.newEnd, opt.id);
                            }
                            await refresh();
                            showToast("Conflict resolved", "success");
                        }
                    } catch {
                        showToast("Failed to resolve conflict", "error");
                    }
                }}
            />
            </>}
        >
                {/* ── Right Sidebar (Inspector Only) ─────────────── */}
                <AnimatePresence>
                    {selectedBlock && (
                        <>
                            {/* Desktop Inspector */}
                            <motion.aside
                                initial={{ width: 0, opacity: 0 }}
                                animate={{ width: 320, opacity: 1 }}
                                exit={{ width: 0, opacity: 0 }}
                                className="hidden lg:flex flex-col shrink-0 border-l border-[var(--glass-border)] bg-[var(--glass-bg)] themed:bg-[var(--color-bg-primary)] overflow-y-auto no-scrollbar"
                            >
                                <div className="w-[320px] h-full">
                                    <BlockInspector
                                        key={selectedBlock.id}
                                        block={selectedBlock}
                                        onClose={() => setSelectedBlock(null)}
                                        onAction={handleBlockAction}
                                    />
                                </div>
                            </motion.aside>

                            {/* Mobile Inspector Bottom Sheet */}
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="fixed inset-0 z-40 bg-[var(--glass-bg)] themed:bg-black/50 backdrop-blur-sm lg:hidden"
                                onClick={() => setSelectedBlock(null)}
                            />
                            <motion.div
                                initial={{ y: "100%" }}
                                animate={{ y: 0 }}
                                exit={{ y: "100%" }}
                                transition={{ type: "spring", damping: 25, stiffness: 200 }}
                                className="fixed inset-x-0 bottom-0 z-50 max-h-[80dvh] overflow-y-auto rounded-t-2xl lg:hidden bg-[var(--color-bg-primary)] border-t border-[var(--glass-border)] max-md:pb-[env(safe-area-inset-bottom)]"
                                style={aboveKeyboard && { bottom: aboveKeyboard.bottom, paddingBottom: 0, maxHeight: `calc(100% - ${aboveKeyboard.top + aboveKeyboard.bottom}px)` }}
                            >
                                <BlockInspector
                                    key={selectedBlock.id}
                                    block={selectedBlock}
                                    onClose={() => setSelectedBlock(null)}
                                    onAction={handleBlockAction}
                                />
                            </motion.div>
                        </>
                    )}
                </AnimatePresence>

                {showThemes && (
                    // Without a theme it lies on the normal page
                    <div className="contents" style={theme ? undefined : { '--chat-surface': 'var(--color-bg-primary)' } as CSSProperties}>
                        <CalendarThemePanel
                            theme={theme}
                            coach={coachTheme}
                            mode={mode}
                            covered={showAddModal || showPlanWeekModal || showOptimizerModal || !!conflictError}
                            onChoose={choose}
                            onClose={closeThemes}
                        />
                    </div>
                )}
        </CalendarView>
    );
}

// ── Add Block Modal (Orange Theme) ───────────────────────────────
function AddBlockModal({ defaults, goals, onSubmit, onClose }: {
    defaults: { date?: string; hour?: number };
    goals: any[];
    onSubmit: (data: { title: string; date: string; start_time: string; end_time: string; isAnchor: boolean; isLocked: boolean }) => Promise<void>;
    onClose: () => void;
}) {
    useEscape(onClose);
    const [title, setTitle] = useState('');
    const [date, setDate] = useState(defaults.date || format(new Date(), 'yyyy-MM-dd'));
    const { hour = 9 } = defaults;
    const clock = (h: number) => `${String(h).padStart(2, '0')}:00`;
    const [startTime, setStartTime] = useState(clock(hour));
    // A block ends on the day it starts
    const [endTime, setEndTime] = useState(hour < 23 ? clock(hour + 1) : '23:59');
    const aboveKeyboard = useAboveKeyboard();
    const [isAnchor, setIsAnchor] = useState(false);
    const [isLocked, setIsLocked] = useState(true);

    const [isSaving, setIsSaving] = useState(false);
    const isBackwards = endTime <= startTime;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!title.trim() || isBackwards || isSaving) return;
        setIsSaving(true);
        await onSubmit({ title: title.trim(), date, start_time: startTime, end_time: endTime, isAnchor, isLocked });
        setIsSaving(false);
    };

    return (
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 max-md:p-3"
            style={aboveKeyboard}
            onClick={onClose}
        >
            <motion.form
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                onClick={e => e.stopPropagation()}
                onSubmit={handleSubmit}
                className="bg-[var(--color-bg-primary)] border border-[var(--glass-border)] rounded-2xl p-6 max-md:p-4 w-full max-w-md max-md:max-h-full max-md:overflow-y-auto short:max-h-full short:overflow-y-auto shadow-2xl space-y-4"
            >
                <div className="flex max-md:flex-wrap items-center justify-between gap-y-2">
                    <h2 className="text-[var(--text-primary)] font-bold text-lg">Add to Schedule</h2>
                    <div className="flex items-center gap-2">
                        <div className="flex items-center gap-2 bg-[var(--glass-bg)] px-3 py-1.5 rounded-lg">
                            <span className="text-xs font-bold text-[var(--text-secondary)]">Recur Weekly?</span>
                            <button type="button" role="switch" aria-checked={isAnchor} aria-label="Recur weekly" onClick={() => setIsAnchor(!isAnchor)}
                                className={cn("w-8 h-4 rounded-full transition-colors relative", isAnchor ? "bg-orange-500" : "bg-[var(--glass-bg)] dark:bg-white/20")}>
                                <div className={cn("w-3 h-3 bg-[var(--text-primary)] dark:bg-white rounded-full absolute top-0.5 transition-all",
                                    isAnchor ? "left-4" : "left-0.5")} />
                            </button>
                        </div>
                        {!isAnchor && (
                            <div className="flex items-center gap-2 bg-[var(--glass-bg)] px-3 py-1.5 rounded-lg">
                                <span className="text-xs font-bold text-[var(--text-secondary)]">Locked?</span>
                                <button type="button" role="switch" aria-checked={isLocked} aria-label="Locked" onClick={() => setIsLocked(!isLocked)}
                                    className={cn("w-8 h-4 rounded-full transition-colors relative", isLocked ? "bg-orange-500" : "bg-[var(--glass-bg)] dark:bg-white/20")}>
                                    <div className={cn("w-3 h-3 bg-[var(--text-primary)] dark:bg-white rounded-full absolute top-0.5 transition-all",
                                        isLocked ? "left-4" : "left-0.5")} />
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                <input
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    placeholder={isAnchor ? "Anchor title (e.g. Gym, Work)" : "Block title..."}
                    className="w-full bg-[var(--glass-bg)] border border-[var(--glass-border)] rounded-xl px-4 py-3 text-[var(--text-primary)] text-sm
                        placeholder:text-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                    autoFocus
                />

                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    <div className="min-w-0 max-md:col-span-2">
                        <label className="text-[10px] uppercase text-[var(--text-tertiary)] font-bold">Date</label>
                        <input type="date" value={date} onChange={e => setDate(e.target.value)}
                            className="w-full bg-[var(--glass-bg)] border border-[var(--glass-border)] rounded-lg px-3 py-2 text-[var(--text-primary)] text-sm" />
                    </div>
                    <div>
                        <label className="text-[10px] uppercase text-[var(--text-tertiary)] font-bold">Start</label>
                        <input type="time" value={startTime} onChange={e => { setEndTime(endAfter(startTime, endTime, e.target.value)); setStartTime(e.target.value); }}
                            className="w-full bg-[var(--glass-bg)] border border-[var(--glass-border)] rounded-lg px-3 py-2 text-[var(--text-primary)] text-sm" />
                    </div>
                    <div>
                        <label className="text-[10px] uppercase text-[var(--text-tertiary)] font-bold">End</label>
                        <input type="time" value={endTime} onChange={e => setEndTime(e.target.value)}
                            className="w-full bg-[var(--glass-bg)] border border-[var(--glass-border)] rounded-lg px-3 py-2 text-[var(--text-primary)] text-sm" />
                    </div>
                </div>

                {isBackwards && <p role="alert" className="text-xs text-[var(--text-secondary)]">The end has to be after the start.</p>}

                {goals.length > 0 && !title && (
                    <div className="space-y-1.5">
                        <span className="text-[10px] uppercase text-[var(--text-tertiary)] font-bold">Quick add from goals:</span>
                        <div className="flex flex-wrap gap-1.5">
                            {goals.slice(0, 5).map((g: any) => (
                                <button key={g.id} type="button" onClick={() => setTitle(g.title)}
                                    className="px-2.5 py-1 rounded-lg text-[11px] font-medium
                                        bg-[var(--glass-bg)] hover:bg-orange-500/20 text-[var(--text-secondary)] hover:text-orange-300 transition-colors">
                                    {g.title}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                <div className="flex gap-2 pt-2">
                    <button type="button" onClick={onClose}
                        className="flex-1 py-2.5 rounded-xl text-sm font-bold text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--glass-bg)] transition-all">
                        Cancel
                    </button>
                    <button type="submit" disabled={!title.trim() || isBackwards || isSaving}
                        className={cn("flex-1 py-2.5 rounded-xl text-sm font-bold text-black transition-all disabled:opacity-30 disabled:cursor-not-allowed",
                            isAnchor ? "bg-zinc-400 hover:bg-zinc-300" : "bg-orange-500 hover:bg-orange-400")}>
                        {isAnchor ? 'Create Anchor' : 'Add Block'}
                    </button>
                </div>
            </motion.form>
        </motion.div>
    );
}
