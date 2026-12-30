'use client';

import { useEscape } from '@/hooks/use-escape';
import { BusyLabel } from '@/components/ui/busy-label';
import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { createClient } from '@/lib/supabase/client';
import { useGoalsStore, useUserStore } from '@/stores';
import { getCoachName } from '@/lib/coach/coach-name';
import { GlassButton } from '@/components/ui/glass-button';
import { LiquidGlassButton } from '@/components/ui/liquid-glass-button';
import { GlassInput } from '@/components/ui/glass-input'; // Ensure this exists or use html input
import { PriorityBlocks } from '@/components/goals/priority-blocks';
import { ValueSlider } from '@/components/ui/value-slider';
import { minutesRange } from '@/lib/goals/target';
import { DAYS, daysSpoken, minutesSpoken, nearestStep } from '@/lib/motion/slider';
import { useToast } from '@/components/ui/toast';
import {
    Brain, Dumbbell, Briefcase, // Pillars
    Clock, Zap, Sparkles, X, Plus, CalendarDays
} from 'lucide-react';
import type { GoalCategory, GoalImportance, EnergyDemand } from '@/types/goals';

// Helper for icons
const PILLARS = [
    { id: 'mind', label: 'Mind', icon: Brain, color: 'var(--color-mind)' },
    { id: 'body', label: 'Body', icon: Dumbbell, color: 'var(--color-body)' },
    { id: 'craft', label: 'Craft', icon: Briefcase, color: 'var(--color-craft)' },
];

export function AddGoalModal({ onClose, onSuccess, onSave, initialValues }: {
    onClose: () => void,
    onSuccess?: () => void,
    onSave?: (goal: Record<string, unknown>) => void,
    initialValues?: Partial<any>
}) {
    useEscape(onClose);
    const supabase = createClient();
    const { addGoal } = useGoalsStore();
    const { showToast } = useToast();

    // Form State
    const [title, setTitle] = useState(initialValues?.title || '');
    const [category, setCategory] = useState<GoalCategory>(initialValues?.category || 'mind');
    const [minutes, setMinutes] = useState<number>(initialValues?.minutes_per_day || 30);
    const [daysPerWeek, setDaysPerWeek] = useState(nearestStep(initialValues?.days_per_week || 7, DAYS));
    const pillarColor = PILLARS.find(p => p.id === category)?.color;
    const [importance, setImportance] = useState<GoalImportance>(initialValues?.importance || 'medium');
    const [energy, setEnergy] = useState<EnergyDemand>(initialValues?.energy_demand || 'medium');
    const [preferredTime, setPreferredTime] = useState<'morning' | 'afternoon' | 'evening' | 'any'>(initialValues?.preferred_windows?.time_of_day || 'any');

    // AI Suggestions & Loading State
    const [loadingSuggestions, setLoadingSuggestions] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Debounce for AI suggestions
    const isExisting = !!initialValues?.id;
    useEffect(() => {
        // Its pillar and energy were chosen: the words in its name do not change them
        if (isExisting) return;
        const fetchSuggestions = async () => {
            if (title.length < 3) return;
            setLoadingSuggestions(true);
            try {
                const lowerTitle = title.toLowerCase();
                
                // Body Keywords
                if (lowerTitle.match(/gym|run|workout|exercise|lift|swim|yoga|fitness|sport/)) {
                    setCategory('body');
                    setEnergy('heavy');
                }
                // Mind Keywords
                else if (lowerTitle.match(/read|study|learn|code|book|course|math|science/)) {
                    setCategory('mind');
                    setEnergy(prev => (prev === 'heavy' ? 'medium' : prev)); // Optional adjustment
                }
                // Craft / Life Admin Keywords
                else if (lowerTitle.match(/finance|budget|plan|invest|tax|work|project|business|build|create|write|app/)) {
                    setCategory('craft');
                }
            } catch (e) {
                console.error(e);
            } finally {
                setLoadingSuggestions(false);
            }
        };

        const timer = setTimeout(fetchSuggestions, 1000);
        return () => clearTimeout(timer);
    }, [title, isExisting]);

    const handleSubmit = async () => {
        if (!title.trim() || isSubmitting) return;
        setIsSubmitting(true);

        const goalData = {
            title,
            category,
            days_per_week: daysPerWeek,
            minutes_per_day: minutes,
            weekly_target_minutes: minutes * daysPerWeek,
            importance,
            energy_demand: energy,
            // Editing one that is paused does not start it again
            ...(!isExisting && { status: 'active' }),
            // This used to be stashed under `constraints.preferred_time`,
            // a key the scheduler never reads — the AI planner only reads
            // `preferred_windows.time_of_day` (via context-builder.ts),
            // matching the shape onboarding already writes. `any` means no
            // preference, same as onboarding's `flexible` -> null.
            preferred_windows: preferredTime === 'any' ? null : { time_of_day: preferredTime }
        };

        if (onSave) {
            onSave(goalData);
            onClose();
            return;
        }

        try {
            // Use API Client to ensure backend hooks (Context triggers) run
            // This will trigger ReactiveGoalService -> Coach Proposal
            const { apiClient } = await import('@/lib/api-client');
            const response = await apiClient.post<{ goal: any }>('/api/goals', goalData);

            if (response?.goal) {
                addGoal(response.goal);
                showToast(`Goal created. ${getCoachName(useUserStore.getState().profile)} is reviewing your schedule`, 'success');
            }

            if (onSuccess) onSuccess();
            onClose();

        } catch (error) {
            console.error('Failed to create goal:', error);
            showToast('Failed to create goal. Please try again.', 'error');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={onClose}>
            <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="w-full max-w-lg glass-card p-6 m-4 max-md:m-3.5 max-md:p-3.5 max-md:max-h-[calc(100dvh_-_28px)] max-md:overflow-y-auto max-md:overscroll-contain short:max-h-[calc(100dvh_-_28px)] short:overflow-y-auto short:overscroll-contain max-md:[&_label]:block"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex justify-between items-center mb-6 max-md:mb-3">
                    <h2 className="text-xl font-bold">Invest Your Time</h2>
                    <button aria-label="Close" onClick={onClose}><X className="w-5 h-5 opacity-50 hover:opacity-100" /></button>
                </div>

                <div className="space-y-6 max-md:space-y-3.5">
                    {/* 1. Title Input */}
                    <div className="space-y-2">
                        <label className="text-xs uppercase text-[var(--text-tertiary)] font-bold">What do you want to do?</label>
                        <GlassInput
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder="e.g. Learn Python, Morning Run, Write Book..."
                            className="text-lg font-medium max-md:py-2.5"
                            autoFocus
                        />
                        {loadingSuggestions && <p className="busy-text text-xs text-[var(--color-primary)] flex items-center gap-1"><Sparkles className="w-3 h-3" /> AI analyzing...</p>}
                    </div>

                    {/* 2. Pillar & Priority */}
                    <div className="grid grid-cols-2 max-md:grid-cols-1 gap-4 max-md:gap-3.5">
                        <div className="space-y-2">
                            <label className="text-xs uppercase text-[var(--text-tertiary)] font-bold">Pillar</label>
                            <div className="flex gap-1">
                                {PILLARS.map(p => (
                                    <button
                                        key={p.id}
                                        onClick={() => setCategory(p.id as GoalCategory)}
                                        className={`flex-1 p-3 max-md:p-2 rounded-xl flex flex-col max-md:flex-row max-md:justify-center items-center gap-2 transition-all ${category === p.id ? 'bg-[var(--color-primary)]/10 ring-1 ring-[var(--color-primary)]/20 shadow-md text-[var(--color-primary)] dark:bg-white/10 dark:ring-white/20 dark:text-white' : 'bg-[var(--glass-bg)] hover:bg-[var(--glass-bg-hover)] text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]'}`}
                                    >
                                        <p.icon className="w-5 h-5" style={category === p.id ? { color: p.color } : undefined} />
                                        <span className="text-[10px] font-semibold tracking-wide uppercase">{p.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="space-y-2">
                            <label className="text-xs uppercase text-[var(--text-tertiary)] font-bold">Priority</label>
                            <div className="flex gap-1 h-full max-md:h-auto">
                                {(['low', 'medium', 'high'] as GoalImportance[]).map(imp => (
                                    <button
                                        key={imp}
                                        type="button"
                                        aria-pressed={importance === imp}
                                        onClick={() => setImportance(imp)}
                                        className={`flex-1 rounded-xl py-2 max-md:py-2.5 flex flex-col max-md:flex-row items-center justify-center gap-2 text-[10px] sm:text-xs font-semibold capitalize transition-all ${importance === imp ? 'bg-[var(--color-primary-fill)] text-white dark:bg-white dark:text-black shadow-md' : 'bg-[var(--glass-bg)] text-[var(--text-secondary)] hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]'}`}
                                    >
                                        <PriorityBlocks importance={imp} color="currentColor" size="choice" />
                                        {imp}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* 3. Time, Frequency & Energy */}
                    <div className="space-y-4 p-4 max-md:space-y-3 max-md:p-3 bg-[var(--glass-bg)] rounded-xl border border-[var(--glass-border)]">
                        {/* Time Preference Selector */}
                        <div className="space-y-2 mb-4 pb-4 max-md:mb-3 max-md:pb-3 border-b border-[var(--glass-border)]">
                            <label className="text-xs uppercase text-[var(--text-tertiary)] font-bold">When do you do this best?</label>
                            <div className="flex gap-1">
                                {(['morning', 'afternoon', 'evening', 'any'] as const).map(t => (
                                    <button
                                        key={t}
                                        onClick={() => setPreferredTime(t)}
                                        className={`flex-1 py-2 rounded-xl text-xs font-semibold capitalize transition-all ${preferredTime === t
                                            ? 'bg-[var(--color-primary-fill)] text-white dark:bg-white dark:text-black shadow-md'
                                            : 'bg-[var(--glass-bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--glass-bg-hover)] hover:text-[var(--text-primary)]'}`}
                                    >
                                        {t}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-6 max-md:gap-4">
                            <div className="space-y-3 max-md:space-y-1.5">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <Clock className="w-4 h-4 text-[var(--text-primary)]" />
                                        <span className="text-sm font-medium">Daily Mins</span>
                                    </div>
                                    <span className="font-mono text-sm font-bold">{minutes}m</span>
                                </div>
                                <ValueSlider
                                    range={minutesRange({ minutes_per_day: initialValues?.minutes_per_day || 30 })}
                                    value={minutes}
                                    onChange={setMinutes}
                                    label="Minutes a day"
                                    spoken={minutesSpoken}
                                    shown={n => `${n}m`}
                                    color={pillarColor}
                                />
                            </div>
                            <div className="space-y-3 max-md:space-y-1.5">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <CalendarDays className="w-4 h-4 text-[var(--text-primary)]" />
                                        <span className="text-sm font-medium">Days / Week</span>
                                    </div>
                                    <span className="font-mono text-sm font-bold">{daysPerWeek}d</span>
                                </div>
                                <ValueSlider
                                    range={DAYS}
                                    value={daysPerWeek}
                                    onChange={setDaysPerWeek}
                                    label="Days a week"
                                    spoken={daysSpoken}
                                    shown={n => `${n}d`}
                                    color={pillarColor}
                                    hasMarks
                                />
                            </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-[var(--glass-border)]">
                            <div className="flex items-center gap-2">
                                <Zap className="w-4 h-4 text-[var(--color-warning)]" />
                                <span className="text-sm font-medium">Energy</span>
                            </div>
                            <div className="flex gap-1 bg-[var(--glass-bg-subtle)] p-1 rounded-lg">
                                {(['light', 'medium', 'heavy'] as EnergyDemand[]).map(e => (
                                    <button
                                        key={e}
                                        onClick={() => setEnergy(e)}
                                        className={`px-4 py-1.5 rounded-md text-xs font-semibold capitalize transition-all ${energy === e ? 'bg-[var(--color-primary-fill)] text-white dark:bg-white dark:text-black shadow-md' : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'}`}
                                    >
                                        {e}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    <button
                        className="w-full py-4 max-md:py-3 text-base font-bold rounded-xl bg-[var(--color-primary-fill)] text-white dark:bg-white dark:text-black hover:bg-[var(--color-primary-fill-hover)] dark:hover:bg-gray-100 transition-all shadow-lg hover:shadow-xl hover:-translate-y-0.5 disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-lg flex items-center justify-center gap-2"
                        onClick={handleSubmit}
                        disabled={!title || isSubmitting}
                    >
                        <BusyLabel isBusy={isSubmitting} busy="Creating…"><Plus className="w-5 h-5" /> Add Goal</BusyLabel>
                    </button>
                </div>
            </motion.div>
        </div>
    );
}
