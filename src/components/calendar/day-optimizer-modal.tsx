'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { newBlocksOf, PlanPreview } from './plan-preview';
import { motion, AnimatePresence } from 'framer-motion';
import { useEscape } from '@/hooks/use-escape';
import { Handoff, LoadProblem } from '@/components/ui/handoff';
import { Blank } from '@/components/ui/skeleton';
import { LiquidGlassButton } from '@/components/ui/liquid-glass-button';
import { Sparkles, ArrowRight, Check, X, Battery, Activity, Clock, Zap, AlertTriangle } from 'lucide-react';
import { format } from 'date-fns';
import type { Patch } from '@/lib/ai/schemas';

export interface CalendarOption {
    id: string;
    label: string;
    description: string;
    tradeoff: string;
    patch: Patch;
}

interface DayOptimizerProps {
    date: Date;
    onClose: () => void;
    onApply: (option: CalendarOption) => void;
    optimizeDay: (focus?: string) => Promise<any>;
}

const LOADING_TEXTS = [
    "Reading constraints & commitments...",
    "Analyzing flow state & energy arc...",
    "Generating optimized blocks...",
    "Finalizing schedule options..."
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
            <div className={`p-2 rounded-lg ${selectedMode === mode ? 'bg-[var(--color-primary-fill)] text-white' : 'bg-[var(--glass-bg)] dark:bg-white/10 text-[var(--text-tertiary)]'}`}>
                <Icon className="w-5 h-5" />
            </div>
            <span className="font-bold capitalize">{title}</span>
        </div>
        <p className="text-sm text-[var(--text-secondary)]">{desc}</p>
    </button>
);

export function DayOptimizerModal({ date, onClose, onApply, optimizeDay }: DayOptimizerProps) {
    useEscape(onClose);
    const [step, setStep] = useState<'mode' | 'analyzing' | 'review'>('mode');
    const [selectedMode, setSelectedMode] = useState<'balanced' | 'momentum' | 'recovery'>('balanced');
    const [result, setResult] = useState<any>(null);
    const [selectedOption, setSelectedOption] = useState<CalendarOption | null>(null);

    // Stable refs to avoid re-firing the effect when parent re-renders
    const optimizeDayRef = useRef(optimizeDay);
    const onCloseRef = useRef(onClose);
    useEffect(() => {
        optimizeDayRef.current = optimizeDay;
        onCloseRef.current = onClose;
    });

    const [loadingStage, setLoadingStage] = useState(0);

    useEffect(() => {
        if (step !== 'analyzing') return;
        const interval = setInterval(() => {
            setLoadingStage(prev => (prev + 1) % LOADING_TEXTS.length);
        }, 4000);
        return () => clearInterval(interval);
    }, [step]);

    const handleGenerate = async () => {
        setStep('analyzing');
        try {
            const res = await optimizeDayRef.current(selectedMode);
            if (res) {
                setResult(res);
                if (res.options && res.options.length > 0) {
                    setSelectedOption(res.options[0]);
                }
                setStep('review');
            } else {
                onCloseRef.current();
            }
        } catch (err: any) {
            console.error("Optimization failed", err);
            onCloseRef.current();
        }
    };

    const handleApply = async () => {
        if (selectedOption) {
            onApply(selectedOption);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 max-md:p-3 bg-black/60 backdrop-blur-xl" onClick={onClose}>
            <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="w-full max-w-lg max-md:max-h-full max-md:overflow-y-auto short:max-h-full short:overflow-y-auto max-md:rounded-2xl"
                onClick={e => e.stopPropagation()}
            >
                <div className="glass-panel-elevated is-window p-6 max-md:p-4 space-y-6 max-md:space-y-4 rounded-2xl">

                    {/* Header */}
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-[var(--color-primary)]/20 flex items-center justify-center">
                                <Sparkles className="w-5 h-5 text-[var(--color-primary)]" />
                            </div>
                            <div>
                                <h3 className="font-bold text-lg">Day Architect</h3>
                                <p className="text-xs text-[var(--text-tertiary)]">AI Performance Coach</p>
                            </div>
                        </div>
                        <button aria-label="Close" onClick={onClose} className="p-2 hover:bg-[var(--glass-bg)] dark:hover:bg-white/10 rounded-lg">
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
                                    How do you want to optimize today?
                                </p>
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
                                        desc="Maximize output. Tighten the schedule and push harder."
                                    />
                                    <ModeCard
                                        mode="recovery"
                                        selectedMode={selectedMode}
                                        onSelect={setSelectedMode}
                                        icon={Battery}
                                        title="Recovery Mode"
                                        desc="Reduce overwhelm. Focus on essentials and active recovery."
                                    />
                                </div>
                                <LiquidGlassButton variant="primary" size="md" className="w-full mt-4" onClick={handleGenerate}>
                                    Optimize Schedule <ArrowRight className="w-4 h-4 ml-2" />
                                </LiquidGlassButton>
                            </motion.div>
                        )}

                        {step === 'analyzing' && (
                            <motion.div
                                key="analyzing"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="text-center space-y-4"
                            >
                                <motion.p 
                                    key={loadingStage}
                                    initial={{ opacity: 0, y: 5 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -5 }}
                                    className="busy-text text-sm font-medium"
                                >
                                    {LOADING_TEXTS[loadingStage]}
                                </motion.p>
                                <Handoff isLoading what="your plan" skeleton={<Blank className="text-left"><Review {...STAND_IN} /></Blank>} problem={<LoadProblem text="Your plan takes longer than usual. It is still being made." />}>{() => null}</Handoff>
                            </motion.div>
                        )}

                        {step === 'review' && result && (
                            <motion.div 
                                key="review"
                                initial={{ opacity: 0, x: 20 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: -20 }}
                                className="space-y-6"
                            >

                                <Review result={result} selected={selectedOption} onSelect={setSelectedOption} onBack={() => setStep('mode')} onApply={handleApply} />
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </motion.div>
        </div>
    );
}

interface ReviewProps {
    result: any;
    selected: CalendarOption | null;
    onSelect: (option: CalendarOption) => void;
    onBack: () => void;
    onApply: () => void;
}

/** What there is to choose from. */
function Review({ result, selected, onSelect, onBack, onApply }: ReviewProps) {
    const added = useMemo(() => newBlocksOf(selected), [selected]);
    return (
        <div className="space-y-6">
            {/* Analysis Cards */}
            {result.analysis && (
                <div className="grid grid-cols-2 gap-3">
                    <div className={`glass-panel p-4 rounded-xl border-l-4 ${result.analysis.schedule_health === 'balanced' ? 'border-green-400' : 'border-orange-400'}`}>
                        <p className="text-xs uppercase text-[var(--text-tertiary)] mb-1">Health</p>
                        <p className="font-bold capitalize">{result.analysis.schedule_health}</p>
                    </div>
                    <div className="glass-panel p-4 rounded-xl border-l-4 border-blue-400">
                        <p className="text-xs uppercase text-[var(--text-tertiary)] mb-1">Energy State</p>
                        <p className="font-bold">{result.analysis.energy_state}</p>
                    </div>
                </div>
            )}

            {/* Warnings Alert */}
            {result.warnings && result.warnings.length > 0 && (
                <div className="flex items-center gap-3 p-3 rounded-lg bg-orange-500/10 border border-orange-500/20">
                    <AlertTriangle className="w-4 h-4 text-orange-500 shrink-0" />
                    <p className="text-xs text-orange-200">
                        {result.warnings.join(' ')}
                    </p>
                </div>
            )}

            {/* Selection Options */}
            <div className="space-y-4">
                <p className="text-sm text-[var(--text-secondary)]">
                    Choose an optimization strategy:
                </p>
                <div className="space-y-3 max-h-[300px] overflow-y-auto custom-scrollbar">
                    {result.options?.map((opt: CalendarOption, i: number) => (
                        <button
                            key={i}
                            onClick={() => onSelect(opt)}
                            className={`w-full p-4 rounded-xl text-left transition-all duration-300 hover:scale-[1.02] ${selected?.id === opt.id
                                ? 'glass-panel bg-[var(--color-success)]/10 border-[var(--color-success)] shadow-lg shadow-[var(--color-success)]/10'
                                : 'glass-panel hover:bg-[var(--glass-bg-hover)] dark:hover:bg-white/[0.08] hover:border-[var(--color-primary)]/20 dark:hover:border-white/[0.15]'
                                }`}
                        >
                            <div className="flex justify-between items-start mb-1">
                                <h4 className="font-bold">{opt.label}</h4>
                                {selected?.id === opt.id && <Check className="w-4 h-4 text-[var(--color-success)]" />}
                            </div>
                            <p className="text-xs text-[var(--text-secondary)] mb-2">{opt.description}</p>
                            <p className="text-[10px] text-[var(--text-tertiary)] italic">Tradeoff: {opt.tradeoff}</p>
                            <div className="mt-2 flex gap-2">
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--glass-bg)] dark:bg-white/5 text-[var(--text-tertiary)]">
                                    {opt.patch?.ops?.length || 0} Block Changes
                                </span>
                            </div>
                        </button>
                    ))}
                </div>
            </div>

            {/* A whole new day says what stays. A change to the day only lists its changes above */}
            {result.stays && <PlanPreview stays={result.stays} added={added} />}

            {/* Action Buttons */}
            <div className="flex gap-3 pt-2">
                <LiquidGlassButton variant="ghost" size="md" className="flex-1" onClick={onBack}>
                    Back
                </LiquidGlassButton>
                <LiquidGlassButton variant="primary" size="md" className="flex-[2]" onClick={onApply} disabled={!selected}>
                    <Check className="w-4 h-4 mr-2" />
                    Apply Strategy
                </LiquidGlassButton>
            </div>
        </div>
    );
}

const nothing = () => {};
/** Nobody sees this: only its shape. */
const STAND_IN: ReviewProps = {
    result: {
        analysis: { schedule_health: 'balanced', energy_state: 'Medium' },
        options: ['Protect the evening', 'Work ahead'].map((label, i) => ({
            id: `${i}`, label, description: 'Moves two blocks to a quieter time and leaves the rest as it is.', tradeoff: 'One later finish', patch: { ops: [] },
        })),
    },
    selected: null, onSelect: nothing, onBack: nothing, onApply: nothing,
};
