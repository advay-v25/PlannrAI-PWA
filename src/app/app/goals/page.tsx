'use client';

import { useState, useEffect } from 'react';
import { AnimatePresence } from 'framer-motion';
import {
    Plus,
    AlertTriangle,
    RefreshCw
} from 'lucide-react';
import { GlassButton } from '@/components/ui/glass-button';
import { Handoff } from '@/components/ui/handoff';
import { useGoalsManager } from '@/hooks/use-goals-manager';
import { GoalsContent } from '@/components/goals/goals-content';
import { GoalsFrame } from '@/components/goals/goals-frame';
import { GoalsSkeleton, LoadCardSkeleton } from '@/components/goals/goals-skeleton';
import { LoadCard } from '@/components/goals/load-card';
import { GoalStrategyWizard } from '@/components/goals/goal-strategy-wizard';
import { AddGoalModal } from '@/components/goals/add-goal-modal';
import type { Goal } from '@/types/database';

export default function GoalsPage() {
    const { goals, capacity, hasLoaded, updateGoal, deleteGoal, fetchGoals, loadError } = useGoalsManager();

    // Fetch goals on mount
    useEffect(() => {
        fetchGoals();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const [isAdding, setIsAdding] = useState(false);
    const [selectedGoalForStrategy, setSelectedGoalForStrategy] = useState<Goal | null>(null);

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
                {() => (
                    <GoalsContent
                        goals={goals}
                        load={
                            <Handoff isLoading={!capacity && !hasLoaded} hasFailed={!!loadError} onRetry={fetchGoals} what="your daily load" skeleton={<LoadCardSkeleton />}>
                                {() => <LoadCard capacity={capacity} />}
                            </Handoff>
                        }
                        onAdd={() => setIsAdding(true)}
                        onUpdate={updateGoal}
                        onDelete={deleteGoal}
                        onOpenStrategy={setSelectedGoalForStrategy}
                    />
                )}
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
