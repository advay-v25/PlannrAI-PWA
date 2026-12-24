'use client';

import { useEffect, useId, useRef } from 'react';
import { Loader2, X } from 'lucide-react';
import { CHAT_BACKGROUNDS, CHAT_THEMES, chatColours, type ChatBackground, type ChatMode, type ChatTheme, type ChatThemeId, DEFAULT_DIM, MAX_DIM } from '@/lib/chat-themes';
import type { ChatPicture } from '@/hooks/use-chat-picture';
import { PICTURE_TYPES } from '@/lib/chat-picture';
import { cn } from '@/lib/utils';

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

const RING = 'ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--chat-surface)]';

/** The background, with one bubble from each side. */
function Preview({ color, background, mode, chosen }: { color: ChatThemeId; background: Plain; mode: ChatMode; chosen: boolean }) {
    const { me, them, solid, gradient } = chatColours(color, mode);
    const line = mode === 'dark' ? 'rgba(255,255,255,.26)' : 'rgba(0,0,0,.14)';
    const plain = background === 'none';
    return (
        <span
            aria-hidden="true"
            className={cn(
                'h-12 md:h-14 w-full rounded-xl p-2 flex flex-col justify-center gap-1.5 border border-[var(--glass-border-hover)]',
                chosen && RING,
            )}
            style={{ background: plain ? 'var(--color-bg-primary)' : background === 'solid' ? solid : gradient }}
        >
            <span className="h-3 w-3/5 rounded-full border" style={{ background: plain ? 'var(--bubble-them-plain)' : them, borderColor: line }} />
            <span className="h-3 w-1/2 self-end rounded-full border" style={{ background: me, borderColor: line }} />
        </span>
    );
}

/** Beside the chat on a computer, below it on a phone, so that the chat stays in view. */
export function ChatThemePanel({ theme, picture, mode, onChoose, onClose }: ChatThemePanelProps) {
    const panel = useRef<HTMLElement>(null);
    const file = useRef<HTMLInputElement>(null);
    const dimId = useId();
    const close = useRef(onClose);
    useEffect(() => { close.current = onClose; });

    useEffect(() => {
        panel.current?.focus();
        const onKeyDown = (e: KeyboardEvent) => {
            const page = panel.current?.parentElement;
            const isOurs = e.target === document.body || page?.contains(e.target as Node);
            // Something open on top closes first
            if (e.key === 'Escape' && isOurs && !e.defaultPrevented && !document.querySelector('dialog[open]')) close.current();
        };
        // A picture dropped beside the panel would open in place of the app
        const ignore = (e: DragEvent) => e.preventDefault();
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('dragover', ignore);
        window.addEventListener('drop', ignore);
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('dragover', ignore);
            window.removeEventListener('drop', ignore);
        };
    }, []);

    const line = theme.background === 'none' ? 'border-[var(--glass-border-hover)]' : 'border-[var(--bubble-line)]';
    /** The picture behind the chat now. Null when it should be there and is not. */
    const shown = theme.background === 'picture' ? picture.url : undefined;
    const button = 'min-w-0 scroll-mt-16 flex flex-col items-center gap-1.5 rounded-xl p-1 text-xs text-[var(--text-primary)]';

    return (
        <section
            ref={panel}
            tabIndex={-1}
            aria-labelledby="chat-theme-title"
            onDragOver={e => e.preventDefault()}
            onDrop={e => {
                e.preventDefault();
                const dropped = e.dataTransfer.files[0];
                if (dropped) picture.choose(dropped);
            }}
            className={cn(
                'relative z-10 shrink-0 max-h-[55%] md:max-h-none md:w-72 overflow-y-auto overscroll-contain bg-[var(--chat-surface)] border-t md:border-t-0 md:border-l rounded-t-2xl md:rounded-none outline-none! shadow-none!',
                line,
            )}
        >
            <div className={cn('sticky top-0 z-10 h-14 pl-4 pr-2 flex items-center bg-[var(--chat-surface)]', line, theme.background !== 'none' && 'border-b')}>
                <h2 id="chat-theme-title" className="flex-1 text-[15px] font-semibold text-[var(--text-primary)]">Chat theme</h2>
                <button onClick={() => onChoose(null)} className="min-h-11 px-3 rounded-full text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Reset</button>
                <button onClick={onClose} aria-label="Close" className="w-11 h-11 flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                    <X className="w-5 h-5" aria-hidden="true" />
                </button>
            </div>

            <div className="px-3 pt-1 pb-4 space-y-3">
                <div role="group" aria-label="Colour" className="grid grid-cols-4 md:grid-cols-2 gap-2">
                    {CHAT_THEMES.map(({ id, name }) => (
                        <button key={id} onClick={() => onChoose({ ...theme, color: id })} aria-pressed={theme.color === id} className={button}>
                            <Preview color={id} background="gradient" mode={mode} chosen={theme.color === id} />
                            {name}
                        </button>
                    ))}
                </div>

                <div role="group" aria-labelledby="chat-background-title">
                    <h3 id="chat-background-title" className="px-1 mb-1 text-[13px] font-medium text-[var(--text-secondary)]">Background</h3>
                    <div className="grid grid-cols-3 gap-2">
                        {CHAT_BACKGROUNDS.map(background => (
                            <button key={background} onClick={() => onChoose({ ...theme, background })} aria-pressed={theme.background === background} className={button}>
                                <Preview color={theme.color} background={background} mode={mode} chosen={theme.background === background} />
                                {BACKGROUND_NAMES[background]}
                            </button>
                        ))}
                    </div>
                </div>

                <div role="group" aria-labelledby="chat-picture-title" className="px-1">
                    <h3 id="chat-picture-title" className="mb-2 text-[13px] font-medium text-[var(--text-secondary)]">Your own picture</h3>
                    {shown === null && !picture.preparing && (
                        <p className="mb-2 text-[13px] text-[var(--text-primary)]">{picture.unreadable ? "Your picture couldn't be read on this device. Choose it again?" : 'Your picture is on another device. Add it here too?'}</p>
                    )}
                    <div className="flex items-center gap-3">
                        {(picture.url || picture.preparing) && (
                            <button
                                onClick={() => onChoose({ ...theme, background: 'picture' })}
                                disabled={!picture.url}
                                aria-label="Show your picture"
                                aria-pressed={!!shown}
                                className={cn('w-20 h-14 shrink-0 flex items-center justify-center rounded-xl border border-[var(--glass-border-hover)] bg-cover bg-center', shown && RING)}
                                style={picture.url ? { backgroundImage: `url("${picture.url}")` } : undefined}
                            >
                                {picture.preparing && (
                                    <span className="p-1 rounded-full bg-[var(--color-bg-primary)]"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /></span>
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
                        <button onClick={picture.remove} className="min-h-11 text-[13px] underline underline-offset-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Remove picture</button>
                    )}
                </div>
            </div>
        </section>
    );
}
