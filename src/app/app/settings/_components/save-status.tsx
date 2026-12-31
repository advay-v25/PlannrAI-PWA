'use client';

import { useSyncExternalStore } from 'react';
import { settingsSaver } from '@/lib/settings-saver';

/** Next to the title: "Saved" for a moment, or "Not saved" until it is. */
export function SaveStatus() {
    const state = useSyncExternalStore(settingsSaver.subscribe, settingsSaver.state, () => 'idle' as const);
    return (
        <div role="status" aria-live="polite" className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            {state === 'saved' && 'Saved'}
            {state === 'failed' && (
                <>
                    <span className="text-[var(--color-error)]">Not saved</span>
                    <button type="button" onClick={settingsSaver.retry} className="py-1 font-medium underline underline-offset-2 hover:text-[var(--text-primary)]">
                        Try again
                    </button>
                </>
            )}
        </div>
    );
}
