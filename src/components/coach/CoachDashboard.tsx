'use client';

import { useChatTheme } from '@/hooks/use-chat-theme';
import { useMounted } from '@/hooks/use-mounted';
import { CoachChat } from './CoachChat';

interface CoachDashboardProps {
    onCalendarUpdate?: () => void;
}

export function CoachDashboard({ onCalendarUpdate }: CoachDashboardProps) {
    // The saved chat is only in the browser, so the server has nothing to render
    const mounted = useMounted();
    // Nor is it known yet whose look to show. Starting with another one would flash.
    const { ready, theme, choose } = useChatTheme();

    return mounted && ready ? <CoachChat theme={theme} onChooseTheme={choose} onCalendarUpdate={onCalendarUpdate} /> : null;
}
