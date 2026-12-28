'use client';

import { useEffect, useId, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import { CHOICE, CHOSEN, PREVIEW, SECTION_TITLE, ThemePanel } from '@/components/ui/theme-panel';
import { CHAT_BACKGROUNDS, CHAT_THEMES, chatColours, type ChatBackground, type ChatMode, type ChatTheme, type ChatThemeId, DEFAULT_CHAT_THEME, DEFAULT_DIM, MAX_DIM } from '@/lib/chat-themes';
import type { ChatPicture } from '@/hooks/use-chat-picture';
import { PICTURE_TYPES } from '@/lib/chat-picture';
import { SkeletonLine } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { wipeFrom } from '@/lib/wipe';

interface ChatThemePanelProps {
    theme: ChatTheme;
    picture: ChatPicture;
    mode: ChatMode;
    /** Null goes back to the default. */
    onChoose: (theme: ChatTheme | null) => void;
    onClose: () => void;
}

type Plain = Exclude<ChatBackground, 'picture'>;
const BACKGROUND_NAMES: Record<Plain, string> = { solid: 'Solid', gradient: 'Gradient', none: 'None' };

/** Dimming is only for a picture. */
const looksSame = (a: ChatTheme, b: ChatTheme) =>
    a.color === b.color && a.background === b.background && (a.background !== 'picture' || (a.dim ?? DEFAULT_DIM) === (b.dim ?? DEFAULT_DIM));

/** The background, with one bubble from each side. */
function Preview({ color, background, mode, chosen }: { color: ChatThemeId; background: Plain; mode: ChatMode; chosen: boolean }) {
    const { me, them, solid, gradient } = chatColours(color, mode);
    const line = mode === 'dark' ? 'rgba(255,255,255,.26)' : 'rgba(0,0,0,.14)';
    const plain = background === 'none';
    return (
        <span
            aria-hidden="true"
            className={cn(PREVIEW, 'gap-1.5', chosen && CHOSEN)}
            style={{ background: plain ? 'var(--color-bg-primary)' : background === 'solid' ? solid : gradient }}
        >
            <span className="h-3 w-3/5 rounded-full border" style={{ background: plain ? 'var(--bubble-them-plain)' : them, borderColor: line }} />
            <span className="h-3 w-1/2 self-end rounded-full border" style={{ background: me, borderColor: line }} />
        </span>
    );
}

export function ChatThemePanel({ theme, picture, mode, onChoose, onClose }: ChatThemePanelProps) {
    const file = useRef<HTMLInputElement>(null);
    const dimId = useId();

    useEffect(() => {
        // A picture dropped beside the panel would open in place of the app
        const ignore = (e: DragEvent) => e.preventDefault();
        window.addEventListener('dragover', ignore);
        window.addEventListener('drop', ignore);
        return () => {
            window.removeEventListener('dragover', ignore);
            window.removeEventListener('drop', ignore);
        };
    }, []);

    /** "Show your picture" was tapped and the picture is still being loaded for it. */
    const waiting = useRef<ChatTheme | null>(null);
    const latestChoose = useRef(onChoose);
    useEffect(() => { latestChoose.current = onChoose; });
    useEffect(() => {
        // The page may be closed before that is done
        const onLeave = () => {
            if (waiting.current) latestChoose.current(waiting.current);
            waiting.current = null;
        };
        window.addEventListener('pagehide', onLeave);
        return () => window.removeEventListener('pagehide', onLeave);
    }, []);

    /** The new look spreads out from the button, unless it is the one that is on. Null goes back to the default. */
    const pick = (button: Element, changes: Partial<ChatTheme> | null) => {
        const next = changes && { ...(waiting.current ?? theme), ...changes };
        waiting.current = null;
        if (looksSame(theme, next ?? DEFAULT_CHAT_THEME)) onChoose(next);
        else wipeFrom(button, () => onChoose(next));
    };
    /** Loaded first, or the circle would open onto an empty background. */
    const showPicture = async (button: Element, url: string) => {
        if (theme.background === 'picture') return pick(button, {});
        const mine: ChatTheme = { ...theme, background: 'picture' };
        waiting.current = mine;
        const image = new Image();
        image.src = url;
        await image.decode().catch(() => {});
        // Something else may have been chosen since
        if (waiting.current !== mine) return;
        waiting.current = null;
        wipeFrom(button, () => latestChoose.current(mine));
    };

    /** The picture behind the chat now. Null when it should be there and is not. */
    const shown = theme.background === 'picture' ? picture.url : undefined;

    return (
        <ThemePanel
            id="chat-theme"
            title="Chat theme"
            plain={theme.background === 'none'}
            page=".chat-look"
            className="max-h-[55%] md:max-h-none md:w-72 border-t md:border-t-0 md:border-l rounded-t-2xl md:rounded-none"
            onReset={button => pick(button, null)}
            onClose={onClose}
            onDrop={files => { if (files[0]) picture.choose(files[0]); }}
        >
            <div role="group" aria-label="Colour" className="grid grid-cols-4 md:grid-cols-2 gap-2">
                {CHAT_THEMES.map(({ id, name }) => (
                    <button key={id} onClick={e => pick(e.currentTarget, { color: id })} aria-pressed={theme.color === id} className={CHOICE}>
                        <Preview color={id} background="gradient" mode={mode} chosen={theme.color === id} />
                        {name}
                    </button>
                ))}
            </div>

            <div role="group" aria-labelledby="chat-background-title">
                <h3 id="chat-background-title" className={cn('px-1 mb-1', SECTION_TITLE)}>Background</h3>
                <div className="grid grid-cols-3 gap-2">
                    {CHAT_BACKGROUNDS.map(background => (
                        <button key={background} onClick={e => pick(e.currentTarget, { background })} aria-pressed={theme.background === background} className={CHOICE}>
                            <Preview color={theme.color} background={background} mode={mode} chosen={theme.background === background} />
                            {BACKGROUND_NAMES[background]}
                        </button>
                    ))}
                </div>
            </div>

            <div role="group" aria-labelledby="chat-picture-title" className="px-1">
                <h3 id="chat-picture-title" className={cn('mb-2', SECTION_TITLE)}>Your own picture</h3>
                {shown === null && !picture.preparing && (
                    <p className="mb-2 text-[13px] text-[var(--text-primary)]">{picture.unreadable ? "Your picture couldn't be read on this device. Choose it again?" : 'Your picture is on another device. Add it here too?'}</p>
                )}
                <div className="flex items-center gap-3">
                    {(picture.url || picture.preparing) && (
                        <button
                            onClick={e => { if (picture.url) void showPicture(e.currentTarget, picture.url); }}
                            disabled={!picture.url}
                            aria-label="Show your picture"
                            aria-pressed={!!shown}
                            className={cn('w-20 h-14 shrink-0 flex items-center justify-center rounded-xl border border-[var(--glass-border-hover)] bg-cover bg-center', shown && CHOSEN)}
                            style={picture.url ? { backgroundImage: `url("${picture.url}")` } : undefined}
                        >
                            {picture.preparing && (
                                <span aria-hidden="true" className="handoff-skeleton block w-full h-full rounded-[11px]"><SkeletonLine className="h-full rounded-[11px]" /></span>
                            )}
                        </button>
                    )}
                    <button onClick={() => file.current?.click()} className="min-h-11 px-4 rounded-full border border-[var(--glass-border-hover)] text-[13px] text-[var(--text-primary)] hover:bg-[var(--glass-bg-hover)]">
                        {picture.url ? 'Choose another' : 'Choose a picture'}
                    </button>
                </div>
                <input
                    ref={file}
                    type="file"
                    accept={PICTURE_TYPES.join(',')}
                    aria-label="Choose a picture"
                    hidden
                    onChange={e => {
                        const chosen = e.target.files?.[0];
                        e.target.value = ''; // so that the same file can be chosen again
                        if (chosen) picture.choose(chosen);
                    }}
                />
                <p role="status" className="sr-only">{picture.preparing ? 'Preparing your picture' : ''}</p>
                {picture.error && <p role="alert" className="mt-2 text-[13px] text-[#b91c1c] dark:text-[#fca5a5]">{picture.error}</p>}
                <p className="mt-2 text-xs text-[var(--text-tertiary)]">JPG, PNG or WebP, up to 15 MB. Stays on this device.</p>

                {shown && (
                    <div className="mt-1 flex items-center gap-3 text-[13px] text-[var(--text-primary)]">
                        <label htmlFor={dimId}>Dim</label>
                        <input
                            id={dimId}
                            type="range"
                            min={0}
                            max={MAX_DIM}
                            value={theme.dim ?? DEFAULT_DIM}
                            aria-valuetext={`${theme.dim ?? DEFAULT_DIM}%`}
                            onChange={e => onChoose({ ...theme, dim: Number(e.target.value) })}
                            className="flex-1 min-w-0 h-11 accent-[var(--color-primary)]"
                        />
                        <span aria-hidden="true" className="w-9 text-right tabular-nums">{theme.dim ?? DEFAULT_DIM}%</span>
                    </div>
                )}
                {picture.url && (
                    <button onClick={() => { waiting.current = null; picture.remove(); }} className="min-h-11 text-[13px] underline underline-offset-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Remove picture</button>
                )}
            </div>
        </ThemePanel>
    );
}
