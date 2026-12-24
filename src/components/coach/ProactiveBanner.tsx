import { ProactiveSuggestion } from '@/types/coach-v4';
import { CoachMessageBubble, DonnaRow } from './CoachMessageBubble';

export const CHIP = 'min-h-9 px-3.5 rounded-full border border-[var(--glass-border-hover)] text-[13px] text-[var(--text-primary)] hover:bg-[var(--glass-bg-hover)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]';

interface ProactiveBannerProps {
    suggestion: ProactiveSuggestion;
    onAct: () => void;
    onDismiss: () => void;
}

/** Something Donna brings up herself: a message like any other, with one reply ready. */
export function ProactiveBanner({ suggestion, onAct, onDismiss }: ProactiveBannerProps) {
    return (
        <div>
            <DonnaRow avatar>
                <CoachMessageBubble from="assistant" last>{suggestion.message}</CoachMessageBubble>
            </DonnaRow>
            <div className="mt-2 pl-9 flex items-center gap-1">
                <button onClick={onAct} className={CHIP}>{suggestion.action_label}</button>
                <button
                    onClick={onDismiss}
                    className="min-h-9 px-3 rounded-full text-[13px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
                >
                    Not now
                </button>
            </div>
        </div>
    );
}
