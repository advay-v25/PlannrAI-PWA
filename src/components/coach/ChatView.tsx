'use client';

import type { CSSProperties, FormEvent, KeyboardEvent, ReactNode, RefObject } from 'react';
import { AnimatePresence } from 'framer-motion';
import { ArrowUp, ChevronDown, History, Palette, Square, X } from 'lucide-react';
import { useTheme } from '@/components/theme-provider';
import { Handoff, LoadProblem, skeletonLook } from '@/components/ui/handoff';
import type { CoachMessage, QuickAction } from '@/hooks/use-coach';
import { useCoachName } from '@/hooks/use-coach-name';
import { chatThemeVars, type ChatTheme } from '@/lib/chat-themes';
import { oldButtons } from '@/lib/coach/old-buttons';
import { QUICK_ACTION_LABELS } from '@/lib/coach/wording';
import type { LoadPhase } from '@/lib/loading';
import type { quickPromptsAs } from '@/lib/quick-prompts';
import { cn } from '@/lib/utils';
import type { ProactiveSuggestion, ProposedOption } from '@/types/coach-v4';
import { ChatList, type PastChat } from './ChatList';
import { ChatWhen, localDate, whenSaid } from './ChatWhen';
import { CoachBackdrop, CoachBar } from './CoachFrame';
import { CoachMessageBubble, DonnaAvatar, DonnaRow, TypingBubble } from './CoachMessageBubble';
import { CoachOptions } from './CoachOptions';
import { BubblesSkeleton, ChatListSkeleton } from './CoachSkeleton';
import { CHIP, ProactiveBanner } from './ProactiveBanner';
import { QuickCards } from './QuickCards';

const HOUR = 60 * 60 * 1000;
/** Matches the server's limit. */
export const MAX_LENGTH = 1000;
const LINK = 'underline underline-offset-2 disabled:no-underline';
const ICON_BUTTON = 'w-11 h-11 max-md:w-9.5 max-md:h-9.5 max-md:relative max-md:after:absolute max-md:after:-inset-[3px] shrink-0 flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)]';


export interface Entry {
    key: string;
    from: 'user' | 'assistant';
    text: string;
    at: number;
    /** Missing on the bubble that shows which option was tapped. */
    message?: CoachMessage;
}

/** What is on screen, in order. A tapped option shows as something the user said, just before Donna's reply to it. */
export const entriesOf = (messages: CoachMessage[]): Entry[] => messages.flatMap(message => {
    const at = message.timestamp || 0;
    const entry: Entry = { key: message.id, from: message.role, text: message.content || '', at, message };
    return message.choice ? [{ key: `${message.id}-choice`, from: 'user' as const, text: message.choice, at }, entry] : [entry];
});

export interface ChatViewProps {
    theme: ChatTheme;
    pictureUrl?: string | null;
    entries: Entry[];
    isPhone: boolean;
    phase: LoadPhase;
    isThere: boolean;
    /** Nothing was said yet: the greeting, and what can be asked. */
    isEmpty: boolean;
    nudge: ProactiveSuggestion | null;
    showChats: boolean;
    showThemes: boolean;
    hasNewBelow: boolean;
    isSlow: boolean;
    isTyping: boolean;
    canStop: boolean;
    isPast: boolean;
    hasMore: boolean;
    isLoadingHistory: boolean;
    isLoadingChats: boolean;
    chatsFailed: boolean;
    chats: PastChat[];
    today: string | null;
    conversationId: string | null;
    error: string | null;
    prompts: ReturnType<typeof quickPromptsAs>;
    input: string;
    firstName: string | null;
    now: number;
    /** Next to the chat: the themes. */
    panel?: ReactNode;
    /** Where a review that is due asks to be opened. The preview has none. */
    reviewPlace?: (place: HTMLDivElement | null) => void;

    restart: () => void;
    loadAgain: () => void;
    onScroll: () => void;
    showEarlier: () => void;
    toBottom: () => void;
    open: (chat: PastChat) => void;
    deleteChat: (id: string) => void;
    choose: (option: ProposedOption, messageId: string) => void;
    handleUndo: (messageId: string) => void;
    retryMessage: (messageId: string) => void;
    sendMessage: (text: string) => void;
    actOnProactive: () => void;
    dismissProactive: () => void;
    quick: (action: QuickAction) => void;
    clearError: () => void;
    backToToday: () => void;
    submit: (e?: FormEvent) => void;
    setInput: (text: string) => void;
    onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
    stop: () => void;
    toggleThemes: () => void;
    toggleChats: () => void;
    closeChats: () => void;

    column: RefObject<HTMLDivElement | null>;
    thread: RefObject<HTMLDivElement | null>;
    foot: RefObject<HTMLDivElement | null>;
    textarea: RefObject<HTMLTextAreaElement | null>;
    themeButton: RefObject<HTMLButtonElement | null>;
    chatsButton: RefObject<HTMLButtonElement | null>;
}

/** How the coach looks, given the chat. It loads and sends nothing itself: `CoachChat` does, and the preview in the menu has no chat. */
export function ChatView({
    theme, pictureUrl, panel, reviewPlace, canStop,
    entries, isPhone, isThere, isEmpty, phase, nudge, showChats, showThemes, hasNewBelow, isSlow, isTyping, isPast, hasMore, isLoadingHistory, isLoadingChats, chatsFailed, chats, today, conversationId, error, prompts, input, firstName, now,
    restart, loadAgain, onScroll, showEarlier, toBottom, open, deleteChat, choose, handleUndo, retryMessage, sendMessage, actOnProactive, dismissProactive, quick, clearError, backToToday, submit, setInput, onKeyDown, stop, toggleThemes, toggleChats, closeChats,
    column, thread, foot, textarea, themeButton, chatsButton,
}: ChatViewProps) {
    const { resolvedTheme: mode } = useTheme();
    const coachName = useCoachName();
    const calendarToday = localDate(now);
    /** They lie over the chat, on the same background. */
    const isBehindChats = showChats && 'max-md:invisible';
    /** On a phone the theme panel needs the space. */
    const roomForThemes = showThemes && 'max-md:hidden';
    const startsNew = (i: number) => i === 0 || entries[i].at - entries[i - 1].at >= HOUR;
    const plain = theme.background === 'none';
    const old = oldButtons(entries.flatMap(e => e.message ?? []));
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
                onClick={toggleThemes}
                aria-expanded={showThemes}
                aria-label="Chat theme"
                title="Chat theme"
                className={ICON_BUTTON}
            >
                <Palette className="w-5 h-5" aria-hidden="true" />
            </button>
            <button
                ref={chatsButton}
                onClick={toggleChats}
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
            {isPhone && <CoachBar theme={theme} mode={mode} pictureUrl={pictureUrl}>{themeAndChats}</CoachBar>}
            {isPhone && <CoachBackdrop theme={theme} mode={mode} pictureUrl={pictureUrl} />}
            <div className="chat-look relative isolate flex flex-col md:flex-row h-full" style={chatThemeVars(theme, mode, pictureUrl) as CSSProperties}>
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

                    {reviewPlace && <div ref={reviewPlace} className={cn('shrink-0', isBehindChats)} />}

                    {showChats && (
                        <div
                            className="md:hidden absolute inset-0 z-20 overflow-y-auto pt-2 pb-[calc(var(--safe-bottom)+0.5rem)]"
                            onKeyDown={e => {
                                if (e.key !== 'Escape') return;
                                closeChats();
                            }}
                        >
                            <h2 className="chat-note mx-[11px] mb-1"><span className="text-[15px] font-semibold text-[var(--text-primary)]">Chats</span></h2>
                            {chatList}
                        </div>
                    )}

                    <ChatWhen key={conversationId ?? 'today'} thread={thread} today={calendarToday} isThere={isThere && entries.length > 0} count={entries.length} className={isBehindChats || undefined} />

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
                                const options = message?.role === 'assistant' && !message.selected_option_id && !old.has(message.id)
                                    // The offer to have both goes with the move it is about
                                    ? (message.options || []).filter(o => !o.second || (message.undoToken && !isPast && now - entry.at <= HOUR)) : [];
                                // With a second one added, the Undo under that answer is the one to use
                                const canUndo = from === 'assistant' && message?.undoToken && !isPast && message.selected_option_id !== 'second';
                                const replies = i === entries.length - 1 && !isPast ? message?.suggestedActions || [] : [];
                                const again = message?.unreachable && i === entries.length - 1 && !isPast
                                    ? entries.slice(0, i).reverse().find(e => e.from === 'user' && e.message)?.key : undefined;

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
                                            <button onClick={() => handleUndo(entry.key)} disabled={isTyping} className={`chat-note ${LINK} ${options.some(o => o.another) ? 'mt-2' : 'mt-1'}`}>Undo</button>
                                        )}
                                        {message?.failed && (
                                            <p className="chat-note mt-1 ml-auto">
                                                <span className="text-[var(--chat-note-error)]">Not sent.</span>{' '}
                                                <button onClick={() => retryMessage(entry.key)} disabled={isTyping} className={LINK}>Try again</button>
                                            </p>
                                        )}
                                        {again && (
                                            <button onClick={() => retryMessage(again)} disabled={isTyping} className={`${CHIP} mt-2`}>Try again</button>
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
                                    <div key={entry.key} data-at={entry.at} className={startsNew(i) ? '' : entries[i - 1].from === from ? 'mt-0.5' : 'mt-3'}>
                                        {startsNew(i) && entry.at > 0 && (
                                            // The first one of a day stands out from those that only say a later time
                                            <p data-note className={cn('chat-note mx-auto my-3', (i === 0 || localDate(entries[i - 1].at) !== localDate(entry.at)) && 'font-semibold')}>
                                                {whenSaid(entry.at, calendarToday)}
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
                                    {canStop && !input.trim() ? (
                                        <button type="button" onClick={stop} aria-label="Stop" className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center bg-[var(--text-primary)] text-[var(--color-bg-primary)]">
                                            <Square className="w-3.5 h-3.5" fill="currentColor" aria-hidden="true" />
                                        </button>
                                    ) : (
                                        <button type="submit" disabled={(isTyping && !canStop) || !input.trim()} aria-label="Send" className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center border border-[var(--bubble-line)] bg-[var(--color-primary-soft)] text-white disabled:bg-[var(--chat-surface)] disabled:text-[var(--text-tertiary)]">
                                            <ArrowUp className="w-5 h-5" aria-hidden="true" />
                                        </button>
                                    )}
                                </form>
                            </>
                        )}
                    </div>
                </div>

                {panel}
            </div>
        </>
    );
}
