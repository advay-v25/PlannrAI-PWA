import { secureApiRoute, apiError, apiSuccess } from '@/lib/security/api-protection';
import { isOver } from '@/lib/security/rate-limiter';
import { checkAI } from '@/lib/ai/check.mjs';
import { lastTries } from '@/lib/ai/unified-client';
import list from '@/lib/ai/models.json';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const KEEP_MS = 60_000;
let last: { at: number; result: Promise<Awaited<ReturnType<typeof checkAI>>> } | null = null;

/** The same as `npm run check-ai`, with the short question only. A check costs calls, so at most one a minute. */
export const GET = secureApiRoute(
    async ({ userId }) => {
        if (!last || Date.now() - last.at > KEEP_MS) {
            if (await isOver(userId, 'aiCheck')) return apiError('Too many requests. Please wait before trying again.', 429, 'RATE_LIMITED');
            last = { at: Date.now(), result: checkAI(list, process.env) };
        }
        const rows = await last.result;
        return apiSuccess({
            last_tries: lastTries().map(t => ({ at: t.at, for: t.purpose, provider: t.provider, model: t.model, why: t.why, status: t.status, latency_ms: t.ms })),
            checked_at: new Date(last.at).toISOString(),
            providers: rows.map(r => ({ provider: r.service, model: r.model, works: r.works, why: r.why, latency_ms: 'ms' in r ? r.ms : undefined })),
        });
    },
    { requireAuth: true }
);
