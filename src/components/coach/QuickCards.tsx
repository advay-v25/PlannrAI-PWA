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
            {/* By the width of the chat, not the window: at 768px two sidebars leave it narrow */}
            <div className="mt-4 grid gap-2 @lg:grid-cols-3 @lg:gap-3">
                {CARDS.map(({ action, line, Icon }) => (
                    <button
                        key={action}
                        onClick={() => onChoose(action)}
                        className="chat-surface min-h-15 rounded-2xl px-4 py-2.5 flex items-center gap-3 text-left @lg:flex-col @lg:items-start @lg:gap-2 @lg:p-5"
                    >
                        <Icon className="w-6 h-6 shrink-0 text-[var(--chat-icon)]" aria-hidden="true" />
                        <span className="min-w-0">
                            <span className="block text-[15px] font-semibold text-[var(--text-primary)]">{QUICK_ACTION_LABELS[action]}</span>{' '}
                            <span className="block text-xs text-[var(--text-secondary)] @lg:mt-1">{line}</span>
                        </span>
                    </button>
                ))}
            </div>
        </motion.div>
    );
});
