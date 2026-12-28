import { DaySkeleton } from '@/components/daily-review/daily-review';
import { RouteSkeleton } from '@/components/ui/handoff';

export default function Loading() {
    return <RouteSkeleton what="your review"><DaySkeleton /></RouteSkeleton>;
}
