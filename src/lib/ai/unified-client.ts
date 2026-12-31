import { mayAskAI } from '@/lib/security/ai-allowance';
import { keysOf, modelsFor, urlOf, type Model, type Purpose, type ServiceName } from './models';

/**
 * The one way to an AI. Who is asked, and in which order, is in models.ts.
 *
 * What cannot work is skipped, a slow one gets a second one next to it, and an answer that
 * is empty, cut off or broken counts as a failure of that service, not of the user.
 */

export interface AICallOptions {
    prompt: string;
    systemPrompt?: string;
    messages?: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
    /** What it is for. Without it `model` decides: 'fast' is quick, the rest is work. */
    purpose?: Purpose;
    model?: 'smart' | 'fast' | 'creative';
    temperature?: number;
    /** Room for the answer itself. Room for thinking is added for models that think. */
    maxTokens?: number;
    requireJSON?: boolean;
    /** Is there anything in it? What is not counts as an empty answer, and the next service is asked. */
    accept?: (data: any) => boolean;
    /** For everything together, in milliseconds. */
    timeout?: number;
    /** The moment (Date.now()) after which nobody waits any more. */
    deadline?: number;
    signal?: AbortSignal;
    userId?: string;
    clientDate?: string; // Exact ISO string from the client
    clientTimezone?: string; // Browser's timezone string
}

/** Why a service gave no answer. */
export type Why =
    | 'no key' | 'too large' | 'key refused' | 'no credit' | 'no such model' | 'too many calls'
    | 'minute is full' | 'refused' | 'service error' | 'too slow' | 'not reached' | 'empty' | 'cut off' | 'broken JSON' | 'switched off';

export interface Attempt {
    provider: ServiceName;
    model: string;
    why: Why | 'ok';
    status?: number;
    ms: number;
}

export interface AIResponse<T = any> {
    success: boolean;
    data?: T;
    raw?: string;
    error?: string;
    provider: ServiceName | 'none';
    model: string;
    latency_ms: number;
    tokens_used?: number;
    attempts?: Attempt[];
}

const TRY_MS = 10_000;
/** A long answer, such as a whole day, takes longer to write. */
const LONG_TRY_MS = 25_000;
const LONG_ANSWER = 2500;
const TOTAL_MS = 25_000;
/** When the first has not answered by then, a second one starts next to it. */
const SECOND_AFTER_MS = 6_000;
/** In the chat somebody is looking at the dots. */
const SECOND_AFTER_IN_CHAT_MS = 3_000;
/** Less than this is not worth a call. */
const LEAST_MS = 1_500;
const THINKING_ROOM = 1_000;

const HALF_HOUR = 30 * 60_000;
const MINUTE = 60_000;

// ── Switches: one for each service, key and model ────────────────

interface Switch {
    until: number;
    why?: Why;
    /** Failures in a row that may pass by themselves. */
    failures: number;
    /** What the service said is left of this minute. */
    left?: { tokens: number; at: number };
}

const switches = new Map<string, Switch>();
const switchOf = (id: string) => {
    let s = switches.get(id);
    if (!s) switches.set(id, s = { until: 0, failures: 0 });
    return s;
};
const idOf = (model: Model, key: string) => `${model.service}/${key}/${model.name}`;

/** For diagnostics. Changes nothing. The names of the keys, never what is in them. */
export function getCircuitStates(): Record<string, { state: string; failures: number; why?: Why; seconds?: number }> {
    const now = Date.now();
    return Object.fromEntries([...switches].map(([id, s]) => [id, s.until > now
        ? { state: 'OPEN', failures: s.failures, why: s.why, seconds: Math.ceil((s.until - now) / 1000) }
        : { state: 'CLOSED', failures: s.failures }]));
}

/** The last tries here, the newest first, to see in a minute why nobody answers. Nothing anybody wrote. */
const MOST_TRIES = 20;
const tries: Array<{ at: string; purpose: Purpose } & Attempt> = [];
export const lastTries = () => [...tries].reverse();

/** For tests. */
export const resetCircuits = () => { switches.clear(); tries.length = 0; };

/** How long "too many calls" lasts, in milliseconds: from the header, or from the text. */
export function waitFrom(headers: { get(name: string): string | null }, body: string): number {
    const header = headers.get('retry-after');
    if (header) {
        const wait = /^\d+(\.\d+)?$/.test(header.trim()) ? Number(header) * 1000 : Date.parse(header) - Date.now();
        if (wait > 0) return wait;
    }
    // Groq: "try again in 1m2.5s". Google: "retryDelay": "40s"
    const said = body.match(/(?:try again in|retry in|"retryDelay":\s*")\s*(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?/i);
    if (said) {
        const wait = (Number(said[1] || 0) * 3600 + Number(said[2] || 0) * 60 + Number(said[3] || 0)) * 1000;
        if (wait > 0) return wait;
    }
    // The calls of a whole day do not come back in a minute
    return /per ?day/i.test(body) ? HALF_HOUR : MINUTE;
}

class Failed extends Error {
    constructor(readonly why: Why, readonly status?: number, readonly wait?: number) { super(why); }
}

function whyOf(status: number): Why {
    if (status === 401 || status === 403) return 'key refused';
    if (status === 402) return 'no credit';
    if (status === 404 || status === 410) return 'no such model';
    if (status === 413) return 'too large';
    if (status === 429) return 'too many calls';
    return status >= 500 ? 'service error' : 'refused';
}

function remember(id: string, failure: Failed) {
    const s = switchOf(id);
    const off = (ms: number) => { s.until = Date.now() + ms; s.why = failure.why; };
    if (failure.why === 'key refused' || failure.why === 'no credit' || failure.why === 'no such model') return off(HALF_HOUR);
    if (failure.why === 'too many calls') return off(failure.wait ?? MINUTE);
    if (failure.why === 'service error' || failure.why === 'too slow' || failure.why === 'not reached') {
        if (++s.failures >= 3) off(MINUTE);
    }
}

// ── Reading the answer ───────────────────────────────────────────

export function robustJSONParse(text: string): any {
    const candidates = [
        text,
        text.match(/```(?:json)?\s*([\s\S]*?)\s*```/)?.[1],
        text.match(/\{[\s\S]*\}/)?.[0],
        text.match(/\[[\s\S]*\]/)?.[0],
    ];
    for (const candidate of candidates) {
        if (!candidate) continue;
        try {
            const parsed = JSON.parse(candidate);
            if (parsed && typeof parsed === 'object') return parsed;
        } catch { /* the next one */ }
    }
    return null;
}

// ── One try ──────────────────────────────────────────────────────

type Message = { role: string; content: string };

function messagesOf(options: AICallOptions): Message[] {
    const messages: Message[] = [];
    if (options.systemPrompt) messages.push({ role: 'system', content: options.systemPrompt });
    if (options.clientDate && options.clientTimezone) {
        messages.push({
            role: 'system',
            content: `CRITICAL CONTEXT: The user's EXACT current local time on their device is ${options.clientDate} (Timezone: ${options.clientTimezone}). Always use this exact timestamp as the absolute anchor for "now", "today", "tomorrow", etc.`,
        });
    }
    if (options.messages) messages.push(...options.messages);
    if (options.prompt) messages.push({ role: 'user', content: options.prompt });
    // Some services refuse to give JSON when the word is nowhere in the request
    if (options.requireJSON && !messages.some(m => /json/i.test(m.content))) {
        messages.unshift({ role: 'system', content: 'Answer with valid JSON only.' });
    }
    return messages;
}

async function askOne<T>(
    model: Model, key: string, messages: Message[], options: AICallOptions, ms: number, stop: AbortSignal,
): Promise<{ data: T; raw: string; tokens?: number }> {
    const id = idOf(model, key);
    const controller = new AbortController();
    let late = false;
    const timer = setTimeout(() => { late = true; controller.abort(); }, ms);
    const abort = () => controller.abort();
    stop.addEventListener('abort', abort);
    try {
        const response = await fetch(urlOf(model.service), {
            method: 'POST',
            headers: { Authorization: `Bearer ${process.env[key]}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: model.name,
                messages,
                temperature: options.temperature ?? 0.7,
                max_tokens: (options.maxTokens ?? 1500) + (model.thinks ? THINKING_ROOM : 0),
                ...(options.requireJSON ? { response_format: { type: 'json_object' } } : {}),
                ...model.extra,
            }),
            signal: controller.signal,
        });
        const left = response.headers.get('x-ratelimit-remaining-tokens');
        if (left != null && left !== '') switchOf(id).left = { tokens: Number(left), at: Date.now() };
        const text = await response.text();
        if (!response.ok) {
            throw new Failed(whyOf(response.status), response.status, response.status === 429 ? waitFrom(response.headers, text) : undefined);
        }
        const body = robustJSONParse(text);
        const choice = body?.choices?.[0];
        const raw = choice?.message?.content;
        if (choice?.finish_reason === 'length') throw new Failed('cut off');
        if (typeof raw !== 'string' || !raw.trim()) throw new Failed('empty');
        const data = options.requireJSON ? robustJSONParse(raw) : raw;
        if (!data) throw new Failed('broken JSON');
        if (options.accept && !options.accept(data)) throw new Failed('empty');
        const s = switchOf(id);
        s.failures = 0;
        s.until = 0;
        return { data, raw, tokens: body.usage?.total_tokens };
    } catch (error) {
        if (stop.aborted) throw error;
        const failure = error instanceof Failed ? error : new Failed(late ? 'too slow' : 'not reached');
        remember(id, failure);
        throw failure;
    } finally {
        clearTimeout(timer);
        stop.removeEventListener('abort', abort);
    }
}

/** Left out because it was slow or busy, or probably has no room this minute: it may well answer all the same. */
const MAY_PASS: Array<Why | undefined> = ['service error', 'too slow', 'not reached'];

/** The key to use now, or why this model cannot be asked. `anyway`: nobody else is left, so only what is certain counts. */
function ready(model: Model, chars: number, anyway = false): { key: string } | { why: Why } {
    const size = Math.ceil(chars / model.charsPerToken);
    if (size > model.maxInput) return { why: 'too large' };
    const now = Date.now();
    let why: Why = 'no key';
    for (const key of keysOf(model.service)) {
        if (!process.env[key]) continue;
        const s = switches.get(idOf(model, key));
        if (s && s.until > now && !(anyway && MAY_PASS.includes(s.why))) { why = 'switched off'; continue; }
        // What was left comes back evenly over a minute
        if (!anyway && s?.left && s.left.tokens + (now - s.left.at) / MINUTE * model.perMinute < size) { why = 'minute is full'; continue; }
        return { key };
    }
    return { why };
}

// ── The way through the list ─────────────────────────────────────

export async function callAI<T = any>(options: AICallOptions): Promise<AIResponse<T>> {
    if (!(await mayAskAI())) {
        console.warn('[AI] not asked: this person has reached the limit for all AI together');
        return { success: false, error: 'AI limit reached', provider: 'none', model: 'none', latency_ms: 0, attempts: [] };
    }
    const started = Date.now();
    const purpose = options.purpose ?? ((options.model ?? 'fast') === 'fast' ? 'quick' : 'work');
    const end = Math.min(started + (options.timeout ?? TOTAL_MS), options.deadline ?? Infinity);
    const tryMs = (options.maxTokens ?? 0) >= LONG_ANSWER ? LONG_TRY_MS : TRY_MS;
    const messages = messagesOf(options);
    const chars = messages.reduce((n, m) => n + m.content.length, 0);

    const waiting = modelsFor(purpose);
    /** Skipped the first time round, in the same order */
    const skipped: Model[] = [];
    let anyway = false;
    const secondAfter = purpose === 'read' ? SECOND_AFTER_IN_CHAT_MS : SECOND_AFTER_MS;
    const asking = new Map<Attempt, { model: Model; id: string; from: number }>();
    const attempts: Attempt[] = [];
    const stop = new AbortController();
    const cancel = () => stop.abort();
    if (options.signal?.aborted) stop.abort();
    options.signal?.addEventListener('abort', cancel);

    const answer = await new Promise<AIResponse<T> | null>(resolve => {
        let running = 0;
        let done = false;
        let second: ReturnType<typeof setTimeout> | undefined;
        const finish = (result: AIResponse<T> | null) => {
            if (done) return;
            done = true;
            clearTimeout(second);
            clearTimeout(last);
            stop.abort();
            resolve(result);
        };
        const last = setTimeout(() => finish(null), Math.max(0, end - started));
        stop.signal.addEventListener('abort', () => finish(null));

        /** Asks the next one that can be asked. */
        const next = () => {
            if (done) return;
            while (waiting.length && end - Date.now() >= LEAST_MS) {
                // Next to a slow one goes another service: its own second model is probably as slow
                const busy = [...asking.values()].map(a => a.model.service);
                const other = busy.length ? waiting.findIndex(m => !busy.includes(m.service)) : 0;
                const model = waiting.splice(Math.max(0, other), 1)[0];
                const can = ready(model, chars, anyway);
                if ('why' in can) {
                    if (!anyway && (can.why === 'switched off' || can.why === 'minute is full')) skipped.push(model);
                    attempts.push({ provider: model.service, model: model.name, why: can.why, ms: 0 });
                    continue;
                }
                const from = Date.now();
                const attempt: Attempt = { provider: model.service, model: model.name, why: 'too slow', ms: 0 };
                attempts.push(attempt);
                running++;
                asking.set(attempt, { model, id: idOf(model, can.key), from });
                clearTimeout(second);
                second = setTimeout(() => { if (running < 2) next(); }, secondAfter);
                askOne<T>(model, can.key, messages, options, Math.min(tryMs, end - from), stop.signal).then(({ data, raw, tokens }) => {
                    if (done) return;
                    asking.delete(attempt);
                    // One that was overtaken is slow too: after three times it is left out for a minute
                    for (const a of asking.values()) if (Date.now() - a.from > secondAfter) remember(a.id, new Failed('too slow'));
                    attempt.why = 'ok';
                    attempt.ms = Date.now() - from;
                    finish({
                        success: true, data, raw, provider: model.service, model: model.name,
                        latency_ms: Date.now() - started, tokens_used: tokens,
                    });
                }, (error: unknown) => {
                    if (done) return;
                    running--;
                    asking.delete(attempt);
                    attempt.ms = Date.now() - from;
                    if (error instanceof Failed) { attempt.why = error.why; attempt.status = error.status; }
                    next();
                });
                return;
            }
            if (running) return;
            // Better a late try than "I can't reach the AI"
            if (!anyway && skipped.length > 0) {
                anyway = true;
                waiting.push(...skipped);
                return next();
            }
            finish(null);
        };
        if (stop.signal.aborted) finish(null); else next();
    });
    options.signal?.removeEventListener('abort', cancel);

    for (const a of attempts) if (a.why === 'too slow' && !a.ms) a.ms = Date.now() - started;
    tries.push(...attempts.map(a => ({ at: new Date(started).toISOString(), purpose, ...a })));
    tries.splice(0, tries.length - MOST_TRIES);
    // One line for each question. Nothing the user wrote, and nothing the service wrote back.
    const line = `[AI] ${purpose} ${Date.now() - started}ms, about ${Math.ceil(chars / 3)} tokens: `
        + (attempts.map(a => `${a.provider}/${a.model} ${a.why}${a.status ? ` (${a.status})` : ''} ${a.ms}ms`).join(' > ') || 'no time left')
        + (answer?.tokens_used ? `, ${answer.tokens_used} tokens used` : '');
    if (answer) console.log(line); else console.error(line);

    return answer ? { ...answer, attempts } : {
        success: false, error: 'No AI answered', provider: attempts.at(-1)?.provider ?? 'none', model: attempts.at(-1)?.model ?? 'none',
        latency_ms: Date.now() - started, attempts,
    };
}
