import { NoTimelineSkeleton } from '@/components/history/no-timeline';
import { RouteSkeleton } from '@/components/ui/handoff';

export default function Loading() {
    return <RouteSkeleton what="this day" className="h-full"><NoTimelineSkeleton /></RouteSkeleton>;
}
