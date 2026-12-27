'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { format, parseISO, isValid } from 'date-fns';
import { NoTimeline, NoTimelineSkeleton } from '@/components/history/no-timeline';
import { Handoff } from '@/components/ui/handoff';
import { PageBackground } from '@/components/ui/PageBackground';
import { apiClient } from '@/lib/api-client';

export default function HistoryDatePage() {
    const router = useRouter();
    const params = useParams();
    const dateParam = params?.date as string;
    
    const [loading, setLoading] = useState(true);
    const [hasData, setHasData] = useState(false);
    const [hasFailed, setHasFailed] = useState(false);
    
    // Parse and validate date
    const parsedDate = dateParam ? parseISO(dateParam) : null;
    const isValidDate = parsedDate && isValid(parsedDate);
    const displayDate = isValidDate ? format(parsedDate, 'MMMM do, yyyy') : 'Unknown Date';

    const load = useCallback(() => {
        if (!isValidDate) return;
        setHasFailed(false);

        // Attempt to fetch data for this specific date
        apiClient.get(`/api/home/summary?date=${dateParam}`)
            .then((res: any) => {
                if (res && res.schedule_blocks && res.schedule_blocks.length > 0) {
                    setHasData(true);
                }
                setLoading(false);
            })
            .catch(() => setHasFailed(true));
    }, [dateParam, isValidDate]);
    useEffect(load, [load]);

    return (
        <Handoff
            isLoading={loading && !!isValidDate}
            hasFailed={hasFailed}
            onRetry={load}
            what="this day"
            className="h-full"
            layerClassName="h-full flex flex-col"
            skeleton={<NoTimelineSkeleton />}
        >
            {() => !hasData || !isValidDate ? <NoTimeline displayDate={displayDate} onLeave={() => router.push('/app')} /> : (
                // In a full implementation, you would render the historical dashboard layout here.
                // For now, we redirect them back to home or show a placeholder.
                    <div className="flex-1 h-full flex flex-col items-center justify-center p-6 text-center">
                        <PageBackground variant="aurora" intensity="strong" />
                        <h1 className="text-2xl font-bold text-[var(--text-primary)] dark:text-white mb-4">Historical Data for {displayDate}</h1>
                        <p className="text-[var(--text-secondary)] mb-6">Historical view is currently under construction.</p>
                        <button
                            onClick={() => router.push('/app')}
                            className="px-6 py-3 bg-[var(--color-primary)] text-[var(--text-primary)] dark:text-white font-bold rounded-xl"
                        >
                            Return to Dashboard
                        </button>
                    </div>
            )}
        </Handoff>
    );
}
