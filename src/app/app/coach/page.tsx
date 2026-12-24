'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CoachDashboard } from '@/components/coach/CoachDashboard';
import { useCoach, type QuickAction } from '@/hooks/use-coach';
import { dispatchAppEvent } from '@/lib/events';

const QUICK_ACTIONS: readonly string[] = ['do_more_today', 'fix_today_schedule', 'reduce_today_load'];

function CoachPageInner() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const context = searchParams.get('context');
    const prompt = searchParams.get('prompt');
    const running = useRef('');
    const [isAsking, setIsAsking] = useState(!!(prompt || context));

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
            if (prompt) void sendMessage(prompt);
            else if (context === 'calendar') void sendMessage("I'm looking at my calendar and need some help.");
            else if (context && QUICK_ACTIONS.includes(context)) void runQuickAction(context as QuickAction);
            // It is in the chat by now
            setIsAsking(false);
        })();
    }, [context, prompt]);

    return (
        // On mobile it runs on behind the navigation, so the background is flat there too
        <div className="w-full h-[calc(100%+7rem)] -mb-28 pb-28 md:h-full md:mb-0 md:pb-0 overflow-hidden bg-[var(--color-bg-primary)]">
            <CoachDashboard
                isAsking={isAsking}
                onCalendarUpdate={() => {
                    router.refresh();
                    dispatchAppEvent({ type: 'calendar-refresh' });
                }}
            />
        </div>
    );
}

export default function CoachPage() {
    return (
        <Suspense fallback={<div className="h-full bg-[var(--color-bg-primary)]" />}>
            <CoachPageInner />
        </Suspense>
    );
}
