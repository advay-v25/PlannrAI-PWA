'use client';

import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { Activity, X } from 'lucide-react';

/** The place at the top of the chat, below its title. Null when the coach is not open. */
const usePlace = create<{ place: HTMLElement | null }>(() => ({ place: null }));
export const setReviewPlace = (place: HTMLElement | null) => usePlace.setState({ place });

/** In the coach a card would lie over the conversation. There it is one row, and the messages begin below it. */
export function ReviewRow({ title, line, action, onOpen, onClose }: { title: string; line: string; action: string; onOpen: () => void; onClose: () => void }) {
    const place = usePlace(s => s.place);
    if (!place) return null;
    return createPortal(
        <section aria-label={title} data-review-prompt className="flex items-center gap-2.5 max-md:gap-1 min-h-12 pl-4 pr-2 max-md:pl-3 max-md:pr-1 py-1 border-b border-[var(--bubble-line)] bg-[var(--chat-surface)]">
            <Activity className="w-4 h-4 shrink-0 text-[var(--color-primary)] max-md:hidden" aria-hidden="true" />
            <div className="flex-1 min-w-0 md:flex md:items-baseline md:gap-2.5 text-[13px] max-md:text-[12.5px] leading-[18px]">
                <h2 className="shrink-0 truncate font-semibold text-[var(--text-primary)]">{title}</h2>
                <p className="min-w-0 truncate text-[var(--text-secondary)]">{line}</p>
            </div>
            <button onClick={onOpen} className="shrink-0 min-h-9 px-3.5 max-md:px-3 rounded-full bg-[var(--color-primary-soft)] text-white text-[13px] font-semibold hover:brightness-90 dark:hover:brightness-110">{action}</button>
            <button onClick={onClose} aria-label="Close" className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                <X className="w-4 h-4" aria-hidden="true" />
            </button>
        </section>,
        place,
    );
}
