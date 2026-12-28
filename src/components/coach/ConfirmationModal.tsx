'use client';

import { useEffect, useRef } from 'react';

interface ConfirmationModalProps {
    warning: string;
    onConfirm: () => void;
    onCancel: () => void;
}

/** For options that come with a warning. The browser's own dialog keeps focus inside and closes on Escape. */
export function ConfirmationModal({ warning, onConfirm, onCancel }: ConfirmationModalProps) {
    const dialog = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const el = dialog.current;
        el?.showModal();
        return () => el?.close();
    }, []);

    const button = 'min-h-10 px-4 rounded-full text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-bg-secondary)] focus-visible:ring-[var(--color-primary)]';
    return (
        <dialog
            ref={dialog}
            onCancel={e => { e.preventDefault(); onCancel(); }}
            aria-labelledby="coach-confirm-title"
            aria-describedby="coach-confirm-warning"
            className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-[var(--glass-border)] bg-[var(--color-bg-secondary)] p-5 text-[var(--text-primary)] backdrop:bg-black/50"
        >
            <h2 id="coach-confirm-title" className="text-base font-semibold">Are you sure?</h2>
            <p id="coach-confirm-warning" className="mt-1 text-[15px] leading-[1.45] text-[var(--text-secondary)]">{warning}</p>
            <div className="mt-5 flex justify-end gap-2">
                <button onClick={onCancel} className={`${button} text-[var(--text-secondary)] hover:text-[var(--text-primary)]`}>Cancel</button>
                <button onClick={onConfirm} className={`${button} font-semibold bg-[var(--color-primary-soft)] text-white`}>Do it</button>
            </div>
        </dialog>
    );
}
