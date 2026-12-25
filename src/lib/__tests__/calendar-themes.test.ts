/** Prompt 75: every block looks the same in a theme, and its title alone has to say what kind it is. */
import { BLOCK_TITLES, CALENDAR_BACKGROUNDS, calendarThemeLike, calendarThemeVars, cleanCalendarTheme, sameCalendarTheme } from '../calendar-themes';
import { CHAT_THEMES, chatColours, contrast, DEFAULT_CHAT_THEME, type ChatMode } from '../chat-themes';

const looks = CHAT_THEMES.flatMap(({ id }) => CALENDAR_BACKGROUNDS.flatMap(background =>
    (['dark', 'light'] as ChatMode[]).map(mode => ({ color: id, background, mode }))));

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const mix = (over: string, under: string, amount: number) =>
    '#' + rgb(over).map((v, i) => Math.round(v * amount + rgb(under)[i] * (1 - amount)).toString(16).padStart(2, '0')).join('');

/** How different two colours look (CIE76). From about 10 on, the difference is plain at a glance. */
function difference(a: string, b: string): number {
    const lab = (hex: string) => {
        const [r, g, bl] = rgb(hex).map(v => v / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        const [x, y, z] = [(0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.9505, 0.2126 * r + 0.7152 * g + 0.0722 * bl, (0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.089]
            .map(t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116));
        return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
    };
    const [p, q] = [lab(a), lab(b)];
    return Math.hypot(...p.map((v, i) => v - q[i]));
}

it('has fourteen looks in two modes', () => expect(looks).toHaveLength(7 * 2 * 2));

it.each(looks)('$color, $background, $mode is readable', ({ color, background, mode }) => {
    const vars = calendarThemeVars({ color, background }, mode);
    const block = vars['--cal-block']!;
    const titles = Object.keys(BLOCK_TITLES[mode]).map(kind => vars[`--cal-${kind}`]!);
    for (const text of [...titles, vars['--cal-time']!]) expect(contrast(block, text)).toBeGreaterThanOrEqual(4.5);
    // Travel is on the anchor's own tint
    const band = mix(vars['--cal-fixed']!, block, mode === 'dark' ? 0.1 : 0.07);
    expect(contrast(band, vars['--cal-travel']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(vars['--cal-chosen']!, vars['--cal-chosen-text']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(block, vars['--cal-tick']!)).toBeGreaterThanOrEqual(3);
});

it.each(looks)('$color, $background, $mode uses the colours of the coach', ({ color, background, mode }) => {
    const vars = calendarThemeVars({ color, background }, mode);
    const coach = chatColours(color, mode);
    expect(vars['--cal-background']).toBe(coach[background]);
    // The bars and every block: one surface
    expect([vars['--cal-block'], vars['--color-bg-primary']]).toEqual([coach.them, coach.them]);
});

it.each(['dark', 'light'] as const)('Mind, Body and Craft are plainly different in %s mode', mode => {
    const { mind, body, craft } = BLOCK_TITLES[mode];
    for (const [a, b] of [[mind, body], [mind, craft], [body, craft]]) expect(difference(a, b)).toBeGreaterThan(30);
});

it('leaves the default to globals.css', () => {
    expect(calendarThemeVars(null, 'dark')).toEqual({});
    expect(calendarThemeVars(null, 'light')).toEqual({});
});

it.each([
    null, undefined, 'ocean', 7, [], {}, { color: 'ocean' }, { background: 'solid' }, { color: 'pink', background: 'solid' },
    { color: 'ocean', background: 'none' }, { color: 'ocean', background: 'picture' }, { color: 'ocean', background: 'url(https://example.com/x)' },
    { color: 'constructor', background: 'solid' }, { color: ['ocean'], background: 'solid' },
])('%j is not a theme, so it means the default', junk => expect(cleanCalendarTheme(junk)).toBeNull());

it('keeps only the two ids', () => {
    expect(cleanCalendarTheme({ color: 'gold', background: 'solid', dim: 20, css: 'red' })).toEqual({ color: 'gold', background: 'solid' });
});

it.each([
    [{ color: 'plum', background: 'solid' }, { color: 'plum', background: 'solid' }],
    [{ color: 'plum', background: 'gradient' }, { color: 'plum', background: 'gradient' }],
    [{ color: 'plum', background: 'picture', dim: 40 }, { color: 'plum', background: 'gradient' }],
    [{ color: 'plum', background: 'none' }, null],
    [DEFAULT_CHAT_THEME, { color: 'midnight', background: 'gradient' }],
] as const)('matching the coach: %j gives %j', (coach, calendar) => {
    expect(calendarThemeLike(coach)).toEqual(calendar);
    expect(sameCalendarTheme(calendarThemeLike(coach), calendar)).toBe(true);
});

it.each(['dark', 'light'] as const)('nothing that lies on the background is see-through (%s)', mode => {
    const vars = calendarThemeVars({ color: 'ocean', background: 'gradient' }, mode);
    const surfaces = Object.entries(vars).filter(([name]) => /^--(glass-bg|color-bg|chat-surface|cal-block)/.test(name));
    expect(surfaces.map(([name]) => name)).toContain('--glass-bg-active'); // ghosts with reduced motion
    for (const [name, value] of surfaces) expect([name, value]).toEqual([name, expect.not.stringMatching(/rgba|transparent/)]);
});
