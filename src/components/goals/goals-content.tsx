'use client';

import type { ComponentProps, ReactNode } from 'react';
import { Anchor, Plus } from 'lucide-react';
import { GoalSection } from '@/components/goals/goal-section';
import { GlassButton } from '@/components/ui/glass-button';
import type { Goal } from '@/types/database';

const PILLARS = [
    { id: 'mind', label: 'Mind', color: 'var(--color-mind)' },
    { id: 'body', label: 'Body', color: 'var(--color-body)' },
    { id: 'craft', label: 'Craft', color: 'var(--color-craft)' },
];

interface GoalsContentProps extends Pick<ComponentProps<typeof GoalSection>, 'onUpdate' | 'onDelete' | 'onOpenStrategy'> {
    goals: Goal[];
    /** The card with the daily load, at the top. */
    load: ReactNode;
    onAdd: () => void;
}

/** The goals, once they are there. It loads and changes nothing itself: the preview in the menu shows it too. */
export function GoalsContent({ goals, load, onAdd, onUpdate, onDelete, onOpenStrategy }: GoalsContentProps) {
    return (
        <>
            {/* 2. Reality Capacity Gauge */}
            {load}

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
                            onUpdate={onUpdate}
                            onDelete={onDelete}
                            onOpenStrategy={onOpenStrategy}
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
                    <GlassButton variant="primary" className="mt-4" onClick={onAdd}>
                        <Plus className="w-4 h-4 mr-2" /> Add your first goal
                    </GlassButton>
                </div>
            )}
        </>
    );
}
