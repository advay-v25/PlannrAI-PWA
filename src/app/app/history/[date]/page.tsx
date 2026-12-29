'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { format } from 'date-fns';
import { NoTimeline, NoTimelineSkeleton } from '@/components/history/no-timeline';
import { Handoff } from '@/components/ui/handoff';
import { apiClient } from '@/lib/api-client';
import { dayInAddress } from '@/lib/calendar/day-in-address';

export default function HistoryDatePage() {
    const router = useRouter();
    const params = useParams();
    const dateParam = params?.date as string;
    
    const [loading, setLoading] = useState(true);
    const [hasFailed, setHasFailed] = useState(false);
    
    // Parse and validate date
    const parsedDate = dayInAddress(dateParam);
    const isValidDate = !!parsedDate;
    const displayDate = parsedDate ? format(parsedDate, 'MMMM do, yyyy') : 'Unknown Date';

    const load = useCallback(() => {
        if (!isValidDate) return;
        setHasFailed(false);

        // Attempt to fetch data for this specific date
        apiClient.get(`/api/home/summary?date=${dateParam}`)
            .then((res: any) => {
                // The calendar shows the day. Until it is there, this keeps loading
                if (res?.schedule_blocks?.length > 0) router.replace(`/app/calendar?date=${dateParam}`);
                else setLoading(false);
            })
            .catch(() => setHasFailed(true));
    }, [dateParam, isValidDate, router]);
    useEffect(load, [load]);

    return (
        <Handoff
            isLoading={loading && isValidDate}
            hasFailed={hasFailed}
            onRetry={load}
            what="this day"
            className="h-full"
            layerClassName="h-full flex flex-col"
            skeleton={<NoTimelineSkeleton />}
        >
            {() => <NoTimeline displayDate={displayDate} onLeave={() => router.push('/app')} />}
        </Handoff>
    );
}
