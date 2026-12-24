'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DailyReviewStatus } from '@/app/api/daily-review/status/route';
import { apiClient } from '@/lib/api-client';
import { AWAY_MS, cameFromInside, forgetPutOff, isPutOff, putOff } from '@/lib/daily-review/not-now';
import { lastOpened } from '@/lib/daily-review/opened';
import { useAppEvent } from '@/lib/events';
import { useUserStore } from '@/stores';

/** Is yesterday's review waiting, and was it put off? Asked each time the app is opened. */
export function useDailyReview() {
    const [status, setStatus] = useState<DailyReviewStatus | null>(null);
    const [isKnown, setIsKnown] = useState(false);
    const [notNow, setNotNow] = useState('');
    const [openedHere, setOpenedHere] = useState('');
    // The profile is live, so this also hears of another device
    const openedElsewhere = useUserStore(state => lastOpened(state.profile?.bio_data));

    const refresh = useCallback(() => apiClient.get<DailyReviewStatus>('/api/daily-review/status').then(
        res => {
            setStatus(res);
            if (isPutOff(res)) setNotNow(res.date);
        },
        error => console.warn('[DailyReview] No status, so no prompt:', error),
    ).finally(() => setIsKnown(true)), []);

    useEffect(() => {
        const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
        if (!cameFromInside(navigation?.type, document.referrer, location.origin)) forgetPutOff();
        void refresh();
    }, [refresh]);

    const isWaiting = !!status?.waiting && status.date > openedHere && status.date > openedElsewhere;

    const waiting = useRef(isWaiting);
    useEffect(() => { waiting.current = isWaiting; }, [isWaiting]);
    useEffect(() => {
        let leftAt: number | null = null;
        const onChange = () => {
            if (document.visibilityState === 'hidden') {
                leftAt = Date.now();
                return;
            }
            const isOpening = leftAt !== null && Date.now() - leftAt >= AWAY_MS;
            leftAt = null;
            if (isOpening) forgetPutOff();
            // While it waits: it may have been opened in another tab. "Not now" ends after the
            // answer, so the card does not come back about a day that is no longer due.
            if (isOpening || waiting.current) void refresh().then(() => { if (isOpening) setNotNow(''); });
        };
        document.addEventListener('visibilitychange', onChange);
        return () => document.removeEventListener('visibilitychange', onChange);
    }, [refresh]);

    useAppEvent('daily-review-opened', useCallback(({ date }: { date: string }) => setOpenedHere(date), []));

    return {
        /** False until the server has answered or could not. */
        isKnown,
        isWaiting,
        isPutOff: !!status && notNow === status.date,
        line: status?.line ?? '',
        putOff: () => {
            if (!status) return;
            putOff(status);
            setNotNow(status.date);
        },
    };
}
