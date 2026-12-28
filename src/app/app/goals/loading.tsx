import { Plus } from 'lucide-react';
import { GoalsFrame } from '@/components/goals/goals-frame';
import { GoalsSkeleton } from '@/components/goals/goals-skeleton';
import { GlassButton } from '@/components/ui/glass-button';
import { RouteSkeleton } from '@/components/ui/handoff';

export default function Loading() {
    return (
        <GoalsFrame action={<GlassButton variant="primary" disabled><Plus className="w-4 h-4 mr-2" /> New Goal</GlassButton>}>
            <RouteSkeleton what="your goals"><GoalsSkeleton /></RouteSkeleton>
        </GoalsFrame>
    );
}
