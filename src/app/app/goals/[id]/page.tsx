'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Target } from 'lucide-react';
import { GlassButton } from '@/components/ui/glass-button';
import { useGoalsManager } from '@/hooks/use-goals-manager';
import { GoalView, GoalViewSkeleton } from '@/components/goals/goal-view';
import { Handoff } from '@/components/ui/handoff';
import type { Goal } from '@/types/database';

export default function GoalDetailPage() {
    const params = useParams();
    const router = useRouter();
    const { goals, hasLoaded, loadError, fetchGoals, updateGoal } = useGoalsManager();
    const [strategy, setStrategy] = useState<{ of: Goal; value: Goal['ai_strategy'] } | null>(null);

    useEffect(() => {
        if (!goals.length && !hasLoaded) {
            fetchGoals();
        }
    }, [goals.length, hasLoaded, fetchGoals]);

    const found = params.id ? goals.find(g => g.id === params.id) : undefined;
    // Goals have loaded but this id isn't among them: a deleted goal or a stale
    // link. Without this, the page showed "Loading Goal Physics..." forever.
    const notFound = !!params.id && (goals.length > 0 || hasLoaded) && !found;
    // A new strategy shows at once, until the goals are loaded again
    const goal = found && strategy?.of === found ? { ...found, ai_strategy: strategy.value } : found;

    if (notFound) return (
        <div className="flex flex-col justify-center items-center py-10 md:py-20 gap-4 text-center">
            <Target className="w-8 h-8 text-[var(--text-tertiary)]" />
            <div>
                <p className="text-[var(--text-primary)] font-semibold">Goal not found</p>
                <p className="text-[var(--text-tertiary)] text-sm mt-1">It may have been deleted, or the link is incorrect.</p>
            </div>
            <GlassButton onClick={() => router.push('/app/goals')}>Back to Goals</GlassButton>
        </div>
    );

    return (
        <Handoff isLoading={!goal} hasFailed={!!loadError} onRetry={fetchGoals} what="this goal" skeleton={<GoalViewSkeleton />}>
            {() => goal && (
                <GoalView
                    goal={goal}
                    onBack={() => router.back()}
                    onSave={async data => { await updateGoal(goal.id, data); }}
                    onStrategy={value => { if (found) setStrategy({ of: found, value }); }}
                />
            )}
        </Handoff>
    );
}
