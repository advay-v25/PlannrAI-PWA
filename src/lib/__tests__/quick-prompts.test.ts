/** Prompt 66: large cards in a new chat, the small row after that, never both and neither while loading. */
import { quickPromptsAs } from '../quick-prompts';

const NEW = { isPast: false, isReady: true, isLoadingHistory: false, today: '2026-12-24', hasMessages: false, isTyping: false, isAsking: false };

it.each([
    ['a new chat', {}, 'cards'],
    ['before it is known whose chat it is', { isReady: false, today: null }, 'none'],
    ['the first load', { isLoadingHistory: true, today: null }, 'none'],
    ['the first load, opened from Home', { isLoadingHistory: true, today: null, isAsking: true }, 'none'],
    ['the first load failed', { today: null }, 'cards'],
    ['checked again when the tab comes back', { isLoadingHistory: true }, 'cards'],
    ['a saved chat on screen while the server is asked', { isLoadingHistory: true, today: null, hasMessages: true }, 'row'],
    ['after a message', { hasMessages: true }, 'row'],
    ['Donna is typing', { isTyping: true }, 'row'],
    ['opened from Home with an action', { isAsking: true }, 'row'],
    ['a past day', { isPast: true, hasMessages: true }, 'none'],
    ['a past day without messages', { isPast: true }, 'none'],
])('%s', (_when, now, expected) => {
    expect(quickPromptsAs({ ...NEW, ...now })).toBe(expected);
});
