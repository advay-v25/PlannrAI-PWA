/** Prompt 64: every look has to be readable, and nothing saved may reach CSS except through the table. */
import { CHAT_BACKGROUNDS, CHAT_THEMES, chatThemeVars, cleanChatTheme, DEFAULT_CHAT_THEME, getChatTheme, type ChatMode } from '../chat-themes';

const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
    const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
};
/** What globals.css has where the theme leaves it alone. */
const PAGE = { dark: { them: '#1c1c22' }, light: { them: '#ebe7e2' } };

const looks = CHAT_THEMES.flatMap(t => CHAT_BACKGROUNDS.flatMap(background =>
    (['dark', 'light'] as ChatMode[]).map(mode => ({ color: t.id, background, mode }))));

it('has seven colours, each with three backgrounds and two modes', () => {
    expect(looks).toHaveLength(7 * 3 * 2);
    expect(new Set(CHAT_THEMES.map(t => t.id)).size).toBe(7);
});

it.each(looks)('$color, $background, $mode is readable', ({ color, background, mode }) => {
    const vars = chatThemeVars({ color, background }, mode);
    const them = vars['--bubble-them'] ?? PAGE[mode].them;
    expect(contrast(vars['--bubble-me'], vars['--bubble-me-text'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(them, vars['--bubble-them-text'])).toBeGreaterThanOrEqual(4.5);
    if (background === 'solid') {
        expect(contrast(vars['--chat-background'], vars['--chat-note-text'])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(vars['--chat-background'], vars['--chat-note-error'])).toBeGreaterThanOrEqual(4.5);
    }
    if (background === 'gradient') {
        // No loose text: an opaque label under it
        expect(vars['--chat-note']).toBe(them);
        expect(contrast(them, vars['--chat-note-text'])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(them, vars['--chat-note-error'])).toBeGreaterThanOrEqual(4.5);
        expect(vars['--chat-background'].match(/radial-gradient/g)).toHaveLength(4);
    }
});

it.each([
    null, undefined, 'midnight', 7, [], {}, { color: 'midnight' }, { background: 'solid' },
    { color: 'pink', background: 'solid' }, { color: 'plum', background: 'url(https://example.com/x)' },
    { color: 'constructor', background: 'solid' }, { color: ['plum'], background: 'solid' },
])('%j is not a theme, so it means the default', junk => {
    expect(cleanChatTheme(junk)).toBeNull();
    expect(getChatTheme({ bio_data: { chat_theme: junk } })).toEqual(DEFAULT_CHAT_THEME);
});

it('keeps only the two ids', () => {
    expect(cleanChatTheme({ color: 'gold', background: 'none', css: 'red' })).toEqual({ color: 'gold', background: 'none' });
    expect(getChatTheme(null)).toEqual(DEFAULT_CHAT_THEME);
});
