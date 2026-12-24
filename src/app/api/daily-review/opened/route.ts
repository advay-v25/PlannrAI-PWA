import { z } from 'zod';
import { apiError, apiSuccess, secureApiRoute } from '@/lib/security/api-protection';
import { markOpened } from '@/lib/daily-review/opened';
import { reviewDays } from '@/lib/daily-review/which-day';

const Body = z.object({ date: z.string() });

/** POST /api/daily-review/opened {date}: that day's review is on the screen. Only yesterday's is remembered. */
export const POST = secureApiRoute(async ({ supabase, userId }, body: unknown) => {
    const parsed = Body.safeParse(body);
    if (!parsed.success) return apiError('Invalid request', 400);
    const { yesterday } = await reviewDays(supabase, userId);
    if (parsed.data.date !== yesterday) return apiSuccess({ opened: false });
    const { error } = await markOpened(supabase, userId, yesterday);
    return error ? apiError('Could not save that the review was opened.', 500) : apiSuccess({ opened: true });
}, { requireAuth: true });
