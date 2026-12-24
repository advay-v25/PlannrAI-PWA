import { apiError, apiSuccess, secureApiRoute } from '@/lib/security/api-protection';
import type { DayReview } from '@/lib/daily-review/day';
import { loadDayReview } from '@/lib/daily-review/load';
import { dayToShow, reviewDays } from '@/lib/daily-review/which-day';

export interface DailyReviewResponse {
    review: DayReview;
    yesterday: string;
    oldest: string;
}

/** GET /api/daily-review?date=yyyy-MM-dd: one day in review, yesterday unless an older one is asked for. No AI. */
export const GET = secureApiRoute(async ({ request, supabase, userId }) => {
    try {
        const days = await reviewDays(supabase, userId);
        const date = dayToShow(request.nextUrl.searchParams.get('date'), days);
        const review = await loadDayReview(supabase, userId, date, days.today);
        return apiSuccess<DailyReviewResponse>({ review, yesterday: days.yesterday, oldest: days.oldest });
    } catch (error) {
        console.error('[DailyReview]', error);
        return apiError('Could not load your review.', 500);
    }
}, { requireAuth: true });
