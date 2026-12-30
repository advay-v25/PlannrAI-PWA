'use client';

import { useEffect, useState } from 'react';
import { isWorthAnother, noteError, startPageOver } from '@/lib/broken-load';
import { fadeAway } from '@/lib/logo-journey';
import { mainAction, otherAction, PageMessage } from './page-message';

/** What Next.js gives an `error.tsx`. */
export interface PageError {
    error: Error & { digest?: string };
}

/**
 * A page that broke. If it was only a file that did not arrive, or if the logo still lies over it, it is loaded anew by
 * itself, once. After that it says so. What went wrong is for the console, not for who reads this.
 */
export function BrokenPage({ error, className }: PageError & { className: string }) {
    const [isTrying, setIsTrying] = useState(() => isWorthAnother(error));
    useEffect(() => {
        noteError(error);
        if (isTrying && !startPageOver()) setIsTrying(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [error]);
    // The app may have been opening: then its logo still lies over this
    useEffect(() => { if (!isTrying) void fadeAway(); }, [isTrying]);

    if (isTrying) return <div className={className} role="status"><span className="sr-only">Loading</span></div>;
    return (
        <PageMessage title="Something went wrong on this page." className={className}>
            {/* Loaded anew: what broke it may still be in memory, and `reset` would only draw that again */}
            <button type="button" onClick={() => location.reload()} className={mainAction}>Try again</button>
            {/* A link and not <Link>, for the same reason */}
            <a href="/app" className={otherAction}>Go to Home</a>
        </PageMessage>
    );
}
