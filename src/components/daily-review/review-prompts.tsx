'use client';

import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { Activity, X } from 'lucide-react';
import { ReviewRow } from '@/components/daily-review/review-row';
import { isReviewPage } from '@/components/daily-review/review-tabs';
import { MondayReviewPrompt } from '@/components/weekly-review/monday-prompt';
import type { useDailyReview } from '@/hooks/use-daily-review';
import { useIsBusy } from '@/hooks/use-is-busy';
import { cn } from '@/lib/utils';

/**
 * Decides which review asks to be opened, so there are never two cards. Yesterday's goes
 * first. The weekly one, with its own rules, waits until that was opened or put off.
 */
export function ReviewPrompts({ daily }: { daily: ReturnType<typeof useDailyReview> }) {
    const pathname = usePathname();
    const router = useRouter();
    const isOnReview = isReviewPage(pathname);
    const isDaily = daily.isWaiting && !daily.isPutOff && !isOnReview;
    const isInChat = pathname === '/app/coach';
    const isBusy = useIsBusy(isDaily && !isInChat);
    // Until it has moved away, so the two do not cross
    const [isOnScreen, setIsOnScreen] = useState(false);
    const place = cn(
        'fixed z-[60] left-3.5 right-3.5 md:left-auto md:right-6 md:w-[420px] transition-[bottom] duration-300',
        // Home has its add button in that corner, and on a phone a bar under it
        pathname === '/app' ? 'bottom-[calc(var(--home-bar-top)+80px)] md:bottom-28'
            // Settings can have "Unsaved changes" there
            : 'bottom-[calc(env(safe-area-inset-bottom)+1rem+var(--unsaved-bar,0px))] md:bottom-[calc(1.5rem+var(--unsaved-bar,0px))]',
    );

    return (
        <>
            <MondayReviewPrompt isHeld={!daily.isKnown || isDaily || isOnScreen || isOnReview} place={place} isInChat={isInChat} />
            {isInChat && isDaily && <ReviewRow title="Your review of yesterday is ready" line={daily.line ?? ''} action="Open review" onOpen={() => router.push('/app/daily-review')} onClose={daily.putOff} />}
            <AnimatePresence onExitComplete={() => setIsOnScreen(false)}>
                {isDaily && !isInChat && !isBusy && (
                    <motion.div
                        key="daily-prompt"
                        role="dialog"
                        aria-labelledby="daily-prompt-title"
                        data-review-prompt
                        onAnimationStart={() => setIsOnScreen(true)}
                        initial={{ opacity: 0, y: 24 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 24 }}
                        transition={{ type: 'spring', stiffness: 300, damping: 28 }}
                        className={place}
                    >
                        <div className="relative p-5 max-md:p-3.5 rounded-3xl border border-[var(--color-primary)]/40 bg-[var(--color-bg-primary)] shadow-2xl shadow-[var(--color-primary)]/20">
                            <button
                                onClick={daily.putOff}
                                aria-label="Close"
                                className="absolute top-3 right-3 p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--glass-bg-hover)] transition-colors"
                            >
                                <X className="w-4 h-4" />
                            </button>
                            <div className="flex items-start gap-3 pr-6">
                                <div className="w-10 h-10 max-md:w-8 max-md:h-8 shrink-0 rounded-full bg-[var(--color-primary)]/15 flex items-center justify-center">
                                    <Activity className="w-5 h-5 text-[var(--color-primary)]" />
                                </div>
                                <div>
                                    <h2 id="daily-prompt-title" className="text-base font-bold text-[var(--text-primary)]">
                                        Your review of yesterday is ready
                                    </h2>
                                    <p className="text-sm text-[var(--text-secondary)] mt-1">{daily.line}</p>
                                </div>
                            </div>
                            <div className="mt-4 max-md:mt-2.5 flex gap-2">
                                <button
                                    onClick={() => router.push('/app/daily-review')}
                                    className="flex-1 min-h-11 px-4 rounded-xl bg-[var(--color-primary-soft)] text-white text-sm font-bold hover:brightness-90 dark:hover:brightness-110 transition-all"
                                >
                                    Open review
                                </button>
                                <button
                                    onClick={daily.putOff}
                                    className="min-h-11 px-4 rounded-xl bg-[var(--glass-bg)] hover:bg-[var(--glass-bg-hover)] border border-[var(--glass-border)] text-sm font-medium text-[var(--text-secondary)] transition-colors"
                                >
                                    Not now
                                </button>
                            </div>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </>
    );
}
