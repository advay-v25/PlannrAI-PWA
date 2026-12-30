'use client';

import { CSSProperties, FormEvent, KeyboardEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { ArrowUp, ChevronDown, History, Palette, Square, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useTheme } from '@/components/theme-provider';
import { useToast } from '@/components/ui/toast';
import { usePremiumCalendar } from '@/components/calendar/premium-calendar-styles';
import { apiClient } from '@/lib/api-client';
import { chatThemeVars, type ChatTheme } from '@/lib/chat-themes';
import { chatDay, QUICK_ACTION_LABELS } from '@/lib/coach/wording';
import { quickPromptsAs } from '@/lib/quick-prompts';
import { getFirstName } from '@/lib/profile-name';
import { cn } from '@/lib/utils';
import { useCoach, type CoachMessage, type QuickAction } from '@/hooks/use-coach';
import type { ChatPicture } from '@/hooks/use-chat-picture';
import { useAboveKeyboard } from '@/hooks/use-above-keyboard';
import { useCoachName } from '@/hooks/use-coach-name';
import { useIsPhone } from '@/hooks/use-is-phone';
import { useKeyboardLift } from '@/hooks/use-keyboard-lift';
import { useUserStore } from '@/stores';
import type { ProposedOption } from '@/types/coach-v4';
import { ChatList, type PastChat } from './ChatList';
import { BubblesSkeleton, ChatListSkeleton } from './CoachSkeleton';
import { Handoff, LoadProblem, skeletonLook, useLoad } from '@/components/ui/handoff';
import { CoachBackdrop, CoachBar } from './CoachFrame';
import { ChatThemePanel } from './ChatThemePanel';
import { CoachMessageBubble, DonnaAvatar, DonnaRow, TypingBubble } from './CoachMessageBubble';
import { CoachOptions } from './CoachOptions';
import { ConfirmDialog, confirmFirst } from '@/components/ui/confirm-dialog';
import { CHIP, ProactiveBanner } from './ProactiveBanner';
import { QuickCards } from './QuickCards';

interface CoachChatProps {
    /** Opened by a link that asks something, which is about to be sent. */
    isAsking: boolean;
    theme: ChatTheme;
    picture: ChatPicture;
    /** Null goes back to the default. */
    onChooseTheme: (theme: ChatTheme | null) => void;
    onCalendarUpdate?: () => void;
}

const HOUR = 60 * 60 * 1000;
/** Matches the server's limit. */
const MAX_LENGTH = 1000;
const LINK = 'underline underline-offset-2 disabled:no-underline';
const ICON_BUTTON = 'w-11 h-11 max-md:w-9.5 max-md:h-9.5 max-md:relative max-md:after:absolute max-md:after:-inset-[3px] shrink-0 flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)]';

const localDate = (at: number) => new Date(at).toLocaleDateString('en-CA');
const clock = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

interface Entry {
    key: string;
    from: 'user' | 'assistant';
    text: string;
    at: number;
    /** Missing on the bubble that shows which option was tapped. */
    message?: CoachMessage;
}

/** What is on screen, in order. A tapped option shows as something the user said, just before Donna's reply to it. */
const entriesOf = (messages: CoachMessage[]): Entry[] => messages.flatMap(message => {
    const at = message.timestamp || 0;
    const entry: Entry = { key: message.id, from: message.role, text: message.content || '', at, message };
    return message.choice ? [{ key: `${message.id}-choice`, from: 'user' as const, text: message.choice, at }, entry] : [entry];
});

export function CoachChat({ isAsking, theme, picture, onChooseTheme, onCalendarUpdate }: CoachChatProps) {
    const { showToast } = useToast();
    const profile = useUserStore(state => state.profile);
    const {
        messages, isLoading, isLoadingHistory, error, abortController, hasMore, isPast, today, conversationId,
        proactiveSuggestion, hasLoadedProactive,
        sendMessage, applyOption, undo, retryMessage, clearError, openToday, openChat, loadEarlier,
        runQuickAction, stopGenerating, loadProactiveInsight, dismissProactive, actOnProactive,
    } = useCoach();

    const [input, setInput] = useState('');
    const [chats, setChats] = useState<PastChat[]>([]);
    const [isLoadingChats, setIsLoadingChats] = useState(true);
    const [chatsFailed, setChatsFailed] = useState(false);
    const [showChats, setShowChats] = useState(false);
    const [asking, setAsking] = useState<{ option: ProposedOption; messageId: string } | null>(null);
    const [isApplying, setIsApplying] = useState(false);
    const [hasNewBelow, setHasNewBelow] = useState(false);
    const [isSlow, setIsSlow] = useState(false);
    const [isFirstLoad, setIsFirstLoad] = useState(true);
    const [firstFailed, setFirstFailed] = useState(false);
    const searchParams = useSearchParams();
    const wantsThemes = searchParams.get('panel') === 'theme';
    const [showThemes, setShowThemes] = useState(wantsThemes);
    const [now, setNow] = useState(() => Date.now());

    const thread = useRef<HTMLDivElement>(null);
    const textarea = useRef<HTMLTextAreaElement>(null);
    const chatsButton = useRef<HTMLButtonElement>(null);
    const themeButton = useRef<HTMLButtonElement>(null);
    const atBottom = useRef(true);
    /** How far the end is from there. */
    const fromEnd = useRef(0);
    const column = useRef<HTMLDivElement>(null);
    const foot = useRef<HTMLDivElement>(null);
    /** The greeting is what counts, so where not all of it fits it starts at its top. */
    const isGreeting = useRef(false);
    const isPhone = useIsPhone();
    const keyboard = useAboveKeyboard();

    const isTyping = isLoading || isApplying;
    const coachName = useCoachName();
    const firstName = getFirstName(profile);
    const { resolvedTheme: mode } = useTheme();

    // The link in Settings opens the panel. A refresh should not. {} and not the router's own state,
    // or it would keep the old address and put it back later.
    useEffect(() => {
        if (!wantsThemes) return;
        const url = new URL(window.location.href);
        url.searchParams.delete('panel');
        window.history.replaceState({}, '', url.toString());
    }, [wantsThemes]);

    useEffect(() => {
        if (!hasLoadedProactive) loadProactiveInsight();
    }, [hasLoadedProactive, loadProactiveInsight]);

    // Today's chat from the server, and again when the tab comes back: the day may have changed.
    // Anything half-typed lives in this component and is not touched.
    const firstLoad = useCallback(async (again = false) => {
        setFirstFailed(false);
        if (await openToday(again)) setIsFirstLoad(false);
        else setFirstFailed(true);
    }, [openToday]);
    useEffect(() => {
        void firstLoad();
        const onFocus = () => {
            const state = useCoach.getState();
            if (document.visibilityState === 'visible' && !state.isPast && !state.isLoading) void state.openToday().then(isThere => { if (isThere) setIsFirstLoad(false); });
        };
        window.addEventListener('focus', onFocus);
        document.addEventListener('visibilitychange', onFocus);
        return () => {
            window.removeEventListener('focus', onFocus);
            document.removeEventListener('visibilitychange', onFocus);
        };
    }, [firstLoad]);

    // On mount, and again once a new chat gets its id with the first reply
    const loadChats = useCallback(() => {
        setChatsFailed(false);
        apiClient.get<any>('/api/coach/conversations')
            .then(res => {
                setChats(res?.conversations || []);
                setIsLoadingChats(false);
            })
            .catch(err => {
                console.error('Failed to fetch conversations', err);
                setChatsFailed(true);
            });
    }, []);
    useEffect(loadChats, [conversationId, loadChats]);

    /** Both, since what kept one of them away kept the other. */
    const loadAgain = () => {
        if (isFirstLoad) void firstLoad(true);
        if (isLoadingChats) loadChats();
    };

    // Options expire while the page is open
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 60_000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        setIsSlow(false);
        if (!isTyping) return;
        const timer = setTimeout(() => setIsSlow(true), 10_000);
        return () => clearTimeout(timer);
    }, [isTyping]);

    const toBottom = () => {
        const el = thread.current;
        if (el) el.scrollTop = isGreeting.current ? 0 : el.scrollHeight;
        atBottom.current = true;
        fromEnd.current = 0;
        setHasNewBelow(false);
    };

    // Follow the chat, unless the user has scrolled up to read. Then say there is something new instead.
    const newest = messages[messages.length - 1]?.id;
    useLayoutEffect(() => {
        if (atBottom.current) toBottom();
        else if (newest) setHasNewBelow(true);
    }, [newest, conversationId]);
    useLayoutEffect(() => {
        if (atBottom.current) toBottom();
    }, [messages, isTyping, isSlow, proactiveSuggestion, isFirstLoad, error, showThemes]);

    // The keyboard, a longer message or turning the phone leaves the thread another height: its end stays in sight
    const settle = useCallback(() => {
        const el = thread.current;
        if (!el || !atBottom.current) return;
        el.scrollTop = isGreeting.current ? 0 : el.scrollHeight - el.clientHeight - fromEnd.current;
    }, []);
    useKeyboardLift({ column, thread, foot, settle }, (isPhone && keyboard?.bottom) || 0);
    useEffect(() => {
        const el = thread.current;
        if (!el) return;
        const sizes = new ResizeObserver(settle);
        sizes.observe(el);
        return () => sizes.disconnect();
    }, [settle]);

    const showEarlier = async () => {
        const el = thread.current;
        if (!el) return;
        const fromEnd = el.scrollHeight - el.scrollTop;
        await loadEarlier();
        requestAnimationFrame(() => { el.scrollTop = el.scrollHeight - fromEnd; });
    };

    const onScroll = () => {
        const el = thread.current;
        if (!el) return;
        const below = el.scrollHeight - el.scrollTop - el.clientHeight;
        if (isPhone) fromEnd.current = Math.max(0, below);
        atBottom.current = below < 150;
        if (atBottom.current) setHasNewBelow(false);
        else if (el.scrollTop < 80 && hasMore && !isLoadingHistory) void showEarlier();
    };

    // Grows with the text, to about five lines
    useLayoutEffect(() => {
        const el = textarea.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
    }, [input, isPast]);

    const open = (chat: PastChat) => {
        if (isLoadingHistory || isLoading) return;
        atBottom.current = true;
        setShowChats(false);
        void (chat.day && chat.day === today ? openToday() : openChat(chat.id));
    };

    const backToToday = () => {
        atBottom.current = true;
        void openToday();
    };

    const deleteChat = async (id: string) => {
        if (!await confirmFirst({ title: 'Delete this chat?', text: "This can't be undone.", action: 'Delete' })) return;
        try {
            await apiClient.delete<any>(`/api/coach/conversations?id=${id}`);
            setChats(prev => prev.filter(c => c.id !== id));
            if (conversationId === id) backToToday();
            showToast('Chat deleted', 'success');
        } catch (err) {
            console.error('Failed to delete conversation', err);
            showToast("Couldn't delete that chat", 'error');
        }
    };

    const apply = async (option: ProposedOption, messageId: string) => {
        setIsApplying(true);
        atBottom.current = true;
        try {
            const applied = await applyOption(messageId, option.id);
            if (!applied) return;
            const ops = (applied.ledger?.ops || []) as any[];
            const calendar = usePremiumCalendar.getState();
            if (ops.some(op => (op.type || op.op) === 'replan_week')) {
                calendar.setIsAnimating(true);
                setTimeout(() => usePremiumCalendar.getState().setIsAnimating(false), 2500);
            } else {
                ops.filter(op => /^(move|update)/.test(op.type || op.op || ''))
                    .forEach(op => calendar.addAnimatingBlock(op.block_id || op.event_id, 1000));
            }
            onCalendarUpdate?.();
            import('@/stores').then(({ useSyncStore }) => useSyncStore.getState().incrementGraphVersion());
        } finally {
            setIsApplying(false);
        }
    };

    const choose = (option: ProposedOption, messageId: string) => {
        // One that replaces or shortens a block has been confirmed in the list already
        if (option.tradeoff?.warning && !option.replaces && !option.shortened) setAsking({ option, messageId });
        else void apply(option, messageId);
    };

    const handleUndo = async (messageId: string) => {
        atBottom.current = true;
        if (await undo(messageId)) onCalendarUpdate?.();
    };

    const submit = (e?: FormEvent) => {
        e?.preventDefault();
        const text = input.trim();
        if (!text || isTyping) return;
        setInput('');
        atBottom.current = true;
        void sendMessage(text);
    };

    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        // On touch keyboards there is no Shift+Return, so Return has to be the new line
        if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || window.matchMedia('(pointer: coarse)').matches) return;
        submit(e);
    };

    const stop = async () => {
        const stopped = await stopGenerating();
        // Whatever was typed while waiting stays
        if (stopped) setInput(typed => (typed ? `${stopped}\n${typed}` : stopped).slice(0, MAX_LENGTH));
        textarea.current?.focus();
    };

    const quick = (action: QuickAction) => {
        atBottom.current = true;
        // The card goes, and keyboard focus with it. On a phone the message box would open the keyboard.
        if (isEmpty) (window.matchMedia('(pointer: coarse)').matches ? thread : textarea).current?.focus();
        void runQuickAction(action);
    };

    const closeThemes = () => {
        setShowThemes(false);
        themeButton.current?.focus();
    };

    /** They lie over the chat, on the same background. */
    const isBehindChats = showChats && 'max-md:invisible';
    /** On a phone the theme panel needs the space. */
    const roomForThemes = showThemes && 'max-md:hidden';
    const entries = entriesOf(messages);
    const calendarToday = localDate(now);
    const prompts = quickPromptsAs({ isPast, isFirstLoad, isTyping, isAsking, hasMessages: entries.length > 0 });
    // What is already here stays while it is refreshed, and something can be asked before the rest is there
    const { phase, restart } = useLoad(isFirstLoad && !isAsking && !isTyping && entries.length === 0, firstFailed);
    const isThere = phase === 'fading' || phase === 'done';
    const isEmpty = isThere && prompts === 'cards';
    useLayoutEffect(() => {
        isGreeting.current = isEmpty && isPhone;
        if (atBottom.current) toBottom();
    }, [isEmpty, isPhone]);
    const nudge = !isPast && !isTyping && !isFirstLoad ? proactiveSuggestion : null;
    const startsNew = (i: number) => i === 0 || entries[i].at - entries[i - 1].at >= HOUR;
    const plain = theme.background === 'none';
    const chatList = (
        <Handoff
            isLoading={isLoadingChats}
            hasFailed={chatsFailed}
            onRetry={loadAgain}
            what="your chats"
            skeleton={<ChatListSkeleton plain={plain} />}
        >
            {() => <ChatList chats={chats} today={today || calendarToday} openId={conversationId} plain={plain} onOpen={open} onDelete={deleteChat} />}
        </Handoff>
    );

    const themeAndChats = (
        <>
            <button
                ref={themeButton}
                onClick={() => {
                    setShowChats(false);
                    setShowThemes(!showThemes);
                }}
                aria-expanded={showThemes}
                aria-label="Chat theme"
                title="Chat theme"
                className={ICON_BUTTON}
            >
                <Palette className="w-5 h-5" aria-hidden="true" />
            </button>
            <button
                ref={chatsButton}
                onClick={() => {
                    setShowThemes(false);
                    setShowChats(!showChats);
                }}
                aria-expanded={showChats}
                aria-label="Past chats"
                className={cn(ICON_BUTTON, 'md:hidden')}
            >
                {showChats ? <X className="w-5 h-5" aria-hidden="true" /> : <History className="w-5 h-5" aria-hidden="true" />}
            </button>
        </>
    );

    return (
        <>
            {isPhone && <CoachBar theme={theme} mode={mode} pictureUrl={picture.url}>{themeAndChats}</CoachBar>}
            {isPhone && <CoachBackdrop theme={theme} mode={mode} pictureUrl={picture.url} />}
            <div className="chat-look relative isolate flex flex-col md:flex-row h-full" style={chatThemeVars(theme, mode, picture.url) as CSSProperties}>
                {/* One for the chats and the messages. Stays still while either scrolls. */}
                <div aria-hidden="true" className="max-md:hidden absolute inset-0 -z-10" style={{ background: 'var(--chat-background)' }} />
                {/* The line on the right is drawn by both parts, so that in the title bar it lies on the bar's own colour */}
                <aside className={cn('w-56 shrink-0 hidden flex-col', showThemes ? 'lg:flex' : 'md:flex')}>
                    <h2 className={cn('px-5 h-14 shrink-0 flex items-center border-r text-[15px] font-semibold text-[var(--text-primary)]', plain ? 'border-[var(--glass-border)]' : 'border-b border-[var(--bubble-line)] bg-[var(--chat-surface)]')}>Chats</h2>
                    <div className={cn('flex-1 overflow-y-auto border-r', plain ? 'border-[var(--glass-border)]' : 'border-[var(--bubble-line)]')}>{chatList}</div>
                </aside>

                <div ref={column} className="flex-1 min-w-0 min-h-0 flex flex-col relative">
                    {!isPhone && <header className="h-14 shrink-0 pl-4 pr-2 flex items-center gap-1 border-b border-[var(--bubble-line)] bg-[var(--chat-surface)]">
                        <DonnaAvatar />
                        <h1 className="ml-1.5 flex-1 min-w-0 truncate text-[15px] font-semibold text-[var(--text-primary)]">{coachName}</h1>
                        {themeAndChats}
                    </header>}

                    {showChats && (
                        <div
                            className="md:hidden absolute inset-0 z-20 overflow-y-auto pt-2 pb-[calc(var(--safe-bottom)+0.5rem)]"
                            onKeyDown={e => {
                                if (e.key !== 'Escape') return;
                                setShowChats(false);
                                chatsButton.current?.focus();
                            }}
                        >
                            <h2 className="chat-note mx-[11px] mb-1"><span className="text-[15px] font-semibold text-[var(--text-primary)]">Chats</span></h2>
                            {chatList}
                        </div>
                    )}

                    <div ref={thread} onScroll={onScroll} tabIndex={-1} className={cn('outline-none! shadow-none! flex-1 min-h-0 overflow-y-auto overscroll-contain [overflow-anchor:none]',
                        // No bubble is cut by the bar. Over the space above the first one, which is therefore never faded itself
                        'max-md:[mask-image:linear-gradient(transparent,#000_12px)]', isBehindChats)}>
                        <div role="log" aria-label={`Chat with ${coachName}`} className={cn('relative mx-auto w-full max-w-[720px] min-h-full px-4 py-4 max-md:px-3.5 max-md:pt-3 max-md:pb-2 flex flex-col', isEmpty ? 'justify-end md:justify-center' : 'justify-end')}>
                            {(phase === 'quiet' || phase === 'shown' || phase === 'fading') && (
                                <div aria-hidden="true" className={cn(skeletonLook(phase), phase === 'fading' && 'absolute inset-x-4 bottom-4 max-md:inset-x-3.5 max-md:bottom-2')}><BubblesSkeleton /></div>
                            )}
                            {(phase === 'late' || phase === 'failed') && (
                                <LoadProblem
                                    text={phase === 'late' ? 'Loading this chat takes longer than usual.' : "Couldn't load this chat."}
                                    onRetry={() => { restart(); loadAgain(); }}
                                    className="my-auto"
                                />
                            )}
                            {hasMore && (
                                <button onClick={showEarlier} disabled={isLoadingHistory} className={`chat-note ${LINK} self-center`}>Earlier messages</button>
                            )}

                            {isEmpty && (
                                <DonnaRow avatar={!nudge}>
                                    <CoachMessageBubble from="assistant" last={!nudge}>
                                        {firstName ? `Hey ${firstName}, what do you need?` : 'Hey, what do you need?'}
                                    </CoachMessageBubble>
                                </DonnaRow>
                            )}

                            {isThere && entries.map((entry, i) => {
                                const { message, from } = entry;
                                const last = i === entries.length - 1 || entries[i + 1].from !== from || startsNew(i + 1);
                                const options = message?.role === 'assistant' && !message.selected_option_id
                                    // The offer to have both goes with the move it is about
                                    ? (message.options || []).filter(o => !o.second || (message.undoToken && !isPast && now - entry.at <= HOUR)) : [];
                                // With a second one added, the Undo under that answer is the one to use
                                const canUndo = from === 'assistant' && message?.undoToken && !isPast && message.selected_option_id !== 'second';
                                const replies = i === entries.length - 1 && !isPast ? message?.suggestedActions || [] : [];
                                const again = message?.unreachable && i === entries.length - 1 && !isPast
                                    ? entries.slice(0, i).reverse().find(e => e.from === 'user')?.text : undefined;

                                const bubble = entry.text && <CoachMessageBubble from={from} last={last}>{entry.text}</CoachMessageBubble>;
                                const below = (
                                    <>
                                        {options.length > 0 && (
                                            <CoachOptions
                                                options={options}
                                                disabled={isPast || isTyping}
                                                expired={!isPast && now - entry.at > HOUR}
                                                onChoose={option => choose(option, entry.key)}
                                            />
                                        )}
                                        {canUndo && (
                                            <button onClick={() => handleUndo(entry.key)} disabled={isTyping} className={`chat-note ${LINK} mt-1`}>Undo</button>
                                        )}
                                        {message?.failed && (
                                            <p className="chat-note mt-1 ml-auto">
                                                <span className="text-[var(--chat-note-error)]">Not sent.</span>{' '}
                                                <button onClick={() => retryMessage(entry.key)} disabled={isTyping} className={LINK}>Try again</button>
                                            </p>
                                        )}
                                        {again && (
                                            <button onClick={() => sendMessage(again)} disabled={isTyping} className={`${CHIP} mt-2`}>Send again</button>
                                        )}
                                        {replies.length > 0 && (
                                            <div className="mt-2 flex flex-wrap gap-2">
                                                {replies.map(reply => (
                                                    <button key={reply} onClick={() => sendMessage(reply)} disabled={isTyping} className={CHIP}>{reply}</button>
                                                ))}
                                            </div>
                                        )}
                                    </>
                                );

                                return (
                                    <div key={entry.key} className={startsNew(i) ? '' : entries[i - 1].from === from ? 'mt-0.5' : 'mt-3'}>
                                        {startsNew(i) && entry.at > 0 && (
                                            <p className="chat-note mx-auto my-3">
                                                {chatDay(localDate(entry.at), calendarToday)} {clock(entry.at)}
                                            </p>
                                        )}
                                        {from === 'user' ? <>{bubble}{below}</> : (
                                            <>
                                                {bubble && <DonnaRow avatar={last}>{bubble}</DonnaRow>}
                                                <div className="pl-9">{below}</div>
                                            </>
                                        )}
                                    </div>
                                );
                            })}

                            {nudge && (
                                <div className={isEmpty ? 'mt-0.5' : 'mt-3'}>
                                    <ProactiveBanner suggestion={nudge} standsOut={isEmpty} onAct={actOnProactive} onDismiss={dismissProactive} />
                                </div>
                            )}
                            <AnimatePresence initial={false} mode="popLayout">
                                {isEmpty && <QuickCards key="cards" onChoose={quick} />}
                            </AnimatePresence>
                            {isTyping && <div className="mt-3"><TypingBubble slow={isSlow} /></div>}
                        </div>
                    </div>

                    <p role="status" className="sr-only">{isTyping ? `${coachName} is typing` : phase === 'shown' ? 'Loading this chat' : ''}</p>

                    <div ref={foot} className={cn('relative shrink-0 mx-auto w-full max-w-[720px] px-4 pt-2 max-md:px-2.5 max-md:pt-1.5 max-md:pb-[max(8px,var(--safe-bottom))] md:pb-3', isBehindChats)}>
                        {hasNewBelow && (
                            <button
                                onClick={toBottom}
                                className="chat-surface absolute -top-10 left-1/2 -translate-x-1/2 z-10 min-h-9 px-3.5 flex items-center gap-1 rounded-full text-[13px] text-[var(--text-primary)]"
                            >
                                New message <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                        )}

                        {error && (
                            <div role="alert" className="chat-note mb-2 flex items-center gap-2">
                                <span className="flex-1 text-[13px] text-[var(--chat-note-error)]">{error}</span>
                                <button onClick={clearError} aria-label="Dismiss error" className="w-9 h-9 -my-1 flex items-center justify-center rounded-full">
                                    <X className="w-4 h-4" aria-hidden="true" />
                                </button>
                            </div>
                        )}

                        {isPast ? (
                            <div className="py-2 flex justify-center">
                                <button onClick={backToToday} className={CHIP}>Back to today</button>
                            </div>
                        ) : (
                            <>
                                {prompts === 'row' && <div className={cn('coach-fade mb-2 flex flex-wrap gap-2 max-md:-mx-2.5 max-md:-mt-1.5 max-md:mb-0.5 max-md:px-2.5 max-md:py-1.5 max-md:flex-nowrap max-md:overflow-x-auto max-md:[scrollbar-width:none]', roomForThemes)}>
                                    {(Object.keys(QUICK_ACTION_LABELS) as QuickAction[]).map(action => (
                                        <button key={action} onClick={() => quick(action)} disabled={isTyping} className={CHIP}>{QUICK_ACTION_LABELS[action]}</button>
                                    ))}
                                </div>}
                                <form onSubmit={submit} className={cn('flex items-end gap-2', roomForThemes)}>
                                    <textarea
                                        ref={textarea}
                                        rows={1}
                                        value={input}
                                        onChange={e => setInput(e.target.value)}
                                        onKeyDown={onKeyDown}
                                        maxLength={MAX_LENGTH}
                                        placeholder={`Message ${coachName}`}
                                        aria-label={`Message ${coachName}`}
                                        className="flex-1 min-w-0 min-h-11 resize-none chat-surface chat-focus-inside rounded-[22px] px-4 py-[10px] text-base md:text-[15px] leading-[22px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] placeholder:truncate"
                                    />
                                    {isLoading && abortController ? (
                                        <button type="button" onClick={stop} aria-label="Stop" className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center bg-[var(--text-primary)] text-[var(--color-bg-primary)]">
                                            <Square className="w-3.5 h-3.5" fill="currentColor" aria-hidden="true" />
                                        </button>
                                    ) : (
                                        <button type="submit" disabled={isTyping || !input.trim()} aria-label="Send" className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center border border-[var(--bubble-line)] bg-[var(--color-primary-soft)] text-white disabled:bg-[var(--chat-surface)] disabled:text-[var(--text-tertiary)]">
                                            <ArrowUp className="w-5 h-5" aria-hidden="true" />
                                        </button>
                                    )}
                                </form>
                            </>
                        )}
                    </div>
                </div>

                {showThemes && <ChatThemePanel theme={theme} picture={picture} mode={mode} onChoose={onChooseTheme} onClose={closeThemes} />}
            </div>

            {asking && (
                <ConfirmDialog
                    text={asking.option.tradeoff.warning}
                    onCancel={() => setAsking(null)}
                    onConfirm={() => {
                        setAsking(null);
                        void apply(asking.option, asking.messageId);
                    }}
                />
            )}
        </>
    );
}
