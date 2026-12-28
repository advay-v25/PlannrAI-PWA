'use client';

import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { GoalCard } from '@/components/goals/goal-card';
import { keepPlaces, mostImportantGoalsFirst } from '@/lib/goals/importance';
import type { Goal } from '@/types/database';

interface GoalSectionProps {
    label: string;
    color: string;
    goals: Goal[];
    onUpdate: (id: string, updates: Partial<Goal>) => void;
    onDelete: (id: string) => void;
    onOpenStrategy: (goal: Goal) => void;
}

/** Mind, Body or Craft, the most important goals first. While a card is open, all of them stay where they are. */
export function GoalSection({ label, color, goals, onUpdate, onDelete, onOpenStrategy }: GoalSectionProps) {
    const reduceMotion = useReducedMotion();
    const [openIds, setOpenIds] = useState<string[]>([]);
    /** The order on the screen, for when a card is open. */
    const [places, setPlaces] = useState<string[]>([]);

    const shown = openIds.length > 0 ? keepPlaces(goals, places) : mostImportantGoalsFirst(goals);
    const order = shown.map(g => g.id);
    if (order.join() !== places.join()) setPlaces(order);

    return (
        <section className="space-y-6 pt-4 max-md:space-y-2 max-md:pt-2">
            <div className="flex items-center gap-4 px-1">
                <h2 className="text-3xl max-md:text-[17px] max-md:leading-6 font-bold capitalize text-[var(--text-primary)]">{label}</h2>
                <div className="h-px flex-1 bg-[var(--glass-border)]" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-md:gap-2.5">
                {shown.map(goal => (
                    // Slides to its new place, and only when the order changes: not when a card opens
                    <motion.div key={goal.id} className="grid" layout={reduceMotion ? false : 'position'} layoutDependency={order.join()}>
                        <GoalCard
                            goal={goal}
                            onUpdate={onUpdate}
                            onDelete={onDelete}
                            onOpenStrategy={onOpenStrategy}
                            pillarColor={color}
                            onOpenChange={(id, isOpen) => setOpenIds(ids => (isOpen ? [...ids.filter(x => x !== id), id] : ids.filter(x => x !== id)))}
                        />
                    </motion.div>
                ))}
            </div>
        </section>
    );
}
