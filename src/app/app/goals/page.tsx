'use client';

import { useState, useEffect } from 'react';
import { AnimatePresence } from 'framer-motion';
import {
    Plus,
    MoreVertical,
    Anchor,
    Brain,
    Dumbbell,
    Briefcase,
    AlertTriangle,
    RefreshCw
} from 'lucide-react';
import { GlassButton } from '@/components/ui/glass-button';
import { Handoff } from '@/components/ui/handoff';
import { useGoalsManager } from '@/hooks/use-goals-manager';
import { GoalsFrame } from '@/components/goals/goals-frame';
import { GoalSection } from '@/components/goals/goal-section';
import { GoalsSkeleton, LoadCardSkeleton } from '@/components/goals/goals-skeleton';
import { LoadCard } from '@/components/goals/load-card';
import { GoalStrategyWizard } from '@/components/goals/goal-strategy-wizard';
import { AddGoalModal } from '@/components/goals/add-goal-modal';
import type { Goal } from '@/types/database';
import { isPreviewEnabled } from '@/lib/featureFlags';

export default function GoalsPage() {
    const { goals, capacity, hasLoaded, updateGoal, deleteGoal, fetchGoals, loadError } = useGoalsManager();

    // Fetch goals on mount
    useEffect(() => {
        fetchGoals();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Feature Flags / UI State
    const [isAdding, setIsAdding] = useState(false);
    const [selectedGoalForStrategy, setSelectedGoalForStrategy] = useState<Goal | null>(null);

    // Categories Configuration
    const PILLARS = [
        { id: 'mind', label: 'Mind', icon: Brain, color: 'var(--color-mind)' },
        { id: 'body', label: 'Body', icon: Dumbbell, color: 'var(--color-body)' },
        { id: 'craft', label: 'Craft', icon: Briefcase, color: 'var(--color-craft)' },
    ];

    return (
        <GoalsFrame
            action={
                <GlassButton variant="primary" onClick={() => setIsAdding(true)}>
                    <Plus className="w-4 h-4 mr-2" /> New Goal
                </GlassButton>
            }
        >
            <Handoff
                isLoading={!goals.length && !hasLoaded}
                hasFailed={!!loadError}
                onRetry={fetchGoals}
                what="your goals"
                layerClassName="space-y-6 max-md:space-y-2.5"
                skeleton={<GoalsSkeleton />}
                problem={loadError && <GoalsProblem error={loadError} onRetry={fetchGoals} />}
            >
                {() => (<>
                    {/* 2. Reality Capacity Gauge */}
                    <Handoff isLoading={!capacity && !hasLoaded} hasFailed={!!loadError} onRetry={fetchGoals} what="your daily load" skeleton={<LoadCardSkeleton />}>
                        {() => <LoadCard capacity={capacity} />}
                    </Handoff>

                    {/* 3. Pillars Grid */}
                    <div className="space-y-6 max-md:space-y-2.5">
                        {PILLARS.map((pillar) => {
                            const pillarGoals = goals.filter(g => g.category === pillar.id && g.status !== 'archived');
                            if (pillarGoals.length === 0) return null;

                            return (
                                <GoalSection
                                    key={pillar.id}
                                    label={pillar.label}
                                    color={pillar.color}
                                    goals={pillarGoals}
                                    onUpdate={updateGoal}
                                    onDelete={deleteGoal}
                                    onOpenStrategy={setSelectedGoalForStrategy}
                                />
                            );
                        })}
                    </div>

                    {/* Only once they have arrived, and there really are none */}
                    {goals.length === 0 && (
                        <div className="text-center py-10 md:py-20 flex flex-col items-center justify-center space-y-4">
                            <div className="w-16 h-16 rounded-full bg-[var(--glass-bg)] border border-[var(--glass-border)] flex items-center justify-center mb-2 shadow-inner">
                                <Anchor className="w-8 h-8 text-[var(--text-tertiary)]" />
                            </div>
                            <div>
                                <h3 className="text-xl font-bold text-[var(--text-primary)]">No goals set yet</h3>
                                <p className="text-sm text-[var(--text-secondary)] max-w-sm mt-2">
                                    Start by designing your ideal life. Set your first goal across Mind, Body, or Craft to establish your baseline.
                                </p>
                            </div>
                            <GlassButton variant="primary" className="mt-4" onClick={() => setIsAdding(true)}>
                                <Plus className="w-4 h-4 mr-2" /> Add your first goal
                            </GlassButton>
                        </div>
                    )}
                </>)}
            </Handoff>

            {/* Modals */}
            <AnimatePresence>
                {isAdding && (
                    <AddGoalModal
                        onClose={() => setIsAdding(false)}
                        onSuccess={() => fetchGoals()}
                    />
                )}
                {selectedGoalForStrategy && (
                    <GoalStrategyWizard
                        goal={selectedGoalForStrategy}
                        isOpen={!!selectedGoalForStrategy}
                        onClose={() => setSelectedGoalForStrategy(null)}
                        onStrategyApplied={(strategy) => {
                            updateGoal(selectedGoalForStrategy.id, { ai_strategy: strategy });
                        }}
                    />
                )}
            </AnimatePresence>
        </GoalsFrame>
    );
}

/**
 * §4: a LOAD FAILURE, kept visually distinct from an empty account.
 * "No goals set yet — add your first goal" after a failed fetch is the one message that must never
 * appear: the obvious response is to start recreating goals that already exist.
 */
function GoalsProblem({ error, onRetry }: { error: { message: string; rateLimited: boolean; retryAfter: number }; onRetry: () => void }) {
    return (
        <div className="mx-auto max-w-md text-center py-10 md:py-16 flex flex-col items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center">
                <AlertTriangle className="w-8 h-8 text-amber-700 dark:text-amber-400" />
            </div>
            <div>
                <h3 className="text-xl font-bold text-[var(--text-primary)]">
                    Couldn&apos;t load your goals
                </h3>
                <p className="text-sm text-[var(--text-secondary)] mt-2">
                    <strong>Your goals are safe</strong>{' '}
                    — this is a loading problem, not an empty
                    account. Don&apos;t re-create them.
                </p>
                <p className="text-xs text-[var(--text-muted)] mt-2 font-mono break-words">
                    {error.message}
                </p>
            </div>
            <GlassButton variant="primary" onClick={onRetry}>
                <RefreshCw className="w-4 h-4 mr-2" />
                {error.rateLimited && error.retryAfter
                    ? `Try again (wait ~${error.retryAfter}s)`
                    : 'Try again'}
            </GlassButton>
        </div>
    );
}
