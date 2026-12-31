'use client';

import { HomeOutline } from '@/components/home/home-outline';
import { Handoff, useLoad } from '@/components/ui/handoff';
import { arrived, isUnderWay, landFrom, showProblem, useJourney } from '@/lib/logo-journey';
import { BusyLabel } from '@/components/ui/busy-label';
import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { HomeLayout } from '@/components/home/home-layout';
import { CommandCenter } from '@/components/home/command-center';
import { DashboardCards } from '@/components/home/dashboard-cards';
import { LinearTimeline } from '@/components/home/linear-timeline';
import { ProgressBars } from '@/components/home/progress-bars';
import { PillarBalance } from '@/components/home/pillar-balance';
import { EnergyCheckin } from '@/components/home/energy-checkin';
import { useNewDay } from '@/hooks/use-new-day';
import { isWeekend } from '@/lib/next-week';
import { useScheduleSync } from '@/hooks/use-schedule-sync';
import { apiClient } from '@/lib/api-client';
import { format } from 'date-fns';
import { Settings, Zap, Shield, RefreshCw, X } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { PageBackground } from '@/components/ui/PageBackground';
import { useUserStore } from '@/stores';
import { NotificationScheduler } from '@/components/home/notification-scheduler';
import { DaySweep } from '@/components/home/day-sweep';
import { keepBriefing, keptBriefing } from '@/lib/kept-briefing';

/** Home as it was last seen, for going back to it. Gone with a full page load, like everything else of an account. */
interface LastSeen { day: string; data: any; stateData: any; briefing?: string; briefingTone?: string; priorities: string[]; proactiveSuggestion: any }
let lastSeen: LastSeen | null = null;
const lastOfToday = () => (lastSeen?.day === format(new Date(), 'yyyy-MM-dd') ? lastSeen : null);

const landing = () => [...document.querySelectorAll('[data-land]')] as HTMLElement[];

export default function HomePage() {
    const router = useRouter();
    const { profile } = useUserStore();
    // The app was opened, or someone came in through the logo: Home comes out of it
    const [isFromLogo] = useState(isUnderWay);
    const phase = useJourney(state => state.phase);
    const [last] = useState(lastOfToday);
    const [data, setData] = useState<any>(last?.data ?? null);
    const [stateData, setStateData] = useState<any>(last?.stateData ?? null);
    const [loading, setLoading] = useState(true);
    const [briefing, setBriefing] = useState<string | undefined>(last?.briefing);
    const [briefingTone, setBriefingTone] = useState<string | undefined>(last?.briefingTone);
    const [priorities, setPriorities] = useState<string[]>(last?.priorities ?? []);
    const [generating, setGenerating] = useState(false);

    const briefingAttempted = useRef(false);

    const [proactiveSuggestion, setProactiveSuggestion] = useState<any>(last?.proactiveSuggestion ?? null);
    const [manualFeedback, setManualFeedback] = useState<string | null>(null);

    const isPreview = process.env.NEXT_PUBLIC_IS_PREVIEW_BUILD === 'true';

    // Schedule Sync: Energy/Mood → Calendar mode banner
    const { currentMode, isReoptimizing, handleReoptimize, clearMode } = useScheduleSync({
        onCalendarRefresh: () => fetchHomeData(),
    });

    const fetchHomeData = async () => {
        try {
            const today = format(new Date(), 'yyyy-MM-dd');
            const timestamp = Date.now();
            const [summaryData, stateData, proactiveData] = await Promise.all([
                apiClient.get<any>(`/api/home/summary?date=${today}&t=${timestamp}`).catch(e => { console.error('Summary error:', e); return null; }),
                apiClient.get<any>(`/api/home/state?date=${today}&t=${timestamp}`).catch(e => { console.error('State error:', e); return null; }),
                apiClient.coach.getProactiveSuggestion().catch(() => null)
            ]);

            if (summaryData) {
                setData(summaryData);
                if (summaryData.briefing) setBriefing(summaryData.briefing);
            }
            if (stateData) {
                setStateData(stateData);
            }
            // What was dealt with goes away. No answer is no reason to.
            if (proactiveData) setProactiveSuggestion(proactiveData.has_suggestion ? proactiveData.suggestion : null);


        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchHomeData();
        try {
            const storedFeedback = localStorage.getItem('manual_review_feedback');
            if (storedFeedback) setManualFeedback(storedFeedback);
        } catch { /* storage is blocked */ }

        const handleFocus = () => {
            fetchHomeData();
        };
        window.addEventListener('focus', handleFocus);
        return () => window.removeEventListener('focus', handleFocus);
    }, []);

    useEffect(() => {
        if (data) lastSeen = { day: format(new Date(), 'yyyy-MM-dd'), data, stateData, briefing, briefingTone, priorities, proactiveSuggestion };
    }, [data, stateData, briefing, briefingTone, priorities, proactiveSuggestion]);

    const [day, setDay] = useState(() => format(new Date(), 'yyyy-MM-dd'));
    useNewDay(() => { setDay(format(new Date(), 'yyyy-MM-dd')); void fetchHomeData(); }, true);

    const isThere = !!data;
    const retry = () => { setLoading(true); void fetchHomeData(); };
    const { phase: load, restart } = useLoad(isFromLogo && !isThere, isFromLogo && !isThere && !loading);
    useEffect(() => {
        if (!isFromLogo) return;
        if (isThere) void landFrom(landing);
        else if (load === 'late' || load === 'failed') {
            showProblem({
                text: load === 'late' ? 'Loading your day takes longer than usual.' : "Couldn't load your day.",
                onRetry: () => { restart(); retry(); },
                isOver: load === 'failed',
            });
        } else arrived();
    }, [isFromLogo, isThere, load]);

    // Auto-fire briefing if missing and data loaded
    useEffect(() => {
        // Once for each person and day, so not before it is known who this is
        if (!loading && data && !briefing && profile?.id && !briefingAttempted.current) {
            void handleGenerateBriefing(profile.id);
        }
    }, [loading, data, briefing, profile?.id]);

    // NOTE: needs_rescheduling is now handled via the proactive coach suggestion banner.
    // Removed auto-redirect to prevent UX conflict with the suggestion UI.

    const handleRefresh = () => {
        fetchHomeData();
        // Cross-feature: Also refresh the global goals store so progress bars update instantly in Coach Hub
        import('@/stores').then(({ useGoalsStore }) => {
            import('@/lib/api-client').then(({ apiClient }) => {
                apiClient.get('/api/goals').then((data: any) => {
                    if (data?.goals) {
                        useGoalsStore.getState().setGoals(data.goals);
                    }
                }).catch(console.error);
            });
        });
    };

    const handleGenerateBriefing = async (userId: string) => {
        briefingAttempted.current = true;
        const day = format(new Date(), 'yyyy-MM-dd');
        const kept = keptBriefing(userId, day);
        if (kept) {
            setBriefing(kept.briefing);
            setBriefingTone(kept.tone || 'focused');
            setPriorities(kept.priorities || []);
            return;
        }
        try {
            const result = await apiClient.post<any>('/api/narrative/briefing', { date: day });
            // The sentence without an AI is not kept: the next time there may be one
            if (result?.briefing && result.source !== 'fallback') keepBriefing(userId, day, result);
            setBriefing(result?.briefing || 'Systems online.');
            setBriefingTone(result?.tone || 'focused');
            setPriorities(result?.priorities || []);
        } catch (e: any) {
            console.warn('[Briefing] Skipped or rate-limited:', e.message || e);
            setBriefing('Systems ready.');
        }
    };

    const handleEnergyCheckin = async (energy: number, mood: string) => {
        try {
            await apiClient.post<any>('/api/home/energy-checkin', {
                energy_level: energy,
                emotional_state: mood
            });
            // Update local data immediately
            setData((prev: any) => prev ? {
                ...prev,
                user_state: { ...prev.user_state, energy_level: energy, emotional_state: mood }
            } : prev);
        } catch (e) {
            console.error('Energy checkin failed:', e);
            toast.error('Failed to save check-in');
        }
    };

    const handleGenerateSchedule = async () => {
        router.push('/app/calendar?action=optimize_day');
    };



    const handleDismissManualFeedback = () => {
        try { localStorage.removeItem('manual_review_feedback'); } catch { /* storage is blocked */ }
        setManualFeedback(null);
    };

    // Safe defaults if APIs fail
    const effectiveData = data || {
        schedule_blocks: [],
        anchors: [],
        metrics: { planned_min: 0, completed_min: 0, free_min: 1440 },
        weekly_metrics: { planned_min: 0, completed_min: 0 },
        user_state: { energy_level: 5, emotional_state: 'neutral' },
        ai_profile: null,
        insight: { text: 'Welcome to PlannrAI', type: 'neutral' },
        next_up: null,
    };
    const effectiveState = stateData || {
        state: 'NO_SCHEDULE',
        current_time: new Date().toTimeString().slice(0, 5),
        active_block: null,
        next_block: null,
        metrics: { time_remaining_in_block: null, time_until_next_block: null },
        proactive_insight: 'Plan your day or let AI generate a schedule.',
    };

    // Header Content
    const header = (
        <div className="flex items-center justify-between">
            <div>
                <div className="flex items-center gap-3">
                    <h1 className="text-4xl max-md:leading-7 font-bold text-[var(--text-primary)] tracking-tight">Today</h1>
                    <span className="w-2 h-2 rounded-full bg-orange-500 animate-scifi-blink mt-2" />
                </div>
                <p className="text-sm max-md:text-xs text-[var(--text-tertiary)] font-mono max-md:font-sans mt-1 max-md:mt-0">
                    {format(new Date(), 'EEEE, MMMM do')}
                </p>
            </div>
            <div className="hidden md:flex items-center gap-4">
                <div className="text-right">
                    <div className="text-xs font-bold text-[var(--text-secondary)]">
                        {Math.floor(effectiveData.metrics.completed_min / 60)}<span className="lowercase">h</span> {Math.round(effectiveData.metrics.completed_min % 60)}<span className="lowercase">m</span> <span className="uppercase">DONE</span>
                    </div>
                    <div className="text-[10px] text-[var(--text-tertiary)] tracking-widest">
                        {Math.floor(effectiveData.metrics.planned_min / 60)}<span className="lowercase">h</span> {Math.round(effectiveData.metrics.planned_min % 60)}<span className="lowercase">m</span> <span className="uppercase">PLANNED</span>
                    </div>
                </div>
                <Link href="/app/settings">
                    <button aria-label="Settings" className="p-2 rounded-full bg-[var(--glass-bg)] hover:bg-[var(--glass-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors">
                        <Settings className="w-5 h-5" />
                    </button>
                </Link>
            </div>
        </div>
    );

    const today = format(new Date(), 'yyyy-MM-dd');

    const page = () => (
        <>
            <PageBackground variant="aurora" intensity="strong" />

            {/* Geometric accent layer */}
            <div aria-hidden className="page-ribbons" style={{ position: 'fixed', inset: 0, zIndex: -1, pointerEvents: 'none', overflow: 'hidden' }}>
              {/* Top shimmer accent line */}
              <div style={{
                position: 'absolute', top: 0, left: 0, right: 0, height: '1px',
                background: 'linear-gradient(to right, transparent, hsla(16, 100%, 60%, 0.45) 30%, hsla(270, 91%, 65%, 0.45) 55%, hsla(158, 84%, 45%, 0.38) 75%, transparent)',
              }} />
              {/* Top-left corner cross */}
              <div style={{ position: 'absolute', top: '72px', left: '12px', opacity: 0.08 }}>
                <div style={{ position: 'absolute', width: '1px', height: '20px', background: 'var(--text-primary)', left: '9px', top: 0 }} />
                <div style={{ position: 'absolute', height: '1px', width: '20px', background: 'var(--text-primary)', top: '9px', left: 0 }} />
              </div>
              {/* Top-right corner cross */}
              <div style={{ position: 'absolute', top: '72px', right: '12px', opacity: 0.08 }}>
                <div style={{ position: 'absolute', width: '1px', height: '20px', background: 'var(--text-primary)', left: '9px', top: 0 }} />
                <div style={{ position: 'absolute', height: '1px', width: '20px', background: 'var(--text-primary)', top: '9px', left: 0 }} />
              </div>
              {/* Faint bottom vignette */}
              <div style={{
                position: 'absolute', bottom: 0, left: 0, right: 0, height: '200px',
                background: 'linear-gradient(to top, var(--color-bg-primary), transparent)',
              }} />
            </div>
            <NotificationScheduler blocks={effectiveData.schedule_blocks} date={today} />

            {/* End-of-day completion sweep — the only place block status ever
                gets collected. Dismissible, never blocking. */}
            <DaySweep unmarked={stateData?.unmarked ?? null} onMarked={handleRefresh} />

            {/* Scheduling Mode Banner (from energy check-in) */}
            {currentMode && currentMode.type && (
                <div data-land className={`mb-6 rounded-2xl border p-4 flex items-center justify-between max-md:mx-3.5 max-md:mt-2.5 max-md:mb-0 max-md:px-3.5 max-md:py-2 max-md:rounded-xl max-md:gap-3 ${currentMode.type === 'momentum' ? 'max-md:flex-wrap max-md:gap-y-1.5' : ''} ${
                    currentMode.type === 'recovery'
                        ? 'bg-orange-500/15 border-orange-500/30 dark:bg-orange-500/10 dark:border-orange-500/20'
                        : 'bg-emerald-500/15 border-emerald-500/30 dark:bg-emerald-500/10 dark:border-emerald-500/20'
                }`}>
                    <div className="flex items-center gap-3">
                        {currentMode.type === 'recovery' ? (
                            <Shield className={`h-5 w-5 text-orange-600 dark:text-orange-400`} />
                        ) : (
                            <Zap className={`h-5 w-5 text-emerald-600 dark:text-emerald-400`} />
                        )}
                        <div>
                            <h4 className={`font-bold text-sm ${
                                currentMode.type === 'recovery' ? 'text-orange-800 dark:text-orange-400' : 'text-emerald-800 dark:text-emerald-400'
                            }`}>{currentMode.label}</h4>
                            <p className={`text-xs mt-0.5 ${
                                currentMode.type === 'recovery' ? 'text-orange-800 dark:text-orange-400/70' : 'text-emerald-800 dark:text-emerald-400/70'
                            }`}>{currentMode.message}</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={clearMode}
                            aria-label="Dismiss"
                            className="max-md:order-last text-[10px] text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] transition-colors"
                        >
                            <span className="max-md:hidden">Dismiss</span>
                            <X className="md:hidden w-4 h-4" aria-hidden="true" />
                        </button>
                        {currentMode.type === 'momentum' && (
                            <button
                                onClick={() => {
                                    router.push('/app/calendar');
                                }}
                                className="px-4 py-2 text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 bg-[var(--glass-bg)] text-[var(--text-secondary)] dark:text-white/80 hover:bg-[var(--glass-bg-hover)] dark:hover:bg-white/[0.16]"
                            >
                                Maintain Schedule
                            </button>
                        )}
                        <button
                            onClick={() => {
                                if (currentMode.type === 'recovery') {
                                    router.push('/app/coach?context=reduce_today_load');
                                } else {
                                    router.push('/app/coach?context=do_more_today');
                                }
                            }}
                            disabled={isReoptimizing}
                            className={`px-4 py-2 text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 ${
                                currentMode.type === 'recovery'
                                    ? 'bg-orange-500/20 text-orange-800 dark:text-orange-400 hover:bg-orange-500/30'
                                    : 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 hover:bg-emerald-500/30'
                            }`}
                        >
                            <BusyLabel isBusy={isReoptimizing} busy="Optimizing…"><RefreshCw className="h-3 w-3" /> {currentMode.actionLabel}</BusyLabel>
                        </button>
                    </div>
                </div>
            )}

            {isWeekend(day) && effectiveData.nextWeekPlanned === false && (
                <div data-land className="mb-6 bg-orange-500/10 border border-orange-500/20 rounded-2xl p-4 flex items-center justify-between max-md:mx-3.5 max-md:mt-2.5 max-md:mb-0 max-md:px-3.5 max-md:py-2 max-md:rounded-xl max-md:gap-3">
                    <div className="flex items-center gap-3">
                        <span className="text-orange-400 text-xl">⚠️</span>
                        <div>
                            <h4 className="text-orange-800 dark:text-orange-400 font-bold text-sm">Next Week Not Planned</h4>
                            <p className="text-orange-800 dark:text-orange-400/70 max-md:dark:text-orange-300 text-xs max-md:text-[11px] max-md:leading-4">Your calendar is empty for next week.</p>
                        </div>
                    </div>
                    <button
                        onClick={() => router.push('/app/calendar')}
                        className="shrink-0 px-4 py-2 bg-orange-500/20 text-orange-800 dark:text-orange-400 text-xs font-bold rounded-lg hover:bg-orange-500/30 transition-colors"
                    >
                        Plan Now
                    </button>
                </div>
            )}



            {proactiveSuggestion && (
                <div data-land className="mb-6 bg-[var(--color-primary)]/10 border border-[var(--color-primary)]/20 rounded-2xl p-4 flex items-center justify-between gap-4 max-md:mx-3.5 max-md:mt-2.5 max-md:mb-0 max-md:px-3.5 max-md:py-2 max-md:rounded-xl max-md:gap-3">
                    <div className="flex items-center gap-3">
                        <span className="text-[var(--color-primary)] text-xl">✨</span>
                        <div>
                            <h4 className="text-orange-800 dark:text-[var(--color-primary)] font-bold text-sm">{proactiveSuggestion.title}</h4>
                            <p className="text-orange-800 dark:text-[var(--color-primary)]/70 text-xs">{proactiveSuggestion.message}</p>
                        </div>
                    </div>
                    <div className="shrink-0 flex items-center gap-2">
                        <button
                            onClick={async () => {
                                setProactiveSuggestion(null);
                                if (proactiveSuggestion.dismiss_uid) {
                                    await apiClient.post('/api/coach/dismiss', { suggestion_id: proactiveSuggestion.dismiss_uid }).catch(console.error);
                                }
                            }}
                            aria-label="Dismiss"
                            className="max-md:order-last px-4 py-2 max-md:p-1 md:bg-[var(--glass-bg)] text-[var(--text-secondary)] text-xs font-bold rounded-lg hover:bg-[var(--glass-bg)] transition-colors"
                        >
                            <span className="max-md:hidden">Dismiss</span>
                            <X className="md:hidden w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                            onClick={() => {
                                if (proactiveSuggestion.id === 'no-schedule' || proactiveSuggestion.id === 'goal-sync-needed') {
                                    router.push('/app/calendar?action=optimize_day');
                                } else if (proactiveSuggestion.id === 'missed-blocks') {
                                    router.push('/app/coach?context=fix_today_schedule');
                                } else if (proactiveSuggestion.action_label === 'Boost Schedule') {
                                    router.push('/app/coach?context=do_more_today');
                                } else {
                                    router.push(`/app/coach?mode=strategic&prompt=${encodeURIComponent(proactiveSuggestion.query || proactiveSuggestion.message)}`);
                                }
                            }}
                            className="px-4 py-2 max-md:px-3 bg-[var(--color-primary)] text-[var(--text-primary)] text-xs font-bold rounded-lg hover:brightness-110 shadow-lg shadow-[var(--color-primary)]/20 transition-all"
                        >
                            {proactiveSuggestion.action_label || 'Resolve'}
                        </button>
                    </div>
                </div>
            )}

            {manualFeedback && (
                <div data-land className="mb-6 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 flex flex-row items-start md:items-center justify-between gap-4 max-md:mx-3.5 max-md:mt-2.5 max-md:mb-0 max-md:px-3.5 max-md:py-2 max-md:rounded-xl max-md:gap-3">
                    <div className="flex items-start gap-3">
                        <div className="max-md:hidden p-2 bg-emerald-500/20 rounded-full mt-1">
                            <span className="text-emerald-500 text-xl">📝</span>
                        </div>
                        <div>
                            <h4 className="text-emerald-800 dark:text-emerald-500 font-bold text-sm">Weekly Review Notes</h4>
                            <p className="text-emerald-800 dark:text-emerald-500/70 text-xs mt-1 max-md:mt-0 italic max-w-lg max-md:max-h-20 max-md:overflow-y-auto">
                            &ldquo;{manualFeedback}&rdquo;
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={handleDismissManualFeedback}
                        className="px-4 py-2 bg-[var(--glass-bg)] text-[var(--text-secondary)] text-xs font-bold rounded-lg hover:bg-[var(--glass-bg)] transition-colors shrink-0"
                    >
                        Dismiss
                    </button>
                </div>
            )}

            <HomeLayout
                header={header}
                commandCenter={
                    <CommandCenter
                        userName={profile?.full_name || undefined}
                        plannedMinutes={effectiveData.metrics?.planned_min || 0}
                        unscheduledMinutes={effectiveData.metrics?.free_min || 1440}
                        overdueCount={effectiveData.metrics?.overdue_count || 0}
                        state={effectiveState.state}
                        activeBlock={effectiveState.active_block}
                        nextBlock={effectiveState.next_block}
                        timeRemaining={effectiveState.metrics?.time_remaining_in_block ?? null}
                        timeUntilNext={effectiveState.metrics?.time_until_next_block ?? null}
                        onAction={async (action, payload) => {
                            if (action === 'generate_schedule') {
                                handleGenerateSchedule();
                            } else if (action === 'next_move') {
                                router.push('/app/coach?mode=strategic');
                            } else if (action === 'mark_done' || action === 'mark_incomplete') {
                                const block = payload;
                                if (!block?.id) return;
                                const status = action === 'mark_done' ? 'done' : 'missed';
                                
                                // Optimistic UI Update
                                setStateData((prev: any) => {
                                    if (!prev) return prev;
                                    return {
                                        ...prev,
                                        active_block: null,
                                        state: 'BETWEEN_BLOCKS'
                                    };
                                });
                                // Optimistically update metrics
                                setData((prev: any) => {
                                    if (!prev) return prev;
                                    const bDuration = 30; // Just guess 30 for optimistic if we don't calculate exact
                                    return {
                                        ...prev,
                                        metrics: {
                                            ...prev.metrics,
                                            completed_min: action === 'mark_done' 
                                                ? (prev.metrics?.completed_min || 0) + bDuration 
                                                : (prev.metrics?.completed_min || 0)
                                        }
                                    };
                                });

                                toast.loading('Updating...', { id: 'block-status' });
                                try {
                                    await apiClient.post('/api/calendar/block-status', {
                                        block_id: block.id,
                                        status
                                    });
                                    toast.success(action === 'mark_done' ? 'Done!' : 'Marked incomplete', { id: 'block-status' });
                                    handleRefresh();
                                } catch (e) {
                                    toast.error('Failed to update block', { id: 'block-status' });
                                    handleRefresh(); // Revert
                                }
                            } else {
                                handleRefresh();
                            }
                        }}
                    />
                }
                energyCheckin={
                    <EnergyCheckin
                        currentEnergy={effectiveData.user_state?.energy_level > 0 ? effectiveData.user_state.energy_level : undefined}
                        currentMood={effectiveData.user_state?.emotional_state !== 'neutral' ? effectiveData.user_state.emotional_state : undefined}
                        onCheckin={handleEnergyCheckin}
                    />
                }
                dashboardCards={
                    <DashboardCards
                        goals={effectiveData.goals || []}
                        hasGoals={effectiveData.has_goals}
                        insight={effectiveData.insight?.text || briefing || effectiveState.proactive_insight}
                        topTask={effectiveData.top_task}
                        isPreview={isPreview}
                    />
                }
                timeline={
                    <LinearTimeline 
                        blocks={effectiveData.schedule_blocks}
                        onStatusChange={async (blockId: string, status: string) => {
                            toast.loading('Updating block...', { id: 'block-status' });
                            try {
                                await apiClient.post('/api/calendar/block-status', { block_id: blockId, status });
                                toast.success('Block updated', { id: 'block-status' });
                                handleRefresh();
                            } catch (e) {
                                toast.error('Failed to update block', { id: 'block-status' });
                            }
                        }}
                    />
                }
                insights={
                    <div className="flex flex-col gap-6 max-md:gap-2.5">
                        <PillarBalance blocks={effectiveData.schedule_blocks} />
                        <ProgressBars daily={effectiveData.metrics} weekly={effectiveData.weekly_metrics} />
                    </div>
                }
            />
        </>
    );

    if (isFromLogo && (isThere || phase !== 'idle')) return isThere ? page() : null;
    // The first load failed when there is nothing at all: an empty day would not be true
    return (
        <Handoff isLoading={!isThere} hasFailed={!isThere && !loading} onRetry={retry} what="your day" skeleton={<HomeOutline />}>
            {page}
        </Handoff>
    );
}
