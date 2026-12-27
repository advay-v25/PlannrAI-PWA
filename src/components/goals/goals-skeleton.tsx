'use client';

import { Blank } from '@/components/ui/skeleton';
import type { GoalCapacity } from '@/hooks/use-goals-manager';
import type { Goal } from '@/types/database';
import { GoalSection } from './goal-section';
import { LoadCard } from './load-card';

/** Nobody sees this: only the shape of it. */
export const STAND_IN_GOAL = {
    id: 'stand-in', title: 'Prepare for exams', category: 'mind', status: 'active', importance: 'medium',
    weekly_target_minutes: 420, days_per_week: 7, minutes_per_day: 60, total_completed_minutes: 0, energy_demand: 'medium',
} as unknown as Goal;

const CAPACITY: GoalCapacity = {
    total_minutes: 480, used_minutes: 120, available_minutes: 360, load_percentage: 25, over_by_min_per_day: 0,
    busiest_day: { label: 'Tuesday', planned_minutes: 150, free_minutes: 480, is_over: false },
};
const nothing = () => {};

export const LoadCardSkeleton = () => <Blank><LoadCard capacity={CAPACITY} /></Blank>;

export function GoalsSkeleton() {
    return (
        <Blank className="space-y-6 max-md:space-y-2.5">
            <LoadCard capacity={CAPACITY} />
            <div className="space-y-6 max-md:space-y-2.5">
                {[['Mind', 2], ['Body', 1], ['Craft', 1]].map(([label, count]) => (
                    <GoalSection
                        key={label}
                        label={String(label)}
                        color="transparent"
                        goals={Array.from({ length: Number(count) }, (_, i) => ({ ...STAND_IN_GOAL, id: `${label}-${i}` }))}
                        onUpdate={nothing}
                        onDelete={nothing}
                        onOpenStrategy={nothing}
                    />
                ))}
            </div>
        </Blank>
    );
}
