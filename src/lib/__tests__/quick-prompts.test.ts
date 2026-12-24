/** Prompt 66: large cards in a new chat, the small row after that, never both and neither while loading. */
import { quickPromptsAs } from '../quick-prompts';

const NEW = { isPast: false, isFirstLoad: false, hasMessages: false, isTyping: false, isAsking: false };

it.each([
    ['a new chat', {}, 'cards'],
    ['while it loads', { isFirstLoad: true }, 'none'],
    ['while it loads, opened from Home', { isFirstLoad: true, isAsking: true }, 'none'],
    ['a saved chat on screen while it loads', { isFirstLoad: true, hasMessages: true }, 'row'],
    ['after a message', { hasMessages: true }, 'row'],
    ['Donna is typing', { isTyping: true }, 'row'],
    ['opened from Home with an action', { isAsking: true }, 'row'],
    ['a past day', { isPast: true, hasMessages: true }, 'none'],
    ['a past day without messages', { isPast: true }, 'none'],
])('%s', (_when, now, expected) => {
    expect(quickPromptsAs({ ...NEW, ...now })).toBe(expected);
});
