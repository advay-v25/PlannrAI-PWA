'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { LiquidGlassButton } from '@/components/ui/liquid-glass-button';
import type { Patch } from '@/lib/ai/schemas';
import {
    Calendar, Sparkles, X, Check, Loader2, ArrowRight, Zap, Battery, Activity, AlertTriangle
} from 'lucide-react';

export interface CalendarOption {
    id: string;
    label: string;
    description: string;
    tradeoff: string;
    analysis?: {
        unscheduled: Record<string, number>;
        /** Why each short goal fell short (same keys as `unscheduled`). */
        unscheduled_reasons?: Record<string, string[]>;
        total_hours: number;
        days_with_work: number;
    };
    patch: Patch;
}

interface PlanWeekModalProps {
    onClose: () => void;
    onApply: (option: CalendarOption) => void | Promise<void>;
    /** True while the chosen plan is being written and the week refetched. */
    isApplying?: boolean;
    planWeek: (options: { mode: 'balanced' | 'momentum' | 'recovery', allow_weekend?: boolean }) => Promise<{ summary: string, options: CalendarOption[], warnings: string[], note: string | undefined }>;
    context: any;
    /** The user's saved "Weekend Work" preference (Settings → Structure). Used
     * as this run's default so Plan Week respects it instead of always
     * scheduling weekends — the user can still override for a single run. */
    defaultAllowWeekend?: boolean;
}

const LOADING_TEXTS = [
    "Analyzing weekly constraints...",
    "Evaluating habit stacks...",
    "Drafting optimal schedules...",
    "Refining options..."
];

const ModeCard = ({ mode, icon: Icon, title, desc, selectedMode, onSelect }: any) => (
    <button
        onClick={() => onSelect(mode)}
        className={`w-full p-4 rounded-xl text-left transition-all duration-300 hover:scale-[1.02] ${selectedMode === mode
            ? 'glass-panel bg-[var(--color-primary)]/10 border-[var(--color-primary)] shadow-lg shadow-[var(--color-primary)]/20'
            : 'glass-panel hover:bg-[var(--glass-bg-hover)] dark:hover:bg-white/[0.08] hover:border-[var(--color-primary)]/20 dark:hover:border-white/[0.15]'
            }`}
    >
        <div className="flex items-center gap-3 mb-2">
            <div className={`p-2 rounded-lg ${selectedMode === mode ? 'bg-[var(--color-primary)] text-white' : 'bg-[var(--glass-bg)] dark:bg-white/10 text-[var(--text-tertiary)]'}`}>
                <Icon className="w-5 h-5" />
            </div>
            <span className="font-bold capitalize">{title}</span>
        </div>
        <p className="text-sm text-[var(--text-secondary)]">{desc}</p>
    </button>
);

export function PlanWeekModal({ onClose, onApply, planWeek, context, defaultAllowWeekend = true, isApplying = false }: PlanWeekModalProps) {
    const [step, setStep] = useState<'mode' | 'generating' | 'selection'>('mode');
    const [selectedMode, setSelectedMode] = useState<'balanced' | 'momentum' | 'recovery'>('balanced');
    const [options, setOptions] = useState<CalendarOption[]>([]);
    const [selectedOption, setSelectedOption] = useState<CalendarOption | null>(null);

    const [loadingStage, setLoadingStage] = useState(0);

    useEffect(() => {
        if (step !== 'generating') return;
        const interval = setInterval(() => {
            setLoadingStage(prev => (prev + 1) % LOADING_TEXTS.length);
        }, 4000);
        return () => clearInterval(interval);
    }, [step]);

    // Derived rather than synced via effect: defaults to the saved preference
    // (which may still be loading when this modal first mounts — it's fetched
    // separately by the calendar page) until the user explicitly overrides it
    // for this run, at which point the override wins regardless of prop changes.
    const [weekendOverride, setWeekendOverride] = useState<boolean | null>(null);
    // §5c: the failure used to close the modal and leave a red toast, so the
    // whole interaction read as "the button did nothing". The error belongs in
    // the dialog, next to the Try again that acts on it.
    const [genError, setGenError] = useState<string | null>(null);
    const isGenerating = step === 'generating';
    const allowWeekend = weekendOverride === null ? defaultAllowWeekend : weekendOverride;

    const handleGenerate = async () => {
        setGenError(null);
        setStep('generating');
        try {
            // Call API via the passed hook function
            const result = await planWeek({
                mode: selectedMode,
                allow_weekend: allowWeekend
            });

            if (result && result.options) {
                setOptions(result.options);
                if (result.options.length > 0) setSelectedOption(result.options[0]);
                setStep('selection');
            } else {
                console.warn("No options returned", result);
                setGenError('The planner returned no schedule options for this week.');
                setStep('mode');
            }
        } catch (e: any) {
            console.error("Plan Week Failed", e);
            // Keep the modal open on the mode step with the real reason from
            // the API. Closing the dialog is the user's decision, not the
            // error handler's.
            setGenError(e?.message || 'Something went wrong generating your plan.');
            setStep('mode');
        }
    };

    const handleApply = async () => {
        if (!selectedOption) return;
        // §5b: awaited so the button can show an applying state until the new
        // week is actually on screen. The parent closes the modal on success.
        await onApply(selectedOption);
    };

    return (
        // §4a: while generating, the modal stops being a wall — no backdrop, no
        // blur, and it sinks to the bottom of the screen as a compact status
        // strip so the grid skeleton behind it is the thing being watched. It
        // stays MOUNTED throughout and expands back into the selection step
        // when options arrive; it is never closed and reopened.
        <div
            className={`fixed inset-0 z-50 flex p-4 max-md:p-3 ${isGenerating
                ? 'items-end justify-center pointer-events-none bg-transparent'
                : 'items-center justify-center bg-black/60 backdrop-blur-xl'}`}
            onClick={isGenerating ? undefined : onClose}
        >
            <motion.div
                layout
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className={isGenerating ? 'w-auto pointer-events-auto max-md:mb-[env(safe-area-inset-bottom)]' : 'w-full max-w-lg max-md:max-h-full max-md:overflow-y-auto max-md:rounded-2xl'}
                onClick={e => e.stopPropagation()}
            >
                <div className={isGenerating
                    ? 'glass-panel-elevated max-md:bg-[var(--color-bg-primary)]! px-4 py-2.5 rounded-full shadow-xl'
                    : 'glass-panel-elevated p-6 max-md:p-4 space-y-6 max-md:space-y-4 rounded-2xl'}>
                    {/* Header */}
                    <div className={`flex items-center justify-between ${isGenerating ? 'hidden' : ''}`}>
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-[var(--color-future)]/20 flex items-center justify-center">
                                <Sparkles className="w-5 h-5 text-[var(--color-future)]" />
                            </div>
                            <div>
                                <h3 className="font-bold text-lg">Week Architect</h3>
                                <p className="text-xs text-[var(--text-tertiary)]">AI Strategic Planning</p>
                            </div>
                        </div>
                        <button onClick={onClose} className="p-2 hover:bg-[var(--glass-bg)] dark:hover:bg-white/10 rounded-lg">
                            <X className="w-5 h-5 text-[var(--text-tertiary)]" />
                        </button>
                    </div>

                    <AnimatePresence mode="wait">
                        {step === 'mode' && (
                            <motion.div
                                key="mode"
                                initial={{ opacity: 0, x: 20 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: -20 }}
                                className="space-y-4"
                            >
                                <p className="text-sm text-[var(--text-secondary)]">
                                    How do you want to approach this week?
                                </p>

                                {/* §5c: the reason, in the dialog, with the
                                    Try again that acts on it. */}
                                {genError && (
                                    <div
                                        role="alert"
                                        className="text-xs px-3 py-2.5 rounded-lg bg-red-500/10 text-red-300 border border-red-500/20 flex flex-col gap-2"
                                    >
                                        <div className="flex gap-2 items-start">
                                            <AlertTriangle className="w-4 h-4 shrink-0 mt-px" />
                                            <span className="leading-relaxed">{genError}</span>
                                        </div>
                                        <button
                                            onClick={handleGenerate}
                                            className="self-start px-2.5 py-1 rounded-md bg-red-500/20 hover:bg-red-500/30 font-semibold transition-colors"
                                        >
                                            Try again
                                        </button>
                                    </div>
                                )}

                                {/* Energy-aware mode suggestion */}
                                {context?.user_state?.energy_level && (
                                    <div className={`text-xs px-3 py-2 rounded-lg flex items-center gap-2 ${
                                        context.user_state.energy_level >= 4
                                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20'
                                            : context.user_state.energy_level <= 2
                                            ? 'bg-orange-500/10 text-orange-700 dark:text-orange-400 border border-orange-500/20'
                                            : 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20'
                                    }`}>
                                        {context.user_state.energy_level >= 4 ? (
                                            <>
                                                <Zap className="w-3 h-3" />
                                                <span>High energy detected — <strong>Momentum</strong> recommended</span>
                                            </>
                                        ) : context.user_state.energy_level <= 2 ? (
                                            <>
                                                <Battery className="w-3 h-3" />
                                                <span>Low energy — <strong>Recovery</strong> recommended</span>
                                            </>
                                        ) : (
                                            <>
                                                <Activity className="w-3 h-3" />
                                                <span>Moderate energy — <strong>Balanced</strong> works well</span>
                                            </>
                                        )}
                                    </div>
                                )}
                                <div className="space-y-3">
                                    <ModeCard
                                        mode="balanced"
                                        selectedMode={selectedMode}
                                        onSelect={setSelectedMode}
                                        icon={Activity}
                                        title="Balanced Flow"
                                        desc="Sustainable mix of deep work and rest. Recommended."
                                    />
                                    <ModeCard
                                        mode="momentum"
                                        selectedMode={selectedMode}
                                        onSelect={setSelectedMode}
                                        icon={Zap}
                                        title="Momentum"
                                        desc="Maximize output. Minimal buffers. Use sparingly."
                                    />
                                    <ModeCard
                                        mode="recovery"
                                        selectedMode={selectedMode}
                                        onSelect={setSelectedMode}
                                        icon={Battery}
                                        title="Recovery Mode"
                                        desc="Prioritize rest, lighten load, focus on essentials."
                                    />
                                </div>

                                {/* Respects the saved Weekend Work setting by default (Settings →
                                    Structure) — overridable for this run only. */}
                                <button
                                    type="button"
                                    onClick={() => setWeekendOverride(!allowWeekend)}
                                    className="w-full flex items-center justify-between p-3 rounded-xl glass-panel hover:bg-[var(--glass-bg-hover)] dark:hover:bg-white/[0.08] transition-all"
                                >
                                    <div className="text-left">
                                        <p className="text-sm font-semibold text-[var(--text-primary)]">Include weekends</p>
                                        <p className="text-xs text-[var(--text-tertiary)]">
                                            {allowWeekend ? 'Sat & Sun may get scheduled work' : 'Sat & Sun stay free'}
                                        </p>
                                    </div>
                                    <div className={`w-10 h-6 rounded-full flex items-center px-0.5 transition-colors shrink-0 ${
                                        allowWeekend ? 'bg-[var(--color-primary)] justify-end' : 'bg-[var(--glass-bg-active)] justify-start'
                                    }`}>
                                        <div className="w-5 h-5 rounded-full bg-white shadow" />
                                    </div>
                                </button>

                                <LiquidGlassButton variant="primary" size="md" className="w-full mt-4" onClick={handleGenerate}>
                                    Generate Plan <ArrowRight className="w-4 h-4 ml-2" />
                                </LiquidGlassButton>
                            </motion.div>
                        )}

                        {step === 'generating' && (
                            <motion.div
                                key="generating"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="flex items-center gap-2.5 whitespace-nowrap"
                            >
                                <Loader2 className="w-4 h-4 animate-spin text-[var(--color-primary)] shrink-0" />
                                <motion.span
                                    key={loadingStage}
                                    initial={{ opacity: 0, y: 5 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -5 }}
                                    className="text-sm font-medium animate-crossfade-in"
                                >
                                    {LOADING_TEXTS[loadingStage]}
                                </motion.span>
                            </motion.div>
                        )}

                        {step === 'selection' && (
                            <motion.div
                                key="selection"
                                initial={{ opacity: 0, x: 20 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: -20 }}
                                className="space-y-4"
                            >
                                <p className="text-sm text-[var(--text-secondary)]">
                                    Choose the best plan for you:
                                </p>
                                <div className="space-y-3 max-h-[300px] overflow-y-auto custom-scrollbar">
                                    {options.map((opt, i) => (
                                        <button
                                            key={i}
                                            onClick={() => setSelectedOption(opt)}
                                            className={`w-full p-4 rounded-xl text-left transition-all duration-300 hover:scale-[1.02] ${selectedOption === opt
                                                ? 'glass-panel bg-[var(--color-success)]/10 border-[var(--color-success)] shadow-lg shadow-[var(--color-success)]/10'
                                                : 'glass-panel hover:bg-[var(--glass-bg-hover)] dark:hover:bg-white/[0.08] hover:border-[var(--color-primary)]/20 dark:hover:border-white/[0.15]'
                                                }`}
                                        >
                                            <div className="flex justify-between items-start mb-1">
                                                <h4 className="font-bold">{opt.label}</h4>
                                                {selectedOption === opt && <Check className="w-4 h-4 text-[var(--color-success)]" />}
                                            </div>
                                            <p className="text-xs text-[var(--text-secondary)]">{opt.description}</p>
                                            <div className="mt-2 flex flex-wrap gap-2">
                                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--glass-bg)] dark:bg-white/5 text-[var(--text-tertiary)]">
                                                    {opt.patch?.ops.length || 0} Changes
                                                </span>
                                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--glass-bg)] dark:bg-white/5 text-[var(--text-tertiary)]">
                                                    {opt.analysis?.total_hours || 0}h Total
                                                </span>
                                            </div>
                                            
                                            {opt.analysis?.unscheduled && Object.keys(opt.analysis.unscheduled).length > 0 && (
                                                <div className="mt-3 p-2 rounded-lg bg-amber-500/10 border border-amber-500/20">
                                                    <p className="text-[10px] text-amber-700 dark:text-amber-400 font-bold mb-1 flex items-center gap-1">
                                                        <AlertTriangle className="w-3 h-3" /> GAP ANALYSIS:
                                                    </p>
                                                    <div className="space-y-0.5">
                                                        {Object.entries(opt.analysis.unscheduled).map(([goal, mins]) => (
                                                            <div key={goal}>
                                                                <p className="text-[10px] text-amber-800/80 dark:text-amber-200/70">
                                                                    • {goal}: {mins}m unfilled
                                                                </p>
                                                                {opt.analysis?.unscheduled_reasons?.[goal]?.length ? (
                                                                    <p className="text-[9px] leading-snug pl-2.5 text-amber-800/55 dark:text-amber-200/45">
                                                                        {opt.analysis.unscheduled_reasons[goal].join(' · ')}
                                                                    </p>
                                                                ) : null}
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </button>
                                    ))}
                                </div>
                                <div className="flex gap-3 pt-2">
                                    <LiquidGlassButton variant="ghost" size="md" className="flex-1" onClick={() => setStep('mode')}>
                                        Back
                                    </LiquidGlassButton>
                                    <LiquidGlassButton variant="primary" size="md" className="flex-[2]" onClick={handleApply} disabled={!selectedOption || isApplying}>
                                        {isApplying ? (
                                            <span className="flex items-center gap-2">
                                                <Loader2 className="w-4 h-4 animate-spin" /> Applying…
                                            </span>
                                        ) : 'Apply Plan'}
                                    </LiquidGlassButton>
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </motion.div>
        </div>
    );
}

// Re-export fab for compatibility or update usage
export function PlanWeekFAB({ onClick }: { onClick: () => void }) {
    return (
        <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={onClick}
            className="fixed bottom-6 right-6 md:bottom-12 md:right-12 w-14 h-14 rounded-full bg-gradient-to-br from-[var(--color-primary)] to-[var(--color-future)] shadow-lg flex items-center justify-center z-40 hover:shadow-[var(--color-primary)]/40 transition-shadow"
        >
            <Sparkles className="w-6 h-6 text-white" />
        </motion.button>
    );
}
