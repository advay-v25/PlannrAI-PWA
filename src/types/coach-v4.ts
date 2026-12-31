
// AI Coach V4 — Donna: Super Intelligence Performance Coach

import type { Asked } from '@/lib/coach/core-rules';

export type CoachMode = 'execute' | 'propose' | 'ask' | 'refuse' | 'choice' | 'refusal' | 'executed' | 'clarify' | 'acknowledge' | 'inform';

interface CalendarPatchOp {
    op?: 'create' | 'update' | 'delete' | 'move'
    | 'create_event' | 'update_event' | 'delete_event' | 'move_event'
    | 'update_goal' | 'update_settings'
    | 'create_anchor' | 'delete_anchor'
    | 'create_todo' | 'update_todo' | 'delete_todo';
    type?: string;
    event_id?: string;
    goal_id?: string;
    anchor_id?: string;
    todo_id?: string;
    event?: any;
    payload?: any;
    fields?: Record<string, any>;
    to_start?: string;
    to_end?: string;
    new_start?: string;
    new_end?: string;
    title?: string;
    start_time?: string;
    end_time?: string;
    days_of_week?: number[];
    date?: string;
    new_date?: string;
}

export interface MutationLedger {
    ops: CalendarPatchOp[];
    reason?: string;
    /** What the user said or agrees to by picking this. The gate allows that, and nothing besides. */
    asked?: Asked;
}

export interface ProposedOption {
    id: string;
    title: string;
    impact: string;
    ledger: MutationLedger;
    recommended?: boolean;
    description?: string;
    /** The block this removes. An option with either of these needs a second tap. */
    replaces?: string;
    /** "43 min instead of 120" */
    shortened?: string;
    /** Several changes at once, listed in the message. Shown as one button. */
    plan?: boolean;
    /** "Add a second one instead", under a move. Gone once that move is undone. */
    second?: boolean;
    /** The button "Another time": the next place by the same rules. What it needs is only known to the server. */
    another?: unknown;
    tradeoff?: any;
    scenario_analysis?: string;
    preview?: any;
    confidence_score?: 'high' | 'medium' | 'low';
}

export interface ProactiveSuggestion {
    id: string;
    title: string;
    message: string;
    priority: 'high' | 'medium' | 'low';
    action_label: string;
    trigger_type?: string;
    dismiss_uid?: string;
    query?: string;
}

export interface CoachResponse {
    dialogue_response: string;
    system_state_flag: 'NORMAL' | 'RECOVERY' | 'CASCADE_WARNING';
    execution_mode: 'AUTO_EXECUTE' | 'PROPOSE_OPTIONS';
    executed_ledger: MutationLedger | null;
    proposed_options: ProposedOption[] | null;
    contextual_options: string[];
    focus_node_id: string | null;
    /** No AI answered. Not the same as one that did not understand. */
    ai_unreachable?: boolean;
}
