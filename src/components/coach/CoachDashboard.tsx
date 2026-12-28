'use client';

import { useChatPicture } from '@/hooks/use-chat-picture';
import { useChatTheme } from '@/hooks/use-chat-theme';
import { useMounted } from '@/hooks/use-mounted';
import { CoachChat } from './CoachChat';
import { CoachSkeleton } from './CoachSkeleton';

interface CoachDashboardProps {
    onCalendarUpdate?: () => void;
    /** Opened by a link that asks something. */
    isAsking?: boolean;
}

export function CoachDashboard({ onCalendarUpdate, isAsking = false }: CoachDashboardProps) {
    // The saved chat is only in the browser, so the server has nothing to render
    const mounted = useMounted();
    // Nor is it known yet whose look to show. Starting with another one would flash.
    const { ready, userId, theme, choose } = useChatTheme();
    const picture = useChatPicture(userId, theme.background === 'picture');

    return mounted && ready ? <CoachChat isAsking={isAsking} theme={theme} picture={picture} onChooseTheme={choose} onCalendarUpdate={onCalendarUpdate} /> : <CoachSkeleton />;
}
