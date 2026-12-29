import { DailyReviewFrame, DaySkeleton } from '@/components/daily-review/daily-review';
import { RouteSkeleton } from '@/components/ui/handoff';

export default function Loading() {
    return <DailyReviewFrame><RouteSkeleton what="your review"><DaySkeleton /></RouteSkeleton></DailyReviewFrame>;
}
