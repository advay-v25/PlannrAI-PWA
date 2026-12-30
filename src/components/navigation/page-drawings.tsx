'use client';

import { Plus } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Sections } from '@/app/app/settings/_components/sections';
import { SettingsFrame } from '@/app/app/settings/_components/settings-frame';
import { CalendarView } from '@/components/calendar/calendar-view';
import { ChatView, entriesOf } from '@/components/coach/ChatView';
import { DailyReviewFrame, DayPage } from '@/components/daily-review/daily-review';
import { GoalsContent } from '@/components/goals/goals-content';
import { GoalsFrame } from '@/components/goals/goals-frame';
import { LoadCard } from '@/components/goals/load-card';
import { StillBoard } from '@/components/todos/MindspaceBoard';
import { MindspaceFrame } from '@/components/todos/MindspaceFrame';
import { GlassButton } from '@/components/ui/glass-button';
import { Still } from '@/components/ui/handoff';
import { useCalendarTheme } from '@/hooks/use-calendar-theme';
import { useChatPicture } from '@/hooks/use-chat-picture';
import { useChatTheme } from '@/hooks/use-chat-theme';
import { useCoach } from '@/hooks/use-coach';
import { today } from '@/hooks/use-page-copies';
import { asking, lastAhead } from '@/lib/ahead';
import { copyPage, type PageCopy } from '@/lib/page-copies';
import { getFirstName } from '@/lib/profile-name';
import { quickPromptsAs } from '@/lib/quick-prompts';
import { useUserStore } from '@/stores';

const nothing = () => {};
const later = async () => {};

function Calendar() {
    const data = lastAhead('calendar');
    const { theme, mode, ready } = useCalendarTheme();
    const themeButton = useRef<HTMLButtonElement>(null);
    if (!data || !ready) return null;
    return (
        <CalendarView
            theme={theme} mode={mode} loadPhase="done" date={new Date()} blocks={data.blocks} view="day" planningPhase={null} themeButton={themeButton} onUndo={null}
            onView={nothing} onStep={nothing} onToday={nothing} onPick={nothing} onOptimize={nothing} onPlanWeek={nothing} onExport={nothing}
            onThemes={nothing} onAdd={nothing} onRetry={nothing} onBlockMove={nothing} onBlockSelect={nothing} onCellClick={nothing}
        />
    );
}

function Notes() {
    const todos = lastAhead('notes');
    return todos && <MindspaceFrame><StillBoard todos={todos} /></MindspaceFrame>;
}

function Goals() {
    const data = lastAhead('goals');
    return data && (
        <GoalsFrame action={<GlassButton variant="primary"><Plus className="w-4 h-4 mr-2" /> New Goal</GlassButton>}>
            <div className="space-y-6">
                <GoalsContent goals={data.goals} load={<LoadCard capacity={data.capacity} />} onAdd={nothing} onUpdate={nothing} onDelete={nothing} onOpenStrategy={nothing} />
            </div>
        </GoalsFrame>
    );
}

function Review() {
    const data = lastAhead('review');
    return data && <DailyReviewFrame><DayPage data={data} reload={later} /></DailyReviewFrame>;
}

function Coach() {
    const { messages, today: day, conversationId, hasMore, isPast } = useCoach();
    const chats = lastAhead('chats');
    const profile = useUserStore(state => state.profile);
    const { ready, userId, theme } = useChatTheme();
    const picture = useChatPicture(userId, theme.background === 'picture');
    const [column, thread, foot] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
    const textarea = useRef<HTMLTextAreaElement>(null);
    const [themeButton, chatsButton] = [useRef<HTMLButtonElement>(null), useRef<HTMLButtonElement>(null)];
    // Its own picture comes out of the browser's storage
    // An older chat is open there, and it would open with the one of today
    const isThere = !isPast && !!chats && ready && (theme.background !== 'picture' || picture.url !== undefined);
    const entries = entriesOf(messages);
    const isEmpty = entries.length === 0;
    // At its end, as it opens
    useLayoutEffect(() => {
        if (thread.current) thread.current.scrollTop = isEmpty ? 0 : thread.current.scrollHeight;
    });
    if (!isThere) return null;
    return (
        <div className="w-full h-full overflow-hidden md:bg-[var(--color-bg-primary)]">
            <ChatView
                theme={theme} pictureUrl={picture.url} entries={entries} isEmpty={isEmpty} chats={chats} today={day} conversationId={conversationId} hasMore={hasMore}
                prompts={quickPromptsAs({ isPast: false, isFirstLoad: false, hasMessages: !isEmpty, isTyping: false, isAsking: false })}
                firstName={getFirstName(profile)} now={new Date().getTime()} phase="done" isThere nudge={null} input="" error={null}
                isPhone={false} showChats={false} showThemes={false} hasNewBelow={false} isSlow={false} isTyping={false} canStop={false} isPast={false} isLoadingHistory={false} isLoadingChats={false} chatsFailed={false}
                restart={nothing} loadAgain={nothing} onScroll={nothing} showEarlier={nothing} toBottom={nothing} open={nothing} deleteChat={nothing} choose={nothing} handleUndo={nothing}
                retryMessage={nothing} sendMessage={nothing} actOnProactive={nothing} dismissProactive={nothing} quick={nothing} clearError={nothing} backToToday={nothing} submit={nothing}
                setInput={nothing} onKeyDown={nothing} stop={nothing} toggleThemes={nothing} toggleChats={nothing} closeChats={nothing}
                column={column} thread={thread} foot={foot} textarea={textarea} themeButton={themeButton} chatsButton={chatsButton}
            />
        </div>
    );
}

function Settings() {
    const data = lastAhead('settings');
    const commitments = lastAhead('calendar')?.commitments;
    return data && commitments && (
        <SettingsFrame>
            <Sections
                profile={data.profile} preferences={data.preferences} commitments={{ commitments: commitments.filter(c => c.is_active), hasFailed: false, loadCommitments: later }}
                onChange={nothing} onNotificationsChange={later} onSignOut={nothing} isSigningOut={false}
            />
        </SettingsFrame>
    );
}

const DRAWINGS: Record<string, () => ReactNode> = {
    '/app/calendar': () => <Calendar />,
    '/app/tasks': () => <Notes />,
    '/app/goals': () => <Goals />,
    '/app/daily-review': () => <Review />,
    '/app/coach': () => <Coach />,
    '/app/settings': () => <Settings />,
};

/** What moves into place when it appears has arrived by then. */
const SETTLE_MS = 700;
/** Nothing is waiting for it, so it may take longer than a copy of the open page. */
const MOST_MS = 60;

/**
 * Draws a page with what was fetched for it, out of sight and as large as the pages are, and makes a still copy of that.
 * It is the drawing part of the page and never the page itself: that would open a review, or start a chat. Null when it
 * did not work out.
 */
export function PageDrawing({ href, look, onDrawn }: { href: string; look: string; onDrawn: (copy: PageCopy | null) => void }) {
    const root = useRef<HTMLDivElement>(null);
    const done = useRef(onDrawn);
    useEffect(() => { done.current = onDrawn; }, [onDrawn]);
    useEffect(() => {
        const { account } = asking('calendar');
        let idle = 0;
        const timer = setTimeout(() => {
            const take = () => {
                const copy = root.current && copyPage(root.current, today(), look, undefined, MOST_MS);
                done.current(asking('calendar').account === account ? copy : null);
            };
            if (typeof window.requestIdleCallback === 'function') idle = requestIdleCallback(take, { timeout: 2000 });
            else take();
        }, SETTLE_MS);
        return () => {
            clearTimeout(timer);
            if (idle) cancelIdleCallback(idle);
        };
    }, [href, look]);

    const page = document.querySelector<HTMLElement>('.page-scroll');
    return (
        <div ref={root} aria-hidden="true" inert className="page-drawing fixed left-0 top-0 -z-50 overflow-y-auto invisible pointer-events-none text-[var(--text-primary)]" style={{ width: page?.clientWidth ?? 1000, height: page?.clientHeight ?? 800, contain: 'strict' }}>
            <Still value={true}>{DRAWINGS[href]?.()}</Still>
        </div>
    );
}
