'use client';

import { useEffect, useState } from 'react';
import { CoachChat } from './CoachChat';

interface CoachDashboardProps {
    onCalendarUpdate?: () => void;
}

export function CoachDashboard({ onCalendarUpdate }: CoachDashboardProps) {
    // The saved chat is only in the browser, so the server has nothing to render
    const [mounted, setMounted] = useState(false);
    useEffect(() => { setMounted(true); }, []);

    return mounted ? <CoachChat onCalendarUpdate={onCalendarUpdate} /> : null;
}
