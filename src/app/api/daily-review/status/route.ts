import { apiError, apiSuccess, secureApiRoute } from '@/lib/security/api-protection';
import { loadDayReview } from '@/lib/daily-review/load';
import { lastOpened } from '@/lib/daily-review/opened';
import { promptLine } from '@/lib/daily-review/text';
import { reviewDays } from '@/lib/daily-review/which-day';

export interface DailyReviewStatus {
    user: string;
    /** The day whose review is due. */
    date: string;
    /** Something to look back at, and not opened yet. */
    waiting: boolean;
    line: string;
}

/** GET /api/daily-review/status: is yesterday's review still waiting to be opened? */
export const GET = secureApiRoute(async ({ supabase, userId }) => {
    try {
        const [days, profile] = await Promise.all([
            reviewDays(supabase, userId),
            supabase.from('profiles').select('onboarding_complete, bio_data').eq('id', userId).single(),
        ]);
        if (profile.error) throw new Error(profile.error.message);
        const status = { user: userId, date: days.yesterday, waiting: false, line: '' };
        if (profile.data.onboarding_complete !== true || lastOpened(profile.data.bio_data) >= days.yesterday) {
            return apiSuccess<DailyReviewStatus>(status);
        }
        const review = await loadDayReview(supabase, userId, days.yesterday, days.today);
        if (review.total === 0 && review.reschedule.length === 0) return apiSuccess<DailyReviewStatus>(status);
        return apiSuccess<DailyReviewStatus>({ ...status, waiting: true, line: promptLine(review) });
    } catch (error) {
        console.error('[DailyReview] Status:', error);
        return apiError('Could not check your review.', 500);
    }
}, { requireAuth: true });
