'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Around the choice that is on. */
export const CHOSEN = 'ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--chat-surface)]';
/** A preview with its name under it. */
export const CHOICE = 'min-w-0 scroll-mt-16 flex flex-col items-center gap-1.5 rounded-xl p-1 text-xs text-[var(--text-primary)]';
export const PREVIEW = 'h-12 md:h-14 w-full rounded-xl p-2 flex flex-col justify-center border border-[var(--glass-border-hover)]';
export const SECTION_TITLE = 'text-[13px] font-medium text-[var(--text-secondary)]';

interface ThemePanelProps {
    /** For the ids in it. */
    id: string;
    title: string;
    /** Lies on the normal page, not on a coloured background. */
    plain: boolean;
    /** Where it goes: beside the page on a computer, below it on a phone, so that the page stays in view. */
    className: string;
    /** The whole page it belongs to, as a selector. */
    page: string;
    /** Something open on top closes first. */
    covered?: boolean;
    /** With the button, for the new look to spread out from. */
    onReset: (button: Element) => void;
    onClose: () => void;
    onDrop?: (files: FileList) => void;
    children: ReactNode;
}

export function ThemePanel({ id, title, plain, className, page, covered = false, onReset, onClose, onDrop, children }: ThemePanelProps) {
    const panel = useRef<HTMLElement>(null);
    const latest = useRef({ onClose, covered });
    useEffect(() => { latest.current = { onClose, covered }; });

    useEffect(() => {
        panel.current?.focus();
        const onKeyDown = (e: KeyboardEvent) => {
            const isOurs = e.target === document.body || panel.current?.closest(page)?.contains(e.target as Node);
            if (e.key === 'Escape' && isOurs && !e.defaultPrevented && !latest.current.covered && !document.querySelector('dialog[open]')) latest.current.onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [page]);

    const line = plain ? 'border-[var(--glass-border-hover)]' : 'border-[var(--bubble-line)]';

    return (
        <section
            ref={panel}
            tabIndex={-1}
            aria-labelledby={`${id}-title`}
            onDragOver={onDrop && (e => e.preventDefault())}
            onDrop={onDrop && (e => {
                e.preventDefault();
                onDrop(e.dataTransfer.files);
            })}
            className={cn('relative z-10 shrink-0 overflow-y-auto overscroll-contain bg-[var(--chat-surface)] outline-none! shadow-none!', className, line)}
        >
            <div className={cn('sticky top-0 z-10 h-14 pl-4 pr-2 flex items-center bg-[var(--chat-surface)]', line, !plain && 'border-b')}>
                <h2 id={`${id}-title`} className="flex-1 text-[15px] font-semibold text-[var(--text-primary)]">{title}</h2>
                <button onClick={e => onReset(e.currentTarget)} className="min-h-11 px-3 rounded-full text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Reset</button>
                <button onClick={onClose} aria-label="Close" className="w-11 h-11 flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                    <X className="w-5 h-5" aria-hidden="true" />
                </button>
            </div>
            <div className="px-3 pt-1 pb-[calc(env(safe-area-inset-bottom)+1rem)] md:pb-4 space-y-3">{children}</div>
        </section>
    );
}
