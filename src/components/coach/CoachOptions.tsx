'use client';

import { useEffect, useRef, useState } from 'react';
import type { ProposedOption } from '@/types/coach-v4';

interface CoachOptionsProps {
    options: ProposedOption[];
    disabled: boolean;
    expired: boolean;
    onChoose: (option: ProposedOption) => void;
}

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-primary)]';
const SOLID = 'min-h-10 px-4 rounded-full text-sm font-semibold bg-[var(--color-primary-soft)] text-white disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-bg-primary)] focus-visible:ring-[var(--color-primary)]';

/** Removes or shortens a block, so one tap is not enough. */
const needsSecondTap = (o: ProposedOption) => !!(o.replaces || o.shortened);

const details = (o: ProposedOption) => [
    o.replaces && `${o.replaces} would come off your calendar.`,
    o.shortened && `You'd get ${o.shortened}.`,
    o.tradeoff?.warning,
].filter(Boolean).join(' ');

export function CoachOptions({ options, disabled, expired, onChoose }: CoachOptionsProps) {
    const [openId, setOpenId] = useState<string | null>(null);
    const rows = useRef<Record<string, HTMLButtonElement | null>>({});
    const off = disabled || expired;

    // The buttons may have opened below the fold
    useEffect(() => {
        if (openId) rows.current[openId]?.parentElement?.scrollIntoView({ block: 'nearest' });
    }, [openId]);

    const close = (id: string) => {
        setOpenId(null);
        rows.current[id]?.focus();
    };

    const note = expired && <p className="mt-1.5 text-xs text-[var(--text-tertiary)]">These have expired. Ask again for new ones.</p>;

    // Several changes at once: the message lists them, so there is only yes to say
    if (options.length === 1 && options[0].plan) {
        return (
            <div className="mt-2">
                <button onClick={() => onChoose(options[0])} disabled={off} className={SOLID}>Do it</button>
                {note}
            </div>
        );
    }

    return (
        <div className="mt-2 max-w-[420px]">
            <ul className="rounded-2xl border border-[var(--glass-border)] divide-y divide-[var(--glass-border)] overflow-hidden">
                {options.map(option => {
                    const open = openId === option.id && !off;
                    return (
                        <li
                            key={option.id}
                            onKeyDown={e => {
                                if (e.key !== 'Escape' || !open) return;
                                e.stopPropagation();
                                close(option.id);
                            }}
                        >
                            <button
                                ref={el => { rows.current[option.id] = el; }}
                                onClick={() => (needsSecondTap(option) ? setOpenId(open ? null : option.id) : onChoose(option))}
                                disabled={off}
                                aria-expanded={needsSecondTap(option) ? open : undefined}
                                className={`w-full min-h-11 text-left px-4 py-2.5 disabled:opacity-50 enabled:hover:bg-[var(--glass-bg-hover)] ${FOCUS}`}
                            >
                                <span className="block text-[15px] text-[var(--text-primary)]">{option.title}</span>
                                {option.description && (
                                    <span className="block text-[13px] text-[var(--text-secondary)] whitespace-pre-line">{option.description}</span>
                                )}
                            </button>
                            {open && (
                                <div className="px-4 pt-1 pb-3 space-y-3">
                                    <p className="text-[13px] text-[var(--text-secondary)]">{details(option)}</p>
                                    <div className="flex flex-wrap gap-2">
                                        <button onClick={() => onChoose(option)} className={SOLID}>
                                            {option.replaces ? `Replace ${option.replaces}` : `Use ${option.shortened!.split(' instead')[0]}`}
                                        </button>
                                        <button
                                            onClick={() => close(option.id)}
                                            className="min-h-10 px-4 rounded-full text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
                                        >
                                            Cancel
                                        </button>
                                    </div>
                                </div>
                            )}
                        </li>
                    );
                })}
            </ul>
            {note}
        </div>
    );
}
