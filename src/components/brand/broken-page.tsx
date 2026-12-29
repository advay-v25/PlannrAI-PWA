'use client';

import { useEffect } from 'react';
import { fadeAway } from '@/lib/logo-journey';
import { mainAction, otherAction, PageMessage } from './page-message';

/** What Next.js gives an `error.tsx`. */
export interface PageError {
    error: Error & { digest?: string };
    /** Asks the server again as well, unlike `reset`. */
    unstable_retry: () => void;
}

/** A page that broke. What went wrong is for the console, not for who reads this. */
export function BrokenPage({ error, unstable_retry, className }: PageError & { className: string }) {
    useEffect(() => { console.error('[Page] It broke:', error); }, [error]);
    // The app may have been opening: then its logo still lies over this
    useEffect(() => { void fadeAway(); }, []);

    return (
        <PageMessage title="Something went wrong on this page." className={className}>
            <button type="button" onClick={() => unstable_retry()} className={mainAction}>Try again</button>
            {/* Loaded anew: it may be Home itself that broke, or something that stays in memory */}
            <a href="/app" className={otherAction}>Go to Home</a>
        </PageMessage>
    );
}
