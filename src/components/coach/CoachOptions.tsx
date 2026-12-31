'use client';

import { useEffect, useRef, useState } from 'react';
import type { ProposedOption } from '@/types/coach-v4';

interface CoachOptionsProps {
    options: ProposedOption[];
    disabled: boolean;
    expired: boolean;
    onChoose: (option: ProposedOption) => void;
}

const SOLID = 'min-h-10 px-4 rounded-full text-sm font-semibold bg-[var(--color-primary-soft)] text-white border border-[var(--bubble-line)] disabled:bg-[var(--chat-surface)] disabled:text-[var(--text-tertiary)]';

/** A clock with a turning arrow */
const AnotherTimeIcon = () => (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
        <path d="M21 3v5h-5" />
        <path d="M12 7.5V12l3 2" />
    </svg>
);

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

    const note = expired && <p className="chat-note mt-1.5">These have expired. Ask again for new ones.</p>;

    // Several changes at once: the message lists them, so there is only yes to say
    if (options.length === 1 && options[0].plan) {
        return (
            <div className="mt-2">
                <button onClick={() => onChoose(options[0])} disabled={off} className={SOLID}>Do it</button>
                {note}
            </div>
        );
    }

    // What she offers or did, and next to it the next place by the same rules
    if (options.some(o => o.another)) {
        return (
            <div className="mt-2">
                <div className="flex flex-wrap gap-2">
                    {options.map(o => (
                        <button key={o.id} onClick={() => onChoose(o)} disabled={off} className={o.another ? 'chat-button' : 'chat-button is-yes'}>
                            {!!o.another && <AnotherTimeIcon />}
                            {o.title}
                        </button>
                    ))}
                </div>
                {note}
            </div>
        );
    }

    return (
        <div className="mt-2 max-w-[420px]">
            <ul className="chat-surface rounded-2xl divide-y divide-[var(--bubble-line)] overflow-hidden">
                {options.map(option => {
                    const open = openId === option.id && !off;
                    return (
                        <li
                            key={option.id}
                            onKeyDown={e => {
                                if (e.key !== 'Escape' || !open) return;
                                e.preventDefault(); // Escape closes only this
                                close(option.id);
                            }}
                        >
                            <button
                                ref={el => { rows.current[option.id] = el; }}
                                onClick={() => (needsSecondTap(option) ? setOpenId(open ? null : option.id) : onChoose(option))}
                                disabled={off}
                                aria-expanded={needsSecondTap(option) ? open : undefined}
                                className="chat-focus-inside w-full min-h-11 text-left px-4 py-2.5 disabled:opacity-70 enabled:hover:bg-[color-mix(in_srgb,var(--chat-surface),var(--text-primary)_10%)]"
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
                                            className="min-h-10 px-4 rounded-full text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
