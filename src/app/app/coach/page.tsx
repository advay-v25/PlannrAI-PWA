'use client';

import { Suspense, useEffect, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CoachDashboard } from '@/components/coach/CoachDashboard';
import { useCoach, type QuickAction } from '@/hooks/use-coach';
import { PageBackground } from '@/components/ui/PageBackground';
import { dispatchAppEvent } from '@/lib/events';

const QUICK_ACTIONS: readonly string[] = ['do_more_today', 'fix_today_schedule', 'reduce_today_load'];

function CoachPageInner() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const context = searchParams.get('context');
    const prompt = searchParams.get('prompt');
    const running = useRef('');

    // A link from another page asks something: once per visit, whatever the chat already holds.
    // Taking it out of the address first means a refresh does not ask again.
    useEffect(() => {
        const request = `${prompt ?? ''}|${context ?? ''}`;
        if (!prompt && !context) {
            running.current = '';
            return;
        }
        if (running.current === request) return;
        running.current = request;

        const url = new URL(window.location.href);
        ['context', 'prompt', 'mode'].forEach(key => url.searchParams.delete(key));
        window.history.replaceState(window.history.state, '', url.toString());

        void (async () => {
            const { openToday, sendMessage, runQuickAction } = useCoach.getState();
            await openToday();
            if (prompt) await sendMessage(prompt);
            else if (context === 'calendar') await sendMessage("I'm looking at my calendar and need some help.");
            else if (context && QUICK_ACTIONS.includes(context)) await runQuickAction(context as QuickAction);
        })();
    }, [context, prompt]);

    return (
        <div className="w-full h-full relative overflow-hidden flex flex-col">
            <PageBackground color="orange" variant="rising" intensity="medium" />
            <div className="relative z-10 w-full h-full flex flex-col">
                <CoachDashboard
                    onCalendarUpdate={() => {
                        router.refresh();
                        dispatchAppEvent({ type: 'calendar-refresh' });
                    }}
                />
            </div>
        </div>
    );
}

export default function CoachPage() {
    return (
        <Suspense fallback={<div className="flex items-center justify-center h-full text-[var(--text-primary)]/40">Loading coach...</div>}>
            <CoachPageInner />
        </Suspense>
    );
}
