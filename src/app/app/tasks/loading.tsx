import { BoardSkeleton } from '@/components/todos/MindspaceBoard';
import { MindspaceFrame } from '@/components/todos/MindspaceFrame';
import { RouteSkeleton } from '@/components/ui/handoff';

export default function Loading() {
    return <MindspaceFrame><RouteSkeleton what="your notes" className="h-full min-h-0 grid-rows-[minmax(0,1fr)]"><BoardSkeleton /></RouteSkeleton></MindspaceFrame>;
}
