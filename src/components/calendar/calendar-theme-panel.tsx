'use client';

import { CHOICE, CHOSEN, PREVIEW, SECTION_TITLE, ThemePanel } from '@/components/ui/theme-panel';
import { BLOCK_TITLES, CALENDAR_BACKGROUNDS, calendarThemeLike, calendarThemeVars, sameCalendarTheme, type CalendarTheme } from '@/lib/calendar-themes';
import { CHAT_THEMES, type ChatMode, type ChatTheme } from '@/lib/chat-themes';
import { cn } from '@/lib/utils';
import { wipeFrom } from '@/lib/wipe';

interface CalendarThemePanelProps {
    /** Null is the default. */
    theme: CalendarTheme | null;
    /** The coach's, to take over. */
    coach: ChatTheme;
    mode: ChatMode;
    covered: boolean;
    onChoose: (theme: CalendarTheme | null) => void;
    onClose: () => void;
}

const BACKGROUND_NAMES = { gradient: 'Gradient', solid: 'Solid' };

/** The background, with a Mind, a Body and a Craft block. */
function Preview({ theme, mode, chosen }: { theme: CalendarTheme | null; mode: ChatMode; chosen: boolean }) {
    const titles = BLOCK_TITLES[mode];
    const vars = calendarThemeVars(theme, mode);
    return (
        <span
            aria-hidden="true"
            className={cn(PREVIEW, 'flex-row items-start justify-start gap-1', chosen && CHOSEN)}
            style={{ background: vars['--cal-background'] ?? 'var(--cal-plain)' }}
        >
            {([['mind', 'h-5'], ['body', 'h-7'], ['craft', 'h-4']] as const).map(([pillar, height]) => (
                <span
                    key={pillar}
                    className={cn('flex-1 min-w-0 rounded border p-1', height)}
                    style={{ background: vars['--cal-block'] ?? 'var(--cal-plain-block)', borderColor: vars['--cal-line'] ?? 'var(--cal-plain-line)' }}
                >
                    <span className="block h-1 rounded-full" style={{ background: titles[pillar] }} />
                </span>
            ))}
        </span>
    );
}

export function CalendarThemePanel({ theme, coach, mode, covered, onChoose, onClose }: CalendarThemePanelProps) {
    const like = calendarThemeLike(coach);
    const background = theme?.background ?? 'gradient';
    /** The new look spreads out from the button, unless it is the one that is on. */
    const pick = (button: Element, next: CalendarTheme | null) =>
        sameCalendarTheme(theme, next) ? onChoose(next) : wipeFrom(button, () => onChoose(next));

    return (
        <ThemePanel
            id="calendar-theme"
            title="Calendar theme"
            plain={!theme}
            page=".calendar-page"
            covered={covered}
            // On a phone its colour runs on behind the navigation, like the calendar's background
            className="max-h-[55%] border-t rounded-t-2xl themed:max-md:max-h-[calc(55%+3rem)] themed:max-md:pb-28 themed:max-md:scroll-pb-28 lg:max-h-none lg:w-72 lg:border-t-0 lg:border-l lg:rounded-none"
            onReset={button => pick(button, null)}
            onClose={onClose}
        >
            <div role="group" aria-label="Colour" className="grid grid-cols-4 lg:grid-cols-2 gap-2">
                <button onClick={e => pick(e.currentTarget, null)} aria-pressed={!theme} className={CHOICE}>
                    <Preview theme={null} mode={mode} chosen={!theme} />
                    Default
                </button>
                {CHAT_THEMES.map(({ id, name }) => (
                    <button key={id} onClick={e => pick(e.currentTarget, { color: id, background })} aria-pressed={theme?.color === id} className={CHOICE}>
                        <Preview theme={{ color: id, background }} mode={mode} chosen={theme?.color === id} />
                        {name}
                    </button>
                ))}
            </div>

            {theme && (
                <div role="group" aria-labelledby="calendar-background-title">
                    <h3 id="calendar-background-title" className={cn('px-1 mb-1', SECTION_TITLE)}>Background</h3>
                    <div className="grid grid-cols-4 lg:grid-cols-2 gap-2">
                        {CALENDAR_BACKGROUNDS.map(kind => (
                            <button key={kind} onClick={e => pick(e.currentTarget, { ...theme, background: kind })} aria-pressed={theme.background === kind} className={CHOICE}>
                                <Preview theme={{ ...theme, background: kind }} mode={mode} chosen={theme.background === kind} />
                                {BACKGROUND_NAMES[kind]}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {!sameCalendarTheme(theme, like) && (
                <button onClick={e => pick(e.currentTarget, like)} className="mx-1 min-h-11 px-4 rounded-full border border-[var(--glass-border-hover)] text-[13px] text-[var(--text-primary)] hover:bg-[var(--glass-bg-hover)]">
                    Match my coach
                </button>
            )}
        </ThemePanel>
    );
}
