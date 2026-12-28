interface ChatNow {
    isPast: boolean;
    /** Since the page was opened. Later ones, when the tab comes back, leave what is there alone. */
    isFirstLoad: boolean;
    hasMessages: boolean;
    isTyping: boolean;
    /** Opened by a link that asks something, which is about to be sent. */
    isAsking: boolean;
}

/**
 * How the three quick prompts show: large cards in a new chat, a small row above the
 * message box once it has started. One value, so it can never be both.
 */
export function quickPromptsAs({ isPast, isFirstLoad, hasMessages, isTyping, isAsking }: ChatNow): 'cards' | 'row' | 'none' {
    if (isPast) return 'none';
    if (hasMessages || isTyping) return 'row';
    if (isFirstLoad) return 'none';
    return isAsking ? 'row' : 'cards';
}
