'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { ReviewTabs } from '@/components/daily-review/review-tabs';
import { skeletonLook } from '@/components/ui/handoff';
import type { LoadPhase } from '@/lib/loading';
import { cn } from '@/lib/utils';

/** The line under the title. Both take their place from the start, so that nothing moves when the server has said which it is. */
const SUBTITLES = {
    open: 'Reflect and recalibrate with PlannrAI',
    closed: 'A Monday ritual — past weeks are read-only until then',
};

export interface ReviewFrameProps {
    phase: LoadPhase;
    /** "21 Dec – 27 Dec", once it is known. */
    week?: string;
    /** Is it Monday? Nothing while that is not known. */
    state?: keyof typeof SUBTITLES;
    onPrevious?: () => void;
    onNext?: () => void;
    children: ReactNode;
}

/** What the weekly review has around it. `loading.tsx` and the page itself draw the same one, so that they look like one screen. */
export function ReviewFrame({ phase, week, state, onPrevious, onNext, children }: ReviewFrameProps) {
    const router = useRouter();
    return (
        <div className="w-full min-h-full relative overflow-x-hidden max-md:overflow-x-clip [&_:is(h1,h2,h3,h4)]:text-balance [&_:is(p,li)]:text-pretty">
            {/* SVG organic ribbon flows — purple palette */}
            <div
              aria-hidden
              className="page-ribbons"
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: -1,
                pointerEvents: 'none',
                overflow: 'hidden',
              }}
            >
                <div style={{
                  position: 'absolute', top: 0, left: 0, right: 0, height: '1px',
                  background: 'linear-gradient(to right, transparent, hsla(270,82%,62%,0.55) 40%, hsla(290,80%,65%,0.42) 65%, transparent)',
                }} />
                {/* On a light page the beam is lighter: text runs over it from white into purple, and no colour is readable on both */}
                <svg
                  className="opacity-50 dark:opacity-100"
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
                  viewBox="0 0 1440 900"
                  preserveAspectRatio="xMidYMid slice"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <defs>
                    <linearGradient id="review-r1" x1="1440" y1="-100" x2="0" y2="900" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="hsla(270,82%,62%,0.42)" />
                      <stop offset="40%" stopColor="hsla(275,78%,44%,0.22)" />
                      <stop offset="100%" stopColor="hsla(280,65%,18%,0)" />
                    </linearGradient>
                    <linearGradient id="review-r2" x1="1440" y1="200" x2="200" y2="900" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="hsla(290,75%,58%,0.24)" />
                      <stop offset="55%" stopColor="hsla(270,78%,50%,0.12)" />
                      <stop offset="100%" stopColor="transparent" />
                    </linearGradient>
                    <linearGradient id="review-r3" x1="1" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="hsla(270,82%,56%,0.20)" />
                      <stop offset="100%" stopColor="transparent" />
                    </linearGradient>
                    <filter id="review-shadow" x="-60%" y="-60%" width="220%" height="220%">
                      <feGaussianBlur stdDeviation="30" />
                    </filter>
                    <filter id="review-glow" x="-60%" y="-60%" width="220%" height="220%">
                      <feGaussianBlur stdDeviation="10" />
                    </filter>
                  </defs>

                  <path d="M 1600 -200 C 1300 20 1050 200 820 390 C 590 580 370 720 0 890 L 0 2000 L 1600 2000 Z" fill="url(#review-r1)" />
                  <path d="M 1430 -60 C 1130 170 890 350 670 530 C 450 710 240 830 -80 2000" className="opacity-15 dark:opacity-100" stroke="hsla(270,60%,5%,0.55)" strokeWidth="100" fill="none" filter="url(#review-shadow)" />
                  <path d="M 1430 -60 C 1130 170 890 350 670 530 C 450 710 240 830 -80 2000" stroke="hsla(270,90%,78%,0.55)" strokeWidth="1.5" fill="none" />
                  <path d="M 1430 -60 C 1130 170 890 350 670 530 C 450 710 240 830 -80 2000" stroke="hsla(270,88%,65%,0.28)" strokeWidth="38" fill="none" filter="url(#review-glow)" />

                  <path d="M 1600 160 C 1300 360 1050 510 820 660 C 590 810 370 890 0 980 L 0 2000 L 1600 2000 Z" fill="url(#review-r2)" />
                  <path d="M 1430 220 C 1130 420 890 570 670 710 C 450 850 240 930 -80 2000" stroke="hsla(280,88%,70%,0.32)" strokeWidth="1.5" fill="none" />
                  <path d="M 1430 220 C 1130 420 890 570 670 710 C 450 850 240 930 -80 2000" stroke="hsla(270,88%,62%,0.18)" strokeWidth="32" fill="none" filter="url(#review-glow)" />
                  <path d="M 1600 -350 C 1500 -180 1350 -70 1200 40 C 1050 150 950 230 820 340 L 1600 340 Z" fill="url(#review-r3)" />
                </svg>
            </div>

            {/* Content scrolls over the stationary background in its own
                stacking context. */}
            <div className="relative z-0 max-w-3xl mx-auto px-3.5 pt-2 pb-3.5 md:p-6 md:pb-20 flex flex-col h-full">
            <ReviewTabs active="week" />
            <header className="mb-8 max-md:mb-2.5 flex items-start max-md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl max-md:text-[22px] max-md:leading-7 font-bold tracking-tight">AI Weekly Review</h1>
                    <p className="grid text-sm max-md:text-xs text-[var(--text-tertiary)]">
                        {(['open', 'closed'] as const).map(s => (
                            <span key={s} aria-hidden={s !== state} className={cn('[grid-area:1/1] transition-opacity duration-200', s !== state && 'opacity-0')}>{SUBTITLES[s]}</span>
                        ))}
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    {/* Week switcher — without it there is no way to reach a
                        week that actually has data. */}
                    <div className="flex items-center gap-1 max-md:gap-0 rounded-xl bg-[var(--glass-bg)] border border-[var(--glass-border)] p-1 max-md:absolute max-md:top-2 max-md:right-3.5 max-md:h-[42px] max-md:p-0">
                        <button
                            onClick={onPrevious}
                            disabled={!onPrevious}
                            aria-label="Previous week"
                            className="p-1.5 max-md:p-0 max-md:w-11 max-[359px]:w-9 max-md:h-full max-md:flex max-md:items-center max-md:justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--glass-bg-hover)] disabled:opacity-40 transition-colors"
                        >
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                        <span aria-hidden={!week} className={cn('px-1 text-xs font-medium tabular-nums text-[var(--text-secondary)] whitespace-nowrap', !week && phase !== 'late' && skeletonLook(phase === 'quiet' ? 'quiet' : 'shown', true))}>
                            {week ?? (phase === 'late' ? '…' : '21 Dec – 27 Dec')}
                        </span>
                        {/* §3a: the picker stops at LAST week. The current week
                            is in progress and its review is not due; it is
                            reachable by deep link only, where it renders the
                            closed state rather than a half-populated dashboard. */}
                        <button
                            onClick={onNext}
                            disabled={!onNext}
                            aria-label="Next week"
                            className="p-1.5 max-md:p-0 max-md:w-11 max-[359px]:w-9 max-md:h-full max-md:flex max-md:items-center max-md:justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--glass-bg-hover)] disabled:opacity-40 transition-colors"
                        >
                            <ChevronRight className="w-4 h-4" />
                        </button>
                    </div>
                    <button
                        onClick={() => router.push('/app')}
                        className="p-2 max-md:px-3 rounded-xl bg-[var(--glass-bg)] hover:bg-[var(--glass-bg-hover)] border border-[var(--glass-border)] text-[var(--text-secondary)] transition-colors flex items-center gap-2 max-md:gap-1.5 text-sm font-medium"
                    >
                        <X className="w-4 h-4" /> Exit
                    </button>
                </div>
            </header>

            {children}
            </div>
        </div>
    );
}
