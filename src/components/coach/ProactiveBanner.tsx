import { ProactiveSuggestion } from '@/types/coach-v4';
import { CoachMessageBubble, DonnaRow } from './CoachMessageBubble';

export const CHIP = 'chat-surface shrink-0 min-h-9 px-3.5 rounded-full text-[13px] text-[var(--text-primary)] disabled:text-[var(--text-tertiary)]';

const ACT = 'min-h-9 px-3.5 rounded-full border border-[var(--bubble-line)] text-[13px] font-semibold bg-[var(--color-primary-soft)] text-white';

interface ProactiveBannerProps {
    suggestion: ProactiveSuggestion;
    /** Above the large quick prompts, where its button should still be noticed first. */
    standsOut?: boolean;
    onAct: () => void;
    onDismiss: () => void;
}

/** Something Donna brings up herself: a message like any other, with one reply ready. */
export function ProactiveBanner({ suggestion, standsOut, onAct, onDismiss }: ProactiveBannerProps) {
    return (
        <div>
            <DonnaRow avatar>
                <CoachMessageBubble from="assistant" last>{suggestion.message}</CoachMessageBubble>
            </DonnaRow>
            <div className="mt-2 pl-9 flex flex-wrap items-center gap-2">
                <button onClick={onAct} className={standsOut ? ACT : CHIP}>{suggestion.action_label}</button>
                <button onClick={onDismiss} className="chat-note min-h-9 px-3! rounded-full! hover:underline">Not now</button>
            </div>
        </div>
    );
}
