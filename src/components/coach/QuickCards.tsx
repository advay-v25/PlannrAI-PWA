'use client';

import { forwardRef } from 'react';
import { motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { BatteryLow, RefreshCw, Zap } from 'lucide-react';
import { QUICK_ACTION_LABELS } from '@/lib/coach/wording';
import type { QuickAction } from '@/hooks/use-coach';

const CARDS: { action: QuickAction; line: string; Icon: typeof Zap }[] = [
    { action: 'reduce_today_load', line: 'Move the less important things to later this week', Icon: BatteryLow },
    { action: 'fix_today_schedule', line: 'Find new times for what you missed', Icon: RefreshCw },
    { action: 'do_more_today', line: 'Bring something forward to today', Icon: Zap },
];

/**
 * The quick prompts in a new chat. When it starts they shrink towards the row above the
 * message box, laid over the chat so that the first message does not wait for them.
 */
export const QuickCards = forwardRef<HTMLDivElement, { onChoose: (action: QuickAction) => void }>(function QuickCards({ onChoose }, ref) {
    const isPresent = useIsPresent();
    const still = useReducedMotion();
    return (
        <motion.div
            ref={ref}
            inert={!isPresent}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 0.7, y: 160 }}
            transition={{ duration: still ? 0 : 0.22, ease: 'easeIn' }}
            className="@container w-full origin-bottom"
        >
            {/* By the width of the chat, not the window: at 768px two sidebars leave it narrow. On a phone one line each, for the keyboard */}
            <div className="mt-4 max-md:mt-2.5 grid gap-2 max-md:gap-[7px] md:@lg:grid-cols-3 md:@lg:gap-3">
                {CARDS.map(({ action, line, Icon }) => (
                    <button
                        key={action}
                        onClick={() => onChoose(action)}
                        className="chat-surface min-h-15 max-md:min-h-0 max-md:h-11 rounded-2xl px-4 py-2.5 max-md:py-0 flex items-center gap-3 text-left md:@lg:flex-col md:@lg:items-start md:@lg:gap-2 md:@lg:p-5"
                    >
                        <Icon className="w-6 h-6 max-md:w-5 max-md:h-5 shrink-0 text-[var(--chat-icon)]" aria-hidden="true" />
                        <span className="min-w-0">
                            <span className="block text-[15px] font-semibold text-[var(--text-primary)]">{QUICK_ACTION_LABELS[action]}</span>{' '}
                            <span className="block max-md:sr-only text-xs text-[var(--text-secondary)] md:@lg:mt-1">{line}</span>
                        </span>
                    </button>
                ))}
            </div>
        </motion.div>
    );
});
