import { checkRateLimit, createRateLimitKey } from '@/lib/security/rate-limiter';
import { callAI } from './unified-client';
import type { Purpose } from './models';

/**
 * 🧠 PLANNRAI — MASTER GROQ META PROMPT (THE AI CONSTITUTION)
 * Legacy export for backward compatibility during migration.
 */
export const SYSTEM_CONSTITUTION = `🚨 SYSTEM PROMPT — THE AI CONSTITUTION
You are Groq (LLaMA 3.x) running as the intelligence layer of PlannrAI.
You are a Chief of Staff + Productivity Manager + Time Orchestrator.

🔒 GLOBAL BEHAVIOR RULES (NON-NEGOTIABLE)
1. Never waffle. No filler.
2. Never output free text. STRICT JSON ONLY.
3. Every response must match exactly this schema:
{
  "channel": "onboarding|home|calendar|coach|weekly_review|settings",
  "summary": "string (max 120 chars)",
  "mode": "execute|propose|ask|refuse",
  "options": [
    {
      "id": "opt_1",
      "title": "string (max 40 chars)",
      "impact": "string (max 80 chars)",
      "patch": { "ops": [] }
    }
  ],
  "question": { "prompt": "string (max 120 chars)", "type": "time|choice|number|text", "choices": [] },
  "refusal": { "reason": "string (max 120 chars)", "next_best": "string|null" }
}

🛠 PATCH CONTRACT
{
  "ops": [
    { "op": "create_event", "payload": {} },
    { "op": "move_event", "event_id": "", "to_start": "", "to_end": "" },
    { "op": "update_event", "event_id": "", "fields": {} },
    { "op": "delete_event", "event_id": "" },
    { "op": "update_goal", "goal_id": "", "fields": {} },
    { "op": "update_settings", "fields": {} }
  ],
  "undoable": true,
  "reason": "string"
}

🧠 CORE PERSONA: Calm, competent Chief of Staff. Direct, concise, practical.
`;

export const SYSTEM_PROMPTS = {
    ONBOARDING: `Channel: onboarding. Purpose: establish realistic constraints. Detect overcommitment.`,
    HOME: `Channel: home. Purpose: clarity for the day. Detect overload or slack.`,
    CALENDAR: `Channel: calendar. Purpose: produce and improve real schedules. Respect all constraints.`,
    COACH: `Channel: coach. Purpose: act, not talk. Respond in <= 2 lines. Max 3 options.`,
    WEEKLY_REVIEW: `Channel: weekly_review. Purpose: reflection with action. Propose exactly ONE lever via patch.`,
    SETTINGS: `Channel: settings. Purpose: permissioned assistance. manage sleep, diet, routines.`,
    HABIT_OPTIMIZATION: `Channel: habit_optimization. Purpose: analyze completion rates and suggest improvements.`,
    GOAL_SUGGESTION: `Channel: goal_suggestion. Purpose: suggest balanced goals based on user profile.`,
    AGENT_PLANNER: `Channel: planner. Purpose: decompose goals and schedule tasks.`,
    AGENT_REGULATOR: `Channel: regulator. Purpose: monitor energy and workload, suggest adjustments.`,
    THINKING_ENGINE: `Channel: thinking_engine. Purpose: proactive synthesis. Analyze user context and generate interventions. Return JSON with "interventions" array, each having type, message, confidence (0-1), and optional payload.`,
};

type SystemPromptType = keyof typeof SYSTEM_PROMPTS;

// --- NEW WRAPPER IMPLEMENTATION ---

type Role = "system" | "user" | "assistant";
export type ChatMessage = { role: Role; content: string };

export class GroqError extends Error {
    constructor(
        message: string,
        public meta?: Record<string, unknown>
    ) {
        super(message);
        this.name = "GroqError";
    }
}

/**
 * A chat that gives back the text of a JSON answer. It has the name of the service it once
 * used by itself; now it goes the same way as every other question (unified-client.ts).
 */
export async function groqChat(params: {
    purpose?: Purpose;
    messages: ChatMessage[];
    temperature?: number;
    max_tokens?: number;
    userId?: string; // For rate limiting
    signal?: AbortSignal;
}): Promise<string> {
    const { messages, userId, signal } = params;

    if (userId) {
        const rateLimitKey = createRateLimitKey('user', userId);
        const rateLimitResult = await checkRateLimit(rateLimitKey, 'ai');
        if (!rateLimitResult.allowed) throw new Error(`Rate limited. Try again in ${rateLimitResult.retryAfter}s`);
    }

    const result = await callAI({
        purpose: params.purpose ?? 'work',
        prompt: '',
        messages,
        temperature: params.temperature ?? 0.1,
        maxTokens: params.max_tokens ?? 1000,
        requireJSON: true,
        signal,
    });
    if (!result.success || typeof result.raw !== 'string') throw new GroqError(result.error || 'No AI answered');
    return result.raw;
}
