interface ChatNow {
    isPast: boolean;
    /** False until it is known whose saved chat this is. */
    isReady: boolean;
    isLoadingHistory: boolean;
    /** The coach's current day. Null until the server has answered once. */
    today: string | null;
    hasMessages: boolean;
    isTyping: boolean;
    /** Opened by a link that asks something, which is about to be sent. */
    isAsking: boolean;
}

/**
 * How the three quick prompts show: large cards in a new chat, a small row above the
 * message box once it has started. One value, so it can never be both.
 */
export function quickPromptsAs({ isPast, isReady, isLoadingHistory, today, hasMessages, isTyping, isAsking }: ChatNow): 'cards' | 'row' | 'none' {
    if (isPast) return 'none';
    if (hasMessages || isTyping) return 'row';
    // Later loads, when the tab comes back, leave what is there alone
    if (!isReady || (isLoadingHistory && !today)) return 'none';
    return isAsking ? 'row' : 'cards';
}
