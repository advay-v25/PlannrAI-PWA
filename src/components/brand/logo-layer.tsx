'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { LoadProblem } from '@/components/ui/handoff';
import { useMounted } from '@/hooks/use-mounted';
import { stayHere } from '@/lib/broken-load';
import { askAgain, fadeAway, reached, resetJourney, setLayer, useJourney } from '@/lib/logo-journey';
import { LogoCore } from './logo-core';

/** The pages that come out of the logo themselves. */
const LANDS = ['/app', '/login'];

/**
 * The logo that stays on the screen while one page makes way for another: src/lib/logo-journey.ts. In the root layout,
 * so that it outlives both. When the app itself is opened, the first HTML has it already, before anything of the app.
 */
export function LogoLayer() {
    const pathname = usePathname();
    const root = useRef<HTMLDivElement>(null);
    // How this page was opened. Going to Home later is not opening the app.
    const [isOpening] = useState(pathname === '/app');
    const { phase, problem } = useJourney();
    const isWaiting = useMounted() ? phase === 'waiting' : isOpening;

    useLayoutEffect(() => {
        setLayer(root.current);
        return () => setLayer(null);
    }, []);

    useEffect(() => { reached(pathname); if (!LANDS.includes(pathname) && !askAgain(pathname)) void fadeAway(); }, [pathname]);

    // "Back" can bring a page out of the browser's memory as it was: gone into the logo
    useEffect(() => {
        const onShow = (e: PageTransitionEvent) => { if (e.persisted) { stayHere(); resetJourney(); } };
        window.addEventListener('pageshow', onShow);
        return () => window.removeEventListener('pageshow', onShow);
    }, []);

    return (
        <div ref={root} data-state={isOpening ? 'waiting' : 'idle'} className={isOpening ? 'logo-layer is-breathing' : 'logo-layer'} suppressHydrationWarning>
            <div className="logo-ground" />
            <div className="logo-body">
                <div className="logo-breath"><LogoCore kind="both" /></div>
                <div aria-hidden="true" className="logo-ring" />
            </div>
            {/* Something is going on: a light that circles the logo. Beside the logo and not in it, so that it never travels. */}
            <div aria-hidden="true" className="logo-track" data-over={problem?.isOver || undefined}><div className="logo-turn"><div className="logo-tail" /><div className="logo-light" /></div></div>
            {isWaiting && (
                <div className="logo-note">
                    {problem ? <LoadProblem text={problem.text} onRetry={problem.onRetry} /> : <span role="status" className="sr-only">Loading</span>}
                </div>
            )}
        </div>
    );
}
