'use client';

import { format } from 'date-fns';
import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { SettingsSkeleton } from '@/app/app/settings/_components/sections';
import { SettingsFrame } from '@/app/app/settings/_components/settings-frame';
import { CalendarSkeleton } from '@/components/calendar/calendar-skeleton';
import { CoachSkeleton } from '@/components/coach/CoachSkeleton';
import { DailyReviewFrame, DaySkeleton } from '@/components/daily-review/daily-review';
import { GoalSection } from '@/components/goals/goal-section';
import { GoalsFrame } from '@/components/goals/goals-frame';
import { GoalsSkeleton, LoadCardSkeleton } from '@/components/goals/goals-skeleton';
import { HomeLayout } from '@/components/home/home-layout';
import { BoardSkeleton } from '@/components/todos/MindspaceBoard';
import { MindspaceFrame } from '@/components/todos/MindspaceFrame';
import { GlassButton } from '@/components/ui/glass-button';
import { Still } from '@/components/ui/handoff';
import { PageBackground } from '@/components/ui/PageBackground';
import { SkeletonCard, SkeletonLine } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { useGoalsStore } from '@/stores';

const nothing = () => {};

/** Home has no outline of its own: it starts with the start of the app. */
const Home = () => (
    <>
        <PageBackground variant="aurora" intensity="strong" />
        <HomeLayout
            header={
                <>
                    <h1 className="text-4xl font-bold text-[var(--text-primary)] tracking-tight">Today</h1>
                    <p className="text-sm text-[var(--text-tertiary)] font-mono mt-1">{format(new Date(), 'EEEE, MMMM do')}</p>
                </>
            }
            commandCenter={
                <Shape><SkeletonCard className="p-8 space-y-6">
                    <SkeletonLine className="w-64 h-7" />
                    <SkeletonLine className="w-80" />
                    <div className="flex gap-4"><SkeletonLine className="w-40 h-12 rounded-xl" /><SkeletonLine className="w-40 h-12 rounded-xl" /></div>
                </SkeletonCard></Shape>
            }
            energyCheckin={<SkeletonCard className="h-24" />}
            dashboardCards={<div className="grid grid-cols-3 gap-4">{[0, 1, 2].map(i => <SkeletonCard key={i} className="h-40" />)}</div>}
            timeline={<SkeletonCard className="h-64" />}
            insights={null}
        />
    </>
);

/** The colours of an outline, as while its page loads. */
const Shape = ({ className, children }: { className?: string; children: ReactNode }) => <div className={cn('handoff-skeleton', className)}>{children}</div>;

const PILLARS = [['Mind', 'mind', 'var(--color-mind)'], ['Body', 'body', 'var(--color-body)'], ['Craft', 'craft', 'var(--color-craft)']] as const;

/** With the names of the goals, which the app has already. */
function Goals() {
    const goals = useGoalsStore(state => state.goals);
    return (
        <GoalsFrame action={<GlassButton variant="primary"><Plus className="w-4 h-4 mr-2" /> New Goal</GlassButton>}>
            {goals.length === 0 ? <Shape><GoalsSkeleton /></Shape> : (
                <>
                    <Shape><LoadCardSkeleton /></Shape>
                    <div className="space-y-6">
                        {PILLARS.map(([label, category, color]) => {
                            const own = goals.filter(goal => goal.category === category);
                            return own.length > 0 && <GoalSection key={label} label={label} color={color} goals={own} onUpdate={nothing} onDelete={nothing} onOpenStrategy={nothing} />;
                        })}
                    </div>
                </>
            )}
        </GoalsFrame>
    );
}

const OUTLINES: Record<string, () => ReactNode> = {
    '/app': () => <Home />,
    '/app/tasks': () => <MindspaceFrame><Shape className="h-full"><BoardSkeleton /></Shape></MindspaceFrame>,
    '/app/calendar': () => <CalendarSkeleton />,
    '/app/goals': () => <Goals />,
    '/app/coach': () => <CoachSkeleton />,
    '/app/daily-review': () => <DailyReviewFrame><Shape><DaySkeleton /></Shape></DailyReviewFrame>,
    '/app/settings': () => <SettingsFrame><Shape><SettingsSkeleton /></Shape></SettingsFrame>,
};

/** A page that has not been open yet: its shape, as while it loads. None of these is the page itself, so nothing is opened by it. */
export const MenuOutline = ({ href }: { href: string }) => <Still value={true}>{OUTLINES[href]?.()}</Still>;
