'use client';

import { FormEvent, KeyboardEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { setReviewPlace } from '@/components/daily-review/review-row';
import { useSearchParams } from 'next/navigation';
import { useTheme } from '@/components/theme-provider';
import { useToast } from '@/components/ui/toast';
import { usePremiumCalendar } from '@/components/calendar/premium-calendar-styles';
import { apiClient } from '@/lib/api-client';
import type { ChatTheme } from '@/lib/chat-themes';
import { quickPromptsAs } from '@/lib/quick-prompts';
import { getFirstName } from '@/lib/profile-name';
import { useCoach, type QuickAction } from '@/hooks/use-coach';
import type { ChatPicture } from '@/hooks/use-chat-picture';
import { useAboveKeyboard } from '@/hooks/use-above-keyboard';
import { useIsPhone } from '@/hooks/use-is-phone';
import { useKeyboardLift } from '@/hooks/use-keyboard-lift';
import { useUserStore } from '@/stores';
import type { ProposedOption } from '@/types/coach-v4';
import { asking as before, freshAhead, isFresh, keepAhead } from '@/lib/ahead';
import type { PastChat } from './ChatList';
import { useLoad } from '@/components/ui/handoff';
import { ChatThemePanel } from './ChatThemePanel';
import { ChatView, entriesOf, MAX_LENGTH } from './ChatView';
import { ConfirmDialog, confirmFirst } from '@/components/ui/confirm-dialog';

interface CoachChatProps {
    /** Opened by a link that asks something, which is about to be sent. */
    isAsking: boolean;
    theme: ChatTheme;
    picture: ChatPicture;
    /** Null goes back to the default. */
    onChooseTheme: (theme: ChatTheme | null) => void;
    onCalendarUpdate?: () => void;
}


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
    const [chats, setChats] = useState<PastChat[]>(() => freshAhead('chats') ?? []);
    const [isLoadingChats, setIsLoadingChats] = useState(() => !isFresh('chats'));
    const [chatsFailed, setChatsFailed] = useState(false);
    const [showChats, setShowChats] = useState(false);
    const [asking, setAsking] = useState<{ option: ProposedOption; messageId: string } | null>(null);
    const [isApplying, setIsApplying] = useState(false);
    const [hasNewBelow, setHasNewBelow] = useState(false);
    const [isSlow, setIsSlow] = useState(false);
    const [isFirstLoad, setIsFirstLoad] = useState(() => !isFresh('chat'));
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
        const asked = before('chats');
        apiClient.get<any>('/api/coach/conversations')
            .then(res => {
                if (res?.conversations) keepAhead('chats', res.conversations, asked);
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

    // A review that is due has a row above the thread. Who has scrolled up to read keeps their place when it comes or goes.
    const reviewRow = useRef<ResizeObserver | null>(null);
    const onReviewPlace = useCallback((place: HTMLDivElement | null) => {
        reviewRow.current?.disconnect();
        setReviewPlace(place);
        if (!place) return;
        let height = place.offsetHeight;
        reviewRow.current = new ResizeObserver(() => {
            const change = place.offsetHeight - height;
            height += change;
            if (thread.current && !atBottom.current) thread.current.scrollTop += change;
        });
        reviewRow.current.observe(place);
    }, []);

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
        // While she answers a message, the next one waits for its turn
        if (!text || isApplying || (isLoading && !abortController)) return;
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

    const entries = entriesOf(messages);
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
    const toggleThemes = () => {
        setShowChats(false);
        setShowThemes(!showThemes);
    };
    const toggleChats = () => {
        setShowThemes(false);
        setShowChats(!showChats);
    };
    const closeChats = () => {
        setShowChats(false);
        chatsButton.current?.focus();
    };

    return (
        <>
            <ChatView
                theme={theme}
                pictureUrl={picture.url}
                canStop={isLoading && !!abortController}
                reviewPlace={onReviewPlace}
                panel={showThemes && <ChatThemePanel theme={theme} picture={picture} mode={mode} onChoose={onChooseTheme} onClose={closeThemes} />}
                {...{ entries, isPhone, isThere, isEmpty, phase, nudge, showChats, showThemes, hasNewBelow, isSlow, isTyping, isPast, hasMore, isLoadingHistory, isLoadingChats, chatsFailed, chats, today, conversationId, error, prompts, input, firstName, now }}
                {...{ restart, loadAgain, onScroll, showEarlier, toBottom, open, deleteChat, choose, handleUndo, retryMessage, sendMessage, actOnProactive, dismissProactive, quick, clearError, backToToday, submit, setInput, onKeyDown, stop, toggleThemes, toggleChats, closeChats }}
                {...{ column, thread, foot, textarea, themeButton, chatsButton }}
            />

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
