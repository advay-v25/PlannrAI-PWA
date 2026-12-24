import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { WeekStats } from '@/lib/chain/week-stats';

type Day = WeekStats['by_day'][number];

const summary = ({ empty, total, done }: Day) =>
    empty ? 'nothing planned' : total === 0 ? 'no goal blocks' : `${done} of ${total} done`;

/** The days a week is made of, each with a way to its own review. */
export function DayByDay({ days }: { days: Day[] }) {
    if (days.length === 0) return null;
    return (
        <section className="p-5 md:p-6 rounded-3xl border border-[var(--glass-border)] bg-[var(--color-bg-primary)]">
            <h2 className="text-lg font-bold mb-2">Day by day</h2>
            <ul className="divide-y divide-[var(--glass-border)]">
                {days.map(day => {
                    const missed = [...new Set(day.losses.map(l => l.title))];
                    const row = (
                        <>
                            <span className="flex-1 min-w-0">
                                <span className="block text-sm text-[var(--text-primary)]"><strong>{day.weekday}</strong>, {summary(day)}</span>
                                {missed.length > 0 && (
                                    <span className="block text-sm text-[var(--text-secondary)] break-words">Missed: {missed.join(', ')}</span>
                                )}
                            </span>
                            {day.can_open && <ChevronRight aria-hidden className="w-4 h-4 shrink-0 text-[var(--text-tertiary)]" />}
                        </>
                    );
                    const look = 'min-h-11 py-2.5 flex items-center gap-3';
                    return (
                        <li key={day.date}>
                            {day.can_open
                                ? <Link href={`/app/daily-review?date=${day.date}`} className={`${look} -mx-2 px-2 rounded-lg hover:bg-[var(--glass-bg-hover)]`}>{row}</Link>
                                : <div className={look}>{row}</div>}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
