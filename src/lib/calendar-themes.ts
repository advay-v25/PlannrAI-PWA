import { CHAT_THEMES, chatColours, type ChatMode, type ChatTheme, type ChatThemeId } from './chat-themes';

/**
 * The calendar in one of the coach's colours. The colours themselves are the ones in
 * chat-themes.ts. The choice is kept in `profiles.bio_data.calendar_theme`, and there is
 * none for the default: the calendar's own look, whose values are in globals.css.
 */
export const CALENDAR_BACKGROUNDS = ['gradient', 'solid'] as const;

export interface CalendarTheme {
    color: ChatThemeId;
    background: (typeof CALENDAR_BACKGROUNDS)[number];
}

/** The theme, or null if it is not one. Checked when it is saved and again whenever it is read. */
export function cleanCalendarTheme(input: unknown): CalendarTheme | null {
    if (!input || typeof input !== 'object') return null;
    const { color, background } = input as Record<string, unknown>;
    const theme = CHAT_THEMES.find(t => t.id === color);
    const kind = CALENDAR_BACKGROUNDS.find(b => b === background);
    return theme && kind ? { color: theme.id, background: kind } : null;
}

/** The coach's look on the calendar. There are no pictures here, and no background means the default. */
export const calendarThemeLike = ({ color, background }: ChatTheme): CalendarTheme | null =>
    (background === 'none' ? null : { color, background: background === 'solid' ? 'solid' : 'gradient' });

export const sameCalendarTheme = (a: CalendarTheme | null, b: CalendarTheme | null) =>
    a?.color === b?.color && a?.background === b?.background;

/** Only the title says what kind of block it is. `fixed` is for anchors, routines, sleep and winding down. */
export const BLOCK_TITLES = {
    dark: { mind: '#b5a8ec', body: '#97cbad', craft: '#dfc489', fixed: '#a9b3c4', meal: '#dfb0a0', break: '#a1a1aa' },
    light: { mind: '#5b4bb0', body: '#2f7350', craft: '#8a6510', fixed: '#566072', meal: '#9c5641', break: '#52525b' },
} as const;

/** `--text-tertiary` in globals.css. */
const SMALL_TEXT = { dark: '#a1a1aa', light: '#52525b' };

export type CalendarVars = Partial<Record<`--${string}`, string>>;

/** The CSS variables for the calendar, its panel and the block details. Nothing for the default. */
export function calendarThemeVars(theme: CalendarTheme | null, mode: ChatMode): CalendarVars {
    if (!theme) return {};
    const dark = mode === 'dark';
    const { me, meText, them, solid, gradient } = chatColours(theme.color, mode);
    const line = dark ? 'rgba(255,255,255,.26)' : 'rgba(0,0,0,.14)';
    const strong = dark ? '#ffffff' : '#111114';
    const titles = BLOCK_TITLES[mode];
    const tinted = (percent: number) => `color-mix(in srgb, ${them}, ${strong} ${percent}%)`;

    return {
        '--cal-background': theme.background === 'solid' ? solid : gradient,
        // The page's own surfaces, opaque in here: a background can be any colour at any point
        '--color-bg-primary': them,
        '--color-bg-secondary': them,
        '--glass-bg': tinted(8),
        '--glass-bg-active': tinted(8),
        '--glass-bg-hover': tinted(14),
        '--glass-bg-elevated': them,
        '--glass-border': line,
        '--lg-primary-border': line,
        '--bubble-line': line,
        '--chat-surface': them,
        '--chat-ring': strong,
        '--cal-block': them,
        '--cal-line': line,
        '--cal-chosen': me,
        '--cal-chosen-text': meText,
        '--cal-grid': dark ? 'rgba(255,255,255,.17)' : 'rgba(0,0,0,.14)',
        '--cal-today': dark ? 'rgba(255,255,255,.05)' : 'rgba(255,255,255,.18)',
        '--cal-night': `color-mix(in srgb, ${dark ? them : me} ${dark ? 30 : 15}%, transparent)`,
        '--cal-now': strong,
        '--cal-tick': dark ? '#34d399' : '#059669',
        '--cal-mind': titles.mind,
        '--cal-body': titles.body,
        '--cal-craft': titles.craft,
        '--cal-fixed': titles.fixed,
        '--cal-meal': titles.meal,
        '--cal-break': titles.break,
        '--cal-time': SMALL_TEXT[mode],
        '--cal-travel': SMALL_TEXT[mode],
    };
}
