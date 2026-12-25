'use client';

import { createSavedTheme } from '@/hooks/saved-theme';
import { cleanChatTheme, DEFAULT_CHAT_THEME, type ChatTheme } from '@/lib/chat-themes';

const chat = createSavedTheme<ChatTheme>({ field: 'chat_theme', storageKey: 'plannrai-chat-theme', name: 'chat theme', clean: cleanChatTheme });

export const chatThemeKey = chat.keyOf;
/** Null goes back to the default. */
export const chooseChatTheme = chat.choose;
/** As it is now, for something that took a while. */
export const currentChatTheme = (userId: string): ChatTheme => chat.current(userId) ?? DEFAULT_CHAT_THEME;

/** The look of the coach chat. `ready` is false until it is known whose chat this is. */
export function useChatTheme() {
    const saved = chat.useSaved();
    return { ...saved, theme: saved.theme ?? DEFAULT_CHAT_THEME };
}
