'use client';

import { useId, useLayoutEffect, useRef } from 'react';
import { create } from 'zustand';

interface Question {
    title?: string;
    text: string;
    /** What the button says that goes on. */
    action?: string;
}

const useQuestion = create<{ asked: (Question & { answer: (isYes: boolean) => void }) | null }>(() => ({ asked: null }));

/** Asks in the app's own dialog, which `ConfirmHost` shows. False for Cancel and Escape. */
export const confirmFirst = (question: Question) => new Promise<boolean>(resolve => {
    useQuestion.getState().asked?.answer(false);
    useQuestion.setState({ asked: { ...question, answer: isYes => { useQuestion.setState({ asked: null }); resolve(isYes); } } });
});

/** Once, in the layout of the app. */
export function ConfirmHost() {
    const asked = useQuestion(state => state.asked);
    if (!asked) return null;
    const { answer, ...question } = asked;
    return <ConfirmDialog {...question} onConfirm={() => answer(true)} onCancel={() => answer(false)} />;
}

/** The browser's own dialog element keeps focus inside and closes on Escape. */
export function ConfirmDialog({ title = 'Are you sure?', text, action = 'Do it', onConfirm, onCancel }: Question & { onConfirm: () => void; onCancel: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const id = useId();

    useLayoutEffect(() => {
        const el = dialog.current;
        el?.showModal();
        return () => el?.close();
    }, []);

    const button = 'min-h-10 px-4 rounded-full text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-bg-secondary)] focus-visible:ring-[var(--color-primary)]';
    return (
        <dialog
            ref={dialog}
            onCancel={e => { e.preventDefault(); onCancel(); }}
            aria-labelledby={`${id}title`}
            aria-describedby={`${id}text`}
            className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-[var(--glass-border)] bg-[var(--color-bg-secondary)] p-5 text-[var(--text-primary)] backdrop:bg-black/50"
        >
            <h2 id={`${id}title`} className="text-base font-semibold">{title}</h2>
            <p id={`${id}text`} className="mt-1 text-[15px] leading-[1.45] text-[var(--text-secondary)]">{text}</p>
            <div className="mt-5 flex justify-end gap-2">
                <button onClick={onCancel} className={`${button} text-[var(--text-secondary)] hover:text-[var(--text-primary)]`}>Cancel</button>
                <button onClick={onConfirm} className={`${button} font-semibold bg-[var(--color-primary-soft)] text-white`}>{action}</button>
            </div>
        </dialog>
    );
}
