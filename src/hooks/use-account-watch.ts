'use client';

import { useEffect } from 'react';
import { forgetAhead } from '@/lib/ahead';
import { clearPageCopies } from '@/lib/page-copies';
import { mayHavePush, unsubscribeHere, within } from '@/lib/push-device';
import { clearStoredPages } from '@/lib/stored-pages';
import { createClient } from '@/lib/supabase/client';

/**
 * What an open page does about who is signed in now. `page` is the account it belongs to.
 * No session is no reason to leave: offline, or while an old one is being renewed, it can
 * come back empty for someone who is still signed in. Only SIGNED_OUT says it for sure.
 */
export function whereTo(page: string | null, event: string | null, now: string | null): 'stay' | 'home' | 'login' {
    if (event === 'SIGNED_OUT') return 'login';
    return page && now && page !== now ? 'home' : 'stay';
}

// As long-lived as the stores that hold this account's data: until the next full page load
let page: string | null = null;
let leavingFor: string | null = null;
let checking = false;

/** Leaves with a full load, so every store starts empty. Once: the first one to ask decides. */
export function leaveFor(path: '/app' | '/login') {
    if (leavingFor) return;
    leavingFor = path;
    clearPageCopies();
    forgetAhead();
    clearStoredPages();
    // Not reload(): the address may hold a ?prompt= that would then run for the other person
    const go = () => window.location.replace(path);
    // Nobody is signed in here any more, so nobody's blocks are announced here either
    if (path === '/login' && mayHavePush()) void within(1500, unsubscribeHere()).finally(go);
    else go();
}

function look(event: string | null, now: string | null) {
    const to = whereTo(page, event, now);
    page ??= now;
    if (to !== 'stay') leaveFor(to === 'home' ? '/app' : '/login');
}

/** Leaves the page when another account signs in, or this one signs out, in another tab. */
export function useAccountWatch() {
    useEffect(() => {
        const { auth } = createClient();
        // Starts with the current session. Calling Supabase in here can lock up its client.
        const { data: { subscription } } = auth.onAuthStateChange((event, session) => look(event, session?.user?.id ?? null));

        // Google and email links sign in on the server, so no event reaches the other tabs
        const check = async () => {
            if (checking || leavingFor || document.visibilityState !== 'visible') return;
            checking = true;
            try {
                const { data } = await auth.getSession();
                look(null, data.session?.user?.id ?? null);
            } catch (err) {
                console.error('Failed to check who is signed in', err);
            } finally {
                checking = false;
            }
        };
        const onPageShow = (e: PageTransitionEvent) => {
            if (!e.persisted) return;
            // The browser's Back brought back a page that had already been left
            if (leavingFor) window.location.replace(leavingFor);
            else void check();
        };

        document.addEventListener('visibilitychange', check);
        window.addEventListener('focus', check);
        window.addEventListener('pageshow', onPageShow);
        return () => {
            subscription.unsubscribe();
            document.removeEventListener('visibilitychange', check);
            window.removeEventListener('focus', check);
            window.removeEventListener('pageshow', onPageShow);
        };
    }, []);
}
