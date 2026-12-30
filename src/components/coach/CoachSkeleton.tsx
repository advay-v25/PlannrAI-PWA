'use client';

import type { CSSProperties } from 'react';
import { useTheme } from '@/components/theme-provider';
import { skeletonLook, useLoad } from '@/components/ui/handoff';
import { Blank, SkeletonCircle, SkeletonLine } from '@/components/ui/skeleton';
import { useChatPicture } from '@/hooks/use-chat-picture';
import { useChatTheme } from '@/hooks/use-chat-theme';
import { useIsPhone } from '@/hooks/use-is-phone';
import { useMounted } from '@/hooks/use-mounted';
import { chatThemeVars } from '@/lib/chat-themes';
import { cn } from '@/lib/utils';
import { ChatList, type PastChat } from './ChatList';
import { CoachBackdrop, CoachBar } from './CoachFrame';
import { CoachMessageBubble, DonnaRow } from './CoachMessageBubble';

/** Nobody sees these: only their shape. */
const STAND_IN_CHATS: PastChat[] = ['Can you move my run', 'What should I do now?', 'Plan my evening please', 'I have a test on Friday', 'Make today easier']
    .map((first_message, i) => ({ id: `${i}`, day: `2026-01-1${i}`, first_message, primary_topic: null, last_message_at: '' }));

export const ChatListSkeleton = ({ plain }: { plain: boolean }) => (
    <Blank><ChatList chats={STAND_IN_CHATS} today="2026-02-01" openId={null} plain={plain} onOpen={() => {}} onDelete={() => {}} /></Blank>
);

/** A few bubbles, as at the end of a chat. */
export const BubblesSkeleton = () => (
    <Blank className="space-y-3">
        <CoachMessageBubble from="user" last>Can you move my run?</CoachMessageBubble>
        <DonnaRow avatar><CoachMessageBubble from="assistant" last>Yes. It fits after your study block this evening, or early tomorrow before college.</CoachMessageBubble></DonnaRow>
        <CoachMessageBubble from="user" last>Tomorrow please</CoachMessageBubble>
        <DonnaRow avatar><CoachMessageBubble from="assistant" last>Done, it is at 07:00.</CoachMessageBubble></DonnaRow>
    </Blank>
);

/** The coach before its page is there. Empty until it is known whose look to show, or another one would flash. */
export function CoachSkeleton() {
    const mounted = useMounted();
    const isPhone = useIsPhone();
    const { ready, userId, theme } = useChatTheme();
    const { resolvedTheme: mode } = useTheme();
    const picture = useChatPicture(userId, theme.background === 'picture');
    const { phase } = useLoad(true, false);

    if (!mounted || !ready) return <div className="h-full bg-[var(--color-bg-primary)]" />;
    const look = skeletonLook(phase);
    const plain = theme.background === 'none';
    return (
        <div className="w-full h-full overflow-hidden md:bg-[var(--color-bg-primary)]" aria-hidden="true">
            {isPhone && <CoachBar theme={theme} mode={mode} pictureUrl={picture.url} />}
            {isPhone && <CoachBackdrop theme={theme} mode={mode} pictureUrl={picture.url} />}
            <div className="chat-look relative isolate flex h-full" style={chatThemeVars(theme, mode, picture.url) as CSSProperties}>
                <div className="max-md:hidden absolute inset-0 -z-10" style={{ background: 'var(--chat-background)' }} />
                <div className="w-56 shrink-0 hidden md:flex flex-col">
                    <div className={cn('px-5 h-14 shrink-0 flex items-center border-r text-[15px] font-semibold text-[var(--text-primary)]', plain ? 'border-[var(--glass-border)]' : 'border-b border-[var(--bubble-line)] bg-[var(--chat-surface)]')}>Chats</div>
                    <div className={cn('flex-1 overflow-hidden border-r', plain ? 'border-[var(--glass-border)]' : 'border-[var(--bubble-line)]')}><div className={look}><ChatListSkeleton plain={plain} /></div></div>
                </div>
                <div className="flex-1 min-w-0 flex flex-col">
                    <div className="h-14 max-md:hidden shrink-0 pl-4 pr-3 flex items-center border-b border-[var(--bubble-line)] bg-[var(--chat-surface)]">
                        <div className={cn('flex-1 flex items-center gap-2.5', look)}>
                            <SkeletonCircle className="w-7 h-7" />
                            <SkeletonLine className="w-20" />
                            <SkeletonCircle className="ml-auto w-6 h-6" />
                        </div>
                    </div>
                    <div className={cn('flex-1 min-h-0 overflow-hidden mx-auto w-full max-w-[720px] px-4 py-4 max-md:px-3.5 max-md:pt-3 max-md:pb-2 flex flex-col justify-end', look)}><BubblesSkeleton /></div>
                    <div className="shrink-0 mx-auto w-full max-w-[720px] px-4 pt-2 max-md:px-2.5 max-md:pt-1.5 max-md:pb-[max(8px,var(--safe-bottom))] md:pb-3 flex gap-2">
                        <div className="flex-1 h-11 chat-surface rounded-[22px]" />
                        <div className="w-11 h-11 shrink-0 rounded-full border border-[var(--bubble-line)] bg-[var(--chat-surface)]" />
                    </div>
                </div>
            </div>
        </div>
    );
}
