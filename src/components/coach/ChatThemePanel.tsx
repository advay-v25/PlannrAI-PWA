'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { CHAT_BACKGROUNDS, CHAT_THEMES, chatColours, type ChatBackground, type ChatMode, type ChatTheme, type ChatThemeId } from '@/lib/chat-themes';
import { cn } from '@/lib/utils';

interface ChatThemePanelProps {
    theme: ChatTheme;
    mode: ChatMode;
    /** Null goes back to the default. */
    onChoose: (theme: ChatTheme | null) => void;
    onClose: () => void;
}

const BACKGROUND_NAMES: Record<ChatBackground, string> = { solid: 'Solid', gradient: 'Gradient', none: 'None' };

/** The background, with one bubble from each side. */
function Preview({ color, background, mode, chosen }: { color: ChatThemeId; background: ChatBackground; mode: ChatMode; chosen: boolean }) {
    const { me, them, solid, gradient } = chatColours(color, mode);
    const line = mode === 'dark' ? 'rgba(255,255,255,.26)' : 'rgba(0,0,0,.14)';
    const plain = background === 'none';
    return (
        <span
            aria-hidden="true"
            className={cn(
                'h-12 md:h-14 w-full rounded-xl p-2 flex flex-col justify-center gap-1.5 border border-[var(--glass-border-hover)]',
                chosen && 'ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--color-bg-primary)]',
            )}
            style={{ background: plain ? 'var(--color-bg-primary)' : background === 'solid' ? solid : gradient }}
        >
            <span className="h-3 w-3/5 rounded-full border" style={{ background: plain ? 'var(--bubble-them)' : them, borderColor: line }} />
            <span className="h-3 w-1/2 self-end rounded-full border" style={{ background: me, borderColor: line }} />
        </span>
    );
}

/** Beside the chat on a computer, below it on a phone, so that the chat stays in view. */
export function ChatThemePanel({ theme, mode, onChoose, onClose }: ChatThemePanelProps) {
    const panel = useRef<HTMLElement>(null);
    const close = useRef(onClose);
    useEffect(() => { close.current = onClose; });

    useEffect(() => {
        panel.current?.focus();
        const onKeyDown = (e: KeyboardEvent) => {
            // An open dialog closes first
            if (e.key === 'Escape' && !document.querySelector('dialog[open]')) close.current();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, []);

    const button = 'min-w-0 scroll-mt-16 flex flex-col items-center gap-1.5 rounded-xl p-1 text-xs text-[var(--text-primary)]';

    return (
        <section
            ref={panel}
            tabIndex={-1}
            aria-labelledby="chat-theme-title"
            className="relative z-10 shrink-0 max-h-[55%] md:max-h-none md:w-72 overflow-y-auto overscroll-contain bg-[var(--color-bg-primary)] border-t md:border-t-0 md:border-l border-[var(--glass-border-hover)] rounded-t-2xl md:rounded-none outline-none!"
        >
            <div className="sticky top-0 z-10 h-14 pl-4 pr-2 flex items-center bg-[var(--color-bg-primary)]">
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
            </div>
        </section>
    );
}
