import { NextResponse } from 'next/server';
import { createHash } from 'crypto';
import { checkMultipleRateLimits, checkRateLimit, createRateLimitKey, getClientIP, RateLimitType } from '@/lib/security/rate-limiter';
import { logRateLimited } from '@/lib/security/audit-logger';

/** Only these have a counter: with a name of their own choosing, nobody would ever reach a limit. */
const LIMITS = new Map<unknown, RateLimitType>([
    ['login', 'authLogin'], ['oauth', 'authLogin'], ['signup', 'authEmail'], ['forgot_password', 'authEmail'],
]);

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const action = body?.action;
        const endpointType = LIMITS.get(action);
        if (!endpointType) return NextResponse.json({ error: 'Unknown action' }, { status: 400 });

        const ip = getClientIP(request);

        // By network, so that bots cannot get around it by cycling emails, and by address, so that
        // a house or a school does not share the small number
        let ipResult = await checkMultipleRateLimits(ip, undefined, `auth_${action}`, endpointType);
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        if (ipResult.allowed && email) {
            const type = endpointType === 'authLogin' ? 'authLoginAddress' : 'authEmailAddress';
            // Never kept or logged as it is
            const address = createHash('sha256').update(email).digest('hex').slice(0, 32);
            ipResult = await checkRateLimit(createRateLimitKey('endpoint', address, `auth_${action}`), type);
        }

        if (!ipResult.allowed) {
            await logRateLimited(undefined, `/api/auth/${action}`, request);
            return NextResponse.json(
                { error: 'Too many requests. Please try again later.' },
                { 
                    status: 429,
                    headers: {
                        'Retry-After': (ipResult.retryAfter || 60).toString(),
                        'X-RateLimit-Reset': ipResult.resetAt.toISOString(),
                    }
                }
            );
        }

        return NextResponse.json({ success: true, allowed: true });
    } catch (error) {
        console.error('[Rate Limit API Error]:', error);
        // Fail closed for auth endpoints on rate limiter error
        return NextResponse.json(
            { success: false, allowed: false, error: 'Rate limiter error' },
            { status: 429 }
        );
    }
}
