'use client';

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { PageBackdrop, PhoneBarActions, PhoneBarTitle } from '@/components/navigation/phone-bar';
import { useCoachName } from '@/hooks/use-coach-name';
import { chatThemeVars, type ChatMode, type ChatTheme } from '@/lib/chat-themes';
import { chatEnd, pictureEnd } from '@/lib/theme-end';
import { DonnaAvatar } from './CoachMessageBubble';

/** On a phone the coach has no bar of its own: Donna is in the one at the top, in the colours of the theme. */
export function CoachBar({ theme, mode, pictureUrl, children }: { theme: ChatTheme; mode: ChatMode; pictureUrl?: string | null; children?: ReactNode }) {
    const coachName = useCoachName();
    const look = useMemo(() => ({
        className: 'chat-look pb-[3px] bg-[var(--chat-surface)] border-[var(--bubble-line)] backdrop-blur-none',
        style: chatThemeVars(theme, mode, pictureUrl) as CSSProperties,
    }), [theme, mode, pictureUrl]);
    return (
        <>
            <PhoneBarTitle>
                <DonnaAvatar />
                <h1 className="ml-0.5 min-w-0 truncate text-[15px] font-semibold text-[var(--text-primary)]">{coachName}</h1>
            </PhoneBarTitle>
            <PhoneBarActions look={look}>{children}</PhoneBarActions>
        </>
    );
}

/** The background of the chat on a phone. It fills the screen, so that it goes on behind the keyboard and the browser's bars. */
export function CoachBackdrop({ theme, mode, pictureUrl }: { theme: ChatTheme; mode: ChatMode; pictureUrl?: string | null }) {
    const [sampled, setSampled] = useState<{ url: string; theme: ChatTheme; mode: ChatMode; end: string | null }>();
    const url = theme.background === 'picture' ? pictureUrl : null;
    useEffect(() => {
        if (!url) return;
        let isGone = false;
        pictureEnd(url, theme, mode).catch(() => null).then(end => { if (!isGone) setSampled({ url, theme, mode, end }); });
        return () => { isGone = true; };
    }, [url, theme, mode]);

    const end = (url && sampled?.url === url && sampled.mode === mode && sampled.end) || chatEnd(theme, mode);
    return <PageBackdrop background={chatThemeVars(theme, mode, pictureUrl)['--chat-background']} end={end} />;
}
