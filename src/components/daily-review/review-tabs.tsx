'use client';

import { useContext } from 'react';
import Link from 'next/link';
import { Still } from '@/components/ui/handoff';
import { cn } from '@/lib/utils';

const TABS = [
    { id: 'day', label: 'Day', href: '/app/daily-review' },
    { id: 'week', label: 'Week', href: '/app/weekly-review' },
] as const;

/** Both reviews, which are one item in the menu. */
export const isReviewPage = (pathname: string | null) => TABS.some(tab => pathname?.startsWith(tab.href));

export function ReviewTabs({ active }: { active: 'day' | 'week' }) {
    const isStill = useContext(Still);
    return (
        <nav aria-label="Review" className="mb-6 max-md:mb-2.5 inline-flex self-start gap-1 p-1 max-md:p-0.5 rounded-xl bg-[var(--color-bg-primary)] border border-[var(--glass-border)]">
            {TABS.map(tab => (
                <Link
                    key={tab.id}
                    href={tab.href}
                    prefetch={isStill ? false : undefined}
                    aria-current={active === tab.id ? 'page' : undefined}
                    className={cn(
                        'px-5 max-md:px-3 h-9 flex items-center rounded-lg text-sm font-medium transition-colors',
                        active === tab.id
                            ? 'bg-[var(--glass-bg-active)] font-bold text-[var(--text-primary)] underline decoration-2 underline-offset-4 decoration-[var(--color-primary)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--glass-bg-hover)]',
                    )}
                >
                    {tab.label}
                </Link>
            ))}
        </nav>
    );
}
