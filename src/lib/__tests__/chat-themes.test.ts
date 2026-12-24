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

const looks = CHAT_THEMES.flatMap(t => [...CHAT_BACKGROUNDS, 'picture' as const].flatMap(background =>
    (['dark', 'light'] as ChatMode[]).map(mode => ({ color: t.id, background, mode }))));

it('has seven colours, each with three backgrounds or a picture, and two modes', () => {
    expect(looks).toHaveLength(7 * 4 * 2);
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
    if (background === 'gradient' || background === 'picture') {
        // No loose text: an opaque label under it
        expect(vars['--chat-note']).toBe(them);
        expect(contrast(them, vars['--chat-note-text'])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(them, vars['--chat-note-error'])).toBeGreaterThanOrEqual(4.5);
        const behind = chatThemeVars({ color, background }, mode, null)['--chat-background'];
        expect(behind.match(/radial-gradient/g)).toHaveLength(4);
    }
});

it.each([
    null, undefined, 'midnight', 7, [], {}, { color: 'midnight' }, { background: 'solid' },
    { color: 'pink', background: 'solid' }, { color: 'plum', background: 'url(https://example.com/x)' },
    { color: 'plum', background: 'picture', dim: 71 }, { color: 'plum', background: 'picture', dim: -1 },
    { color: 'plum', background: 'picture', dim: 1.5 }, { color: 'plum', background: 'picture', dim: '20' }, { color: 'plum', background: 'picture', dim: null },
    { color: 'constructor', background: 'solid' }, { color: ['plum'], background: 'solid' },
])('%j is not a theme, so it means the default', junk => {
    expect(cleanChatTheme(junk)).toBeNull();
    expect(getChatTheme({ bio_data: { chat_theme: junk } })).toEqual(DEFAULT_CHAT_THEME);
});

it('keeps only the ids and the dim value', () => {
    expect(cleanChatTheme({ color: 'gold', background: 'none', css: 'red' })).toEqual({ color: 'gold', background: 'none' });
    expect(cleanChatTheme({ color: 'gold', background: 'picture', dim: 0, url: 'https://example.com' })).toEqual({ color: 'gold', background: 'picture', dim: 0 });
    expect(getChatTheme(null)).toEqual(DEFAULT_CHAT_THEME);
});

it('dims a picture with black in dark mode and white in light mode', () => {
    const show = (mode: ChatMode, dim?: number) => chatThemeVars({ color: 'plum', background: 'picture', dim }, mode, 'blob:x')['--chat-background'];
    expect(show('dark')).toContain('rgba(0,0,0,0.2)');
    expect(show('light', 70)).toContain('rgba(255,255,255,0.7)');
    expect(show('dark')).toContain('url("blob:x") center / cover');
});

it('shows the plain page, not the gradient, while the picture is being looked up', () => {
    expect(chatThemeVars({ color: 'plum', background: 'picture' }, 'dark')['--chat-background']).toBe('var(--color-bg-primary)');
});
