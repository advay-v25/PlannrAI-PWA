import { DailyReview } from '@/components/daily-review/daily-review';

/**
 * Reads the address on the server. A page that does so in the browser is stored once for
 * every `?date=`, and Next then keeps the old date on a link to the page without one.
 */
export default async function DailyReviewPage({ searchParams }: { searchParams: Promise<{ date?: string | string[] }> }) {
    const { date } = await searchParams;
    return <DailyReview asked={typeof date === 'string' ? date : null} />;
}
