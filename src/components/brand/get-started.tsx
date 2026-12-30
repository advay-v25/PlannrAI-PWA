'use client';

import { useEffect, type MouseEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { LiquidGlassButton } from '@/components/ui/liquid-glass-button';
import { expect, holdStill, isFirstTime, isUnderWay, leaveInto, rememberAccount } from '@/lib/logo-journey';
import { onScreen } from '@/lib/logo-motion';

/** Whether this browser has a session. The server decides on /app whether it still counts, and sends on to /login if not. */
export const hasSession = (cookies: string) => /(?:^|; )sb-[^=]*-auth-token(?:\.\d+)?=./.test(cookies);

/** Where the way into the app begins. */
export const startFor = (cookies: string) => (hasSession(cookies) ? '/app' : '/login');

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];

/** Both buttons of the front page: everything on the screen goes into the logo, and what comes next comes out of it. */
export function GetStarted({ className, children }: { className?: string; children: ReactNode }) {
    const router = useRouter();
    useEffect(() => {
        const to = startFor(document.cookie);
        // The answer may be the way to the sign-in, and is kept
        if (to === '/app') rememberAccount();
        router.prefetch(to);
    }, [router]);

    const start = async (e: MouseEvent) => {
        // In a new tab or window it is a link like any other
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        if (isUnderWay()) return;
        const to = startFor(document.cookie);
        if (to === '/app') rememberAccount();
        const hasLeft = await leaveInto({
            logo: document.querySelector<HTMLElement>('[data-logo].star-core'),
            parts: onScreen(all('[data-part]')),
            orbits: onScreen(all('[data-orbit]')),
            sky: all('[data-sky]'),
        });
        if (!hasLeft) return;
        expect(() => window.location.assign(to));
        if (isFirstTime()) return router.push(to);
        // Back from the app. Someone else may have signed in meanwhile, in another tab
        await holdStill();
        window.location.href = to;
    };

    return <LiquidGlassButton href="/login" size="lg" className={className} onClick={start}>{children}</LiquidGlassButton>;
}
