'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { cn } from '@/lib/utils';

const LINE = 'M 0 150 L 350 150 L 380 70 L 410 230 L 450 30 L 490 270 L 530 80 L 570 200 L 610 120 L 650 150 L 1000 150';
const DRAWING = {
    viewBox: '0 0 1000 300',
    preserveAspectRatio: 'none',
    className: 'w-full h-full overflow-visible drop-shadow-[0_0_30px_rgba(217,70,239,0.5)]',
    fill: 'none',
    strokeLinejoin: 'round',
    strokeLinecap: 'round',
} as const;

const SENTENCES = [
    'Gathering your weekly data...',
    'Analyzing completion rates...',
    'Identifying key struggles...',
    'Generating performance insights...',
    'Finalizing your weekly review...',
];
const SENTENCE_MS = 2500;

/**
 * `loading.tsx` shows this first, and the page's own takes over from it. What began there goes on: when the
 * sentences began, when the heartbeat did on the clock of the animations, and until when there was one.
 */
const run = { began: 0, beat: 0 as CSSNumberish, on: 0, until: -Infinity };
const isGoingOn = () => typeof performance !== 'undefined' && (run.on > 0 || performance.now() - run.until < 200);
/** Which sentence it is by now. The last one stays. */
const sentenceNow = () => (isGoingOn() ? Math.min(SENTENCES.length - 1, Math.floor((performance.now() - run.began) / SENTENCE_MS)) : 0);

/** What the weekly review shows until its numbers are there. */
export function AnalyzingWeek({ children }: { children?: ReactNode }) {
    const [isFirst] = useState(() => !isGoingOn());
    const [sentence, setSentence] = useState(sentenceNow);
    const heart = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const beats = heart.current?.getAnimations?.({ subtree: true }) ?? [];
        if (!isGoingOn()) {
            run.began = performance.now();
            run.beat = beats[0]?.startTime ?? document.timeline?.currentTime ?? 0;
        }
        for (const beat of beats) beat.startTime = run.beat;
        run.on++;
        const timer = setInterval(() => setSentence(sentenceNow()), 100);
        return () => {
            clearInterval(timer);
            run.on--;
            run.until = performance.now();
        };
    }, []);

    return (
        <div className={cn('w-full flex-1 flex flex-col items-center justify-center py-10 max-md:pt-0 md:py-20 relative', isFirst && 'handoff-in')}>
            {/* The heartbeat goes across the screen. The lit line is painted once and stands still: a window with
                soft edges goes over it, and only that moves. How is in globals.css, under .heartbeat. */}
            <div aria-hidden="true" className="relative z-10 w-full h-72 mb-16 max-md:h-40 max-md:mb-6 pointer-events-none">
                <div ref={heart} className="heartbeat absolute left-1/2 -translate-x-1/2 w-[200vw] md:w-[100vw] h-full">
                    <svg {...DRAWING}>
                        <defs>
                            <linearGradient id="heartbeat-colours" x1="0" y1="0" x2="1" y2="0">
                                <stop offset="0%" stopColor="transparent" />
                                <stop offset="30%" stopColor="#7c3aed" />
                                <stop offset="50%" stopColor="#d946ef" />
                                <stop offset="70%" stopColor="#f472b6" />
                                <stop offset="100%" stopColor="transparent" />
                            </linearGradient>
                            <filter id="heartbeat-glow" x="-50%" y="-50%" width="200%" height="200%">
                                <feGaussianBlur stdDeviation="10" result="near" />
                                <feGaussianBlur in="SourceGraphic" stdDeviation="24" result="far" />
                                <feMerge>
                                    <feMergeNode in="far" />
                                    <feMergeNode in="near" />
                                    <feMergeNode in="SourceGraphic" />
                                </feMerge>
                            </filter>
                            <filter id="heartbeat-core" x="-20%" y="-20%" width="140%" height="140%">
                                <feGaussianBlur stdDeviation="3" />
                            </filter>
                        </defs>
                        <path d={LINE} stroke="url(#heartbeat-colours)" strokeWidth="16" strokeOpacity="0.2" />
                    </svg>
                    {/* The second one begins as the first one leaves */}
                    {[0, 1].map(beat => (
                        <div key={beat} className="heartbeat-window">
                            <div className="heartbeat-line">
                                <svg {...DRAWING}>
                                    <path d={LINE} stroke="url(#heartbeat-colours)" strokeWidth="24" filter="url(#heartbeat-glow)" />
                                    <path d={LINE} stroke="url(#heartbeat-colours)" strokeWidth="12" />
                                    <path d={LINE} stroke="#ffffff" strokeWidth="4" filter="url(#heartbeat-core)" />
                                </svg>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {/* Text Area */}
            <div className="relative z-10 text-center flex flex-col items-center px-4">
                <h3 className="text-4xl md:text-5xl font-black tracking-tighter max-md:tracking-tight max-md:text-[var(--text-primary)] md:text-transparent md:bg-clip-text md:bg-gradient-to-br md:from-white md:to-purple-200 md:drop-shadow-sm mb-4 max-md:mb-1">
                    Analyzing Your Week
                </h3>
                
                <div className="h-10 grid items-center justify-items-center">
                    <AnimatePresence initial={false}>
                        <motion.p
                            key={sentence}
                            initial={{ opacity: 0, y: 15 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -15 }}
                            transition={{ duration: 0.5, ease: "easeOut" }}
                            className="[grid-area:1/1] text-lg md:text-xl font-bold text-purple-300/80 max-md:text-sm max-md:text-purple-800 max-md:dark:text-purple-300 tracking-wide"
                        >
                            {SENTENCES[sentence]}
                        </motion.p>
                    </AnimatePresence>
                </div>
                {children}
            </div>
        </div>
    );
}
