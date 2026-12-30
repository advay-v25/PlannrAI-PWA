import type { NextResponse } from 'next/server';
import { secureApiRoute, apiSuccess } from '@/lib/security/api-protection';
import { requireRateLimit } from '@/lib/rate-limit';
import { checkAI } from '@/lib/ai/check.mjs';
import list from '@/lib/ai/models.json';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const KEEP_MS = 60_000;
let last: { at: number; result: Promise<Awaited<ReturnType<typeof checkAI>>> } | null = null;

/** The same as `npm run check-ai`, with the short question only. A check costs calls, so at most one a minute. */
export const GET = secureApiRoute(
    async ({ userId }) => {
        if (!last || Date.now() - last.at > KEEP_MS) {
            const allowed = await requireRateLimit(`ai-health:${userId}`, 10, 86400);
            if (allowed !== true) return allowed as NextResponse;
            last = { at: Date.now(), result: checkAI(list, process.env) };
        }
        const rows = await last.result;
        return apiSuccess({
            checked_at: new Date(last.at).toISOString(),
            providers: rows.map(r => ({ provider: r.service, model: r.model, works: r.works, why: r.why, latency_ms: 'ms' in r ? r.ms : undefined })),
        });
    },
    { requireAuth: true }
);
