'use client';

import { useEffect } from 'react';
import { fadeAway } from '@/lib/logo-journey';
import { mainAction, otherAction, PageMessage } from './page-message';

/** What Next.js gives an `error.tsx`. */
export interface PageError {
    error: Error & { digest?: string };
}

/** A page that broke. What went wrong is for the console, not for who reads this. */
export function BrokenPage({ error, className }: PageError & { className: string }) {
    useEffect(() => { console.error('[Page] It broke:', error); }, [error]);
    // The app may have been opening: then its logo still lies over this
    useEffect(() => { void fadeAway(); }, []);

    return (
        <PageMessage title="Something went wrong on this page." className={className}>
            {/* Loaded anew: what broke it may still be in memory, and `reset` would only draw that again */}
            <button type="button" onClick={() => location.reload()} className={mainAction}>Try again</button>
            {/* A link and not <Link>, for the same reason */}
            <a href="/app" className={otherAction}>Go to Home</a>
        </PageMessage>
    );
}
