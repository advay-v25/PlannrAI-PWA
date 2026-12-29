import { ReviewTabs } from '@/components/daily-review/review-tabs';
import { AnalyzingWeek } from '@/components/weekly-review/analyzing-week';

export default function Loading() {
    return (
        <div className="w-full min-h-full relative overflow-x-hidden max-md:overflow-x-clip">
            <div className="relative z-0 max-w-3xl mx-auto px-3.5 pt-2 pb-3.5 md:p-6 md:pb-20 flex flex-col h-full">
                <ReviewTabs active="week" />
                <AnalyzingWeek message="Gathering your weekly data..." />
            </div>
        </div>
    );
}
