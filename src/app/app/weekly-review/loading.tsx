'use client';

import { useLoad } from '@/components/ui/handoff';
import { AnalyzingWeek } from '@/components/weekly-review/analyzing-week';
import { ReviewFrame } from '@/components/weekly-review/review-frame';
import { ReviewParts } from '@/components/weekly-review/review-parts';

/** The same as the page while it has no numbers, which goes on from here. */
export default function Loading() {
    const { phase } = useLoad(true, false);
    return (
        <ReviewFrame phase={phase}>
            <ReviewParts part={phase === 'quiet' ? null : 'loading'}><AnalyzingWeek /></ReviewParts>
        </ReviewFrame>
    );
}
