/**
 * Secure API Wrapper - Protection layer for all API routes
 * Combines auth, rate limiting, validation, and audit logging
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { couldNotAsk } from '@/lib/supabase/outage';
import { SupabaseClient } from '@supabase/supabase-js';
import {
    checkMultipleRateLimits,
    getClientIP,
    createRateLimitHeaders,
    RateLimitType,
} from '@/lib/security/rate-limiter';
import { logAuditEvent, logRateLimited, logSuspiciousActivity } from '@/lib/security/audit-logger';
import { apiSuccess, apiError } from '@/lib/api/envelope';
import { onBehalfOf } from '@/lib/security/ai-allowance';
import { isAllowedOrigin } from '@/lib/security/origins';
import { getSecurityHeaders, sanitizeError } from '@/lib/security/security-headers';

export { apiSuccess, apiError };

export interface SecureApiContext {
    userId: string;
    user: {
        id: string;
        email: string | undefined;
    };
    request: NextRequest;
    params?: any;
    ip: string;
    supabase: SupabaseClient;
}

export type SecureApiHandler = (
    context: SecureApiContext,
    body: unknown
) => Promise<NextResponse>;

export interface SecureApiOptions {
    // Require authentication
    requireAuth?: boolean;

    // Rate limit type for this endpoint
    rateLimit?: RateLimitType;

    // Audit log action name
    auditAction?: string;

    // Require CSRF token (Double Submit Cookie) for mutations
    requireCsrf?: boolean;

    // Skip rate limiting (not recommended)
    skipRateLimit?: boolean;
}

const MOST_BYTES = 2 * 1024 * 1024;

/** The body, or null when it is longer. Counted while it comes in: a body sent in pieces has no content-length. */
async function readUpTo(request: Request, most: number): Promise<string | null> {
    if (Number(request.headers.get('content-length') || 0) > most) return null;
    if (!request.body) return '';
    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let text = '', bytes = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return text + decoder.decode();
        bytes += value.byteLength;
        if (bytes > most) {
            void reader.cancel().catch(() => {});
            return null;
        }
        text += decoder.decode(value, { stream: true });
    }
}

/**
 * Wrap an API handler with security protections
 */
export function secureApiRoute(
    handler: SecureApiHandler,
    options: SecureApiOptions = {}
): (request: NextRequest, nextContext?: any) => Promise<NextResponse> {
    const {
        requireAuth = true,
        rateLimit = 'user',
        auditAction,
        requireCsrf = true,
        skipRateLimit = false,
    } = options;

    return async (request: NextRequest, nextContext?: any): Promise<NextResponse> => {
        const ip = getClientIP(request);
        const isDev = process.env.NODE_ENV === 'development';
        console.log(`[API HIT] ${request.method} ${request.nextUrl.pathname} ip=${ip}`);

        // 0. CORS origin check (production only)
        if (!isDev) {
            const origin = request.headers.get('origin');
            if (origin && !isAllowedOrigin(origin, request.headers.get('host'))) {
                await logSuspiciousActivity(undefined, `Blocked cross-origin request from ${origin}`, request, {
                    endpoint: request.url,
                    origin,
                });
                return apiError('Forbidden', 403);
            }
        }
        try {
            // 1. Authentication check
            const supabase = await createClient();
            
            const authHeader = request.headers.get('Authorization');
            const token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : undefined;
            
            const { data: { user }, error: authError } = token 
                ? await supabase.auth.getUser(token)
                : await supabase.auth.getUser();

            // Nobody could say who this is. That is not "signed out": the page keeps what it has and tries again.
            if (requireAuth && !user && couldNotAsk(authError)) {
                return apiError("We can't reach your account right now. Try again in a moment.", 503, 'AUTH_UNAVAILABLE');
            }

            if (requireAuth && (!user || authError)) {
                await logSuspiciousActivity(undefined, 'Unauthenticated API access attempt', request, {
                    endpoint: request.url,
                });

                return apiError('Unauthorized', 401);
            }

            // 2. Rate limiting
            if (!skipRateLimit) {
                const rateLimitResult = await checkMultipleRateLimits(
                    ip,
                    user?.id,
                    request.nextUrl.pathname,
                    rateLimit
                );

                if (!rateLimitResult.allowed) {
                    await logRateLimited(user?.id, request.nextUrl.pathname, request);

                    const headers = createRateLimitHeaders(rateLimitResult);

                    const retryAfter = rateLimitResult.retryAfter || 0; // seconds
                    const limiter = rateLimitResult.limiter || 'unknown';

                    const days = Math.floor(retryAfter / (24 * 3600));
                    const hours = Math.floor((retryAfter % (24 * 3600)) / 3600);
                    const mins = Math.floor((retryAfter % 3600) / 60);
                    const secs = retryAfter % 60;
                    const parts: string[] = [];
                    if (days > 0) parts.push(`${days}d`);
                    if (hours > 0) parts.push(`${hours}h`);
                    if (mins > 0) parts.push(`${mins}m`);
                    if (parts.length === 0) parts.push(`${secs}s`);
                    const when = retryAfter > 0 ? ` Try again in ${parts.join(' ')}.` : '';

                    // §1: report the limiter that ACTUALLY tripped.
                    //
                    // This used to call every limit with a retryAfter an "AI
                    // limit", including the default `user` tier that /api/goals
                    // runs on — which sent the whole diagnosis in the wrong
                    // direction. "AI limit reached" is now reserved for the ai*
                    // limiters, because only those are an AI quota.
                    const isAiLimiter = String(limiter).startsWith('ai');
                    const errorMsg = isAiLimiter
                        ? `AI limit reached.${when}`
                        : `Too many requests — you've hit the ${limiter} limit.${when}`;

                    console.warn(
                        `[RateLimit] ${request.method} ${request.nextUrl.pathname} refused by "${limiter}" ` +
                            `(${rateLimitResult.limit ?? '?'} per ${Math.round((rateLimitResult.windowMs ?? 0) / 1000)}s) ` +
                            `user=${user?.id ?? 'anon'} ip=${ip} retryAfter=${retryAfter}s`
                    );

                    return apiError(
                        errorMsg,
                        429,
                        'RATE_LIMITED',
                        {
                            retryAfter,
                            resetAt: rateLimitResult.resetAt.toISOString(),
                            limiter,
                            limit: rateLimitResult.limit,
                            windowMs: rateLimitResult.windowMs,
                        },
                        headers
                    );
                }
            }
            
            // 2.5 CSRF Check
            if (requireCsrf && ['POST', 'PUT', 'DELETE', 'PATCH'].includes(request.method)) {
                const csrfHeader = request.headers.get('x-csrf-token');
                const csrfCookie = request.cookies.get('csrf_token')?.value;
                if (!csrfHeader || !csrfCookie || csrfHeader !== csrfCookie) {
                    console.warn(`[CSRF FAILURE] Header: ${csrfHeader ? 'yes' : 'no'}, Cookie: ${csrfCookie ? 'yes' : 'no'}`);
                    await logSuspiciousActivity(user?.id, 'CSRF validation failed', request, { endpoint: request.url });
                    return apiError('Invalid or missing CSRF token', 403, 'CSRF_FAILED');
                }
            }

            // 3. Parse request body
            let body: unknown = {};

            if (request.method !== 'GET' && request.method !== 'HEAD') {
                const text = await readUpTo(request, MOST_BYTES);
                if (text === null) return apiError('Request entity too large', 413, 'PAYLOAD_TOO_LARGE');
                try {
                    if (text) {
                        body = JSON.parse(text);
                    }
                } catch {
                    return apiError('Invalid JSON body', 400);
                }
                // Every handler takes fields out of it, and there are none in null or in 5
                if (body === null || typeof body !== 'object') return apiError('Invalid JSON body', 400);
            }

            // 4. Create secure context
            const context: SecureApiContext = {
                userId: user?.id || '',
                user: {
                    id: user?.id || '',
                    email: user?.email,
                },
                request,
                params: await nextContext?.params, // a promise since Next 15
                ip,
                supabase, // Pass the authenticated client
            };

            // 5. Execute handler
            const { result, refused } = await onBehalfOf(context.userId, () => handler(context, body));
            // A route that has an answer without the AI has given it. The others failed, and this is why.
            const response = refused && result.status >= 500
                ? apiError('AI limit reached. Try again in a while.', 429, 'RATE_LIMITED') : result;

            // 6. Apply security headers
            const secHeaders = getSecurityHeaders();
            for (const [key, value] of Object.entries(secHeaders)) {
                response.headers.set(key, value);
            }

            // 7. Log successful access
            if (auditAction) {
                await logAuditEvent({
                    userId: user?.id,
                    action: 'data_access',
                    ipAddress: ip,
                    userAgent: request.headers.get('user-agent') || undefined,
                    metadata: {
                        endpoint: request.nextUrl.pathname,
                        action: auditAction,
                    },
                    success: response.status < 400,
                });
            }

            return response;

        } catch (error: any) {
            console.error('API error details:', error, error.stack);

            // Log error
            await logSuspiciousActivity(undefined, 'API error', request, {
                endpoint: request.url,
                error: error instanceof Error ? error.message : 'Unknown error',
            });

            // Sanitize error for production — never expose internals
            const safeMessage = sanitizeError(error, isDev);

            return apiError(safeMessage, 500);
        }
    };
}

/**
 * Validate required fields in request body
 */
export function validateRequiredFields(
    body: unknown,
    fields: string[]
): { valid: boolean; missing: string[] } {
    if (!body || typeof body !== 'object') {
        return { valid: false, missing: fields };
    }

    const missing = fields.filter(
        (field) => !(field in body) || (body as Record<string, unknown>)[field] === undefined
    );

    return { valid: missing.length === 0, missing };
}
