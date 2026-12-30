'use client';

import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format, parseISO } from 'date-fns';
import { AlertTriangle, ArrowRight, ChevronLeft, ChevronRight, Star } from 'lucide-react';
import type { DailyReviewResponse } from '@/app/api/daily-review/route';
import { PriorityMark, pillarColorOf } from '@/components/goals/priority-blocks';
import { RescheduleList, type Choice } from '@/components/daily-review/reschedule-list';
import { ReviewTabs } from '@/components/daily-review/review-tabs';
import { PageBackground } from '@/components/ui/PageBackground';
import { Handoff, Still } from '@/components/ui/handoff';
import { Blank } from '@/components/ui/skeleton';
import { useCoachName } from '@/hooks/use-coach-name';
import { asking, freshAhead, keepAhead } from '@/lib/ahead';
import { apiClient } from '@/lib/api-client';
import { dispatchAppEvent } from '@/lib/events';
import type { DayReview, MissedRow } from '@/lib/daily-review/day';
import { lengthText, weekdayOf } from '@/lib/daily-review/text';
import { shiftIsoDate } from '@/lib/weekly-review/window';

/** As many blocks as Donna takes at once. */
const AT_ONCE = 20;
const CARD = 'p-5 max-md:p-3.5 rounded-2xl border bg-[var(--color-bg-primary)]';

/** The page without its day: what is there before that is. */
export function DailyReviewFrame({ children }: { children: ReactNode }) {
    return (
        <div className="relative w-full min-h-full">
            <PageBackground variant="aurora" />
            <div className="relative max-w-3xl mx-auto px-3.5 pt-2 md:p-6 pb-20 max-md:pb-3.5 flex flex-col">
                <ReviewTabs active="day" />
                {children}
            </div>
        </div>
    );
}

/** `asked` is the day in the address, if any. The server decides whether it can be shown. */
export const DailyReview = ({ asked }: { asked: string | null }) => <DailyReviewFrame><Day key={asked} asked={asked} /></DailyReviewFrame>;

function Day({ asked }: { asked: string | null }) {
    const [data, setData] = useState<DailyReviewResponse | null>(() => (asked ? null : freshAhead('review') ?? null));
    const [hasFailed, setHasFailed] = useState(false);
    // Only the answer to the last request counts
    const request = useRef(0);

    const load = useCallback(() => {
        const mine = ++request.current, before = asking('review');
        return apiClient.get<DailyReviewResponse>(`/api/daily-review${asked ? `?date=${encodeURIComponent(asked)}` : ''}`).then(res => {
            if (mine !== request.current) return;
            if (res.review.date === res.yesterday) keepAhead('review', res, before);
            setData(res);
            setHasFailed(false);
        }, error => {
            console.error('[DailyReview]', error);
            if (mine === request.current) setHasFailed(true);
        });
    }, [asked]);

    useEffect(() => {
        void load();
        // Something may have changed in another tab, or a new day may have started
        const onReturn = () => { if (document.visibilityState === 'visible') void load(); };
        document.addEventListener('visibilitychange', onReturn);
        return () => document.removeEventListener('visibilitychange', onReturn);
    }, [load]);

    // Yesterday's review is on the screen, however the user got here
    const seen = data && data.review.date === data.yesterday ? data.yesterday : null;
    useEffect(() => {
        if (!seen) return;
        apiClient.post<{ opened: boolean }>('/api/daily-review/opened', { date: seen }).then(
            ({ opened }) => { if (opened) dispatchAppEvent({ type: 'daily-review-opened', payload: { date: seen } }); },
            error => console.error('[DailyReview] Not remembered as opened:', error),
        );
    }, [seen]);

    return (
        <Handoff
            isLoading={!data}
            hasFailed={hasFailed}
            onRetry={() => { setHasFailed(false); void load(); }}
            what="your review"
            skeleton={<DaySkeleton />}
        >
            {() => data && <DayPage data={data} reload={load} />}
        </Handoff>
    );
}

const nothing = async () => {};
/** Nobody sees this: only the shape of it. */
const STAND_IN: DailyReviewResponse = {
    yesterday: '2026-01-07', oldest: '2026-01-01',
    review: {
        date: '2026-01-07', weekday: 'Wednesday', empty: false, done: 3, total: 5, doneMinutes: 150, missedMinutes: 90,
        wins: ['Gym, 60 min', 'Three of five done'],
        losses: [{ title: 'Prepare for exams', minutes: 60, importance: null, pillar: null }, { title: 'Reading', minutes: 30, importance: null, pillar: null }],
        reschedule: [], rescheduleCounted: 0,
    },
};
export const DaySkeleton = () => <Still value={true}><Blank><DayPage data={STAND_IN} reload={nothing} /></Blank></Still>;

export function DayPage({ data, reload }: { data: DailyReviewResponse; reload: () => Promise<void> }) {
    const { review, yesterday, oldest } = data;
    return (
        <>
            <header className="mb-6 max-md:mb-2.5 flex items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl max-md:text-[22px] max-md:leading-7 font-bold tracking-tight">{review.weekday}</h1>
                    <p className="text-sm max-md:text-xs text-[var(--text-secondary)]">{format(parseISO(review.date), 'd MMMM yyyy')}</p>
                </div>
                {/* On a phone on the line of the tabs */}
                <div className="flex gap-2 max-md:absolute max-md:top-2 max-md:right-3.5">
                    <DayArrow label="Previous day" date={review.date > oldest ? shiftIsoDate(review.date, -1) : null} yesterday={yesterday}>
                        <ChevronLeft className="w-5 h-5" />
                    </DayArrow>
                    <DayArrow label="Next day" date={review.date < yesterday ? shiftIsoDate(review.date, 1) : null} yesterday={yesterday}>
                        <ChevronRight className="w-5 h-5" />
                    </DayArrow>
                </div>
            </header>
            {review.empty
                ? <p className="text-[var(--text-secondary)]">Nothing was planned on {review.weekday}.</p>
                : <Review key={review.date} review={review} canReschedule={review.date === yesterday} reload={reload} />}
            {review.date === yesterday && review.weekday === 'Sunday' && <ContinueToWeekly />}
        </>
    );
}

/** At the end of Sunday's review, while the weekly one is open and still to be done. */
function ContinueToWeekly() {
    const isStill = useContext(Still);
    const [isDue, setIsDue] = useState(false);
    useEffect(() => {
        if (isStill) return;
        apiClient.get<{ should_prompt: boolean }>('/api/weekly-review/status').then(
            res => setIsDue(res.should_prompt),
            error => console.warn('[DailyReview] Weekly status unavailable:', error),
        );
    }, [isStill]);
    if (!isDue) return null;
    return (
        <Link href="/app/weekly-review" className="mt-6 max-md:mt-2.5 min-h-12 px-4 flex items-center justify-center gap-2 rounded-xl border border-[var(--glass-border-hover)] bg-[var(--color-bg-primary)] text-sm font-bold hover:bg-[var(--glass-bg-hover)]">
            Continue to your weekly review <ArrowRight aria-hidden className="w-4 h-4" />
        </Link>
    );
}

function DayArrow({ label, date, yesterday, children }: { label: string; date: string | null; yesterday: string; children: ReactNode }) {
    const isStill = useContext(Still);
    const look = 'w-11 h-11 max-md:h-[42px] flex items-center justify-center rounded-xl border border-[var(--glass-border)] bg-[var(--color-bg-primary)]';
    if (!date) return <span role="link" aria-disabled="true" aria-label={label} className={`${look} opacity-40`}>{children}</span>;
    return (
        <Link
            href={date === yesterday ? '/app/daily-review' : `/app/daily-review?date=${date}`}
            prefetch={isStill ? false : undefined}
            aria-label={label}
            className={`${look} text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--glass-bg-hover)]`}
        >
            {children}
        </Link>
    );
}

function Review({ review, canReschedule, reload }: { review: DayReview; canReschedule: boolean; reload: () => Promise<void> }) {
    const router = useRouter();
    const coach = useCoachName();
    const [choices, setChoices] = useState<Record<string, Choice>>({});
    const [marked, setMarked] = useState<string[]>([]);
    const [failed, setFailed] = useState<string[]>([]);

    const rows = canReschedule ? review.reschedule.filter(row => !marked.includes(row.id)) : [];
    const chosen = rows.filter(row => choices[row.id] === 'yes').map(row => row.id);
    const isTooMany = chosen.length > AT_ONCE;

    const didThis = async (row: MissedRow) => {
        setFailed(ids => ids.filter(id => id !== row.id));
        setMarked(ids => [...ids, row.id]);
        try {
            await apiClient.post('/api/calendar/block-status', { block_id: row.id, status: 'done' });
        } catch (error) {
            console.error('[DailyReview] Not marked done:', error);
            setMarked(ids => ids.filter(id => id !== row.id));
            setFailed(ids => [...ids, row.id]);
            return;
        }
        await reload();
    };

    return (
        <div className="space-y-6 max-md:space-y-2.5">
            <dl className={`${CARD} max-md:py-2.5 border-[var(--glass-border)] grid grid-cols-3 gap-3 max-md:grid-cols-[auto_auto_auto] max-md:justify-between`}>
                <Figure label="Goal blocks done" value={review.total > 0 ? `${review.done} of ${review.total}` : 'None'} />
                <Figure label="Time done" value={lengthText(review.doneMinutes)} />
                <Figure label="Time missed" value={lengthText(review.missedMinutes)} />
            </dl>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-md:gap-2.5">
                <section className={`${CARD} border-emerald-500/30`}>
                    <h2 className="flex items-center gap-2 mb-3 max-md:mb-1.5 font-bold text-emerald-700 dark:text-emerald-500">
                        <Star aria-hidden className="w-5 h-5" /> Wins
                    </h2>
                    <Lines lines={review.wins} none="Nothing was marked done." bullet="text-emerald-700 dark:text-emerald-500" />
                </section>
                <section className={`${CARD} border-red-500/30`}>
                    <h2 className="flex items-center gap-2 mb-3 max-md:mb-1.5 font-bold text-red-700 dark:text-red-500">
                        <AlertTriangle aria-hidden className="w-5 h-5" /> Losses
                    </h2>
                    <Losses losses={review.losses} />
                </section>
            </div>

            {rows.length > 0 && (
                <section className={`${CARD} border-[var(--glass-border)]`}>
                    <h2 className="text-lg font-bold">Reschedule into the coming week?</h2>
                    <p className="text-sm max-md:text-xs text-[var(--text-secondary)]">Most important first</p>
                    <RescheduleList
                        rows={rows}
                        choices={choices}
                        failed={failed}
                        onChoose={(id, choice) => setChoices(all => ({ ...all, [id]: choice }))}
                        onDidThis={row => void didThis(row)}
                    />
                    {/* On a phone it stays in sight while the list scrolls */}
                    <div className="max-md:sticky max-md:bottom-(--safe-bottom) max-md:z-10 max-md:-mx-3.5 max-md:-mb-3.5 max-md:px-3.5 max-md:pt-2 max-md:pb-2.5 max-md:rounded-b-2xl max-md:border-t max-md:border-[var(--glass-border)] max-md:bg-[var(--color-bg-primary)]">
                    <button
                        type="button"
                        disabled={chosen.length === 0 || isTooMany}
                        onClick={() => router.push(`/app/coach?context=reschedule_missed&blocks=${chosen.join(',')}`)}
                        className="mt-4 max-md:mt-0 w-full min-h-12 max-md:min-h-11 px-4 py-2 rounded-xl text-sm font-bold bg-[var(--color-primary-soft)] text-white hover:brightness-90 dark:hover:brightness-110 disabled:bg-[var(--glass-bg-active)] disabled:text-[var(--text-secondary)] disabled:cursor-not-allowed"
                    >
                        {chosen.length > 0 ? `Reschedule ${chosen.length} with ${coach}` : `Reschedule with ${coach}`}
                    </button>
                    {isTooMany && <p role="status" className="mt-2 text-sm text-[var(--text-secondary)]">{coach} can take {AT_ONCE} at a time.</p>}
                    </div>
                </section>
            )}
        </div>
    );
}

function Figure({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex flex-col-reverse justify-end">
            <dt className="text-xs sm:text-sm max-md:text-xs text-[var(--text-secondary)]">{label}</dt>
            <dd className="text-xl sm:text-2xl max-md:text-[17px] max-md:leading-6 font-bold tabular-nums">{value}</dd>
        </div>
    );
}

function Lines({ lines, none, bullet }: { lines: string[]; none: string; bullet: string }) {
    if (lines.length === 0) return <p className="text-sm text-[var(--text-secondary)]">{none}</p>;
    return (
        <ul className="space-y-2 max-md:space-y-1">
            {lines.map((line, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
                    <span aria-hidden className={bullet}>•</span>
                    <span className="min-w-0 break-words">{line}</span>
                </li>
            ))}
        </ul>
    );
}

/** What was missed, with its goal's priority where the bullet would be. */
function Losses({ losses }: { losses: DayReview['losses'] }) {
    if (losses.length === 0) return <p className="text-sm text-[var(--text-secondary)]">Nothing missed.</p>;
    return (
        <ul className="space-y-2 max-md:space-y-1.5">
            {losses.map(({ title, minutes, importance, pillar, movedTo }, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
                    <span className="w-1.5 h-5 shrink-0 flex items-center justify-center">
                        {importance
                            ? <PriorityMark importance={importance} color={pillarColorOf(pillar)} size="line" />
                            : <span aria-hidden className="text-red-700 dark:text-red-500">•</span>}
                    </span>
                    <span className="min-w-0 break-words">{title}, {lengthText(minutes)}{movedTo && `, moved to ${weekdayOf(movedTo)} ${format(parseISO(movedTo), 'd MMMM')}`}</span>
                </li>
            ))}
        </ul>
    );
}
