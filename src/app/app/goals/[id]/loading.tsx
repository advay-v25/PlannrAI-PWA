import { GoalViewSkeleton } from '@/components/goals/goal-view';
import { RouteSkeleton } from '@/components/ui/handoff';

export default function Loading() {
    return <RouteSkeleton what="this goal"><GoalViewSkeleton /></RouteSkeleton>;
}
