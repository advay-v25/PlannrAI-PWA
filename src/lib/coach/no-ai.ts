import type { CoachResponse } from '@/types/coach-v4';

/** Said when no AI could be reached. What Donna can do by herself still works. */
export const NO_AI = "I can't think freely right now. Give me a name, a day and a time and I can still add it, for example: add gym tomorrow at 8pm for an hour.";

/** Saved as the reply's intent, so "Send again" is still there after a reload. */
export const NO_AI_INTENT = 'ai_unreachable';

/** Did nobody answer? An answer that was empty or broken is an AI that did not understand. */
export function noAIReached(result: { success: boolean; error?: string }, where: string): boolean {
    if (result.success || /returned (?:empty response|invalid JSON)/i.test(result.error || '')) return false;
    // Only which step it was. Each provider's own error is logged where it is called, and what the user wrote in neither.
    console.error(`[Coach] No AI could be reached (${where})`);
    return true;
}

export const noAIResponse = (): CoachResponse => ({
    dialogue_response: NO_AI,
    system_state_flag: 'NORMAL',
    execution_mode: 'AUTO_EXECUTE',
    executed_ledger: null,
    proposed_options: null,
    contextual_options: [],
    focus_node_id: null,
    ai_unreachable: true,
});
