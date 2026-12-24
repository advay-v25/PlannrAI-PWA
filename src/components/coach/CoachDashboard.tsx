'use client';

import { useMounted } from '@/hooks/use-mounted';
import { CoachChat } from './CoachChat';

interface CoachDashboardProps {
    onCalendarUpdate?: () => void;
}

export function CoachDashboard({ onCalendarUpdate }: CoachDashboardProps) {
    // The saved chat is only in the browser, so the server has nothing to render
    const mounted = useMounted();

    return mounted ? <CoachChat onCalendarUpdate={onCalendarUpdate} /> : null;
}
