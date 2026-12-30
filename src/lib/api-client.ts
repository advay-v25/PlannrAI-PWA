import { changedAtAddress } from '@/lib/ahead';
import { inTurn } from '@/lib/in-turn';
import { createClient } from '@/lib/supabase/client';
import type { ChannelType, AIResponse, Patch } from '@/lib/ai/schemas';
import type { HabitStack, ScheduleBlock, Goal, BlockStatus, Commitment } from '@/types/database';

export type { HabitStack, Commitment };

type ApiOptions = RequestInit & {
    skipAuth?: boolean;
    throwOnError?: boolean;
    clientMode?: 'default' | 'best_effort';
    timeout?: number;
    /** Send again after a 5xx or network error. GETs always do; anything else may run twice. */
    retry?: boolean;
    /** Do not wait for the change before it. What is kept alive never does, unless this says so. */
    hurry?: boolean;
};

export class ApiError extends Error {
    constructor(public status: number, public statusText: string, public data: any) {
        super(`API Error: ${status} ${statusText}`);
        this.name = 'ApiError';
    }
}

const DEFAULT_TIMEOUT = 90000; // 90s — calendar AI needs 55s server + context building overhead
const MAX_RETRIES = 1; // Only 1 retry to avoid cascading abort waits

/**
 * §3: identical GETs already in flight share one request.
 *
 * A single page load was firing `/api/goals` four times in 800ms, and
 * `/api/home/state`, `/api/home/summary` and `/api/coach/proactive` twice each —
 * React StrictMode double-mounting effects, unstable `useCallback`-less
 * dependencies, and several components each fetching for themselves. Every one
 * of those spent a rate-limit token.
 *
 * De-duplicating here fixes all of them at once and cannot be undone by the
 * next component that forgets to memoise its effect.
 */
const inFlightGets = new Map<string, { answer: Promise<any>; since: number }>();
/** Something was changed. What was asked before that may hold the old data, so nobody joins it any more. */
const change = <T,>(endpoint: string, send: () => Promise<T>, hurry?: boolean) => {
    changedAtAddress(endpoint);
    return inTurn(endpoint, send, hurry).finally(() => {
        inFlightGets.clear();
        changedAtAddress(endpoint);
    });
};
/** One that takes longer may never answer. Whoever asks again then ("Try again") gets a new request. */
const SHARED_FOR = 10_000;

/**
 * §4: when the server says 429 with a `retryAfter`, wait that long and try
 * ONCE. Retrying immediately is what kept the window permanently exhausted —
 * INCR runs on rejected requests too, so a client hammering a blocked endpoint
 * re-exhausts it the instant it drains.
 */
/**
 * A short wait is worth absorbing silently; a long one is not. Beyond this the
 * error is surfaced immediately so the UI can show a real countdown and a
 * working retry button, rather than leaving the page blank for a minute.
 */
const MAX_429_WAIT_MS = 10_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const getBaseUrl = () => {
    if (typeof window !== 'undefined') {
        return '';
    }
    return process.env.NEXT_PUBLIC_APP_URL || '';
};

async function fetchWithTimeout(resource: RequestInfo, options: RequestInit & { timeout?: number } = {}) {
    const { timeout = DEFAULT_TIMEOUT, signal } = options;
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeout);

    if (signal) {
        // If it's already aborted, abort the controller immediately
        if (signal.aborted) {
            controller.abort();
        } else {
            signal.addEventListener('abort', () => controller.abort(), { once: true });
        }
    }

    try {
        const response = await fetch(resource, {
            ...options,
            signal: controller.signal
        });
        clearTimeout(id);
        return response;
    } catch (e) {
        clearTimeout(id);
        throw e;
    }
}

/** The server does not know this person any more, and neither does the browser: trying again will not help, so say what does. */
async function saySignedOut() {
    if (typeof window === 'undefined' || !window.location?.pathname.startsWith('/app')) return;
    const { data } = await createClient().auth.getSession();
    if (data.session) return;
    const { toast } = await import('sonner');
    toast.error('You are signed out. What you change now is not saved.', {
        id: 'signed-out', duration: Infinity, action: { label: 'Sign in', onClick: () => window.location.assign('/login') },
    });
}

export const apiClient = {
    async fetch<T = any>(endpoint: string, options: ApiOptions = {}): Promise<T> {
        const { skipAuth, throwOnError = true, headers, clientMode = 'default', retry, hurry: _hurry, ...rest } = options;
        const mayRepeat = retry ?? (rest.method || 'GET').toUpperCase() === 'GET';
        const finalHeaders: Record<string, string> = { 'Content-Type': 'application/json', ...(headers as Record<string, string> || {}) };

        // Inject CSRF Token for mutations
        if (typeof document !== 'undefined') {
            const method = (rest.method || 'GET').toUpperCase();
            if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) {
                const match = document.cookie.match(new RegExp('(^| )csrf_token=([^;]+)'));
                let csrfToken = match ? match[2] : null;

                if (!csrfToken) {
                    // Generate a new CSRF token on the client if missing
                    csrfToken = (typeof crypto !== 'undefined' && crypto.randomUUID) 
                        ? crypto.randomUUID() 
                        : Math.random().toString(36).substring(2) + Date.now().toString(36);
                    const isProd = typeof window !== 'undefined' && window.location.protocol === 'https:';
                    document.cookie = `csrf_token=${csrfToken}; path=/; samesite=lax${isProd ? '; secure' : ''}`;
                }

                if (csrfToken) {
                    finalHeaders['x-csrf-token'] = csrfToken;
                }
            }
        }

        // Inject Auth
        if (!skipAuth) {
            const supabase = createClient();
            const { data: { session } } = await supabase.auth.getSession();
            if (session?.access_token) {
                finalHeaders['Authorization'] = `Bearer ${session.access_token}`;
            }
        }

        const baseUrl = getBaseUrl();
        const url = endpoint.startsWith('http') ? endpoint : `${baseUrl}${endpoint}`;

        // Best Effort Mode: Short timeout, swallow errors, no retry
        if (clientMode === 'best_effort') {
            const controller = new AbortController();
            const id = setTimeout(() => controller.abort(), 1500); // 1.5s timeout

            try {
                const response = await fetch(url, {
                    ...rest,
                    headers: finalHeaders,
                    signal: controller.signal
                });
                clearTimeout(id);
                if (!response.ok) return { success: false, ignored: true } as unknown as T;

                try { return await response.json(); } catch { return {} as T; }
            } catch (e) {
                console.warn(`[BestEffort] Failed ${endpoint}`, e);
                return { success: false, ignored: true } as unknown as T;
            }
        }

        // Default Mode: Retry Logic
        let attempt = 0;
        let lastError: any;

        while (attempt <= MAX_RETRIES) {
            try {
                const response = await fetchWithTimeout(url, {
                    headers: finalHeaders,
                    ...rest
                });

                if (!response.ok) {
                    // §4: honour Retry-After, once, and never immediately.
                    if (response.status === 429 && attempt < MAX_RETRIES) {
                        let waitMs = 0;
                        const header = Number(response.headers.get('retry-after'));
                        if (Number.isFinite(header) && header > 0) waitMs = header * 1000;
                        if (!waitMs) {
                            try {
                                const body = await response.clone().json();
                                const ra = body?.error?.details?.retryAfter ?? body?.details?.retryAfter;
                                if (Number.isFinite(Number(ra))) waitMs = Number(ra) * 1000;
                            } catch { /* no body to read */ }
                        }
                        if (waitMs > 0 && waitMs <= MAX_429_WAIT_MS) {
                            console.warn(`[apiClient] 429 on ${endpoint}; waiting ${Math.round(waitMs / 1000)}s before one retry.`);
                            await sleep(waitMs + 250);
                            attempt++;
                            continue;
                        }
                    }
                    if (response.status === 401) void saySignedOut();
                    if (response.status >= 400 && response.status < 500) {
                        // Client error - do not retry
                        if (throwOnError) {
                            let errorData;
                            try {
                                const clone = response.clone();
                                try { 
                                    errorData = await clone.json(); 
                                    if (errorData?.error && !errorData?.message) {
                                        errorData.message = typeof errorData.error === 'string' ? errorData.error : (errorData.error.message || 'Unknown error');
                                    }
                                } catch { 
                                    errorData = { message: await response.text() }; 
                                }
                            } catch { errorData = { message: 'Unknown error' }; }
                            const err: any = new Error(errorData?.message || `${response.status} ${response.statusText}`);
                            err.status = response.status;
                            err.details = errorData?.error?.details ?? errorData?.details;
                            // The envelope's machine-readable code (e.g.
                            // REVIEW_WINDOW_CLOSED), so callers can branch on
                            // it instead of on the message text.
                            err.code = errorData?.error?.code ?? errorData?.code;
                            throw err;
                        }
                        return {} as T;
                    }
                    // 5xx error -> throw to retry.
                    //
                    // Read the envelope first. This used to throw a bare
                    // `Server Error: 500` and discard the body, so a route that
                    // knew exactly what went wrong ("Planning failed: <cause>")
                    // reached the UI as a status code and nothing else. The
                    // message is carried on the error; `isRetryable` keys off
                    // the flag below rather than off string-matching it.
                    let serverMessage = '';
                    let serverDetails: any;
                    try {
                        const body = await response.clone().json();
                        serverMessage = typeof body?.error === 'string'
                            ? body.error
                            : (body?.error?.message || body?.message || '');
                        serverDetails = body?.error?.details ?? body?.details;
                    } catch {
                        try { serverMessage = (await response.clone().text()).slice(0, 500); } catch { /* nothing readable */ }
                    }
                    const serverErr: any = new Error(
                        serverMessage || `Server Error: ${response.status} ${response.statusText}`
                    );
                    serverErr.status = response.status;
                    serverErr.details = serverDetails;
                    serverErr.isServerError = true;
                    throw serverErr;
                }

                if (response.status === 204) return {} as T;

                try {
                    const data = await response.json();
                    // Unwrap ApiEnvelope if present
                    if (data && typeof data === 'object' && 'ok' in data && 'data' in data) {
                        return data.data;
                    }
                    return data;
                } catch (e) {
                    console.error(`[apiClient] JSON Parse Failed for ${endpoint}:`, e);
                    // Half an answer, or none. For a page that is not "there is nothing": ask once more, and then say so.
                    // A change was made by then, and must not be made twice.
                    if (mayRepeat) throw Object.assign(new Error('The answer did not arrive whole.'), { isServerError: true });
                    return {} as T;
                }

            } catch (error: any) {
                lastError = error;
                // Flag-based, not string-matched: the 5xx message is now the
                // server's own text, which no longer contains "Server Error".
                const isRetryable = error.isServerError === true
                    || error.message.includes('Server Error')
                    || error.message.includes('fetch');
                // AbortError (timeout) is NOT retryable — the route is just slow, retrying wastes time

                if (!mayRepeat || !isRetryable || attempt === MAX_RETRIES) {
                    if (throwOnError) {
                        console.warn(`[apiClient] Call Failed [${endpoint}]`, error.message);
                        throw error;
                    }
                    return {} as T;
                }

                const delay = 1000 * Math.pow(2, attempt);
                // console.warn(`API Retry [${endpoint}] attempt ${attempt + 1}/${MAX_RETRIES} in ${delay}ms`);
                await new Promise(r => setTimeout(r, delay));
                attempt++;
            }
        }
        throw lastError;
    },

    // Shorthands
    async get<T>(endpoint: string, options?: ApiOptions) {
        // §3: concurrent identical GETs share one request. Four components
        // asking for /api/goals in the same tick now cost one call, not four.
        const existing = inFlightGets.get(endpoint);
        if (existing && Date.now() - existing.since < SHARED_FOR) return existing.answer as Promise<T>;

        const p: Promise<T> = this.fetch<T>(endpoint, { ...options, method: 'GET' })
            .finally(() => { if (inFlightGets.get(endpoint)?.answer === p) inFlightGets.delete(endpoint); });
        inFlightGets.set(endpoint, { answer: p, since: Date.now() });
        return p;
    },

    async post<T>(endpoint: string, body: any, options?: ApiOptions) {
        return change(endpoint, () => this.fetch<T>(endpoint, {
            ...options,
            method: 'POST',
            body: JSON.stringify(body)
        }), options?.hurry ?? options?.keepalive);
    },

    async put<T>(endpoint: string, body: any, options?: ApiOptions) {
        return change(endpoint, () => this.fetch<T>(endpoint, {
            ...options,
            method: 'PUT',
            body: JSON.stringify(body)
        }), options?.hurry ?? options?.keepalive);
    },

    async delete<T>(endpoint: string, body?: any, options?: ApiOptions) {
        return change(endpoint, () => this.fetch<T>(endpoint, {
            ...options,
            method: 'DELETE',
            body: body ? JSON.stringify(body) : undefined
        }), options?.hurry ?? options?.keepalive);
    },

    // Unified AI & Patch Pipeline
    get coach() {
        return {
            getProactiveSuggestion: () => this.get<{ has_suggestion: boolean; suggestion?: any }>('/api/coach/proactive')
        };
    },

    get ai() {
        return {
            execute: (data: { channel: ChannelType; input: string; context?: any; limits?: any; twoPass?: boolean; maxTokens?: number }) =>
                this.post<AIResponse>('/api/ai/execute', data),
        };
    },

    get patch() {
        return {
            apply: (patch: Patch, source: string = 'ai_assist') =>
                this.post<{ success: boolean; results: any; versionId?: string; updatedBlocks?: any[] }>('/api/patch/apply', { patch, source }),
            undo: () =>
                this.post<{ success: boolean; updatedBlocks?: any[] }>('/api/patch/undo', {}),
        };
    },

    // Domain APIs
    get schedule() {
        return {
            // New Summary Endpoint (Authoritative)
            summary: (start: string, end: string) =>
                this.get<{
                    profile: any;
                    blocks: (ScheduleBlock & { goal?: Goal })[];
                    goals: Goal[];
                    commitments: Commitment[];
                    habitStacks: HabitStack[];
                    inbox: ScheduleBlock[];
                }>(`/api/calendar/summary?start=${start}&end=${end}`),

            // Legacy list (redirect to summary or keep for compatibility if needed)
            list: (start: string, end: string) =>
                this.get<{ blocks: (ScheduleBlock & { goal?: Goal })[] }>(`/api/schedule?start=${start}&end=${end}`),

            // Mutations via apply-patch (Single Source of Truth)
            createBlock: (data: { date: string; start_time: string; end_time: string; title: string; goal_id?: string | null; context?: string | null; is_locked?: boolean }) =>
                this.post('/api/patch/apply', {
                    source: 'manual',
                    patch: { ops: [{ op: 'create_event', payload: { ...data, is_locked: data.is_locked ?? true } }] }
                }),

            updateBlock: (id: string, updates: Record<string, any>) =>
                this.post('/api/patch/apply', {
                    source: 'manual',
                    patch: { ops: [{ op: 'update_event', event_id: id, fields: updates }] }
                }),

            moveBlock: (id: string, newDate: string, newStart: string, newEnd: string, resolution_strategy?: string) =>
                this.post<{ success: boolean; undo_token?: string | null }>('/api/calendar/move-block', { block_id: id, new_date: newDate, new_start_time: newStart, new_end_time: newEnd, resolution_strategy }),

            deleteBlock: (id: string) =>
                this.post('/api/patch/apply', {
                    source: 'manual',
                    patch: { ops: [{ op: 'delete_event', event_id: id }] }
                }),

            updateStatus: (id: string, status: BlockStatus) =>
                this.post('/api/calendar/apply-schedule', {
                    action: 'manual',
                    patch: { update: [{ id, changes: { status } }] }
                }),

            // AI Features
            planWeek: (data: { start_date: string; mode: string; allow_weekend: boolean }) =>
                this.post('/api/calendar/plan-week', data, { timeout: 180000 }), // 3 minutes

            optimizeDay: (data: { date: string; focus?: string }) =>
                this.post('/api/calendar/optimize-day', data, { timeout: 120000 }), // 2 minutes

            autoPlace: (data: { block_id: string; duration_minutes: number; target_date: string }) =>
                this.post('/api/calendar/auto-place', data),

            addInboxItem: (data: { title: string; estimated_minutes: number }) =>
                this.post('/api/calendar/inbox', data),

            deleteCommitment: (commitmentId: string) =>
                this.delete(`/api/anchors?id=${commitmentId}`),

            createCommitment: (data: { title: string; start_time: string; end_time: string; days_of_week: number[]; travel_time_before?: number; travel_time_after?: number }) =>
                this.post<{ commitment: Commitment }>('/api/anchors', data),

            updateCommitment: (data: { id: string; title?: string; start_time?: string; end_time?: string; days_of_week?: number[]; is_active?: boolean; travel_time_before?: number; travel_time_after?: number }) =>
                this.put<{ commitment: Commitment }>('/api/anchors', data),

            getCommitments: () =>
                this.get<{ commitments: Commitment[] }>('/api/anchors'),

            updateBlockStatus: (data: {
                block_id: string;
                status: 'planned' | 'in_progress' | 'done' | 'missed' | 'cancelled' | 'partial';
                actual_start_time?: string;
                actual_end_time?: string;
                notes?: string;
            }) => this.post('/api/calendar/block-status', data),
        };
    },

    get habitStacks() {
        return {
            list: () => this.get<{ stacks: HabitStack[] }>('/api/habit-stacks'),
            create: (data: { trigger_habit: string; action_habit: string; goal_id?: string; action_duration_mins: number }) =>
                this.post<{ stack: HabitStack }>('/api/habit-stacks', data),
            complete: (id: string) =>
                this.put<{ stack: HabitStack; streakInfo: { isNewRecord: boolean } }>('/api/habit-stacks', { id, mark_complete: true }),
            delete: (id: string) => this.delete(`/api/habit-stacks/${id}`)
        };
    },

    get anchors() {
        return {
            create: (data: { title: string; start_time: string; end_time: string; days_of_week: number[] }) =>
                this.post<{ commitment: Commitment }>('/api/anchors', data),
            delete: (id: string) => this.delete(`/api/anchors?id=${id}`)
        };
    },

    get behavior() {
        return {
            logSignal: (action: string, meta: any = {}) => {
                // Fire and forget - use separate promise chain to not await
                return apiClient.post('/api/behavior/signal', { action, meta }, { clientMode: 'best_effort' })
                    .catch(e => ({ success: false, ignored: true }));
            }
        };
    },

    async checkHealth() {
        try {
            return await this.get<{ ok: boolean; status: string }>('/api/health', { skipAuth: true, clientMode: 'best_effort' });
        } catch (e) {
            return { ok: false, status: 'offline' };
        }
    }
};

// Legacy exports
export const scheduleApi = apiClient.schedule;
export const habitStacksApi = apiClient.habitStacks;
export const anchorsApi = apiClient.anchors;
